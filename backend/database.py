import sqlite3
from pathlib import Path
from typing import Any, Dict, List

DB_PATH = Path(__file__).parent / "trafficmind_yolo.db"


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db() -> None:
    with get_connection() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS TrafficAnalysis (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                source_name TEXT NOT NULL,
                source_type TEXT NOT NULL,
                camera_location TEXT NOT NULL,
                total_vehicles INTEGER NOT NULL,
                cars INTEGER NOT NULL,
                buses INTEGER NOT NULL,
                trucks INTEGER NOT NULL,
                motorcycles INTEGER NOT NULL,
                bicycles INTEGER NOT NULL,
                density_score REAL NOT NULL,
                congestion_percentage REAL NOT NULL,
                congestion_level TEXT NOT NULL,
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
                vehicle_type TEXT NOT NULL,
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
                severity TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'open',
                detected_at TEXT NOT NULL,
                FOREIGN KEY (analysis_id) REFERENCES TrafficAnalysis(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS TrafficRecommendations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                analysis_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                action TEXT NOT NULL,
                rationale TEXT NOT NULL,
                priority TEXT NOT NULL,
                affected_road TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                created_at TEXT NOT NULL,
                FOREIGN KEY (analysis_id) REFERENCES TrafficAnalysis(id) ON DELETE CASCADE
            );
            """
        )


def rows_to_dicts(rows: List[sqlite3.Row]) -> List[Dict[str, Any]]:
    return [dict(r) for r in rows]
