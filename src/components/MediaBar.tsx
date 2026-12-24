import { Music, Pause, Play, SkipForward, Square, Volume2 } from 'lucide-react';
import type { MusicTrack } from '../types/shamia';

interface MediaBarProps {
  track: MusicTrack;
  isPlaying: boolean;
  volume: number;
  onTogglePlay: () => void;
  onNextTrack: () => void;
  onStop: () => void;
  onVolumeChange: (val: number) => void;
}

export function MediaBar({
  track,
  isPlaying,
  volume,
  onTogglePlay,
  onNextTrack,
  onStop,
  onVolumeChange,
}: MediaBarProps) {
  return (
    <section
      data-testid="media-player-bar"
      aria-label="Active audio playback"
      className="rounded-2xl bg-surface border border-outline p-4 flex flex-col gap-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-primary-container text-primary flex items-center justify-center shrink-0">
            <Music className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-on-surface truncate">{track.title}</p>
            <p className="text-xs text-on-surface-muted truncate font-mono-tabular">
              {track.mood} · {isPlaying ? 'Playing' : 'Paused'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause music' : 'Resume music'}
            className="min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center text-primary hover:bg-primary-container transition-colors"
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onNextTrack}
            aria-label="Next track"
            className="min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center text-on-surface-muted hover:text-on-surface hover:bg-surface-variant transition-colors"
          >
            <SkipForward className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop music"
            className="min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center text-error hover:bg-error-container transition-colors"
          >
            <Square className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Volume2 className="w-4 h-4 text-on-surface-muted shrink-0" aria-hidden="true" />
        <input
          type="range"
          min={0.05}
          max={0.55}
          step={0.05}
          value={volume}
          onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
          aria-label="Music volume"
          className="w-full accent-primary cursor-pointer h-2"
        />
      </div>
    </section>
  );
}
