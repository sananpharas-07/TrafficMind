import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteTrafficAnalysis,
  fetchAnalysisDetail,
  formatRelativeTime,
  getCongestionBarColor,
  getCongestionColor,
} from '../lib/api';
import {
  VEHICLE_CLASS_META,
} from './VehicleClassFilter';
import type { AnalysisDetailResponse, VehicleType } from '../types/traffic';

interface AnalysisDetailDrawerProps {
  analysisId: number | null;
  onClose: () => void;
  onDeleted?: () => Promise<void>;
}

const PRIORITY_TEXT: Record<string, string> = {
  Critical: 'text-red-400',
  High: 'text-amber-400',
  Medium: 'text-sky-400',
  Low: 'text-emerald-400',
};

export default function AnalysisDetailDrawer({
  analysisId,
  onClose,
  onDeleted,
}: AnalysisDetailDrawerProps) {
  const [detail, setDetail] = useState<AnalysisDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detFilter, setDetFilter] = useState<'all' | 'stationary' | VehicleType>('all');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (analysisId === null) {
      setDetail(null);
      setError(null);
      setConfirmDelete(false);
      setDetFilter('all');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setConfirmDelete(false);
    setDetFilter('all');

    fetchAnalysisDetail(analysisId)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Unable to load analysis details.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [analysisId]);

  useEffect(() => {
    if (analysisId === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [analysisId, onClose]);

  if (analysisId === null) return null;

  const handleConfirmDelete = async () => {
    if (!detail) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteTrafficAnalysis(detail.analysis.id);
      if (onDeleted) await onDeleted();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete record.');
    } finally {
      setDeleting(false);
    }
  };

  const filteredDetections = (detail?.detections ?? []).filter((d) => {
    if (detFilter === 'all') return true;
    if (detFilter === 'stationary') return d.is_stationary === 1;
    return d.vehicle_type === detFilter;
  });

  const stationaryCount = (detail?.detections ?? []).filter(
    (d) => d.is_stationary === 1
  ).length;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`Analysis #${analysisId} details`}
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/65 transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-over panel */}
      <aside className="relative z-10 w-full max-w-xl h-full bg-[#081126] border-l border-slate-700/60 shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] font-mono text-cyan-300 tabular-nums">
              SCAN #{analysisId}
              {detail ? ` · ${detail.analysis.source_type.toUpperCase()}` : ''}
            </div>
            <h2 className="font-display text-lg font-semibold text-white truncate mt-0.5">
              {detail ? detail.analysis.camera_location : 'Loading analysis record...'}
            </h2>
            {detail && (
              <p className="text-xs text-slate-400 truncate mt-0.5">
                {detail.analysis.source_name} ·{' '}
                {formatRelativeTime(detail.analysis.created_at)}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close analysis details"
            className="p-1.5 rounded-lg border border-slate-700/60 text-slate-300 hover:text-white hover:border-cyan-500/50 transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {loading && (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-xs text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
              Loading stored detections and linked events...
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-200"
            >
              {error}
            </div>
          )}

          {!loading && detail && (
            <>
              {/* Congestion & Vehicle Counts */}
              <section className="rounded-xl border border-slate-700/40 bg-[#0b152b] p-4 space-y-4">
                <div className="flex items-baseline justify-between gap-3">
                  <div>
                    <div className="text-[11px] text-slate-400">Congestion level</div>
                    <div
                      className={`font-display text-2xl font-semibold mt-0.5 ${getCongestionColor(
                        detail.analysis.congestion_level
                      )}`}
                    >
                      {detail.analysis.congestion_level}
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-2xl font-semibold text-white">
                      {Math.round(detail.analysis.congestion_percentage)}%
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Density {detail.analysis.density_score.toFixed(1)}%
                    </div>
                  </div>
                </div>

                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full ${getCongestionBarColor(
                      detail.analysis.congestion_level
                    )}`}
                    style={{ width: `${detail.analysis.congestion_percentage}%` }}
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {[
                    { label: 'Total', value: detail.analysis.total_vehicles, color: '#e2e8f0' },
                    { label: 'Cars', value: detail.analysis.cars, color: '#38bdf8' },
                    { label: 'Buses', value: detail.analysis.buses, color: '#06b6d4' },
                    { label: 'Trucks', value: detail.analysis.trucks, color: '#f59e0b' },
                    { label: 'Motorcycles', value: detail.analysis.motorcycles, color: '#a78bfa' },
                    { label: 'Bicycles', value: detail.analysis.bicycles, color: '#10b981' },
                  ].map((tile) => (
                    <div
                      key={tile.label}
                      className="rounded-lg bg-[#060d1f] border border-slate-800/80 px-3 py-2"
                    >
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                        <span
                          className="w-1.5 h-1.5 rounded-xs shrink-0"
                          style={{ backgroundColor: tile.color }}
                          aria-hidden="true"
                        />
                        {tile.label}
                      </div>
                      <div className="font-mono text-base font-semibold text-white tabular-nums mt-0.5">
                        {tile.value}
                      </div>
                    </div>
                  ))}
                </div>

                <p className="text-xs text-slate-300 leading-relaxed pt-2 border-t border-slate-800">
                  {detail.analysis.summary}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 font-mono tabular-nums">
                  <span>{detail.analysis.analysis_engine}</span>
                  <span>
                    {detail.analysis.frames_analyzed} frame
                    {detail.analysis.frames_analyzed === 1 ? '' : 's'} ·{' '}
                    {detail.analysis.processing_ms} ms
                  </span>
                </div>
              </section>

              {/* Linked Incidents */}
              <section className="space-y-2.5">
                <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                  Linked incidents ({detail.incidents.length})
                </h3>

                {detail.incidents.length === 0 ? (
                  <div className="rounded-lg border border-slate-800 bg-[#0b152b] px-4 py-3 text-xs text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    No unusual road conditions flagged in this scan.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {detail.incidents.map((inc) => (
                      <div
                        key={inc.id}
                        className="rounded-lg border border-amber-500/35 bg-amber-500/5 p-3.5 space-y-1.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-100">
                            {inc.category}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-slate-300">
                            <span className={PRIORITY_TEXT[inc.severity] ?? 'text-amber-400'}>
                              {inc.severity}
                            </span>{' '}
                            · {Math.round(inc.confidence * 100)}% ·{' '}
                            <span className="capitalize">{inc.status}</span>
                          </span>
                        </div>
                        <p className="text-slate-300 leading-relaxed">{inc.description}</p>
                        {inc.operator_notes && (
                          <div className="pt-1.5 mt-1.5 border-t border-slate-800/70 text-[11px] text-cyan-200">
                            Operator note: {inc.operator_notes}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Linked Recommendations */}
              <section className="space-y-2.5">
                <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2">
                  <Compass className="w-4 h-4 text-cyan-400" />
                  Linked recommendations ({detail.recommendations.length})
                </h3>

                {detail.recommendations.length === 0 ? (
                  <div className="rounded-lg border border-slate-800 bg-[#0b152b] px-4 py-3 text-xs text-slate-400">
                    No traffic-flow actions stored for this scan.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {detail.recommendations.map((rec) => (
                      <div
                        key={rec.id}
                        className="rounded-lg border border-slate-800 bg-[#0b152b] p-3.5 space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-100">{rec.title}</span>
                          <span className="font-mono text-[11px] text-slate-300 capitalize whitespace-nowrap shrink-0">
                            <span className={PRIORITY_TEXT[rec.priority] ?? 'text-cyan-300'}>
                              {rec.priority}
                            </span>{' '}
                            · {rec.status}
                          </span>
                        </div>
                        <p className="text-slate-400 leading-relaxed">{rec.action}</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Stored Bounding-Box Detections */}
              <section className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-white">
                    Stored detections ({detail.detections.length})
                  </h3>

                  {detail.detections.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setDetFilter('all')}
                        className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                          detFilter === 'all'
                            ? 'bg-sky-500/20 text-cyan-300'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        All
                      </button>
                      {stationaryCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setDetFilter('stationary')}
                          className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                            detFilter === 'stationary'
                              ? 'bg-red-500/20 text-red-300'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          Stationary ({stationaryCount})
                        </button>
                      )}
                      {(['car', 'bus', 'truck', 'motorcycle', 'bicycle'] as VehicleType[])
                        .filter((cls) =>
                          detail.detections.some((d) => d.vehicle_type === cls)
                        )
                        .map((cls) => (
                          <button
                            key={cls}
                            type="button"
                            onClick={() => setDetFilter(cls)}
                            className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                              detFilter === cls
                                ? 'bg-sky-500/20 text-cyan-300'
                                : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {VEHICLE_CLASS_META[cls].plural}
                          </button>
                        ))}
                    </div>
                  )}
                </div>

                {filteredDetections.length === 0 ? (
                  <div className="rounded-lg border border-slate-800 bg-[#0b152b] px-4 py-3 text-xs text-slate-400">
                    No matching detection boxes stored for this filter.
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-800 bg-[#0b152b] overflow-hidden">
                    <div className="max-h-60 overflow-y-auto divide-y divide-slate-800/60">
                      {filteredDetections.map((det) => {
                        const meta = VEHICLE_CLASS_META[det.vehicle_type];
                        return (
                          <div
                            key={det.id}
                            className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-2 h-2 rounded-xs shrink-0"
                                style={{
                                  backgroundColor: det.is_stationary
                                    ? '#ef4444'
                                    : meta.color,
                                }}
                                aria-hidden="true"
                              />
                              <span className="font-medium text-slate-100">
                                {meta.label}
                              </span>
                              {det.is_stationary === 1 && (
                                <span className="text-[11px] font-medium text-red-400">
                                  Stationary
                                </span>
                              )}
                            </div>

                            <div className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                              F{det.frame_index + 1} · {Math.round(det.confidence * 100)}%
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>
            </>
          )}
        </div>

        {/* Footer */}
        {detail && onDeleted && (
          <div className="px-6 py-3.5 border-t border-slate-800 flex items-center justify-between gap-3 shrink-0 bg-[#060d1f]">
            {confirmDelete ? (
              <div className="flex items-center gap-2 w-full justify-between">
                <span className="text-xs text-red-200">
                  Delete scan #{detail.analysis.id} permanently?
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setConfirmDelete(false)}
                    className="px-2.5 py-1 rounded-md border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={handleConfirmDelete}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-red-500/80 hover:bg-red-500 text-xs font-semibold text-white cursor-pointer"
                  >
                    {deleting && <Loader2 className="w-3 h-3 animate-spin" />}
                    Confirm delete
                  </button>
                </div>
              </div>
            ) : (
              <>
                <span className="text-[11px] text-slate-500">
                  Stored in SQLite (trafficmind.db)
                </span>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-red-400 hover:text-red-300 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete scan
                </button>
              </>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
