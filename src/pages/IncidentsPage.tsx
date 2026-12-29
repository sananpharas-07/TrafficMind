import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Eye,
  FileSearch,
  MessageSquare,
  Save,
  Search,
} from 'lucide-react';
import {
  formatRelativeTime,
  saveIncidentNote,
  setIncidentStatus,
} from '../lib/api';
import type { IncidentStatus, TrafficIncidentRecord } from '../types/traffic';

interface IncidentsPageProps {
  incidents: TrafficIncidentRecord[];
  onRefresh: () => Promise<void>;
  onInspectAnalysis: (analysisId: number) => void;
}

const SEVERITY_TEXT: Record<string, string> = {
  Critical: 'text-red-400',
  High: 'text-amber-400',
  Medium: 'text-sky-400',
  Low: 'text-emerald-400',
};

export default function IncidentsPage({
  incidents,
  onRefresh,
  onInspectAnalysis,
}: IncidentsPageProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | IncidentStatus>('all');
  const [roadFilter, setRoadFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingNoteId, setSavingNoteId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const uniqueRoads = useMemo(
    () => Array.from(new Set(incidents.map((inc) => inc.affected_road))).sort(),
    [incidents]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return incidents.filter((inc) => {
      if (statusFilter !== 'all' && inc.status !== statusFilter) return false;
      if (roadFilter !== 'all' && inc.affected_road !== roadFilter) return false;
      if (q) {
        const hay = `${inc.category} ${inc.description} ${inc.affected_road} ${inc.operator_notes ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [incidents, statusFilter, roadFilter, searchQuery]);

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

  const handleOpenNote = (inc: TrafficIncidentRecord) => {
    if (editingNoteId === inc.id) {
      setEditingNoteId(null);
      return;
    }
    setEditingNoteId(inc.id);
    setNoteDraft(inc.operator_notes ?? '');
  };

  const handleSaveNote = async (id: number) => {
    setSavingNoteId(id);
    setError(null);
    try {
      await saveIncidentNote(id, noteDraft);
      setEditingNoteId(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save operator note.');
    } finally {
      setSavingNoteId(null);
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

      {/* Search & Road Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 rounded-xl border border-slate-700/40 bg-[#0b152b] p-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search category, description, location, or note..."
            aria-label="Search incidents"
            className="w-full rounded-lg border border-slate-700/60 bg-[#060d1f] pl-9 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none transition-colors"
          />
        </div>

        <div className="flex items-center gap-3">
          <div className="relative inline-flex items-center">
            <select
              value={roadFilter}
              onChange={(e) => setRoadFilter(e.target.value)}
              aria-label="Filter incidents by camera or road"
              className="appearance-none rounded-lg border border-slate-700/60 bg-[#060d1f] pl-3 pr-8 py-1.5 text-xs font-medium text-slate-100 hover:border-cyan-500/50 focus:border-cyan-400 focus:outline-none transition-colors cursor-pointer"
            >
              <option value="all" className="bg-[#0b152b]">
                All locations ({uniqueRoads.length})
              </option>
              {uniqueRoads.map((road) => (
                <option key={road} value={road} className="bg-[#0b152b]">
                  {road}
                </option>
              ))}
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-2.5 w-3.5 h-3.5 text-slate-400"
              aria-hidden="true"
            />
          </div>

          <span className="text-xs text-slate-400 tabular-nums whitespace-nowrap">
            {filtered.length} of {incidents.length}
          </span>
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
            No matching incidents found
          </h2>
          <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
            {incidents.length === 0
              ? 'Analyze road scenes containing stopped vehicles, obstructions, or heavy queuing to log evidence-backed incident alerts.'
              : 'Try clearing your search query or selecting a different status or road location.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((inc) => {
            const isEditingNote = editingNoteId === inc.id;
            const hasSavedNote = Boolean(inc.operator_notes && inc.operator_notes.trim());

            return (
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

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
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

                {/* Operator Notes & Source Scan Link */}
                <div className="pt-3 border-t border-slate-800/80 space-y-2.5">
                  {hasSavedNote && !isEditingNote && (
                    <div className="rounded-lg bg-[#060d1f] border border-cyan-500/25 px-3 py-2 text-xs text-slate-200">
                      <span className="text-cyan-300 font-medium">Operator note: </span>
                      {inc.operator_notes}
                    </div>
                  )}

                  {isEditingNote && (
                    <div className="space-y-2">
                      <textarea
                        rows={2}
                        maxLength={600}
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="Record field verification, dispatch unit, or clearance update..."
                        className="w-full rounded-lg border border-slate-700/70 bg-[#060d1f] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingNoteId(null)}
                          className="px-2.5 py-1 rounded-md border border-slate-700 text-xs text-slate-300 hover:text-white cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={savingNoteId === inc.id}
                          onClick={() => handleSaveNote(inc.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-sky-500 hover:bg-sky-400 text-[#050b18] text-xs font-semibold disabled:opacity-50 cursor-pointer"
                        >
                          <Save className="w-3 h-3" />
                          {savingNoteId === inc.id ? 'Saving...' : 'Save note'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => handleOpenNote(inc)}
                      className="inline-flex items-center gap-1.5 text-slate-300 hover:text-cyan-300 transition-colors cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      {isEditingNote
                        ? 'Hide note editor'
                        : hasSavedNote
                          ? 'Edit operator note'
                          : 'Add operator note'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onInspectAnalysis(inc.analysis_id)}
                      className="inline-flex items-center gap-1.5 text-sky-400 hover:text-cyan-300 font-medium transition-colors cursor-pointer"
                    >
                      <FileSearch className="w-3.5 h-3.5" />
                      View source scan #{inc.analysis_id}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
