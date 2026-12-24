import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CheckSquare,
  Cpu,
  Download,
  Globe,
  Layers,
  MessageSquare,
  Mic,
  MicOff,
  MoreVertical,
  RotateCcw,
  Send,
  Settings,
  ShieldCheck,
  Square,
  Trash2,
  User,
  Volume2,
  VolumeX,
  Waves,
  X,
} from 'lucide-react';
import { AccountIdentityModal } from './components/AccountIdentityModal';
import { HudMessageCard } from './components/HudMessageCard';
import { MediaBar } from './components/MediaBar';
import { MemoryAndPermissionsPanel, type PanelTab } from './components/MemoryAndPermissionsPanel';
import { QuantumCore } from './components/QuantumCore';
import { SettingsView } from './components/SettingsView';
import { planLocalToolCalls, runBoundedAgentLoop } from './lib/agentLoop';
import {
  createOfflineWhisperRecognizer,
  createVoiceRecognizer,
  shamiaAudio,
  speakShamia,
  stopSpeakingShamia,
  type VoiceRecognitionHandle,
} from './lib/audioEngine';
import {
  ACTION_TO_CAPABILITY,
  detectConversationalIntent,
  evaluatePermission,
  matchLocalIntent,
  resolveSupportedApp,
  shouldTriggerLiveSearch,
  validatePhoneNumber,
} from './lib/intentEngine';
import {
  addAlarmItem,
  addMemoryFact,
  addNoteItem,
  addRoutineItem,
  addSyllabusItem,
  addTaskItem,
  clearCompletedTaskItems,
  createDataExportPayload,
  createSafeId,
  DEFAULT_DEVICE_CONTROLS,
  DEFAULT_PERMISSION_RULES,
  DEFAULT_USER_IDENTITY,
  deleteMemoryFact,
  deleteNoteItem,
  deleteRoutineItem,
  deleteSyllabusItem,
  dismissAlarmItem,
  INITIAL_MEMORY_FACTS,
  INITIAL_NOTES,
  INITIAL_ROUTINE,
  INITIAL_SYLLABUS,
  INITIAL_TASKS,
  MUSIC_TRACKS,
  OPEN_SOURCE_MODEL_CATALOG,
  policiesRecordFromRules,
  SYSTEM_NAME,
  toggleRoutineItem,
  toggleSyllabusItem,
  toggleTaskItem,
  updateMemoryFact,
} from './lib/memoryStore';
import {
  buildStrictMismatchGuidance,
  createVerifiedProvenance,
  doesBackendModelMatch,
} from './lib/modelVerification';
import { generateOfflineCompanionReply } from './lib/offlineCompanion';
import {
  browserModelRunner,
  fetchLocalOllamaModels,
  loadCustomOpenSourceModels,
  offlineVoiceRunner,
  queryLocalOllama,
  runFreeWebSearch,
} from './lib/openSourceEngine';
import {
  formatAddressSuffix,
  formatGreeting,
  formatModelSelectorPillLabel,
  getRuntimeBadgeMeta,
  resolveActiveRuntimeMode,
} from './lib/runtimeMeta';
import { buildShamiaSystemInstruction } from './lib/shamiaPrompts';
import { DEFAULT_PROCEDURAL_SKILLS } from './lib/skillStore';
import { verifyActionPermissionAtExecutor } from './lib/toolExecutor';
import type {
  ServerModelVerifyEntry,
  ServerProviderStatus,
} from './components/OpenSourceModelHub';
import type {
  AgentTrace,
  AlarmItem,
  CoreVisualState,
  DeviceControlState,
  GroundingLink,
  HudMessage,
  MemoryFact,
  ModelExecutionProvenance,
  NoteItem,
  OpenSourceModelSpec,
  PendingAction,
  PermissionCapability,
  PermissionPolicy,
  PermissionRule,
  ProceduralSkill,
  ResponseMetrics,
  RoutineItem,
  RuntimeMode,
  SyllabusItem,
  TaskItem,
  UserIdentityProfile,
  VoicePersona,
} from './types/shamia';

type AppView = 'chat' | 'tasks' | 'models' | 'vault' | 'settings';

const STORAGE_KEYS = {
  tasks: 'shamia.tasks.v1',
  notes: 'shamia.notes.v1',
  alarms: 'shamia.alarms.v1',
  routine: 'shamia.routine.v1',
  syllabus: 'shamia.syllabus.v1',
  memoryFacts: 'shamia.memoryFacts.v1',
  skills: 'shamia.skills.v1',
  messages: 'shamia.messages.v2',
  draftInput: 'shamia.draftInput.v1',
  permissions: 'shamia.permissions.v1',
  identity: 'shamia.identity.v2',
  controls: 'shamia.controls.v1',
  modelId: 'shamia.model.v4',
  ollamaUrl: 'shamia.ollama.v1',
  strictModelMatch: 'shamia.strictModelMatch.v2',
  ensembleEnabled: 'shamia.ensembleEnabled.v1',
  ensembleModels: 'shamia.ensembleModels.v1',
  voicePersona: 'shamia.voicePersona.v1',
  webSearch: 'shamia.webSearch.v1',
  sfxEnabled: 'shamia.sfxEnabled.v1',
};

const MAX_PERSISTED_MESSAGES = 100;

function loadStoredJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveStoredJson<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function buildMetrics(startMs: number, text: string, exactTokens?: number): ResponseMetrics {
  const elapsedMs = Math.max(1, Date.now() - startMs);
  const approxTokens =
    typeof exactTokens === 'number' && exactTokens > 0
      ? exactTokens
      : Math.max(1, Math.round(text.split(/\s+/).filter(Boolean).length * 1.3));
  // Only report tok/s on realistic neural response timings
  const rawTps = elapsedMs >= 250 && approxTokens >= 8 ? approxTokens / (elapsedMs / 1000) : 0;
  const tokensPerSec = rawTps > 0 && rawTps <= 250 ? Math.round(rawTps * 10) / 10 : undefined;
  return { elapsedMs, approxTokens, tokensPerSec };
}

function defaultRuntimeForModel(model: OpenSourceModelSpec): RuntimeMode {
  if (model.runtime === 'built-in' || model.id === 'offline-core') return 'OFFLINE_CORE';
  if (model.runtime === 'webgpu') return 'LITERT_LOCAL';
  if (model.runtime === 'ollama') return 'OLLAMA_LOCAL';
  return 'CLOUD_API';
}

function createWelcomeMessage(addressAs: string, model: OpenSourceModelSpec): HudMessage {
  const runtimeMode = defaultRuntimeForModel(model);
  return {
    id: createSafeId('msg-welcome'),
    role: 'assistant',
    text: formatGreeting(addressAs),
    timestamp: new Date().toISOString(),
    modelLabel: model.name,
    source:
      runtimeMode === 'OFFLINE_CORE'
        ? 'offline-core'
        : runtimeMode === 'LITERT_LOCAL'
          ? 'webgpu-local'
          : runtimeMode === 'OLLAMA_LOCAL'
            ? 'ollama-local'
            : 'cloud-gemini',
    runtimeMode,
  };
}

interface StarterCard {
  title: string;
  subtitle: string;
  prompt: string;
  search?: boolean;
}

const STARTER_CARDS: StarterCard[] = [
  {
    title: 'Daily Briefing',
    subtitle: 'Recall saved memory and pending tasks in parallel',
    prompt: 'Give me a briefing of my memory and pending tasks.',
  },
  {
    title: 'Plan My Day',
    subtitle: 'Build a focused schedule from your routine & syllabus',
    prompt: 'Help me plan a focused study schedule for today.',
  },
  {
    title: 'Practice English',
    subtitle: 'Get natural phrasing and grammar feedback inline',
    prompt: 'Let us practice spoken English together.',
  },
  {
    title: 'Quick Math',
    subtitle: 'Exact offline arithmetic and percentage calculations',
    prompt: 'What is 25% of 400?',
  },
  {
    title: 'Calm Check-In',
    subtitle: 'Supportive reset with guided 4-4-6 breathing',
    prompt: 'I am feeling overwhelmed today and need a calm check-in.',
  },
  {
    title: '5-Min Focus Timer',
    subtitle: 'Set a quick browser countdown reminder',
    prompt: 'Set alarm in 5 minutes',
  },
];

function viewToPanelTab(view: AppView): PanelTab {
  switch (view) {
    case 'models':
      return 'models';
    case 'vault':
      return 'vault';
    case 'tasks':
    default:
      return 'memory';
  }
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('chat');
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false);
  const [confirmWipeInMenu, setConfirmWipeInMenu] = useState(false);

  const [identity, setIdentity] = useState<UserIdentityProfile>(() =>
    loadStoredJson(STORAGE_KEYS.identity, DEFAULT_USER_IDENTITY)
  );
  const [tasks, setTasks] = useState<TaskItem[]>(() =>
    loadStoredJson(STORAGE_KEYS.tasks, INITIAL_TASKS)
  );
  const [notes, setNotes] = useState<NoteItem[]>(() =>
    loadStoredJson(STORAGE_KEYS.notes, INITIAL_NOTES)
  );
  const [alarms, setAlarms] = useState<AlarmItem[]>(() =>
    loadStoredJson(STORAGE_KEYS.alarms, [])
  );
  const [routine, setRoutine] = useState<RoutineItem[]>(() =>
    loadStoredJson(STORAGE_KEYS.routine, INITIAL_ROUTINE)
  );
  const [syllabus, setSyllabus] = useState<SyllabusItem[]>(() =>
    loadStoredJson(STORAGE_KEYS.syllabus, INITIAL_SYLLABUS)
  );
  const [memoryFacts, setMemoryFacts] = useState<MemoryFact[]>(() =>
    loadStoredJson(STORAGE_KEYS.memoryFacts, INITIAL_MEMORY_FACTS)
  );
  const [skills, setSkills] = useState<ProceduralSkill[]>(() =>
    loadStoredJson(STORAGE_KEYS.skills, DEFAULT_PROCEDURAL_SKILLS)
  );
  const [permissions, setPermissions] = useState<PermissionRule[]>(() =>
    loadStoredJson(STORAGE_KEYS.permissions, DEFAULT_PERMISSION_RULES)
  );
  const [deviceControls, setDeviceControls] = useState<DeviceControlState>(() =>
    loadStoredJson(STORAGE_KEYS.controls, DEFAULT_DEVICE_CONTROLS)
  );
  const [selectedModelId, setSelectedModelId] = useState<string>(() =>
    loadStoredJson(STORAGE_KEYS.modelId, 'offline-core')
  );
  const [voicePersona, setVoicePersona] = useState<VoicePersona>(() =>
    loadStoredJson(STORAGE_KEYS.voicePersona, 'female')
  );
  const [ollamaUrl, setOllamaUrl] = useState<string>(() =>
    loadStoredJson(STORAGE_KEYS.ollamaUrl, 'http://127.0.0.1:11434')
  );
  const [webSearchEnabled, setWebSearchEnabled] = useState<boolean>(() =>
    loadStoredJson(STORAGE_KEYS.webSearch, false)
  );
  const [sfxEnabled, setSfxEnabled] = useState<boolean>(() =>
    loadStoredJson(STORAGE_KEYS.sfxEnabled, true)
  );
  const [ensembleEnabled, setEnsembleEnabled] = useState<boolean>(() =>
    loadStoredJson(STORAGE_KEYS.ensembleEnabled, false)
  );
  const [ensembleModelIds, setEnsembleModelIds] = useState<string[]>(() =>
    loadStoredJson(STORAGE_KEYS.ensembleModels, [
      'gemma-4-free',
      'qwen3-8b-chinese',
      'gpt-oss-20b-free',
    ])
  );

  const [messages, setMessages] = useState<HudMessage[]>(() => {
    const stored = loadStoredJson<HudMessage[]>(STORAGE_KEYS.messages, []);
    if (Array.isArray(stored) && stored.length > 0) {
      const cleaned = stored.filter((m) => !m.provenance?.blockedByStrictMode);
      if (cleaned.length > 0) {
        return cleaned;
      }
    }
    const initialId = loadStoredJson(STORAGE_KEYS.modelId, 'offline-core');
    const initialModel =
      OPEN_SOURCE_MODEL_CATALOG.find((m) => m.id === initialId) ||
      OPEN_SOURCE_MODEL_CATALOG.find((m) => m.id === 'offline-core') ||
      OPEN_SOURCE_MODEL_CATALOG[0];
    const initialIdentity = loadStoredJson(STORAGE_KEYS.identity, DEFAULT_USER_IDENTITY);
    return [createWelcomeMessage(initialIdentity.addressAs, initialModel)];
  });

  const [inputText, setInputText] = useState<string>(() =>
    loadStoredJson(STORAGE_KEYS.draftInput, '')
  );
  const [interimVoice, setInterimVoice] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState(true);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [isPageHidden, setIsPageHidden] = useState(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false
  );

  // Music Player State
  const [musicActive, setMusicActive] = useState(false);
  const [musicPlaying, setMusicPlaying] = useState(false);
  const [trackIndex, setTrackIndex] = useState(0);
  const [musicVolume, setMusicVolume] = useState(0.25);

  // Live Verification State — default Strict Mode OFF so prompts never dead-end
  const [strictModelMatch, setStrictModelMatch] = useState<boolean>(() =>
    loadStoredJson(STORAGE_KEYS.strictModelMatch, false)
  );
  const [verifiedModelStatus, setVerifiedModelStatus] = useState<
    Record<string, ServerModelVerifyEntry>
  >({});
  const [serverProviders, setServerProviders] = useState<ServerProviderStatus>({});
  const [fallbackBanner, setFallbackBanner] = useState<string | null>(null);
  const [localOllamaTags, setLocalOllamaTags] = useState<string[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
  const [batteryCharging, setBatteryCharging] = useState<boolean | null>(null);

  const logEndRef = useRef<HTMLDivElement | null>(null);
  const recognizerRef = useRef<VoiceRecognitionHandle | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeRequestIdRef = useRef<number>(0);
  const requestStartMsRef = useRef<number>(0);
  const overflowRef = useRef<HTMLDivElement | null>(null);

  const permissionMap = useMemo(() => policiesRecordFromRules(permissions), [permissions]);
  const selectedModel: OpenSourceModelSpec = useMemo(() => {
    const customList = loadCustomOpenSourceModels();
    return (
      customList.find((m) => m.id === selectedModelId) ||
      OPEN_SOURCE_MODEL_CATALOG.find((m) => m.id === selectedModelId) ||
      OPEN_SOURCE_MODEL_CATALOG.find((m) => m.id === 'offline-core') ||
      OPEN_SOURCE_MODEL_CATALOG[0]
    );
  }, [selectedModelId]);

  const hasAnyCloudProvider = Boolean(
    serverProviders.googleGeminiFallback ||
      serverProviders.googleGemmaApi ||
      serverProviders.openRouter ||
      serverProviders.nvidiaNim ||
      serverProviders.huggingfaceRouter ||
      serverProviders.serverOllama
  );

  const activeRuntimeMode: RuntimeMode = useMemo(
    () =>
      resolveActiveRuntimeMode({
        selectedModel,
        loadedBrowserModelId: browserModelRunner.getLoadedModelId(),
        hasNativePipeline: browserModelRunner.hasNativePipeline(),
        localOllamaTags,
        webSearchEnabled,
        isOnline,
        hasCloudProvider: hasAnyCloudProvider,
        doesMatchOllamaTag: doesBackendModelMatch,
      }),
    [hasAnyCloudProvider, isOnline, localOllamaTags, selectedModel, webSearchEnabled]
  );

  const activeRuntimeBadge = useMemo(
    () => getRuntimeBadgeMeta(activeRuntimeMode),
    [activeRuntimeMode]
  );

  const modelPillLabel = useMemo(
    () =>
      formatModelSelectorPillLabel(selectedModel, activeRuntimeMode, {
        enabled: ensembleEnabled,
        count: ensembleModelIds.length,
      }),
    [activeRuntimeMode, ensembleEnabled, ensembleModelIds.length, selectedModel]
  );

  // Real-time connection health dot next to header model selector
  const modelHealthStatus = useMemo(() => {
    const isBuiltIn = selectedModel.runtime === 'built-in' || selectedModel.id === 'offline-core';
    const isLoadedInBrowser =
      browserModelRunner.getLoadedModelId() === selectedModel.id &&
      browserModelRunner.hasNativePipeline();
    const hasExactOllama = Boolean(
      selectedModel.ollamaTag &&
        localOllamaTags.some((tag) => doesBackendModelMatch(selectedModel.ollamaTag!, tag))
    );
    const serverVerify = verifiedModelStatus[selectedModel.id];
    const exactLive =
      isBuiltIn ||
      isLoadedInBrowser ||
      hasExactOllama ||
      Boolean(serverVerify?.exactWeightsAvailableOnline);
    const fallbackReady = Boolean(
      serverProviders.googleGeminiFallback ||
        serverProviders.googleGemmaApi ||
        serverProviders.openRouter ||
        serverProviders.nvidiaNim ||
        serverProviders.huggingfaceRouter ||
        serverProviders.serverOllama
    );

    if (exactLive && !fallbackBanner) {
      return {
        dotClass: 'bg-success',
        label: isBuiltIn ? 'Connected (Offline Core)' : 'Connected (Exact Weights)',
      };
    }
    if (fallbackBanner || (isOnline && fallbackReady && !strictModelMatch)) {
      return {
        dotClass: 'bg-warning',
        label: fallbackBanner || 'Fallback provider ready',
      };
    }
    return {
      dotClass: 'bg-error',
      label: !isOnline
        ? 'Disconnected (offline)'
        : 'No API key, Ollama, or ONNX connected — replies use Offline Core',
    };
  }, [
    fallbackBanner,
    isOnline,
    localOllamaTags,
    selectedModel,
    serverProviders,
    strictModelMatch,
    verifiedModelStatus,
  ]);

  const pendingTaskCount = useMemo(
    () => tasks.filter((t) => !t.completed).length,
    [tasks]
  );

  const hasUserMessages = useMemo(
    () => messages.some((m) => m.role === 'user'),
    [messages]
  );

  const hasPendingApproval = useMemo(
    () => messages.some((m) => m.pendingAction?.status === 'pending'),
    [messages]
  );

  const coreState: CoreVisualState = isListening
    ? 'listening'
    : isThinking
      ? 'thinking'
      : isSpeaking
        ? 'speaking'
        : hasPendingApproval
          ? 'awaiting-permission'
          : 'idle';

  const addr = identity.addressAs.trim();
  const addrSuffix = formatAddressSuffix(addr);

  // Sync SFX setting
  useEffect(() => {
    shamiaAudio.setSfxEnabled(sfxEnabled);
  }, [sfxEnabled]);

  // Local persistence
  useEffect(() => saveStoredJson(STORAGE_KEYS.identity, identity), [identity]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.tasks, tasks), [tasks]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.notes, notes), [notes]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.alarms, alarms), [alarms]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.routine, routine), [routine]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.syllabus, syllabus), [syllabus]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.memoryFacts, memoryFacts), [memoryFacts]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.skills, skills), [skills]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.permissions, permissions), [permissions]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.controls, deviceControls), [deviceControls]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.modelId, selectedModelId), [selectedModelId]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.voicePersona, voicePersona), [voicePersona]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.ollamaUrl, ollamaUrl), [ollamaUrl]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.strictModelMatch, strictModelMatch), [strictModelMatch]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.ensembleEnabled, ensembleEnabled), [ensembleEnabled]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.ensembleModels, ensembleModelIds), [ensembleModelIds]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.webSearch, webSearchEnabled), [webSearchEnabled]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.sfxEnabled, sfxEnabled), [sfxEnabled]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.draftInput, inputText), [inputText]);
  useEffect(() => {
    saveStoredJson(STORAGE_KEYS.messages, messages.slice(-MAX_PERSISTED_MESSAGES));
  }, [messages]);

  // Close overflow menu on outside click
  useEffect(() => {
    if (!overflowMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (overflowRef.current && !overflowRef.current.contains(e.target as Node)) {
        setOverflowMenuOpen(false);
        setConfirmWipeInMenu(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [overflowMenuOpen]);

  // Lifecycle-aware animation pause
  useEffect(() => {
    const onVisChange = () => setIsPageHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  // Verify live server models & preflight provider readiness
  useEffect(() => {
    let cancelled = false;
    fetch('/api/models/verify')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            models?: Record<string, ServerModelVerifyEntry>;
            providers?: ServerProviderStatus;
          } | null
        ) => {
          if (!cancelled) {
            if (data?.models) setVerifiedModelStatus(data.models);
            if (data?.providers) setServerProviders(data.providers);
          }
        }
      )
      .catch(() => {
        // Offline or unreachable server
      });
    return () => {
      cancelled = true;
    };
  }, [isOnline]);

  // Detect Local Ollama tags
  useEffect(() => {
    let cancelled = false;
    if (!ollamaUrl) return;
    fetchLocalOllamaModels(ollamaUrl)
      .then((tags) => {
        if (!cancelled && tags.length > 0) {
          setLocalOllamaTags(tags);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [ollamaUrl]);

  // Live Clock + Alarm Monitor
  useEffect(() => {
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      setAlarms((prev) => {
        let fired: AlarmItem | null = null;
        const next = prev.map((alarm) => {
          if (!alarm.triggered && alarm.triggerAt <= current) {
            fired = alarm;
            return { ...alarm, triggered: true };
          }
          return alarm;
        });
        if (fired) {
          const alarmRef: AlarmItem = fired;
          shamiaAudio.playChime();
          const notice = `Your alarm "${alarmRef.label}" is ringing now${addrSuffix}.`;
          setMessages((msgs) => [
            ...msgs,
            {
              id: createSafeId('msg-alarm'),
              role: 'assistant',
              text: notice,
              timestamp: new Date().toISOString(),
              source: 'offline-core',
              runtimeMode: 'OFFLINE_CORE',
            },
          ]);
          setLiveAnnouncement(`Alarm ringing: ${alarmRef.label}`);
          speakShamia(notice, {
            enabled: voiceOutputEnabled,
            persona: voicePersona,
            onStart: () => setIsSpeaking(true),
            onEnd: () => setIsSpeaking(false),
          });
        }
        return fired ? next : prev;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [addrSuffix, voiceOutputEnabled, voicePersona]);

  // Online/offline + Battery API listeners + audio disposal
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{
        level: number;
        charging: boolean;
        addEventListener: (ev: string, fn: () => void) => void;
        removeEventListener: (ev: string, fn: () => void) => void;
      }>;
    };

    let batteryObj: Awaited<ReturnType<NonNullable<typeof nav.getBattery>>> | null = null;
    const syncBattery = () => {
      if (!batteryObj) return;
      setBatteryLevel(Math.round(batteryObj.level * 100));
      setBatteryCharging(batteryObj.charging);
    };

    if (typeof nav.getBattery === 'function') {
      nav
        .getBattery()
        .then((bat) => {
          batteryObj = bat;
          syncBattery();
          bat.addEventListener('levelchange', syncBattery);
          bat.addEventListener('chargingchange', syncBattery);
        })
        .catch(() => {
          // Restricted browser context
        });
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (batteryObj) {
        batteryObj.removeEventListener('levelchange', syncBattery);
        batteryObj.removeEventListener('chargingchange', syncBattery);
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      recognizerRef.current?.stop();
      stopSpeakingShamia();
      shamiaAudio.dispose();
    };
  }, []);

  useEffect(() => {
    if (activeView === 'chat' && hasUserMessages) {
      logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeView, hasUserMessages, messages, isThinking]);

  const speakReply = useCallback(
    (text: string) => {
      speakShamia(text, {
        enabled: voiceOutputEnabled,
        persona: voicePersona,
        onStart: () => setIsSpeaking(true),
        onEnd: () => setIsSpeaking(false),
      });
    },
    [voiceOutputEnabled, voicePersona]
  );

  const handleStopResponse = useCallback(() => {
    const wasThinking = isThinking;
    const elapsedMs =
      requestStartMsRef.current > 0 ? Math.max(1, Date.now() - requestStartMsRef.current) : 0;
    activeRequestIdRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    stopSpeakingShamia();
    setIsSpeaking(false);
    if (isListening) {
      recognizerRef.current?.stop();
      setIsListening(false);
      setInterimVoice('');
    }
    setIsThinking(false);
    setLiveAnnouncement(wasThinking ? `Generation stopped after ${elapsedMs}ms.` : 'Stopped.');
    if (wasThinking) {
      setMessages((prev) => [
        ...prev,
        {
          id: createSafeId('msg-stop'),
          role: 'assistant',
          text: `Response stopped immediately${addrSuffix}. Ready whenever you are.`,
          timestamp: new Date().toISOString(),
          modelLabel: selectedModel.name,
          source: selectedModel.runtime === 'built-in' ? 'offline-core' : 'cloud-gemini',
          runtimeMode: activeRuntimeMode,
          metrics: elapsedMs > 0 ? { elapsedMs, approxTokens: 0 } : undefined,
        },
      ]);
    }
  }, [activeRuntimeMode, addrSuffix, isListening, isThinking, selectedModel.name, selectedModel.runtime]);

  const handleNewChat = useCallback(() => {
    activeRequestIdRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    stopSpeakingShamia();
    setIsSpeaking(false);
    setIsThinking(false);
    setErrorBanner(null);
    setActiveView('chat');
    setMessages([createWelcomeMessage(addr, selectedModel)]);
    setLiveAnnouncement(`Started new chat with ${selectedModel.name}.`);
  }, [addr, selectedModel]);

  const handleSelectModel = useCallback(
    (spec: OpenSourceModelSpec) => {
      activeRequestIdRef.current += 1;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      stopSpeakingShamia();
      setIsSpeaking(false);
      setIsThinking(false);
      setSelectedModelId(spec.id);
      setEnsembleEnabled(false);
      setFallbackBanner(null);
      const nextMode = defaultRuntimeForModel(spec);
      setMessages((prev) => [
        ...prev,
        {
          id: createSafeId('msg-switch'),
          role: 'assistant',
          text: `Switched to **${spec.name}**${addrSuffix}.`,
          timestamp: new Date().toISOString(),
          modelLabel: spec.name,
          source:
            nextMode === 'OFFLINE_CORE'
              ? 'offline-core'
              : nextMode === 'LITERT_LOCAL'
                ? 'webgpu-local'
                : nextMode === 'OLLAMA_LOCAL'
                  ? 'ollama-local'
                  : 'cloud-gemini',
          runtimeMode: nextMode,
        },
      ]);
      setLiveAnnouncement(`Active model changed to ${spec.name}.`);
    },
    [addrSuffix]
  );

  const handleFallbackNotice = useCallback((reason: string) => {
    setLiveAnnouncement(reason);
  }, []);

  // Escape key cancels active response/voice or closes modal/menu
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (overflowMenuOpen) {
        e.preventDefault();
        setOverflowMenuOpen(false);
        setConfirmWipeInMenu(false);
        return;
      }
      if (profileModalOpen) {
        e.preventDefault();
        setProfileModalOpen(false);
        return;
      }
      if (isThinking || isSpeaking || isListening) {
        e.preventDefault();
        handleStopResponse();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleStopResponse, isListening, isSpeaking, isThinking, overflowMenuOpen, profileModalOpen]);

  const updatePermissionPolicy = useCallback(
    (capability: PermissionCapability, policy: PermissionPolicy) => {
      setPermissions((prev) =>
        prev.map((rule) => (rule.capability === capability ? { ...rule, policy } : rule))
      );
    },
    []
  );

  // Executor-layer Permission Vault enforcement & non-mutating payload handling
  const executeAuthorizedAction = useCallback(
    (
      action: PendingAction,
      overridePhone?: string,
      explicitlyApprovedOnce = false
    ): { ok: boolean; text: string; updatedPayload: Record<string, string | number | boolean> } => {
      const clonedPayload = { ...action.payload };
      const check = verifyActionPermissionAtExecutor(
        permissionMap,
        action.type,
        explicitlyApprovedOnce
      );
      if (!check.allowed) {
        return {
          ok: false,
          text: `${check.reason || 'Action blocked by Permission Vault.'}`,
          updatedPayload: clonedPayload,
        };
      }

      switch (action.type) {
        case 'dial_contact': {
          const rawPhone =
            overridePhone || String(clonedPayload.phoneNumber || clonedPayload.target || '');
          const cleanPhone = validatePhoneNumber(rawPhone);
          if (!cleanPhone) {
            return {
              ok: false,
              text: `I need at least 3 valid digits to dial that number${addrSuffix}.`,
              updatedPayload: clonedPayload,
            };
          }
          clonedPayload.phoneNumber = cleanPhone;
          return {
            ok: true,
            text: `Dialer ready for ${cleanPhone}${addrSuffix}. Select the dial link below to place the call.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'open_app': {
          const appName = String(clonedPayload.appName || 'Application');
          return {
            ok: true,
            text: `${appName} launch authorized${addrSuffix}. Select the launch link below to open it.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'toggle_wifi': {
          const enabled = Boolean(clonedPayload.enabled);
          setDeviceControls((prev) => ({ ...prev, wifi: enabled }));
          return {
            ok: true,
            text: `Wi-Fi has been switched ${enabled ? 'on' : 'off'}${addrSuffix}.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'toggle_bluetooth': {
          const enabled = Boolean(clonedPayload.enabled);
          setDeviceControls((prev) => ({ ...prev, bluetooth: enabled }));
          return {
            ok: true,
            text: `Bluetooth has been switched ${enabled ? 'on' : 'off'}${addrSuffix}.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'toggle_dnd': {
          const enabled = Boolean(clonedPayload.enabled);
          setDeviceControls((prev) => ({ ...prev, dnd: enabled }));
          return {
            ok: true,
            text: `Do Not Disturb is now ${enabled ? 'enabled' : 'disabled'}${addrSuffix}.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'toggle_flashlight': {
          const enabled = Boolean(clonedPayload.enabled);
          setDeviceControls((prev) => ({ ...prev, flashlight: enabled }));
          return {
            ok: true,
            text: `Flashlight beam is now ${enabled ? 'on' : 'off'}${addrSuffix}.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'set_brightness': {
          const level = Math.max(25, Math.min(100, Number(clonedPayload.level || 100)));
          clonedPayload.level = level;
          setDeviceControls((prev) => ({ ...prev, brightness: level }));
          return {
            ok: true,
            text: `Display brightness adjusted to ${level}%${addrSuffix}.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'play_music': {
          const query = String(clonedPayload.query || '').toLowerCase();
          const matchedIndex = MUSIC_TRACKS.findIndex((t) => query.includes(t.mood));
          const idx = matchedIndex >= 0 ? matchedIndex : trackIndex;
          const track = MUSIC_TRACKS[idx];
          setTrackIndex(idx);
          const started = shamiaAudio.startTrack(track, musicVolume);
          setMusicActive(true);
          setMusicPlaying(started);
          return {
            ok: started,
            text: started
              ? `Now playing "${track.title}"${addrSuffix}.`
              : `Audio output could not start in this browser context${addrSuffix}.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'set_alarm': {
          const label = String(clonedPayload.label || 'Alarm');
          const triggerAt = Number(clonedPayload.triggerAt || Date.now() + 5 * 60 * 1000);
          const formattedTime = String(
            clonedPayload.formattedTime ||
              new Date(triggerAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          );
          setAlarms((prev) => addAlarmItem(prev, label, triggerAt));
          return {
            ok: true,
            text: `Alarm "${label}" is armed for ${formattedTime}${addrSuffix}.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'add_task': {
          const title = String(clonedPayload.title || '');
          const priority = clonedPayload.priority === 'high' ? 'high' : 'normal';
          setTasks((prev) => addTaskItem(prev, title, priority));
          return {
            ok: true,
            text: `Priority "${title}" saved to your ledger${addrSuffix}.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'clear_completed_tasks': {
          setTasks((prev) => clearCompletedTaskItems(prev));
          return {
            ok: true,
            text: `Completed tasks have been cleared${addrSuffix}.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'add_note': {
          const content = String(clonedPayload.content || '');
          setNotes((prev) => addNoteItem(prev, content));
          return {
            ok: true,
            text: `Note archived locally${addrSuffix}.`,
            updatedPayload: clonedPayload,
          };
        }
        default:
          return {
            ok: true,
            text: `Action completed${addrSuffix}.`,
            updatedPayload: clonedPayload,
          };
      }
    },
    [addrSuffix, musicVolume, permissionMap, trackIndex]
  );

  const stageOrExecuteAction = useCallback(
    (
      proposed: Omit<PendingAction, 'id' | 'status' | 'createdAt'>,
      pendingPromptText?: string
    ) => {
      const cap = ACTION_TO_CAPABILITY[proposed.type];
      const verdict = evaluatePermission(permissionMap, cap);

      if (verdict === 'deny') {
        const blocked: PendingAction = {
          ...proposed,
          id: createSafeId('act'),
          status: 'blocked',
          createdAt: new Date().toISOString(),
        };
        const text = `Permission for "${proposed.title}" is set to Deny in your Vault${addrSuffix}. Blocked at the executor layer.`;
        setMessages((prev) => [
          ...prev,
          {
            id: createSafeId('msg-gate'),
            role: 'assistant',
            text,
            timestamp: new Date().toISOString(),
            source: 'permission-gate',
            runtimeMode: 'OFFLINE_CORE',
            pendingAction: blocked,
          },
        ]);
        speakReply(text);
        return;
      }

      if (verdict === 'allow') {
        const candidate: PendingAction = {
          ...proposed,
          id: createSafeId('act'),
          status: 'approved',
          createdAt: new Date().toISOString(),
        };
        const outcome = executeAuthorizedAction(candidate, undefined, false);
        const finalAction: PendingAction = {
          ...candidate,
          payload: outcome.updatedPayload,
          status: outcome.ok ? 'approved' : 'blocked',
        };
        setMessages((prev) => [
          ...prev,
          {
            id: createSafeId('msg-exec'),
            role: 'assistant',
            text: outcome.text,
            timestamp: new Date().toISOString(),
            source: outcome.ok ? 'offline-core' : 'permission-gate',
            runtimeMode: 'OFFLINE_CORE',
            pendingAction: finalAction,
          },
        ]);
        speakReply(outcome.text);
        return;
      }

      const pending: PendingAction = {
        ...proposed,
        id: createSafeId('act'),
        status: 'pending',
        createdAt: new Date().toISOString(),
      };
      const text =
        pendingPromptText || `Awaiting your authorization for "${proposed.title}"${addrSuffix}.`;
      setMessages((prev) => [
        ...prev,
        {
          id: createSafeId('msg-ask'),
          role: 'assistant',
          text,
          timestamp: new Date().toISOString(),
          source: 'permission-gate',
          runtimeMode: 'OFFLINE_CORE',
          pendingAction: pending,
        },
      ]);
      speakReply(text);
    },
    [addrSuffix, executeAuthorizedAction, permissionMap, speakReply]
  );

  const handleResolvePendingAction = useCallback(
    (
      messageId: string,
      action: PendingAction,
      decision: 'authorize-once' | 'always-allow' | 'deny',
      overridePhone?: string
    ) => {
      if (decision === 'deny') {
        const denyText = `Understood${addrSuffix}. I have declined "${action.title}" and respected your permission.`;
        setMessages((prev) => [
          ...prev.map((m) =>
            m.id === messageId && m.pendingAction
              ? { ...m, pendingAction: { ...m.pendingAction, status: 'denied' as const } }
              : m
          ),
          {
            id: createSafeId('msg-deny'),
            role: 'assistant',
            text: denyText,
            timestamp: new Date().toISOString(),
            source: 'permission-gate',
            runtimeMode: 'OFFLINE_CORE',
          },
        ]);
        speakReply(denyText);
        return;
      }

      if (decision === 'always-allow') {
        updatePermissionPolicy(action.capability, 'always');
      }

      const candidate: PendingAction = {
        ...action,
        payload: { ...action.payload },
        status: 'approved',
      };
      const outcome = executeAuthorizedAction(candidate, overridePhone, true);
      const updatedAction: PendingAction = {
        ...candidate,
        payload: outcome.updatedPayload,
        status: outcome.ok ? 'approved' : 'blocked',
      };

      setMessages((prev) => [
        ...prev.map((m) =>
          m.id === messageId && m.pendingAction ? { ...m, pendingAction: updatedAction } : m
        ),
        {
          id: createSafeId('msg-exec'),
          role: 'assistant',
          text: outcome.text,
          timestamp: new Date().toISOString(),
          source: 'permission-gate',
          runtimeMode: 'OFFLINE_CORE',
        },
      ]);
      speakReply(outcome.text);
    },
    [addrSuffix, executeAuthorizedAction, speakReply, updatePermissionPolicy]
  );

  const applyDirectMemoryMutation = useCallback(
    (
      mutation:
        | { kind: 'add_task'; title: string; priority: 'high' | 'normal' }
        | { kind: 'clear_completed' }
        | { kind: 'add_note'; content: string }
    ) => {
      if (mutation.kind === 'add_task') {
        setTasks((prev) => addTaskItem(prev, mutation.title, mutation.priority));
      } else if (mutation.kind === 'clear_completed') {
        setTasks((prev) => clearCompletedTaskItems(prev));
      } else if (mutation.kind === 'add_note') {
        setNotes((prev) => addNoteItem(prev, mutation.content));
      }
    },
    []
  );

  const sendCommand = useCallback(
    async (rawText: string, options?: { forceWebSearch?: boolean }) => {
      const trimmed = rawText.trim();
      if (!trimmed) return;

      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      const requestId = ++activeRequestIdRef.current;
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const startMs = Date.now();
      requestStartMsRef.current = startMs;

      setActiveView('chat');
      setErrorBanner(null);
      setInputText('');

      const detectedIntent = detectConversationalIntent(trimmed);
      setMessages((prev) => [
        ...prev,
        {
          id: createSafeId('msg-user'),
          role: 'user',
          text: trimmed,
          timestamp: new Date().toISOString(),
          intent: detectedIntent,
        },
      ]);

      const clearControllerIfCurrent = () => {
        if (requestId === activeRequestIdRef.current && abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
      };

      const isModelCheckQuery =
        /\b(which\s+(?:ai\s+)?model|what\s+(?:ai\s+)?model|model\s+am\s+i\s+using|model\s+are\s+you|active\s+model|current\s+model|running\s+on\s+right\s+now)\b/i.test(
          trimmed
        );
      const searchAllowed = webSearchEnabled || Boolean(options?.forceWebSearch);
      const wantsSearch =
        !isModelCheckQuery &&
        searchAllowed &&
        shouldTriggerLiveSearch(trimmed, options?.forceWebSearch);

      // 1. Instant local device & action intent engine
      if (!wantsSearch && !isModelCheckQuery) {
        const local = matchLocalIntent(trimmed, {
          now: new Date(),
          addressAs: addr,
          batteryLevel,
          batteryCharging,
          tasks,
          alarms,
          deviceControls,
        });

        if (local.handled) {
          if (local.directMemoryMutation) {
            const memVerdict = evaluatePermission(permissionMap, 'manage_memory');
            if (memVerdict === 'deny') {
              const refusal = `Memory storage is set to Deny in your Permission Vault${addrSuffix}.`;
              setMessages((prev) => [
                ...prev,
                {
                  id: createSafeId('msg-j'),
                  role: 'assistant',
                  text: refusal,
                  timestamp: new Date().toISOString(),
                  source: 'permission-gate',
                  runtimeMode: 'OFFLINE_CORE',
                  modelLabel: 'Offline Core',
                  metrics: buildMetrics(startMs, refusal),
                },
              ]);
              speakReply(refusal);
              clearControllerIfCurrent();
              return;
            }
            if (memVerdict === 'allow') {
              applyDirectMemoryMutation(local.directMemoryMutation);
            } else {
              stageOrExecuteAction(
                {
                  type:
                    local.directMemoryMutation.kind === 'add_task'
                      ? 'add_task'
                      : local.directMemoryMutation.kind === 'add_note'
                        ? 'add_note'
                        : 'clear_completed_tasks',
                  capability: 'manage_memory',
                  title:
                    local.directMemoryMutation.kind === 'add_task'
                      ? `Add Task: ${local.directMemoryMutation.title}`
                      : local.directMemoryMutation.kind === 'add_note'
                        ? 'Save Local Note'
                        : 'Clear Completed Tasks',
                  detail: 'Modify your local task/note storage.',
                  payload:
                    local.directMemoryMutation.kind === 'add_task'
                      ? {
                          title: local.directMemoryMutation.title,
                          priority: local.directMemoryMutation.priority,
                        }
                      : local.directMemoryMutation.kind === 'add_note'
                        ? { content: local.directMemoryMutation.content }
                        : {},
                },
                local.replyText
              );
              clearControllerIfCurrent();
              return;
            }
          }

          if (local.proposedAction) {
            stageOrExecuteAction(local.proposedAction, local.replyText);
            clearControllerIfCurrent();
            return;
          }

          if (local.replyText) {
            setMessages((prev) => [
              ...prev,
              {
                id: createSafeId('msg-j'),
                role: 'assistant',
                text: local.replyText!,
                timestamp: new Date().toISOString(),
                source: 'offline-core',
                runtimeMode: 'OFFLINE_CORE',
                modelLabel: 'Offline Core',
                metrics: buildMetrics(startMs, local.replyText!),
              },
            ]);
            speakReply(local.replyText);
            clearControllerIfCurrent();
            return;
          }
        }
      }

      // 2. Bounded agent loop (plan -> tool_call -> observe -> reflect)
      setIsThinking(true);
      setLiveAnnouncement(`Generating response with ${selectedModel.name}...`);

      try {
        const planned = planLocalToolCalls(trimmed, {
          webSearchEnabled: searchAllowed,
          isOnline,
        });

        let groundingLinks: GroundingLink[] = [];
        let webSummary = '';
        let agentTrace: AgentTrace | undefined;

        const nonSearchCalls = planned.calls.filter((c) => c.toolName !== 'web_search');
        const shouldRunLoop = nonSearchCalls.length > 0 || (wantsSearch && isOnline);

        if (shouldRunLoop) {
          const callsToRun = [...planned.calls];
          let effectivePlan = planned.plan;
          if (wantsSearch && isOnline && !callsToRun.some((c) => c.toolName === 'web_search')) {
            callsToRun.push({
              toolName: 'web_search',
              args: { query: trimmed },
              reason: 'Fetch and deduplicate cited web sources',
            });
            effectivePlan =
              callsToRun.length === 1
                ? 'I will run cited web search, verify the results, and synthesize a grounded answer.'
                : `${planned.plan.replace(/\.$/, '')} and run cited web search.`;
          }

          const loopResult = await runBoundedAgentLoop({
            plan: effectivePlan,
            query: trimmed,
            calls: callsToRun,
            skills,
            onSkillLearned: (_skill, allSkills) => {
              setSkills(allSkills);
            },
            ctx: {
              policies: permissionMap,
              notes,
              tasks,
              memoryFacts,
              webSearchEnabled: searchAllowed,
              isOnline,
              signal: controller.signal,
              onCreateTask: (title, priority) => {
                setTasks((prev) => addTaskItem(prev, title, priority));
              },
              onCreateNote: (content) => {
                setNotes((prev) => addNoteItem(prev, content));
              },
              onSaveMemory: (key, value, category) => {
                setMemoryFacts((prev) => addMemoryFact(prev, key, value, category));
              },
              onWebSearch: async (query, sig) => {
                const res = await runFreeWebSearch(query, sig);
                groundingLinks = res.links;
                webSummary = res.summary;
                return res;
              },
            },
          });

          if (requestId !== activeRequestIdRef.current || controller.signal.aborted) return;
          agentTrace = loopResult.trace;
          if (loopResult.updatedSkills && loopResult.updatedSkills !== skills) {
            setSkills(loopResult.updatedSkills);
          }

          const onlyLocalDeterministic =
            loopResult.observations.length > 0 &&
            callsToRun.every(
              (c) =>
                c.toolName === 'calculate' ||
                c.toolName === 'read_memory' ||
                c.toolName === 'read_notes'
            );

          if (onlyLocalDeterministic) {
            const answer = loopResult.observations.map((obs) => obs.observation).join('\n\n');
            setMessages((prev) => [
              ...prev,
              {
                id: createSafeId('msg-tool'),
                role: 'assistant',
                text: answer,
                timestamp: new Date().toISOString(),
                intent: detectedIntent,
                source: 'offline-core',
                runtimeMode: 'OFFLINE_CORE',
                modelLabel: 'Offline Core (Deterministic Tools)',
                agentTrace,
                metrics: buildMetrics(startMs, answer),
              },
            ]);
            setLiveAnnouncement('Tool response ready.');
            speakReply(answer);
            return;
          }
        }

        const memoryFactLines = memoryFacts.map((m) => `${m.key}: ${m.value}`);

        // Engine A: In-Browser WebGPU/WASM ONNX Weights
        if (
          !ensembleEnabled &&
          browserModelRunner.getLoadedModelId() === selectedModel.id &&
          browserModelRunner.hasNativePipeline()
        ) {
          const onnxRes = await browserModelRunner.generate(trimmed, identity, webSummary, {
            signal: controller.signal,
            timeoutMs: 60000,
          });
          if (requestId !== activeRequestIdRef.current) return;
          const reply = onnxRes.text.replace(/^\[[^\]]+\]\s*/, '').trim();
          const provenance = createVerifiedProvenance({
            requestedModelId: selectedModel.id,
            requestedModelLabel: selectedModel.name,
            executedProvider: 'webgpu-onnx',
            executedModelId: onnxRes.executedModel,
            strictMode: strictModelMatch,
            exactWeightsVerified: true,
          });
          setMessages((prev) => [
            ...prev,
            {
              id: createSafeId('msg-j'),
              role: 'assistant',
              text: reply,
              timestamp: new Date().toISOString(),
              intent: detectedIntent,
              source: 'webgpu-local',
              runtimeMode: groundingLinks.length > 0 ? 'WEB_GROUNDED' : 'LITERT_LOCAL',
              modelLabel: selectedModel.name,
              provenance,
              groundingLinks,
              agentTrace,
              metrics: buildMetrics(startMs, reply, onnxRes.approxTokens),
              showBreathingTool: detectedIntent === 'mental-support',
            },
          ]);
          setLiveAnnouncement(`Response complete in ${onnxRes.elapsedMs}ms.`);
          speakReply(reply);
          return;
        }

        // Engine B: Local Ollama Weights
        const hasPulledOllamaTag = Boolean(
          selectedModel.ollamaTag &&
            localOllamaTags.some((tag) => doesBackendModelMatch(selectedModel.ollamaTag!, tag))
        );
        if (
          selectedModel.ollamaTag &&
          !ensembleEnabled &&
          (selectedModel.runtime === 'ollama' || hasPulledOllamaTag)
        ) {
          const sys = buildShamiaSystemInstruction(
            identity,
            detectedIntent,
            permissionMap,
            tasks.filter((t) => !t.completed).map((t) => t.title),
            routine.filter((r) => !r.completed).map((r) => `${r.timeLabel}: ${r.title}`),
            syllabus
              .filter((s) => !s.completed)
              .map((s) => `${s.courseCode} ${s.courseTitle} — ${s.topic}`),
            selectedModel.id,
            selectedModel.name,
            memoryFactLines
          );
          const promptWithWeb = webSummary
            ? `${trimmed}\n\n[Cited Web Context — Cite claims with [1], [2]]:\n${webSummary}`
            : trimmed;
          const ollamaRes = await queryLocalOllama({
            endpoint: ollamaUrl,
            modelTag: selectedModel.ollamaTag,
            prompt: promptWithWeb,
            systemInstruction: sys,
            history: messages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
            signal: controller.signal,
            timeoutMs: 60000,
          });
          if (requestId !== activeRequestIdRef.current) return;
          const reply = ollamaRes.content.replace(/^\[[^\]]+\]\s*/, '').trim();
          const provenance = createVerifiedProvenance({
            requestedModelId: selectedModel.id,
            requestedModelLabel: selectedModel.name,
            executedProvider: 'ollama-local',
            executedModelId: ollamaRes.executedModel,
            strictMode: strictModelMatch,
            exactWeightsVerified: true,
          });
          setMessages((prev) => [
            ...prev,
            {
              id: createSafeId('msg-j'),
              role: 'assistant',
              text: reply,
              timestamp: new Date().toISOString(),
              intent: detectedIntent,
              source: 'ollama-local',
              runtimeMode: groundingLinks.length > 0 ? 'WEB_GROUNDED' : 'OLLAMA_LOCAL',
              modelLabel: selectedModel.name,
              provenance,
              groundingLinks,
              agentTrace,
              metrics: buildMetrics(startMs, reply, ollamaRes.approxTokens),
              showBreathingTool: detectedIntent === 'mental-support',
            },
          ]);
          setLiveAnnouncement(`Response complete in ${ollamaRes.elapsedMs}ms.`);
          speakReply(reply);
          return;
        }

        // Skip unnecessary network call when using Offline Core without active search
        const isPureOfflineCore =
          !ensembleEnabled && selectedModel.id === 'offline-core' && !wantsSearch;

        // Engine C: Backend Router (/api/shamia/chat)
        if (isOnline && !isPureOfflineCore) {
          try {
            const res = await fetch('/api/shamia/chat', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              signal: controller.signal,
              body: JSON.stringify({
                message: trimmed,
                modelId: selectedModel.id,
                modelLabel: selectedModel.name,
                strictModelMatch,
                history: messages.slice(-6).map((m) => ({ role: m.role, text: m.text })),
                identity,
                detectedIntent,
                permissions: permissionMap,
                tasks: tasks.map((t) => ({ title: t.title, completed: t.completed })),
                routine: routine.filter((r) => !r.completed).map((r) => `${r.timeLabel}: ${r.title}`),
                syllabus: syllabus
                  .filter((s) => !s.completed)
                  .map((s) => `${s.courseCode} ${s.courseTitle}: ${s.topic}`),
                memoryFacts: memoryFactLines,
                useResearch: wantsSearch,
                ensembleEnabled,
                ensembleModelIds,
              }),
            });

            if (requestId !== activeRequestIdRef.current) return;

            const data = (await res.json()) as {
              error?: string;
              replyText?: string;
              modelLabel?: string;
              activeModelId?: string;
              requestedModelId?: string;
              blockedByStrictMode?: boolean;
              fallbackUsed?: boolean;
              fallbackModel?: string;
              fallbackNotice?: string;
              provenance?: ModelExecutionProvenance;
              proposedAction?: Omit<PendingAction, 'id' | 'status' | 'createdAt'>;
              directMemoryMutation?:
                | { kind: 'add_task'; title: string; priority: 'high' | 'normal' }
                | { kind: 'clear_completed' }
                | { kind: 'add_note'; content: string };
              coachingTip?: HudMessage['coachingTip'];
              showBreathingTool?: boolean;
              groundingLinks?: GroundingLink[];
              source?: HudMessage['source'];
            };

            if (res.ok) {
              if (data.requestedModelId && data.requestedModelId !== selectedModel.id) {
                return;
              }

              if (data.fallbackUsed && data.fallbackNotice) {
                setFallbackBanner(data.fallbackNotice);
              } else {
                setFallbackBanner(null);
              }

              if (
                data.directMemoryMutation &&
                evaluatePermission(permissionMap, 'manage_memory') === 'allow'
              ) {
                applyDirectMemoryMutation(data.directMemoryMutation);
              }

              if (data.proposedAction) {
                stageOrExecuteAction(data.proposedAction, data.replyText);
                return;
              }

              const confirmedLabel = data.modelLabel || selectedModel.name;
              const finalReply = data.replyText || `How can I help further${addrSuffix}?`;
              const metrics = buildMetrics(startMs, finalReply);
              const mergedLinks =
                data.groundingLinks && data.groundingLinks.length > 0
                  ? data.groundingLinks
                  : groundingLinks;
              const msgSource =
                data.source ||
                (selectedModel.id === 'offline-core'
                  ? mergedLinks.length > 0
                    ? 'cloud-research'
                    : 'offline-core'
                  : mergedLinks.length > 0
                    ? 'cloud-research'
                    : 'cloud-gemini');
              const msgRuntimeMode: RuntimeMode =
                msgSource === 'cloud-research' || mergedLinks.length > 0
                  ? 'WEB_GROUNDED'
                  : msgSource === 'offline-core'
                    ? 'OFFLINE_CORE'
                    : msgSource === 'ollama-local'
                      ? 'OLLAMA_LOCAL'
                      : msgSource === 'webgpu-local'
                        ? 'LITERT_LOCAL'
                        : 'CLOUD_API';

              setMessages((prev) => [
                ...prev,
                {
                  id: createSafeId('msg-j'),
                  role: 'assistant',
                  text: finalReply,
                  timestamp: new Date().toISOString(),
                  intent: detectedIntent,
                  source: msgSource,
                  runtimeMode: msgRuntimeMode,
                  modelLabel: confirmedLabel,
                  provenance: data.provenance,
                  coachingTip: data.coachingTip,
                  showBreathingTool: data.showBreathingTool,
                  agentTrace,
                  metrics,
                  groundingLinks: mergedLinks,
                },
              ]);
              setLiveAnnouncement(`Response complete in ${metrics.elapsedMs}ms.`);
              speakReply(finalReply.replace(/^\[[^\]]+\]\s*/, ''));
              return;
            }
          } catch (fetchErr: unknown) {
            if (
              (fetchErr instanceof DOMException && fetchErr.name === 'AbortError') ||
              controller.signal.aborted ||
              requestId !== activeRequestIdRef.current
            ) {
              return;
            }
          }
        }

        if (requestId !== activeRequestIdRef.current || controller.signal.aborted) return;

        // Engine D: Strict Verification Gate
        if (strictModelMatch && selectedModel.id !== 'offline-core') {
          const strictText = buildStrictMismatchGuidance({
            modelId: selectedModel.id,
            modelLabel: selectedModel.name,
            addr: addr || 'there',
          });
          const provenance = createVerifiedProvenance({
            requestedModelId: selectedModel.id,
            requestedModelLabel: selectedModel.name,
            executedProvider: 'offline-core',
            executedModelId: 'none',
            strictMode: true,
            exactWeightsVerified: false,
            blockedByStrictMode: true,
          });
          setMessages((prev) => [
            ...prev,
            {
              id: createSafeId('msg-j'),
              role: 'assistant',
              text: strictText,
              timestamp: new Date().toISOString(),
              intent: detectedIntent,
              source: 'offline-core',
              runtimeMode: 'OFFLINE_CORE',
              modelLabel: selectedModel.name,
              provenance,
              agentTrace,
              metrics: buildMetrics(startMs, strictText),
              isError: true,
              retryPrompt: trimmed,
            },
          ]);
          setLiveAnnouncement('Strict verification blocked fallback.');
          return;
        }

        const offlineReply = generateOfflineCompanionReply(
          trimmed,
          addr,
          identity.fullName,
          selectedModel.id,
          selectedModel.name,
          webSummary
        );
        const provenance = createVerifiedProvenance({
          requestedModelId: selectedModel.id,
          requestedModelLabel: selectedModel.name,
          executedProvider: 'offline-core',
          executedModelId: 'shamia-offline-core',
          strictMode: strictModelMatch,
          exactWeightsVerified: selectedModel.id === 'offline-core',
        });
        const metrics = buildMetrics(startMs, offlineReply.text);
        setMessages((prev) => [
          ...prev,
          {
            id: createSafeId('msg-j'),
            role: 'assistant',
            text: offlineReply.text,
            timestamp: new Date().toISOString(),
            intent: offlineReply.intent,
            source: groundingLinks.length > 0 ? 'cloud-research' : 'offline-core',
            runtimeMode: groundingLinks.length > 0 ? 'WEB_GROUNDED' : 'OFFLINE_CORE',
            modelLabel: selectedModel.name,
            provenance,
            coachingTip: offlineReply.coachingTip,
            showBreathingTool: offlineReply.showBreathingTool,
            groundingLinks,
            agentTrace,
            metrics,
          },
        ]);
        setLiveAnnouncement(`Response complete in ${metrics.elapsedMs}ms.`);
        speakReply(offlineReply.text.replace(/^\[[^\]]+\]\s*/, ''));
      } catch (err: unknown) {
        if (controller.signal.aborted || requestId !== activeRequestIdRef.current) {
          return;
        }
        const msg =
          err instanceof Error
            ? err.message
            : `Unable to reach ${selectedModel.name}${addrSuffix}.`;
        setErrorBanner(msg);
        setMessages((prev) => [
          ...prev,
          {
            id: createSafeId('msg-err'),
            role: 'assistant',
            text: msg,
            timestamp: new Date().toISOString(),
            source: 'offline-core',
            runtimeMode: 'OFFLINE_CORE',
            isError: true,
            retryPrompt: trimmed,
          },
        ]);
        setLiveAnnouncement(`Error: ${msg}`);
      } finally {
        if (requestId === activeRequestIdRef.current) {
          setIsThinking(false);
          abortControllerRef.current = null;
        }
      }
    },
    [
      addr,
      addrSuffix,
      alarms,
      applyDirectMemoryMutation,
      batteryCharging,
      batteryLevel,
      deviceControls,
      ensembleEnabled,
      ensembleModelIds,
      identity,
      isOnline,
      localOllamaTags,
      memoryFacts,
      messages,
      notes,
      ollamaUrl,
      permissionMap,
      routine,
      selectedModel,
      speakReply,
      stageOrExecuteAction,
      strictModelMatch,
      syllabus,
      tasks,
      webSearchEnabled,
    ]
  );

  const handleToggleEnsembleModel = useCallback((modelId: string) => {
    setEnsembleModelIds((prev) => {
      if (prev.includes(modelId)) {
        return prev.length <= 2 ? prev : prev.filter((id) => id !== modelId);
      }
      return [...prev, modelId].slice(-4);
    });
  }, []);

  const handleBuildRoutineStudyPlan = useCallback(() => {
    const routineList = routine
      .filter((r) => !r.completed)
      .map((r) => `${r.timeLabel}: ${r.title}`)
      .join('; ');
    const syllabusList = syllabus
      .filter((s) => !s.completed)
      .map((s) => `${s.courseCode} ${s.courseTitle} (${s.topic})`)
      .join('; ');
    void sendCommand(
      `Create a focused daily study schedule aligned with my Routine [${routineList || 'Flexible'}] and my University Syllabus [${syllabusList || 'General Review'}]. Keep it clear and practical.`
    );
  }, [routine, sendCommand, syllabus]);

  const handleExportData = useCallback(() => {
    const payload = createDataExportPayload({
      identity,
      tasks,
      notes,
      alarms,
      routine,
      syllabus,
      memoryFacts,
      permissions,
    });
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `shamia-local-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setLiveAnnouncement('Local data exported as JSON.');
  }, [alarms, identity, memoryFacts, notes, permissions, routine, syllabus, tasks]);

  const handleWipeAllData = useCallback(() => {
    if (typeof window !== 'undefined') {
      Object.values(STORAGE_KEYS).forEach((k) => {
        try {
          window.localStorage.removeItem(k);
        } catch {
          // ignore
        }
      });
    }
    setIdentity(DEFAULT_USER_IDENTITY);
    setTasks(INITIAL_TASKS);
    setNotes(INITIAL_NOTES);
    setAlarms([]);
    setRoutine(INITIAL_ROUTINE);
    setSyllabus(INITIAL_SYLLABUS);
    setMemoryFacts(INITIAL_MEMORY_FACTS);
    setPermissions(DEFAULT_PERMISSION_RULES);
    setDeviceControls(DEFAULT_DEVICE_CONTROLS);
    setWebSearchEnabled(false);
    setSfxEnabled(true);
    setInputText('');
    setMessages([createWelcomeMessage(DEFAULT_USER_IDENTITY.addressAs, selectedModel)]);
    setOverflowMenuOpen(false);
    setConfirmWipeInMenu(false);
    setActiveView('chat');
    setLiveAnnouncement('All local data cleared and reset to defaults.');
  }, [selectedModel]);

  const handleToggleListen = useCallback(() => {
    if (isSpeaking) {
      stopSpeakingShamia();
      setIsSpeaking(false);
    }

    if (isListening) {
      recognizerRef.current?.stop();
      setIsListening(false);
      setInterimVoice('');
      return;
    }

    const micPolicy = evaluatePermission(permissionMap, 'microphone');
    if (micPolicy === 'deny') {
      setErrorBanner(
        `Microphone access is set to Deny in your Permission Vault${addrSuffix}. Enable it there anytime.`
      );
      return;
    }

    if (micPolicy === 'ask') {
      updatePermissionPolicy('microphone', 'always');
    }

    const useOfflineWhisper = offlineVoiceRunner.isSttReady();
    const callbacks = {
      onInterim: (text: string) => setInterimVoice(text),
      onFinal: (finalText: string) => {
        setInterimVoice('');
        setIsListening(false);
        void sendCommand(finalText);
      },
      onError: (reason: string) => {
        setIsListening(false);
        setInterimVoice('');
        setErrorBanner(
          reason === 'not-allowed'
            ? `Browser microphone permission was declined${addrSuffix}.`
            : `Voice capture unavailable (${reason}). Text input remains ready.`
        );
      },
      onEnd: () => setIsListening(false),
    };

    const recognizer = useOfflineWhisper
      ? createOfflineWhisperRecognizer(callbacks)
      : createVoiceRecognizer(callbacks);

    if (!recognizer.supported) {
      setErrorBanner(
        !isOnline
          ? `Install Whisper Tiny.en in the Models tab for offline voice capture${addrSuffix}.`
          : `Speech recognition is not supported in this browser${addrSuffix}. Text input remains fully active.`
      );
      return;
    }

    recognizerRef.current = recognizer;
    setErrorBanner(null);
    setIsListening(true);
    try {
      recognizer.start();
    } catch {
      setIsListening(false);
    }
  }, [addrSuffix, isListening, isOnline, isSpeaking, permissionMap, sendCommand, updatePermissionPolicy]);

  const handleSubmitForm = (e: FormEvent) => {
    e.preventDefault();
    void sendCommand(inputText);
  };

  const activeTrack = MUSIC_TRACKS[trackIndex] || MUSIC_TRACKS[0];

  const handleToggleMusic = () => {
    if (musicPlaying) {
      shamiaAudio.stopTrack();
      setMusicPlaying(false);
    } else {
      const ok = shamiaAudio.startTrack(activeTrack, musicVolume);
      setMusicPlaying(ok);
    }
  };

  const handleNextTrack = () => {
    const nextIdx = (trackIndex + 1) % MUSIC_TRACKS.length;
    setTrackIndex(nextIdx);
    if (musicPlaying) {
      shamiaAudio.startTrack(MUSIC_TRACKS[nextIdx], musicVolume);
    }
  };

  const handleStopMusic = () => {
    shamiaAudio.stopTrack();
    setMusicPlaying(false);
    setMusicActive(false);
  };

  const handleVolumeChange = (val: number) => {
    setMusicVolume(val);
    shamiaAudio.setVolume(val);
  };

  const panelProps = {
    tasks,
    notes,
    alarms,
    routine,
    syllabus,
    memoryFacts,
    nowMs,
    permissions,
    deviceControls,
    selectedModelId,
    ollamaUrl,
    webSearchEnabled,
    strictModelMatch,
    ensembleEnabled,
    ensembleModelIds,
    verifiedModelStatus,
    serverProviders,
    localOllamaTags,
    voicePersona,
    onChangeVoicePersona: setVoicePersona,
    onAddTask: (title: string, priority: 'high' | 'normal') =>
      setTasks((prev) => addTaskItem(prev, title, priority)),
    onToggleTask: (id: string) => setTasks((prev) => toggleTaskItem(prev, id)),
    onClearCompleted: () => setTasks((prev) => clearCompletedTaskItems(prev)),
    onAddNote: (content: string) => setNotes((prev) => addNoteItem(prev, content)),
    onDeleteNote: (id: string) => setNotes((prev) => deleteNoteItem(prev, id)),
    onAddMemoryFact: (key: string, value: string, category: MemoryFact['category']) =>
      setMemoryFacts((prev) => addMemoryFact(prev, key, value, category)),
    onUpdateMemoryFact: (
      id: string,
      patch: Partial<Pick<MemoryFact, 'key' | 'value' | 'category'>>
    ) => setMemoryFacts((prev) => updateMemoryFact(prev, id, patch)),
    onDeleteMemoryFact: (id: string) =>
      setMemoryFacts((prev) => deleteMemoryFact(prev, id)),
    onExportData: handleExportData,
    onWipeAllData: handleWipeAllData,
    onDismissAlarm: (id: string) => setAlarms((prev) => dismissAlarmItem(prev, id)),
    onAddRoutine: (timeLabel: string, title: string, category: RoutineItem['category']) =>
      setRoutine((prev) => addRoutineItem(prev, timeLabel, title, category)),
    onToggleRoutine: (id: string) => setRoutine((prev) => toggleRoutineItem(prev, id)),
    onDeleteRoutine: (id: string) => setRoutine((prev) => deleteRoutineItem(prev, id)),
    onAddSyllabus: (code: string, title: string, topic: string, examNote?: string) =>
      setSyllabus((prev) => addSyllabusItem(prev, code, title, topic, examNote)),
    onToggleSyllabus: (id: string) => setSyllabus((prev) => toggleSyllabusItem(prev, id)),
    onDeleteSyllabus: (id: string) => setSyllabus((prev) => deleteSyllabusItem(prev, id)),
    onBuildRoutineStudyPlan: handleBuildRoutineStudyPlan,
    onUpdatePermission: updatePermissionPolicy,
    onRequestToggleControl: (
      setting: 'wifi' | 'bluetooth' | 'dnd' | 'flashlight',
      nextVal: boolean
    ) => {
      const map = {
        wifi: { type: 'toggle_wifi' as const, label: 'Wi-Fi' },
        bluetooth: { type: 'toggle_bluetooth' as const, label: 'Bluetooth' },
        dnd: { type: 'toggle_dnd' as const, label: 'Do Not Disturb' },
        flashlight: { type: 'toggle_flashlight' as const, label: 'Flashlight' },
      };
      const target = map[setting];
      setActiveView('chat');
      stageOrExecuteAction({
        type: target.type,
        capability: 'device_control',
        title: `${nextVal ? 'Enable' : 'Disable'} ${target.label}`,
        detail: `Update ${target.label} state on your phone controls.`,
        payload: { enabled: nextVal },
      });
    },
    onRequestBrightness: (level: number) => {
      setActiveView('chat');
      stageOrExecuteAction({
        type: 'set_brightness',
        capability: 'device_control',
        title: `Set Brightness to ${level}%`,
        detail: `Adjust display luminance to ${level}%.`,
        payload: { level },
      });
    },
    onRequestDial: (target: string) => {
      const clean = validatePhoneNumber(target);
      setActiveView('chat');
      stageOrExecuteAction({
        type: 'dial_contact',
        capability: 'dial_contact',
        title: `Dial ${clean || target}`,
        detail: clean
          ? `Place a phone call to ${clean}.`
          : `Confirm phone digits for "${target}".`,
        payload: { target, phoneNumber: clean || '' },
      });
    },
    onRequestOpenApp: (appName: string) => {
      const resolved = resolveSupportedApp(appName);
      if (!resolved) return;
      setActiveView('chat');
      stageOrExecuteAction({
        type: 'open_app',
        capability: 'open_app',
        title: `Open ${resolved.name}`,
        detail: `Launch ${resolved.schemeNote} in a new browser tab.`,
        payload: { appName: resolved.name, url: resolved.url },
      });
    },
    onSelectModel: (spec: OpenSourceModelSpec) => {
      handleSelectModel(spec);
      setActiveView('chat');
    },
    onChangeOllamaUrl: setOllamaUrl,
    onUpdateLocalOllamaTags: setLocalOllamaTags,
    onToggleWebSearch: setWebSearchEnabled,
    onToggleStrictModelMatch: setStrictModelMatch,
    onToggleEnsemble: setEnsembleEnabled,
    onToggleEnsembleModel: handleToggleEnsembleModel,
    onFallbackNotice: handleFallbackNotice,
    activeTab: viewToPanelTab(activeView),
    hideTabBar: true,
  };

  const navItems: Array<{
    id: AppView;
    label: string;
    mobileLabel: string;
    icon: typeof MessageSquare;
    badge?: number;
  }> = [
    { id: 'chat', label: 'Chat', mobileLabel: 'Chat', icon: MessageSquare },
    { id: 'tasks', label: 'Tasks', mobileLabel: 'Tasks', icon: CheckSquare, badge: pendingTaskCount },
    { id: 'models', label: 'Models', mobileLabel: 'Models', icon: Cpu },
    { id: 'vault', label: 'Vault', mobileLabel: 'Vault', icon: ShieldCheck },
  ];

  const runtimeStripText =
    activeRuntimeMode === 'OFFLINE_CORE'
      ? selectedModel.id === 'offline-core' || selectedModel.runtime === 'built-in'
        ? 'Offline Core · Non-LLM'
        : 'Offline Core · No API Key'
      : activeRuntimeBadge.label;

  return (
    <div
      className={`relative min-h-screen h-screen flex flex-col bg-bg text-on-surface overflow-hidden transition-[filter] duration-300 ${
        isPageHidden ? 'app-hidden' : ''
      }`}
      style={{ filter: `brightness(${Math.max(25, Math.min(100, deviceControls.brightness))}%)` }}
    >
      {/* Screen-reader live region */}
      <div role="status" aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      {/* Flashlight Simulation Overlay */}
      {deviceControls.flashlight && (
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none z-30 bg-radial from-warning/20 via-transparent to-transparent"
        />
      )}

      {/* Clean Top Bar */}
      <header className="relative z-20 shrink-0 h-16 px-4 sm:px-6 border-b border-outline bg-surface flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setActiveView('chat')}
            className="font-display text-base sm:text-lg font-semibold tracking-wider text-on-surface whitespace-nowrap shrink-0 focus:outline-none focus-visible:text-primary"
          >
            {SYSTEM_NAME}
          </button>

          {/* SINGLE model/runtime selector pill with real-time health-check dot */}
          <button
            type="button"
            onClick={() => setActiveView('models')}
            title={modelHealthStatus.label}
            aria-label={`Active model: ${modelPillLabel}. Status: ${modelHealthStatus.label}. Open model switcher`}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-full bg-surface-elevated border border-outline hover:border-primary/60 text-xs font-medium text-on-surface-secondary hover:text-on-surface transition-colors whitespace-nowrap shrink-0"
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${modelHealthStatus.dotClass}`}
              aria-hidden="true"
            />
            <span>{modelPillLabel}</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {(isThinking || isSpeaking) && (
            <button
              type="button"
              onClick={handleStopResponse}
              aria-label="Stop current response immediately"
              className="min-h-[40px] px-3 rounded-xl bg-error text-on-primary text-xs font-semibold hover:opacity-90 active:scale-95 transition-all inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              <span>Stop</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleNewChat}
            title="Start a new chat"
            aria-label="New chat"
            className="min-h-[40px] px-3 rounded-xl bg-surface-elevated border border-outline hover:border-primary/50 text-xs font-medium text-on-surface-secondary hover:text-on-surface transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">New Chat</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (voiceOutputEnabled) stopSpeakingShamia();
              setVoiceOutputEnabled((v) => !v);
            }}
            aria-label={voiceOutputEnabled ? 'Mute spoken voice' : 'Unmute spoken voice'}
            title={voiceOutputEnabled ? 'Mute spoken voice' : 'Enable spoken voice'}
            className={`min-h-[40px] min-w-[40px] rounded-xl border transition-colors flex items-center justify-center ${
              voiceOutputEnabled
                ? 'bg-surface-elevated border-outline text-primary hover:border-primary/50'
                : 'bg-surface-elevated border-outline text-on-surface-muted hover:text-on-surface'
            }`}
          >
            {voiceOutputEnabled ? (
              <Volume2 className="w-4 h-4" aria-hidden="true" />
            ) : (
              <VolumeX className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          {/* Overflow Menu */}
          <div className="relative" ref={overflowRef}>
            <button
              type="button"
              onClick={() => {
                setOverflowMenuOpen((o) => !o);
                setConfirmWipeInMenu(false);
              }}
              aria-expanded={overflowMenuOpen}
              aria-haspopup="menu"
              aria-label="More options"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-surface-elevated border border-outline text-on-surface-secondary hover:text-on-surface hover:border-primary/50 transition-colors flex items-center justify-center"
            >
              <MoreVertical className="w-4 h-4" aria-hidden="true" />
            </button>

            {overflowMenuOpen && (
              <div
                role="menu"
                aria-label="Workspace actions"
                className="absolute right-0 mt-2 w-64 rounded-2xl bg-surface-elevated border border-outline-strong shadow-2xl p-1.5 z-50 flex flex-col gap-0.5"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setActiveView('settings');
                    setOverflowMenuOpen(false);
                  }}
                  className="min-h-[44px] px-3 rounded-xl text-left text-xs font-medium text-on-surface hover:bg-surface-variant flex items-center gap-2.5"
                >
                  <Settings className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                  <span>Settings &amp; About</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setProfileModalOpen(true);
                    setOverflowMenuOpen(false);
                  }}
                  className="min-h-[44px] px-3 rounded-xl text-left text-xs font-medium text-on-surface hover:bg-surface-variant flex items-center gap-2.5"
                >
                  <User className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                  <span>Local Profile</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setActiveView('tasks');
                    setOverflowMenuOpen(false);
                  }}
                  className="min-h-[44px] px-3 rounded-xl text-left text-xs font-medium text-on-surface hover:bg-surface-variant flex items-center gap-2.5"
                >
                  <CheckSquare className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                  <span>Memory &amp; Tasks</span>
                </button>

                <div className="my-1 border-t border-outline" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setVoicePersona((p) => (p === 'female' ? 'male' : 'female'))}
                  className="min-h-[44px] px-3 rounded-xl text-left text-xs font-medium text-on-surface hover:bg-surface-variant flex items-center justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Volume2 className="w-4 h-4 text-on-surface-muted shrink-0" aria-hidden="true" />
                    <span>Voice Persona</span>
                  </span>
                  <span className="text-[11px] font-mono text-primary capitalize">
                    {voicePersona}
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setSfxEnabled((v) => !v)}
                  className="min-h-[44px] px-3 rounded-xl text-left text-xs font-medium text-on-surface hover:bg-surface-variant flex items-center justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Waves className="w-4 h-4 text-on-surface-muted shrink-0" aria-hidden="true" />
                    <span>Sound FX</span>
                  </span>
                  <span className="text-[11px] font-mono text-on-surface-muted">
                    {sfxEnabled ? 'On' : 'Off'}
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setWebSearchEnabled((v) => !v)}
                  className="min-h-[44px] px-3 rounded-xl text-left text-xs font-medium text-on-surface hover:bg-surface-variant flex items-center justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Globe className="w-4 h-4 text-warning shrink-0" aria-hidden="true" />
                    <span>Web Grounding</span>
                  </span>
                  <span
                    className={`text-[11px] font-mono ${
                      webSearchEnabled ? 'text-warning' : 'text-on-surface-muted'
                    }`}
                  >
                    {webSearchEnabled ? 'On' : 'Off'}
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setEnsembleEnabled((v) => !v)}
                  className="min-h-[44px] px-3 rounded-xl text-left text-xs font-medium text-on-surface hover:bg-surface-variant flex items-center justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Layers className="w-4 h-4 text-on-surface-muted shrink-0" aria-hidden="true" />
                    <span>Ensemble Mode</span>
                  </span>
                  <span className="text-[11px] font-mono text-on-surface-muted">
                    {ensembleEnabled ? 'On' : 'Off'}
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setActiveView('settings');
                    setOverflowMenuOpen(false);
                  }}
                  className="min-h-[44px] px-3 rounded-xl text-left text-xs font-medium text-on-surface hover:bg-surface-variant flex items-center gap-2.5"
                >
                  <ShieldCheck className="w-4 h-4 text-on-surface-muted shrink-0" aria-hidden="true" />
                  <span>Security Model</span>
                </button>

                <div className="my-1 border-t border-outline" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    handleExportData();
                    setOverflowMenuOpen(false);
                  }}
                  className="min-h-[44px] px-3 rounded-xl text-left text-xs font-medium text-on-surface hover:bg-surface-variant flex items-center gap-2.5"
                >
                  <Download className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                  <span>Export JSON</span>
                </button>

                {!confirmWipeInMenu ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setConfirmWipeInMenu(true)}
                    className="min-h-[44px] px-3 rounded-xl text-left text-xs font-medium text-error hover:bg-error-container flex items-center gap-2.5"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Wipe Local Data</span>
                  </button>
                ) : (
                  <div className="p-2 rounded-xl bg-error-container border border-error/40 flex flex-col gap-2">
                    <span className="text-[11px] text-on-surface">Erase all saved local data?</span>
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmWipeInMenu(false)}
                        className="min-h-[34px] px-2.5 rounded-lg bg-surface text-xs text-on-surface border border-outline"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleWipeAllData}
                        className="min-h-[34px] px-2.5 rounded-lg bg-error text-on-primary text-xs font-semibold"
                      >
                        Wipe
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Adaptive Shell */}
      <div className="relative z-10 flex-1 min-h-0 flex overflow-hidden">
        {/* Persistent Left NavigationRail (Tablet / Desktop) */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex flex-col justify-between shrink-0 w-[72px] lg:w-[200px] border-r border-outline bg-surface p-2 lg:p-3"
        >
          <div className="flex flex-col gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveView(item.id)}
                  className={`min-h-[48px] px-2.5 lg:px-3.5 rounded-xl flex items-center justify-center lg:justify-between gap-2.5 transition-colors border ${
                    active
                      ? 'bg-primary-container border-primary/40 text-primary'
                      : 'border-transparent text-on-surface-muted hover:text-on-surface hover:bg-surface-elevated'
                  }`}
                >
                  <span className="inline-flex items-center gap-3 min-w-0">
                    <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                    <span className="hidden lg:inline text-sm font-medium truncate">
                      {item.label}
                    </span>
                  </span>
                  {item.badge && item.badge > 0 ? (
                    <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-surface-variant border border-outline-strong text-[11px] font-semibold font-mono-tabular text-primary">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            aria-current={activeView === 'settings' ? 'page' : undefined}
            onClick={() => setActiveView('settings')}
            className={`min-h-[48px] px-2.5 lg:px-3.5 rounded-xl flex items-center justify-center lg:justify-start gap-3 transition-colors border ${
              activeView === 'settings'
                ? 'bg-primary-container border-primary/40 text-primary'
                : 'border-transparent text-on-surface-muted hover:text-on-surface hover:bg-surface-elevated'
            }`}
          >
            <Settings className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="hidden lg:inline text-sm font-medium">Settings</span>
          </button>
        </nav>

        {/* Active Workspace Content */}
        <main className="flex-1 min-h-0 flex flex-col bg-bg overflow-hidden">
          {activeView === 'chat' ? (
            <div className="flex-1 min-h-0 flex flex-col">
              {/* Compact Instrument HUD Strip — NO duplicate model selector pill */}
              <div className="shrink-0 w-full max-w-[800px] mx-auto px-4 sm:px-6 pt-3 pb-2 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <QuantumCore state={coreState} onToggleListen={handleToggleListen} compact />
                  <span className="text-xs font-medium text-on-surface-secondary truncate">
                    {coreState === 'awaiting-permission'
                      ? 'Approval needed'
                      : coreState === 'listening'
                        ? 'Listening…'
                        : coreState === 'thinking'
                          ? 'Generating…'
                          : coreState === 'speaking'
                            ? 'Speaking…'
                            : 'Tap to speak'}
                  </span>
                </div>

                <span
                  className={`inline-flex items-center gap-1.5 min-h-[28px] px-2.5 rounded-full border text-[11px] font-medium whitespace-nowrap ${activeRuntimeBadge.badgeClass}`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${activeRuntimeBadge.dotClass}`}
                    aria-hidden="true"
                  />
                  <span>{runtimeStripText}</span>
                </span>
              </div>

              {/* Scrollable Chat Reading Column with scroll-padding so first metadata bar never clips */}
              <div
                data-testid="hud-log"
                className="flex-1 min-h-0 overflow-y-auto hud-scroll scroll-pt-5 scroll-pb-5 px-4 sm:px-6 py-4"
              >
                <div className="max-w-[800px] w-full mx-auto flex flex-col">
                  {!hasUserMessages ? (
                    <div className="py-8 sm:py-12 flex flex-col items-center gap-8">
                      <div className="text-center flex flex-col items-center gap-2 max-w-md">
                        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-on-surface tracking-tight">
                          {formatGreeting(addr)}
                        </h1>
                        <p className="text-sm text-on-surface-muted leading-relaxed">
                          {selectedModel.id === 'offline-core'
                            ? 'Running local rule engine (non-LLM) with zero network traffic. Switch models anytime from the top bar.'
                            : `Ready with ${selectedModel.shortName || selectedModel.name}. Your chats and Vault rules stay in local storage.`}
                        </p>
                      </div>

                      <div className="w-full grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {STARTER_CARDS.map((card) => (
                          <button
                            key={card.title}
                            type="button"
                            onClick={() => {
                              if (card.search && !webSearchEnabled) {
                                setWebSearchEnabled(true);
                              }
                              void sendCommand(card.prompt, { forceWebSearch: card.search });
                            }}
                            className="min-h-[84px] p-4 rounded-xl bg-surface-elevated border border-outline hover:border-primary/60 text-left flex flex-col justify-center gap-1 transition-colors"
                          >
                            <span className="text-sm font-semibold text-on-surface">
                              {card.title}
                            </span>
                            <span className="text-xs text-on-surface-muted leading-snug">
                              {card.subtitle}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    messages.map((msg) => (
                      <HudMessageCard
                        key={msg.id}
                        message={msg}
                        userLabel={addr || 'You'}
                        onResolveAction={handleResolvePendingAction}
                        onRetryPrompt={(prompt) => void sendCommand(prompt)}
                        onOpenModels={() => setActiveView('models')}
                        onSwitchOllama={() => {
                          const ollamaCandidate =
                            OPEN_SOURCE_MODEL_CATALOG.find(
                              (m) => m.ollamaTag && localOllamaTags.some((t) => doesBackendModelMatch(m.ollamaTag!, t))
                            ) || OPEN_SOURCE_MODEL_CATALOG.find((m) => m.runtime === 'ollama');
                          if (ollamaCandidate) {
                            handleSelectModel(ollamaCandidate);
                          }
                          setActiveView('models');
                        }}
                        onSpeakMessage={(text) =>
                          speakShamia(text.replace(/^\[[^\]]+\]\s*/, ''), {
                            enabled: true,
                            persona: voicePersona,
                            onStart: () => setIsSpeaking(true),
                            onEnd: () => setIsSpeaking(false),
                          })
                        }
                      />
                    ))
                  )}

                  {isThinking && (
                    <div className="my-2 px-4 py-3 rounded-2xl bg-surface-elevated border border-outline text-xs text-on-surface-secondary flex items-center justify-between gap-3">
                      <span>Generating response…</span>
                      <button
                        type="button"
                        onClick={handleStopResponse}
                        className="min-h-[36px] px-3 rounded-lg bg-error text-on-primary font-semibold inline-flex items-center gap-1.5 shrink-0 hover:opacity-90"
                      >
                        <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                        <span>Stop</span>
                      </button>
                    </div>
                  )}

                  <div ref={logEndRef} />
                </div>
              </div>

              {/* Media Bar, Error Banner, Voice Interim */}
              <div className="shrink-0 w-full max-w-[800px] mx-auto px-4 sm:px-6 flex flex-col gap-2">
                {musicActive && (
                  <MediaBar
                    track={activeTrack}
                    isPlaying={musicPlaying}
                    volume={musicVolume}
                    onTogglePlay={handleToggleMusic}
                    onNextTrack={handleNextTrack}
                    onStop={handleStopMusic}
                    onVolumeChange={handleVolumeChange}
                  />
                )}

                {fallbackBanner && (
                  <div
                    role="status"
                    className="px-3.5 py-2 rounded-xl bg-warning-container border border-warning/40 text-xs text-warning flex items-center justify-between gap-2"
                  >
                    <span className="truncate">{fallbackBanner}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setActiveView('models')}
                        className="min-h-[28px] px-2.5 rounded-lg bg-warning/15 hover:bg-warning/25 border border-warning/30 text-[11px] font-semibold text-warning transition-colors"
                      >
                        Models
                      </button>
                      <button
                        type="button"
                        onClick={() => setFallbackBanner(null)}
                        aria-label="Dismiss fallback notice"
                        className="min-h-[28px] min-w-[28px] flex items-center justify-center text-warning hover:opacity-80"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}

                {errorBanner && (
                  <div
                    role="alert"
                    className="px-3.5 py-2.5 rounded-xl bg-error-container border border-error/40 text-xs text-on-surface flex items-center justify-between gap-2"
                  >
                    <span>{errorBanner}</span>
                    <button
                      type="button"
                      onClick={() => setErrorBanner(null)}
                      aria-label="Dismiss alert"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center text-error hover:opacity-80 shrink-0"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                )}

                {isListening && (
                  <div className="px-3.5 py-2 rounded-xl bg-primary-container border border-primary/40 text-xs text-primary">
                    {interimVoice ? `"${interimVoice}"` : 'Listening for your voice…'}
                  </div>
                )}
              </div>

              {/* Unified Input Bar — Single solid primary button */}
              <form
                onSubmit={handleSubmitForm}
                className="shrink-0 w-full max-w-[800px] mx-auto px-4 sm:px-6 pt-2 pb-3 flex items-center gap-2"
              >
                <button
                  type="button"
                  onClick={handleToggleListen}
                  aria-label={isListening ? 'Stop voice capture' : 'Start voice capture'}
                  className={`min-h-[48px] min-w-[48px] rounded-xl border flex items-center justify-center transition-colors shrink-0 ${
                    isListening
                      ? 'bg-primary-container border-primary text-primary'
                      : 'bg-surface-elevated border-outline text-on-surface-secondary hover:text-on-surface hover:border-outline-strong'
                  }`}
                >
                  {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                </button>

                <label className="sr-only" htmlFor="shamia-command-input">
                  Message {SYSTEM_NAME}
                </label>
                <input
                  id="shamia-command-input"
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="Message S.H.A.M.I.A."
                  className="flex-1 min-w-0 min-h-[48px] px-4 rounded-xl bg-surface-elevated border border-outline text-sm text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
                />

                <button
                  type="button"
                  onClick={() => setWebSearchEnabled((v) => !v)}
                  aria-pressed={webSearchEnabled}
                  aria-label={
                    webSearchEnabled ? 'Disable web search' : 'Enable web search'
                  }
                  title={webSearchEnabled ? 'Web search is ON' : 'Web search is OFF'}
                  className={`relative min-h-[48px] min-w-[48px] rounded-xl border flex items-center justify-center transition-colors shrink-0 ${
                    webSearchEnabled
                      ? 'bg-surface-elevated border-warning/60 text-warning'
                      : 'bg-surface-elevated border-outline text-on-surface-muted hover:text-on-surface hover:border-outline-strong'
                  }`}
                >
                  <Globe className="w-5 h-5" aria-hidden="true" />
                  {webSearchEnabled && (
                    <span
                      aria-hidden="true"
                      className="absolute top-2 right-2 w-2 h-2 rounded-full bg-warning"
                    />
                  )}
                </button>

                {isThinking ? (
                  <button
                    type="button"
                    onClick={handleStopResponse}
                    aria-label="Stop response"
                    className="min-h-[48px] min-w-[48px] px-4 rounded-xl bg-error text-on-primary font-semibold text-sm hover:opacity-90 active:scale-95 transition-all flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <Square className="w-4 h-4 fill-current" aria-hidden="true" />
                    <span className="hidden sm:inline">Stop</span>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!inputText.trim()}
                    aria-label="Send message"
                    className="min-h-[48px] min-w-[48px] px-4 rounded-xl bg-primary text-on-primary font-semibold text-sm hover:bg-primary-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-1.5 shrink-0"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    <span className="hidden sm:inline">Send</span>
                  </button>
                )}
              </form>
            </div>
          ) : activeView === 'settings' ? (
            <div className="flex-1 min-h-0 overflow-y-auto hud-scroll px-4 sm:px-6 py-5">
              <div className="max-w-[800px] w-full mx-auto">
                <SettingsView
                  identity={identity}
                  voicePersona={voicePersona}
                  voiceOutputEnabled={voiceOutputEnabled}
                  sfxEnabled={sfxEnabled}
                  webSearchEnabled={webSearchEnabled}
                  strictModelMatch={strictModelMatch}
                  ensembleEnabled={ensembleEnabled}
                  ensembleCount={ensembleModelIds.length}
                  onOpenProfile={() => setProfileModalOpen(true)}
                  onChangeVoicePersona={setVoicePersona}
                  onToggleVoiceOutput={(enabled) => {
                    if (!enabled) stopSpeakingShamia();
                    setVoiceOutputEnabled(enabled);
                  }}
                  onToggleSfx={setSfxEnabled}
                  onToggleWebSearch={setWebSearchEnabled}
                  onToggleStrictModelMatch={setStrictModelMatch}
                  onToggleEnsemble={setEnsembleEnabled}
                  onExportData={handleExportData}
                  onWipeAllData={handleWipeAllData}
                />
              </div>
            </div>
          ) : (
            <div className="flex-1 min-h-0 overflow-hidden px-4 sm:px-6 py-4">
              <div
                className={`h-full w-full mx-auto flex flex-col min-h-0 ${
                  activeView === 'models' ? 'max-w-[900px]' : 'max-w-[800px]'
                }`}
              >
                <div className="pb-3 shrink-0">
                  <h1 className="font-display text-xl font-semibold text-on-surface capitalize">
                    {activeView === 'tasks'
                      ? 'Tasks & Memory'
                      : activeView === 'models'
                        ? 'Models & Runtimes'
                        : 'Permission Vault'}
                  </h1>
                </div>
                <div className="flex-1 min-h-0">
                  <MemoryAndPermissionsPanel {...panelProps} />
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Compact Mobile Bottom NavigationBar (< 768px) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden shrink-0 border-t border-outline bg-surface px-1 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-4 h-16">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveView(item.id)}
                className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  active ? 'text-primary' : 'text-on-surface-muted'
                }`}
              >
                <div className="relative flex items-center justify-center">
                  <Icon className="w-5 h-5" aria-hidden="true" />
                  {item.badge && item.badge > 0 ? (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-primary-container border border-primary/40 text-primary text-[10px] font-semibold font-mono-tabular flex items-center justify-center">
                      {item.badge}
                    </span>
                  ) : null}
                </div>
                <span className="text-[11px] font-medium">{item.mobileLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Profile Modal */}
      {profileModalOpen && (
        <AccountIdentityModal
          identity={identity}
          onSave={(next) => {
            setIdentity(next);
            const suffix = formatAddressSuffix(next.addressAs);
            const confirmMsg = next.fullName.trim()
              ? `Profile updated${suffix}. Saved name: ${next.fullName.trim()}.`
              : `Profile updated${suffix}.`;
            setMessages((prev) => [
              ...prev,
              {
                id: createSafeId('msg-profile'),
                role: 'assistant',
                text: confirmMsg,
                timestamp: new Date().toISOString(),
                source: 'offline-core',
                runtimeMode: 'OFFLINE_CORE',
                modelLabel: 'Offline Core',
              },
            ]);
            speakReply(confirmMsg);
          }}
          onClose={() => setProfileModalOpen(false)}
        />
      )}
    </div>
  );
}
