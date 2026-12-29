import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Download, FileText, Trash2 } from 'lucide-react';
import {
  deleteTrafficAnalysis,
  formatRelativeTime,
  getCongestionColor,
} from '../lib/api';
import { exportAnalyticsCsv, exportAnalyticsPdf } from '../lib/exportReport';
import PeakHourHeatmap from '../components/PeakHourHeatmap';
import type {
  DashboardStats,
  TrafficAnalysisRecord,
  TrafficIncidentRecord,
} from '../types/traffic';

interface AnalyticsPageProps {
  stats: DashboardStats | null;
  history: TrafficAnalysisRecord[];
  incidents: TrafficIncidentRecord[];
  onRefresh: () => Promise<void>;
  onInspectAnalysis: (analysisId: number) => void;
}

const CONGESTION_COLORS = {
  Low: '#10b981',
  Moderate: '#38bdf8',
  Heavy: '#f59e0b',
  Critical: '#ef4444',
};

export default function AnalyticsPage({
  stats,
  history,
  incidents,
  onRefresh,
  onInspectAnalysis,
}: AnalyticsPageProps) {
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const handleExportCsv = () => {
    setError(null);
    try {
      exportAnalyticsCsv(stats, history, incidents);
      setExportNotice('Analytics report downloaded as CSV.');
      window.setTimeout(() => setExportNotice(null), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export CSV report.');
    }
  };

  const handleExportPdf = () => {
    setError(null);
    try {
      exportAnalyticsPdf(stats, history, incidents);
      setExportNotice('Analytics report downloaded as PDF.');
      window.setTimeout(() => setExportNotice(null), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export PDF report.');
    }
  };

  const handleDelete = async (id: number) => {
    setDeletingId(id);
    setError(null);
    try {
      await deleteTrafficAnalysis(id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete analysis record.');
    } finally {
      setDeletingId(null);
    }
  };

  const vehicleData = [
    { name: 'Cars', count: stats?.vehicle_distribution.car ?? 0, fill: '#38bdf8' },
    { name: 'Trucks', count: stats?.vehicle_distribution.truck ?? 0, fill: '#f59e0b' },
    { name: 'Buses', count: stats?.vehicle_distribution.bus ?? 0, fill: '#06b6d4' },
    {
      name: 'Motorcycles',
      count: stats?.vehicle_distribution.motorcycle ?? 0,
      fill: '#a78bfa',
    },
    { name: 'Bicycles', count: stats?.vehicle_distribution.bicycle ?? 0, fill: '#10b981' },
  ];

  const congestionData = (['Low', 'Moderate', 'Heavy', 'Critical'] as const).map(
    (level) => ({
      level,
      scans: stats?.congestion_breakdown[level] ?? 0,
      fill: CONGESTION_COLORS[level],
    })
  );

  const trendData = [...history]
    .reverse()
    .map((item, idx) => ({
      label: `#${idx + 1}`,
      density: item.density_score,
      congestion: item.congestion_percentage,
      vehicles: item.total_vehicles,
      location: item.camera_location,
    }));

  return (
    <div className="space-y-6 page-enter">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            Traffic Analytics & History
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Historical charts and SQLite records compiled strictly from stored computer vision runs.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={history.length === 0}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-700/70 bg-[#0b152b] text-xs font-semibold text-slate-200 hover:border-cyan-500/60 hover:text-white disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" />
            Export CSV
          </button>

          <button
            type="button"
            disabled={history.length === 0}
            onClick={handleExportPdf}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-[#050b18] text-xs font-semibold disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            Export PDF
          </button>
        </div>
      </div>

      {exportNotice && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          {exportNotice}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {history.length === 0 ? (
        <div className="rounded-xl border border-slate-700/40 bg-[#0b152b] p-12 text-center">
          <BarChart3 className="w-8 h-8 text-cyan-400 mx-auto mb-3" />
          <h2 className="font-display text-lg font-semibold text-white">
            Analytics awaiting analysis records
          </h2>
          <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
            Run one or more traffic analyses from the Traffic Analysis page to populate density trends, vehicle distribution, and congestion-level charts.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Vehicle Distribution Chart */}
            <div className="card-elevate rounded-xl border border-slate-700/40 bg-[#0b152b] p-5">
              <h2 className="font-display text-base font-semibold text-white">
                Vehicle distribution
              </h2>
              <p className="text-xs text-slate-400 mb-4">
                Detected counts grouped by class
              </p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={vehicleData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="name" stroke="#94a3b8" fontSize={12} />
                    <YAxis stroke="#94a3b8" fontSize={12} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#071024',
                        borderColor: '#334155',
                        borderRadius: '8px',
                        fontSize: '12px',
                        color: '#e2e8f0',
                      }}
                    />
                    <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                      {vehicleData.map((entry) => (
                        <Cell key={entry.name} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Congestion-Level Distribution */}
            <div className="card-elevate rounded-xl border border-slate-700/40 bg-[#0b152b] p-5">
              <h2 className="font-display text-base font-semibold text-white">
                Congestion-level breakdown
              </h2>
              <p className="text-xs text-slate-400 mb-4">
                Number of scans classified at each severity
              </p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={congestionData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="level" stroke="#94a3b8" fontSize={12} />
                    <YAxis stroke="#94a3b8" fontSize={12} allowDecimals={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#071024',
                        borderColor: '#334155',
                        borderRadius: '8px',
                        fontSize: '12px',
                        color: '#e2e8f0',
                      }}
                    />
                    <Bar dataKey="scans" radius={[6, 6, 0, 0]}>
                      {congestionData.map((entry) => (
                        <Cell key={entry.level} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Traffic Density Trend */}
          <div className="card-elevate rounded-xl border border-slate-700/40 bg-[#0b152b] p-5">
            <h2 className="font-display text-base font-semibold text-white">
              Traffic density & congestion trend
            </h2>
            <p className="text-xs text-slate-400 mb-4">
              Chronological progression across saved analysis runs
            </p>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="densityFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#06b6d4" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="congestionFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="label" stroke="#94a3b8" fontSize={12} />
                  <YAxis stroke="#94a3b8" fontSize={12} domain={[0, 100]} unit="%" />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#071024',
                      borderColor: '#334155',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#e2e8f0',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="congestion"
                    name="Congestion %"
                    stroke="#3b82f6"
                    fill="url(#congestionFill)"
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="density"
                    name="Density %"
                    stroke="#06b6d4"
                    fill="url(#densityFill)"
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Peak-Hour Traffic Density Heatmap Overlay */}
          <PeakHourHeatmap history={history} />

          {/* Incident History Compact Summary */}
          <div className="rounded-xl border border-slate-700/40 bg-[#0b152b] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-white">
                Incident history ({incidents.length})
              </h2>
            </div>
            {incidents.length === 0 ? (
              <div className="px-5 py-6 text-xs text-slate-400">
                No incidents recorded across saved scans.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-400 border-b border-slate-800/80">
                      <th className="py-2.5 px-5 font-medium">Category</th>
                      <th className="py-2.5 px-3 font-medium">Location</th>
                      <th className="py-2.5 px-3 font-medium">Severity</th>
                      <th className="py-2.5 px-3 font-medium text-right">Confidence</th>
                      <th className="py-2.5 px-5 font-medium text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {incidents.slice(0, 8).map((inc) => (
                      <tr key={inc.id} className="hover:bg-slate-800/35 transition-colors">
                        <td className="py-2.5 px-5 text-slate-100">{inc.category}</td>
                        <td className="py-2.5 px-3 text-slate-400 text-xs">{inc.affected_road}</td>
                        <td className="py-2.5 px-3 text-xs font-medium text-slate-200">{inc.severity}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-slate-300">
                          {Math.round(inc.confidence * 100)}%
                        </td>
                        <td className="py-2.5 px-5 text-right text-xs capitalize text-slate-300">
                          {inc.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Complete Traffic Analysis History Table */}
          <div className="rounded-xl border border-slate-700/40 bg-[#0b152b] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800">
              <h2 className="font-display text-base font-semibold text-white">
                Traffic analysis history ({history.length})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-slate-400 border-b border-slate-800/80">
                    <th className="py-2.5 px-5 font-medium">Source & location</th>
                    <th className="py-2.5 px-3 font-medium">Level</th>
                    <th className="py-2.5 px-3 font-medium text-right">Total</th>
                    <th className="py-2.5 px-3 font-medium text-right">Density</th>
                    <th className="py-2.5 px-3 font-medium text-right">Engine</th>
                    <th className="py-2.5 px-3 font-medium text-right">Recorded</th>
                    <th className="py-2.5 px-5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {history.map((row) => (
                    <tr
                      key={row.id}
                      tabIndex={0}
                      role="button"
                      onClick={() => onInspectAnalysis(row.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onInspectAnalysis(row.id);
                        }
                      }}
                      title={`Inspect scan #${row.id} details`}
                      className="hover:bg-cyan-500/5 focus:bg-cyan-500/10 focus:outline-none transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-5">
                        <div className="font-medium text-slate-100">{row.camera_location}</div>
                        <div className="text-xs text-slate-500">
                          {row.source_name} · {row.source_type}
                        </div>
                      </td>
                      <td
                        className={`py-3 px-3 text-xs font-semibold whitespace-nowrap ${getCongestionColor(
                          row.congestion_level
                        )}`}
                      >
                        {row.congestion_level} · {Math.round(row.congestion_percentage)}%
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-slate-200 tabular-nums">
                        {row.total_vehicles}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-slate-300 tabular-nums">
                        {row.density_score.toFixed(1)}%
                      </td>
                      <td className="py-3 px-3 text-right text-xs text-slate-400 whitespace-nowrap">
                        {row.analysis_engine}
                      </td>
                      <td className="py-3 px-3 text-right text-xs text-slate-400 tabular-nums whitespace-nowrap">
                        {formatRelativeTime(row.created_at)}
                      </td>
                      <td className="py-3 px-5 text-right">
                        <button
                          type="button"
                          disabled={deletingId === row.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDelete(row.id);
                          }}
                          aria-label={`Delete analysis ${row.id}`}
                          className="p-1.5 rounded-md text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
