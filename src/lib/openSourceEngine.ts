import type {
  GroundingLink,
  OfflineVoiceModelSpec,
  OpenSourceModelSpec,
  UserIdentityProfile,
} from '../types/shamia';
import { isSafeHuggingFaceRepo } from './toolExecutor';

export interface DeviceHardwareReport {
  webGpuAvailable: boolean;
  deviceMemoryGb: number | null;
  effectiveRamGb: number;
  cpuCores: number | null;
  recommendedTier: string;
  recommendedModelId: string;
}

export function detectDeviceHardware(): DeviceHardwareReport {
  if (typeof navigator === 'undefined') {
    return {
      webGpuAvailable: false,
      deviceMemoryGb: null,
      effectiveRamGb: 4,
      cpuCores: null,
      recommendedTier: 'Safe Mode (4GB Profile)',
      recommendedModelId: 'offline-core',
    };
  }

  const nav = navigator as Navigator & {
    gpu?: { requestAdapter?: () => Promise<unknown> };
    deviceMemory?: number;
  };
  const webGpuAvailable = Boolean(nav.gpu);
  const cpuCores =
    typeof navigator.hardwareConcurrency === 'number' ? navigator.hardwareConcurrency : null;
  const deviceMemoryGb = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  const effectiveRamGb = deviceMemoryGb ?? (cpuCores && cpuCores >= 6 ? 8 : 4);

  let recommendedTier = 'Safe Local (Offline Core)';
  let recommendedModelId = 'offline-core';
  if (effectiveRamGb >= 8 && webGpuAvailable) {
    recommendedTier = `${effectiveRamGb}GB RAM · 4B–8B Ready`;
    recommendedModelId = 'qwen3-4b-edge';
  } else if (effectiveRamGb >= 4) {
    recommendedTier = `${effectiveRamGb}GB RAM · 1B–4B Safe`;
    recommendedModelId = 'qwen25-0.5b-webgpu';
  } else {
    recommendedTier = `${effectiveRamGb}GB RAM · 0.36B–1B Safe`;
    recommendedModelId = 'offline-core';
  }

  return {
    webGpuAvailable,
    deviceMemoryGb,
    effectiveRamGb,
    cpuCores,
    recommendedTier,
    recommendedModelId,
  };
}

export function isModelSafeForLocalInstall(
  spec: OpenSourceModelSpec,
  hardware: DeviceHardwareReport
): boolean {
  // Require 1.3x headroom when estimated model size is known
  if (spec.estimatedSizeMb && spec.estimatedSizeMb > 0) {
    const requiredGb = (spec.estimatedSizeMb / 1024) * 1.3;
    if (hardware.effectiveRamGb < Math.max(spec.minRamGb, requiredGb)) {
      return false;
    }
  }
  return hardware.effectiveRamGb >= spec.minRamGb;
}

export interface WebSearchItem {
  title: string;
  snippet: string;
  url: string;
  source?: string;
  index?: number;
}

export async function runFreeWebSearch(
  query: string,
  signal?: AbortSignal
): Promise<{
  summary: string;
  links: GroundingLink[];
}> {
  const timeoutSignal = AbortSignal.timeout(15000);
  const combinedSignal =
    signal && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([signal, timeoutSignal])
      : signal ?? timeoutSignal;

  const res = await fetch('/api/web-search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
    signal: combinedSignal,
  });

  if (!res.ok) {
    throw new Error(`Live web search failed (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as {
    summary?: string;
    results?: WebSearchItem[];
  };

  const links: GroundingLink[] = (data.results || [])
    .filter((r) => r.url && r.title)
    .map((r, i) => ({
      index: r.index ?? i + 1,
      title: r.title,
      uri: r.url,
      source: r.source,
      snippet: r.snippet,
    }));

  return {
    summary: data.summary || '',
    links,
  };
}

function validateClientOllamaUrl(endpoint: string): string | null {
  try {
    const parsed = new URL(endpoint.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === '169.254.169.254' ||
      host === 'metadata.google.internal' ||
      host.startsWith('169.254.')
    ) {
      return null;
    }
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export async function fetchLocalOllamaModels(
  endpoint: string,
  signal?: AbortSignal
): Promise<string[]> {
  const cleanBase = validateClientOllamaUrl(endpoint);
  if (!cleanBase) return [];
  const timeoutSignal = AbortSignal.timeout(3000);
  const combinedSignal =
    signal && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([signal, timeoutSignal])
      : signal ?? timeoutSignal;

  try {
    const res = await fetch(`${cleanBase}/api/tags`, {
      signal: combinedSignal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { models?: Array<{ name?: string; model?: string }> };
    return (data.models || [])
      .map((m) => (m.name || m.model || '').trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export async function queryLocalOllama(params: {
  endpoint: string;
  modelTag: string;
  prompt: string;
  systemInstruction: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<{ content: string; executedModel: string; elapsedMs: number; approxTokens: number }> {
  const start = Date.now();
  const cleanBase = validateClientOllamaUrl(params.endpoint);
  if (!cleanBase) {
    throw new Error('Invalid Ollama endpoint URL. Use an http:// or https:// address without credentials.');
  }
  const timeoutSignal = AbortSignal.timeout(params.timeoutMs ?? 60000);
  const combinedSignal =
    params.signal && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([params.signal, timeoutSignal])
      : params.signal ?? timeoutSignal;

  const messages = [
    { role: 'system', content: params.systemInstruction },
    ...params.history.slice(-8).map((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: m.text,
    })),
    { role: 'user', content: params.prompt },
  ];

  const response = await fetch(`${cleanBase}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: params.modelTag,
      messages,
      stream: false,
    }),
    signal: combinedSignal,
  });

  if (!response.ok) {
    throw new Error(
      `Local Ollama endpoint (${cleanBase}) returned HTTP ${response.status}. Verify Ollama is running and "${params.modelTag}" is pulled (ollama pull ${params.modelTag}).`
    );
  }

  const data = (await response.json()) as {
    model?: string;
    message?: { content?: string };
    eval_count?: number;
  };
  const content = data.message?.content?.trim();
  const executedModel = (data.model || '').trim();
  if (!content) {
    throw new Error('Local Ollama returned an empty response.');
  }

  const { doesBackendModelMatch } = await import('./modelVerification');
  if (executedModel && !doesBackendModelMatch(params.modelTag, executedModel)) {
    throw new Error(
      `Strict Model Verification failed: requested Ollama tag "${params.modelTag}" but endpoint returned "${executedModel}".`
    );
  }

  const elapsedMs = Math.max(1, Date.now() - start);
  const approxTokens =
    typeof data.eval_count === 'number' && data.eval_count > 0
      ? data.eval_count
      : Math.max(1, Math.round(content.split(/\s+/).length * 1.3));

  return {
    content,
    executedModel: executedModel || params.modelTag,
    elapsedMs,
    approxTokens,
  };
}

const TRANSFORMERS_CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.0/+esm';
const INSTALLED_MODELS_KEY = 'shamia.installedModels.v1';
const INSTALLED_VOICE_KEY = 'shamia.installedVoiceModels.v1';
const CUSTOM_MODELS_KEY = 'shamia.customModels.v1';

function readInstalledIds(key: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveInstalledId(key: string, id: string) {
  if (typeof window === 'undefined') return;
  try {
    const list = readInstalledIds(key);
    if (!list.includes(id)) {
      window.localStorage.setItem(key, JSON.stringify([...list, id]));
    }
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function removeInstalledId(key: string, id: string) {
  if (typeof window === 'undefined') return;
  try {
    const list = readInstalledIds(key).filter((item) => item !== id);
    window.localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

export function loadCustomOpenSourceModels(): OpenSourceModelSpec[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_MODELS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as OpenSourceModelSpec[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomOpenSourceModel(hfRepo: string): OpenSourceModelSpec {
  const cleanRepo = hfRepo.trim().replace(/^https?:\/\/huggingface\.co\//i, '').replace(/\/+$/, '');
  if (!isSafeHuggingFaceRepo(cleanRepo)) {
    throw new Error(
      'Invalid Hugging Face repo identifier. Use the exact "owner/model-name" format (e.g. onnx-community/Qwen2.5-0.5B-Instruct).'
    );
  }
  const shortName = cleanRepo.split('/').pop() || cleanRepo;
  const spec: OpenSourceModelSpec = {
    id: `custom-${cleanRepo.toLowerCase().replace(/[^a-z0-9._-]+/g, '-')}`,
    name: shortName,
    shortName: shortName.slice(0, 22),
    provider: 'Custom Hugging Face ONNX',
    params: 'Custom Q4',
    sizeLabel: 'Browser Cache',
    minRamGb: 3,
    batteryImpact: 'medium',
    verificationStatus: 'experimental',
    chipsetNote: 'Custom ONNX',
    runtime: 'webgpu',
    family: 'custom',
    hfRepo: cleanRepo,
    summary: `Custom open-source repository (${cleanRepo}) cached in browser storage.`,
    smartphoneReady: true,
  };
  if (typeof window !== 'undefined') {
    try {
      const existing = loadCustomOpenSourceModels().filter((m) => m.id !== spec.id);
      window.localStorage.setItem(CUSTOM_MODELS_KEY, JSON.stringify([spec, ...existing]));
    } catch {
      // ignore quota errors
    }
  }
  return spec;
}

interface DisposablePipeline {
  dispose?: () => Promise<void> | void;
}

interface TextGenerationPipeline extends DisposablePipeline {
  (
    messages: Array<{ role: string; content: string }>,
    options?: Record<string, unknown>
  ): Promise<Array<{ generated_text?: Array<{ role: string; content: string }> | string }>>;
}

interface TransformersModule {
  pipeline: (
    task: string,
    model: string,
    opts?: Record<string, unknown>
  ) => Promise<unknown>;
}

async function importTransformers(): Promise<TransformersModule> {
  return (await import(/* @vite-ignore */ TRANSFORMERS_CDN)) as TransformersModule;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

class BrowserOpenSourceLoader {
  private loadedModelId: string | null = null;
  private loadedModelSpec: OpenSourceModelSpec | null = null;
  private activeDevice: 'webgpu' | 'wasm' | null = null;
  private generator: TextGenerationPipeline | null = null;
  private loadGeneration = 0;

  public getLoadedModelId(): string | null {
    return this.loadedModelId;
  }

  public getActiveDevice(): 'webgpu' | 'wasm' | null {
    return this.activeDevice;
  }

  public hasNativePipeline(): boolean {
    return Boolean(this.generator);
  }

  public getInstalledModelIds(): string[] {
    return readInstalledIds(INSTALLED_MODELS_KEY);
  }

  public getLoadedModelRepo(): string | null {
    return this.loadedModelSpec?.hfRepo || null;
  }

  public async disposeCurrent(): Promise<void> {
    const prev = this.generator;
    this.generator = null;
    this.loadedModelId = null;
    this.loadedModelSpec = null;
    this.activeDevice = null;
    if (prev && typeof prev.dispose === 'function') {
      try {
        await prev.dispose();
      } catch {
        // ignore native dispose errors
      }
    }
  }

  public async uninstallModel(modelId: string): Promise<void> {
    this.loadGeneration += 1;
    if (this.loadedModelId === modelId) {
      await this.disposeCurrent();
    }
    removeInstalledId(INSTALLED_MODELS_KEY, modelId);
  }

  public async loadModel(
    spec: OpenSourceModelSpec,
    onProgress: (pct: number, statusText: string) => void,
    options?: {
      signal?: AbortSignal;
      onFallbackNotice?: (reason: string) => void;
    }
  ): Promise<{ device: 'webgpu' | 'wasm' }> {
    const hw = detectDeviceHardware();
    if (!isModelSafeForLocalInstall(spec, hw)) {
      const neededGb = spec.estimatedSizeMb
        ? Math.max(spec.minRamGb, Math.ceil((spec.estimatedSizeMb / 1024) * 1.3 * 10) / 10)
        : spec.minRamGb;
      throw new Error(
        `OOM Guard: ${spec.name} needs ~${neededGb} GB RAM headroom (detected ${hw.effectiveRamGb} GB). Choose a smaller model or use Local Ollama.`
      );
    }

    if (!spec.hfRepo || !isSafeHuggingFaceRepo(spec.hfRepo)) {
      throw new Error(
        `${spec.name} does not ship validated browser ONNX weights. Run its exact weights via Local Ollama (${spec.ollamaTag ? `ollama run ${spec.ollamaTag}` : 'Ollama'}) or configure API keys on the server.`
      );
    }

    if (this.loadedModelId === spec.id && this.generator && this.activeDevice) {
      onProgress(100, `${spec.name} ONNX weights active in memory (${this.activeDevice.toUpperCase()})`);
      return { device: this.activeDevice };
    }

    const gen = ++this.loadGeneration;
    await this.disposeCurrent();

    if (options?.signal?.aborted) {
      throw new Error('Model download cancelled.');
    }

    onProgress(10, `Downloading exact ONNX weights (${spec.hfRepo})...`);

    const transformers = await importTransformers();
    if (gen !== this.loadGeneration || options?.signal?.aborted) {
      throw new Error('Model download cancelled.');
    }

    const nav = navigator as Navigator & {
      gpu?: { requestAdapter?: () => Promise<unknown> };
    };
    let useWebGpu = false;
    let fallbackReason: string | null = null;
    if (nav.gpu && typeof nav.gpu.requestAdapter === 'function') {
      try {
        const adapter = await nav.gpu.requestAdapter();
        useWebGpu = Boolean(adapter);
        if (!adapter) {
          fallbackReason = 'Running on CPU (WASM) — WebGPU adapter unavailable on this device.';
        }
      } catch {
        useWebGpu = false;
        fallbackReason = 'Running on CPU (WASM) — WebGPU initialization failed.';
      }
    } else {
      fallbackReason = 'Running on CPU (WASM) — WebGPU unsupported by this browser.';
    }

    if (fallbackReason) {
      options?.onFallbackNotice?.(fallbackReason);
    }

    const device: 'webgpu' | 'wasm' = useWebGpu ? 'webgpu' : 'wasm';
    const pipe = (await transformers.pipeline('text-generation', spec.hfRepo, {
      device,
      dtype: 'q4',
      progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
        if (gen !== this.loadGeneration || options?.signal?.aborted) return;
        if (typeof info.progress === 'number') {
          onProgress(
            Math.max(12, Math.min(99, Math.round(info.progress))),
            `Caching ${info.file || spec.name} (${device.toUpperCase()})...`
          );
        } else if (info.status) {
          onProgress(15, `${info.status}...`);
        }
      },
    })) as TextGenerationPipeline;

    if (gen !== this.loadGeneration || options?.signal?.aborted) {
      if (typeof pipe.dispose === 'function') {
        await Promise.resolve(pipe.dispose()).catch(() => {});
      }
      throw new Error('Model download cancelled.');
    }

    this.generator = pipe;
    this.loadedModelId = spec.id;
    this.loadedModelSpec = spec;
    this.activeDevice = device;
    saveInstalledId(INSTALLED_MODELS_KEY, spec.id);
    onProgress(100, `${spec.name} exact ONNX weights active (${device.toUpperCase()})`);
    return { device };
  }

  public async generate(
    prompt: string,
    identity: UserIdentityProfile,
    webContext?: string,
    options?: { signal?: AbortSignal; timeoutMs?: number }
  ): Promise<{ text: string; executedModel: string; elapsedMs: number; approxTokens: number }> {
    if (!this.generator || !this.loadedModelSpec || !this.loadedModelId) {
      throw new Error(
        'Strict Model Verification: No on-device ONNX model weights are currently loaded in browser memory.'
      );
    }
    if (options?.signal?.aborted) {
      throw new Error('Generation aborted.');
    }

    const addr = identity.addressAs.trim();
    const specName = this.loadedModelSpec.name;
    const specId = this.loadedModelId;
    const executedModel = this.loadedModelSpec.hfRepo || specId;

    const sys = [
      `You are S.H.A.M.I.A., a local-first personal assistant.${addr ? ` Address the user respectfully as "${addr}".` : ''} Respond clearly and accurately. Do NOT mention your model name unless explicitly asked (if asked, state: ${specName}, ID: ${specId}, ONNX repo: ${executedModel}).`,
      webContext ? `Cited web search context:\n${webContext}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const start = Date.now();
    const genPromise = this.generator(
      [
        { role: 'system', content: sys },
        { role: 'user', content: prompt },
      ],
      { max_new_tokens: 320, do_sample: true, temperature: 0.5 }
    );

    const output = await withTimeout(
      genPromise,
      options?.timeoutMs ?? 60000,
      'On-device inference timed out after 60s.'
    );

    if (options?.signal?.aborted) {
      throw new Error('Generation aborted.');
    }

    const elapsedMs = Math.max(1, Date.now() - start);
    const first = output?.[0]?.generated_text;
    let text = '';
    if (Array.isArray(first)) {
      const last = first[first.length - 1];
      if (last?.content) text = last.content.trim();
    } else if (typeof first === 'string' && first.trim()) {
      text = first.trim();
    }

    if (!text) {
      throw new Error(`On-device ONNX pipeline (${executedModel}) returned an empty response.`);
    }

    const approxTokens = Math.max(1, Math.round(text.split(/\s+/).length * 1.3));
    return { text, executedModel, elapsedMs, approxTokens };
  }
}

interface SttPipeline extends DisposablePipeline {
  (audio: Float32Array): Promise<{ text?: string }>;
}
interface TtsPipeline extends DisposablePipeline {
  (
    text: string,
    options?: Record<string, unknown>
  ): Promise<{ audio?: Float32Array; sampling_rate?: number }>;
}

class OfflineVoiceAssistantRunner {
  private sttModelId: string | null = null;
  private sttPipe: SttPipeline | null = null;
  private ttsModelId: string | null = null;
  private ttsPipe: TtsPipeline | null = null;

  public getInstalledVoiceIds(): string[] {
    return readInstalledIds(INSTALLED_VOICE_KEY);
  }

  public isSttReady(): boolean {
    return Boolean(this.sttPipe);
  }

  public isTtsReady(): boolean {
    return Boolean(this.ttsPipe);
  }

  public getActiveSttId(): string | null {
    return this.sttModelId;
  }

  public getActiveTtsId(): string | null {
    return this.ttsModelId;
  }

  public async uninstallVoiceModel(id: string): Promise<void> {
    if (this.sttModelId === id) {
      await Promise.resolve(this.sttPipe?.dispose?.()).catch(() => {});
      this.sttPipe = null;
      this.sttModelId = null;
    }
    if (this.ttsModelId === id) {
      await Promise.resolve(this.ttsPipe?.dispose?.()).catch(() => {});
      this.ttsPipe = null;
      this.ttsModelId = null;
    }
    removeInstalledId(INSTALLED_VOICE_KEY, id);
  }

  public async installVoiceModel(
    spec: OfflineVoiceModelSpec,
    onProgress: (pct: number, statusText: string) => void
  ): Promise<void> {
    const hw = detectDeviceHardware();
    if (spec.minRamGb > hw.effectiveRamGb) {
      throw new Error(
        `OOM Guard: ${spec.name} requires ${spec.minRamGb}GB+ RAM (detected ${hw.effectiveRamGb}GB).`
      );
    }

    onProgress(8, `Preparing ${spec.name}...`);
    const transformers = await importTransformers();

    const task = spec.kind === 'stt' ? 'automatic-speech-recognition' : 'text-to-speech';
    const pipe = await transformers.pipeline(task, spec.hfRepo, {
      device: 'wasm',
      dtype: 'q8',
      progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
        if (typeof info.progress === 'number') {
          onProgress(
            Math.max(10, Math.min(99, Math.round(info.progress))),
            `Installing ${info.file || spec.name}...`
          );
        } else if (info.status) {
          onProgress(15, `${info.status}...`);
        }
      },
    });

    if (spec.kind === 'stt') {
      await Promise.resolve(this.sttPipe?.dispose?.()).catch(() => {});
      this.sttPipe = pipe as SttPipeline;
      this.sttModelId = spec.id;
    } else {
      await Promise.resolve(this.ttsPipe?.dispose?.()).catch(() => {});
      this.ttsPipe = pipe as TtsPipeline;
      this.ttsModelId = spec.id;
    }

    saveInstalledId(INSTALLED_VOICE_KEY, spec.id);
    onProgress(100, `${spec.name} installed & active offline`);
  }

  public async transcribeAudio(pcm16k: Float32Array): Promise<string> {
    if (!this.sttPipe) {
      throw new Error('Offline Whisper voice model is not loaded yet.');
    }
    const res = await this.sttPipe(pcm16k);
    return (res?.text || '').trim();
  }

  public async synthesizeSpeech(
    text: string,
    persona: 'female' | 'male' = 'female'
  ): Promise<{ audio: Float32Array; sampleRate: number } | null> {
    if (!this.ttsPipe) return null;
    try {
      const voiceId = persona === 'male' ? 'am_adam' : 'af_heart';
      const out = await this.ttsPipe(text, { voice: voiceId });
      if (out?.audio && out.audio.length > 0) {
        return {
          audio: out.audio,
          sampleRate: out.sampling_rate || 24000,
        };
      }
      return null;
    } catch {
      return null;
    }
  }
}

export const browserModelRunner = new BrowserOpenSourceLoader();
export const offlineVoiceRunner = new OfflineVoiceAssistantRunner();
