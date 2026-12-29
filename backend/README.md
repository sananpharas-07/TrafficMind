# TrafficMind — Companion Python FastAPI + YOLOv8 Backend

The live hosted preview in this workspace runs on **Node.js + Express + built-in SQLite (`node:sqlite`)** with server-side Gemini Vision (`server.ts`).

This `/backend` directory provides the complete **Python FastAPI + OpenCV + Ultralytics YOLOv8 + SQLite** companion server implementing the identical database tables (`TrafficAnalysis`, `VehicleDetection`, `TrafficIncidents`, `TrafficRecommendations`) and REST endpoints for local or GPU deployments.

## Run Locally

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

## Optional Environment Variables

- `YOLO_MODEL_PATH` (default: `yolov8n.pt`) — path or weight name downloaded by Ultralytics.
- `ALLOWED_ORIGINS` (default: `http://localhost:3000`) — comma-separated CORS origins.

## REST Endpoints

- `GET /api/health`
- `POST /api/analyze/image`
- `POST /api/analyze/video`
- `GET /api/traffic/stats`
- `GET /api/traffic/history`
- `GET /api/incidents`
- `GET /api/recommendations`
