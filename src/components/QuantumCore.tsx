import { useId } from 'react';
import { Mic } from 'lucide-react';
import type { CoreVisualState } from '../types/shamia';

interface QuantumCoreProps {
  state: CoreVisualState;
  onToggleListen: () => void;
  compact?: boolean;
}

const STATE_LABELS: Record<CoreVisualState, string> = {
  idle: 'Ready · Tap dial to speak',
  listening: 'Listening to voice input',
  thinking: 'Running agent loop',
  speaking: 'Speaking response',
  'awaiting-permission': 'Authorization required',
};

/**
 * Status dial indicator with an accessible voice trigger button.
 * Animations pause automatically when the app is backgrounded or when
 * prefers-reduced-motion is enabled (via CSS tokens in src/index.css).
 */
export function QuantumCore({ state, onToggleListen, compact = false }: QuantumCoreProps) {
  const uid = useId().replace(/:/g, '');
  const bezelId = `statusBezel-${uid}`;
  const coreId = `statusOrb-${uid}`;
  const rimId = `statusRim-${uid}`;

  const isListening = state === 'listening';
  const isSpeaking = state === 'speaking';
  const isThinking = state === 'thinking';
  const isPermission = state === 'awaiting-permission';

  const accentVar = isPermission
    ? 'var(--color-warning)'
    : isThinking
      ? 'var(--color-tertiary)'
      : 'var(--color-primary)';
  const sizeClass = compact ? 'w-14 h-14' : 'w-36 h-36';

  return (
    <div className="flex flex-col items-center gap-2">
      <button
        type="button"
        onClick={onToggleListen}
        data-testid="arc-reactor-button"
        data-state={state}
        aria-label={
          isListening
            ? 'Stop listening'
            : isSpeaking
              ? 'Interrupt speech and listen'
              : 'Activate voice input'
        }
        className={`group relative flex items-center justify-center rounded-full min-h-[48px] min-w-[48px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-4 focus-visible:ring-offset-bg transition-transform duration-200 active:scale-[0.96] ${sizeClass}`}
      >
        <span
          aria-hidden="true"
          className="absolute -inset-2 rounded-full pointer-events-none transition-opacity duration-300"
          style={{
            background: `radial-gradient(circle, ${accentVar} 0%, transparent 70%)`,
            opacity: isListening || isSpeaking ? 0.24 : isThinking ? 0.2 : 0.12,
          }}
        />

        {(isListening || isSpeaking) && (
          <>
            <span
              aria-hidden="true"
              className="absolute inset-1 rounded-full border border-primary/45 animate-core-wave pointer-events-none"
            />
            <span
              aria-hidden="true"
              className="absolute inset-1 rounded-full border border-secondary/35 animate-core-wave pointer-events-none"
              style={{ animationDelay: '0.7s' }}
            />
          </>
        )}

        <svg viewBox="0 0 220 220" className="w-full h-full" aria-hidden="true">
          <defs>
            <radialGradient id={bezelId} cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="var(--color-surface-variant)" />
              <stop offset="55%" stopColor="var(--color-surface-elevated)" />
              <stop offset="100%" stopColor="var(--color-bg)" />
            </radialGradient>
            <radialGradient id={coreId} cx="50%" cy="42%" r="60%">
              <stop
                offset="0%"
                stopColor="var(--color-on-surface)"
                stopOpacity="0.92"
              />
              <stop offset="40%" stopColor={accentVar} stopOpacity="0.6" />
              <stop offset="100%" stopColor="var(--color-surface)" stopOpacity="0.95" />
            </radialGradient>
            <linearGradient id={rimId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="var(--color-on-surface)" stopOpacity="0.2" />
              <stop offset="55%" stopColor="var(--color-on-surface)" stopOpacity="0.04" />
              <stop offset="100%" stopColor={accentVar} stopOpacity="0.32" />
            </linearGradient>
          </defs>

          <circle
            cx="110"
            cy="110"
            r="102"
            fill={`url(#${bezelId})`}
            stroke={`url(#${rimId})`}
            strokeWidth="1.5"
          />

          <g opacity="0.6">
            {Array.from({ length: 60 }).map((_, i) => {
              const angle = (i * 6 * Math.PI) / 180;
              const isMajor = i % 5 === 0;
              const r1 = isMajor ? 88 : 92;
              const r2 = 96;
              return (
                <line
                  key={i}
                  x1={110 + Math.cos(angle) * r1}
                  y1={110 + Math.sin(angle) * r1}
                  x2={110 + Math.cos(angle) * r2}
                  y2={110 + Math.sin(angle) * r2}
                  stroke={isMajor ? accentVar : 'var(--color-on-surface-muted)'}
                  strokeOpacity={isMajor ? 0.85 : 0.4}
                  strokeWidth={isMajor ? '1.5' : '0.8'}
                />
              );
            })}
          </g>

          <g
            className={isThinking || isListening ? 'animate-core-fast' : 'animate-core-slow'}
            style={{ transformOrigin: '110px 110px' }}
          >
            <circle
              cx="110"
              cy="110"
              r="78"
              fill="none"
              stroke={accentVar}
              strokeOpacity="0.4"
              strokeWidth="1.25"
              strokeDasharray="42 16 10 16"
            />
            <circle cx="110" cy="32" r="2.4" fill={accentVar} fillOpacity="0.9" />
          </g>

          <g className="animate-core-reverse" style={{ transformOrigin: '110px 110px' }}>
            <circle
              cx="110"
              cy="110"
              r="62"
              fill="none"
              stroke="var(--color-on-surface-secondary)"
              strokeOpacity="0.18"
              strokeWidth="1"
              strokeDasharray="20 12"
            />
          </g>

          <circle
            cx="110"
            cy="110"
            r="48"
            fill="var(--color-bg)"
            stroke={accentVar}
            strokeOpacity={isListening || isSpeaking ? 0.85 : 0.45}
            strokeWidth="1.5"
          />

          <circle
            cx="110"
            cy="110"
            r={isListening || isSpeaking ? 35 : 31}
            fill={`url(#${coreId})`}
            className={`transition-all duration-300 ${
              state === 'idle' ? 'animate-core-breathe' : ''
            }`}
          />
        </svg>

        <span
          className={`absolute inset-0 flex items-center justify-center pointer-events-none transition-opacity duration-200 ${
            isListening ? 'opacity-100' : 'opacity-0 group-hover:opacity-90'
          }`}
        >
          <Mic className="w-5 h-5 text-on-primary" aria-hidden="true" />
        </span>
      </button>

      {!compact && (
        <p
          data-testid="reactor-status-label"
          className="text-xs font-medium tracking-wide text-on-surface-muted text-center"
        >
          {STATE_LABELS[state]}
        </p>
      )}
    </div>
  );
}
