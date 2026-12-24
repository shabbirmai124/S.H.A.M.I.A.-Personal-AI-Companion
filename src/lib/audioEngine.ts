import type { MusicTrack } from '../types/shamia';
import { offlineVoiceRunner } from './openSourceEngine';

// Polyphonic Web Audio ambient synth player + alarm chime + TTS + Speech Recognition wrapper

class ShamiaAudioEngine {
  private ctx: AudioContext | null = null;
  private isPlaying = false;
  private intervalId: number | null = null;
  private masterGain: GainNode | null = null;
  private step = 0;
  private currentVolume = 0.25;
  private duckedForSpeech = false;
  private sfxEnabled = true;

  public setSfxEnabled(enabled: boolean) {
    this.sfxEnabled = enabled;
  }

  public isSfxEnabled(): boolean {
    return this.sfxEnabled;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public startTrack(track: MusicTrack, volume = 0.28): boolean {
    const ctx = this.ensureContext();
    if (!ctx) return false;
    this.stopTrack();

    this.currentVolume = Math.max(0.02, Math.min(0.6, volume));
    this.masterGain = ctx.createGain();
    const targetGain = this.duckedForSpeech ? this.currentVolume * 0.2 : this.currentVolume;
    this.masterGain.gain.setValueAtTime(Math.max(0.005, targetGain), ctx.currentTime);
    this.masterGain.connect(ctx.destination);

    this.isPlaying = true;
    this.step = 0;

    const triggerNote = () => {
      if (!this.isPlaying || !this.ctx || !this.masterGain) return;
      const now = this.ctx.currentTime;
      const freq = track.chord[this.step % track.chord.length];
      this.step += 1;

      const osc = this.ctx.createOscillator();
      const subOsc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const env = this.ctx.createGain();

      osc.type = track.mood === 'calm' ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);

      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(freq * 0.5, now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(track.mood === 'energize' ? 1200 : 720, now);

      env.gain.setValueAtTime(0.001, now);
      env.gain.exponentialRampToValueAtTime(0.22, now + 0.14);
      env.gain.exponentialRampToValueAtTime(0.001, now + 1.35);

      osc.connect(filter);
      subOsc.connect(filter);
      filter.connect(env);
      env.connect(this.masterGain);

      osc.start(now);
      subOsc.start(now);
      osc.stop(now + 1.4);
      subOsc.stop(now + 1.4);
    };

    triggerNote();
    const beatMs = Math.round((60 / track.bpm) * 1000);
    this.intervalId = window.setInterval(triggerNote, beatMs);
    return true;
  }

  public setVolume(volume: number) {
    this.currentVolume = Math.max(0.01, Math.min(0.6, volume));
    if (this.ctx && this.masterGain) {
      const target = this.duckedForSpeech ? this.currentVolume * 0.2 : this.currentVolume;
      this.masterGain.gain.setValueAtTime(Math.max(0.005, target), this.ctx.currentTime);
    }
  }

  /** Transient audio focus ducking during spoken TTS responses. */
  public setSpeechFocusActive(active: boolean) {
    this.duckedForSpeech = active;
    if (this.ctx && this.masterGain) {
      const target = active ? this.currentVolume * 0.2 : this.currentVolume;
      this.masterGain.gain.setValueAtTime(Math.max(0.005, target), this.ctx.currentTime);
    }
  }

  public stopTrack() {
    this.isPlaying = false;
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // ignore disconnect errors
      }
      this.masterGain = null;
    }
  }

  public dispose() {
    this.stopTrack();
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
  }

  public playChime() {
    if (!this.sfxEnabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const notes = [523.25, 659.25, 783.99];
    const peak = Math.max(0.08, Math.min(0.28, this.currentVolume * 0.8));
    notes.forEach((freq, idx) => {
      const start = ctx.currentTime + idx * 0.14;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(peak, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.6);
    });
  }
}

export const shamiaAudio = new ShamiaAudioEngine();

let activeUtterance: SpeechSynthesisUtterance | null = null;
let activeOfflineSource: AudioBufferSourceNode | null = null;
let activeOfflineCtx: AudioContext | null = null;
let speechWatchdogTimeout: number | null = null;
let speechPollInterval: number | null = null;
let speechRunId = 0;

function clearSpeechWatchdogs() {
  if (speechWatchdogTimeout !== null) {
    window.clearTimeout(speechWatchdogTimeout);
    speechWatchdogTimeout = null;
  }
  if (speechPollInterval !== null) {
    window.clearInterval(speechPollInterval);
    speechPollInterval = null;
  }
}

function cleanupOfflinePlayback() {
  if (activeOfflineSource) {
    try {
      activeOfflineSource.onended = null;
      activeOfflineSource.stop();
      activeOfflineSource.disconnect();
    } catch {
      // ignore
    }
    activeOfflineSource = null;
  }
  if (activeOfflineCtx) {
    try {
      if (activeOfflineCtx.state !== 'closed') {
        void activeOfflineCtx.close().catch(() => {});
      }
    } catch {
      // ignore
    }
    activeOfflineCtx = null;
  }
}

function cleanSpeechText(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' code block omitted ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\[\d+\]/g, '')
    .replace(/[*_`#>-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function speakShamia(
  text: string,
  options: {
    enabled: boolean;
    persona?: 'female' | 'male';
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (reason: string) => void;
  }
) {
  if (typeof window === 'undefined' || !options.enabled) {
    options.onEnd?.();
    return;
  }

  const spoken = cleanSpeechText(text);
  if (!spoken) {
    options.onEnd?.();
    return;
  }

  // Cancel any prior speech and bump run ID so stale async synthesis never plays after Stop
  stopSpeakingShamia();
  const currentRunId = ++speechRunId;
  const persona = options.persona || 'female';

  const handleStart = () => {
    if (currentRunId !== speechRunId) return;
    shamiaAudio.setSpeechFocusActive(true);
    options.onStart?.();
  };

  const handleEnd = () => {
    if (currentRunId === speechRunId) {
      shamiaAudio.setSpeechFocusActive(false);
    }
    options.onEnd?.();
  };

  // Prefer installed offline open-source neural voice (Kokoro 82M) if loaded
  if (offlineVoiceRunner.isTtsReady()) {
    handleStart();
    void (async () => {
      try {
        const res = await offlineVoiceRunner.synthesizeSpeech(spoken, persona);
        if (currentRunId !== speechRunId) return;
        if (res && res.audio.length > 0) {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            activeOfflineCtx = ctx;
            if (ctx.state === 'suspended') await ctx.resume();
            if (currentRunId !== speechRunId) {
              cleanupOfflinePlayback();
              return;
            }
            const buf = ctx.createBuffer(1, res.audio.length, res.sampleRate);
            buf.copyToChannel(new Float32Array(res.audio), 0);
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.connect(ctx.destination);
            activeOfflineSource = src;
            src.onended = () => {
              cleanupOfflinePlayback();
              handleEnd();
            };
            src.start();
            return;
          }
        }
      } catch {
        // Fallback smoothly to browser speech synthesis below
      }
      if (currentRunId !== speechRunId) return;
      speakWithBrowserSpeech(spoken, currentRunId, {
        persona,
        onStart: handleStart,
        onEnd: handleEnd,
        onError: options.onError,
      });
    })();
    return;
  }

  speakWithBrowserSpeech(spoken, currentRunId, {
    persona,
    onStart: handleStart,
    onEnd: handleEnd,
    onError: options.onError,
  });
}

function selectClearNaturalVoice(
  voices: SpeechSynthesisVoice[],
  persona: 'female' | 'male'
): SpeechSynthesisVoice | undefined {
  const enVoices = voices.filter((v) => /^en[-_]/i.test(v.lang) || /^en$/i.test(v.lang));
  const pool = enVoices.length > 0 ? enVoices : voices;

  const femalePattern =
    /natural|neural|aria|jenny|sonia|samantha|ava|allison|serena|martha|karen|libby|hazel|susan|zira|victoria|google uk english female|google us english/i;
  const malePattern =
    /natural|neural|guy|ryan|andrew|brian|christopher|eric|daniel|arthur|oliver|george|alex|david|mark|google uk english male/i;
  const explicitFemaleNames =
    /aria|jenny|sonia|samantha|ava|allison|serena|martha|karen|libby|hazel|susan|zira|victoria|female/i;
  const explicitMaleNames =
    /guy|ryan|andrew|brian|christopher|eric|daniel|arthur|oliver|george|alex|david|mark|\bmale\b/i;

  if (persona === 'female') {
    return (
      pool.find((v) => /natural|neural|google/i.test(v.name) && explicitFemaleNames.test(v.name)) ||
      pool.find((v) => explicitFemaleNames.test(v.name)) ||
      pool.find((v) => femalePattern.test(v.name) && !explicitMaleNames.test(v.name)) ||
      pool[0]
    );
  }

  return (
    pool.find((v) => /natural|neural|google/i.test(v.name) && explicitMaleNames.test(v.name)) ||
    pool.find((v) => explicitMaleNames.test(v.name)) ||
    pool.find((v) => malePattern.test(v.name) && !explicitFemaleNames.test(v.name)) ||
    pool[0]
  );
}

function speakWithBrowserSpeech(
  spoken: string,
  runId: number,
  options: {
    persona?: 'female' | 'male';
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (reason: string) => void;
  }
) {
  if (!('speechSynthesis' in window)) {
    options.onError?.('Speech synthesis is unavailable in this browser.');
    options.onEnd?.();
    return;
  }

  let finished = false;
  let started = false;

  const finish = () => {
    if (finished) return;
    finished = true;
    clearSpeechWatchdogs();
    if (activeUtterance) activeUtterance = null;
    options.onEnd?.();
  };

  try {
    clearSpeechWatchdogs();
    window.speechSynthesis.cancel();
    window.speechSynthesis.resume();

    const utterance = new SpeechSynthesisUtterance(spoken);
    activeUtterance = utterance;

    const persona = options.persona || 'female';
    const voices = window.speechSynthesis.getVoices();
    const chosenVoice = selectClearNaturalVoice(voices, persona);

    if (chosenVoice) {
      utterance.voice = chosenVoice;
    }
    utterance.lang = chosenVoice?.lang || 'en-US';
    utterance.rate = 0.94;
    utterance.pitch = persona === 'female' ? 1.03 : 0.96;

    utterance.onstart = () => {
      if (runId !== speechRunId || finished) return;
      started = true;
      options.onStart?.();
    };
    utterance.onend = () => {
      if (activeUtterance === utterance) activeUtterance = null;
      finish();
    };
    utterance.onerror = () => {
      if (activeUtterance === utterance) activeUtterance = null;
      finish();
    };

    window.speechSynthesis.speak(utterance);

    // Watchdog 1: Hard ceiling so "Speaking…" and Stop can never stay stuck in iframes
    const maxDurationMs = Math.min(45000, Math.max(4000, spoken.length * 90 + 2500));
    speechWatchdogTimeout = window.setTimeout(() => {
      if (runId !== speechRunId || finished) return;
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
      finish();
    }, maxDurationMs);

    // Watchdog 2: Poll speechSynthesis state in case Chromium drops utterance.onend/onerror
    const startedAt = Date.now();
    speechPollInterval = window.setInterval(() => {
      if (runId !== speechRunId || finished) {
        clearSpeechWatchdogs();
        return;
      }
      const elapsed = Date.now() - startedAt;
      const busy = window.speechSynthesis.speaking || window.speechSynthesis.pending;
      if (!busy && (started ? elapsed >= 250 : elapsed >= 700)) {
        finish();
      }
    }, 250);
  } catch {
    finish();
  }
}

export function stopSpeakingShamia() {
  speechRunId += 1;
  clearSpeechWatchdogs();
  cleanupOfflinePlayback();
  activeUtterance = null;
  shamiaAudio.setSpeechFocusActive(false);
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

export interface VoiceRecognitionHandle {
  supported: boolean;
  start: () => void;
  stop: () => void;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

interface SpeechRecognitionResultEventLike {
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: { transcript: string };
    };
  };
}

export function createVoiceRecognizer(callbacks: {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (reason: string) => void;
  onEnd: () => void;
}): VoiceRecognitionHandle {
  if (typeof window === 'undefined') {
    return { supported: false, start: () => {}, stop: () => {} };
  }

  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };

  const RecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
  if (!RecCtor) {
    return { supported: false, start: () => {}, stop: () => {} };
  }

  const recognition = new RecCtor();
  recognition.lang = 'en-US';
  recognition.interimResults = true;
  recognition.continuous = false;

  let active = false;

  recognition.onresult = (event) => {
    let interim = '';
    let finalText = '';
    for (let i = 0; i < event.results.length; i += 1) {
      const result = event.results[i];
      if (result.isFinal) {
        finalText += result[0].transcript;
      } else {
        interim += result[0].transcript;
      }
    }
    if (interim.trim()) {
      callbacks.onInterim(interim.trim());
    }
    if (finalText.trim()) {
      callbacks.onFinal(finalText.trim());
    }
  };

  recognition.onerror = (event) => {
    active = false;
    callbacks.onError(event.error || 'Voice capture interrupted');
  };

  recognition.onend = () => {
    active = false;
    callbacks.onEnd();
  };

  return {
    supported: true,
    start: () => {
      if (active) return;
      active = true;
      try {
        recognition.start();
      } catch {
        active = false;
        callbacks.onError('Unable to start microphone capture.');
        callbacks.onEnd();
      }
    },
    stop: () => {
      if (!active) return;
      active = false;
      try {
        recognition.stop();
      } catch {
        try {
          recognition.abort?.();
        } catch {
          // ignore
        }
      }
    },
  };
}

export function createOfflineWhisperRecognizer(callbacks: {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (reason: string) => void;
  onEnd: () => void;
}): VoiceRecognitionHandle {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return { supported: false, start: () => {}, stop: () => {} };
  }

  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let chunks: Blob[] = [];
  let cancelledBeforeStart = false;

  const stopTracks = () => {
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  };

  return {
    supported: true,
    start: () => {
      cancelledBeforeStart = false;
      chunks = [];
      void (async () => {
        try {
          const mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          if (cancelledBeforeStart) {
            mediaStream.getTracks().forEach((t) => t.stop());
            callbacks.onEnd();
            return;
          }
          stream = mediaStream;
          recorder = new MediaRecorder(stream);
          recorder.ondataavailable = (e) => {
            if (e.data.size > 0) chunks.push(e.data);
          };
          recorder.onstop = () => {
            const recordedChunks = chunks;
            chunks = [];
            void (async () => {
              let decodeCtx: AudioContext | null = null;
              try {
                callbacks.onInterim('Transcribing offline via Whisper...');
                const blob = new Blob(recordedChunks, { type: recorder?.mimeType || 'audio/webm' });
                const buf = await blob.arrayBuffer();
                decodeCtx = new AudioContext({ sampleRate: 16000 });
                const decoded = await decodeCtx.decodeAudioData(buf);
                const channel = decoded.getChannelData(0);
                const text = await offlineVoiceRunner.transcribeAudio(channel);
                if (text) callbacks.onFinal(text);
                else callbacks.onError('No clear speech detected.');
              } catch {
                callbacks.onError('Offline voice transcription interrupted.');
              } finally {
                if (decodeCtx && decodeCtx.state !== 'closed') {
                  await decodeCtx.close().catch(() => {});
                }
                stopTracks();
                recorder = null;
                callbacks.onEnd();
              }
            })();
          };
          recorder.start();
          callbacks.onInterim('Recording offline audio... Tap mic to finish');
        } catch {
          stopTracks();
          callbacks.onError('not-allowed');
          callbacks.onEnd();
        }
      })();
    },
    stop: () => {
      cancelledBeforeStart = true;
      if (recorder && recorder.state === 'recording') {
        try {
          recorder.stop();
        } catch {
          stopTracks();
          callbacks.onEnd();
        }
      } else {
        stopTracks();
        callbacks.onEnd();
      }
    },
  };
}
