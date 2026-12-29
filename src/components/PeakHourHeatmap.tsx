import { useMemo, useState } from 'react';
import { Flame, Layers } from 'lucide-react';
import type { TrafficAnalysisRecord } from '../types/traffic';

interface PeakHourHeatmapProps {
  history: TrafficAnalysisRecord[];
  compact?: boolean;
}

type ViewMode = 'day-hour' | 'camera-hour';
type ThresholdMode = 'all' | 'peak' | 'critical';

interface Bucket {
  count: number;
  densitySum: number;
  congestionSum: number;
  vehicleSum: number;
  locations: Set<string>;
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const HOURS = Array.from({ length: 24 }, (_, i) => i);

function getDayIndex(date: Date): number {
  const jsDay = date.getDay(); // 0=Sun..6=Sat
  return jsDay === 0 ? 6 : jsDay - 1; // 0=Mon..6=Sun
}

function formatHour(h: number): string {
  return `${String(h).padStart(2, '0')}:00`;
}

function getDensityCellStyle(avgDensity: number, count: number): {
  bg: string;
  text: string;
  label: string;
  glow: string;
} {
  if (count === 0) {
    return {
      bg: '#0a1428',
      text: 'text-slate-600',
      label: 'No scan',
      glow: 'none',
    };
  }
  if (avgDensity >= 78) {
    return {
      bg: '#dc2626',
      text: 'text-white',
      label: 'Critical',
      glow: '0 0 18px rgba(239, 68, 68, 0.55)',
    };
  }
  if (avgDensity >= 55) {
    return {
      bg: '#d97706',
      text: 'text-white',
      label: 'Heavy',
      glow: '0 0 14px rgba(245, 158, 11, 0.48)',
    };
  }
  if (avgDensity >= 28) {
    return {
      bg: '#0284c7',
      text: 'text-white',
      label: 'Moderate',
      glow: '0 0 12px rgba(56, 189, 248, 0.4)',
    };
  }
  return {
    bg: '#059669',
    text: 'text-white',
    label: 'Low',
    glow: '0 0 10px rgba(16, 185, 129, 0.3)',
  };
}

function emptyBucket(): Bucket {
  return {
    count: 0,
    densitySum: 0,
    congestionSum: 0,
    vehicleSum: 0,
    locations: new Set<string>(),
  };
}

export default function PeakHourHeatmap({
  history,
  compact = false,
}: PeakHourHeatmapProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('day-hour');
  const [threshold, setThreshold] = useState<ThresholdMode>('all');
  const [thermalOverlay, setThermalOverlay] = useState(true);
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const { dayMatrix, cameraRows, cameraMatrix, peakInfo, hotspotCount } = useMemo(() => {
    const dMat: Record<string, Bucket> = {};
    const cMat: Record<string, Bucket> = {};
    const cams = new Set<string>();

    let peak: {
      rowLabel: string;
      hour: number;
      density: number;
      congestion: number;
      vehicles: number;
      count: number;
    } | null = null;

    for (const row of history) {
      const dt = new Date(row.created_at);
      if (Number.isNaN(dt.getTime())) continue;
      const dayIdx = getDayIndex(dt);
      const hour = dt.getHours();
      const dayKey = `${dayIdx}-${hour}`;
      const camKey = `${row.camera_location}::${hour}`;
      cams.add(row.camera_location);

      if (!dMat[dayKey]) dMat[dayKey] = emptyBucket();
      dMat[dayKey].count += 1;
      dMat[dayKey].densitySum += row.density_score;
      dMat[dayKey].congestionSum += row.congestion_percentage;
      dMat[dayKey].vehicleSum += row.total_vehicles;
      dMat[dayKey].locations.add(row.camera_location);

      if (!cMat[camKey]) cMat[camKey] = emptyBucket();
      cMat[camKey].count += 1;
      cMat[camKey].densitySum += row.density_score;
      cMat[camKey].congestionSum += row.congestion_percentage;
      cMat[camKey].vehicleSum += row.total_vehicles;
      cMat[camKey].locations.add(row.camera_location);
    }

    let hotspots = 0;
    for (const [k, b] of Object.entries(dMat)) {
      const avgD = b.densitySum / b.count;
      const avgC = b.congestionSum / b.count;
      const avgV = b.vehicleSum / b.count;
      if (avgD >= 55) hotspots++;
      const [dStr, hStr] = k.split('-');
      if (!peak || avgD > peak.density) {
        peak = {
          rowLabel: DAYS[Number(dStr)] ?? '—',
          hour: Number(hStr),
          density: Math.round(avgD * 10) / 10,
          congestion: Math.round(avgC),
          vehicles: Math.round(avgV * 10) / 10,
          count: b.count,
        };
      }
    }

    return {
      dayMatrix: dMat,
      cameraRows: Array.from(cams).sort(),
      cameraMatrix: cMat,
      peakInfo: peak,
      hotspotCount: hotspots,
    };
  }, [history]);

  const rows = viewMode === 'day-hour' ? DAYS : cameraRows;

  const getBucket = (rowIdx: number, rowLabel: string, hour: number): Bucket | null => {
    const key = viewMode === 'day-hour' ? `${rowIdx}-${hour}` : `${rowLabel}::${hour}`;
    return (viewMode === 'day-hour' ? dayMatrix[key] : cameraMatrix[key]) ?? null;
  };

  const activeDetails = useMemo(() => {
    if (!activeKey) return null;
    const [rowLabel, hStr] = activeKey.split('||');
    const hour = Number(hStr);
    const rowIdx = DAYS.indexOf(rowLabel);
    const bucket =
      viewMode === 'day-hour'
        ? dayMatrix[`${rowIdx}-${hour}`]
        : cameraMatrix[`${rowLabel}::${hour}`];
    if (!bucket || bucket.count === 0) {
      return {
        rowLabel,
        hour,
        count: 0,
        avgDensity: 0,
        avgCongestion: 0,
        avgVehicles: 0,
        locations: [] as string[],
      };
    }
    return {
      rowLabel,
      hour,
      count: bucket.count,
      avgDensity: Math.round((bucket.densitySum / bucket.count) * 10) / 10,
      avgCongestion: Math.round(bucket.congestionSum / bucket.count),
      avgVehicles: Math.round((bucket.vehicleSum / bucket.count) * 10) / 10,
      locations: Array.from(bucket.locations),
    };
  }, [activeKey, viewMode, dayMatrix, cameraMatrix]);

  const minThreshold = threshold === 'critical' ? 78 : threshold === 'peak' ? 55 : 0;

  return (
    <div className="card-elevate rounded-xl border border-slate-700/40 bg-[#0b152b] p-5 space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Flame className="w-4 h-4 text-amber-400 shrink-0" />
            <h2 className="font-display text-base font-semibold text-white">
              Peak-hour traffic density heatmap
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-1 tabular-nums">
            {peakInfo
              ? `Peak recorded window: ${peakInfo.rowLabel} ${formatHour(peakInfo.hour)} · ${peakInfo.density}% density · ${hotspotCount} hotspot slot${hotspotCount === 1 ? '' : 's'} (≥55%)`
              : 'Hourly density matrix built strictly from stored SQLite traffic analyses'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Matrix Mode Switch */}
          <div className="flex items-center gap-1 bg-[#060d1f] rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => {
                setViewMode('day-hour');
                setActiveKey(null);
              }}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'day-hour'
                  ? 'bg-sky-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Day × hour
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('camera-hour');
                setActiveKey(null);
              }}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'camera-hour'
                  ? 'bg-sky-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Camera × hour
            </button>
          </div>

          {/* Peak Threshold Filter */}
          {!compact && (
            <div className="flex items-center gap-1 bg-[#060d1f] rounded-lg p-0.5">
              {(
                [
                  { id: 'all', label: 'All hours' },
                  { id: 'peak', label: 'Peak ≥55%' },
                  { id: 'critical', label: 'Critical ≥78%' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setThreshold(t.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    threshold === t.id
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          )}

          {/* Thermal Overlay Toggle */}
          <button
            type="button"
            onClick={() => setThermalOverlay((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              thermalOverlay
                ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200'
                : 'border-slate-700/60 bg-[#060d1f] text-slate-400 hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Thermal overlay
          </button>
        </div>
      </div>

      {/* Heatmap Matrix */}
      <div className="overflow-x-auto pb-1">
        <div className="min-w-[740px] space-y-1.5">
          {/* Hour Axis Labels */}
          <div className="grid grid-cols-[120px_repeat(24,minmax(0,1fr))] gap-1 items-center">
            <div className="text-[11px] font-medium text-slate-500 pr-2 truncate">
              {viewMode === 'day-hour' ? 'Day / Hour' : 'Camera / Hour'}
            </div>
            {HOURS.map((h) => (
              <div
                key={`hdr-${h}`}
                className="text-center font-mono text-[10px] text-slate-500 tabular-nums"
              >
                {h % 2 === 0 ? String(h).padStart(2, '0') : ''}
              </div>
            ))}
          </div>

          {/* Data Rows */}
          {rows.length === 0 ? (
            <div className="rounded-lg bg-[#060d1f] py-8 text-center text-xs text-slate-400">
              No analysis records available for this view yet.
            </div>
          ) : (
            rows.map((rowLabel, rowIdx) => (
              <div
                key={rowLabel}
                className="grid grid-cols-[120px_repeat(24,minmax(0,1fr))] gap-1 items-center"
              >
                <div
                  className="text-xs font-medium text-slate-300 pr-2 truncate"
                  title={rowLabel}
                >
                  {rowLabel}
                </div>
                {HOURS.map((hour) => {
                  const bucket = getBucket(rowIdx, rowLabel, hour);
                  const count = bucket?.count ?? 0;
                  const avgDensity =
                    count > 0 && bucket ? bucket.densitySum / count : 0;
                  const style = getDensityCellStyle(avgDensity, count);
                  const dimmed = count > 0 && avgDensity < minThreshold;
                  const cellId = `${rowLabel}||${hour}`;
                  const isActive = activeKey === cellId;

                  return (
                    <button
                      key={cellId}
                      type="button"
                      onMouseEnter={() => setActiveKey(cellId)}
                      onFocus={() => setActiveKey(cellId)}
                      onClick={() => setActiveKey(cellId)}
                      aria-label={`${rowLabel} ${formatHour(hour)}: ${
                        count > 0 ? `${avgDensity.toFixed(1)}% density, ${style.label}` : 'No scan recorded'
                      }`}
                      style={{
                        backgroundColor: style.bg,
                        boxShadow:
                          thermalOverlay && count > 0 && !dimmed ? style.glow : 'none',
                        opacity: dimmed ? 0.22 : 1,
                      }}
                      className={`h-7 rounded-[4px] border transition-transform duration-150 focus:outline-none cursor-pointer flex items-center justify-center ${
                        isActive
                          ? 'border-cyan-300 scale-110 z-10'
                          : count > 0
                            ? 'border-white/10 hover:scale-105'
                            : 'border-slate-800/80 hover:border-slate-600'
                      }`}
                    >
                      {count > 0 && !compact && (
                        <span className="font-mono text-[9px] font-semibold text-white/95 tabular-nums leading-none">
                          {Math.round(avgDensity)}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Interactive Cell Detail Readout + Color Legend */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-slate-800/80 text-xs">
        <div className="text-slate-300 tabular-nums min-h-[20px]">
          {activeDetails ? (
            activeDetails.count > 0 ? (
              <span>
                <strong className="text-white">
                  {activeDetails.rowLabel} · {formatHour(activeDetails.hour)}
                </strong>{' '}
                — <span className="font-mono">{activeDetails.avgDensity}%</span> avg density ·{' '}
                <span className="font-mono">{activeDetails.avgCongestion}%</span> congestion ·{' '}
                <span className="font-mono">{activeDetails.avgVehicles}</span> avg vehicles ·{' '}
                {activeDetails.count} scan{activeDetails.count === 1 ? '' : 's'}
                {activeDetails.locations.length > 0 && viewMode === 'day-hour'
                  ? ` (${activeDetails.locations[0]})`
                  : ''}
              </span>
            ) : (
              <span className="text-slate-400">
                {activeDetails.rowLabel} · {formatHour(activeDetails.hour)} — No recorded traffic scan for this hour slot.
              </span>
            )
          ) : (
            <span className="text-slate-400">
              Hover or select any cell to inspect exact hourly density and vehicle counts.
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#0a1428] border border-slate-700" />
            No scan
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#059669]" />
            Low &lt;28%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#0284c7]" />
            Moderate 28–54%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#d97706]" />
            Heavy 55–77%
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#dc2626]" />
            Critical ≥78%
          </span>
        </div>
      </div>
    </div>
  );
}
