import { useState, type FormEvent } from 'react';
import {
  BellOff,
  Bluetooth,
  ExternalLink,
  Flashlight,
  Phone,
  Sun,
  Wifi,
} from 'lucide-react';
import type { DeviceControlState } from '../types/shamia';

interface DeviceControlDeckProps {
  controls: DeviceControlState;
  onRequestToggle: (setting: 'wifi' | 'bluetooth' | 'dnd' | 'flashlight', nextVal: boolean) => void;
  onRequestBrightness: (level: number) => void;
  onRequestDial: (target: string) => void;
  onRequestOpenApp: (appName: string) => void;
}

const QUICK_APPS = ['Spotify', 'YouTube Music', 'Google Maps', 'Gmail', 'Google Calendar', 'GitHub'];

export function DeviceControlDeck({
  controls,
  onRequestToggle,
  onRequestBrightness,
  onRequestDial,
  onRequestOpenApp,
}: DeviceControlDeckProps) {
  const [dialInput, setDialInput] = useState('');

  const handleDialSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!dialInput.trim()) return;
    onRequestDial(dialInput.trim());
    setDialInput('');
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="text-xs font-semibold tracking-wide text-on-surface-muted mb-2">
          Device Controls (Vault-Enforced)
        </h3>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onRequestToggle('wifi', !controls.wifi)}
            aria-pressed={controls.wifi}
            className={`min-h-[48px] px-3 py-2 rounded-xl border text-xs font-medium flex items-center justify-between transition-colors ${
              controls.wifi
                ? 'bg-primary-container border-primary/40 text-on-surface'
                : 'bg-surface-elevated border-outline text-on-surface-muted hover:text-on-surface'
            }`}
          >
            <span className="flex items-center gap-2">
              <Wifi className="w-4 h-4" aria-hidden="true" />
              <span>Wi-Fi</span>
            </span>
            <span className="text-[11px] font-mono-tabular">{controls.wifi ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => onRequestToggle('bluetooth', !controls.bluetooth)}
            aria-pressed={controls.bluetooth}
            className={`min-h-[48px] px-3 py-2 rounded-xl border text-xs font-medium flex items-center justify-between transition-colors ${
              controls.bluetooth
                ? 'bg-primary-container border-primary/40 text-on-surface'
                : 'bg-surface-elevated border-outline text-on-surface-muted hover:text-on-surface'
            }`}
          >
            <span className="flex items-center gap-2">
              <Bluetooth className="w-4 h-4" aria-hidden="true" />
              <span>Bluetooth</span>
            </span>
            <span className="text-[11px] font-mono-tabular">
              {controls.bluetooth ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onRequestToggle('dnd', !controls.dnd)}
            aria-pressed={controls.dnd}
            className={`min-h-[48px] px-3 py-2 rounded-xl border text-xs font-medium flex items-center justify-between transition-colors ${
              controls.dnd
                ? 'bg-warning-container border-warning/45 text-on-surface'
                : 'bg-surface-elevated border-outline text-on-surface-muted hover:text-on-surface'
            }`}
          >
            <span className="flex items-center gap-2">
              <BellOff className="w-4 h-4" aria-hidden="true" />
              <span>DND</span>
            </span>
            <span className="text-[11px] font-mono-tabular">{controls.dnd ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={() => onRequestToggle('flashlight', !controls.flashlight)}
            aria-pressed={controls.flashlight}
            className={`min-h-[48px] px-3 py-2 rounded-xl border text-xs font-medium flex items-center justify-between transition-colors ${
              controls.flashlight
                ? 'bg-warning-container border-warning/45 text-on-surface'
                : 'bg-surface-elevated border-outline text-on-surface-muted hover:text-on-surface'
            }`}
          >
            <span className="flex items-center gap-2">
              <Flashlight className="w-4 h-4" aria-hidden="true" />
              <span>Torch</span>
            </span>
            <span className="text-[11px] font-mono-tabular">
              {controls.flashlight ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>
      </div>

      {/* Screen Brightness — unified 25-100% range matching schema and executor */}
      <div className="rounded-xl bg-surface-elevated border border-outline p-3 flex flex-col gap-2">
        <div className="flex items-center justify-between text-xs">
          <span className="flex items-center gap-2 text-on-surface-secondary font-medium">
            <Sun className="w-4 h-4 text-primary" aria-hidden="true" />
            <span>Display Brightness</span>
          </span>
          <span className="font-mono-tabular text-primary">{controls.brightness}%</span>
        </div>
        <input
          type="range"
          min={25}
          max={100}
          step={5}
          value={controls.brightness}
          onChange={(e) => onRequestBrightness(parseInt(e.target.value, 10))}
          aria-label="Screen brightness level"
          className="w-full accent-primary cursor-pointer h-2"
        />
      </div>

      {/* Quick Phone Dialer */}
      <form onSubmit={handleDialSubmit} className="flex flex-col gap-2">
        <label htmlFor="quick-dial-input" className="text-xs font-semibold tracking-wide text-on-surface-muted">
          Quick Dialer
        </label>
        <div className="flex items-center gap-2">
          <input
            id="quick-dial-input"
            type="tel"
            value={dialInput}
            onChange={(e) => setDialInput(e.target.value)}
            placeholder="Enter phone number..."
            className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-surface-elevated border border-outline text-sm text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-primary"
          />
          <button
            type="submit"
            aria-label="Stage phone call"
            className="min-h-[44px] px-3 rounded-xl bg-primary-container text-primary-hover hover:opacity-90 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-opacity"
          >
            <Phone className="w-4 h-4" aria-hidden="true" />
            <span>Dial</span>
          </button>
        </div>
      </form>

      {/* Allowlisted App Launcher */}
      <div>
        <h3 className="text-xs font-semibold tracking-wide text-on-surface-muted mb-2">
          Allowlisted Apps
        </h3>
        <div className="flex flex-wrap gap-2">
          {QUICK_APPS.map((app) => (
            <button
              key={app}
              type="button"
              onClick={() => onRequestOpenApp(app)}
              className="min-h-[40px] px-3 py-2 rounded-lg bg-surface-elevated border border-outline hover:border-primary text-xs text-on-surface-secondary hover:text-on-surface inline-flex items-center gap-1.5 transition-colors"
            >
              <span>{app}</span>
              <ExternalLink className="w-3.5 h-3.5 text-on-surface-muted" aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
