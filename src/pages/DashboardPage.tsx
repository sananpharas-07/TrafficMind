import { ArrowRight, Camera, CheckCircle2, AlertTriangle } from 'lucide-react';
import TrafficTwin3D from '../components/TrafficTwin3D';
import TiltCard from '../components/TiltCard';
import PeakHourHeatmap from '../components/PeakHourHeatmap';
import {
  formatRelativeTime,
  getCongestionBarColor,
  getCongestionColor,
} from '../lib/api';
import type { DashboardStats, TrafficAnalysisRecord } from '../types/traffic';

interface DashboardPageProps {
  stats: DashboardStats | null;
  recentHistory: TrafficAnalysisRecord[];
  loading: boolean;
  onNavigate: (
    page:
      | 'dashboard'
      | 'live-feeds'
      | 'analysis'
      | 'incidents'
      | 'recommendations'
      | 'analytics'
  ) => void;
  onInspectAnalysis: (analysisId: number) => void;
}

export default function DashboardPage({
  stats,
  recentHistory,
  loading,
  onNavigate,
  onInspectAnalysis,
}: DashboardPageProps) {
  const hasData = (stats?.total_analyses ?? 0) > 0;
  const twinState = {
    congestionLevel: stats?.current_congestion_level ?? 'No Data',
    congestionPercentage: stats?.current_congestion_percentage ?? 0,
    vehicleDistribution: stats?.vehicle_distribution ?? {
      car: 0,
      bus: 0,
      truck: 0,
      motorcycle: 0,
      bicycle: 0,
    },
    activeIncidents: stats?.active_incidents ?? 0,
  };

  return (
    <div className="space-y-6 page-enter">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            Traffic Operations Overview
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            {hasData
              ? `${stats?.total_analyses} stored scan${stats?.total_analyses === 1 ? '' : 's'} · ${stats?.active_engine}`
              : 'Interactive 3D intersection twin synced to live SQLite detection records'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('analysis')}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-[#050b18] text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Camera className="w-4 h-4" />
          Analyze traffic
        </button>
      </div>

      {/* Primary Focal Anchor: 3D Intersection Digital Twin */}
      <TrafficTwin3D state={twinState} />

      {/* Full-width KPI Grid (Dynamic Database Values Only) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <TiltCard className="rounded-xl border border-slate-700/40 bg-[#0b152b] p-5">
          <div className="text-xs font-medium text-slate-400">Total vehicles detected</div>
          <div className="mt-2 font-display text-3xl font-semibold text-white tabular-nums">
            {loading ? '—' : stats?.total_vehicles_detected ?? 0}
          </div>
          <div className="mt-2 text-xs text-slate-400 tabular-nums">
            {hasData
              ? `Avg ${stats?.average_vehicle_count ?? 0} per scan`
              : 'No scans recorded yet'}
          </div>
        </TiltCard>

        <TiltCard className="rounded-xl border border-slate-700/40 bg-[#0b152b] p-5">
          <div className="text-xs font-medium text-slate-400">Current congestion level</div>
          <div
            className={`mt-2 font-display text-3xl font-semibold tabular-nums ${getCongestionColor(
              stats?.current_congestion_level ?? 'No Data'
            )}`}
          >
            {loading ? '—' : stats?.current_congestion_level ?? 'No Data'}
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${getCongestionBarColor(
                stats?.current_congestion_level ?? 'No Data'
              )}`}
              style={{ width: `${stats?.current_congestion_percentage ?? 0}%` }}
            />
          </div>
          <div className="mt-1.5 text-xs text-slate-400 tabular-nums">
            {hasData
              ? `${stats?.current_congestion_percentage ?? 0}% congestion · ${stats?.current_density ?? 0}% density`
              : 'Density computed on upload'}
          </div>
        </TiltCard>

        <TiltCard className="rounded-xl border border-slate-700/40 bg-[#0b152b] p-5">
          <div className="text-xs font-medium text-slate-400">Road condition & flow</div>
          <div className="mt-2 font-display text-xl font-semibold text-white leading-snug">
            {loading ? '—' : stats?.road_condition_status ?? 'Awaiting Analysis'}
          </div>
          <div className="mt-2 text-xs text-cyan-300">
            {stats?.traffic_flow_status ?? 'No Active Scan'}
          </div>
        </TiltCard>

        <TiltCard className="rounded-xl border border-slate-700/40 bg-[#0b152b] p-5">
          <div className="text-xs font-medium text-slate-400">Detected incidents</div>
          <div className="mt-2 flex items-baseline gap-2.5">
            <span
              className={`font-display text-3xl font-semibold tabular-nums ${
                (stats?.active_incidents ?? 0) > 0 ? 'text-red-400' : 'text-white'
              }`}
            >
              {loading ? '—' : stats?.active_incidents ?? 0}
            </span>
            <span className="text-xs text-slate-400 tabular-nums">
              open / {stats?.total_incidents ?? 0} total
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('incidents')}
            className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-cyan-300 transition-colors cursor-pointer"
          >
            View incidents
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </TiltCard>
      </div>

      {/* Latest Analysis Summary & Recent Records */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 card-elevate rounded-xl border border-slate-700/40 bg-[#0b152b] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
            <h2 className="font-display text-base font-semibold text-white">
              Recent traffic analyses
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="text-xs font-medium text-sky-400 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open analytics
            </button>
          </div>

          {recentHistory.length === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-sm font-medium text-slate-200">
                No traffic analyses saved in SQLite yet
              </p>
              <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                Upload a road image, analyze a video clip, use your camera, or run a sample surveillance scene to populate live dashboard metrics.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('analysis')}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-sky-500/50 text-sky-300 hover:bg-sky-500/10 text-xs font-semibold transition-colors cursor-pointer"
              >
                Run first analysis
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-slate-400 border-b border-slate-800/80">
                    <th className="py-2.5 px-5 font-medium">Location</th>
                    <th className="py-2.5 px-3 font-medium">Congestion</th>
                    <th className="py-2.5 px-3 font-medium text-right">Vehicles</th>
                    <th className="py-2.5 px-3 font-medium text-right">Density</th>
                    <th className="py-2.5 px-5 font-medium text-right">Recorded</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {recentHistory.slice(0, 6).map((row) => (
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
                        <div className="font-medium text-slate-100 truncate max-w-[230px]">
                          {row.camera_location}
                        </div>
                        <div className="text-xs text-slate-500 truncate max-w-[230px]">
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
                      <td className="py-3 px-5 text-right text-xs text-slate-400 tabular-nums whitespace-nowrap">
                        {formatRelativeTime(row.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card-elevate rounded-xl border border-slate-700/40 bg-[#0b152b] p-5 flex flex-col justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Vehicle class distribution
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Cumulative detections across stored analyses
            </p>

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              {(
                [
                  { label: 'Cars', value: stats?.vehicle_distribution.car ?? 0, color: 'bg-sky-400' },
                  { label: 'Trucks', value: stats?.vehicle_distribution.truck ?? 0, color: 'bg-amber-400' },
                  { label: 'Buses', value: stats?.vehicle_distribution.bus ?? 0, color: 'bg-cyan-400' },
                  {
                    label: 'Motorcycles',
                    value: stats?.vehicle_distribution.motorcycle ?? 0,
                    color: 'bg-violet-400',
                  },
                  {
                    label: 'Bicycles',
                    value: stats?.vehicle_distribution.bicycle ?? 0,
                    color: 'bg-emerald-400',
                  },
                ] as const
              ).map((item) => {
                const max = Math.max(1, stats?.total_vehicles_detected ?? 1);
                const pct = hasData ? Math.round((item.value / max) * 100) : 0;
                return (
                  <div
                    key={item.label}
                    className="rounded-lg bg-[#060d1f] border border-slate-800/80 px-3 py-2.5"
                  >
                    <div className="flex items-center justify-between gap-1 text-[11px] text-slate-400">
                      <span className="truncate">{item.label}</span>
                      <span className="font-mono tabular-nums text-slate-500">{pct}%</span>
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold leading-tight text-white tabular-nums">
                      {item.value}
                    </div>
                    <div className="mt-2 h-1 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full ${item.color} transition-all duration-300`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}

              <div className="rounded-lg bg-[#060d1f] border border-slate-800/80 px-3 py-2.5 flex flex-col justify-between">
                <div className="text-[11px] text-slate-400">Total detected</div>
                <div className="mt-1 font-mono text-lg font-semibold leading-tight text-cyan-300 tabular-nums">
                  {loading ? '—' : stats?.total_vehicles_detected ?? 0}
                </div>
                <div className="mt-2 text-[10px] text-slate-500 tabular-nums">
                  {stats?.total_analyses ?? 0} scan{(stats?.total_analyses ?? 0) === 1 ? '' : 's'}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-slate-800 flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-300">
              {(stats?.active_incidents ?? 0) > 0 ? (
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              )}
              {stats?.open_recommendations ?? 0} pending action
              {(stats?.open_recommendations ?? 0) === 1 ? '' : 's'}
            </span>
            <button
              type="button"
              onClick={() => onNavigate('recommendations')}
              className="font-medium text-sky-400 hover:text-cyan-300 transition-colors cursor-pointer"
            >
              Review
            </button>
          </div>
        </div>
      </div>

      {/* Peak-Hour Traffic Density Heatmap Preview */}
      <PeakHourHeatmap history={recentHistory} compact />
    </div>
  );
}
