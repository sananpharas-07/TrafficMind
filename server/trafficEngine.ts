import { GoogleGenAI } from '@google/genai';
import type {
  CongestionLevel,
  PriorityLevel,
  VehicleCounts,
  VehicleType,
} from '../src/types/traffic';

const ALLOWED_VEHICLES: VehicleType[] = ['car', 'bus', 'truck', 'motorcycle', 'bicycle'];

let cachedClient: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please verify your API key in Settings > Secrets.'
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

interface RawDetection {
  vehicle_type: string;
  confidence: number;
  bbox_ymin: number;
  bbox_xmin: number;
  bbox_ymax: number;
  bbox_xmax: number;
  is_stationary?: boolean;
}

interface RawIncident {
  category: string;
  description: string;
  evidence_note: string;
  confidence: number;
  suggested_response: string;
  severity: string;
}

interface RawVisionOutput {
  detections: RawDetection[];
  additional_counts?: {
    car?: number;
    bus?: number;
    truck?: number;
    motorcycle?: number;
    bicycle?: number;
  };
  scene_density_percent?: number;
  road_condition_observation?: string;
  incidents?: RawIncident[];
  summary?: string;
}

const VISION_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    detections: {
      type: 'array',
      description:
        'Visible individual vehicles detected in the foreground/midground with normalized 0-1000 bounding boxes [ymin, xmin, ymax, xmax]. Return up to 45 most clearly visible vehicles.',
      items: {
        type: 'object',
        properties: {
          vehicle_type: {
            type: 'string',
            enum: ['car', 'bus', 'truck', 'motorcycle', 'bicycle'],
          },
          confidence: {
            type: 'number',
            description: 'Estimated visual confidence between 0.35 and 0.99',
          },
          bbox_ymin: { type: 'number', description: 'Top coordinate 0-1000' },
          bbox_xmin: { type: 'number', description: 'Left coordinate 0-1000' },
          bbox_ymax: { type: 'number', description: 'Bottom coordinate 0-1000' },
          bbox_xmax: { type: 'number', description: 'Right coordinate 0-1000' },
          is_stationary: {
            type: 'boolean',
            description:
              'True only when visual evidence suggests the vehicle is stopped across lanes, hazard lights are on, or parked abnormally in active traffic.',
          },
        },
        required: [
          'vehicle_type',
          'confidence',
          'bbox_ymin',
          'bbox_xmin',
          'bbox_ymax',
          'bbox_xmax',
        ],
      },
    },
    additional_counts: {
      type: 'object',
      description:
        'Count of additional distant/tiny vehicles visible beyond the individual bounding boxes so total traffic volume is accurate.',
      properties: {
        car: { type: 'number' },
        bus: { type: 'number' },
        truck: { type: 'number' },
        motorcycle: { type: 'number' },
        bicycle: { type: 'number' },
      },
    },
    scene_density_percent: {
      type: 'number',
      description: 'Estimated visible road surface occupancy from 0 to 100.',
    },
    road_condition_observation: {
      type: 'string',
      description:
        'Concise factual description of road conditions (e.g., Clear Lanes, Slow Moving Queue, Partial Lane Blockage, Possible Collision Scene).',
    },
    incidents: {
      type: 'array',
      description:
        'Unusual road conditions supported by visible evidence. Use cautious language such as "Possible collision-like scene" or "Appears stationary" whenever uncertain. Leave empty if traffic appears normal.',
      items: {
        type: 'object',
        properties: {
          category: {
            type: 'string',
            description:
              'e.g., Possible Collision, Stopped Vehicle, Road Obstruction, Unusual Accumulation, Potential Blocked Lane',
          },
          description: { type: 'string' },
          evidence_note: {
            type: 'string',
            description: 'What visual clues exist and any uncertainty limits.',
          },
          confidence: { type: 'number', description: '0.25 to 0.95' },
          suggested_response: { type: 'string' },
          severity: {
            type: 'string',
            enum: ['Low', 'Medium', 'High', 'Critical'],
          },
        },
        required: [
          'category',
          'description',
          'evidence_note',
          'confidence',
          'suggested_response',
          'severity',
        ],
      },
    },
    summary: {
      type: 'string',
      description: '2-sentence objective summary of the visible traffic flow and conditions.',
    },
  },
  required: ['detections', 'scene_density_percent', 'road_condition_observation', 'summary'],
};

function clamp(num: number, min: number, max: number): number {
  if (!Number.isFinite(num)) return min;
  return Math.min(max, Math.max(min, num));
}

function normalizePriority(raw: string | undefined): PriorityLevel {
  if (raw === 'Low' || raw === 'Medium' || raw === 'High' || raw === 'Critical') {
    return raw;
  }
  return 'Medium';
}

export function classifyCongestion(
  counts: VehicleCounts,
  sceneOccupancyPercent: number,
  incidentCount: number,
  hasSevereIncident: boolean
): {
  totalVehicles: number;
  weightedLoad: number;
  densityScore: number;
  congestionPercentage: number;
  congestionLevel: CongestionLevel;
  trafficFlowStatus: string;
} {
  const totalVehicles =
    counts.car + counts.bus + counts.truck + counts.motorcycle + counts.bicycle;

  // Passenger Car Equivalent (PCE) weighting for realistic road density scoring
  const weightedLoad =
    counts.car * 1.0 +
    counts.bus * 2.5 +
    counts.truck * 2.2 +
    counts.motorcycle * 0.5 +
    counts.bicycle * 0.35;

  const pceScore = clamp((weightedLoad / 42) * 100, 0, 100);
  const densityScore =
    Math.round(clamp(sceneOccupancyPercent * 0.55 + pceScore * 0.45, 0, 100) * 10) / 10;

  // Combine density with minor incident impedance factor
  const incidentBoost = hasSevereIncident ? 14 : incidentCount > 0 ? 7 : 0;
  const congestionPercentage = Math.round(clamp(densityScore + incidentBoost, 0, 100));

  let congestionLevel: CongestionLevel = 'Low';
  let trafficFlowStatus = 'Free Flowing';

  if (congestionPercentage >= 78 || (hasSevereIncident && weightedLoad >= 18)) {
    congestionLevel = 'Critical';
    trafficFlowStatus = 'Severely Congested / Disrupted';
  } else if (congestionPercentage >= 55) {
    congestionLevel = 'Heavy';
    trafficFlowStatus = 'Slow Moving / Dense Queue';
  } else if (congestionPercentage >= 28) {
    congestionLevel = 'Moderate';
    trafficFlowStatus = 'Steady Flow';
  } else {
    congestionLevel = 'Low';
    trafficFlowStatus = 'Free Flowing';
  }

  return {
    totalVehicles,
    weightedLoad: Math.round(weightedLoad * 10) / 10,
    densityScore,
    congestionPercentage,
    congestionLevel,
    trafficFlowStatus,
  };
}

export function generateRecommendations(params: {
  counts: VehicleCounts;
  totalVehicles: number;
  congestionLevel: CongestionLevel;
  congestionPercentage: number;
  densityScore: number;
  cameraLocation: string;
  incidents: Array<{
    category: string;
    severity: PriorityLevel;
    confidence: number;
    suggested_response: string;
  }>;
}): Array<{
  title: string;
  action: string;
  rationale: string;
  priority: PriorityLevel;
  affected_road: string;
}> {
  const recs: Array<{
    title: string;
    action: string;
    rationale: string;
    priority: PriorityLevel;
    affected_road: string;
  }> = [];

  const { counts, totalVehicles, congestionLevel, congestionPercentage, densityScore, cameraLocation, incidents } =
    params;

  // Incident-driven recommendations first
  for (const inc of incidents) {
    const cat = inc.category.toLowerCase();
    if (cat.includes('collision') || cat.includes('accident')) {
      recs.push({
        title: 'Dispatch visual verification & emergency readiness',
        action: `Verify ${cameraLocation} via operator camera feed, activate upstream lane-closure signage, and stage response teams if obstruction is confirmed.`,
        rationale: `${inc.category} flagged with ${Math.round(inc.confidence * 100)}% visual confidence (unconfirmed pending human verification).`,
        priority: inc.severity === 'Critical' ? 'Critical' : 'High',
        affected_road: cameraLocation,
      });
    } else if (cat.includes('obstruction') || cat.includes('blocked') || cat.includes('stopped')) {
      recs.push({
        title: 'Inspect potential lane obstruction',
        action: `Inspect the affected lane at ${cameraLocation}, issue merge-left guidance via variable message signs, and prepare roadside assistance if vehicle remains stationary.`,
        rationale: `${inc.category} detected (${Math.round(inc.confidence * 100)}% confidence), reducing usable lane capacity.`,
        priority: inc.severity === 'Critical' ? 'Critical' : 'High',
        affected_road: cameraLocation,
      });
    } else if (cat.includes('accumulation')) {
      recs.push({
        title: 'Monitor unusual vehicle accumulation',
        action: `Increase observation cadence at ${cameraLocation} and evaluate downstream signal green-time extension to clear queuing.`,
        rationale: `Detected ${totalVehicles} vehicles with density index ${densityScore}% and localized accumulation pattern.`,
        priority: inc.severity === 'Low' ? 'Medium' : inc.severity,
        affected_road: cameraLocation,
      });
    } else {
      recs.push({
        title: `Review ${inc.category.toLowerCase()}`,
        action: inc.suggested_response,
        rationale: `Flagged with ${Math.round(inc.confidence * 100)}% visual confidence at ${cameraLocation}.`,
        priority: inc.severity,
        affected_road: cameraLocation,
      });
    }
  }

  // Rule-based congestion recommendations
  if (congestionLevel === 'Critical') {
    recs.push({
      title: 'Activate alternative routing & signal relief',
      action: `Divert approaching traffic away from ${cameraLocation} toward parallel arterial corridors and extend primary discharge green phase by 15–20 seconds.`,
      rationale: `Congestion reached ${congestionPercentage}% (Critical) with ${totalVehicles} detected vehicles and ${densityScore}% road density.`,
      priority: 'Critical',
      affected_road: cameraLocation,
    });
  } else if (congestionLevel === 'Heavy') {
    recs.push({
      title: 'Recommend alternative traffic routing',
      action: `Post congestion advisories upstream of ${cameraLocation} and rebalance signal splits to prioritize congested approaches.`,
      rationale: `Heavy congestion classified at ${congestionPercentage}% across ${totalVehicles} vehicles.`,
      priority: 'High',
      affected_road: cameraLocation,
    });
  } else if (congestionLevel === 'Moderate') {
    recs.push({
      title: 'Apply proactive traffic-flow adjustments',
      action: `Maintain coordinated green-wave timing along ${cameraLocation} and keep adjacent corridors ready if inflow increases over the next 15 minutes.`,
      rationale: `Moderate traffic density (${densityScore}%) with ${totalVehicles} vehicles currently moving steadily.`,
      priority: 'Medium',
      affected_road: cameraLocation,
    });
  } else if (incidents.length === 0) {
    recs.push({
      title: 'Maintain current traffic flow plan',
      action: `Keep default signal timing active at ${cameraLocation} and continue routine passive monitoring.`,
      rationale: `Low congestion (${congestionPercentage}%) with ${totalVehicles} vehicles and no unusual obstructions observed.`,
      priority: 'Low',
      affected_road: cameraLocation,
    });
  }

  // Heavy vehicle / vulnerable road user advisories
  const heavyCount = counts.bus + counts.truck;
  if (heavyCount >= 3 && densityScore >= 40) {
    recs.push({
      title: 'Adjust clearance intervals for heavy vehicles',
      action: `Extend all-red/amber clearance intervals slightly at ${cameraLocation} and favor right-lane transit priority to prevent spillback.`,
      rationale: `${heavyCount} buses and trucks detected (${counts.bus} buses, ${counts.truck} trucks), raising effective lane load.`,
      priority: congestionLevel === 'Critical' ? 'High' : 'Medium',
      affected_road: cameraLocation,
    });
  }

  if (counts.bicycle + counts.motorcycle >= 3) {
    recs.push({
      title: 'Protect vulnerable road-user lanes',
      action: `Verify bike/two-wheeler lane visibility at ${cameraLocation} and enforce clean turning phase separation during peak crossings.`,
      rationale: `${counts.bicycle} bicycles and ${counts.motorcycle} motorcycles detected alongside motorized traffic.`,
      priority: 'Medium',
      affected_road: cameraLocation,
    });
  }

  return recs;
}

export async function analyzeFramesWithGemini(params: {
  frames: Array<{ base64: string; mimeType: string; frameIndex: number }>;
  cameraLocation: string;
}): Promise<{
  counts: VehicleCounts;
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
  sceneDensityPercent: number;
  roadConditionStatus: string;
  summary: string;
  processingMs: number;
  engine: string;
}> {
  const ai = getAiClient();
  const started = Date.now();

  const systemInstruction = `You are a precision computer vision traffic analysis module.
Inspect the provided road traffic image(s) objectively and accurately.
Rules:
- Detect visible vehicles belonging strictly to: car, bus, truck, motorcycle, bicycle. (Count SUVs, vans, taxis, and sedans as car; delivery/cargo vans larger than pickups or box trucks/semis as truck; transit buses as bus.)
- Provide normalized bounding boxes [bbox_ymin, bbox_xmin, bbox_ymax, bbox_xmax] in 0..1000 coordinates that tightly wrap each clearly visible vehicle.
- Estimate additional distant vehicles in additional_counts only when genuinely visible in the frame (e.g., dense highway queue receding into distance).
- Carefully evaluate unusual road conditions (collision-like scenes, vehicles angled across lanes, hazard lights, stopped vehicles obstructing traffic, unusual queue accumulation, potential blocked sections).
- Never claim an incident is definitively confirmed when visual evidence comes from still images. Use cautious phrasing like "Possible collision-like scene" or "Appears stopped across right lane" and note visual limitations in evidence_note.
- If multiple sequential video frames are supplied, compare vehicle positions across frames to note stationary vehicles or persistent obstructions.`;

  const inputBlocks: Array<
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'text'; text: string }
  > = [];

  for (const frame of params.frames) {
    inputBlocks.push({
      type: 'image',
      mime_type: frame.mimeType,
      data: frame.base64,
    });
  }

  const promptText =
    params.frames.length > 1
      ? `Analyze these ${params.frames.length} sequential frames extracted from a traffic video clip at "${params.cameraLocation}". Provide bounding boxes for clearly visible vehicles in the primary representative frame (frame 0), count all visible vehicles accurately without double-counting the same vehicle across frames, estimate road occupancy density percentage, identify any stationary vehicles or unusual road conditions across the sequence, and summarize traffic flow.`
      : `Analyze this road traffic image from "${params.cameraLocation}". Detect all clearly visible vehicles with accurate 0-1000 bounding boxes, add any distant vehicles into additional_counts so total volume reflects the scene, estimate road occupancy density percentage, identify any unusual road conditions supported by visual evidence, and write a concise 2-sentence traffic summary.`;

  inputBlocks.push({ type: 'text', text: promptText });

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: inputBlocks,
    system_instruction: systemInstruction,
    generation_config: {
      thinking_level: 'minimal',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: VISION_RESPONSE_SCHEMA,
    },
    store: false,
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Computer vision model returned an empty response.');
  }

  let parsed: RawVisionOutput;
  try {
    parsed = JSON.parse(rawText) as RawVisionOutput;
  } catch {
    throw new Error('Failed to parse structured JSON detection output from vision model.');
  }

  const counts: VehicleCounts = {
    car: 0,
    bus: 0,
    truck: 0,
    motorcycle: 0,
    bicycle: 0,
  };

  const normalizedDetections: Array<{
    vehicle_type: VehicleType;
    confidence: number;
    bbox_ymin: number;
    bbox_xmin: number;
    bbox_ymax: number;
    bbox_xmax: number;
    frame_index: number;
    is_stationary: boolean;
  }> = [];

  for (const d of Array.isArray(parsed.detections) ? parsed.detections : []) {
    const vType = String(d.vehicle_type || '').toLowerCase() as VehicleType;
    if (!ALLOWED_VEHICLES.includes(vType)) continue;

    const ymin = clamp(Number(d.bbox_ymin), 0, 1000);
    const xmin = clamp(Number(d.bbox_xmin), 0, 1000);
    const ymax = clamp(Number(d.bbox_ymax), ymin + 5, 1000);
    const xmax = clamp(Number(d.bbox_xmax), xmin + 5, 1000);

    counts[vType] += 1;
    normalizedDetections.push({
      vehicle_type: vType,
      confidence: Math.round(clamp(Number(d.confidence ?? 0.72), 0.25, 0.99) * 100) / 100,
      bbox_ymin: ymin,
      bbox_xmin: xmin,
      bbox_ymax: ymax,
      bbox_xmax: xmax,
      frame_index: 0,
      is_stationary: Boolean(d.is_stationary),
    });
  }

  if (parsed.additional_counts) {
    for (const key of ALLOWED_VEHICLES) {
      const extra = Math.max(0, Math.floor(Number(parsed.additional_counts[key] ?? 0)));
      counts[key] += Math.min(extra, 150);
    }
  }

  const normalizedIncidents = (Array.isArray(parsed.incidents) ? parsed.incidents : []).map(
    (inc) => ({
      category: String(inc.category || 'Unusual Road Condition').slice(0, 80),
      description: String(inc.description || 'Potential anomaly detected in road scene.').slice(
        0,
        400
      ),
      evidence_note: String(
        inc.evidence_note ||
          'Derived from visual inspection of uploaded imagery; manual confirmation recommended.'
      ).slice(0, 300),
      confidence: Math.round(clamp(Number(inc.confidence ?? 0.6), 0.2, 0.95) * 100) / 100,
      affected_road: params.cameraLocation,
      suggested_response: String(
        inc.suggested_response || 'Inspect camera feed and monitor approach lanes.'
      ).slice(0, 300),
      severity: normalizePriority(inc.severity),
    })
  );

  const processingMs = Date.now() - started;

  return {
    counts,
    detections: normalizedDetections,
    incidents: normalizedIncidents,
    sceneDensityPercent: clamp(Number(parsed.scene_density_percent ?? 20), 0, 100),
    roadConditionStatus: String(parsed.road_condition_observation || 'Clear Roadway').slice(
      0,
      80
    ),
    summary: String(
      parsed.summary || 'Traffic analysis completed from submitted visual evidence.'
    ).slice(0, 600),
    processingMs,
    engine: 'Gemini Vision (Server CV)',
  };
}
