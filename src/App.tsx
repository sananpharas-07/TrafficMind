import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Camera,
  Compass,
  Grid2x2,
  LayoutDashboard,
  Menu,
  Volume2,
  X,
} from 'lucide-react';
import AnalysisDetailDrawer from './components/AnalysisDetailDrawer';
import AudioAlertControls from './components/AudioAlertControls';
import AnalysisPage from './pages/AnalysisPage';
import AnalyticsPage from './pages/AnalyticsPage';
import DashboardPage from './pages/DashboardPage';
import IncidentsPage from './pages/IncidentsPage';
import LiveFeedsPage from './pages/LiveFeedsPage';
import RecommendationsPage from './pages/RecommendationsPage';
import {
  loadAudioAlertPreferences,
  playCriticalCongestionAlert,
  playIncidentAlert,
  saveAudioAlertPreferences,
  type AudioAlertPreferences,
} from './lib/audioAlerts';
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
  const [inspectedAnalysisId, setInspectedAnalysisId] = useState<number | null>(null);
  const [audioPrefs, setAudioPrefs] = useState<AudioAlertPreferences>(() =>
    loadAudioAlertPreferences()
  );
  const [activeAlertNotice, setActiveAlertNotice] = useState<{
    message: string;
    severity: 'critical' | 'incident';
    soundPlayed: boolean;
  } | null>(null);

  const audioPrefsRef = useRef<AudioAlertPreferences>(audioPrefs);
  const initializedAlertsRef = useRef(false);
  const seenAnalysisIdsRef = useRef<Set<number>>(new Set());
  const seenIncidentIdsRef = useRef<Set<number>>(new Set());
  const delayedToneRef = useRef<number | null>(null);

  audioPrefsRef.current = audioPrefs;

  const handleAudioPrefsChange = useCallback((next: AudioAlertPreferences) => {
    setAudioPrefs(next);
    saveAudioAlertPreferences(next);
  }, []);

  useEffect(() => {
    return () => {
      if (delayedToneRef.current !== null) {
        window.clearTimeout(delayedToneRef.current);
      }
    };
  }, []);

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

      if (!initializedAlertsRef.current) {
        historyRes.forEach((row) => seenAnalysisIdsRef.current.add(row.id));
        incRes.forEach((row) => seenIncidentIdsRef.current.add(row.id));
        initializedAlertsRef.current = true;
      } else {
        const newCriticalAnalyses = historyRes.filter(
          (row) =>
            !seenAnalysisIdsRef.current.has(row.id) &&
            row.congestion_level === 'Critical'
        );
        const newIncidents = incRes.filter(
          (row) => !seenIncidentIdsRef.current.has(row.id)
        );

        historyRes.forEach((row) => seenAnalysisIdsRef.current.add(row.id));
        incRes.forEach((row) => seenIncidentIdsRef.current.add(row.id));

        const prefs = audioPrefsRef.current;
        const shouldPlayCritical =
          newCriticalAnalyses.length > 0 && prefs.criticalCongestion;
        const shouldPlayIncident =
          newIncidents.length > 0 && prefs.newIncidents;

        let soundPlayed = false;
        if (shouldPlayCritical) {
          soundPlayed = playCriticalCongestionAlert() || soundPlayed;
        }
        if (shouldPlayIncident) {
          if (shouldPlayCritical) {
            if (delayedToneRef.current !== null) {
              window.clearTimeout(delayedToneRef.current);
            }
            delayedToneRef.current = window.setTimeout(() => {
              playIncidentAlert();
              delayedToneRef.current = null;
            }, 900);
            soundPlayed = true;
          } else {
            soundPlayed = playIncidentAlert() || soundPlayed;
          }
        }

        if (newCriticalAnalyses.length > 0 && newIncidents.length > 0) {
          setActiveAlertNotice({
            message: `Critical congestion detected (${newCriticalAnalyses[0].camera_location}) and ${newIncidents.length} new incident${newIncidents.length === 1 ? '' : 's'} logged.`,
            severity: 'critical',
            soundPlayed,
          });
        } else if (newCriticalAnalyses.length > 0) {
          setActiveAlertNotice({
            message: `Critical congestion warning at ${newCriticalAnalyses[0].camera_location} (${Math.round(newCriticalAnalyses[0].congestion_percentage)}%).`,
            severity: 'critical',
            soundPlayed,
          });
        } else if (newIncidents.length > 0) {
          setActiveAlertNotice({
            message: `${newIncidents.length} new incident${newIncidents.length === 1 ? '' : 's'} detected: ${newIncidents[0].category} at ${newIncidents[0].affected_road}.`,
            severity: 'incident',
            soundPlayed,
          });
        }
      }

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

        <AudioAlertControls
          preferences={audioPrefs}
          onChange={handleAudioPrefsChange}
        />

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
            <AudioAlertControls
              preferences={audioPrefs}
              onChange={handleAudioPrefsChange}
            />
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

          {activeAlertNotice && (
            <div
              role="alert"
              className={`mb-5 rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3 ${
                activeAlertNotice.severity === 'critical'
                  ? 'border-red-500/45 bg-red-500/10 text-red-100'
                  : 'border-amber-500/45 bg-amber-500/10 text-amber-100'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 ${
                    activeAlertNotice.severity === 'critical'
                      ? 'text-red-400'
                      : 'text-amber-400'
                  }`}
                />
                <span>{activeAlertNotice.message}</span>
                {activeAlertNotice.soundPlayed && (
                  <Volume2 className="w-3.5 h-3.5 opacity-80 shrink-0" aria-label="Audio alert played" />
                )}
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    navigate(
                      activeAlertNotice.severity === 'incident'
                        ? 'incidents'
                        : 'dashboard'
                    );
                    setActiveAlertNotice(null);
                  }}
                  className="font-semibold underline hover:text-white cursor-pointer"
                >
                  {activeAlertNotice.severity === 'incident'
                    ? 'View incidents'
                    : 'View dashboard'}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveAlertNotice(null)}
                  className="text-slate-300 hover:text-white cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {page === 'dashboard' && (
            <DashboardPage
              stats={stats}
              recentHistory={history}
              loading={loading}
              onNavigate={navigate}
              onInspectAnalysis={setInspectedAnalysisId}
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
            <IncidentsPage
              incidents={incidents}
              onRefresh={refreshAll}
              onInspectAnalysis={setInspectedAnalysisId}
            />
          )}

          {page === 'recommendations' && (
            <RecommendationsPage
              recommendations={recommendations}
              onRefresh={refreshAll}
              onInspectAnalysis={setInspectedAnalysisId}
            />
          )}

          {page === 'analytics' && (
            <AnalyticsPage
              stats={stats}
              history={history}
              incidents={incidents}
              onRefresh={refreshAll}
              onInspectAnalysis={setInspectedAnalysisId}
            />
          )}
        </main>
      </div>

      <AnalysisDetailDrawer
        analysisId={inspectedAnalysisId}
        onClose={() => setInspectedAnalysisId(null)}
        onDeleted={refreshAll}
      />
    </div>
  );
}
