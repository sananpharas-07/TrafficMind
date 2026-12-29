import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  Grid2x2,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
} from 'lucide-react';
import SimulatedRtspFeed, {
  type CameraFeedConfig,
  type FeedSnapshotMetrics,
  type SimulatedRtspFeedHandle,
} from '../components/SimulatedRtspFeed';
import VehicleClassFilter, {
  ALL_VEHICLE_CLASSES,
} from '../components/VehicleClassFilter';
import { analyzeCameraSnapshot, getCongestionColor } from '../lib/api';
import type { AnalysisDetailResponse, VehicleType } from '../types/traffic';

interface LiveFeedsPageProps {
  onAnalysisComplete: () => Promise<void>;
}

const CAMERA_FEEDS: CameraFeedConfig[] = [
  {
    id: 'cam-01',
    code: 'CAM-01',
    name: 'I-95 North Expressway',
    location: 'CAM-01 · I-95 North Expressway',
    rtspUrl: 'rtsp://sim.trafficmind.local/cam-01-main',
    category: 'Highway',
    scene: 'expressway',
    density: 'heavy',
    nominalFps: 30,
    bitrateMbps: 4.2,
    resolution: '1920×1080',
    seed: 101,
  },
  {
    id: 'cam-02',
    code: 'CAM-02',
    name: '4th Ave & Civic Plaza',
    location: 'CAM-02 · 4th Ave & Civic Plaza',
    rtspUrl: 'rtsp://sim.trafficmind.local/cam-02-junction',
    category: 'Urban',
    scene: 'junction',
    density: 'moderate',
    nominalFps: 25,
    bitrateMbps: 3.4,
    resolution: '1280×720',
    seed: 202,
  },
  {
    id: 'cam-03',
    code: 'CAM-03',
    name: 'Eastside Arterial Mile 4.2',
    location: 'CAM-03 · Eastside Arterial Mile 4.2',
    rtspUrl: 'rtsp://sim.trafficmind.local/cam-03-arterial',
    category: 'Urban',
    scene: 'arterial-incident',
    density: 'critical',
    nominalFps: 30,
    bitrateMbps: 4.5,
    resolution: '1920×1080',
    seed: 303,
  },
  {
    id: 'cam-04',
    code: 'CAM-04',
    name: 'Harbor Suspension Bridge',
    location: 'CAM-04 · Harbor Suspension Bridge',
    rtspUrl: 'rtsp://sim.trafficmind.local/cam-04-bridge',
    category: 'Bridge & Tunnel',
    scene: 'bridge',
    density: 'moderate',
    nominalFps: 24,
    bitrateMbps: 3.1,
    resolution: '1280×720',
    seed: 404,
  },
  {
    id: 'cam-05',
    code: 'CAM-05',
    name: 'Metro West Tunnel Portal',
    location: 'CAM-05 · Metro West Tunnel Portal',
    rtspUrl: 'rtsp://sim.trafficmind.local/cam-05-tunnel',
    category: 'Bridge & Tunnel',
    scene: 'tunnel',
    density: 'heavy',
    nominalFps: 30,
    bitrateMbps: 3.9,
    resolution: '1920×1080',
    seed: 505,
  },
  {
    id: 'cam-06',
    code: 'CAM-06',
    name: 'Midtown Bikeway Avenue',
    location: 'CAM-06 · Midtown Bikeway Avenue',
    rtspUrl: 'rtsp://sim.trafficmind.local/cam-06-bikeway',
    category: 'Urban',
    scene: 'avenue-bike',
    density: 'low',
    nominalFps: 25,
    bitrateMbps: 2.8,
    resolution: '1280×720',
    seed: 606,
  },
];

type GridMode = '3x2' | '2x2' | 'focus';
type CategoryFilter = 'All' | 'Highway' | 'Urban' | 'Bridge & Tunnel';

export default function LiveFeedsPage({ onAnalysisComplete }: LiveFeedsPageProps) {
  const feedRefs = useRef<Record<string, SimulatedRtspFeedHandle | null>>({});

  const [gridMode, setGridMode] = useState<GridMode>('3x2');
  const [category, setCategory] = useState<CategoryFilter>('All');
  const [focusedId, setFocusedId] = useState<string>(CAMERA_FEEDS[0].id);
  const [globalPaused, setGlobalPaused] = useState(false);
  const [pausedMap, setPausedMap] = useState<Record<string, boolean>>({});
  const [showOverlays, setShowOverlays] = useState(true);
  const [selectedClasses, setSelectedClasses] = useState<VehicleType[]>([
    ...ALL_VEHICLE_CLASSES,
  ]);
  const [metricsMap, setMetricsMap] = useState<Record<string, FeedSnapshotMetrics>>({});

  const [analyzingCamId, setAnalyzingCamId] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{
    camName: string;
    detail: AnalysisDetailResponse;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const visibleFeeds = CAMERA_FEEDS.filter((cam) => {
    if (gridMode === 'focus') return cam.id === focusedId;
    if (category !== 'All' && cam.category !== category) return false;
    return true;
  }).slice(0, gridMode === '2x2' ? 4 : gridMode === 'focus' ? 1 : 6);

  const isClassFiltered = selectedClasses.length < ALL_VEHICLE_CLASSES.length;
  const hasAnyMetrics = visibleFeeds.some((cam) => Boolean(metricsMap[cam.id]?.classCounts));
  const aggregateClassCounts: Partial<Record<VehicleType, number>> | undefined =
    hasAnyMetrics
      ? visibleFeeds.reduce<Record<VehicleType, number>>(
          (acc, cam) => {
            const cc = metricsMap[cam.id]?.classCounts;
            if (!cc) return acc;
            acc.car += cc.car;
            acc.bus += cc.bus;
            acc.truck += cc.truck;
            acc.motorcycle += cc.motorcycle;
            acc.bicycle += cc.bicycle;
            return acc;
          },
          { car: 0, bus: 0, truck: 0, motorcycle: 0, bicycle: 0 }
        )
      : undefined;

  const toggleCamPause = (id: string) => {
    setPausedMap((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleAnalyzeFrame = async (cam: CameraFeedConfig) => {
    const handle = feedRefs.current[cam.id];
    const dataUrl = handle?.captureFrameDataUrl();
    if (!dataUrl) {
      setError(`Unable to capture a frame from ${cam.code}.`);
      return;
    }

    setAnalyzingCamId(cam.id);
    setError(null);
    setLastResult(null);
    try {
      const detail = await analyzeCameraSnapshot(
        dataUrl,
        cam.location,
        `${cam.code} Simulated RTSP Frame`
      );
      setLastResult({ camName: `${cam.code} · ${cam.name}`, detail });
      await onAnalysisComplete();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Server CV analysis failed for ${cam.code}.`
      );
    } finally {
      setAnalyzingCamId(null);
    }
  };

  const gridClasses =
    gridMode === 'focus'
      ? 'grid-cols-1'
      : gridMode === '2x2'
        ? 'grid-cols-1 md:grid-cols-2'
        : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3';

  return (
    <div className="space-y-6 page-enter">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            Multi-Camera Live Grid
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Six simultaneous real-time simulated RTSP traffic streams. Capture any frame to run server-side computer vision analysis and store it in SQLite.
          </p>
        </div>

        {/* Global Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-[#0b152b] border border-slate-700/40 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setGridMode('2x2')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                gridMode === '2x2'
                  ? 'bg-sky-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Grid2x2 className="w-3.5 h-3.5" />
              2×2
            </button>
            <button
              type="button"
              onClick={() => setGridMode('3x2')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                gridMode === '3x2'
                  ? 'bg-sky-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              3×2
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowOverlays((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showOverlays
                ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200'
                : 'border-slate-700/60 bg-[#0b152b] text-slate-300 hover:text-white'
            }`}
          >
            {showOverlays ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            Preview boxes
          </button>

          <button
            type="button"
            onClick={() => setGlobalPaused((p) => !p)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700/60 bg-[#0b152b] text-xs font-medium text-slate-200 hover:border-cyan-500/50 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {globalPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {globalPaused ? 'Resume all' : 'Pause all'}
          </button>
        </div>
      </div>

      {/* Corridor, CCTV Feed & Vehicle Class Filter Toolbar */}
      <div className="rounded-xl border border-slate-700/40 bg-[#0b152b] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {gridMode !== 'focus' && (
              <div className="flex flex-wrap items-center gap-1 bg-[#060d1f] p-0.5 rounded-lg">
                {(['All', 'Highway', 'Urban', 'Bridge & Tunnel'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      category === cat
                        ? 'bg-sky-500/20 text-cyan-300'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}

            {/* Camera Feed Dropdown Filter */}
            <div className="relative inline-flex items-center">
              <label htmlFor="cctv-feed-select" className="sr-only">
                Select intersection CCTV camera feed
              </label>
              <Camera
                className="pointer-events-none absolute left-2.5 w-3.5 h-3.5 text-cyan-400"
                aria-hidden="true"
              />
              <select
                id="cctv-feed-select"
                value={gridMode === 'focus' ? focusedId : 'all'}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'all') {
                    setGridMode('3x2');
                  } else {
                    setFocusedId(val);
                    setGridMode('focus');
                  }
                }}
                className="appearance-none rounded-lg border border-slate-700/60 bg-[#060d1f] pl-8 pr-8 py-1.5 text-xs font-medium text-slate-100 hover:border-cyan-500/50 focus:border-cyan-400 focus:outline-none transition-colors cursor-pointer"
              >
                <option value="all" className="bg-[#0b152b] text-slate-100">
                  All CCTV feeds ({CAMERA_FEEDS.length})
                </option>
                {CAMERA_FEEDS.map((cam) => (
                  <option
                    key={cam.id}
                    value={cam.id}
                    className="bg-[#0b152b] text-slate-100"
                  >
                    {cam.code} · {cam.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-2.5 w-3.5 h-3.5 text-slate-400"
                aria-hidden="true"
              />
            </div>
          </div>

          <div className="text-xs text-slate-400 tabular-nums whitespace-nowrap">
            {gridMode === 'focus'
              ? `Viewing ${CAMERA_FEEDS.find((c) => c.id === focusedId)?.code ?? 'camera'} (focused)`
              : `Showing ${visibleFeeds.length} simulated RTSP stream${visibleFeeds.length === 1 ? '' : 's'}`}
          </div>
        </div>

        <VehicleClassFilter
          selected={selectedClasses}
          onChange={setSelectedClasses}
          counts={aggregateClassCounts}
        />
      </div>

      {/* Error / Analysis Feedback Banners */}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200 flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {lastResult && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              Analyzed <strong>{lastResult.camName}</strong> —{' '}
              <span className="font-mono tabular-nums">
                {lastResult.detail.analysis.total_vehicles}
              </span>{' '}
              vehicles detected ·{' '}
              <span
                className={`font-semibold ${getCongestionColor(
                  lastResult.detail.analysis.congestion_level
                )}`}
              >
                {lastResult.detail.analysis.congestion_level} (
                {Math.round(lastResult.detail.analysis.congestion_percentage)}%)
              </span>{' '}
              · Saved to SQLite.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setLastResult(null)}
            className="text-emerald-200 hover:text-white font-medium cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Multi-Camera Grid */}
      <div className={`grid ${gridClasses} gap-4`}>
        {visibleFeeds.map((cam) => {
          const isCamPaused = globalPaused || Boolean(pausedMap[cam.id]);
          const m = metricsMap[cam.id];
          const isAnalyzing = analyzingCamId === cam.id;
          const isFocused = gridMode === 'focus' && focusedId === cam.id;

          return (
            <article
              key={cam.id}
              className="card-elevate rounded-xl border border-slate-700/40 bg-[#0b152b] overflow-hidden flex flex-col justify-between"
            >
              {/* Video Viewport */}
              <div className="relative aspect-video w-full bg-[#060d1f]">
                <SimulatedRtspFeed
                  ref={(el) => {
                    feedRefs.current[cam.id] = el;
                  }}
                  config={cam}
                  paused={isCamPaused}
                  showOverlays={showOverlays}
                  selectedClasses={selectedClasses}
                  onMetrics={(next) =>
                    setMetricsMap((prev) => ({ ...prev, [cam.id]: next }))
                  }
                />
              </div>

              {/* Camera Metadata & Controls */}
              <div className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                      <span className="font-semibold text-cyan-300">{cam.code}</span>
                      <span aria-hidden="true">·</span>
                      <span>{cam.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>Simulated RTSP</span>
                    </div>
                    <h2 className="font-display text-base font-semibold text-white truncate mt-0.5">
                      {cam.name}
                    </h2>
                    <div className="font-mono text-[11px] text-slate-500 truncate mt-0.5">
                      {cam.rtspUrl}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (isFocused) {
                        setGridMode('3x2');
                      } else {
                        setFocusedId(cam.id);
                        setGridMode('focus');
                      }
                    }}
                    title={isFocused ? 'Return to grid' : 'Focus camera'}
                    aria-label={isFocused ? `Return ${cam.code} to grid` : `Focus ${cam.code}`}
                    className="p-1.5 rounded-md border border-slate-700/60 text-slate-300 hover:text-white hover:border-cyan-500/50 transition-colors shrink-0 cursor-pointer"
                  >
                    {isFocused ? (
                      <Minimize2 className="w-3.5 h-3.5" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-800/80 text-xs">
                  <div className="font-mono text-[11px] text-slate-300 tabular-nums">
                    {m
                      ? isClassFiltered
                        ? `${selectedClasses.reduce(
                            (sum, cls) => sum + (m.classCounts?.[cls] ?? 0),
                            0
                          )}/${m.visibleVehicles} veh · ${m.avgSpeedKmh} km/h · ${m.fps} fps`
                        : `${m.visibleVehicles} veh · ${m.avgSpeedKmh} km/h · ${m.fps} fps`
                      : `${cam.resolution} · ${cam.nominalFps} fps`}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => toggleCamPause(cam.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#060d1f] border border-slate-700/60 text-slate-200 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {isCamPaused ? (
                        <Play className="w-3 h-3" />
                      ) : (
                        <Pause className="w-3 h-3" />
                      )}
                      {isCamPaused ? 'Play' : 'Pause'}
                    </button>

                    <button
                      type="button"
                      disabled={isAnalyzing || analyzingCamId !== null}
                      onClick={() => handleAnalyzeFrame(cam)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-sky-500/15 border border-sky-500/40 text-sky-200 hover:bg-sky-500/25 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {isAnalyzing ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Camera className="w-3 h-3" />
                      )}
                      Analyze frame
                    </button>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
