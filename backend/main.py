from datetime import datetime, timezone
import os
import tempfile
from typing import Optional

import cv2
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from cv_engine import TrafficCVEngine, classify_congestion, generate_recommendations
from database import get_connection, init_db, rows_to_dicts

app = FastAPI(title="TrafficMind FastAPI Backend", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

init_db()
cv_engine = TrafficCVEngine()


class StatusUpdate(BaseModel):
    status: str


@app.get("/api/health")
def health():
    with get_connection() as conn:
        count = conn.execute("SELECT COUNT(*) FROM TrafficAnalysis").fetchone()[0]
    return {
        "status": "ok" if cv_engine.available else "degraded",
        "database": "connected",
        "engine": "YOLOv8 + OpenCV (FastAPI)" if cv_engine.available else "YOLO unavailable",
        "python_yolo_available": cv_engine.available,
        "total_records": count,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.post("/api/analyze/image")
async def analyze_image(
    file: UploadFile = File(...),
    camera_location: str = Form("CAM-01 · Primary Junction"),
):
    if file.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(status_code=400, detail="Unsupported image format.")
    raw = await file.read()
    try:
        counts, detections, occupancy_pct, elapsed_ms = cv_engine.analyze_image_bytes(raw)
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    metrics = classify_congestion(counts, occupancy_pct)
    recs = generate_recommendations(
        counts,
        metrics["total_vehicles"],
        metrics["congestion_level"],
        metrics["congestion_percentage"],
        camera_location,
    )
    now = datetime.now(timezone.utc).isoformat()
    summary = (
        f"Detected {metrics['total_vehicles']} vehicles at {camera_location}. "
        f"Congestion classified as {metrics['congestion_level']} ({metrics['congestion_percentage']}%)."
    )

    with get_connection() as conn:
        cur = conn.execute(
            """
            INSERT INTO TrafficAnalysis (
                source_name, source_type, camera_location, total_vehicles,
                cars, buses, trucks, motorcycles, bicycles,
                density_score, congestion_percentage, congestion_level,
                road_condition_status, traffic_flow_status, summary,
                frames_analyzed, analysis_engine, is_demo_fallback, processing_ms, created_at
            ) VALUES (?, 'image', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'YOLOv8 + OpenCV', 0, ?, ?)
            """,
            (
                file.filename or "upload.jpg",
                camera_location,
                metrics["total_vehicles"],
                counts["car"],
                counts["bus"],
                counts["truck"],
                counts["motorcycle"],
                counts["bicycle"],
                metrics["density_score"],
                metrics["congestion_percentage"],
                metrics["congestion_level"],
                "Clear Roadway" if metrics["congestion_level"] in {"Low", "Moderate"} else "Heavy Queue",
                metrics["traffic_flow_status"],
                summary,
                elapsed_ms,
                now,
            ),
        )
        analysis_id = cur.lastrowid

        for d in detections:
            conn.execute(
                """
                INSERT INTO VehicleDetection (
                    analysis_id, vehicle_type, confidence,
                    bbox_ymin, bbox_xmin, bbox_ymax, bbox_xmax,
                    frame_index, is_stationary
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    analysis_id,
                    d["vehicle_type"],
                    d["confidence"],
                    d["bbox_ymin"],
                    d["bbox_xmin"],
                    d["bbox_ymax"],
                    d["bbox_xmax"],
                    d["frame_index"],
                    d["is_stationary"],
                ),
            )

        for r in recs:
            conn.execute(
                """
                INSERT INTO TrafficRecommendations (
                    analysis_id, title, action, rationale, priority, affected_road, status, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
                """,
                (
                    analysis_id,
                    r["title"],
                    r["action"],
                    r["rationale"],
                    r["priority"],
                    r["affected_road"],
                    now,
                ),
            )

        analysis = dict(
            conn.execute("SELECT * FROM TrafficAnalysis WHERE id = ?", (analysis_id,)).fetchone()
        )
        det_rows = rows_to_dicts(
            conn.execute("SELECT * FROM VehicleDetection WHERE analysis_id = ?", (analysis_id,)).fetchall()
        )
        rec_rows = rows_to_dicts(
            conn.execute("SELECT * FROM TrafficRecommendations WHERE analysis_id = ?", (analysis_id,)).fetchall()
        )

    return {"analysis": analysis, "detections": det_rows, "incidents": [], "recommendations": rec_rows}


@app.post("/api/analyze/video")
async def analyze_video(
    file: UploadFile = File(...),
    camera_location: str = Form("CAM-02 · Highway Corridor"),
):
    if not (file.content_type or "").startswith("video/"):
        raise HTTPException(status_code=400, detail="Unsupported video format.")
    raw = await file.read()
    with tempfile.NamedTemporaryFile(suffix=".mp4", delete=False) as tmp:
        tmp.write(raw)
        tmp_path = tmp.name

    try:
        cap = cv2.VideoCapture(tmp_path)
        ok, frame = cap.read()
        cap.release()
        if not ok or frame is None:
            raise HTTPException(status_code=400, detail="Unable to read video frames.")
        encoded_ok, buf = cv2.imencode(".jpg", frame)
        if not encoded_ok:
            raise HTTPException(status_code=500, detail="Failed to encode sampled frame.")
        counts, detections, occupancy_pct, elapsed_ms = cv_engine.analyze_image_bytes(buf.tobytes())
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    finally:
        if os.path.exists(tmp_path):
            os.unlink(tmp_path)

    metrics = classify_congestion(counts, occupancy_pct)
    return {"counts": counts, "metrics": metrics, "detections": detections, "processing_ms": elapsed_ms, "camera_location": camera_location}


@app.get("/api/traffic/stats")
def traffic_stats():
    with get_connection() as conn:
        agg = dict(
            conn.execute(
                """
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
                """
            ).fetchone()
        )
        latest = conn.execute("SELECT * FROM TrafficAnalysis ORDER BY id DESC LIMIT 1").fetchone()
    return {"stats": agg, "latest_analysis": dict(latest) if latest else None}


@app.get("/api/traffic/history")
def traffic_history(limit: int = Query(50, ge=1, le=200)):
    with get_connection() as conn:
        rows = conn.execute("SELECT * FROM TrafficAnalysis ORDER BY id DESC LIMIT ?", (limit,)).fetchall()
    return {"history": rows_to_dicts(rows)}


@app.get("/api/incidents")
def incidents(status: Optional[str] = None):
    with get_connection() as conn:
        if status in {"open", "acknowledged", "resolved"}:
            rows = conn.execute("SELECT * FROM TrafficIncidents WHERE status = ? ORDER BY id DESC", (status,)).fetchall()
        else:
            rows = conn.execute("SELECT * FROM TrafficIncidents ORDER BY id DESC").fetchall()
    return {"incidents": rows_to_dicts(rows)}


@app.get("/api/recommendations")
def recommendations(priority: Optional[str] = None, status: Optional[str] = None):
    clauses, params = [], []
    if priority in {"Low", "Medium", "High", "Critical"}:
        clauses.append("priority = ?")
        params.append(priority)
    if status in {"pending", "applied", "dismissed"}:
        clauses.append("status = ?")
        params.append(status)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with get_connection() as conn:
        rows = conn.execute(f"SELECT * FROM TrafficRecommendations {where} ORDER BY id DESC", params).fetchall()
    return {"recommendations": rows_to_dicts(rows)}
