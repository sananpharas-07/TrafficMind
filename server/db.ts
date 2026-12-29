import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import type {
  CongestionLevel,
  DashboardStats,
  IncidentStatus,
  PriorityLevel,
  RecommendationStatus,
  TrafficAnalysisRecord,
  TrafficIncidentRecord,
  TrafficRecommendationRecord,
  VehicleCounts,
  VehicleDetectionRecord,
  VehicleType,
} from '../src/types/traffic';

const DB_PATH = path.resolve(process.cwd(), 'trafficmind.db');

export const db = new DatabaseSync(DB_PATH);

export function initDatabase(): void {
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS TrafficAnalysis (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_name TEXT NOT NULL,
      source_type TEXT NOT NULL CHECK(source_type IN ('image', 'video', 'camera', 'sample')),
      camera_location TEXT NOT NULL,
      total_vehicles INTEGER NOT NULL DEFAULT 0,
      cars INTEGER NOT NULL DEFAULT 0,
      buses INTEGER NOT NULL DEFAULT 0,
      trucks INTEGER NOT NULL DEFAULT 0,
      motorcycles INTEGER NOT NULL DEFAULT 0,
      bicycles INTEGER NOT NULL DEFAULT 0,
      density_score REAL NOT NULL DEFAULT 0,
      congestion_percentage REAL NOT NULL DEFAULT 0,
      congestion_level TEXT NOT NULL CHECK(congestion_level IN ('Low', 'Moderate', 'Heavy', 'Critical')),
      road_condition_status TEXT NOT NULL,
      traffic_flow_status TEXT NOT NULL,
      summary TEXT NOT NULL,
      frames_analyzed INTEGER NOT NULL DEFAULT 1,
      analysis_engine TEXT NOT NULL,
      is_demo_fallback INTEGER NOT NULL DEFAULT 0,
      processing_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS VehicleDetection (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      analysis_id INTEGER NOT NULL,
      vehicle_type TEXT NOT NULL CHECK(vehicle_type IN ('car', 'bus', 'truck', 'motorcycle', 'bicycle')),
      confidence REAL NOT NULL,
      bbox_ymin REAL NOT NULL,
      bbox_xmin REAL NOT NULL,
      bbox_ymax REAL NOT NULL,
      bbox_xmax REAL NOT NULL,
      frame_index INTEGER NOT NULL DEFAULT 0,
      is_stationary INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (analysis_id) REFERENCES TrafficAnalysis(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS TrafficIncidents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      analysis_id INTEGER NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      evidence_note TEXT NOT NULL,
      confidence REAL NOT NULL,
      affected_road TEXT NOT NULL,
      suggested_response TEXT NOT NULL,
      severity TEXT NOT NULL CHECK(severity IN ('Low', 'Medium', 'High', 'Critical')),
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'acknowledged', 'resolved')),
      operator_notes TEXT NOT NULL DEFAULT '',
      detected_at TEXT NOT NULL,
      FOREIGN KEY (analysis_id) REFERENCES TrafficAnalysis(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS TrafficRecommendations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      analysis_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      action TEXT NOT NULL,
      rationale TEXT NOT NULL,
      priority TEXT NOT NULL CHECK(priority IN ('Low', 'Medium', 'High', 'Critical')),
      affected_road TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'applied', 'dismissed')),
      created_at TEXT NOT NULL,
      FOREIGN KEY (analysis_id) REFERENCES TrafficAnalysis(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_detection_analysis ON VehicleDetection(analysis_id);
    CREATE INDEX IF NOT EXISTS idx_incident_analysis ON TrafficIncidents(analysis_id);
    CREATE INDEX IF NOT EXISTS idx_recommendation_analysis ON TrafficRecommendations(analysis_id);
  `);

  // Safe idempotent migration for pre-existing databases created before operator_notes
  const incCols = db
    .prepare('PRAGMA table_info(TrafficIncidents)')
    .all() as Array<{ name: string }>;
  if (!incCols.some((c) => c.name === 'operator_notes')) {
    db.exec("ALTER TABLE TrafficIncidents ADD COLUMN operator_notes TEXT NOT NULL DEFAULT '';");
  }
}

export interface SaveAnalysisInput {
  source_name: string;
  source_type: 'image' | 'video' | 'camera' | 'sample';
  camera_location: string;
  counts: VehicleCounts;
  total_vehicles: number;
  density_score: number;
  congestion_percentage: number;
  congestion_level: CongestionLevel;
  road_condition_status: string;
  traffic_flow_status: string;
  summary: string;
  frames_analyzed: number;
  analysis_engine: string;
  is_demo_fallback: boolean;
  processing_ms: number;
  detections: Array<{
    vehicle_type: VehicleType;
    confidence: number;
    bbox_ymin: number;
    bbox_xmin: number;
    bbox_ymax: number;
    bbox_xmax: number;
    frame_index: number;
    is_stationary: boolean;
  }>;
  incidents: Array<{
    category: string;
    description: string;
    evidence_note: string;
    confidence: number;
    affected_road: string;
    suggested_response: string;
    severity: PriorityLevel;
  }>;
  recommendations: Array<{
    title: string;
    action: string;
    rationale: string;
    priority: PriorityLevel;
    affected_road: string;
  }>;
}

export function saveAnalysisTransaction(input: SaveAnalysisInput): {
  analysis: TrafficAnalysisRecord;
  detections: VehicleDetectionRecord[];
  incidents: TrafficIncidentRecord[];
  recommendations: TrafficRecommendationRecord[];
} {
  const now = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    const insertAnalysis = db.prepare(`
      INSERT INTO TrafficAnalysis (
        source_name, source_type, camera_location, total_vehicles,
        cars, buses, trucks, motorcycles, bicycles,
        density_score, congestion_percentage, congestion_level,
        road_condition_status, traffic_flow_status, summary,
        frames_analyzed, analysis_engine, is_demo_fallback, processing_ms, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const analysisResult = insertAnalysis.run(
      input.source_name,
      input.source_type,
      input.camera_location,
      input.total_vehicles,
      input.counts.car,
      input.counts.bus,
      input.counts.truck,
      input.counts.motorcycle,
      input.counts.bicycle,
      input.density_score,
      input.congestion_percentage,
      input.congestion_level,
      input.road_condition_status,
      input.traffic_flow_status,
      input.summary,
      input.frames_analyzed,
      input.analysis_engine,
      input.is_demo_fallback ? 1 : 0,
      input.processing_ms,
      now
    );

    const analysisId = Number(analysisResult.lastInsertRowid);

    const insertDetection = db.prepare(`
      INSERT INTO VehicleDetection (
        analysis_id, vehicle_type, confidence,
        bbox_ymin, bbox_xmin, bbox_ymax, bbox_xmax,
        frame_index, is_stationary
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const det of input.detections) {
      insertDetection.run(
        analysisId,
        det.vehicle_type,
        det.confidence,
        det.bbox_ymin,
        det.bbox_xmin,
        det.bbox_ymax,
        det.bbox_xmax,
        det.frame_index,
        det.is_stationary ? 1 : 0
      );
    }

    const insertIncident = db.prepare(`
      INSERT INTO TrafficIncidents (
        analysis_id, category, description, evidence_note,
        confidence, affected_road, suggested_response, severity, status, detected_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
    `);

    for (const inc of input.incidents) {
      insertIncident.run(
        analysisId,
        inc.category,
        inc.description,
        inc.evidence_note,
        inc.confidence,
        inc.affected_road,
        inc.suggested_response,
        inc.severity,
        now
      );
    }

    const insertRec = db.prepare(`
      INSERT INTO TrafficRecommendations (
        analysis_id, title, action, rationale, priority, affected_road, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
    `);

    for (const rec of input.recommendations) {
      insertRec.run(
        analysisId,
        rec.title,
        rec.action,
        rec.rationale,
        rec.priority,
        rec.affected_road,
        now
      );
    }

    db.exec('COMMIT');

    const analysis = db
      .prepare('SELECT * FROM TrafficAnalysis WHERE id = ?')
      .get(analysisId) as unknown as TrafficAnalysisRecord;
    const detections = db
      .prepare('SELECT * FROM VehicleDetection WHERE analysis_id = ? ORDER BY id ASC')
      .all(analysisId) as unknown as VehicleDetectionRecord[];
    const incidents = db
      .prepare('SELECT * FROM TrafficIncidents WHERE analysis_id = ? ORDER BY id ASC')
      .all(analysisId) as unknown as TrafficIncidentRecord[];
    const recommendations = db
      .prepare('SELECT * FROM TrafficRecommendations WHERE analysis_id = ? ORDER BY id ASC')
      .all(analysisId) as unknown as TrafficRecommendationRecord[];

    return { analysis, detections, incidents, recommendations };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function getDashboardStats(): DashboardStats {
  const agg = db
    .prepare(`
      SELECT
        COUNT(*) AS total_analyses,
        COALESCE(SUM(total_vehicles), 0) AS total_vehicles_detected,
        COALESCE(AVG(total_vehicles), 0) AS average_vehicle_count,
        COALESCE(SUM(cars), 0) AS cars,
        COALESCE(SUM(buses), 0) AS buses,
        COALESCE(SUM(trucks), 0) AS trucks,
        COALESCE(SUM(motorcycles), 0) AS motorcycles,
        COALESCE(SUM(bicycles), 0) AS bicycles
      FROM TrafficAnalysis
    `)
    .get() as {
    total_analyses: number;
    total_vehicles_detected: number;
    average_vehicle_count: number;
    cars: number;
    buses: number;
    trucks: number;
    motorcycles: number;
    bicycles: number;
  };

  const latest = db
    .prepare('SELECT * FROM TrafficAnalysis ORDER BY id DESC LIMIT 1')
    .get() as unknown as TrafficAnalysisRecord | undefined;

  const incidentAgg = db
    .prepare(`
      SELECT
        COUNT(*) AS total_incidents,
        COALESCE(SUM(CASE WHEN status IN ('open', 'acknowledged') THEN 1 ELSE 0 END), 0) AS active_incidents
      FROM TrafficIncidents
    `)
    .get() as { total_incidents: number; active_incidents: number };

  const recAgg = db
    .prepare(`
      SELECT COUNT(*) AS open_recommendations
      FROM TrafficRecommendations
      WHERE status = 'pending'
    `)
    .get() as { open_recommendations: number };

  const congRows = db
    .prepare('SELECT congestion_level, COUNT(*) AS cnt FROM TrafficAnalysis GROUP BY congestion_level')
    .all() as Array<{ congestion_level: CongestionLevel; cnt: number }>;

  const congestionBreakdown: Record<CongestionLevel, number> = {
    Low: 0,
    Moderate: 0,
    Heavy: 0,
    Critical: 0,
  };
  for (const row of congRows) {
    if (row.congestion_level in congestionBreakdown) {
      congestionBreakdown[row.congestion_level] = Number(row.cnt);
    }
  }

  return {
    total_analyses: Number(agg.total_analyses ?? 0),
    total_vehicles_detected: Number(agg.total_vehicles_detected ?? 0),
    average_vehicle_count: Math.round(Number(agg.average_vehicle_count ?? 0) * 10) / 10,
    current_congestion_level: latest ? latest.congestion_level : 'No Data',
    current_congestion_percentage: latest ? Math.round(latest.congestion_percentage) : 0,
    current_density: latest ? Math.round(latest.density_score * 10) / 10 : 0,
    road_condition_status: latest ? latest.road_condition_status : 'Awaiting Analysis',
    traffic_flow_status: latest ? latest.traffic_flow_status : 'No Active Scan',
    active_incidents: Number(incidentAgg.active_incidents ?? 0),
    total_incidents: Number(incidentAgg.total_incidents ?? 0),
    open_recommendations: Number(recAgg.open_recommendations ?? 0),
    vehicle_distribution: {
      car: Number(agg.cars ?? 0),
      bus: Number(agg.buses ?? 0),
      truck: Number(agg.trucks ?? 0),
      motorcycle: Number(agg.motorcycles ?? 0),
      bicycle: Number(agg.bicycles ?? 0),
    },
    congestion_breakdown: congestionBreakdown,
    latest_analysis: latest ?? null,
    active_engine: process.env.GEMINI_API_KEY
      ? 'Gemini Vision (Server CV)'
      : 'Unconfigured (API Key Required)',
  };
}

export function getTrafficHistory(limit = 50): TrafficAnalysisRecord[] {
  const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 200);
  return db
    .prepare('SELECT * FROM TrafficAnalysis ORDER BY id DESC LIMIT ?')
    .all(safeLimit) as unknown as TrafficAnalysisRecord[];
}

export function getAnalysisDetail(id: number): {
  analysis: TrafficAnalysisRecord;
  detections: VehicleDetectionRecord[];
  incidents: TrafficIncidentRecord[];
  recommendations: TrafficRecommendationRecord[];
} | null {
  const analysis = db
    .prepare('SELECT * FROM TrafficAnalysis WHERE id = ?')
    .get(id) as unknown as TrafficAnalysisRecord | undefined;
  if (!analysis) return null;

  const detections = db
    .prepare('SELECT * FROM VehicleDetection WHERE analysis_id = ? ORDER BY id ASC')
    .all(id) as unknown as VehicleDetectionRecord[];
  const incidents = db
    .prepare('SELECT * FROM TrafficIncidents WHERE analysis_id = ? ORDER BY id ASC')
    .all(id) as unknown as TrafficIncidentRecord[];
  const recommendations = db
    .prepare('SELECT * FROM TrafficRecommendations WHERE analysis_id = ? ORDER BY id ASC')
    .all(id) as unknown as TrafficRecommendationRecord[];

  return { analysis, detections, incidents, recommendations };
}

export function deleteAnalysis(id: number): boolean {
  const result = db.prepare('DELETE FROM TrafficAnalysis WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}

export function getAllIncidents(statusFilter?: string): TrafficIncidentRecord[] {
  if (statusFilter && ['open', 'acknowledged', 'resolved'].includes(statusFilter)) {
    return db
      .prepare('SELECT * FROM TrafficIncidents WHERE status = ? ORDER BY id DESC')
      .all(statusFilter) as unknown as TrafficIncidentRecord[];
  }
  return db
    .prepare('SELECT * FROM TrafficIncidents ORDER BY id DESC')
    .all() as unknown as TrafficIncidentRecord[];
}

export function updateIncidentStatus(
  id: number,
  status: IncidentStatus
): TrafficIncidentRecord | null {
  const res = db
    .prepare('UPDATE TrafficIncidents SET status = ? WHERE id = ?')
    .run(status, id);
  if (Number(res.changes) === 0) return null;
  return db
    .prepare('SELECT * FROM TrafficIncidents WHERE id = ?')
    .get(id) as unknown as TrafficIncidentRecord;
}

export function updateIncidentDetails(
  id: number,
  patch: { status?: IncidentStatus; operator_notes?: string }
): TrafficIncidentRecord | null {
  const sets: string[] = [];
  const params: Array<string | number> = [];

  if (patch.status !== undefined) {
    sets.push('status = ?');
    params.push(patch.status);
  }
  if (patch.operator_notes !== undefined) {
    sets.push('operator_notes = ?');
    params.push(patch.operator_notes);
  }
  if (sets.length === 0) {
    return (
      (db
        .prepare('SELECT * FROM TrafficIncidents WHERE id = ?')
        .get(id) as unknown as TrafficIncidentRecord | undefined) ?? null
    );
  }

  params.push(id);
  const res = db
    .prepare(`UPDATE TrafficIncidents SET ${sets.join(', ')} WHERE id = ?`)
    .run(...params);
  if (Number(res.changes) === 0) return null;
  return db
    .prepare('SELECT * FROM TrafficIncidents WHERE id = ?')
    .get(id) as unknown as TrafficIncidentRecord;
}

export function getAllRecommendations(
  priorityFilter?: string,
  statusFilter?: string
): TrafficRecommendationRecord[] {
  const clauses: string[] = [];
  const params: string[] = [];

  if (priorityFilter && ['Low', 'Medium', 'High', 'Critical'].includes(priorityFilter)) {
    clauses.push('priority = ?');
    params.push(priorityFilter);
  }
  if (statusFilter && ['pending', 'applied', 'dismissed'].includes(statusFilter)) {
    clauses.push('status = ?');
    params.push(statusFilter);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  return db
    .prepare(`SELECT * FROM TrafficRecommendations ${whereSql} ORDER BY id DESC`)
    .all(...params) as unknown as TrafficRecommendationRecord[];
}

export function updateRecommendationStatus(
  id: number,
  status: RecommendationStatus
): TrafficRecommendationRecord | null {
  const res = db
    .prepare('UPDATE TrafficRecommendations SET status = ? WHERE id = ?')
    .run(status, id);
  if (Number(res.changes) === 0) return null;
  return db
    .prepare('SELECT * FROM TrafficRecommendations WHERE id = ?')
    .get(id) as unknown as TrafficRecommendationRecord;
}

export function getTotalRecordCount(): number {
  const row = db
    .prepare('SELECT COUNT(*) AS cnt FROM TrafficAnalysis')
    .get() as { cnt: number };
  return Number(row.cnt ?? 0);
}
