import type {
  AnalysisDetailResponse,
  DashboardStats,
  HealthResponse,
  IncidentStatus,
  RecommendationStatus,
  SampleScene,
  TrafficAnalysisRecord,
  TrafficIncidentRecord,
  TrafficRecommendationRecord,
} from '../types/traffic';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      typeof data?.error === 'string'
        ? data.error
        : `Request failed (${res.status})`
    );
  }
  return data as T;
}

export function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/api/health');
}

export function fetchDashboardStats(): Promise<DashboardStats> {
  return requestJson<DashboardStats>('/api/traffic/stats');
}

export async function fetchSampleScenes(): Promise<SampleScene[]> {
  const res = await requestJson<{ scenes: SampleScene[] }>('/api/sample-scenes');
  return res.scenes;
}

export async function fetchTrafficHistory(limit = 50): Promise<TrafficAnalysisRecord[]> {
  const res = await requestJson<{ history: TrafficAnalysisRecord[] }>(
    `/api/traffic/history?limit=${limit}`
  );
  return res.history;
}

export function fetchAnalysisDetail(id: number): Promise<AnalysisDetailResponse> {
  return requestJson<AnalysisDetailResponse>(`/api/traffic/history/${id}`);
}

export function deleteTrafficAnalysis(id: number): Promise<{ deleted: boolean; id: number }> {
  return requestJson<{ deleted: boolean; id: number }>(`/api/traffic/history/${id}`, {
    method: 'DELETE',
  });
}

export async function fetchIncidents(status?: string): Promise<TrafficIncidentRecord[]> {
  const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
  const res = await requestJson<{ incidents: TrafficIncidentRecord[] }>(`/api/incidents${qs}`);
  return res.incidents;
}

export async function setIncidentStatus(
  id: number,
  status: IncidentStatus
): Promise<TrafficIncidentRecord> {
  const res = await requestJson<{ incident: TrafficIncidentRecord }>(`/api/incidents/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  return res.incident;
}

export async function saveIncidentNote(
  id: number,
  operatorNotes: string
): Promise<TrafficIncidentRecord> {
  const res = await requestJson<{ incident: TrafficIncidentRecord }>(`/api/incidents/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ operator_notes: operatorNotes }),
  });
  return res.incident;
}

export async function fetchRecommendations(
  priority?: string,
  status?: string
): Promise<TrafficRecommendationRecord[]> {
  const params = new URLSearchParams();
  if (priority && priority !== 'all') params.set('priority', priority);
  if (status && status !== 'all') params.set('status', status);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await requestJson<{ recommendations: TrafficRecommendationRecord[] }>(
    `/api/recommendations${qs}`
  );
  return res.recommendations;
}

export async function setRecommendationStatus(
  id: number,
  status: RecommendationStatus
): Promise<TrafficRecommendationRecord> {
  const res = await requestJson<{ recommendation: TrafficRecommendationRecord }>(
    `/api/recommendations/${id}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    }
  );
  return res.recommendation;
}

export function analyzeImageFile(
  file: File,
  cameraLocation: string
): Promise<AnalysisDetailResponse> {
  const form = new FormData();
  form.append('file', file);
  form.append('camera_location', cameraLocation);
  form.append('source_type', 'image');
  return requestJson<AnalysisDetailResponse>('/api/analyze/image', {
    method: 'POST',
    body: form,
  });
}

export function analyzeCameraSnapshot(
  imageDataUrl: string,
  cameraLocation: string,
  sourceName = 'Live Camera Capture'
): Promise<AnalysisDetailResponse> {
  return requestJson<AnalysisDetailResponse>('/api/analyze/image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      image_data: imageDataUrl,
      source_name: sourceName,
      source_type: 'camera',
      camera_location: cameraLocation,
    }),
  });
}

export function analyzeSampleScene(
  sampleSceneId: string,
  cameraLocation?: string
): Promise<AnalysisDetailResponse> {
  return requestJson<AnalysisDetailResponse>('/api/analyze/image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sample_scene_id: sampleSceneId,
      camera_location: cameraLocation,
    }),
  });
}

export function analyzeVideoFrames(
  frames: string[],
  sourceName: string,
  cameraLocation: string
): Promise<AnalysisDetailResponse> {
  return requestJson<AnalysisDetailResponse>('/api/analyze/video', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      frames,
      source_name: sourceName,
      camera_location: cameraLocation,
    }),
  });
}

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getCongestionColor(level: string): string {
  switch (level) {
    case 'Critical':
      return 'text-red-400';
    case 'Heavy':
      return 'text-amber-400';
    case 'Moderate':
      return 'text-sky-400';
    case 'Low':
      return 'text-emerald-400';
    default:
      return 'text-slate-400';
  }
}

export function getCongestionBarColor(level: string): string {
  switch (level) {
    case 'Critical':
      return 'bg-red-500';
    case 'Heavy':
      return 'bg-amber-500';
    case 'Moderate':
      return 'bg-sky-400';
    case 'Low':
      return 'bg-emerald-500';
    default:
      return 'bg-slate-600';
  }
}
