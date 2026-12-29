import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  DEFAULT_SIGNAL_TIMING,
  TrafficTwinEngine,
  type CameraPreset,
  type ManualSignalMode,
  type SignalPhase,
  type SignalTimingConfig,
  type TwinSceneState,
  type TwinTelemetry,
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

const TIMING_PRESETS: Array<{ label: string; config: SignalTimingConfig }> = [
  {
    label: 'Balanced',
    config: { nsGreenSec: 9, ewGreenSec: 9, amberSec: 2.5, allRedSec: 1 },
  },
  {
    label: 'N–S priority',
    config: { nsGreenSec: 15, ewGreenSec: 6, amberSec: 2.5, allRedSec: 1 },
  },
  {
    label: 'E–W priority',
    config: { nsGreenSec: 6, ewGreenSec: 15, amberSec: 2.5, allRedSec: 1 },
  },
];

const PHASE_META: Record<SignalPhase, { label: string; colorClass: string }> = {
  'ns-green': { label: 'N–S Green', colorClass: 'text-emerald-400' },
  'ns-amber': { label: 'N–S Amber', colorClass: 'text-amber-400' },
  'all-red-ew': { label: 'All-Red Hold', colorClass: 'text-red-400' },
  'ew-green': { label: 'E–W Green', colorClass: 'text-emerald-400' },
  'ew-amber': { label: 'E–W Amber', colorClass: 'text-amber-400' },
  'all-red-ns': { label: 'All-Red Hold', colorClass: 'text-red-400' },
};

const VEHICLE_LABEL: Record<string, string> = {
  car: 'Car',
  bus: 'Bus',
  truck: 'Truck',
  motorcycle: 'Motorcycle',
  bicycle: 'Bicycle',
};

export default function TrafficTwin3D({
  state,
  heightClass = 'h-[480px] lg:h-[540px]',
}: TrafficTwin3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<TrafficTwinEngine | null>(null);
  const initialStateRef = useRef(state);

  const [webglError, setWebglError] = useState(false);
  const [preset, setPreset] = useState<CameraPreset>('overview');
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [vehicleOverride, setVehicleOverride] = useState<number | null>(null);
  const [dockOpen, setDockOpen] = useState(true);
  const [dockTab, setDockTab] = useState<'camera' | 'signals'>('signals');
  const [expanded, setExpanded] = useState(false);

  const [signalMode, setSignalMode] = useState<ManualSignalMode>('auto');
  const [timing, setTiming] = useState<SignalTimingConfig>(DEFAULT_SIGNAL_TIMING);
  const [telemetry, setTelemetry] = useState<TwinTelemetry>({
    phase: 'ns-green',
    phaseRemainingSec: DEFAULT_SIGNAL_TIMING.nsGreenSec,
    phaseDurationSec: DEFAULT_SIGNAL_TIMING.nsGreenSec,
    mode: 'auto',
    vehicleCount: 0,
    nsQueue: 0,
    ewQueue: 0,
    avgSpeedKmh: 0,
    throughputPerMin: 0,
    selectedVehicle: null,
  });

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    try {
      const engine = new TrafficTwinEngine(container, initialStateRef.current, (next) => {
        setTelemetry(next);
      });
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

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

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

  const handleVehicleCount = (val: number | null) => {
    setVehicleOverride(val);
    engineRef.current?.setVehicleCountOverride(val);
  };

  const handleSignalMode = (mode: ManualSignalMode) => {
    setSignalMode(mode);
    engineRef.current?.setManualSignalMode(mode);
  };

  const handleTimingChange = (patch: Partial<SignalTimingConfig>) => {
    setTiming((prev) => {
      const next = { ...prev, ...patch };
      engineRef.current?.setSignalTiming(next);
      return next;
    });
  };

  const applyTimingPreset = (cfg: SignalTimingConfig) => {
    setTiming(cfg);
    setSignalMode('auto');
    engineRef.current?.setSignalTiming(cfg);
    engineRef.current?.setManualSignalMode('auto');
  };

  const handleReset = () => {
    setPreset('overview');
    setSpeed(1);
    setPaused(false);
    setVehicleOverride(null);
    setSignalMode('auto');
    setTiming(DEFAULT_SIGNAL_TIMING);
    engineRef.current?.resetSimulation();
  };

  const phaseMeta = PHASE_META[telemetry.phase];

  return (
    <div
      className={
        expanded
          ? 'fixed inset-4 z-50 overflow-hidden rounded-xl border border-cyan-500/40 bg-[#060d1f] shadow-2xl'
          : `relative w-full ${heightClass} overflow-hidden rounded-xl border border-slate-700/40 bg-[#060d1f]`
      }
    >
      {/* Dedicated isolated WebGL canvas mount */}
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

      {/* Minimal Top-Left Live Signal & Flow Readout (solid translucent backing, no backdrop-blur) */}
      <div className="pointer-events-none absolute top-4 left-4 z-10 rounded-lg bg-[#060d1f]/88 border border-slate-700/50 px-3.5 py-2.5 space-y-1">
        <div className="flex items-center gap-2 text-xs">
          <span className="font-medium text-cyan-300">Digital Twin</span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span className={`font-semibold ${phaseMeta.colorClass}`}>
            {phaseMeta.label}
          </span>
          {telemetry.mode === 'auto' && (
            <>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span className="font-mono text-slate-200 tabular-nums">
                {telemetry.phaseRemainingSec.toFixed(1)}s
              </span>
            </>
          )}
          {telemetry.mode !== 'auto' && (
            <>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span className="text-amber-300">Manual hold</span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300 tabular-nums font-mono">
          <span>{telemetry.vehicleCount} veh</span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span>Q N–S {telemetry.nsQueue} / E–W {telemetry.ewQueue}</span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span>{telemetry.avgSpeedKmh} km/h</span>
          <span aria-hidden="true" className="text-slate-600">
            ·
          </span>
          <span>{telemetry.throughputPerMin} veh/min</span>
        </div>
      </div>

      {/* Top-Right Fullscreen Toggle & Selected Vehicle Inspector */}
      <div className="absolute top-4 right-4 z-10 flex flex-col items-end gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          title={expanded ? 'Exit full view' : 'Expand 3D view'}
          aria-label={expanded ? 'Exit expanded 3D view' : 'Expand 3D intersection view'}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#060d1f]/88 border border-slate-700/50 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:text-white hover:border-cyan-500/50 transition-colors cursor-pointer"
        >
          {expanded ? (
            <>
              <Minimize2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Collapse</span>
            </>
          ) : (
            <>
              <Maximize2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Expand</span>
            </>
          )}
        </button>

        {telemetry.selectedVehicle && (
          <div className="rounded-lg bg-[#060d1f]/92 border border-cyan-500/50 px-3 py-2 text-xs min-w-[180px]">
            <div className="flex items-center justify-between gap-3">
              <span className="font-semibold text-cyan-300">
                {VEHICLE_LABEL[telemetry.selectedVehicle.type] ?? telemetry.selectedVehicle.type}{' '}
                #{telemetry.selectedVehicle.id}
              </span>
              <button
                type="button"
                onClick={() => engineRef.current?.clearVehicleSelection()}
                aria-label="Close vehicle details"
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="mt-1 text-[11px] text-slate-300">
              {telemetry.selectedVehicle.laneLabel}
            </div>
            <div className="mt-0.5 text-[11px] font-mono text-slate-200 tabular-nums">
              {telemetry.selectedVehicle.speedKmh} km/h ·{' '}
              {telemetry.selectedVehicle.stopped ? 'Stopped' : 'Moving'}
            </div>
          </div>
        )}
      </div>

      {/* Collapsible Unified Tabbed Bottom Control Dock */}
      <div className="pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2 flex flex-col items-center w-[95%] max-w-[900px]">
        <button
          type="button"
          onClick={() => setDockOpen((o) => !o)}
          className="pointer-events-auto mb-1.5 flex items-center gap-1.5 rounded-md bg-[#091429]/92 border border-slate-700/60 px-2.5 py-1 text-xs font-medium text-slate-300 hover:text-white hover:border-cyan-500/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
          <div className="pointer-events-auto w-full rounded-xl bg-[#091429]/94 border border-slate-700/60 px-3.5 py-2.5 space-y-2.5">
            {/* Dock Tab Row */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 bg-[#060d1f] rounded-lg p-0.5">
                <button
                  type="button"
                  onClick={() => setDockTab('signals')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    dockTab === 'signals'
                      ? 'bg-sky-500/20 text-cyan-300'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Signal timing
                </button>
                <button
                  type="button"
                  onClick={() => setDockTab('camera')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    dockTab === 'camera'
                      ? 'bg-sky-500/20 text-cyan-300'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" />
                  Camera & flow
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleTogglePause}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md bg-[#060d1f] text-slate-200 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  {paused ? 'Resume' : 'Pause'}
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  title="Reset simulation and camera"
                  aria-label="Reset 3D simulation"
                  className="p-1.5 rounded-md bg-[#060d1f] text-slate-300 hover:text-white transition-colors shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {dockTab === 'signals' ? (
              <div className="space-y-2.5">
                {/* Mode Override & Preset Plans */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1 bg-[#060d1f] rounded-lg p-0.5">
                    {(
                      [
                        { id: 'auto', label: 'Auto cycle' },
                        { id: 'ns-green', label: 'N–S green' },
                        { id: 'ew-green', label: 'E–W green' },
                        { id: 'all-red', label: 'All-red' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleSignalMode(m.id)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          signalMode === m.id
                            ? m.id === 'all-red'
                              ? 'bg-red-500/25 text-red-300'
                              : 'bg-emerald-500/20 text-emerald-300'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    {TIMING_PRESETS.map((tp) => (
                      <button
                        key={tp.label}
                        type="button"
                        onClick={() => applyTimingPreset(tp.config)}
                        className="px-2 py-1 text-[11px] font-medium rounded-md border border-slate-700/70 text-slate-300 hover:border-cyan-500/50 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {tp.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Phase Duration Sliders */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                  <label className="space-y-1 text-[11px] text-slate-400">
                    <div className="flex items-center justify-between">
                      <span>N–S green</span>
                      <span className="font-mono text-slate-200 tabular-nums">
                        {timing.nsGreenSec}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={20}
                      step={1}
                      value={timing.nsGreenSec}
                      onChange={(e) =>
                        handleTimingChange({ nsGreenSec: Number(e.target.value) })
                      }
                      className="w-full accent-emerald-400 cursor-pointer"
                    />
                  </label>

                  <label className="space-y-1 text-[11px] text-slate-400">
                    <div className="flex items-center justify-between">
                      <span>E–W green</span>
                      <span className="font-mono text-slate-200 tabular-nums">
                        {timing.ewGreenSec}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={20}
                      step={1}
                      value={timing.ewGreenSec}
                      onChange={(e) =>
                        handleTimingChange({ ewGreenSec: Number(e.target.value) })
                      }
                      className="w-full accent-emerald-400 cursor-pointer"
                    />
                  </label>

                  <label className="space-y-1 text-[11px] text-slate-400">
                    <div className="flex items-center justify-between">
                      <span>Amber</span>
                      <span className="font-mono text-slate-200 tabular-nums">
                        {timing.amberSec.toFixed(1)}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={5}
                      step={0.5}
                      value={timing.amberSec}
                      onChange={(e) =>
                        handleTimingChange({ amberSec: Number(e.target.value) })
                      }
                      className="w-full accent-amber-400 cursor-pointer"
                    />
                  </label>

                  <label className="space-y-1 text-[11px] text-slate-400">
                    <div className="flex items-center justify-between">
                      <span>All-red</span>
                      <span className="font-mono text-slate-200 tabular-nums">
                        {timing.allRedSec.toFixed(1)}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={3}
                      step={0.5}
                      value={timing.allRedSec}
                      onChange={(e) =>
                        handleTimingChange({ allRedSec: Number(e.target.value) })
                      }
                      className="w-full accent-red-400 cursor-pointer"
                    />
                  </label>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3">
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

                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-2 text-xs text-slate-400 whitespace-nowrap shrink-0">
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

                  <label className="flex items-center gap-2 text-xs text-slate-400 whitespace-nowrap shrink-0">
                    <span>Vehicles</span>
                    <input
                      type="range"
                      min={6}
                      max={28}
                      step={2}
                      value={vehicleOverride ?? telemetry.vehicleCount}
                      onChange={(e) => handleVehicleCount(Number(e.target.value))}
                      className="w-16 accent-cyan-400 cursor-pointer"
                      aria-label="Simulated vehicle count"
                    />
                    <span className="font-mono text-slate-200 w-10 text-right tabular-nums">
                      {vehicleOverride ?? telemetry.vehicleCount}
                    </span>
                  </label>

                  {vehicleOverride !== null && (
                    <button
                      type="button"
                      onClick={() => handleVehicleCount(null)}
                      className="text-[11px] font-medium text-cyan-300 hover:text-white whitespace-nowrap cursor-pointer"
                    >
                      Sync DB
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
