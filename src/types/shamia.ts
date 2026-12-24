export type ConversationalIntent = 'general' | 'english-tutor' | 'mental-support' | 'device-action';

export type ShamiaVoiceGender = 'female' | 'male';

export type AIEngineTier = 'offline-core' | 'webgpu-local' | 'ollama-local' | 'cloud-free';

export type RuntimeMode =
  | 'OFFLINE_CORE'
  | 'LITERT_LOCAL'
  | 'OLLAMA_LOCAL'
  | 'CLOUD_API'
  | 'WEB_GROUNDED';

export type BatteryImpactClass = 'low' | 'medium' | 'high';

export type PermissionCapability =
  | 'dial_contact'
  | 'open_app'
  | 'play_music'
  | 'set_alarm'
  | 'device_control'
  | 'manage_memory'
  | 'microphone';

export type PermissionPolicy = 'ask' | 'always' | 'deny';

export type DeviceActionType =
  | 'dial_contact'
  | 'open_app'
  | 'play_music'
  | 'set_alarm'
  | 'toggle_wifi'
  | 'toggle_bluetooth'
  | 'toggle_dnd'
  | 'toggle_flashlight'
  | 'set_brightness'
  | 'add_task'
  | 'complete_task'
  | 'clear_completed_tasks'
  | 'add_note';

export type VoiceGender = 'female' | 'male';

export interface UserIdentityProfile {
  fullName: string;
  addressAs: string;
}

export interface DeviceControlState {
  wifi: boolean;
  bluetooth: boolean;
  dnd: boolean;
  flashlight: boolean;
  brightness: number; // 25 to 100
}

export interface OpenSourceModelSpec {
  id: string;
  name: string;
  shortName?: string;
  provider: string;
  params: string;
  sizeLabel: string;
  minRamGb: number;
  estimatedSizeMb?: number;
  batteryImpact?: BatteryImpactClass;
  verificationStatus?: 'verified' | 'experimental';
  chipsetNote?: string;
  runtime: 'built-in' | 'webgpu' | 'ollama' | 'cloud';
  hfRepo?: string;
  ollamaTag?: string;
  family?:
    | 'gemma'
    | 'llama'
    | 'qwen'
    | 'smollm'
    | 'deepseek'
    | 'phi'
    | 'gpt-oss'
    | 'glm'
    | 'minicpm'
    | 'nemotron'
    | 'offline'
    | 'custom';
  freeOnlineAvailable?: boolean;
  summary: string;
  smartphoneReady: boolean;
}

export interface OfflineVoiceModelSpec {
  id: string;
  name: string;
  kind: 'stt' | 'tts';
  provider: string;
  sizeLabel: string;
  minRamGb: number;
  hfRepo: string;
  summary: string;
}

export interface PermissionRule {
  capability: PermissionCapability;
  label: string;
  description: string;
  policy: PermissionPolicy;
}

export interface PendingAction {
  id: string;
  type: DeviceActionType;
  capability: PermissionCapability;
  title: string;
  detail: string;
  payload: Record<string, string | number | boolean>;
  status: 'pending' | 'approved' | 'denied' | 'blocked';
  createdAt: string;
}

export interface CoachingTip {
  correction?: string;
  naturalPhrase?: string;
  tip?: string;
}

export interface GroundingLink {
  title: string;
  uri: string;
  source?: string;
  snippet?: string;
  index?: number;
}

export type ModelExecutionProvider =
  | 'webgpu-onnx'
  | 'ollama-local'
  | 'nvidia-nim'
  | 'huggingface-router'
  | 'openrouter'
  | 'google-gemma-api'
  | 'google-gemini-fallback'
  | 'offline-core';

export interface ModelExecutionProvenance {
  requestedModelId: string;
  requestedModelLabel: string;
  executedProvider: ModelExecutionProvider;
  executedModelId: string;
  exactWeightsVerified: boolean;
  strictMode: boolean;
  blockedByStrictMode?: boolean;
  verificationNote: string;
}

export interface ProceduralSkill {
  id: string;
  name: string;
  description: string;
  triggers: string[];
  toolSequence: string[];
  builtIn: boolean;
  uses: number;
  successCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AgentStepTrace {
  step: number;
  phase: 'skill' | 'plan' | 'tool_call' | 'observe' | 'reflect' | 'crystallize' | 'final';
  summary: string;
  toolName?: string;
  argsJson?: string;
  status?: 'ok' | 'error' | 'blocked' | 'pending-approval' | 'retried';
  observation?: string;
  durationMs?: number;
}

export interface AgentTrace {
  plan: string;
  steps: AgentStepTrace[];
  toolCallCount: number;
  maxToolCalls: number;
  retries: number;
  matchedSkillId?: string;
  matchedSkillName?: string;
  crystallizedSkillName?: string;
  parallelBatches?: number;
  deduplicatedCalls?: number;
  totalDurationMs?: number;
  stoppedReason?: 'completed' | 'max-steps' | 'aborted' | 'timeout' | 'awaiting-permission' | 'error';
}

export interface ResponseMetrics {
  elapsedMs: number;
  approxTokens: number;
  tokensPerSec?: number;
}

export interface MemoryFact {
  id: string;
  key: string;
  value: string;
  category: 'preference' | 'fact' | 'academic' | 'personal';
  createdAt: string;
  updatedAt: string;
}

export interface HudMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  intent?: ConversationalIntent;
  source?:
    | 'offline-core'
    | 'webgpu-local'
    | 'ollama-local'
    | 'cloud-gemini'
    | 'cloud-research'
    | 'permission-gate';
  runtimeMode?: RuntimeMode;
  modelLabel?: string;
  provenance?: ModelExecutionProvenance;
  agentTrace?: AgentTrace;
  metrics?: ResponseMetrics;
  pendingAction?: PendingAction;
  coachingTip?: CoachingTip;
  showBreathingTool?: boolean;
  groundingLinks?: GroundingLink[];
  isError?: boolean;
  retryPrompt?: string;
}

export interface TaskItem {
  id: string;
  title: string;
  priority: 'high' | 'normal';
  completed: boolean;
  createdAt: string;
}

export interface NoteItem {
  id: string;
  content: string;
  createdAt: string;
}

export interface AlarmItem {
  id: string;
  label: string;
  triggerAt: number;
  triggered: boolean;
}

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  mood: 'focus' | 'energize' | 'calm';
  bpm: number;
  baseFreq: number;
  chord: number[];
}

export interface RoutineItem {
  id: string;
  timeLabel: string;
  title: string;
  category: 'routine' | 'class' | 'study';
  completed: boolean;
}

export interface SyllabusItem {
  id: string;
  courseCode: string;
  courseTitle: string;
  topic: string;
  examNote?: string;
  completed: boolean;
}

export type CoreVisualState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'awaiting-permission';

export type VoicePersona = 'female' | 'male';
