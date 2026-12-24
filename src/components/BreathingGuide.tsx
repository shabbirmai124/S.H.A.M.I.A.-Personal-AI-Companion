import { useEffect, useState } from 'react';
import { Wind, Play, Square } from 'lucide-react';

const PHASES = [
  { label: 'Inhale slowly', seconds: 4 },
  { label: 'Hold gently', seconds: 4 },
  { label: 'Exhale completely', seconds: 6 },
  { label: 'Rest', seconds: 2 },
];

export function BreathingGuide() {
  const [active, setActive] = useState(false);
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [remaining, setRemaining] = useState(PHASES[0].seconds);

  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      setRemaining((prev) => {
        if (prev > 1) return prev - 1;
        setPhaseIdx((idx) => {
          const next = (idx + 1) % PHASES.length;
          setRemaining(PHASES[next].seconds);
          return next;
        });
        return 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [active]);

  const currentPhase = PHASES[phaseIdx];

  const handleToggle = () => {
    if (active) {
      setActive(false);
      setPhaseIdx(0);
      setRemaining(PHASES[0].seconds);
    } else {
      setPhaseIdx(0);
      setRemaining(PHASES[0].seconds);
      setActive(true);
    }
  };

  return (
    <div
      aria-label="Guided breathing exercise"
      className="rounded-xl bg-surface-elevated border border-outline p-4 flex flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-on-surface">
          <Wind className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
          <span>4-4-6 Calm Breathing</span>
        </div>
        <button
          type="button"
          onClick={handleToggle}
          className="min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold bg-primary-container text-primary-hover hover:opacity-90 transition-opacity flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          {active ? (
            <>
              <Square className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Stop</span>
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Begin</span>
            </>
          )}
        </button>
      </div>

      {active ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between bg-bg rounded-lg px-3 py-2 border border-outline"
        >
          <span className="text-xs text-on-surface font-medium">{currentPhase.label}</span>
          <span className="font-mono-tabular text-sm font-semibold text-primary">
            {remaining}s
          </span>
        </div>
      ) : (
        <p className="text-xs text-on-surface-muted leading-relaxed">
          Tap Begin for a slow 4-4-6 breathing reset.
        </p>
      )}
    </div>
  );
}
