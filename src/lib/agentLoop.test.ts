import assert from 'node:assert/strict';
import test from 'node:test';
import {
  deduplicatePlannedCalls,
  planLocalToolCalls,
  runBoundedAgentLoop,
} from './agentLoop.ts';
import {
  DEFAULT_PROCEDURAL_SKILLS,
  crystallizeSkillFromWorkflow,
  matchProceduralSkill,
  pruneStaleSkills,
} from './skillStore.ts';
import {
  evaluateSafeArithmetic,
  executeRegisteredTool,
  scoreTextRelevance,
} from './toolExecutor.ts';
import type { PermissionCapability, PermissionPolicy } from '../types/shamia.ts';

const ALLOW_ALL: Record<PermissionCapability, PermissionPolicy> = {
  dial_contact: 'always',
  open_app: 'always',
  device_control: 'always',
  set_alarm: 'always',
  play_music: 'always',
  manage_memory: 'always',
  microphone: 'always',
};

const ASK_ALL: Record<PermissionCapability, PermissionPolicy> = {
  dial_contact: 'ask',
  open_app: 'ask',
  device_control: 'ask',
  set_alarm: 'ask',
  play_music: 'ask',
  manage_memory: 'ask',
  microphone: 'ask',
};

test('evaluateSafeArithmetic supports percentage phrases safely without eval', () => {
  const pctOf = evaluateSafeArithmetic('25% of 400');
  assert.equal(pctOf.ok, true);
  if (pctOf.ok) assert.equal(pctOf.value, 100);

  const pctOff = evaluateSafeArithmetic('20% off 150');
  assert.equal(pctOff.ok, true);
  if (pctOff.ok) assert.equal(pctOff.value, 120);

  const pctTip = evaluateSafeArithmetic('10% tip on 80');
  assert.equal(pctTip.ok, true);
  if (pctTip.ok) assert.equal(pctTip.value, 88);
});

test('planLocalToolCalls handles percentage math and briefing multi-tool plans', () => {
  const pctPlan = planLocalToolCalls('what is 25% of 400?', {
    webSearchEnabled: false,
    isOnline: false,
  });
  assert.equal(pctPlan.calls.length, 1);
  assert.equal(pctPlan.calls[0].toolName, 'calculate');

  const briefingPlan = planLocalToolCalls('give me a briefing', {
    webSearchEnabled: false,
    isOnline: false,
  });
  assert.deepEqual(
    briefingPlan.calls.map((c) => c.toolName),
    ['read_memory', 'read_notes']
  );
});

test('scoreTextRelevance ranks multi-token matches accurately for FTS-style recall', () => {
  const high = scoreTextRelevance('CS-301 Algorithms midterm exam next Monday', 'exam algorithms');
  const low = scoreTextRelevance('Buy groceries and milk', 'exam algorithms');
  assert.ok(high > 4);
  assert.equal(low, 0);
});

test('deduplicatePlannedCalls removes identical tool invocations case-insensitively', () => {
  const { unique, removed } = deduplicatePlannedCalls([
    { toolName: 'read_memory', args: { query: 'Algorithms' }, reason: 'first' },
    { toolName: 'read_memory', args: { query: ' algorithms ' }, reason: 'dup' },
    { toolName: 'read_notes', args: {}, reason: 'notes' },
  ]);
  assert.equal(unique.length, 2);
  assert.equal(removed, 1);
});

test('runBoundedAgentLoop batches read-only tools in parallel and crystallizes learned workflow skill', async () => {
  let learnedName = '';
  const result = await runBoundedAgentLoop({
    plan: 'Compute and check notes together.',
    query: 'solve 10 * 5 and check my tasks',
    skills: DEFAULT_PROCEDURAL_SKILLS,
    onSkillLearned: (skill) => {
      learnedName = skill.name;
    },
    calls: [
      { toolName: 'calculate', args: { expression: '10 * 5' }, reason: 'multiply' },
      { toolName: 'read_notes', args: {}, reason: 'read notes' },
    ],
    ctx: {
      policies: ALLOW_ALL,
      notes: [{ id: 'n1', content: 'Review graph algorithms', createdAt: '2026-01-01T00:00:00Z' }],
      tasks: [{ id: 't1', title: 'Finish CS-301 lab', priority: 'high', completed: false, createdAt: '2026-01-01T00:00:00Z' }],
      memoryFacts: [],
      webSearchEnabled: false,
      isOnline: false,
    },
  });

  assert.equal(result.trace.stoppedReason, 'completed');
  assert.equal(result.trace.parallelBatches, 1);
  assert.equal(result.observations.length, 2);
  assert.ok(result.observations[0].observation.includes('50'));
  assert.ok(result.observations[1].observation.includes('CS-301 lab'));
  assert.ok(result.crystallizedSkill);
  assert.equal(learnedName, result.crystallizedSkill?.name);
  assert.ok(result.trace.steps.some((s) => s.phase === 'crystallize'));
});

test('runBoundedAgentLoop enforces wall-clock timeout and pauses cleanly on Permission Vault ask', async () => {
  const timeoutRes = await runBoundedAgentLoop({
    plan: 'Slow search',
    loopTimeoutMs: 40,
    toolTimeoutMs: 40,
    calls: [{ toolName: 'web_search', args: { query: 'test slow' }, reason: 'search' }],
    ctx: {
      policies: ALLOW_ALL,
      notes: [],
      tasks: [],
      memoryFacts: [],
      webSearchEnabled: true,
      isOnline: true,
      onWebSearch: async () => {
        await new Promise((r) => setTimeout(r, 250));
        return { summary: 'too late', links: [] };
      },
    },
  });
  assert.equal(timeoutRes.trace.stoppedReason, 'timeout');

  const permRes = await runBoundedAgentLoop({
    plan: 'Create task then read notes',
    calls: [
      { toolName: 'create_task', args: { title: 'Test task' }, reason: 'stage task' },
      { toolName: 'read_notes', args: {}, reason: 'should not run after pause' },
    ],
    ctx: {
      policies: ASK_ALL,
      notes: [],
      tasks: [],
      memoryFacts: [],
      webSearchEnabled: false,
      isOnline: false,
    },
  });
  assert.equal(permRes.trace.stoppedReason, 'awaiting-permission');
  assert.equal(permRes.observations.length, 1);
  assert.equal(permRes.observations[0].status, 'pending-approval');
});

test('executeRegisteredTool runs mutation callbacks when approved by Permission Vault', async () => {
  const created: string[] = [];
  const res = await executeRegisteredTool(
    'create_task',
    { title: 'Submit report', priority: 'high' },
    {
      policies: ALLOW_ALL,
      notes: [],
      tasks: [],
      memoryFacts: [],
      webSearchEnabled: false,
      isOnline: false,
      onCreateTask: (title, priority) => created.push(`${priority}:${title}`),
    }
  );
  assert.equal(res.ok, true);
  assert.deepEqual(created, ['high:Submit report']);
});

test('skillStore matches triggers, reinforces learned skills, and prunes stale entries', () => {
  const matched = matchProceduralSkill('what is my memory preference', DEFAULT_PROCEDURAL_SKILLS);
  assert.equal(matched?.id, 'skill-memory-recall');

  const { updatedSkills, crystallized } = crystallizeSkillFromWorkflow({
    existingSkills: DEFAULT_PROCEDURAL_SKILLS,
    query: 'check budget tip and notes',
    toolSequence: ['calculate', 'read_notes'],
    allSucceeded: true,
  });
  assert.ok(crystallized);
  const pruned = pruneStaleSkills(updatedSkills, 1);
  assert.equal(pruned.filter((s) => !s.builtIn).length, 1);
});
