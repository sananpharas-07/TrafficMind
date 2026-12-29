import { Volume2, VolumeX } from 'lucide-react';
import {
  playCriticalCongestionAlert,
  playIncidentAlert,
  unlockAudioContext,
  type AudioAlertPreferences,
} from '../lib/audioAlerts';

interface AudioAlertControlsProps {
  preferences: AudioAlertPreferences;
  onChange: (next: AudioAlertPreferences) => void;
}

interface ToggleRowProps {
  id: string;
  label: string;
  checked: boolean;
  accentColor: string;
  onToggle: () => void;
  onTest: () => void;
}

function ToggleRow({
  id,
  label,
  checked,
  accentColor,
  onToggle,
  onTest,
}: ToggleRowProps) {
  return (
    <div className="flex items-center justify-between gap-2 py-1">
      <button
        type="button"
        id={id}
        role="switch"
        aria-checked={checked}
        onClick={onToggle}
        className="flex-1 flex items-center justify-between gap-2.5 text-left group cursor-pointer focus:outline-none"
      >
        <span
          className={`text-xs transition-colors whitespace-nowrap truncate ${
            checked ? 'text-slate-100 font-medium' : 'text-slate-400 group-hover:text-slate-200'
          }`}
        >
          {label}
        </span>

        <span
          aria-hidden="true"
          className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full border transition-colors ${
            checked
              ? accentColor
              : 'bg-slate-900 border-slate-700'
          }`}
        >
          <span
            className={`inline-block h-2.5 w-2.5 rounded-full bg-white transition-transform ${
              checked ? 'translate-x-3.5' : 'translate-x-0.5 opacity-60'
            }`}
          />
        </span>
      </button>

      <button
        type="button"
        onClick={onTest}
        title={`Test ${label.toLowerCase()} tone`}
        aria-label={`Test ${label.toLowerCase()} alert tone`}
        className="text-[11px] font-medium text-slate-400 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer px-1"
      >
        Test
      </button>
    </div>
  );
}

export default function AudioAlertControls({
  preferences,
  onChange,
}: AudioAlertControlsProps) {
  const anyEnabled = preferences.criticalCongestion || preferences.newIncidents;

  const toggleCritical = () => {
    const nextValue = !preferences.criticalCongestion;
    onChange({ ...preferences, criticalCongestion: nextValue });
    if (nextValue) {
      unlockAudioContext();
      playCriticalCongestionAlert();
    }
  };

  const toggleIncidents = () => {
    const nextValue = !preferences.newIncidents;
    onChange({ ...preferences, newIncidents: nextValue });
    if (nextValue) {
      unlockAudioContext();
      playIncidentAlert();
    }
  };

  return (
    <div className="px-4 py-3.5 border-t border-slate-800/70 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 whitespace-nowrap">
          {anyEnabled ? (
            <Volume2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          ) : (
            <VolumeX className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          )}
          <span>Audio alerts</span>
        </div>

        <button
          type="button"
          onClick={() => {
            if (anyEnabled) {
              onChange({ criticalCongestion: false, newIncidents: false });
            } else {
              unlockAudioContext();
              onChange({ criticalCongestion: true, newIncidents: true });
              playIncidentAlert();
            }
          }}
          className="text-[11px] font-medium text-cyan-300 hover:text-cyan-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {anyEnabled ? 'Mute all' : 'Enable all'}
        </button>
      </div>

      <div className="space-y-1">
        <ToggleRow
          id="audio-toggle-critical"
          label="Critical congestion"
          checked={preferences.criticalCongestion}
          accentColor="bg-red-500/80 border-red-400"
          onToggle={toggleCritical}
          onTest={() => {
            unlockAudioContext();
            playCriticalCongestionAlert();
          }}
        />
        <ToggleRow
          id="audio-toggle-incidents"
          label="New incidents"
          checked={preferences.newIncidents}
          accentColor="bg-amber-500/80 border-amber-400"
          onToggle={toggleIncidents}
          onTest={() => {
            unlockAudioContext();
            playIncidentAlert();
          }}
        />
      </div>
    </div>
  );
}
