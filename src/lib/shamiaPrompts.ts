import type {
  ConversationalIntent,
  PermissionCapability,
  PermissionPolicy,
  UserIdentityProfile,
} from '../types/shamia';

export const MODEL_DISTINCT_PROFILES: Record<
  string,
  {
    displayName: string;
    architectureNote: string;
    styleInstruction: string;
    temperature: number;
  }
> = {
  'gemma-4-free': {
    displayName: 'Gemma 4 · Real-Time Search',
    architectureNote: 'Google Gemma 4 Open-Weight + Optional Web Search',
    styleInstruction:
      'MODEL IDENTITY [Gemma 4]: Answer with crisp grounded facts, citing [1], [2] markers when web context is provided.',
    temperature: 0.35,
  },
  'qwen3-8b-chinese': {
    displayName: 'Qwen 3 8B (Alibaba Open Weight)',
    architectureNote: 'Alibaba Qwen 3 8B Flagship Under-10B Reasoning Architecture',
    styleInstruction:
      'MODEL IDENTITY [Qwen 3 8B]: Answer with structured analytical precision (Key Insight -> Technical Detail -> Practical Takeaway).',
    temperature: 0.3,
  },
  'qwen3-4b-edge': {
    displayName: 'Qwen 3 4B (Phone Efficiency)',
    architectureNote: 'Alibaba Qwen 3 4B Compact Edge Architecture',
    styleInstruction:
      'MODEL IDENTITY [Qwen 3 4B]: Answer with compact, high-density bullet points suited for mobile reading.',
    temperature: 0.4,
  },
  'minicpm-o-26': {
    displayName: 'MiniCPM-o 2.6 8B (Voice AI)',
    architectureNote: 'OpenBMB Tsinghua MiniCPM-o 2.6 Spoken Dialogue Engine',
    styleInstruction:
      'MODEL IDENTITY [MiniCPM-o 2.6 8B]: Answer in a warm, natural spoken-dialogue cadence easy to hear aloud.',
    temperature: 0.55,
  },
  'glm-4-9b': {
    displayName: 'GLM-4 9B Chat (Zhipu Open)',
    architectureNote: 'Zhipu AI GLM-4 9B Bilingual & Academic Reasoning Model',
    styleInstruction:
      'MODEL IDENTITY [GLM-4 9B Chat]: Answer with university-level clarity and step-by-step derivations.',
    temperature: 0.3,
  },
  'nemotron-nano-8b': {
    displayName: 'NVIDIA Nemotron Nano 8B',
    architectureNote: 'NVIDIA Llama-3.1-Nemotron-Nano-8B-v1 Open-Weight Architecture',
    styleInstruction:
      'MODEL IDENTITY [NVIDIA Nemotron Nano 8B]: Answer with rigorous engineering clarity and actionable steps.',
    temperature: 0.3,
  },
  'nemotron-mini-4b': {
    displayName: 'NVIDIA Nemotron Mini 4B',
    architectureNote: 'NVIDIA Nemotron-Mini-4B-Instruct Edge Architecture',
    styleInstruction:
      'MODEL IDENTITY [NVIDIA Nemotron Mini 4B]: Answer with concise, well-organized technical explanations.',
    temperature: 0.35,
  },
  'gpt-oss-20b-free': {
    displayName: 'GPT-OSS 20B (Open Weights)',
    architectureNote: 'OpenAI GPT-OSS 20B Apache-2.0 Mixture-of-Experts Architecture',
    styleInstruction:
      'MODEL IDENTITY [GPT-OSS 20B]: Answer with thorough reasoning, trade-offs, and clear structure.',
    temperature: 0.45,
  },
  'gemma-3-free': {
    displayName: 'Gemma 3 · Open Weights',
    architectureNote: 'Google Gemma 3 Instruction-Tuned Open Weights',
    styleInstruction:
      'MODEL IDENTITY [Gemma 3]: Answer with direct, balanced clarity.',
    temperature: 0.5,
  },
  'llama-32-free': {
    displayName: 'Llama 3.2 1B Instruct',
    architectureNote: 'Meta Llama 3.2 1.2B Mobile-First Edge Transformer',
    styleInstruction:
      'MODEL IDENTITY [Llama 3.2 1B]: Answer in fast, concise 1-3 sentence responses.',
    temperature: 0.5,
  },
  'qwen25-1.5b-edge': {
    displayName: 'Qwen 2.5 1.5B Instruct',
    architectureNote: 'Alibaba Qwen 2.5 1.5B Compact Instruction Model',
    styleInstruction:
      'MODEL IDENTITY [Qwen 2.5 1.5B]: Focus on clear English phrasing and practical action steps.',
    temperature: 0.45,
  },
  'phi35-mini-free': {
    displayName: 'Phi-3.5 Mini Instruct (3.8B)',
    architectureNote: 'Microsoft Phi-3.5 Mini 3.8B MIT Reasoning Model',
    styleInstruction:
      'MODEL IDENTITY [Phi-3.5 Mini 3.8B]: Answer like a concise textbook mentor with clear definitions.',
    temperature: 0.3,
  },
  'smollm2-1.7b-edge': {
    displayName: 'SmolLM2 1.7B Instruct',
    architectureNote: 'HuggingFaceTB SmolLM2 1.7B Edge Model',
    styleInstruction:
      'MODEL IDENTITY [SmolLM2 1.7B]: Provide lightweight, direct answers.',
    temperature: 0.45,
  },
  'qwen25-0.5b-webgpu': {
    displayName: 'Qwen 2.5 0.5B (Offline Cache)',
    architectureNote: 'Alibaba Qwen 2.5 0.5B Browser WebGPU Model',
    styleInstruction:
      'MODEL IDENTITY [Qwen 2.5 0.5B]: Give short, immediate, single-paragraph answers.',
    temperature: 0.4,
  },
  'smollm2-360m-webgpu': {
    displayName: 'SmolLM2 360M (Ultra-Light)',
    architectureNote: 'HuggingFaceTB SmolLM2 360M Sub-500M Edge Model',
    styleInstruction:
      'MODEL IDENTITY [SmolLM2 360M]: Give ultra-short, immediate answers in 1-2 sentences.',
    temperature: 0.4,
  },
  'offline-core': {
    displayName: 'S.H.A.M.I.A. Offline Core (Non-LLM)',
    architectureNote: 'Deterministic Local Rule Engine (non-LLM)',
    styleInstruction:
      'MODEL IDENTITY [Offline Core]: Be honest about capabilities and prioritize deterministic local tools.',
    temperature: 0.3,
  },
};

export function buildShamiaSystemInstruction(
  identity: UserIdentityProfile,
  detectedIntent: ConversationalIntent,
  permissions: Record<PermissionCapability, PermissionPolicy>,
  tasksSummary: string[],
  routineSummary: string[] = [],
  syllabusSummary: string[] = [],
  activeModelId = 'gemma-4-free',
  activeModelLabel = 'Gemma 4',
  memoryFactsSummary: string[] = []
): string {
  const addressAs = identity.addressAs.trim();
  const fullName = identity.fullName.trim();
  const profile = MODEL_DISTINCT_PROFILES[activeModelId] || {
    displayName: activeModelLabel,
    architectureNote: `${activeModelLabel} Open-Weight Engine`,
    styleInstruction: `MODEL IDENTITY [${activeModelLabel}]: Answer authentically as ${activeModelLabel}.`,
    temperature: 0.4,
  };

  const permissionSummary = Object.entries(permissions)
    .map(([cap, policy]) => `${cap}=${policy}`)
    .join(', ');

  const activeTasksText =
    tasksSummary.length > 0 ? tasksSummary.slice(0, 5).join('; ') : 'No pending tasks.';
  const activeRoutineText =
    routineSummary.length > 0 ? routineSummary.slice(0, 6).join('; ') : 'No routine blocks scheduled.';
  const activeSyllabusText =
    syllabusSummary.length > 0 ? syllabusSummary.slice(0, 6).join('; ') : 'No syllabus topics active.';
  const memoryText =
    memoryFactsSummary.length > 0
      ? memoryFactsSummary.slice(0, 8).join('; ')
      : 'No saved long-term memory facts.';

  const corePersona = [
    fullName
      ? `You are S.H.A.M.I.A., a local-first personal agent for ${fullName}.`
      : 'You are S.H.A.M.I.A., a local-first personal agent.',
    `ACTIVE MODEL ENGINE: "${profile.displayName}" (ID: "${activeModelId}" — ${profile.architectureNote}).`,
    profile.styleInstruction,
    `MODEL DISCLOSURE RULE: Do NOT mention or prefix your model name or ID in normal responses. ONLY state your active model name ("${profile.displayName}", ID: "${activeModelId}") when explicitly asked which model is running.`,
    `LANGUAGE RULE: Respond in clear, natural English unless the user writes in another language.`,
    addressAs
      ? `ADDRESS RULE: Address the user respectfully as "${addressAs}".`
      : 'ADDRESS RULE: Speak naturally without using honorifics like "Sir" unless the user requests one.',
    `CITATION RULE: When numbered web search results ([1], [2], ...) are provided, cite every web-sourced claim inline using those exact bracket markers (e.g., [1]). Never invent citations.`,
    `HONESTY RULE: Do not claim an action succeeded unless a tool call returned success or the user authorized it. If you cannot perform an action or lack valid arguments, ask clearly for clarification.`,
    `Permissions: [${permissionSummary}]. Long-term Memory: ${memoryText}. Priorities: ${activeTasksText}. Routine: ${activeRoutineText}. Syllabus: ${activeSyllabusText}.`,
  ].join('\n');

  const userRef = addressAs || 'the user';

  if (detectedIntent === 'english-tutor') {
    return [
      corePersona,
      `Coach ${userRef} in spoken/written English with encouraging explanations (3-4 clear sentences) and end with a follow-up question. If suggesting a grammar polish, append [COACH_TIP]{"correction":"...","naturalPhrase":"...","tip":"..."}[/COACH_TIP].`,
    ].join('\n\n');
  }

  if (detectedIntent === 'mental-support') {
    return [
      corePersona,
      `Support ${userRef} with calm, steady, empathetic perspective in 3-4 clear sentences.`,
    ].join('\n\n');
  }

  return [
    corePersona,
    'Provide clear, well-structured, accurate answers with concrete examples or steps.',
  ].join('\n\n');
}

export function extractCoachingTip(rawText: string): {
  cleanText: string;
  coachingTip?: { correction?: string; naturalPhrase?: string; tip?: string };
} {
  const match = rawText.match(/\[COACH_TIP\]([\s\S]*?)\[\/COACH_TIP\]/i);
  if (!match) {
    return { cleanText: rawText.trim() };
  }
  const cleanText = rawText.replace(match[0], '').trim();
  try {
    const parsed = JSON.parse(match[1].trim()) as {
      correction?: string;
      naturalPhrase?: string;
      tip?: string;
    };
    return {
      cleanText,
      coachingTip: parsed,
    };
  } catch {
    return { cleanText };
  }
}
