import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Camera,
  Compass,
  Grid2x2,
  LayoutDashboard,
  Menu,
  X,
} from 'lucide-react';
import AnalysisPage from './pages/AnalysisPage';
import AnalyticsPage from './pages/AnalyticsPage';
import DashboardPage from './pages/DashboardPage';
import IncidentsPage from './pages/IncidentsPage';
import LiveFeedsPage from './pages/LiveFeedsPage';
import RecommendationsPage from './pages/RecommendationsPage';
import {
  fetchDashboardStats,
  fetchHealth,
  fetchIncidents,
  fetchRecommendations,
  fetchSampleScenes,
  fetchTrafficHistory,
} from './lib/api';
import type {
  DashboardStats,
  HealthResponse,
  SampleScene,
  TrafficAnalysisRecord,
  TrafficIncidentRecord,
  TrafficRecommendationRecord,
} from './types/traffic';

type PageId =
  | 'dashboard'
  | 'live-feeds'
  | 'analysis'
  | 'incidents'
  | 'recommendations'
  | 'analytics';

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'live-feeds', label: 'Live Feeds', icon: Grid2x2 },
  { id: 'analysis', label: 'Traffic Analysis', icon: Camera },
  { id: 'incidents', label: 'Incidents', icon: AlertTriangle },
  { id: 'recommendations', label: 'Recommendations', icon: Compass },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
];

export default function App() {
  const [page, setPage] = useState<PageId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [history, setHistory] = useState<TrafficAnalysisRecord[]>([]);
  const [incidents, setIncidents] = useState<TrafficIncidentRecord[]>([]);
  const [recommendations, setRecommendations] = useState<TrafficRecommendationRecord[]>([]);
  const [sampleScenes, setSampleScenes] = useState<SampleScene[]>([]);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [statsRes, historyRes, incRes, recRes, scenesRes, healthRes] =
        await Promise.all([
          fetchDashboardStats(),
          fetchTrafficHistory(60),
          fetchIncidents(),
          fetchRecommendations(),
          fetchSampleScenes(),
          fetchHealth(),
        ]);
      setStats(statsRes);
      setHistory(historyRes);
      setIncidents(incRes);
      setRecommendations(recRes);
      setSampleScenes(scenesRes);
      setHealth(healthRes);
      setLoadError(null);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to connect to TrafficMind API server.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const navigate = (next: PageId) => {
    setPage(next);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openIncidentsCount = stats?.active_incidents ?? 0;

  return (
    <div className="min-h-screen bg-[#060d1f] text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-slate-800/80 bg-[#081126] sticky top-0 h-screen">
        <div className="px-6 py-6 border-b border-slate-800/70">
          <button
            type="button"
            onClick={() => navigate('dashboard')}
            className="text-left focus:outline-none cursor-pointer"
          >
            <span className="font-display text-xl font-bold tracking-tight text-white">
              Traffic<span className="text-cyan-400">Mind</span>
            </span>
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-sky-500/15 text-cyan-300'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/45'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4 shrink-0" />
                  {item.label}
                </span>
                {item.id === 'incidents' && openIncidentsCount > 0 && (
                  <span className="font-mono text-xs text-red-400 tabular-nums">
                    {openIncidentsCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="px-6 py-4 border-t border-slate-800/70 text-xs text-slate-400 space-y-1">
          <div className="text-slate-300 font-medium">
            {health?.database === 'connected' ? 'SQLite connected' : 'Database offline'}
          </div>
          <div className="truncate">
            {health?.engine ?? 'Checking analysis engine...'}
          </div>
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw] bg-[#081126] border-r border-slate-800 flex flex-col h-full">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <span className="font-display text-lg font-bold text-white">
                Traffic<span className="text-cyan-400">Mind</span>
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 rounded-md text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = page === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? 'bg-sky-500/15 text-cyan-300'
                        : 'text-slate-400 hover:text-white hover:bg-slate-800/45'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4 shrink-0" />
                      {item.label}
                    </span>
                    {item.id === 'incidents' && openIncidentsCount > 0 && (
                      <span className="font-mono text-xs text-red-400 tabular-nums">
                        {openIncidentsCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Mobile Top Bar */}
        <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between gap-4 px-4 py-3 bg-[#081126] border-b border-slate-800/80">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800/60 cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>

          <span className="font-display text-lg font-bold text-white whitespace-nowrap shrink-0">
            Traffic<span className="text-cyan-400">Mind</span>
          </span>

          <button
            type="button"
            onClick={() => navigate('analysis')}
            className="px-3 py-1.5 rounded-md bg-sky-500 text-[#050b18] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Analyze
          </button>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 lg:py-8 max-w-[1440px] w-full mx-auto">
          {loadError && (
            <div className="mb-5 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200 flex items-center justify-between gap-3">
              <span>{loadError}</span>
              <button
                type="button"
                onClick={refreshAll}
                className="text-xs font-semibold underline hover:text-white shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {page === 'dashboard' && (
            <DashboardPage
              stats={stats}
              recentHistory={history}
              loading={loading}
              onNavigate={navigate}
            />
          )}

          {page === 'live-feeds' && (
            <LiveFeedsPage onAnalysisComplete={refreshAll} />
          )}

          {page === 'analysis' && (
            <AnalysisPage
              sampleScenes={sampleScenes}
              onAnalysisComplete={refreshAll}
            />
          )}

          {page === 'incidents' && (
            <IncidentsPage incidents={incidents} onRefresh={refreshAll} />
          )}

          {page === 'recommendations' && (
            <RecommendationsPage
              recommendations={recommendations}
              onRefresh={refreshAll}
            />
          )}

          {page === 'analytics' && (
            <AnalyticsPage
              stats={stats}
              history={history}
              incidents={incidents}
              onRefresh={refreshAll}
            />
          )}
        </main>
      </div>
    </div>
  );
}
