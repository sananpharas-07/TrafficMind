import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye } from 'lucide-react';
import { formatRelativeTime, setIncidentStatus } from '../lib/api';
import type { IncidentStatus, TrafficIncidentRecord } from '../types/traffic';

interface IncidentsPageProps {
  incidents: TrafficIncidentRecord[];
  onRefresh: () => Promise<void>;
}

const SEVERITY_TEXT: Record<string, string> = {
  Critical: 'text-red-400',
  High: 'text-amber-400',
  Medium: 'text-sky-400',
  Low: 'text-emerald-400',
};

export default function IncidentsPage({ incidents, onRefresh }: IncidentsPageProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | IncidentStatus>('all');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered =
    statusFilter === 'all'
      ? incidents
      : incidents.filter((inc) => inc.status === statusFilter);

  const handleStatus = async (id: number, status: IncidentStatus) => {
    setBusyId(id);
    setError(null);
    try {
      await setIncidentStatus(id, status);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update incident status.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6 page-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            Unusual Road Conditions
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Visual anomalies flagged during traffic scans. Uncertain single-frame evidence requires human operator confirmation.
          </p>
        </div>

        <div className="flex items-center gap-1 bg-[#0b152b] border border-slate-700/40 p-1 rounded-lg">
          {(['all', 'open', 'acknowledged', 'resolved'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === tab
                  ? 'bg-sky-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-700/40 bg-[#0b152b] p-12 text-center">
          <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto mb-3" />
          <h2 className="font-display text-lg font-semibold text-white">
            No {statusFilter === 'all' ? '' : `${statusFilter} `}incidents recorded
          </h2>
          <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
            Analyze road scenes containing stopped vehicles, obstructions, or heavy queuing to log evidence-backed incident alerts.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((inc) => (
            <article
              key={inc.id}
              className="card-elevate rounded-xl border border-slate-700/40 bg-[#0b152b] p-5 space-y-3"
            >
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <AlertTriangle
                      className={`w-3.5 h-3.5 ${SEVERITY_TEXT[inc.severity] ?? 'text-amber-400'}`}
                    />
                    <span className={`font-semibold ${SEVERITY_TEXT[inc.severity] ?? 'text-amber-400'}`}>
                      {inc.severity}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {Math.round(inc.confidence * 100)}% visual confidence
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{inc.affected_road}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatRelativeTime(inc.detected_at)}</span>
                  </div>
                  <h2 className="font-display text-lg font-semibold text-white">
                    {inc.category}
                  </h2>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs text-slate-400 capitalize mr-1">
                    {inc.status}
                  </span>
                  {inc.status === 'open' && (
                    <button
                      type="button"
                      disabled={busyId === inc.id}
                      onClick={() => handleStatus(inc.id, 'acknowledged')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-500/40 text-sky-300 hover:bg-sky-500/15 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Acknowledge
                    </button>
                  )}
                  {inc.status !== 'resolved' ? (
                    <button
                      type="button"
                      disabled={busyId === inc.id}
                      onClick={() => handleStatus(inc.id, 'resolved')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Mark resolved
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === inc.id}
                      onClick={() => handleStatus(inc.id, 'open')}
                      className="px-3 py-1.5 rounded-lg border border-slate-600 text-slate-300 hover:text-white text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Reopen
                    </button>
                  )}
                </div>
              </div>

              <p className="text-sm text-slate-200 leading-relaxed">{inc.description}</p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3 border-t border-slate-800/80 text-xs">
                <div>
                  <div className="font-medium text-slate-400 mb-1">Suggested response</div>
                  <p className="text-slate-200 leading-relaxed">{inc.suggested_response}</p>
                </div>
                <div>
                  <div className="font-medium text-slate-400 mb-1">Evidence & uncertainty</div>
                  <p className="text-slate-300 leading-relaxed">{inc.evidence_note}</p>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
