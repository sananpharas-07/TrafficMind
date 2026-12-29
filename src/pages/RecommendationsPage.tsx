import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  Compass,
  FileSearch,
  Search,
  X,
} from 'lucide-react';
import { formatRelativeTime, setRecommendationStatus } from '../lib/api';
import type {
  PriorityLevel,
  RecommendationStatus,
  TrafficRecommendationRecord,
} from '../types/traffic';

interface RecommendationsPageProps {
  recommendations: TrafficRecommendationRecord[];
  onRefresh: () => Promise<void>;
  onInspectAnalysis: (analysisId: number) => void;
}

const PRIORITY_COLORS: Record<PriorityLevel, string> = {
  Critical: 'text-red-400',
  High: 'text-amber-400',
  Medium: 'text-sky-400',
  Low: 'text-emerald-400',
};

export default function RecommendationsPage({
  recommendations,
  onRefresh,
  onInspectAnalysis,
}: RecommendationsPageProps) {
  const [priorityFilter, setPriorityFilter] = useState<'all' | PriorityLevel>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | RecommendationStatus>('all');
  const [roadFilter, setRoadFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const uniqueRoads = useMemo(
    () => Array.from(new Set(recommendations.map((r) => r.affected_road))).sort(),
    [recommendations]
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recommendations.filter((r) => {
      if (priorityFilter !== 'all' && r.priority !== priorityFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (roadFilter !== 'all' && r.affected_road !== roadFilter) return false;
      if (q) {
        const hay = `${r.title} ${r.action} ${r.rationale} ${r.affected_road}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [recommendations, priorityFilter, statusFilter, roadFilter, searchQuery]);

  const handleUpdate = async (id: number, status: RecommendationStatus) => {
    setBusyId(id);
    setError(null);
    try {
      await setRecommendationStatus(id, status);
      await onRefresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to update recommendation.'
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6 page-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            Traffic-Flow Recommendations
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Actionable signal timing, routing, and inspection recommendations generated directly from stored computer vision results.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 bg-[#0b152b] border border-slate-700/40 p-1 rounded-lg">
          {(['all', 'Critical', 'High', 'Medium', 'Low'] as const).map((level) => (
            <button
              key={level}
              type="button"
              onClick={() => setPriorityFilter(level)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                priorityFilter === level
                  ? 'bg-sky-500/20 text-cyan-300'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {level === 'all' ? 'All priorities' : level}
            </button>
          ))}
        </div>
      </div>

      {/* Search, Location & Status Filter Bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 rounded-xl border border-slate-700/40 bg-[#0b152b] p-3">
        <div className="relative flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search action, rationale, or camera location..."
            aria-label="Search recommendations"
            className="w-full rounded-lg border border-slate-700/60 bg-[#060d1f] pl-9 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none transition-colors"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative inline-flex items-center">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | RecommendationStatus)}
              aria-label="Filter recommendations by status"
              className="appearance-none rounded-lg border border-slate-700/60 bg-[#060d1f] pl-3 pr-8 py-1.5 text-xs font-medium text-slate-100 hover:border-cyan-500/50 focus:border-cyan-400 focus:outline-none transition-colors cursor-pointer"
            >
              <option value="all" className="bg-[#0b152b]">All statuses</option>
              <option value="pending" className="bg-[#0b152b]">Pending</option>
              <option value="applied" className="bg-[#0b152b]">Applied</option>
              <option value="dismissed" className="bg-[#0b152b]">Dismissed</option>
            </select>
            <ChevronDown
              className="pointer-events-none absolute right-2.5 w-3.5 h-3.5 text-slate-400"
              aria-hidden="true"
            />
          </div>

          <div className="relative inline-flex items-center">
            <select
              value={roadFilter}
              onChange={(e) => setRoadFilter(e.target.value)}
              aria-label="Filter recommendations by camera or road"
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
            {filtered.length} of {recommendations.length}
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
          <Compass className="w-8 h-8 text-cyan-400 mx-auto mb-3" />
          <h2 className="font-display text-lg font-semibold text-white">
            No matching recommendations
          </h2>
          <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
            {recommendations.length === 0
              ? 'Recommendations are automatically generated whenever a traffic analysis completes.'
              : 'Try broadening your search or filter selections.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((rec) => (
            <article
              key={rec.id}
              className="card-elevate rounded-xl border border-slate-700/40 bg-[#0b152b] p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <span className={`font-semibold ${PRIORITY_COLORS[rec.priority]}`}>
                    {rec.priority} priority
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{rec.affected_road}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatRelativeTime(rec.created_at)}</span>
                </div>

                <h2 className="font-display text-base font-semibold text-white">
                  {rec.title}
                </h2>
                <p className="text-sm text-slate-200 leading-relaxed">{rec.action}</p>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Basis: {rec.rationale}
                </p>
              </div>

              <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-xs">
                  <span className="text-slate-400 capitalize">
                    Status: {rec.status}
                  </span>
                  <button
                    type="button"
                    onClick={() => onInspectAnalysis(rec.analysis_id)}
                    className="inline-flex items-center gap-1 text-sky-400 hover:text-cyan-300 font-medium transition-colors cursor-pointer"
                  >
                    <FileSearch className="w-3.5 h-3.5" />
                    Scan #{rec.analysis_id}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {rec.status === 'pending' ? (
                    <>
                      <button
                        type="button"
                        disabled={busyId === rec.id}
                        onClick={() => handleUpdate(rec.id, 'applied')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15 text-xs font-medium transition-colors cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Apply
                      </button>
                      <button
                        type="button"
                        disabled={busyId === rec.id}
                        onClick={() => handleUpdate(rec.id, 'dismissed')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-600 text-slate-300 hover:text-white text-xs font-medium transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        Dismiss
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === rec.id}
                      onClick={() => handleUpdate(rec.id, 'pending')}
                      className="px-3 py-1.5 rounded-lg border border-slate-600 text-slate-300 hover:text-white text-xs font-medium transition-colors cursor-pointer"
                    >
                      Restore to pending
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
