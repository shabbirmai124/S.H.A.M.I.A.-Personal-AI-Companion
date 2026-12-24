import type { AgentStepTrace, AgentTrace, ProceduralSkill } from '../types/shamia';
import {
  crystallizeSkillFromWorkflow,
  matchProceduralSkill,
} from './skillStore';
import {
  executeRegisteredTool,
  isReadOnlyTool,
  type ToolExecutionContext,
  type ToolExecutionResult,
  type ToolName,
} from './toolExecutor';

export const MAX_AGENT_TOOL_CALLS = 5;
export const MAX_TOOL_RETRIES = 1;
export const DEFAULT_TOOL_TIMEOUT_MS = 12000;
export const DEFAULT_LOOP_TIMEOUT_MS = 20000;

export interface PlannedToolCall {
  toolName: ToolName;
  args: Record<string, unknown>;
  reason: string;
}

export interface AgentLoopResult {
  trace: AgentTrace;
  observations: ToolExecutionResult[];
  updatedSkills?: ProceduralSkill[];
  crystallizedSkill?: ProceduralSkill | null;
}

function canonicalCallKey(toolName: string, args: Record<string, unknown>): string {
  const sortedKeys = Object.keys(args).sort();
  const normalized: Record<string, unknown> = {};
  for (const key of sortedKeys) {
    normalized[key] = typeof args[key] === 'string' ? args[key].trim().toLowerCase() : args[key];
  }
  return `${toolName}:${JSON.stringify(normalized)}`;
}

/**
 * Deduplicates identical planned tool calls while preserving first-seen order.
 */
export function deduplicatePlannedCalls(calls: PlannedToolCall[]): {
  unique: PlannedToolCall[];
  removed: number;
} {
  const seen = new Set<string>();
  const unique: PlannedToolCall[] = [];
  let removed = 0;
  for (const call of calls) {
    const key = canonicalCallKey(call.toolName, call.args);
    if (seen.has(key)) {
      removed += 1;
      continue;
    }
    seen.add(key);
    unique.push(call);
  }
  return { unique, removed };
}

/**
 * Builds a deterministic, transparent plan for requests that benefit from
 * local tools (calculator + percentage math, notes lookup, ranked memory recall, web search).
 */
export function planLocalToolCalls(
  input: string,
  options: { webSearchEnabled: boolean; isOnline: boolean }
): {
  plan: string;
  calls: PlannedToolCall[];
} {
  const trimmed = input.trim();
  const lower = trimmed.toLowerCase();
  const calls: PlannedToolCall[] = [];
  const planParts: string[] = [];

  // 1a. Percentage math check (e.g. "what is 25% of 400", "15% off 200", "10% tip on 80")
  const pctMatch = trimmed.match(
    /^(?:calc(?:ulate)?|compute|eval(?:uate)?|what\s+is|solve)?\s*[:=]?\s*(\d+(?:\.\d+)?\s*%\s+(?:of|off|(?:tip|tax|more|increase)\s+(?:on|of))\s+\d+(?:\.\d+)?)\s*\??$/i
  );
  // 1b. Deterministic arithmetic check (e.g. "calculate 15 * 24", "what is (12 + 8) / 4")
  const calcMatch = !pctMatch
    ? trimmed.match(
        /^(?:calc(?:ulate)?|compute|eval(?:uate)?|what\s+is|solve)?\s*[:=]?\s*([(\d][\d+\-*/%^().\s×÷−]{1,100}[)\d])\s*\??$/i
      )
    : null;

  if (pctMatch) {
    const expression = pctMatch[1].trim();
    calls.push({
      toolName: 'calculate',
      args: { expression },
      reason: `Evaluate percentage "${expression}" deterministically`,
    });
    planParts.push(`compute ${expression}`);
  } else if (calcMatch && /[+\-*/%^×÷−]/.test(calcMatch[1])) {
    const expression = calcMatch[1].trim();
    calls.push({
      toolName: 'calculate',
      args: { expression },
      reason: `Evaluate "${expression}" deterministically without LLM rounding errors`,
    });
    planParts.push(`compute ${expression}`);
  }

  // 2. Check long-term memory recall (ranked FTS-style search)
  if (
    /\b(what do you remember|my memory|recall|remember about|stored facts?|saved facts?|briefing|overview|dashboard)\b/i.test(
      lower
    )
  ) {
    const kwMatch = trimmed.match(/\b(?:about|for|on)\s+([a-z0-9\s-]{2,40})\??$/i);
    const query = kwMatch ? kwMatch[1].trim() : '';
    calls.push({
      toolName: 'read_memory',
      args: query ? { query } : {},
      reason: query ? `Rank persistent memories for "${query}"` : 'Read persistent memory facts',
    });
    planParts.push(query ? `search memory for "${query}"` : 'read persistent memory');
  }

  // 3. Check saved notes / tasks lookup (ranked FTS-style search)
  if (
    /\b(my notes|read notes|show notes|list notes|pending tasks|my tasks|what tasks|briefing|overview|dashboard)\b/i.test(
      lower
    )
  ) {
    const kwMatch = trimmed.match(/\b(?:about|for|matching)\s+([a-z0-9\s-]{2,40})\??$/i);
    const query = kwMatch ? kwMatch[1].trim() : '';
    calls.push({
      toolName: 'read_notes',
      args: query ? { query } : {},
      reason: query ? `Rank tasks and notes for "${query}"` : 'Inspect locally saved tasks and notes',
    });
    planParts.push(query ? `search tasks/notes for "${query}"` : 'check local tasks and notes');
  }

  // 4. Optional live web search step (only when enabled and online)
  if (
    options.webSearchEnabled &&
    options.isOnline &&
    /\b(search\s+(?:for|the\s+web|online|google|about)|web\s+search|look\s+up|latest\s+news|current\s+price|4\s*nm|6\s*nm|3\s*nm|chipset|snapdragon|dimensity)\b/i.test(
      lower
    )
  ) {
    calls.push({
      toolName: 'web_search',
      args: { query: trimmed },
      reason: 'Fetch and deduplicate cited web sources',
    });
    planParts.push('run cited web search');
  }

  const { unique } = deduplicatePlannedCalls(calls);
  const cappedCalls = unique.slice(0, MAX_AGENT_TOOL_CALLS);
  const plan =
    planParts.length > 0
      ? `I will ${planParts.join(', then ')}, verify the results, and synthesize a grounded answer.`
      : 'Respond directly without invoking external device tools.';

  return { plan, calls: cappedCalls };
}

async function runToolWithTimeout(
  toolName: ToolName,
  args: Record<string, unknown>,
  ctx: ToolExecutionContext,
  timeoutMs: number
): Promise<{ result: ToolExecutionResult; durationMs: number; timedOut: boolean }> {
  const start = Date.now();
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const race = await Promise.race([
      executeRegisteredTool(toolName, args, ctx).then((r) => ({ r, timedOut: false })),
      new Promise<{ r: ToolExecutionResult; timedOut: boolean }>((resolve) => {
        timer = setTimeout(() => {
          resolve({
            timedOut: true,
            r: {
              ok: false,
              toolName,
              status: 'error',
              observation: `Tool "${toolName}" timed out after ${timeoutMs}ms.`,
            },
          });
        }, Math.max(10, timeoutMs));
      }),
    ]);
    return { result: race.r, durationMs: Date.now() - start, timedOut: race.timedOut };
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/**
 * Advanced Hermes-style bounded closed-loop agent:
 * skill match -> plan -> deduplicate -> parallel read-only batching ->
 * observe -> reflect (1 bounded retry with abort & timeout guards) ->
 * Permission Vault pause -> crystallize learned skill -> final.
 */
export async function runBoundedAgentLoop(params: {
  plan: string;
  calls: PlannedToolCall[];
  ctx: ToolExecutionContext;
  query?: string;
  skills?: ProceduralSkill[];
  onSkillLearned?: (skill: ProceduralSkill, allSkills: ProceduralSkill[]) => void;
  maxToolCalls?: number;
  toolTimeoutMs?: number;
  loopTimeoutMs?: number;
}): Promise<AgentLoopResult> {
  const loopStart = Date.now();
  const maxCalls = Math.min(MAX_AGENT_TOOL_CALLS, Math.max(1, params.maxToolCalls ?? MAX_AGENT_TOOL_CALLS));
  const toolTimeoutMs = Math.max(20, params.toolTimeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS);
  const loopTimeoutMs = Math.max(20, params.loopTimeoutMs ?? DEFAULT_LOOP_TIMEOUT_MS);

  const steps: AgentStepTrace[] = [];
  const observations: ToolExecutionResult[] = [];
  const executedSequence: string[] = [];

  // Deduplicate identical calls so cycles never waste tool budget
  const { unique: dedupedCalls, removed: deduplicatedCalls } = deduplicatePlannedCalls(params.calls);

  // Match an existing Hermes procedural skill if provided
  const matchedSkill =
    params.skills && params.skills.length > 0
      ? matchProceduralSkill(
          params.query || params.plan,
          params.skills,
          dedupedCalls.map((c) => c.toolName)
        )
      : null;

  if (matchedSkill) {
    steps.push({
      step: steps.length + 1,
      phase: 'skill',
      summary: `Matched procedural skill "${matchedSkill.name}" (${matchedSkill.builtIn ? 'built-in' : `learned · ${matchedSkill.successCount} wins`}).`,
      status: 'ok',
    });
  }

  steps.push({
    step: steps.length + 1,
    phase: 'plan',
    summary:
      deduplicatedCalls > 0
        ? `${params.plan} (deduplicated ${deduplicatedCalls} redundant call${deduplicatedCalls === 1 ? '' : 's'}).`
        : params.plan,
    status: 'ok',
  });

  let toolCallCount = 0;
  let retries = 0;
  let parallelBatches = 0;
  let stoppedReason: AgentTrace['stoppedReason'] = 'completed';

  const hasRemainingBudget = () => Date.now() - loopStart < loopTimeoutMs;

  const executeSinglePlanned = async (planned: PlannedToolCall): Promise<{
    planned: PlannedToolCall;
    result: ToolExecutionResult;
    durationMs: number;
    retried: boolean;
    retryResult?: ToolExecutionResult;
    retryDurationMs?: number;
    timedOut: boolean;
  }> => {
    const remaining = Math.max(10, loopTimeoutMs - (Date.now() - loopStart));
    const perTool = Math.min(toolTimeoutMs, remaining);
    const first = await runToolWithTimeout(planned.toolName, planned.args, params.ctx, perTool);

    let retried = false;
    let retryResult: ToolExecutionResult | undefined;
    let retryDurationMs: number | undefined;
    let timedOut = first.timedOut;

    const canRetry =
      !first.result.ok &&
      first.result.status === 'error' &&
      !first.timedOut &&
      !params.ctx.signal?.aborted &&
      hasRemainingBudget() &&
      !first.result.observation.startsWith('Schema validation failed:') &&
      retries < MAX_TOOL_RETRIES;

    if (canRetry) {
      retries += 1;
      retried = true;
      const retryRemaining = Math.max(10, loopTimeoutMs - (Date.now() - loopStart));
      const second = await runToolWithTimeout(
        planned.toolName,
        planned.args,
        params.ctx,
        Math.min(toolTimeoutMs, retryRemaining)
      );
      retryResult = second.result;
      retryDurationMs = second.durationMs;
      timedOut = second.timedOut;
    }

    return {
      planned,
      result: first.result,
      durationMs: first.durationMs,
      retried,
      retryResult,
      retryDurationMs,
      timedOut,
    };
  };

  // Walk through planned calls, batching consecutive independent read-only calls in parallel
  let cursor = 0;
  while (cursor < dedupedCalls.length) {
    if (params.ctx.signal?.aborted) {
      stoppedReason = 'aborted';
      steps.push({
        step: steps.length + 1,
        phase: 'reflect',
        summary: 'Execution cancelled immediately by user.',
        status: 'error',
      });
      break;
    }

    if (!hasRemainingBudget()) {
      stoppedReason = 'timeout';
      steps.push({
        step: steps.length + 1,
        phase: 'reflect',
        summary: `Reached loop timeout (${loopTimeoutMs}ms); stopping cleanly with partial observations.`,
        status: 'error',
      });
      break;
    }

    if (toolCallCount >= maxCalls) {
      stoppedReason = 'max-steps';
      steps.push({
        step: steps.length + 1,
        phase: 'reflect',
        summary: `Reached bounded limit of ${maxCalls} tool calls per turn; forcing final response.`,
        status: 'ok',
      });
      break;
    }

    const availableSlots = maxCalls - toolCallCount;
    const head = dedupedCalls[cursor];

    // Group consecutive read-only calls to run concurrently via Promise.allSettled
    let batch: PlannedToolCall[];
    if (isReadOnlyTool(head.toolName)) {
      batch = [];
      let scan = cursor;
      while (
        scan < dedupedCalls.length &&
        batch.length < availableSlots &&
        isReadOnlyTool(dedupedCalls[scan].toolName)
      ) {
        batch.push(dedupedCalls[scan]);
        scan += 1;
      }
      cursor = scan;
    } else {
      batch = [head];
      cursor += 1;
    }

    toolCallCount += batch.length;
    if (batch.length > 1) {
      parallelBatches += 1;
    }

    const settled =
      batch.length > 1
        ? await Promise.allSettled(batch.map((c) => executeSinglePlanned(c)))
        : [await executeSinglePlanned(batch[0]).then((value) => ({ status: 'fulfilled' as const, value }))];

    let shouldPauseForPermission = false;
    let hitTimeout = false;

    for (let i = 0; i < settled.length; i += 1) {
      const outcome = settled[i];
      if (outcome.status === 'rejected') {
        const failedCall = batch[i];
        const errObs: ToolExecutionResult = {
          ok: false,
          toolName: failedCall.toolName,
          status: 'error',
          observation: outcome.reason instanceof Error ? outcome.reason.message : 'Unexpected tool failure.',
        };
        steps.push({
          step: steps.length + 1,
          phase: 'tool_call',
          toolName: failedCall.toolName,
          argsJson: JSON.stringify(failedCall.args),
          summary: failedCall.reason,
          status: 'error',
        });
        steps.push({
          step: steps.length + 1,
          phase: 'observe',
          toolName: failedCall.toolName,
          summary: 'Tool threw an unexpected error.',
          observation: errObs.observation,
          status: 'error',
        });
        observations.push(errObs);
        continue;
      }

      const item = outcome.value;
      const finalResult = item.retryResult ?? item.result;
      executedSequence.push(item.planned.toolName);

      steps.push({
        step: steps.length + 1,
        phase: 'tool_call',
        toolName: item.planned.toolName,
        argsJson: JSON.stringify(item.planned.args),
        summary: batch.length > 1 ? `[parallel] ${item.planned.reason}` : item.planned.reason,
        status: item.result.status,
        durationMs: item.durationMs,
      });

      if (item.retried && item.retryResult) {
        steps.push({
          step: steps.length + 1,
          phase: 'reflect',
          toolName: item.planned.toolName,
          summary: `Retried "${item.planned.toolName}" once after transient error: ${item.result.observation}`,
          status: 'retried',
        });
        steps.push({
          step: steps.length + 1,
          phase: 'observe',
          toolName: item.planned.toolName,
          summary: item.retryResult.ok ? 'Retry succeeded.' : 'Retry failed — surfacing error honestly.',
          observation: item.retryResult.observation,
          status: item.retryResult.status,
          durationMs: item.retryDurationMs,
        });
      } else {
        steps.push({
          step: steps.length + 1,
          phase: 'observe',
          toolName: item.planned.toolName,
          summary: finalResult.ok ? 'Tool result captured.' : `Tool returned ${finalResult.status}.`,
          observation: finalResult.observation,
          status: finalResult.status,
          durationMs: item.durationMs,
        });
      }

      observations.push(finalResult);
      if (item.timedOut) {
        hitTimeout = true;
      }
      if (finalResult.status === 'pending-approval') {
        shouldPauseForPermission = true;
      }
    }

    if (shouldPauseForPermission) {
      stoppedReason = 'awaiting-permission';
      steps.push({
        step: steps.length + 1,
        phase: 'reflect',
        summary: 'Paused remaining workflow pending explicit Permission Vault confirmation.',
        status: 'pending-approval',
      });
      break;
    }

    if (hitTimeout && !hasRemainingBudget()) {
      stoppedReason = 'timeout';
      break;
    }
  }

  // Closed-loop skill crystallization when a multi-step workflow completes cleanly
  let updatedSkills = params.skills;
  let crystallizedSkill: ProceduralSkill | null = null;
  const allSucceeded = observations.length > 0 && observations.every((o) => o.ok);
  if (
    params.skills &&
    stoppedReason === 'completed' &&
    allSucceeded &&
    executedSequence.length >= 2
  ) {
    const cryst = crystallizeSkillFromWorkflow({
      existingSkills: params.skills,
      query: params.query || params.plan,
      toolSequence: executedSequence,
      allSucceeded: true,
    });
    updatedSkills = cryst.updatedSkills;
    crystallizedSkill = cryst.crystallized;
    if (crystallizedSkill) {
      params.onSkillLearned?.(crystallizedSkill, updatedSkills);
      steps.push({
        step: steps.length + 1,
        phase: 'crystallize',
        summary: `Crystallized reusable skill "${crystallizedSkill.name}" (${crystallizedSkill.toolSequence.join(' → ')}).`,
        status: 'ok',
      });
    }
  }

  if (stoppedReason === 'completed') {
    steps.push({
      step: steps.length + 1,
      phase: 'final',
      summary:
        observations.length > 0
          ? `Synthesizing final answer from ${observations.length} verified tool observation(s).`
          : 'Ready to return response.',
      status: 'ok',
    });
  }

  return {
    trace: {
      plan: params.plan,
      steps,
      toolCallCount,
      maxToolCalls: maxCalls,
      retries,
      matchedSkillId: matchedSkill?.id,
      matchedSkillName: matchedSkill?.name,
      crystallizedSkillName: crystallizedSkill?.name,
      parallelBatches,
      deduplicatedCalls,
      totalDurationMs: Date.now() - loopStart,
      stoppedReason,
    },
    observations,
    updatedSkills,
    crystallizedSkill,
  };
}
