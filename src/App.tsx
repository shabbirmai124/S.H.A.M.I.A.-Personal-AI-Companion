import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Cpu,
  Globe,
  Mic,
  MicOff,
  PanelRight,
  RotateCcw,
  Send,
  Square,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AccountIdentityModal } from './components/AccountIdentityModal';
import { HudMessageCard } from './components/HudMessageCard';
import { MediaBar } from './components/MediaBar';
import { MemoryAndPermissionsPanel, type PanelTab } from './components/MemoryAndPermissionsPanel';
import { QuantumCore } from './components/QuantumCore';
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
import { buildShamiaSystemInstruction } from './lib/shamiaPrompts';
import { verifyActionPermissionAtExecutor } from './lib/toolExecutor';
import type { ServerModelVerifyEntry } from './components/OpenSourceModelHub';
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
  ResponseMetrics,
  RoutineItem,
  SyllabusItem,
  TaskItem,
  UserIdentityProfile,
  VoicePersona,
} from './types/shamia';

const STORAGE_KEYS = {
  tasks: 'shamia.tasks.v1',
  notes: 'shamia.notes.v1',
  alarms: 'shamia.alarms.v1',
  routine: 'shamia.routine.v1',
  syllabus: 'shamia.syllabus.v1',
  memoryFacts: 'shamia.memoryFacts.v1',
  messages: 'shamia.messages.v1',
  draftInput: 'shamia.draftInput.v1',
  permissions: 'shamia.permissions.v1',
  identity: 'shamia.identity.v1',
  controls: 'shamia.controls.v1',
  modelId: 'shamia.model.v3',
  ollamaUrl: 'shamia.ollama.v1',
  strictModelMatch: 'shamia.strictModelMatch.v1',
  ensembleEnabled: 'shamia.ensembleEnabled.v1',
  ensembleModels: 'shamia.ensembleModels.v1',
  voicePersona: 'shamia.voicePersona.v1',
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
  const tokensPerSec = elapsedMs >= 50 ? Math.round((approxTokens / (elapsedMs / 1000)) * 10) / 10 : undefined;
  return { elapsedMs, approxTokens, tokensPerSec };
}

function createWelcomeMessage(addressAs: string, model: OpenSourceModelSpec): HudMessage {
  return {
    id: createSafeId('msg-welcome'),
    role: 'assistant',
    text: `Good to see you, ${addressAs || 'Sir'}. How can I help today?`,
    timestamp: new Date().toISOString(),
    modelLabel: model.name,
    source: model.runtime === 'built-in' ? 'offline-core' : 'cloud-gemini',
  };
}

const QUICK_SUGGESTIONS: Array<{ label: string; prompt: string; search?: boolean }> = [
  { label: 'Status Report', prompt: 'Status Report' },
  { label: 'Practice English', prompt: 'Let us practice spoken English together.' },
  { label: 'I Feel Stressed', prompt: 'I am feeling overwhelmed today and need a calm check-in.' },
  { label: '4nm vs 6nm Phones', prompt: 'Which phones have a 4nm processor or 6nm processor?', search: true },
  { label: 'Set Alarm', prompt: 'Set alarm in 5 minutes' },
  { label: 'Play Music', prompt: 'Play focus music' },
];

export default function App() {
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
  const [permissions, setPermissions] = useState<PermissionRule[]>(() =>
    loadStoredJson(STORAGE_KEYS.permissions, DEFAULT_PERMISSION_RULES)
  );
  const [deviceControls, setDeviceControls] = useState<DeviceControlState>(() =>
    loadStoredJson(STORAGE_KEYS.controls, DEFAULT_DEVICE_CONTROLS)
  );
  const [selectedModelId, setSelectedModelId] = useState<string>(() =>
    loadStoredJson(STORAGE_KEYS.modelId, 'gemma-4-free')
  );
  const [voicePersona, setVoicePersona] = useState<VoicePersona>(() =>
    loadStoredJson(STORAGE_KEYS.voicePersona, 'female')
  );
  const [rightTab, setRightTab] = useState<PanelTab>('memory');
  const [ollamaUrl, setOllamaUrl] = useState<string>(() =>
    loadStoredJson(STORAGE_KEYS.ollamaUrl, 'http://127.0.0.1:11434')
  );
  const [webSearchEnabled, setWebSearchEnabled] = useState<boolean>(true);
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
      return stored;
    }
    const initialId = loadStoredJson(STORAGE_KEYS.modelId, 'gemma-4-free');
    const initialModel =
      OPEN_SOURCE_MODEL_CATALOG.find((m) => m.id === initialId) || OPEN_SOURCE_MODEL_CATALOG[0];
    const initialIdentity = loadStoredJson(STORAGE_KEYS.identity, DEFAULT_USER_IDENTITY);
    return [createWelcomeMessage(initialIdentity.addressAs || 'Sir', initialModel)];
  });

  const [inputText, setInputText] = useState<string>(() =>
    loadStoredJson(STORAGE_KEYS.draftInput, '')
  );
  const [interimVoice, setInterimVoice] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState(true);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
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

  // Live Verification State
  const [strictModelMatch, setStrictModelMatch] = useState<boolean>(() =>
    loadStoredJson(STORAGE_KEYS.strictModelMatch, true)
  );
  const [verifiedModelStatus, setVerifiedModelStatus] = useState<
    Record<string, ServerModelVerifyEntry>
  >({});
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

  const permissionMap = useMemo(() => policiesRecordFromRules(permissions), [permissions]);
  const selectedModel: OpenSourceModelSpec = useMemo(() => {
    const customList = loadCustomOpenSourceModels();
    return (
      customList.find((m) => m.id === selectedModelId) ||
      OPEN_SOURCE_MODEL_CATALOG.find((m) => m.id === selectedModelId) ||
      OPEN_SOURCE_MODEL_CATALOG[0]
    );
  }, [selectedModelId]);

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

  const addr = identity.addressAs.trim() || 'Sir';

  // Local persistence
  useEffect(() => saveStoredJson(STORAGE_KEYS.identity, identity), [identity]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.tasks, tasks), [tasks]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.notes, notes), [notes]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.alarms, alarms), [alarms]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.routine, routine), [routine]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.syllabus, syllabus), [syllabus]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.memoryFacts, memoryFacts), [memoryFacts]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.permissions, permissions), [permissions]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.controls, deviceControls), [deviceControls]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.modelId, selectedModelId), [selectedModelId]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.voicePersona, voicePersona), [voicePersona]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.ollamaUrl, ollamaUrl), [ollamaUrl]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.strictModelMatch, strictModelMatch), [strictModelMatch]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.ensembleEnabled, ensembleEnabled), [ensembleEnabled]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.ensembleModels, ensembleModelIds), [ensembleModelIds]);
  useEffect(() => saveStoredJson(STORAGE_KEYS.draftInput, inputText), [inputText]);
  useEffect(() => {
    saveStoredJson(STORAGE_KEYS.messages, messages.slice(-MAX_PERSISTED_MESSAGES));
  }, [messages]);

  // Lifecycle-aware animation pause
  useEffect(() => {
    const onVisChange = () => setIsPageHidden(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onVisChange);
    return () => document.removeEventListener('visibilitychange', onVisChange);
  }, []);

  // Verify live server models
  useEffect(() => {
    let cancelled = false;
    fetch('/api/models/verify')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { models?: Record<string, ServerModelVerifyEntry> } | null) => {
        if (!cancelled && data?.models) {
          setVerifiedModelStatus(data.models);
        }
      })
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
          const notice = `Excuse the interruption, ${addr}. Your alarm "${alarmRef.label}" is ringing now.`;
          setMessages((msgs) => [
            ...msgs,
            {
              id: createSafeId('msg-alarm'),
              role: 'assistant',
              text: notice,
              timestamp: new Date().toISOString(),
              source: 'offline-core',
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
  }, [addr, voiceOutputEnabled, voicePersona]);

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
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isThinking]);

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
    setLiveAnnouncement(
      wasThinking ? `Generation stopped after ${elapsedMs}ms.` : 'Stopped.'
    );
    if (wasThinking) {
      setMessages((prev) => [
        ...prev,
        {
          id: createSafeId('msg-stop'),
          role: 'assistant',
          text: `Response stopped immediately, ${addr}. Ready whenever you are.`,
          timestamp: new Date().toISOString(),
          modelLabel: selectedModel.name,
          source: selectedModel.runtime === 'built-in' ? 'offline-core' : 'cloud-gemini',
          metrics: elapsedMs > 0 ? { elapsedMs } : undefined,
        },
      ]);
    }
  }, [addr, isListening, isThinking, selectedModel.name, selectedModel.runtime]);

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
    setMessages([
      {
        id: createSafeId('msg-welcome'),
        role: 'assistant',
        text: `Fresh conversation started with **${selectedModel.name}**, ${addr}.`,
        timestamp: new Date().toISOString(),
        modelLabel: selectedModel.name,
        source: selectedModel.runtime === 'built-in' ? 'offline-core' : 'cloud-gemini',
      },
    ]);
    setLiveAnnouncement(`Started new chat with ${selectedModel.name}.`);
  }, [addr, selectedModel.name, selectedModel.runtime]);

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
      setMessages((prev) => [
        ...prev,
        {
          id: createSafeId('msg-switch'),
          role: 'assistant',
          text: `Switched to **${spec.name}**, ${addr}.`,
          timestamp: new Date().toISOString(),
          modelLabel: spec.name,
          source: spec.runtime === 'built-in' ? 'offline-core' : 'cloud-gemini',
        },
      ]);
      setLiveAnnouncement(`Active model changed to ${spec.name}.`);
    },
    [addr]
  );

  const handleFallbackNotice = useCallback((reason: string) => {
    setLiveAnnouncement(reason);
  }, []);

  // Escape key cancels active response/voice OR closes modal/drawer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (profileModalOpen) {
        e.preventDefault();
        setProfileModalOpen(false);
        return;
      }
      if (mobileDrawerOpen) {
        e.preventDefault();
        setMobileDrawerOpen(false);
        return;
      }
      if (isThinking || isSpeaking || isListening) {
        e.preventDefault();
        handleStopResponse();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleStopResponse, isListening, isSpeaking, isThinking, mobileDrawerOpen, profileModalOpen]);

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
              text: `I need at least 3 valid digits to dial that number, ${addr}.`,
              updatedPayload: clonedPayload,
            };
          }
          clonedPayload.phoneNumber = cleanPhone;
          return {
            ok: true,
            text: `Dialer ready for ${cleanPhone}, ${addr}. Select the dial link below to place the call.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'open_app': {
          const appName = String(clonedPayload.appName || 'Application');
          return {
            ok: true,
            text: `${appName} launch authorized, ${addr}. Select the launch link below to open it.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'toggle_wifi': {
          const enabled = Boolean(clonedPayload.enabled);
          setDeviceControls((prev) => ({ ...prev, wifi: enabled }));
          return {
            ok: true,
            text: `Wi-Fi has been switched ${enabled ? 'on' : 'off'}, ${addr}.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'toggle_bluetooth': {
          const enabled = Boolean(clonedPayload.enabled);
          setDeviceControls((prev) => ({ ...prev, bluetooth: enabled }));
          return {
            ok: true,
            text: `Bluetooth has been switched ${enabled ? 'on' : 'off'}, ${addr}.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'toggle_dnd': {
          const enabled = Boolean(clonedPayload.enabled);
          setDeviceControls((prev) => ({ ...prev, dnd: enabled }));
          return {
            ok: true,
            text: `Do Not Disturb is now ${enabled ? 'enabled' : 'disabled'}, ${addr}.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'toggle_flashlight': {
          const enabled = Boolean(clonedPayload.enabled);
          setDeviceControls((prev) => ({ ...prev, flashlight: enabled }));
          return {
            ok: true,
            text: `Flashlight beam is now ${enabled ? 'on' : 'off'}, ${addr}.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'set_brightness': {
          const level = Math.max(25, Math.min(100, Number(clonedPayload.level || 100)));
          clonedPayload.level = level;
          setDeviceControls((prev) => ({ ...prev, brightness: level }));
          return {
            ok: true,
            text: `Display brightness adjusted to ${level}%, ${addr}.`,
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
              ? `Now playing "${track.title}", ${addr}.`
              : `Audio output could not start in this browser context, ${addr}.`,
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
            text: `Alarm "${label}" is armed for ${formattedTime}, ${addr}.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'add_task': {
          const title = String(clonedPayload.title || '');
          const priority = clonedPayload.priority === 'high' ? 'high' : 'normal';
          setTasks((prev) => addTaskItem(prev, title, priority));
          return {
            ok: true,
            text: `Priority "${title}" saved to your ledger, ${addr}.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'clear_completed_tasks': {
          setTasks((prev) => clearCompletedTaskItems(prev));
          return {
            ok: true,
            text: `Completed tasks have been cleared, ${addr}.`,
            updatedPayload: clonedPayload,
          };
        }
        case 'add_note': {
          const content = String(clonedPayload.content || '');
          setNotes((prev) => addNoteItem(prev, content));
          return {
            ok: true,
            text: `Note archived locally, ${addr}.`,
            updatedPayload: clonedPayload,
          };
        }
        default:
          return {
            ok: true,
            text: `Action completed, ${addr}.`,
            updatedPayload: clonedPayload,
          };
      }
    },
    [addr, musicVolume, permissionMap, trackIndex]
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
        const text = `Permission for "${proposed.title}" is set to Deny in your Vault, ${addr}. Blocked at the executor layer.`;
        setMessages((prev) => [
          ...prev,
          {
            id: createSafeId('msg-gate'),
            role: 'assistant',
            text,
            timestamp: new Date().toISOString(),
            source: 'permission-gate',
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
        pendingPromptText || `Awaiting your authorization for "${proposed.title}", ${addr}.`;
      setMessages((prev) => [
        ...prev,
        {
          id: createSafeId('msg-ask'),
          role: 'assistant',
          text,
          timestamp: new Date().toISOString(),
          source: 'permission-gate',
          pendingAction: pending,
        },
      ]);
      speakReply(text);
    },
    [addr, executeAuthorizedAction, permissionMap, speakReply]
  );

  const handleResolvePendingAction = useCallback(
    (
      messageId: string,
      action: PendingAction,
      decision: 'authorize-once' | 'always-allow' | 'deny',
      overridePhone?: string
    ) => {
      if (decision === 'deny') {
        const denyText = `Understood, ${addr}. I have declined "${action.title}" and respected your permission.`;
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
        },
      ]);
      speakReply(outcome.text);
    },
    [addr, executeAuthorizedAction, speakReply, updatePermissionPolicy]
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
      const wantsSearch =
        !isModelCheckQuery && shouldTriggerLiveSearch(trimmed, options?.forceWebSearch);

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
              const refusal = `Memory storage is set to Deny in your Permission Vault, ${addr}.`;
              setMessages((prev) => [
                ...prev,
                {
                  id: createSafeId('msg-j'),
                  role: 'assistant',
                  text: refusal,
                  timestamp: new Date().toISOString(),
                  source: 'permission-gate',
                  modelLabel: selectedModel.name,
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
                modelLabel: selectedModel.name,
                metrics: buildMetrics(startMs, local.replyText!),
              },
            ]);
            speakReply(local.replyText);
            clearControllerIfCurrent();
            return;
          }
        }
      }

      // 2. Bounded Hermes-style agent loop (plan -> tool_call -> observe -> reflect)
      setIsThinking(true);
      setLiveAnnouncement(`Generating response with ${selectedModel.name}...`);

      try {
        const planned = planLocalToolCalls(trimmed, {
          webSearchEnabled: webSearchEnabled || Boolean(options?.forceWebSearch),
          isOnline,
        });

        let groundingLinks: GroundingLink[] = [];
        let webSummary = '';
        let agentTrace: AgentTrace | undefined;

        const nonSearchCalls = planned.calls.filter((c) => c.toolName !== 'web_search');
        const shouldRunLoop =
          nonSearchCalls.length > 0 || (wantsSearch && webSearchEnabled && isOnline);

        if (shouldRunLoop) {
          const callsToRun = [...planned.calls];
          if (
            wantsSearch &&
            webSearchEnabled &&
            isOnline &&
            !callsToRun.some((c) => c.toolName === 'web_search')
          ) {
            callsToRun.push({
              toolName: 'web_search',
              args: { query: trimmed },
              reason: 'Fetch and deduplicate cited web sources',
            });
          }

          const loopResult = await runBoundedAgentLoop({
            plan: planned.plan,
            calls: callsToRun,
            ctx: {
              policies: permissionMap,
              notes,
              tasks,
              memoryFacts,
              webSearchEnabled,
              isOnline,
              signal: controller.signal,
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

          // Direct deterministic answer when only local tools (calculate / read_memory / read_notes) were requested
          const onlyLocalDeterministic =
            loopResult.observations.length > 0 &&
            callsToRun.every(
              (c) =>
                c.toolName === 'calculate' ||
                c.toolName === 'read_memory' ||
                c.toolName === 'read_notes'
            );

          if (onlyLocalDeterministic) {
            const answer = loopResult.observations
              .map((obs) => obs.observation)
              .join('\n\n');
            setMessages((prev) => [
              ...prev,
              {
                id: createSafeId('msg-tool'),
                role: 'assistant',
                text: answer,
                timestamp: new Date().toISOString(),
                intent: detectedIntent,
                source: 'offline-core',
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

        // Engine C: Backend Router (/api/shamia/chat)
        if (isOnline) {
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
                useResearch: wantsSearch && webSearchEnabled,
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
              const finalReply = data.replyText || `How can I help further, ${addr}?`;
              const metrics = buildMetrics(startMs, finalReply);

              setMessages((prev) => [
                ...prev,
                {
                  id: createSafeId('msg-j'),
                  role: 'assistant',
                  text: finalReply,
                  timestamp: new Date().toISOString(),
                  intent: detectedIntent,
                  source:
                    data.source ||
                    (selectedModel.id === 'offline-core' ? 'offline-core' : 'cloud-gemini'),
                  modelLabel: confirmedLabel,
                  provenance: data.provenance,
                  coachingTip: data.coachingTip,
                  showBreathingTool: data.showBreathingTool,
                  agentTrace,
                  metrics,
                  groundingLinks:
                    data.groundingLinks && data.groundingLinks.length > 0
                      ? data.groundingLinks
                      : groundingLinks,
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
            addr,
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
            source: 'offline-core',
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
            : `Unable to reach ${selectedModel.name}, ${addr}.`;
        setErrorBanner(msg);
        setMessages((prev) => [
          ...prev,
          {
            id: createSafeId('msg-err'),
            role: 'assistant',
            text: msg,
            timestamp: new Date().toISOString(),
            source: 'offline-core',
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
    setMobileDrawerOpen(false);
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
    setInputText('');
    setMessages([createWelcomeMessage(DEFAULT_USER_IDENTITY.addressAs, selectedModel)]);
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
        `Microphone access is set to Deny in your Permission Vault, ${addr}. Enable it there anytime.`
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
            ? `Browser microphone permission was declined, ${addr}.`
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
          ? `Install Whisper Tiny.en in the Models tab for offline voice capture, ${addr}.`
          : `Speech recognition is not supported in this browser, ${addr}. Text input remains fully active.`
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
  }, [addr, isListening, isOnline, isSpeaking, permissionMap, sendCommand, updatePermissionPolicy]);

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

  // Single shared panelProps object for desktop and mobile drawers
  const buildPanelProps = (closeOnAction: boolean) => ({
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
      if (closeOnAction) setMobileDrawerOpen(false);
      const map = {
        wifi: { type: 'toggle_wifi' as const, label: 'Wi-Fi' },
        bluetooth: { type: 'toggle_bluetooth' as const, label: 'Bluetooth' },
        dnd: { type: 'toggle_dnd' as const, label: 'Do Not Disturb' },
        flashlight: { type: 'toggle_flashlight' as const, label: 'Flashlight' },
      };
      const target = map[setting];
      stageOrExecuteAction({
        type: target.type,
        capability: 'device_control',
        title: `${nextVal ? 'Enable' : 'Disable'} ${target.label}`,
        detail: `Update ${target.label} state on your phone controls.`,
        payload: { enabled: nextVal },
      });
    },
    onRequestBrightness: (level: number) => {
      if (closeOnAction) setMobileDrawerOpen(false);
      stageOrExecuteAction({
        type: 'set_brightness',
        capability: 'device_control',
        title: `Set Brightness to ${level}%`,
        detail: `Adjust display luminance to ${level}%.`,
        payload: { level },
      });
    },
    onRequestDial: (target: string) => {
      if (closeOnAction) setMobileDrawerOpen(false);
      const clean = validatePhoneNumber(target);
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
      if (closeOnAction) setMobileDrawerOpen(false);
      const resolved = resolveSupportedApp(appName);
      if (!resolved) return;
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
      if (closeOnAction) setMobileDrawerOpen(false);
    },
    onChangeOllamaUrl: setOllamaUrl,
    onUpdateLocalOllamaTags: setLocalOllamaTags,
    onToggleWebSearch: setWebSearchEnabled,
    onToggleStrictModelMatch: setStrictModelMatch,
    onToggleEnsemble: setEnsembleEnabled,
    onToggleEnsembleModel: handleToggleEnsembleModel,
    onFallbackNotice: handleFallbackNotice,
    activeTab: rightTab,
    onTabChange: setRightTab,
  });

  return (
    <div
      className={`relative min-h-screen h-screen flex flex-col bg-bg text-on-surface overflow-hidden transition-[filter] duration-300 ${
        isPageHidden ? 'app-hidden' : ''
      }`}
      style={{ filter: `brightness(${deviceControls.brightness}%)` }}
    >
      {/* Screen-reader live region for streaming/stop/fallback announcements */}
      <div role="status" aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      {/* Subtle Ambient Backdrop */}
      <div aria-hidden="true" className="fixed inset-0 pointer-events-none z-0">
        <img
          src="/src/assets/images/obsidian_cockpit_backdrop_1794989912303.jpg"
          alt=""
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover opacity-40"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-bg/90 via-bg/75 to-bg/95" />
      </div>

      {/* Flashlight Simulation Overlay */}
      {deviceControls.flashlight && (
        <div
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none z-30 bg-radial from-warning/20 via-transparent to-transparent"
        />
      )}

      {/* Header */}
      <header className="relative z-10 shrink-0 h-14 px-4 sm:px-6 border-b border-outline bg-surface/90 backdrop-blur-xl flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="font-display text-lg font-semibold tracking-wider text-on-surface whitespace-nowrap shrink-0">
            {SYSTEM_NAME}
          </span>
          <span className="hidden sm:inline-block h-4 w-px bg-outline-strong" aria-hidden="true" />
          <button
            type="button"
            onClick={() => setRightTab('models')}
            title="Switch model or runtime"
            className="hidden sm:inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1 rounded-lg bg-surface-elevated border border-outline hover:border-primary/50 text-xs text-on-surface-secondary hover:text-on-surface transition-colors truncate"
          >
            <Cpu className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
            <span className="truncate">
              {ensembleEnabled ? `Ensemble (${ensembleModelIds.length})` : selectedModel.name}
            </span>
          </button>

          <button
            type="button"
            onClick={handleNewChat}
            title={`Start a new chat with ${selectedModel.name}`}
            aria-label="Start new chat"
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1 rounded-lg bg-surface-elevated border border-outline hover:border-primary/50 text-xs font-medium text-primary-hover hover:text-on-surface transition-colors shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>New Chat</span>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {(isThinking || isSpeaking) && (
            <button
              type="button"
              onClick={handleStopResponse}
              aria-label="Stop current response immediately"
              className="min-h-[40px] px-3 rounded-xl bg-error-container border border-error/50 text-xs font-semibold text-error hover:opacity-90 active:scale-95 transition-all inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              <span>Stop</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setProfileModalOpen(true)}
            aria-label="Edit user name and preferred address"
            className="min-h-[40px] px-3 rounded-xl bg-surface-elevated border border-outline text-xs font-medium text-on-surface hover:border-primary/50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <User className="w-4 h-4 text-primary" aria-hidden="true" />
            <span className="max-w-[130px] truncate">{identity.fullName}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (voiceOutputEnabled) stopSpeakingShamia();
              setVoiceOutputEnabled((v) => !v);
            }}
            aria-label={voiceOutputEnabled ? 'Mute spoken voice' : 'Enable spoken voice'}
            className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl bg-surface-elevated border border-outline text-on-surface-muted hover:text-on-surface hover:border-primary/40 transition-colors flex items-center justify-center gap-1.5 text-xs"
          >
            {voiceOutputEnabled ? (
              <Volume2 className="w-4 h-4 text-primary" aria-hidden="true" />
            ) : (
              <VolumeX className="w-4 h-4" aria-hidden="true" />
            )}
            <span className="hidden sm:inline whitespace-nowrap">
              {voiceOutputEnabled ? 'Voice' : 'Muted'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="Open Tasks, Phone Controls, Models, and Vault"
            className="lg:hidden min-h-[40px] min-w-[40px] rounded-xl bg-surface-elevated border border-outline text-on-surface-secondary hover:text-on-surface flex items-center justify-center"
          >
            <PanelRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Main 3-Column Layout */}
      <div className="relative z-10 flex-1 min-h-0 max-w-[1440px] w-full mx-auto grid grid-cols-1 lg:grid-cols-[290px_minmax(0,1fr)_360px] gap-0 lg:gap-5 lg:px-5 lg:py-4">
        {/* Left Rail */}
        <aside className="hidden lg:flex flex-col gap-4 min-h-0 overflow-y-auto hud-scroll pr-1">
          <div className="rounded-2xl bg-surface/90 backdrop-blur-xl border border-outline p-5 flex flex-col items-center">
            <QuantumCore state={coreState} onToggleListen={handleToggleListen} />
          </div>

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

          <section aria-label="Quick suggestions" className="flex flex-col gap-2">
            <h2 className="text-xs font-semibold tracking-wide text-on-surface-muted">
              Quick Prompts
            </h2>
            <div className="grid grid-cols-2 gap-2">
              {QUICK_SUGGESTIONS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => void sendCommand(chip.prompt, { forceWebSearch: chip.search })}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-surface border border-outline hover:border-primary/50 hover:text-on-surface text-xs font-medium text-on-surface-secondary text-left transition-colors truncate"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </section>
        </aside>

        {/* Center Conversation Stream */}
        <main className="flex flex-col min-h-0 bg-surface/85 backdrop-blur-xl lg:rounded-2xl lg:border lg:border-outline overflow-hidden">
          {/* Mobile Compact Status Strip */}
          <div className="lg:hidden shrink-0 px-4 pt-3 pb-2 border-b border-outline flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <QuantumCore state={coreState} onToggleListen={handleToggleListen} compact />
                <span className="text-xs font-medium text-on-surface-secondary truncate">
                  {coreState === 'awaiting-permission'
                    ? 'Authorization needed'
                    : coreState === 'listening'
                      ? 'Listening...'
                      : coreState === 'thinking'
                        ? 'Thinking...'
                        : 'Tap dial to speak'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setRightTab('models');
                  setMobileDrawerOpen(true);
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface-elevated border border-outline text-xs text-on-surface-secondary max-w-[165px]"
              >
                <Cpu className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {ensembleEnabled ? `Ensemble (${ensembleModelIds.length})` : selectedModel.name}
                </span>
              </button>
            </div>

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

            <div className="flex items-center gap-2 overflow-x-auto pb-1 hud-scroll">
              {QUICK_SUGGESTIONS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => void sendCommand(chip.prompt, { forceWebSearch: chip.search })}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-surface-elevated border border-outline text-xs font-medium text-on-surface-secondary hover:border-primary/50 whitespace-nowrap shrink-0"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          {/* Scrollable Message Log */}
          <div
            data-testid="hud-log"
            className="flex-1 min-h-0 overflow-y-auto hud-scroll px-4 sm:px-6 py-4"
          >
            {messages.map((msg) => (
              <HudMessageCard
                key={msg.id}
                message={msg}
                userLabel={addr}
                onResolveAction={handleResolvePendingAction}
                onRetryPrompt={(prompt) => void sendCommand(prompt)}
                onSpeakMessage={(text) =>
                  speakShamia(text.replace(/^\[[^\]]+\]\s*/, ''), {
                    enabled: true,
                    persona: voicePersona,
                    onStart: () => setIsSpeaking(true),
                    onEnd: () => setIsSpeaking(false),
                  })
                }
              />
            ))}

            {isThinking && (
              <div className="py-3 px-4 my-2 rounded-xl bg-surface-elevated border border-tertiary/40 text-xs text-on-surface flex items-center justify-between gap-3">
                <span>
                  {SYSTEM_NAME} is working with {selectedModel.name}, {addr}...
                </span>
                <button
                  type="button"
                  onClick={handleStopResponse}
                  className="min-h-[36px] px-3 rounded-lg bg-error-container border border-error/50 text-error font-semibold hover:opacity-90 active:scale-95 transition-all inline-flex items-center gap-1.5 shrink-0"
                >
                  <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                  <span>Stop</span>
                </button>
              </div>
            )}

            <div ref={logEndRef} />
          </div>

          {/* Error Banner */}
          {errorBanner && (
            <div
              role="alert"
              className="mx-4 sm:mx-6 mb-2 px-3.5 py-2.5 rounded-xl bg-error-container border border-error/40 text-xs text-on-surface flex items-center justify-between gap-2"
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

          {/* Live Voice Interim Preview */}
          {isListening && (
            <div className="mx-4 sm:mx-6 mb-2 px-3.5 py-2 rounded-xl bg-primary-container border border-primary/35 text-xs text-primary-hover">
              {interimVoice ? `"${interimVoice}"` : `Listening for your voice, ${addr}...`}
            </div>
          )}

          {/* Composer Bar (>=48px touch targets on mobile) */}
          <form
            onSubmit={handleSubmitForm}
            className="shrink-0 p-3 sm:p-4 border-t border-outline bg-bg/95 flex items-center gap-2"
          >
            <button
              type="button"
              onClick={handleToggleListen}
              aria-label={isListening ? 'Stop voice capture' : 'Start voice capture'}
              className={`min-h-[48px] min-w-[48px] rounded-xl flex items-center justify-center transition-colors shrink-0 ${
                isListening
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface-elevated border border-outline text-primary hover:border-primary/50'
              }`}
            >
              {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>

            <button
              type="button"
              onClick={() => setWebSearchEnabled((v) => !v)}
              aria-pressed={webSearchEnabled}
              aria-label={
                webSearchEnabled ? 'Disable live web search' : 'Enable live web search'
              }
              title="Toggle Cited Web Search"
              className={`min-h-[48px] min-w-[48px] rounded-xl flex items-center justify-center transition-colors shrink-0 border ${
                webSearchEnabled
                  ? 'bg-primary-container border-primary/40 text-primary'
                  : 'bg-surface-elevated border-outline text-on-surface-muted hover:text-on-surface'
              }`}
            >
              <Globe className="w-5 h-5" aria-hidden="true" />
            </button>

            <label className="sr-only" htmlFor="shamia-command-input">
              Message {SYSTEM_NAME}
            </label>
            <input
              id="shamia-command-input"
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={`Message ${selectedModel.name.split('·')[0].trim()}, ${addr}...`}
              className="flex-1 min-w-0 min-h-[48px] px-4 py-2.5 rounded-xl bg-surface-elevated border border-outline text-base sm:text-sm text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
            />

            {isThinking ? (
              <button
                type="button"
                onClick={handleStopResponse}
                aria-label="Stop response"
                className="min-h-[48px] min-w-[48px] px-4 rounded-xl bg-error-container border border-error/50 text-error font-semibold text-sm hover:opacity-90 active:scale-95 transition-all flex items-center justify-center gap-1.5 shrink-0"
              >
                <Square className="w-4 h-4 fill-current" aria-hidden="true" />
                <span className="hidden sm:inline">Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!inputText.trim()}
                aria-label="Send command"
                className="min-h-[48px] min-w-[48px] px-4 rounded-xl bg-primary text-on-primary font-semibold text-sm hover:bg-primary-hover disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-1.5 shrink-0"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Send</span>
              </button>
            )}
          </form>
        </main>

        {/* Right Rail */}
        <aside className="hidden lg:flex flex-col min-h-0 rounded-2xl bg-surface/90 backdrop-blur-xl border border-outline p-4 overflow-hidden">
          <MemoryAndPermissionsPanel {...buildPanelProps(false)} />
        </aside>
      </div>

      {/* Mobile Slide-Over Drawer */}
      {mobileDrawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Tasks, Phone Controls, Open-Source Models, and Permission Vault"
          className="fixed inset-0 z-50 lg:hidden bg-bg/80 backdrop-blur-sm flex justify-end"
        >
          <div className="w-full max-w-sm h-full bg-surface border-l border-outline-strong p-4 flex flex-col overflow-hidden">
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-outline shrink-0">
              <span className="font-display text-base font-semibold text-on-surface">
                Workspace &amp; Controls
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close panel"
                className="min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center text-on-surface-muted hover:text-on-surface"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <MemoryAndPermissionsPanel {...buildPanelProps(true)} />
            </div>
          </div>
        </div>
      )}

      {/* Profile Modal */}
      {profileModalOpen && (
        <AccountIdentityModal
          identity={identity}
          onSave={(next) => {
            setIdentity(next);
            const confirmMsg = `Profile updated, ${next.addressAs}. Registered account name: ${next.fullName}.`;
            setMessages((prev) => [
              ...prev,
              {
                id: createSafeId('msg-profile'),
                role: 'assistant',
                text: confirmMsg,
                timestamp: new Date().toISOString(),
                source: 'offline-core',
                modelLabel: selectedModel.name,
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
