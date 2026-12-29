import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Pause, Play, RotateCcw } from 'lucide-react';
import {
  TrafficTwinEngine,
  type CameraPreset,
  type TwinSceneState,
} from '../scene/TrafficTwinEngine';

interface TrafficTwin3DProps {
  state: TwinSceneState;
  heightClass?: string;
}

const PRESETS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'intersection', label: 'Junction' },
  { id: 'overhead', label: 'Overhead' },
  { id: 'approach', label: 'Approach' },
];

export default function TrafficTwin3D({
  state,
  heightClass = 'h-[430px] lg:h-[480px]',
}: TrafficTwin3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<TrafficTwinEngine | null>(null);
  const initialStateRef = useRef(state);

  const [webglError, setWebglError] = useState(false);
  const [preset, setPreset] = useState<CameraPreset>('overview');
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [dockOpen, setDockOpen] = useState(true);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    try {
      const engine = new TrafficTwinEngine(container, initialStateRef.current);
      engineRef.current = engine;
    } catch {
      setWebglError(true);
    }

    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.updateState(state);
  }, [state]);

  const handlePreset = (next: CameraPreset) => {
    setPreset(next);
    engineRef.current?.setCameraPreset(next);
  };

  const handleTogglePause = () => {
    setPaused((prev) => {
      const next = !prev;
      engineRef.current?.setPaused(next);
      return next;
    });
  };

  const handleSpeed = (val: number) => {
    setSpeed(val);
    engineRef.current?.setSpeedMultiplier(val);
  };

  const handleReset = () => {
    setPreset('overview');
    setSpeed(1);
    setPaused(false);
    engineRef.current?.setPaused(false);
    engineRef.current?.setSpeedMultiplier(1);
    engineRef.current?.setCameraPreset('overview');
  };

  return (
    <div
      className={`relative w-full ${heightClass} overflow-hidden rounded-xl border border-slate-700/40 bg-[#060d1f]`}
    >
      {/* Dedicated isolated WebGL canvas container */}
      <div
        ref={mountRef}
        className="w-full h-full cursor-grab active:cursor-grabbing"
        aria-label="Interactive 3D intersection traffic digital twin"
      />

      {webglError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#060d1f] text-slate-300 px-6 text-center">
          <p className="font-display text-lg font-semibold text-white mb-1">
            3D viewport unavailable
          </p>
          <p className="text-sm text-slate-400 max-w-md">
            WebGL rendering is disabled in this browser session. All traffic detection, analytics, and recommendation controls remain active.
          </p>
        </div>
      )}

      {/* Minimal top-left overlay label (solid translucent dark backing, no backdrop-blur over WebGL) */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 rounded-lg bg-[#060d1f]/85 border border-slate-700/50 px-3.5 py-2">
        <div className="text-xs font-medium text-cyan-300">
          3D Intersection Simulation
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-300 mt-0.5 tabular-nums">
          <span>
            {state.congestionLevel === 'No Data'
              ? 'Baseline flow'
              : `${state.congestionLevel} · ${state.congestionPercentage}%`}
          </span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span>
            {state.activeIncidents > 0
              ? `${state.activeIncidents} open alert${state.activeIncidents > 1 ? 's' : ''}`
              : 'No active alerts'}
          </span>
        </div>
      </div>

      {/* Collapsible Unified Bottom Control Dock */}
      <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2 flex flex-col items-center max-w-[94%]">
        <button
          type="button"
          onClick={() => setDockOpen((o) => !o)}
          className="pointer-events-auto mb-1.5 flex items-center gap-1.5 rounded-md bg-[#091429]/90 border border-slate-700/60 px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white hover:border-cyan-500/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {dockOpen ? (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              Hide controls
            </>
          ) : (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              Controls
            </>
          )}
        </button>

        {dockOpen && (
          <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-xl bg-[#091429]/92 border border-slate-700/60 px-3 py-2">
            <div className="flex items-center gap-1 bg-[#060d1f] rounded-lg p-0.5">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handlePreset(p.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    preset === p.id
                      ? 'bg-sky-500/20 text-cyan-300'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="h-5 w-px bg-slate-700/60 hidden sm:block" />

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleTogglePause}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#060d1f] text-slate-200 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                {paused ? 'Resume' : 'Pause'}
              </button>

              <label className="flex items-center gap-2 text-xs text-slate-400 px-1.5 whitespace-nowrap shrink-0">
                <span>Speed</span>
                <input
                  type="range"
                  min={0.25}
                  max={2.25}
                  step={0.25}
                  value={speed}
                  onChange={(e) => handleSpeed(Number(e.target.value))}
                  className="w-16 accent-cyan-400 cursor-pointer"
                  aria-label="Simulation speed"
                />
                <span className="font-mono text-slate-200 w-8 text-right tabular-nums">
                  {speed.toFixed(1)}x
                </span>
              </label>

              <button
                type="button"
                onClick={handleReset}
                title="Reset view"
                aria-label="Reset 3D camera view"
                className="p-1.5 rounded-md bg-[#060d1f] text-slate-300 hover:text-white transition-colors shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
