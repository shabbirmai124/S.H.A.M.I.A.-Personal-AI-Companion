import { useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  Check,
  Cpu,
  Download,
  Globe,
  Layers,
  Loader2,
  Mic,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { OPEN_SOURCE_MODEL_CATALOG, OPEN_SOURCE_VOICE_MODELS } from '../lib/memoryStore';
import { doesBackendModelMatch } from '../lib/modelVerification';
import {
  browserModelRunner,
  detectDeviceHardware,
  fetchLocalOllamaModels,
  isModelSafeForLocalInstall,
  loadCustomOpenSourceModels,
  offlineVoiceRunner,
  saveCustomOpenSourceModel,
} from '../lib/openSourceEngine';
import type {
  BatteryImpactClass,
  OfflineVoiceModelSpec,
  OpenSourceModelSpec,
  VoicePersona,
} from '../types/shamia';

export interface ServerModelVerifyEntry {
  exactWeightsAvailableOnline: boolean;
  exactProvider?: string;
  exactBackendModelId?: string;
}

export interface ServerProviderStatus {
  googleGemmaApi?: boolean;
  googleGeminiFallback?: boolean;
  nvidiaNim?: boolean;
  huggingfaceRouter?: boolean;
  openRouter?: boolean;
  serverOllama?: boolean;
}

interface OpenSourceModelHubProps {
  selectedModelId: string;
  ollamaUrl: string;
  webSearchEnabled: boolean;
  strictModelMatch: boolean;
  ensembleEnabled: boolean;
  ensembleModelIds: string[];
  verifiedModelStatus: Record<string, ServerModelVerifyEntry>;
  serverProviders?: ServerProviderStatus;
  localOllamaTags: string[];
  voicePersona?: VoicePersona;
  onChangeVoicePersona?: (persona: VoicePersona) => void;
  onSelectModel: (spec: OpenSourceModelSpec) => void;
  onChangeOllamaUrl: (url: string) => void;
  onUpdateLocalOllamaTags?: (tags: string[]) => void;
  onToggleWebSearch: (enabled: boolean) => void;
  onToggleStrictModelMatch: (enabled: boolean) => void;
  onToggleEnsemble: (enabled: boolean) => void;
  onToggleEnsembleModel: (modelId: string) => void;
  onFallbackNotice?: (reason: string) => void;
}

const BATTERY_LABEL: Record<BatteryImpactClass, { text: string; className: string }> = {
  low: { text: 'Low battery', className: 'text-success' },
  medium: { text: 'Med battery', className: 'text-warning' },
  high: { text: 'High battery', className: 'text-error' },
};

export function OpenSourceModelHub({
  selectedModelId,
  ollamaUrl,
  webSearchEnabled,
  strictModelMatch,
  ensembleEnabled,
  ensembleModelIds,
  verifiedModelStatus,
  serverProviders,
  localOllamaTags,
  voicePersona = 'female',
  onChangeVoicePersona,
  onSelectModel,
  onChangeOllamaUrl,
  onUpdateLocalOllamaTags,
  onToggleWebSearch,
  onToggleStrictModelMatch,
  onToggleEnsemble,
  onToggleEnsembleModel,
  onFallbackNotice,
}: OpenSourceModelHubProps) {
  const hardware = useMemo(() => detectDeviceHardware(), []);
  const safeRamGb = hardware.effectiveRamGb;
  const [showAllCloudModels, setShowAllCloudModels] = useState(true);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusIsError, setStatusIsError] = useState(false);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [loadedBrowserId, setLoadedBrowserId] = useState<string | null>(() =>
    browserModelRunner.getLoadedModelId()
  );
  const [installedIds, setInstalledIds] = useState<string[]>(() =>
    browserModelRunner.getInstalledModelIds()
  );
  const [installedVoiceIds, setInstalledVoiceIds] = useState<string[]>(() =>
    offlineVoiceRunner.getInstalledVoiceIds()
  );
  const [activeSttId, setActiveSttId] = useState<string | null>(() =>
    offlineVoiceRunner.getActiveSttId()
  );
  const [activeTtsId, setActiveTtsId] = useState<string | null>(() =>
    offlineVoiceRunner.getActiveTtsId()
  );
  const [customModels, setCustomModels] = useState<OpenSourceModelSpec[]>(() =>
    loadCustomOpenSourceModels()
  );
  const [customRepoInput, setCustomRepoInput] = useState('');
  const [ollamaTestState, setOllamaTestState] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle');
  const downloadAbortRef = useRef<AbortController | null>(null);

  const allModels = useMemo(
    () => [...customModels, ...OPEN_SOURCE_MODEL_CATALOG],
    [customModels]
  );

  // Hardware-first safety sorting: models passing 1.3x RAM headroom appear first
  const visibleModels = useMemo(() => {
    const sorted = [...allModels].sort((a, b) => {
      const aSafe = isModelSafeForLocalInstall(a, hardware) ? 0 : 1;
      const bSafe = isModelSafeForLocalInstall(b, hardware) ? 0 : 1;
      return aSafe - bSafe;
    });
    if (showAllCloudModels) return sorted;
    return sorted.filter(
      (m) => isModelSafeForLocalInstall(m, hardware) || m.id === selectedModelId
    );
  }, [allModels, hardware, selectedModelId, showAllCloudModels]);

  const handleCancelDownload = () => {
    if (downloadAbortRef.current) {
      downloadAbortRef.current.abort();
      downloadAbortRef.current = null;
    }
    setDownloadProgress(null);
    setDownloadingId(null);
    setStatusIsError(false);
    setStatusMessage('Download cancelled.');
  };

  const handleLoadWebGpuModel = async (spec: OpenSourceModelSpec) => {
    if (!isModelSafeForLocalInstall(spec, hardware)) {
      setStatusIsError(true);
      setStatusMessage(
        `OOM Guard: ${spec.name} requires ${spec.minRamGb} GB+ RAM headroom (detected ${safeRamGb} GB). Select a smaller model or connect Local Ollama.`
      );
      return;
    }

    if (downloadAbortRef.current) {
      downloadAbortRef.current.abort();
    }
    const controller = new AbortController();
    downloadAbortRef.current = controller;

    setFallbackNotice(null);
    setStatusIsError(false);
    setDownloadingId(spec.id);
    setDownloadProgress(5);
    setStatusMessage(`Preparing ${spec.name}...`);

    try {
      const result = await browserModelRunner.loadModel(
        spec,
        (pct, msg) => {
          if (controller.signal.aborted) return;
          setDownloadProgress(pct);
          setStatusMessage(msg);
        },
        {
          signal: controller.signal,
          onFallbackNotice: (reason) => {
            setFallbackNotice(reason);
            onFallbackNotice?.(reason);
          },
        }
      );
      if (controller.signal.aborted) return;
      setLoadedBrowserId(spec.id);
      setInstalledIds(browserModelRunner.getInstalledModelIds());
      onSelectModel(spec);
      setDownloadProgress(null);
      setDownloadingId(null);
      setStatusMessage(
        `${spec.name} active offline (${result.device.toUpperCase()}).`
      );
    } catch (err: unknown) {
      setDownloadProgress(null);
      setDownloadingId(null);
      if (controller.signal.aborted) {
        setStatusIsError(false);
        setStatusMessage('Download cancelled.');
        return;
      }
      setStatusIsError(true);
      setStatusMessage(
        err instanceof Error
          ? err.message
          : 'Browser ONNX download interrupted. Offline Core remains ready.'
      );
    } finally {
      if (downloadAbortRef.current === controller) {
        downloadAbortRef.current = null;
      }
    }
  };

  const handleUninstallModel = async (spec: OpenSourceModelSpec) => {
    try {
      await browserModelRunner.uninstallModel(spec.id);
      setLoadedBrowserId(browserModelRunner.getLoadedModelId());
      setInstalledIds(browserModelRunner.getInstalledModelIds());
      setStatusIsError(false);
      setStatusMessage(`Removed ${spec.name} from local cache tracking.`);
    } catch (err) {
      setStatusIsError(true);
      setStatusMessage(
        err instanceof Error ? err.message : 'Unable to uninstall model.'
      );
    }
  };

  const handleInstallVoiceModel = async (voice: OfflineVoiceModelSpec) => {
    if (voice.minRamGb > safeRamGb) {
      setStatusIsError(true);
      setStatusMessage(
        `OOM Guard: ${voice.name} requires ${voice.minRamGb} GB+ RAM (detected ${safeRamGb} GB).`
      );
      return;
    }
    setStatusIsError(false);
    setDownloadingId(voice.id);
    setDownloadProgress(5);
    setStatusMessage(`Installing ${voice.name}...`);
    try {
      await offlineVoiceRunner.installVoiceModel(voice, (pct, msg) => {
        setDownloadProgress(pct);
        setStatusMessage(msg);
      });
      setInstalledVoiceIds(offlineVoiceRunner.getInstalledVoiceIds());
      setActiveSttId(offlineVoiceRunner.getActiveSttId());
      setActiveTtsId(offlineVoiceRunner.getActiveTtsId());
      setDownloadProgress(null);
      setDownloadingId(null);
    } catch (err: unknown) {
      setDownloadProgress(null);
      setDownloadingId(null);
      setStatusIsError(true);
      setStatusMessage(
        err instanceof Error
          ? err.message
          : 'Offline voice download interrupted. Browser voice remains ready.'
      );
    }
  };

  const handleUninstallVoiceModel = async (voice: OfflineVoiceModelSpec) => {
    await offlineVoiceRunner.uninstallVoiceModel(voice.id);
    setInstalledVoiceIds(offlineVoiceRunner.getInstalledVoiceIds());
    setActiveSttId(offlineVoiceRunner.getActiveSttId());
    setActiveTtsId(offlineVoiceRunner.getActiveTtsId());
    setStatusIsError(false);
    setStatusMessage(`Uninstalled ${voice.name}.`);
  };

  const handleAddCustomRepo = async (e: FormEvent) => {
    e.preventDefault();
    const clean = customRepoInput.trim();
    if (!clean) {
      setStatusIsError(true);
      setStatusMessage(
        'Enter a Hugging Face repo path such as onnx-community/Qwen2.5-0.5B-Instruct.'
      );
      return;
    }
    try {
      const created = saveCustomOpenSourceModel(clean);
      setCustomModels(loadCustomOpenSourceModels());
      setCustomRepoInput('');
      setStatusIsError(false);
      await handleLoadWebGpuModel(created);
    } catch (err) {
      setStatusIsError(true);
      setStatusMessage(
        err instanceof Error
          ? err.message
          : 'Invalid Hugging Face repository format.'
      );
    }
  };

  const handleCheckOllama = async () => {
    setOllamaTestState('testing');
    setStatusIsError(false);
    try {
      const tags = await fetchLocalOllamaModels(ollamaUrl);
      if (tags.length > 0) {
        onUpdateLocalOllamaTags?.(tags);
        setOllamaTestState('ok');
        setStatusMessage(
          `Connected to Local Ollama (${tags.length} model tag${tags.length === 1 ? '' : 's'} detected).`
        );
      } else {
        const cleanBase = ollamaUrl.replace(/\/+$/, '');
        const res = await fetch(`${cleanBase}/api/tags`, {
          signal: AbortSignal.timeout(3000),
        });
        setOllamaTestState(res.ok ? 'ok' : 'fail');
        if (!res.ok) {
          setStatusMessage(`Ollama endpoint responded with HTTP ${res.status}.`);
        }
      }
    } catch {
      setOllamaTestState('fail');
      setStatusMessage(
        'Ollama endpoint unreachable. Offline Core and configured cloud APIs remain available.'
      );
    }
  };

  return (
    <div className="flex flex-col gap-3.5">
      {/* Device Hardware & OOM Guard Readout */}
      <div className="rounded-xl bg-bg border border-outline p-3 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-on-surface">
            <Smartphone className="w-4 h-4 text-primary" aria-hidden="true" />
            <span>Device Hardware &amp; Safety</span>
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] text-success font-medium">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>1.3x RAM Guard</span>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-mono-tabular text-on-surface-muted">
          <span>RAM: {safeRamGb} GB</span>
          <span aria-hidden="true">·</span>
          <span>Cores: {hardware.cpuCores ?? 4}</span>
          <span aria-hidden="true">·</span>
          <span>{hardware.webGpuAvailable ? 'WebGPU Available' : 'CPU WASM Mode'}</span>
        </div>
      </div>

      {/* Preflight Provider Health Check (server env vars only — no secret inputs in browser) */}
      <div className="rounded-xl bg-bg border border-outline p-3 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-on-surface">
            Provider Preflight Status
          </span>
          <span className="text-[11px] text-on-surface-muted">
            Waterfall: OpenRouter → NVIDIA → HF → Ollama → Fallback
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px]">
          {(
            [
              {
                label: 'OpenRouter',
                envHint: 'OPENROUTER_API_KEY',
                ok: Boolean(serverProviders?.openRouter),
              },
              {
                label: 'NVIDIA NIM',
                envHint: 'NVIDIA_API_KEY',
                ok: Boolean(serverProviders?.nvidiaNim),
              },
              {
                label: 'HuggingFace',
                envHint: 'HF_TOKEN',
                ok: Boolean(serverProviders?.huggingfaceRouter),
              },
              {
                label: 'Local Ollama',
                envHint: ollamaUrl || '127.0.0.1:11434',
                ok: localOllamaTags.length > 0 || Boolean(serverProviders?.serverOllama),
              },
              {
                label: 'Cloud Fallback',
                envHint: 'GEMINI_API_KEY',
                ok: Boolean(
                  serverProviders?.googleGeminiFallback || serverProviders?.googleGemmaApi
                ),
              },
            ] as const
          ).map((prov) => (
            <div
              key={prov.label}
              title={prov.envHint}
              className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface border border-outline"
            >
              <span className="text-on-surface-secondary truncate">{prov.label}</span>
              <span
                className={`inline-flex items-center gap-1 font-medium shrink-0 ${
                  prov.ok ? 'text-success' : 'text-warning'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${prov.ok ? 'bg-success' : 'bg-warning'}`}
                  aria-hidden="true"
                />
                <span>{prov.ok ? 'Ready' : 'Setup'}</span>
              </span>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-on-surface-muted leading-snug">
          Configure cloud keys in server environment variables (<code>.env</code>). For offline use, connect Local Ollama or install an ONNX model below.
        </p>
      </div>

      {/* Explicit GPU -> CPU Fallback Notice */}
      {fallbackNotice && (
        <div
          role="status"
          className="rounded-xl bg-warning-container border border-warning/40 p-3 text-xs text-on-surface flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
          <span className="flex-1">{fallbackNotice}</span>
        </div>
      )}

      {/* Voice Persona Selector */}
      <div className="rounded-xl bg-bg border border-outline p-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-on-surface">
          <Volume2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
          <span>Voice Persona</span>
        </div>
        <div className="inline-flex rounded-lg bg-surface-elevated p-0.5 border border-outline">
          {(['female', 'male'] as const).map((p) => {
            const active = voicePersona === p;
            return (
              <button
                key={p}
                type="button"
                aria-pressed={active}
                onClick={() => onChangeVoicePersona?.(p)}
                className={`min-h-[36px] px-3 rounded-md text-xs font-medium capitalize transition-colors ${
                  active
                    ? 'bg-primary text-on-primary font-semibold'
                    : 'text-on-surface-muted hover:text-on-surface'
                }`}
              >
                {p === 'female' ? 'Female' : 'Male'}
              </button>
            );
          })}
        </div>
      </div>

      {/* Strict Model Verification Toggle */}
      <div className="rounded-xl bg-bg border border-outline p-3 flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-on-surface">
            {strictModelMatch ? (
              <ShieldCheck className="w-4 h-4 text-success shrink-0" aria-hidden="true" />
            ) : (
              <ShieldAlert className="w-4 h-4 text-warning shrink-0" aria-hidden="true" />
            )}
            <span>Strict Model Verification</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={strictModelMatch}
            aria-label="Toggle Strict Model Verification"
            onClick={() => onToggleStrictModelMatch(!strictModelMatch)}
            className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors shrink-0 border ${
              strictModelMatch
                ? 'bg-success-container text-success border-success/40'
                : 'bg-surface-elevated text-on-surface-muted border-outline'
            }`}
          >
            {strictModelMatch ? 'Strict ON' : 'Fallback OK'}
          </button>
        </div>
        <p className="text-[11px] text-on-surface-muted leading-snug">
          {strictModelMatch
            ? 'Optional guard ON — blocks replies unless exact model weights are connected.'
            : 'Recommended: off by default so unconfigured models route cleanly through live fallback providers.'}
        </p>
      </div>

      {/* Web Search Toggle */}
      <div className="rounded-xl bg-bg border border-outline p-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-on-surface">
          <Globe className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
          <span>Cited Web Search</span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={webSearchEnabled}
          onClick={() => onToggleWebSearch(!webSearchEnabled)}
          className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors shrink-0 border ${
            webSearchEnabled
              ? 'bg-primary-container text-primary-hover border-primary/40'
              : 'bg-surface-elevated text-on-surface-muted border-outline'
          }`}
        >
          {webSearchEnabled ? 'Enabled' : 'Off'}
        </button>
      </div>

      {/* Multi-Model Ensemble Toggle */}
      <div className="rounded-xl bg-bg border border-outline p-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-on-surface">
          <Layers className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
          <span>Ensemble ({ensembleModelIds.length})</span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={ensembleEnabled}
          onClick={() => onToggleEnsemble(!ensembleEnabled)}
          className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors shrink-0 border ${
            ensembleEnabled
              ? 'bg-primary-container text-primary-hover border-primary/40'
              : 'bg-surface-elevated text-on-surface-muted border-outline'
          }`}
        >
          {ensembleEnabled ? 'Enabled' : 'Off'}
        </button>
      </div>

      {/* Download / Status Banner */}
      {statusMessage && (
        <div
          role={statusIsError ? 'alert' : 'status'}
          className={`rounded-xl border p-3 text-xs flex flex-col gap-2 ${
            statusIsError
              ? 'bg-error-container border-error/40 text-on-surface'
              : 'bg-primary-container border-primary/30 text-on-surface'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 flex-1">{statusMessage}</span>
            {downloadProgress !== null && (
              <span className="font-mono-tabular text-primary-hover shrink-0">
                {downloadProgress}%
              </span>
            )}
          </div>
          {downloadProgress !== null && (
            <div className="flex flex-col gap-2">
              <div className="h-1.5 w-full rounded-full bg-surface-variant overflow-hidden">
                <div
                  className="h-full bg-primary transition-all duration-200"
                  style={{ width: `${downloadProgress}%` }}
                />
              </div>
              <button
                type="button"
                onClick={handleCancelDownload}
                className="min-h-[36px] px-3 rounded-lg bg-error-container border border-error/40 text-error text-xs font-semibold inline-flex items-center justify-center gap-1.5 self-end"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cancel Download</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Open-Source Model Catalog */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold tracking-wide text-on-surface-secondary">
            Model Catalog ({visibleModels.length})
          </h3>
          <button
            type="button"
            onClick={() => setShowAllCloudModels((v) => !v)}
            className="min-h-[32px] px-2 text-xs text-primary-hover hover:underline"
          >
            {showAllCloudModels ? 'Safe Only' : 'Show All'}
          </button>
        </div>

        <ul className="flex flex-col gap-2.5">
          {visibleModels.map((model) => {
            const active = selectedModelId === model.id;
            const inEnsemble = ensembleModelIds.includes(model.id);
            const isLoadedInBrowser =
              loadedBrowserId === model.id && browserModelRunner.hasNativePipeline();
            const isCachedOffline = installedIds.includes(model.id);
            const isDownloading = downloadingId === model.id && downloadProgress !== null;
            const safeForLocalInstall = isModelSafeForLocalInstall(model, hardware);
            const canInstallInBrowser = Boolean(model.hfRepo) && safeForLocalInstall;
            const hasExactOllama = Boolean(
              model.ollamaTag &&
                localOllamaTags.some((tag) => doesBackendModelMatch(model.ollamaTag!, tag))
            );
            const serverVerify = verifiedModelStatus[model.id];
            const exactWeightsLive =
              isLoadedInBrowser ||
              hasExactOllama ||
              Boolean(serverVerify?.exactWeightsAvailableOnline);

            const fallbackReady = Boolean(
              serverProviders?.googleGeminiFallback || serverProviders?.googleGemmaApi
            );
            const statusLabel = isLoadedInBrowser
              ? 'ONNX Loaded'
              : hasExactOllama
                ? 'Ollama Live'
                : serverVerify?.exactWeightsAvailableOnline
                  ? 'Connected'
                  : model.runtime === 'built-in'
                    ? 'Rule Engine (No LLM)'
                    : fallbackReady && !strictModelMatch
                      ? 'Setup required · Fallback ready'
                      : 'Setup required';

            const statusClass = exactWeightsLive
              ? 'text-success'
              : model.runtime === 'built-in'
                ? 'text-primary-hover'
                : 'text-warning';

            const batteryMeta = BATTERY_LABEL[model.batteryImpact ?? 'medium'];
            const verified = model.verificationStatus === 'verified';

            return (
              <li
                key={model.id}
                className={`rounded-xl border p-3 flex flex-col gap-2.5 transition-colors ${
                  active || (ensembleEnabled && inEnsemble)
                    ? 'bg-surface-elevated border-primary/50'
                    : 'bg-bg border-outline'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-on-surface flex items-center gap-1.5">
                      <Cpu className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                      <span className="truncate">{model.name}</span>
                    </p>
                    <p className="text-[11px] text-on-surface-muted mt-0.5 font-mono-tabular">
                      {model.params} · <span className={statusClass}>{statusLabel}</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 ${batteryMeta.className}`}
                      >
                        <BatteryCharging className="w-3 h-3" aria-hidden="true" />
                        <span>{batteryMeta.text}</span>
                      </span>
                      <span className="text-on-surface-muted" aria-hidden="true">
                        ·
                      </span>
                      <span className={verified ? 'text-success' : 'text-warning'}>
                        {verified ? 'Verified' : 'Experimental'}
                      </span>
                      {model.estimatedSizeMb ? (
                        <>
                          <span className="text-on-surface-muted" aria-hidden="true">
                            ·
                          </span>
                          <span className="font-mono-tabular text-on-surface-muted">
                            {model.estimatedSizeMb >= 1000
                              ? `~${(model.estimatedSizeMb / 1024).toFixed(1)} GB`
                              : `~${model.estimatedSizeMb} MB`}
                          </span>
                        </>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {ensembleEnabled && model.runtime === 'cloud' && (
                      <button
                        type="button"
                        onClick={() => onToggleEnsembleModel(model.id)}
                        className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-medium transition-colors border ${
                          inEnsemble
                            ? 'bg-success-container text-success border-success/40'
                            : 'bg-surface-elevated text-on-surface-muted hover:text-on-surface border-outline'
                        }`}
                      >
                        {inEnsemble ? 'In Mix' : '+ Mix'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onSelectModel(model)}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors ${
                        active
                          ? 'bg-primary text-on-primary font-semibold'
                          : 'bg-surface-elevated text-on-surface-secondary hover:text-on-surface border border-outline'
                      }`}
                    >
                      {active ? 'Active' : 'Use'}
                    </button>
                  </div>
                </div>

                {(canInstallInBrowser || isCachedOffline || isLoadedInBrowser) && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleLoadWebGpuModel(model)}
                      disabled={downloadProgress !== null}
                      className="flex-1 min-h-[40px] px-3 rounded-lg bg-surface-elevated border border-primary/30 text-primary-hover hover:bg-primary-container text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                    >
                      {isDownloading ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          <span>Installing...</span>
                        </>
                      ) : isLoadedInBrowser ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                          <span>Loaded Offline</span>
                        </>
                      ) : isCachedOffline ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                          <span>Load Cached</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Install Offline</span>
                        </>
                      )}
                    </button>

                    {(isLoadedInBrowser || isCachedOffline) && (
                      <button
                        type="button"
                        onClick={() => void handleUninstallModel(model)}
                        aria-label={`Uninstall ${model.name}`}
                        title="Uninstall model from memory/cache tracking"
                        className="min-h-[40px] min-w-[40px] rounded-lg bg-error-container border border-error/30 text-error hover:opacity-90 flex items-center justify-center shrink-0"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      {/* Offline Voice Models */}
      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-on-surface-secondary">
          Offline Voice Models (STT &amp; TTS)
        </h3>
        <ul className="flex flex-col gap-2">
          {OPEN_SOURCE_VOICE_MODELS.filter((v) => v.minRamGb <= safeRamGb).map((voice) => {
            const isActive =
              (voice.kind === 'stt' && activeSttId === voice.id) ||
              (voice.kind === 'tts' && activeTtsId === voice.id);
            const isInstalled = installedVoiceIds.includes(voice.id);
            return (
              <li
                key={voice.id}
                className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${
                  isActive ? 'bg-surface-elevated border-primary/40' : 'bg-bg border-outline'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-on-surface flex items-center gap-1.5">
                    {voice.kind === 'stt' ? (
                      <Mic className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">{voice.name}</span>
                  </p>
                  <p className="text-[11px] font-mono-tabular text-on-surface-muted mt-0.5">
                    {voice.sizeLabel} · Min {voice.minRamGb} GB RAM
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleInstallVoiceModel(voice)}
                    disabled={downloadProgress !== null}
                    className="min-h-[38px] px-3 rounded-lg bg-surface-elevated border border-primary/30 text-primary-hover hover:bg-primary-container text-xs font-medium inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    {isActive || isInstalled ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                        <span>{isActive ? 'Active' : 'Ready'}</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Install</span>
                      </>
                    )}
                  </button>
                  {(isActive || isInstalled) && (
                    <button
                      type="button"
                      onClick={() => void handleUninstallVoiceModel(voice)}
                      aria-label={`Uninstall ${voice.name}`}
                      className="min-h-[38px] min-w-[38px] rounded-lg bg-error-container border border-error/30 text-error flex items-center justify-center"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Custom Hugging Face ONNX Model Loader */}
      <form
        onSubmit={(e) => void handleAddCustomRepo(e)}
        className="rounded-xl bg-bg border border-outline p-3 flex flex-col gap-2"
      >
        <label
          htmlFor="custom-hf-repo-input"
          className="text-xs font-semibold text-on-surface-secondary"
        >
          Add Custom HF ONNX Model
        </label>
        <div className="flex items-center gap-1.5">
          <input
            id="custom-hf-repo-input"
            type="text"
            value={customRepoInput}
            onChange={(e) => setCustomRepoInput(e.target.value)}
            placeholder="onnx-community/gemma-3-1b-it-ONNX"
            className="flex-1 min-w-0 min-h-[40px] px-3 py-1.5 rounded-lg bg-surface border border-outline-strong text-xs text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
          />
          <button
            type="submit"
            disabled={downloadProgress !== null}
            className="min-h-[40px] px-3 rounded-lg bg-surface-elevated border border-outline-strong text-xs font-medium text-on-surface hover:border-primary inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>
      </form>

      {/* Local Ollama Endpoint */}
      <div className="rounded-xl bg-bg border border-outline p-3 flex flex-col gap-2">
        <label
          htmlFor="ollama-endpoint-input"
          className="text-xs font-semibold text-on-surface-secondary"
        >
          Local Ollama Endpoint
        </label>
        <div className="flex items-center gap-1.5">
          <input
            id="ollama-endpoint-input"
            type="url"
            value={ollamaUrl}
            onChange={(e) => {
              onChangeOllamaUrl(e.target.value);
              setOllamaTestState('idle');
            }}
            placeholder="http://127.0.0.1:11434"
            className="flex-1 min-w-0 min-h-[40px] px-3 py-1.5 rounded-lg bg-surface border border-outline-strong text-xs font-mono text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={() => void handleCheckOllama()}
            className="min-h-[40px] px-3 rounded-lg bg-surface-elevated border border-outline-strong text-xs font-medium text-on-surface hover:border-primary whitespace-nowrap"
          >
            {ollamaTestState === 'testing' ? '...' : 'Test'}
          </button>
        </div>
        {ollamaTestState === 'ok' && (
          <p className="text-[11px] text-success">
            Connected to local Ollama ({localOllamaTags.length} tag
            {localOllamaTags.length === 1 ? '' : 's'}).
          </p>
        )}
        {ollamaTestState === 'fail' && (
          <p className="text-[11px] text-on-surface-muted">
            Ollama not reachable. Offline Core &amp; configured cloud APIs stay ready.
          </p>
        )}
      </div>
    </div>
  );
}
