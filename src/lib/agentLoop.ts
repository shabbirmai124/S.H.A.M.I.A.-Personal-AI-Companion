import type { AgentStepTrace, AgentTrace } from '../types/shamia';
import {
  executeRegisteredTool,
  type ToolExecutionContext,
  type ToolExecutionResult,
  type ToolName,
} from './toolExecutor';

export const MAX_AGENT_TOOL_CALLS = 5;
export const MAX_TOOL_RETRIES = 1;

export interface PlannedToolCall {
  toolName: ToolName;
  args: Record<string, unknown>;
  reason: string;
}

export interface AgentLoopResult {
  trace: AgentTrace;
  observations: ToolExecutionResult[];
}

/**
 * Builds a deterministic, transparent plan for requests that benefit from
 * local tools (calculator, notes lookup, long-term memory recall, web search).
 */
export function planLocalToolCalls(input: string, options: { webSearchEnabled: boolean; isOnline: boolean }): {
  plan: string;
  calls: PlannedToolCall[];
} {
  const trimmed = input.trim();
  const lower = trimmed.toLowerCase();
  const calls: PlannedToolCall[] = [];
  const planParts: string[] = [];

  // 1. Deterministic arithmetic check (e.g. "calculate 15 * 24", "what is (12 + 8) / 4", or bare math expression)
  const calcMatch = trimmed.match(
    /^(?:calc(?:ulate)?|compute|eval(?:uate)?|what\s+is|solve)?\s*[:=]?\s*([(\d][\d+\-*/%^().\s×÷−]{1,100}[)\d])\s*\??$/i
  );
  if (calcMatch && /[+\-*/%^×÷−]/.test(calcMatch[1])) {
    const expression = calcMatch[1].trim();
    calls.push({
      toolName: 'calculate',
      args: { expression },
      reason: `Evaluate "${expression}" deterministically without LLM rounding errors`,
    });
    planParts.push(`compute ${expression}`);
  }

  // 2. Check long-term memory recall
  if (/\b(what do you remember|my memory|recall|remember about|stored facts?|saved facts?)\b/i.test(lower)) {
    const kwMatch = trimmed.match(/\babout\s+([a-z0-9\s-]{2,40})\??$/i);
    const query = kwMatch ? kwMatch[1].trim() : '';
    calls.push({
      toolName: 'read_memory',
      args: query ? { query } : {},
      reason: query ? `Search persistent memory for "${query}"` : 'Read persistent memory facts',
    });
    planParts.push(query ? `search memory for "${query}"` : 'read persistent memory');
  }

  // 3. Check saved notes / tasks lookup
  if (/\b(my notes|read notes|show notes|list notes|pending tasks|my tasks|what tasks)\b/i.test(lower)) {
    calls.push({
      toolName: 'read_notes',
      args: {},
      reason: 'Inspect locally saved tasks and notes',
    });
    planParts.push('check local tasks and notes');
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

  const cappedCalls = calls.slice(0, MAX_AGENT_TOOL_CALLS);
  const plan =
    planParts.length > 0
      ? `I will ${planParts.join(', then ')}, observe the results, and synthesize a grounded answer.`
      : 'Respond directly without invoking external device tools.';

  return { plan, calls: cappedCalls };
}

/**
 * Bounded Hermes-style agent loop:
 * plan -> tool_call -> observe -> reflect (1 retry on transient error) -> final.
 * Strictly capped at MAX_AGENT_TOOL_CALLS (5) tool invocations per turn.
 */
export async function runBoundedAgentLoop(params: {
  plan: string;
  calls: PlannedToolCall[];
  ctx: ToolExecutionContext;
  maxToolCalls?: number;
}): Promise<AgentLoopResult> {
  const maxCalls = Math.min(MAX_AGENT_TOOL_CALLS, Math.max(1, params.maxToolCalls ?? MAX_AGENT_TOOL_CALLS));
  const steps: AgentStepTrace[] = [
    {
      step: 1,
      phase: 'plan',
      summary: params.plan,
      status: 'ok',
    },
  ];
  const observations: ToolExecutionResult[] = [];
  let toolCallCount = 0;
  let retries = 0;
  let stoppedReason: AgentTrace['stoppedReason'] = 'completed';

  for (const planned of params.calls) {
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

    toolCallCount += 1;
    const callStart = Date.now();
    let result = await executeRegisteredTool(planned.toolName, planned.args, params.ctx);
    let durationMs = Date.now() - callStart;

    steps.push({
      step: steps.length + 1,
      phase: 'tool_call',
      toolName: planned.toolName,
      argsJson: JSON.stringify(planned.args),
      summary: planned.reason,
      status: result.status,
      durationMs,
    });

    // Reflection + 1 bounded retry for transient non-blocked errors
    if (
      !result.ok &&
      result.status === 'error' &&
      !params.ctx.signal?.aborted &&
      !result.observation.startsWith('Schema validation failed:') &&
      retries < MAX_TOOL_RETRIES
    ) {
      retries += 1;
      steps.push({
        step: steps.length + 1,
        phase: 'reflect',
        toolName: planned.toolName,
        summary: `Retrying "${planned.toolName}" once after error: ${result.observation}`,
        status: 'retried',
      });
      const retryStart = Date.now();
      result = await executeRegisteredTool(planned.toolName, planned.args, params.ctx);
      durationMs = Date.now() - retryStart;
      steps.push({
        step: steps.length + 1,
        phase: 'observe',
        toolName: planned.toolName,
        summary: result.ok ? 'Retry succeeded.' : 'Retry failed — surfacing error honestly.',
        observation: result.observation,
        status: result.status,
        durationMs,
      });
    } else {
      steps.push({
        step: steps.length + 1,
        phase: 'observe',
        toolName: planned.toolName,
        summary: result.ok ? 'Tool result captured.' : `Tool returned ${result.status}.`,
        observation: result.observation,
        status: result.status,
        durationMs,
      });
    }

    observations.push(result);
    if (result.status === 'pending-approval') {
      stoppedReason = 'awaiting-permission';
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
      stoppedReason,
    },
    observations,
  };
}
