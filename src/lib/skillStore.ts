import type { ProceduralSkill } from '../types/shamia';

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'to', 'of', 'in', 'on', 'for',
  'and', 'or', 'my', 'me', 'you', 'it', 'this', 'that', 'with', 'about', 'can',
  'could', 'please', 'tell', 'show', 'give', 'what', 'how', 'when', 'where',
  'do', 'does', 'did', 'have', 'has', 'be', 'by', 'at', 'from', 'as',
]);

export const MAX_LEARNED_SKILLS = 32;

export const DEFAULT_PROCEDURAL_SKILLS: ProceduralSkill[] = [
  {
    id: 'skill-math-verifier',
    name: 'Deterministic Math Verifier',
    description: 'Evaluates arithmetic and percentage expressions with a safe recursive-descent parser.',
    triggers: ['calculate', 'compute', 'solve', 'percent', 'math', 'tip', 'discount'],
    toolSequence: ['calculate'],
    builtIn: true,
    uses: 0,
    successCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'skill-memory-recall',
    name: 'Ranked Memory Recall',
    description: 'Searches persistent cross-session facts using token & prefix relevance scoring.',
    triggers: ['remember', 'memory', 'recall', 'stored', 'facts', 'preference'],
    toolSequence: ['read_memory'],
    builtIn: true,
    uses: 0,
    successCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'skill-notes-audit',
    name: 'Tasks & Notes Audit',
    description: 'Retrieves pending priorities and saved notes matching your query.',
    triggers: ['notes', 'tasks', 'pending', 'todo', 'checklist', 'agenda'],
    toolSequence: ['read_notes'],
    builtIn: true,
    uses: 0,
    successCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'skill-grounded-research',
    name: 'Cited Web Brief',
    description: 'Fetches, sanitizes, and deduplicates live web sources before synthesis.',
    triggers: ['search', 'latest', 'news', 'lookup', 'price', 'chipset', 'compare', 'online'],
    toolSequence: ['web_search'],
    builtIn: true,
    uses: 0,
    successCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'skill-briefing-bundle',
    name: 'Memory + Notes Briefing',
    description: 'Queries persistent memory and pending tasks in parallel for a unified overview.',
    triggers: ['briefing', 'overview', 'summary', 'status', 'dashboard', 'recall'],
    toolSequence: ['read_memory', 'read_notes'],
    builtIn: true,
    uses: 0,
    successCount: 0,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export function extractSkillTokens(text: string): string[] {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return Array.from(new Set(cleaned));
}

export function matchProceduralSkill(
  query: string,
  skills: ProceduralSkill[],
  toolHintSequence?: string[]
): ProceduralSkill | null {
  const tokens = extractSkillTokens(query);
  let bestSkill: ProceduralSkill | null = null;
  let bestScore = 0;

  for (const skill of skills) {
    let score = 0;

    // Exact tool-sequence match (strongest signal for Hermes procedural reuse)
    if (toolHintSequence && toolHintSequence.length > 0 && skill.toolSequence.length > 0) {
      const targetKey = toolHintSequence.join('->');
      const skillKey = skill.toolSequence.join('->');
      if (targetKey === skillKey) {
        score += 5;
      } else if (toolHintSequence.every((t) => skill.toolSequence.includes(t))) {
        score += 2.5;
      }
    }

    // Trigger overlap scoring
    const lowerQuery = query.toLowerCase();
    for (const trigger of skill.triggers) {
      const trig = trigger.toLowerCase();
      if (tokens.includes(trig)) {
        score += 2;
      } else if (trig.length >= 4 && lowerQuery.includes(trig)) {
        score += 1.25;
      }
    }

    // Slight boost for proven learned skills
    if (!skill.builtIn && skill.successCount > 0) {
      const rate = skill.uses > 0 ? skill.successCount / skill.uses : 1;
      score += Math.min(1, rate * 0.6);
    }

    if (score > bestScore && score >= 2) {
      bestScore = score;
      bestSkill = skill;
    }
  }

  return bestSkill;
}

export function pruneStaleSkills(
  skills: ProceduralSkill[],
  maxLearned = MAX_LEARNED_SKILLS
): ProceduralSkill[] {
  const builtIns = skills.filter((s) => s.builtIn);
  const learned = skills
    .filter((s) => !s.builtIn)
    .sort((a, b) => {
      const aScore = a.successCount * 2 + (a.uses > 0 ? a.successCount / a.uses : 0);
      const bScore = b.successCount * 2 + (b.uses > 0 ? b.successCount / b.uses : 0);
      if (bScore !== aScore) return bScore - aScore;
      return b.updatedAt.localeCompare(a.updatedAt);
    })
    .slice(0, maxLearned);
  return [...builtIns, ...learned];
}

export function recordSkillOutcome(
  skills: ProceduralSkill[],
  skillId: string,
  succeeded: boolean
): ProceduralSkill[] {
  const now = new Date().toISOString();
  return skills.map((s) =>
    s.id === skillId
      ? {
          ...s,
          uses: s.uses + 1,
          successCount: s.successCount + (succeeded ? 1 : 0),
          updatedAt: now,
        }
      : s
  );
}

/**
 * Hermes-style closed-loop crystallization:
 * Packages a successful multi-step tool sequence into a reusable procedural skill
 * (or reinforces the existing skill if the same sequence already exists).
 */
export function crystallizeSkillFromWorkflow(params: {
  existingSkills: ProceduralSkill[];
  query: string;
  toolSequence: string[];
  allSucceeded: boolean;
}): {
  updatedSkills: ProceduralSkill[];
  crystallized: ProceduralSkill | null;
} {
  const uniqueSeq = params.toolSequence.filter(Boolean);
  if (!params.allSucceeded || uniqueSeq.length < 2) {
    return { updatedSkills: params.existingSkills, crystallized: null };
  }

  const seqKey = uniqueSeq.join('->');
  const existing = params.existingSkills.find((s) => s.toolSequence.join('->') === seqKey);
  const now = new Date().toISOString();

  if (existing) {
    const newTriggers = Array.from(
      new Set([...existing.triggers, ...extractSkillTokens(params.query).slice(0, 4)])
    ).slice(0, 14);
    const updated = params.existingSkills.map((s) =>
      s.id === existing.id
        ? {
            ...s,
            triggers: newTriggers,
            uses: s.uses + 1,
            successCount: s.successCount + 1,
            updatedAt: now,
          }
        : s
    );
    return {
      updatedSkills: pruneStaleSkills(updated),
      crystallized: existing.builtIn ? null : { ...existing, triggers: newTriggers, uses: existing.uses + 1, successCount: existing.successCount + 1, updatedAt: now },
    };
  }

  const tokens = extractSkillTokens(params.query).slice(0, 6);
  const prettyTools = uniqueSeq.map((t) => t.replace(/_/g, ' ')).join(' + ');
  const idSlug = uniqueSeq.join('-').replace(/[^a-z0-9-]/gi, '').slice(0, 40);
  const newSkill: ProceduralSkill = {
    id: `learned-${idSlug}-${Date.now().toString(36)}`,
    name: `Workflow: ${prettyTools}`,
    description: `Auto-learned multi-step procedure executing ${seqKey}.`,
    triggers: tokens.length > 0 ? tokens : uniqueSeq,
    toolSequence: uniqueSeq,
    builtIn: false,
    uses: 1,
    successCount: 1,
    createdAt: now,
    updatedAt: now,
  };

  return {
    updatedSkills: pruneStaleSkills([...params.existingSkills, newSkill]),
    crystallized: newSkill,
  };
}
