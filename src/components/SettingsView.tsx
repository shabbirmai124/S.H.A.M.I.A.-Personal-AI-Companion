import { useState } from 'react';
import {
  AlertTriangle,
  Download,
  Globe,
  Info,
  Layers,
  ShieldCheck,
  Trash2,
  User,
  Volume2,
  VolumeX,
  Waves,
} from 'lucide-react';
import { AUTHOR_EMAIL, AUTHOR_NAME, SYSTEM_MEANING, SYSTEM_NAME } from '../lib/memoryStore';
import type { UserIdentityProfile, VoicePersona } from '../types/shamia';

interface SettingsViewProps {
  identity: UserIdentityProfile;
  voicePersona: VoicePersona;
  voiceOutputEnabled: boolean;
  sfxEnabled: boolean;
  webSearchEnabled: boolean;
  strictModelMatch: boolean;
  ensembleEnabled: boolean;
  ensembleCount: number;
  onOpenProfile: () => void;
  onChangeVoicePersona: (persona: VoicePersona) => void;
  onToggleVoiceOutput: (enabled: boolean) => void;
  onToggleSfx: (enabled: boolean) => void;
  onToggleWebSearch: (enabled: boolean) => void;
  onToggleStrictModelMatch: (enabled: boolean) => void;
  onToggleEnsemble: (enabled: boolean) => void;
  onExportData: () => void;
  onWipeAllData: () => void;
}

export function SettingsView({
  identity,
  voicePersona,
  voiceOutputEnabled,
  sfxEnabled,
  webSearchEnabled,
  strictModelMatch,
  ensembleEnabled,
  ensembleCount,
  onOpenProfile,
  onChangeVoicePersona,
  onToggleVoiceOutput,
  onToggleSfx,
  onToggleWebSearch,
  onToggleStrictModelMatch,
  onToggleEnsemble,
  onExportData,
  onWipeAllData,
}: SettingsViewProps) {
  const [confirmWipe, setConfirmWipe] = useState(false);

  return (
    <div className="flex flex-col gap-6 pb-8">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-xl font-semibold text-on-surface">Settings</h1>
        <p className="text-sm text-on-surface-muted">
          Preferences, voice synthesis, privacy controls, and runtime disclosures.
        </p>
      </header>

      {/* Local Profile */}
      <section className="rounded-2xl bg-surface-elevated border border-outline p-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-surface-variant border border-outline flex items-center justify-center shrink-0">
            <User className="w-5 h-5 text-primary" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-on-surface truncate">
              {identity.fullName.trim() || 'Local User'}
            </p>
            <p className="text-xs text-on-surface-muted truncate">
              {identity.addressAs.trim()
                ? `Greeting: ${identity.addressAs.trim()}`
                : 'No custom greeting name set'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenProfile}
          className="min-h-[48px] px-4 rounded-xl bg-surface border border-outline text-xs font-medium text-on-surface hover:border-primary/60 transition-colors shrink-0"
        >
          Edit
        </button>
      </section>

      {/* Voice & Audio */}
      <section className="flex flex-col gap-3">
        <h2 className="text-xs font-semibold tracking-wide text-on-surface-muted uppercase">
          Voice &amp; Audio
        </h2>
        <div className="rounded-2xl bg-surface-elevated border border-outline divide-y divide-outline">
          <div className="p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              {voiceOutputEnabled ? (
                <Volume2 className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
              ) : (
                <VolumeX className="w-5 h-5 text-on-surface-muted shrink-0" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-medium text-on-surface">Spoken Voice (TTS)</p>
                <p className="text-xs text-on-surface-muted">Read assistant replies aloud</p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={voiceOutputEnabled}
              onClick={() => onToggleVoiceOutput(!voiceOutputEnabled)}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs font-medium border transition-colors shrink-0 ${
                voiceOutputEnabled
                  ? 'bg-primary-container text-primary border-primary/40'
                  : 'bg-surface text-on-surface-muted border-outline'
              }`}
            >
              {voiceOutputEnabled ? 'On' : 'Muted'}
            </button>
          </div>

          <div className="p-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-on-surface">Voice Persona</p>
              <p className="text-xs text-on-surface-muted">Preferred TTS voice register</p>
            </div>
            <div className="inline-flex rounded-xl bg-surface p-1 border border-outline shrink-0">
              {(['female', 'male'] as const).map((p) => {
                const active = voicePersona === p;
                return (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeVoicePersona(p)}
                    className={`min-h-[38px] px-3.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                      active
                        ? 'bg-primary-container text-primary border border-primary/40'
                        : 'text-on-surface-muted hover:text-on-surface'
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <Waves className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-on-surface">Interaction Sound FX</p>
                <p className="text-xs text-on-surface-muted">Subtle chime for alarms and alerts</p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={sfxEnabled}
              onClick={() => onToggleSfx(!sfxEnabled)}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs font-medium border transition-colors shrink-0 ${
                sfxEnabled
                  ? 'bg-primary-container text-primary border-primary/40'
                  : 'bg-surface text-on-surface-muted border-outline'
              }`}
            >
              {sfxEnabled ? 'On' : 'Off'}
            </button>
          </div>
        </div>
      </section>

      {/* Runtime & Privacy */}
      <section className="flex flex-col gap-3">
        <h2 className="text-xs font-semibold tracking-wide text-on-surface-muted uppercase">
          Runtime &amp; Privacy
        </h2>
        <div className="rounded-2xl bg-surface-elevated border border-outline divide-y divide-outline">
          <div className="p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <Globe className="w-5 h-5 text-warning shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-on-surface">Web Grounding</p>
                <p className="text-xs text-on-surface-muted">
                  Off by default. Queries Wikipedia, DuckDuckGo, and news when enabled.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={webSearchEnabled}
              onClick={() => onToggleWebSearch(!webSearchEnabled)}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs font-medium border transition-colors shrink-0 ${
                webSearchEnabled
                  ? 'bg-warning-container text-warning border-warning/40'
                  : 'bg-surface text-on-surface-muted border-outline'
              }`}
            >
              {webSearchEnabled ? 'On' : 'Off'}
            </button>
          </div>

          <div className="p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <ShieldCheck className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-on-surface">Strict Model Verification</p>
                <p className="text-xs text-on-surface-muted">
                  Blocks silent fallback to a different model when exact weights are unavailable.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={strictModelMatch}
              onClick={() => onToggleStrictModelMatch(!strictModelMatch)}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs font-medium border transition-colors shrink-0 ${
                strictModelMatch
                  ? 'bg-primary-container text-primary border-primary/40'
                  : 'bg-surface text-on-surface-muted border-outline'
              }`}
            >
              {strictModelMatch ? 'Strict' : 'Fallback'}
            </button>
          </div>

          <div className="p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <Layers className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-on-surface">Multi-Model Ensemble</p>
                <p className="text-xs text-on-surface-muted">
                  Mix {ensembleCount} configured models when cloud providers are connected.
                </p>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={ensembleEnabled}
              onClick={() => onToggleEnsemble(!ensembleEnabled)}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs font-medium border transition-colors shrink-0 ${
                ensembleEnabled
                  ? 'bg-primary-container text-primary border-primary/40'
                  : 'bg-surface text-on-surface-muted border-outline'
              }`}
            >
              {ensembleEnabled ? 'On' : 'Off'}
            </button>
          </div>
        </div>
      </section>

      {/* Honest Security Model */}
      <section className="flex flex-col gap-3">
        <h2 className="text-xs font-semibold tracking-wide text-on-surface-muted uppercase">
          Security Model &amp; Honest Limitations
        </h2>
        <div className="rounded-2xl bg-surface-elevated border border-outline p-4 flex flex-col gap-2.5 text-xs text-on-surface-secondary leading-relaxed">
          <div className="flex items-center gap-2 text-on-surface font-semibold text-sm">
            <Info className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
            <span>How responses are generated</span>
          </div>
          <p>
            <strong className="text-on-surface">Offline Core is not an LLM:</strong> It is a
            deterministic local rule engine for math, tasks, notes, alarms, routine planning, and
            device controls. No neural weights are claimed when Offline Core answers.
          </p>
          <p>
            <strong className="text-on-surface">Local vs. Cloud badges:</strong> Every response
            labels its true source—<span className="text-on-surface">Offline Core</span>,{' '}
            <span className="text-primary">Local ONNX</span>,{' '}
            <span className="text-primary">Local Ollama</span>, or{' '}
            <span className="text-warning">Cloud API / Web Grounded</span>.
          </p>
          <p>
            <strong className="text-on-surface">Local-first storage:</strong> Chats, tasks, notes,
            memory facts, routines, syllabus items, and Vault rules stay in browser localStorage.
            External network traffic occurs only when Web Grounding or a cloud model API is active.
          </p>
        </div>
      </section>

      {/* Data Controls */}
      <section className="flex flex-col gap-3">
        <h2 className="text-xs font-semibold tracking-wide text-on-surface-muted uppercase">
          Local Data
        </h2>
        <div className="flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={onExportData}
            className="flex-1 min-h-[48px] px-4 rounded-xl bg-surface-elevated border border-outline text-sm font-medium text-on-surface hover:border-primary/60 inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Download className="w-4 h-4 text-primary" aria-hidden="true" />
            <span>Export JSON</span>
          </button>

          {!confirmWipe ? (
            <button
              type="button"
              onClick={() => setConfirmWipe(true)}
              className="flex-1 min-h-[48px] px-4 rounded-xl bg-error-container border border-error/40 text-sm font-semibold text-error hover:opacity-90 inline-flex items-center justify-center gap-2 transition-opacity"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span>Wipe Local Data</span>
            </button>
          ) : (
            <div className="flex-1 rounded-xl bg-error-container border border-error/50 p-3 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs text-on-surface">
                <AlertTriangle className="w-4 h-4 text-error shrink-0" aria-hidden="true" />
                <span>Erase everything?</span>
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmWipe(false)}
                  className="min-h-[38px] px-3 rounded-lg bg-surface border border-outline text-xs text-on-surface"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onWipeAllData();
                    setConfirmWipe(false);
                  }}
                  className="min-h-[38px] px-3 rounded-lg bg-error text-on-primary text-xs font-semibold"
                >
                  Confirm
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* About & Author Credits (moved strictly out of chat top bar) */}
      <section className="rounded-2xl bg-surface border border-outline p-4 flex flex-col gap-1 text-xs text-on-surface-muted">
        <p className="text-sm font-semibold text-on-surface">{SYSTEM_NAME}</p>
        <p>{SYSTEM_MEANING}</p>
        <p className="pt-1">
          Created by <span className="text-on-surface-secondary font-medium">{AUTHOR_NAME}</span> (
          <a
            href={`mailto:${AUTHOR_EMAIL}`}
            className="text-primary hover:underline"
          >
            {AUTHOR_EMAIL}
          </a>
          )
        </p>
      </section>
    </div>
  );
}
