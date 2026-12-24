import type {
  AlarmItem,
  DeviceControlState,
  MemoryFact,
  MusicTrack,
  NoteItem,
  OfflineVoiceModelSpec,
  OpenSourceModelSpec,
  PermissionCapability,
  PermissionPolicy,
  PermissionRule,
  RoutineItem,
  SyllabusItem,
  TaskItem,
  UserIdentityProfile,
} from '../types/shamia';

export const SYSTEM_NAME = 'S.H.A.M.I.A.';
export const SYSTEM_MEANING = 'Local-First Personal Agent & Device Assistant';
export const AUTHOR_NAME = 'Md Shabbir Mia';
export const AUTHOR_EMAIL = 'shabbirmia520@gmail.com';

let idCounter = 0;

/**
 * Generates collision-free identifiers even when multiple items are created
 * within the same millisecond (e.g. inside an agent loop or batched state updates).
 */
export function createSafeId(prefix: string): string {
  idCounter += 1;
  const rand =
    typeof globalThis !== 'undefined' &&
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now()}-${idCounter}-${rand}`;
}

export const DEFAULT_USER_IDENTITY: UserIdentityProfile = {
  fullName: '',
  addressAs: '',
};

export const DEFAULT_DEVICE_CONTROLS: DeviceControlState = {
  wifi: true,
  bluetooth: true,
  dnd: false,
  flashlight: false,
  brightness: 100,
};

export const OPEN_SOURCE_MODEL_CATALOG: OpenSourceModelSpec[] = [
  {
    id: 'gemma-4-free',
    name: 'Gemma 4 · Real-Time Search',
    shortName: 'Gemma 4',
    provider: 'Google · Open Weights + Optional Search',
    params: '4B – 27B Cloud',
    sizeLabel: 'Cloud API (Key Required) / ~2.5 GB Local',
    minRamGb: 4,
    estimatedSizeMb: 2500,
    batteryImpact: 'medium',
    verificationStatus: 'verified',
    chipsetNote: '4nm / 6nm Ready',
    runtime: 'cloud',
    family: 'gemma',
    freeOnlineAvailable: true,
    hfRepo: 'onnx-community/gemma-3-1b-it-ONNX',
    ollamaTag: 'gemma3:4b',
    summary:
      'Gemma open-weight model family with optional live web search grounding and device tool integration.',
    smartphoneReady: true,
  },
  {
    id: 'gemma-3-free',
    name: 'Gemma 3 · Open Weights',
    shortName: 'Gemma 3',
    provider: 'Google Open Source',
    params: '1B – 4B',
    sizeLabel: 'Cloud API / ~1.4 GB Q4',
    minRamGb: 2,
    estimatedSizeMb: 1400,
    batteryImpact: 'low',
    verificationStatus: 'verified',
    chipsetNote: '6nm+ / 4nm Ready',
    runtime: 'cloud',
    family: 'gemma',
    freeOnlineAvailable: true,
    hfRepo: 'onnx-community/gemma-3-1b-it-ONNX',
    ollamaTag: 'gemma3:1b',
    summary:
      'Compact open-weight model runnable via Google API, browser ONNX cache, or local Ollama.',
    smartphoneReady: true,
  },
  {
    id: 'qwen25-0.5b-webgpu',
    name: 'Qwen 2.5 0.5B (Offline Cache)',
    shortName: 'Qwen 2.5 0.5B',
    provider: 'Browser WebGPU / WASM',
    params: '0.5B',
    sizeLabel: '~390 MB Cache',
    minRamGb: 2,
    estimatedSizeMb: 390,
    batteryImpact: 'low',
    verificationStatus: 'verified',
    chipsetNote: 'Any 6nm+ Phone',
    runtime: 'webgpu',
    family: 'qwen',
    hfRepo: 'onnx-community/Qwen2.5-0.5B-Instruct',
    ollamaTag: 'qwen2.5:0.5b',
    summary:
      'Download once into browser cache and run offline on mobile or desktop via WebGPU/WASM.',
    smartphoneReady: true,
  },
  {
    id: 'smollm2-360m-webgpu',
    name: 'SmolLM2 360M (Ultra-Light)',
    shortName: 'SmolLM2 360M',
    provider: 'Browser WebGPU / WASM',
    params: '0.36B',
    sizeLabel: '~260 MB Cache',
    minRamGb: 2,
    estimatedSizeMb: 260,
    batteryImpact: 'low',
    verificationStatus: 'verified',
    chipsetNote: 'Any Phone',
    runtime: 'webgpu',
    family: 'smollm',
    hfRepo: 'HuggingFaceTB/SmolLM2-360M-Instruct',
    ollamaTag: 'smollm2:360m',
    summary:
      'Ultra-compact open model built to run offline on entry-level hardware with low battery draw.',
    smartphoneReady: true,
  },
  {
    id: 'offline-core',
    name: 'S.H.A.M.I.A. Offline Core (Non-LLM)',
    shortName: 'Offline Core',
    provider: 'Built-In Rule Engine / Optional DeepSeek-R1 1.5B',
    params: 'Rule Engine (0 MB) / Optional 1.5B ONNX',
    sizeLabel: '0 MB Instant · Optional ~1.0 GB Q4',
    minRamGb: 1,
    estimatedSizeMb: 0,
    batteryImpact: 'low',
    verificationStatus: 'verified',
    chipsetNote: 'Any Device',
    runtime: 'built-in',
    family: 'deepseek',
    hfRepo: 'onnx-community/DeepSeek-R1-Distill-Qwen-1.5B-ONNX',
    ollamaTag: 'deepseek-r1:1.5b',
    summary:
      'Deterministic local rule engine (not an LLM) for device controls, math, alarms, tasks, and notes. Optional DeepSeek-R1 1.5B ONNX weights available for real on-device generation.',
    smartphoneReady: true,
  },
  {
    id: 'qwen3-8b-chinese',
    name: 'Qwen 3 8B (Chinese Open Weight)',
    shortName: 'Qwen 3 8B',
    provider: 'Alibaba Apache 2.0',
    params: '8B',
    sizeLabel: 'API / ~4.8 GB Q4 Ollama',
    minRamGb: 8,
    estimatedSizeMb: 4800,
    batteryImpact: 'high',
    verificationStatus: 'experimental',
    chipsetNote: '8GB+ RAM · Ollama/API',
    runtime: 'cloud',
    family: 'qwen',
    freeOnlineAvailable: true,
    ollamaTag: 'qwen3:8b',
    summary:
      '8B reasoning model via NVIDIA NIM, HuggingFace Router, OpenRouter, or local Ollama (not verified for browser ONNX).',
    smartphoneReady: true,
  },
  {
    id: 'qwen3-4b-edge',
    name: 'Qwen 3 4B (Phone Efficiency)',
    shortName: 'Qwen 3 4B',
    provider: 'Alibaba Apache 2.0',
    params: '4B',
    sizeLabel: 'API / ~2.4 GB Q4',
    minRamGb: 4,
    estimatedSizeMb: 2400,
    batteryImpact: 'medium',
    verificationStatus: 'experimental',
    chipsetNote: '4GB+ RAM · ONNX/Ollama',
    runtime: 'cloud',
    family: 'qwen',
    freeOnlineAvailable: true,
    hfRepo: 'onnx-community/Qwen3-4B-ONNX',
    ollamaTag: 'qwen3:4b',
    summary:
      'Compact 4B open-weight model suited for mid-to-flagship devices via ONNX, Ollama, or API key.',
    smartphoneReady: true,
  },
  {
    id: 'minicpm-o-26',
    name: 'MiniCPM-o 2.6 8B (Voice AI)',
    shortName: 'MiniCPM-o 2.6',
    provider: 'OpenBMB Tsinghua Open Source',
    params: '8B',
    sizeLabel: 'API / ~4.9 GB Q4 Ollama',
    minRamGb: 8,
    estimatedSizeMb: 4900,
    batteryImpact: 'high',
    verificationStatus: 'experimental',
    chipsetNote: '8GB+ RAM · Ollama/HF',
    runtime: 'cloud',
    family: 'minicpm',
    freeOnlineAvailable: true,
    ollamaTag: 'minicpm-o2.6',
    summary:
      'Experimental 8B spoken-dialogue model requiring HuggingFace token or local Ollama.',
    smartphoneReady: true,
  },
  {
    id: 'glm-4-9b',
    name: 'GLM-4 9B Chat (Zhipu Open)',
    shortName: 'GLM-4 9B',
    provider: 'Zhipu AI Apache 2.0',
    params: '9B',
    sizeLabel: 'API / ~5.3 GB Q4 Ollama',
    minRamGb: 8,
    estimatedSizeMb: 5300,
    batteryImpact: 'high',
    verificationStatus: 'experimental',
    chipsetNote: '8GB+ RAM · Ollama/API',
    runtime: 'cloud',
    family: 'glm',
    freeOnlineAvailable: true,
    ollamaTag: 'glm4:9b',
    summary:
      'Experimental 9B model for reasoning and coding; requires API key or Termux/desktop Ollama.',
    smartphoneReady: true,
  },
  {
    id: 'nemotron-nano-8b',
    name: 'NVIDIA Nemotron Nano 8B',
    shortName: 'Nemotron 8B',
    provider: 'NVIDIA Open Model License',
    params: '8B',
    sizeLabel: 'NVIDIA NIM / HF / ~4.7 GB Ollama',
    minRamGb: 8,
    estimatedSizeMb: 4700,
    batteryImpact: 'high',
    verificationStatus: 'experimental',
    chipsetNote: '8GB+ RAM · Ollama/NIM',
    runtime: 'cloud',
    family: 'nemotron',
    freeOnlineAvailable: true,
    ollamaTag: 'nemotron-mini',
    summary:
      'NVIDIA open-weight 8B model via NVIDIA NIM, HuggingFace Router, OpenRouter, or local Ollama.',
    smartphoneReady: true,
  },
  {
    id: 'nemotron-mini-4b',
    name: 'NVIDIA Nemotron Mini 4B',
    shortName: 'Nemotron 4B',
    provider: 'NVIDIA Open Model License',
    params: '4B',
    sizeLabel: 'NVIDIA NIM / HF / ~2.3 GB Ollama',
    minRamGb: 4,
    estimatedSizeMb: 2300,
    batteryImpact: 'medium',
    verificationStatus: 'experimental',
    chipsetNote: '4GB+ RAM · Ollama/NIM',
    runtime: 'cloud',
    family: 'nemotron',
    freeOnlineAvailable: true,
    ollamaTag: 'nemotron-mini:4b',
    summary:
      'Pruned 4B NVIDIA model via NVIDIA NIM, HuggingFace Router, OpenRouter, or local Ollama.',
    smartphoneReady: true,
  },
  {
    id: 'gpt-oss-20b-free',
    name: 'GPT-OSS 20B (Open Weights)',
    shortName: 'GPT-OSS 20B',
    provider: 'OpenAI Apache 2.0',
    params: '20B MoE',
    sizeLabel: 'API / ~13 GB Ollama',
    minRamGb: 16,
    estimatedSizeMb: 13000,
    batteryImpact: 'high',
    verificationStatus: 'experimental',
    chipsetNote: '16GB+ Local / API',
    runtime: 'cloud',
    family: 'gpt-oss',
    freeOnlineAvailable: true,
    ollamaTag: 'gpt-oss:20b',
    summary:
      '20B MoE open-weight model; requires API key or 16GB+ RAM desktop Ollama.',
    smartphoneReady: false,
  },
  {
    id: 'llama-32-free',
    name: 'Llama 3.2 1B Instruct',
    shortName: 'Llama 3.2 1B',
    provider: 'Meta Open Source',
    params: '1.2B',
    sizeLabel: 'API / ~780 MB Q4',
    minRamGb: 2,
    estimatedSizeMb: 780,
    batteryImpact: 'low',
    verificationStatus: 'experimental',
    chipsetNote: '2GB+ RAM · ONNX/Ollama',
    runtime: 'cloud',
    family: 'llama',
    freeOnlineAvailable: true,
    hfRepo: 'onnx-community/Llama-3.2-1B-Instruct-q4f16',
    ollamaTag: 'llama3.2:1b',
    summary:
      'Compact 1B Meta model via API key, browser ONNX cache, or local Ollama.',
    smartphoneReady: true,
  },
  {
    id: 'qwen25-1.5b-edge',
    name: 'Qwen 2.5 1.5B Instruct',
    shortName: 'Qwen 2.5 1.5B',
    provider: 'Alibaba Apache 2.0',
    params: '1.5B',
    sizeLabel: 'API / ~980 MB Q4',
    minRamGb: 3,
    estimatedSizeMb: 980,
    batteryImpact: 'low',
    verificationStatus: 'experimental',
    chipsetNote: '3GB+ RAM · ONNX/Ollama',
    runtime: 'cloud',
    family: 'qwen',
    freeOnlineAvailable: true,
    hfRepo: 'onnx-community/Qwen2.5-1.5B-Instruct',
    ollamaTag: 'qwen2.5:1.5b',
    summary:
      '1.5B open-weight model for structured replies via ONNX, Ollama, or API.',
    smartphoneReady: true,
  },
  {
    id: 'phi35-mini-free',
    name: 'Phi-3.5 Mini Instruct',
    shortName: 'Phi-3.5 Mini',
    provider: 'Microsoft MIT Open Source',
    params: '3.8B Q4',
    sizeLabel: 'API / ~2.1 GB Q4',
    minRamGb: 6,
    estimatedSizeMb: 2100,
    batteryImpact: 'medium',
    verificationStatus: 'experimental',
    chipsetNote: '6GB+ RAM · ONNX/Ollama',
    runtime: 'cloud',
    family: 'phi',
    freeOnlineAvailable: true,
    hfRepo: 'onnx-community/Phi-3.5-mini-instruct-onnx-web',
    ollamaTag: 'phi3.5',
    summary:
      '3.8B MIT-licensed reasoning model via API key, ONNX, or local Ollama.',
    smartphoneReady: true,
  },
  {
    id: 'smollm2-1.7b-edge',
    name: 'SmolLM2 1.7B Instruct',
    shortName: 'SmolLM2 1.7B',
    provider: 'Hugging Face Apache 2.0',
    params: '1.7B',
    sizeLabel: 'API / ~1.0 GB',
    minRamGb: 3,
    estimatedSizeMb: 1000,
    batteryImpact: 'low',
    verificationStatus: 'experimental',
    chipsetNote: '3GB+ RAM · ONNX/Ollama',
    runtime: 'cloud',
    family: 'smollm',
    freeOnlineAvailable: true,
    hfRepo: 'HuggingFaceTB/SmolLM2-1.7B-Instruct',
    ollamaTag: 'smollm2:1.7b',
    summary:
      'Compact 1.7B open model tuned for low-power CPUs and local Ollama servers.',
    smartphoneReady: true,
  },
];

export const OPEN_SOURCE_VOICE_MODELS: OfflineVoiceModelSpec[] = [
  {
    id: 'whisper-tiny-en',
    name: 'Whisper Tiny.en (Offline Mic)',
    kind: 'stt',
    provider: 'OpenAI MIT · In-Browser ONNX',
    sizeLabel: '~45 MB Cache',
    minRamGb: 1,
    hfRepo: 'onnx-community/whisper-tiny.en',
    summary: 'Transcribes spoken voice locally inside the browser.',
  },
  {
    id: 'whisper-base-en',
    name: 'Whisper Base.en (HD Mic)',
    kind: 'stt',
    provider: 'OpenAI MIT · In-Browser ONNX',
    sizeLabel: '~85 MB Cache',
    minRamGb: 2,
    hfRepo: 'onnx-community/whisper-base.en',
    summary: 'Higher-accuracy offline English speech recognition.',
  },
  {
    id: 'whisper-small-en',
    name: 'Whisper Small.en (Pro Accuracy)',
    kind: 'stt',
    provider: 'OpenAI MIT · In-Browser ONNX',
    sizeLabel: '~240 MB Cache',
    minRamGb: 4,
    hfRepo: 'onnx-community/whisper-small.en',
    summary: 'High-accuracy local speech recognition for lectures and technical terms.',
  },
  {
    id: 'kokoro-82m-tts',
    name: 'Kokoro 82M (Offline Voice)',
    kind: 'tts',
    provider: 'Apache 2.0 · In-Browser ONNX',
    sizeLabel: '~85 MB Cache',
    minRamGb: 2,
    hfRepo: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    summary: 'Local neural voice synthesis cached inside the browser.',
  },
];

export const DEFAULT_PERMISSION_RULES: PermissionRule[] = [
  {
    capability: 'dial_contact',
    label: 'Phone Dialer',
    description: 'Place calls or open tel: links when you ask to dial a number.',
    policy: 'ask',
  },
  {
    capability: 'open_app',
    label: 'App Launcher',
    description: 'Open allowlisted web destinations (Spotify, Maps, Calendar, Gmail, GitHub).',
    policy: 'ask',
  },
  {
    capability: 'device_control',
    label: 'Device Controls',
    description: 'Toggle Wi-Fi, Bluetooth, Do Not Disturb, Flashlight, and Brightness.',
    policy: 'ask',
  },
  {
    capability: 'play_music',
    label: 'Music & Media',
    description: 'Start ambient audio playback and control the active track queue.',
    policy: 'ask',
  },
  {
    capability: 'set_alarm',
    label: 'Alarms & Timers',
    description: 'Arm countdown alarms and play audible chime alerts.',
    policy: 'ask',
  },
  {
    capability: 'manage_memory',
    label: 'Tasks, Notes & Memory',
    description: 'Save priorities, notes, and long-term memory facts in local storage.',
    policy: 'always',
  },
  {
    capability: 'microphone',
    label: 'Voice Microphone',
    description: 'Capture spoken commands via browser Speech Recognition or Whisper ONNX.',
    policy: 'ask',
  },
];

export const INITIAL_TASKS: TaskItem[] = [
  {
    id: 'task-1',
    title: 'Review daily schedule and focus priorities',
    priority: 'high',
    completed: false,
    createdAt: '2026-11-17T08:30:00.000Z',
  },
  {
    id: 'task-2',
    title: 'Practice 5 minutes of spoken English conversation',
    priority: 'normal',
    completed: false,
    createdAt: '2026-11-17T08:45:00.000Z',
  },
];

export const INITIAL_NOTES: NoteItem[] = [
  {
    id: 'note-1',
    content: 'All sensitive device actions are enforced at the executor layer by the Permission Vault.',
    createdAt: '2026-11-17T08:30:00.000Z',
  },
];

export const INITIAL_MEMORY_FACTS: MemoryFact[] = [
  {
    id: 'mem-1',
    key: 'Focus Areas',
    value: 'Computer Science (Algorithms, OS), spoken English fluency, and local-first AI tools',
    category: 'academic',
    createdAt: '2026-11-17T08:30:00.000Z',
    updatedAt: '2026-11-17T08:30:00.000Z',
  },
];

export const MUSIC_TRACKS: MusicTrack[] = [
  {
    id: 'track-obsidian-focus',
    title: 'Deep Focus Resonance',
    artist: 'S.H.A.M.I.A. Synth Engine',
    mood: 'focus',
    bpm: 92,
    baseFreq: 146.83,
    chord: [146.83, 220.0, 261.63, 329.63],
  },
  {
    id: 'track-midnight-drive',
    title: 'Steady Rhythm Pulse',
    artist: 'S.H.A.M.I.A. Synth Engine',
    mood: 'energize',
    bpm: 112,
    baseFreq: 130.81,
    chord: [130.81, 196.0, 246.94, 293.66],
  },
  {
    id: 'track-calm-horizon',
    title: 'Calm Horizon Breathing',
    artist: 'S.H.A.M.I.A. Synth Engine',
    mood: 'calm',
    bpm: 64,
    baseFreq: 110.0,
    chord: [110.0, 164.81, 220.0, 246.94],
  },
];

export function policiesRecordFromRules(
  rules: PermissionRule[]
): Record<PermissionCapability, PermissionPolicy> {
  return rules.reduce(
    (acc, rule) => {
      acc[rule.capability] = rule.policy;
      return acc;
    },
    {} as Record<PermissionCapability, PermissionPolicy>
  );
}

export function addTaskItem(
  tasks: TaskItem[],
  title: string,
  priority: 'high' | 'normal' = 'normal',
  id: string = createSafeId('task'),
  createdAt: string = new Date().toISOString()
): TaskItem[] {
  const clean = title.trim();
  if (!clean) return tasks;
  return [{ id, title: clean, priority, completed: false, createdAt }, ...tasks];
}

export function toggleTaskItem(tasks: TaskItem[], id: string): TaskItem[] {
  return tasks.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t));
}

export function clearCompletedTaskItems(tasks: TaskItem[]): TaskItem[] {
  return tasks.filter((t) => !t.completed);
}

export function addNoteItem(
  notes: NoteItem[],
  content: string,
  id: string = createSafeId('note'),
  createdAt: string = new Date().toISOString()
): NoteItem[] {
  const clean = content.trim();
  if (!clean) return notes;
  return [{ id, content: clean, createdAt }, ...notes];
}

export function deleteNoteItem(notes: NoteItem[], id: string): NoteItem[] {
  return notes.filter((n) => n.id !== id);
}

export function addMemoryFact(
  facts: MemoryFact[],
  key: string,
  value: string,
  category: MemoryFact['category'] = 'fact',
  id: string = createSafeId('mem'),
  nowIso: string = new Date().toISOString()
): MemoryFact[] {
  const cleanKey = key.trim();
  const cleanVal = value.trim();
  if (!cleanKey || !cleanVal) return facts;
  const existingIdx = facts.findIndex((f) => f.key.toLowerCase() === cleanKey.toLowerCase());
  if (existingIdx >= 0) {
    return facts.map((f, idx) =>
      idx === existingIdx ? { ...f, value: cleanVal, category, updatedAt: nowIso } : f
    );
  }
  return [{ id, key: cleanKey, value: cleanVal, category, createdAt: nowIso, updatedAt: nowIso }, ...facts];
}

export function updateMemoryFact(
  facts: MemoryFact[],
  id: string,
  patch: Partial<Pick<MemoryFact, 'key' | 'value' | 'category'>>,
  nowIso: string = new Date().toISOString()
): MemoryFact[] {
  return facts.map((f) => {
    if (f.id !== id) return f;
    return {
      ...f,
      key: patch.key !== undefined ? patch.key.trim() || f.key : f.key,
      value: patch.value !== undefined ? patch.value.trim() || f.value : f.value,
      category: patch.category ?? f.category,
      updatedAt: nowIso,
    };
  });
}

export function deleteMemoryFact(facts: MemoryFact[], id: string): MemoryFact[] {
  return facts.filter((f) => f.id !== id);
}

export function searchMemoryFacts(facts: MemoryFact[], query: string): MemoryFact[] {
  const q = query.trim().toLowerCase();
  if (!q) return facts;
  return facts.filter(
    (f) =>
      f.key.toLowerCase().includes(q) ||
      f.value.toLowerCase().includes(q) ||
      f.category.toLowerCase().includes(q)
  );
}

export function addAlarmItem(
  alarms: AlarmItem[],
  label: string,
  triggerAt: number,
  id: string = createSafeId('alarm')
): AlarmItem[] {
  return [...alarms, { id, label, triggerAt, triggered: false }];
}

export function dismissAlarmItem(alarms: AlarmItem[], id: string): AlarmItem[] {
  return alarms.filter((a) => a.id !== id);
}

export function formatCountdown(triggerAt: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((triggerAt - nowMs) / 1000));
  if (diffSec === 0) return '00:00';
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

export const INITIAL_ROUTINE: RoutineItem[] = [
  {
    id: 'routine-1',
    timeLabel: '07:30 AM',
    title: 'Morning Warmup & 10-Min English Speaking Practice',
    category: 'routine',
    completed: false,
  },
  {
    id: 'routine-2',
    timeLabel: '09:30 AM',
    title: 'University Lectures & Core Concept Notes',
    category: 'class',
    completed: false,
  },
  {
    id: 'routine-3',
    timeLabel: '07:30 PM',
    title: 'Deep Syllabus Revision & Past Questions',
    category: 'study',
    completed: false,
  },
];

export const INITIAL_SYLLABUS: SyllabusItem[] = [
  {
    id: 'syl-1',
    courseCode: 'CS-301',
    courseTitle: 'Algorithms & Data Structures',
    topic: 'Dynamic Programming, Graph Traversal & Complexity',
    examNote: 'Unit 3 · Midterm Focus',
    completed: false,
  },
  {
    id: 'syl-2',
    courseCode: 'CS-304',
    courseTitle: 'Operating Systems & Architecture',
    topic: 'Process Scheduling, Virtual Memory & 4nm/6nm SoC Basics',
    examNote: 'Unit 2 · Lab Next Week',
    completed: false,
  },
];

export function addRoutineItem(
  items: RoutineItem[],
  timeLabel: string,
  title: string,
  category: RoutineItem['category'] = 'study',
  id: string = createSafeId('routine')
): RoutineItem[] {
  const cleanTitle = title.trim();
  if (!cleanTitle) return items;
  return [
    ...items,
    {
      id,
      timeLabel: timeLabel.trim() || '08:00 AM',
      title: cleanTitle,
      category,
      completed: false,
    },
  ];
}

export function toggleRoutineItem(items: RoutineItem[], id: string): RoutineItem[] {
  return items.map((r) => (r.id === id ? { ...r, completed: !r.completed } : r));
}

export function deleteRoutineItem(items: RoutineItem[], id: string): RoutineItem[] {
  return items.filter((r) => r.id !== id);
}

export function addSyllabusItem(
  items: SyllabusItem[],
  courseCode: string,
  courseTitle: string,
  topic: string,
  examNote?: string,
  id: string = createSafeId('syl')
): SyllabusItem[] {
  const cleanCourse = courseTitle.trim();
  const cleanTopic = topic.trim();
  if (!cleanCourse && !cleanTopic) return items;
  return [
    {
      id,
      courseCode: courseCode.trim().toUpperCase() || 'COURSE',
      courseTitle: cleanCourse || cleanTopic,
      topic: cleanTopic || cleanCourse,
      examNote: examNote?.trim() || undefined,
      completed: false,
    },
    ...items,
  ];
}

export function toggleSyllabusItem(items: SyllabusItem[], id: string): SyllabusItem[] {
  return items.map((s) => (s.id === id ? { ...s, completed: !s.completed } : s));
}

export function deleteSyllabusItem(items: SyllabusItem[], id: string): SyllabusItem[] {
  return items.filter((s) => s.id !== id);
}

export function createDataExportPayload(snapshot: {
  identity: UserIdentityProfile;
  tasks: TaskItem[];
  notes: NoteItem[];
  alarms: AlarmItem[];
  routine: RoutineItem[];
  syllabus: SyllabusItem[];
  memoryFacts: MemoryFact[];
  permissions: PermissionRule[];
}): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      schemaVersion: 2,
      app: SYSTEM_NAME,
      ...snapshot,
    },
    null,
    2
  );
}
