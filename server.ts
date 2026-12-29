import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import {
  deleteAnalysis,
  getAllIncidents,
  getAllRecommendations,
  getAnalysisDetail,
  getDashboardStats,
  getTotalRecordCount,
  getTrafficHistory,
  initDatabase,
  saveAnalysisTransaction,
  updateIncidentDetails,
  updateIncidentStatus,
  updateRecommendationStatus,
} from './server/db';
import {
  analyzeFramesWithGemini,
  classifyCongestion,
  generateRecommendations,
} from './server/trafficEngine';
import type {
  IncidentStatus,
  RecommendationStatus,
  SampleScene,
} from './src/types/traffic';

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

initDatabase();

// Safe sample traffic scene catalog referencing generated local assets
const ASSETS_IMAGES_DIR = path.resolve(process.cwd(), 'src', 'assets', 'images');

const SAMPLE_SCENES: Array<SampleScene & { filename: string }> = [
  {
    id: 'highway-heavy',
    title: 'Urban Expressway — Rush Hour Queue',
    camera_location: 'CAM-01 · I-95 North Expressway',
    description:
      'Six-lane urban highway showing dense multi-class traffic with cars, city bus, delivery trucks, and motorcycles.',
    filename: 'traffic_highway_heavy_1798522466788.jpg',
    image_url: '/src/assets/images/traffic_highway_heavy_1798522466788.jpg',
  },
  {
    id: 'intersection-moderate',
    title: 'City Junction — Multi-Modal Crossing',
    camera_location: 'CAM-04 · 4th Ave & Civic Plaza',
    description:
      'Four-way signalized intersection featuring cars, a transit bus, a delivery truck, motorcycles, and cyclists.',
    filename: 'traffic_intersection_moderate_1798522468323.jpg',
    image_url: '/src/assets/images/traffic_intersection_moderate_1798522468323.jpg',
  },
  {
    id: 'arterial-obstruction',
    title: 'Arterial Road — Blocked Right Lanes',
    camera_location: 'CAM-07 · Eastside Arterial Mile 4.2',
    description:
      'Roadside camera capturing a stationary van and angled sedan blocking two lanes with approaching traffic merging left.',
    filename: 'traffic_incident_obstruction_1798522468108.jpg',
    image_url: '/src/assets/images/traffic_incident_obstruction_1798522468108.jpg',
  },
];

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024; // 12 MB per upload

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 4,
  },
});

app.use(express.json({ limit: '24mb' }));

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
    dataUrl.trim()
  );
  if (!match) return null;
  const approxBytes = Math.floor((match[2].length * 3) / 4);
  if (approxBytes > MAX_UPLOAD_BYTES || approxBytes < 64) return null;
  return { mimeType: match[1], base64: match[2] };
}

function sanitizeText(value: unknown, fallback: string, maxLen = 100): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.trim().replace(/\s+/g, ' ');
  return cleaned.length > 0 ? cleaned.slice(0, maxLen) : fallback;
}

// 1. Health Endpoint
app.get('/api/health', (_req, res) => {
  try {
    const total = getTotalRecordCount();
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);
    res.json({
      status: geminiConfigured ? 'ok' : 'degraded',
      database: 'connected',
      engine: geminiConfigured
        ? 'Gemini Vision (Server CV)'
        : 'Unconfigured (GEMINI_API_KEY missing)',
      gemini_configured: geminiConfigured,
      python_yolo_available: false,
      total_records: total,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({
      status: 'degraded',
      database: 'error',
      engine: 'Unavailable',
      gemini_configured: false,
      python_yolo_available: false,
      total_records: 0,
      error: err instanceof Error ? err.message : 'Database health check failed',
      timestamp: new Date().toISOString(),
    });
  }
});

// 2. Sample Reference Traffic Scenes
app.get('/api/sample-scenes', (_req, res) => {
  const available = SAMPLE_SCENES.filter((scene) => {
    const resolved = path.resolve(ASSETS_IMAGES_DIR, scene.filename);
    return (
      resolved.startsWith(ASSETS_IMAGES_DIR + path.sep) && fs.existsSync(resolved)
    );
  }).map(({ filename: _omit, ...rest }) => rest);
  res.json({ scenes: available });
});

// 3. Analyze Image (multipart upload, JSON base64/camera capture, or sampleSceneId)
app.post('/api/analyze/image', upload.single('file'), async (req, res) => {
  try {
    let base64 = '';
    let mimeType = 'image/jpeg';
    let sourceName = 'uploaded_traffic_image.jpg';
    let sourceType: 'image' | 'camera' | 'sample' = 'image';
    let cameraLocation = sanitizeText(
      req.body?.camera_location,
      'CAM-01 · Primary Junction'
    );
    let previewUrl: string | undefined;

    if (req.file) {
      if (!ALLOWED_IMAGE_MIMES.has(req.file.mimetype)) {
        res.status(400).json({
          error: 'Invalid image format. Please upload a JPG, PNG, or WebP file.',
        });
        return;
      }
      base64 = req.file.buffer.toString('base64');
      mimeType = req.file.mimetype;
      sourceName = sanitizeText(req.file.originalname, 'traffic_upload.jpg', 120);
      sourceType = req.body?.source_type === 'camera' ? 'camera' : 'image';
    } else if (typeof req.body?.sample_scene_id === 'string') {
      const scene = SAMPLE_SCENES.find((s) => s.id === req.body.sample_scene_id);
      if (!scene) {
        res.status(404).json({ error: 'Requested sample scene was not found.' });
        return;
      }
      const resolved = path.resolve(ASSETS_IMAGES_DIR, scene.filename);
      if (!resolved.startsWith(ASSETS_IMAGES_DIR + path.sep) || !fs.existsSync(resolved)) {
        res.status(404).json({ error: 'Sample scene image file is unavailable.' });
        return;
      }
      const fileBuf = fs.readFileSync(resolved);
      base64 = fileBuf.toString('base64');
      mimeType = 'image/jpeg';
      sourceName = scene.title;
      sourceType = 'sample';
      cameraLocation = sanitizeText(req.body?.camera_location, scene.camera_location);
      previewUrl = scene.image_url;
    } else if (typeof req.body?.image_data === 'string') {
      const parsed = parseDataUrl(req.body.image_data);
      if (!parsed) {
        res.status(400).json({
          error: 'Invalid image data payload. Supported formats: JPG, PNG, WebP (max 12 MB).',
        });
        return;
      }
      base64 = parsed.base64;
      mimeType = parsed.mimeType;
      sourceName = sanitizeText(req.body?.source_name, 'camera_snapshot.jpg', 120);
      sourceType = req.body?.source_type === 'camera' ? 'camera' : 'image';
    } else {
      res.status(400).json({
        error: 'No image provided. Upload an image file, capture a camera frame, or choose a sample scene.',
      });
      return;
    }

    const vision = await analyzeFramesWithGemini({
      frames: [{ base64, mimeType, frameIndex: 0 }],
      cameraLocation,
    });

    const hasSevereIncident = vision.incidents.some(
      (i) => i.severity === 'Critical' || i.severity === 'High'
    );

    const metrics = classifyCongestion(
      vision.counts,
      vision.sceneDensityPercent,
      vision.incidents.length,
      hasSevereIncident
    );

    const recommendations = generateRecommendations({
      counts: vision.counts,
      totalVehicles: metrics.totalVehicles,
      congestionLevel: metrics.congestionLevel,
      congestionPercentage: metrics.congestionPercentage,
      densityScore: metrics.densityScore,
      cameraLocation,
      incidents: vision.incidents,
    });

    const saved = saveAnalysisTransaction({
      source_name: sourceName,
      source_type: sourceType,
      camera_location: cameraLocation,
      counts: vision.counts,
      total_vehicles: metrics.totalVehicles,
      density_score: metrics.densityScore,
      congestion_percentage: metrics.congestionPercentage,
      congestion_level: metrics.congestionLevel,
      road_condition_status: vision.roadConditionStatus,
      traffic_flow_status: metrics.trafficFlowStatus,
      summary: vision.summary,
      frames_analyzed: 1,
      analysis_engine: vision.engine,
      is_demo_fallback: false,
      processing_ms: vision.processingMs,
      detections: vision.detections,
      incidents: vision.incidents,
      recommendations,
    });

    res.status(201).json({
      ...saved,
      image_url: previewUrl,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unexpected error during image analysis.';
    const status = message.includes('GEMINI_API_KEY') ? 503 : 502;
    res.status(status).json({ error: message });
  }
});

// 4. Analyze Video (accepts extracted sequential frames as JSON data URLs or multipart frames)
app.post('/api/analyze/video', upload.array('frames', 4), async (req, res) => {
  try {
    const cameraLocation = sanitizeText(
      req.body?.camera_location,
      'CAM-02 · Highway Corridor'
    );
    const sourceName = sanitizeText(req.body?.source_name, 'traffic_clip.mp4', 120);

    const frames: Array<{ base64: string; mimeType: string; frameIndex: number }> = [];

    if (Array.isArray(req.files) && req.files.length > 0) {
      req.files.slice(0, 4).forEach((file, idx) => {
        if (ALLOWED_IMAGE_MIMES.has(file.mimetype)) {
          frames.push({
            base64: file.buffer.toString('base64'),
            mimeType: file.mimetype,
            frameIndex: idx,
          });
        }
      });
    } else if (Array.isArray(req.body?.frames)) {
      for (let i = 0; i < Math.min(req.body.frames.length, 4); i++) {
        const raw = req.body.frames[i];
        if (typeof raw !== 'string') continue;
        const parsed = parseDataUrl(raw);
        if (parsed) {
          frames.push({
            base64: parsed.base64,
            mimeType: parsed.mimeType,
            frameIndex: i,
          });
        }
      }
    }

    if (frames.length === 0) {
      res.status(400).json({
        error:
          'No valid video frames received. Ensure your video format is supported by the browser (MP4/WebM) so frames can be extracted for analysis.',
      });
      return;
    }

    const vision = await analyzeFramesWithGemini({ frames, cameraLocation });

    const hasSevereIncident = vision.incidents.some(
      (i) => i.severity === 'Critical' || i.severity === 'High'
    );

    const metrics = classifyCongestion(
      vision.counts,
      vision.sceneDensityPercent,
      vision.incidents.length,
      hasSevereIncident
    );

    const recommendations = generateRecommendations({
      counts: vision.counts,
      totalVehicles: metrics.totalVehicles,
      congestionLevel: metrics.congestionLevel,
      congestionPercentage: metrics.congestionPercentage,
      densityScore: metrics.densityScore,
      cameraLocation,
      incidents: vision.incidents,
    });

    const saved = saveAnalysisTransaction({
      source_name: sourceName,
      source_type: 'video',
      camera_location: cameraLocation,
      counts: vision.counts,
      total_vehicles: metrics.totalVehicles,
      density_score: metrics.densityScore,
      congestion_percentage: metrics.congestionPercentage,
      congestion_level: metrics.congestionLevel,
      road_condition_status: vision.roadConditionStatus,
      traffic_flow_status: metrics.trafficFlowStatus,
      summary: vision.summary,
      frames_analyzed: frames.length,
      analysis_engine: vision.engine,
      is_demo_fallback: false,
      processing_ms: vision.processingMs,
      detections: vision.detections,
      incidents: vision.incidents,
      recommendations,
    });

    res.status(201).json(saved);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unexpected error during video analysis.';
    const status = message.includes('GEMINI_API_KEY') ? 503 : 502;
    res.status(status).json({ error: message });
  }
});

// 5. Traffic Dashboard Stats
app.get('/api/traffic/stats', (_req, res) => {
  try {
    res.json(getDashboardStats());
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load traffic statistics.',
    });
  }
});

// 6. Traffic History & Record Management
app.get('/api/traffic/history', (req, res) => {
  try {
    const limit = Number(req.query.limit ?? 50);
    res.json({ history: getTrafficHistory(Number.isFinite(limit) ? limit : 50) });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load analysis history.',
    });
  }
});

app.get('/api/traffic/history/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid analysis ID.' });
    return;
  }
  const detail = getAnalysisDetail(id);
  if (!detail) {
    res.status(404).json({ error: 'Analysis record not found.' });
    return;
  }
  res.json(detail);
});

app.delete('/api/traffic/history/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid analysis ID.' });
    return;
  }
  const deleted = deleteAnalysis(id);
  if (!deleted) {
    res.status(404).json({ error: 'Analysis record not found.' });
    return;
  }
  res.json({ deleted: true, id });
});

// 7. Incidents
app.get('/api/incidents', (req, res) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    res.json({ incidents: getAllIncidents(status) });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load incidents.',
    });
  }
});

app.patch('/api/incidents/:id', (req, res) => {
  const id = Number(req.params.id);
  const rawStatus = req.body?.status;
  const rawNotes = req.body?.operator_notes;

  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid incident ID.' });
    return;
  }

  const patch: { status?: IncidentStatus; operator_notes?: string } = {};

  if (rawStatus !== undefined) {
    if (!['open', 'acknowledged', 'resolved'].includes(String(rawStatus))) {
      res.status(400).json({ error: 'Status must be open, acknowledged, or resolved.' });
      return;
    }
    patch.status = rawStatus as IncidentStatus;
  }

  if (rawNotes !== undefined) {
    if (typeof rawNotes !== 'string') {
      res.status(400).json({ error: 'Operator notes must be text.' });
      return;
    }
    patch.operator_notes = rawNotes.trim().slice(0, 600);
  }

  if (patch.status === undefined && patch.operator_notes === undefined) {
    res.status(400).json({ error: 'Provide status or operator_notes to update.' });
    return;
  }

  const updated =
    patch.operator_notes !== undefined
      ? updateIncidentDetails(id, patch)
      : updateIncidentStatus(id, patch.status!);

  if (!updated) {
    res.status(404).json({ error: 'Incident not found.' });
    return;
  }
  res.json({ incident: updated });
});

// 8. Recommendations
app.get('/api/recommendations', (req, res) => {
  try {
    const priority =
      typeof req.query.priority === 'string' ? req.query.priority : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    res.json({ recommendations: getAllRecommendations(priority, status) });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load recommendations.',
    });
  }
});

app.patch('/api/recommendations/:id', (req, res) => {
  const id = Number(req.params.id);
  const status = req.body?.status as RecommendationStatus;
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid recommendation ID.' });
    return;
  }
  if (!['pending', 'applied', 'dismissed'].includes(status)) {
    res.status(400).json({ error: 'Status must be pending, applied, or dismissed.' });
    return;
  }
  const updated = updateRecommendationStatus(id, status);
  if (!updated) {
    res.status(404).json({ error: 'Recommendation not found.' });
    return;
  }
  res.json({ recommendation: updated });
});

// Handle multer file size errors cleanly
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (err instanceof multer.MulterError) {
      res.status(400).json({
        error:
          err.code === 'LIMIT_FILE_SIZE'
            ? 'Uploaded file exceeds the 12 MB limit.'
            : `Upload error: ${err.message}`,
      });
      return;
    }
    next(err);
  }
);

async function startServer() {
  if (isProduction) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TrafficMind server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start TrafficMind server:', err);
  process.exit(1);
});
