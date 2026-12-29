export type VehicleType = 'car' | 'bus' | 'truck' | 'motorcycle' | 'bicycle';

export type CongestionLevel = 'Low' | 'Moderate' | 'Heavy' | 'Critical';

export type PriorityLevel = 'Low' | 'Medium' | 'High' | 'Critical';

export type IncidentStatus = 'open' | 'acknowledged' | 'resolved';

export type RecommendationStatus = 'pending' | 'applied' | 'dismissed';

export type AnalysisSourceType = 'image' | 'video' | 'camera' | 'sample';

export interface VehicleDetectionRecord {
  id: number;
  analysis_id: number;
  vehicle_type: VehicleType;
  confidence: number;
  bbox_ymin: number; // normalized 0..1000
  bbox_xmin: number;
  bbox_ymax: number;
  bbox_xmax: number;
  frame_index: number;
  is_stationary: number; // 0 or 1
}

export interface TrafficIncidentRecord {
  id: number;
  analysis_id: number;
  category: string;
  description: string;
  evidence_note: string;
  confidence: number;
  affected_road: string;
  suggested_response: string;
  severity: PriorityLevel;
  status: IncidentStatus;
  operator_notes?: string;
  detected_at: string;
}

export interface TrafficRecommendationRecord {
  id: number;
  analysis_id: number;
  title: string;
  action: string;
  rationale: string;
  priority: PriorityLevel;
  affected_road: string;
  status: RecommendationStatus;
  created_at: string;
}

export interface VehicleCounts {
  car: number;
  bus: number;
  truck: number;
  motorcycle: number;
  bicycle: number;
}

export interface TrafficAnalysisRecord {
  id: number;
  source_name: string;
  source_type: AnalysisSourceType;
  camera_location: string;
  total_vehicles: number;
  cars: number;
  buses: number;
  trucks: number;
  motorcycles: number;
  bicycles: number;
  density_score: number; // 0..100
  congestion_percentage: number; // 0..100
  congestion_level: CongestionLevel;
  road_condition_status: string;
  traffic_flow_status: string;
  summary: string;
  frames_analyzed: number;
  analysis_engine: string;
  is_demo_fallback: number;
  processing_ms: number;
  created_at: string;
}

export interface AnalysisDetailResponse {
  analysis: TrafficAnalysisRecord;
  detections: VehicleDetectionRecord[];
  incidents: TrafficIncidentRecord[];
  recommendations: TrafficRecommendationRecord[];
  image_url?: string;
}

export interface DashboardStats {
  total_analyses: number;
  total_vehicles_detected: number;
  average_vehicle_count: number;
  current_congestion_level: CongestionLevel | 'No Data';
  current_congestion_percentage: number;
  current_density: number;
  road_condition_status: string;
  traffic_flow_status: string;
  active_incidents: number;
  total_incidents: number;
  open_recommendations: number;
  vehicle_distribution: VehicleCounts;
  congestion_breakdown: Record<CongestionLevel, number>;
  latest_analysis: TrafficAnalysisRecord | null;
  active_engine: string;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  database: 'connected' | 'error';
  engine: string;
  gemini_configured: boolean;
  python_yolo_available: boolean;
  total_records: number;
  timestamp: string;
}

export interface SampleScene {
  id: string;
  title: string;
  camera_location: string;
  description: string;
  image_url: string;
}
