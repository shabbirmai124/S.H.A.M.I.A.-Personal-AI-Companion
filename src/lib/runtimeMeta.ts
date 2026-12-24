import type { HudMessage, OpenSourceModelSpec, RuntimeMode } from '../types/shamia';

export interface RuntimeBadgeMeta {
  mode: RuntimeMode;
  label: string;
  shortLabel: string;
  tone: 'cyan' | 'amber' | 'neutral' | 'error';
  dotClass: string;
  badgeClass: string;
  isLocal: boolean;
}

const RUNTIME_BADGE_MAP: Record<RuntimeMode, RuntimeBadgeMeta> = {
  OFFLINE_CORE: {
    mode: 'OFFLINE_CORE',
    label: 'Offline Core',
    shortLabel: 'Offline Core',
    tone: 'neutral',
    dotClass: 'bg-primary',
    badgeClass: 'bg-surface-variant text-on-surface-secondary border-outline-strong',
    isLocal: true,
  },
  LITERT_LOCAL: {
    mode: 'LITERT_LOCAL',
    label: 'Local ONNX',
    shortLabel: 'Local',
    tone: 'cyan',
    dotClass: 'bg-primary',
    badgeClass: 'bg-primary-container text-primary border-primary/40',
    isLocal: true,
  },
  OLLAMA_LOCAL: {
    mode: 'OLLAMA_LOCAL',
    label: 'Local Ollama',
    shortLabel: 'Ollama',
    tone: 'cyan',
    dotClass: 'bg-primary',
    badgeClass: 'bg-primary-container text-primary border-primary/40',
    isLocal: true,
  },
  WEB_GROUNDED: {
    mode: 'WEB_GROUNDED',
    label: 'Web Grounded',
    shortLabel: 'Web On',
    tone: 'amber',
    dotClass: 'bg-warning',
    badgeClass: 'bg-warning-container text-warning border-warning/40',
    isLocal: false,
  },
  CLOUD_API: {
    mode: 'CLOUD_API',
    label: 'Cloud API',
    shortLabel: 'Cloud',
    tone: 'amber',
    dotClass: 'bg-warning',
    badgeClass: 'bg-warning-container text-warning border-warning/40',
    isLocal: false,
  },
};

export function getRuntimeBadgeMeta(mode: RuntimeMode): RuntimeBadgeMeta {
  return RUNTIME_BADGE_MAP[mode];
}

export function getShortModelName(spec: Pick<OpenSourceModelSpec, 'id' | 'name' | 'shortName'>): string {
  if (spec.shortName && spec.shortName.trim().length > 0) {
    return spec.shortName.trim();
  }
  const beforeDot = spec.name.split('·')[0].trim();
  const withoutParens = beforeDot.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  return withoutParens || spec.id;
}

export function resolveActiveRuntimeMode(params: {
  selectedModel: OpenSourceModelSpec;
  loadedBrowserModelId: string | null;
  hasNativePipeline: boolean;
  localOllamaTags: string[];
  webSearchEnabled: boolean;
  isOnline: boolean;
  hasCloudProvider?: boolean;
  doesMatchOllamaTag?: (expected: string, actual: string) => boolean;
}): RuntimeMode {
  const {
    selectedModel,
    loadedBrowserModelId,
    hasNativePipeline,
    localOllamaTags,
    webSearchEnabled,
    isOnline,
    hasCloudProvider = true,
    doesMatchOllamaTag,
  } = params;

  if (loadedBrowserModelId === selectedModel.id && hasNativePipeline) {
    return 'LITERT_LOCAL';
  }

  if (
    selectedModel.ollamaTag &&
    localOllamaTags.some((tag) =>
      doesMatchOllamaTag
        ? doesMatchOllamaTag(selectedModel.ollamaTag!, tag)
        : tag.toLowerCase() === selectedModel.ollamaTag!.toLowerCase()
    )
  ) {
    return 'OLLAMA_LOCAL';
  }

  if (selectedModel.runtime === 'built-in' || selectedModel.id === 'offline-core') {
    if (webSearchEnabled && isOnline) {
      return 'WEB_GROUNDED';
    }
    return 'OFFLINE_CORE';
  }

  if (selectedModel.runtime === 'webgpu') {
    return 'LITERT_LOCAL';
  }

  if (selectedModel.runtime === 'ollama') {
    return 'OLLAMA_LOCAL';
  }

  if (webSearchEnabled && isOnline) {
    return 'WEB_GROUNDED';
  }

  if (!hasCloudProvider) {
    return 'OFFLINE_CORE';
  }

  return 'CLOUD_API';
}

export function formatModelSelectorPillLabel(
  spec: OpenSourceModelSpec,
  runtimeMode: RuntimeMode,
  ensemble?: { enabled: boolean; count: number }
): string {
  if (ensemble?.enabled) {
    return `Ensemble · ${ensemble.count}`;
  }
  const shortName = getShortModelName(spec);
  if (spec.id === 'offline-core' || spec.runtime === 'built-in') {
    return `${shortName} · 0 MB`;
  }
  const tag = getRuntimeBadgeMeta(runtimeMode).shortLabel;
  return `${shortName} · ${tag}`;
}

export function getMessageRuntimeMode(message: HudMessage): RuntimeMode {
  if (message.runtimeMode) {
    return message.runtimeMode;
  }
  switch (message.source) {
    case 'webgpu-local':
      return 'LITERT_LOCAL';
    case 'ollama-local':
      return 'OLLAMA_LOCAL';
    case 'cloud-research':
      return 'WEB_GROUNDED';
    case 'cloud-gemini':
      return 'CLOUD_API';
    case 'offline-core':
    case 'permission-gate':
    default:
      return 'OFFLINE_CORE';
  }
}

export function getMessageRuntimeBadgeLabel(message: HudMessage): string {
  if (message.source === 'permission-gate') {
    return 'Vault';
  }
  if (message.isError && message.provenance?.blockedByStrictMode) {
    return 'Strict Gate';
  }
  return getRuntimeBadgeMeta(getMessageRuntimeMode(message)).label;
}

export function formatGreeting(addressAs?: string): string {
  const clean = (addressAs || '').trim();
  return clean ? `Good to see you, ${clean}. How can I help today?` : 'Good to see you. How can I help today?';
}

export function formatAddressSuffix(addressAs?: string): string {
  const clean = (addressAs || '').trim();
  return clean ? `, ${clean}` : '';
}
