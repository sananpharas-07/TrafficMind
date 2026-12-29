import os
import time
from typing import Any, Dict, List, Tuple

import cv2
import numpy as np

# COCO vehicle class IDs mapped to TrafficMind classes
COCO_VEHICLE_MAP = {
    1: "bicycle",
    2: "car",
    3: "motorcycle",
    5: "bus",
    7: "truck",
}

MODEL_PATH = os.getenv("YOLO_MODEL_PATH", "yolov8n.pt")


class TrafficCVEngine:
    """OpenCV + Ultralytics YOLO computer vision detector."""

    def __init__(self) -> None:
        self.model = None
        self.available = False
        self.error = None
        try:
            from ultralytics import YOLO  # type: ignore

            self.model = YOLO(MODEL_PATH)
            self.available = True
        except Exception as exc:  # pragma: no cover
            self.error = str(exc)

    def analyze_image_bytes(
        self, image_bytes: bytes, conf_threshold: float = 0.25
    ) -> Tuple[Dict[str, int], List[Dict[str, Any]], float, int]:
        if not self.available or self.model is None:
            raise RuntimeError(
                f"YOLO model unavailable ({self.error or 'install ultralytics & opencv-python-headless'})."
            )

        started = time.time()
        arr = np.frombuffer(image_bytes, dtype=np.uint8)
        frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if frame is None:
            raise ValueError("Unable to decode uploaded image.")

        h, w = frame.shape[:2]
        results = self.model.predict(source=frame, conf=conf_threshold, verbose=False)

        counts = {"car": 0, "bus": 0, "truck": 0, "motorcycle": 0, "bicycle": 0}
        detections: List[Dict[str, Any]] = []
        covered_area = 0.0

        for res in results:
            for box in res.boxes:
                cls_id = int(box.cls[0].item())
                if cls_id not in COCO_VEHICLE_MAP:
                    continue
                vtype = COCO_VEHICLE_MAP[cls_id]
                conf = float(box.conf[0].item())
                x1, y1, x2, y2 = box.xyxy[0].tolist()
                counts[vtype] += 1
                covered_area += max(0.0, (x2 - x1) * (y2 - y1))
                detections.append(
                    {
                        "vehicle_type": vtype,
                        "confidence": round(conf, 2),
                        "bbox_ymin": round((y1 / h) * 1000, 1),
                        "bbox_xmin": round((x1 / w) * 1000, 1),
                        "bbox_ymax": round((y2 / h) * 1000, 1),
                        "bbox_xmax": round((x2 / w) * 1000, 1),
                        "frame_index": 0,
                        "is_stationary": 0,
                    }
                )

        occupancy_pct = min(100.0, round((covered_area / float(max(1, w * h))) * 190.0, 1))
        elapsed_ms = int((time.time() - started) * 1000)
        return counts, detections, occupancy_pct, elapsed_ms


def classify_congestion(counts: Dict[str, int], occupancy_pct: float) -> Dict[str, Any]:
    total = sum(counts.values())
    pce = (
        counts["car"] * 1.0
        + counts["bus"] * 2.5
        + counts["truck"] * 2.2
        + counts["motorcycle"] * 0.5
        + counts["bicycle"] * 0.35
    )
    pce_score = min(100.0, (pce / 42.0) * 100.0)
    density = round(min(100.0, occupancy_pct * 0.55 + pce_score * 0.45), 1)
    congestion_pct = int(round(density))

    if congestion_pct >= 78:
        level, flow = "Critical", "Severely Congested / Disrupted"
    elif congestion_pct >= 55:
        level, flow = "Heavy", "Slow Moving / Dense Queue"
    elif congestion_pct >= 28:
        level, flow = "Moderate", "Steady Flow"
    else:
        level, flow = "Low", "Free Flowing"

    return {
        "total_vehicles": total,
        "density_score": density,
        "congestion_percentage": congestion_pct,
        "congestion_level": level,
        "traffic_flow_status": flow,
    }


def generate_recommendations(
    counts: Dict[str, int],
    total: int,
    congestion_level: str,
    congestion_pct: int,
    camera_location: str,
) -> List[Dict[str, str]]:
    if congestion_level == "Critical":
        return [
            {
                "title": "Activate alternative routing & signal relief",
                "action": f"Divert approaching traffic from {camera_location} and extend discharge green phase by 15-20s.",
                "rationale": f"Critical congestion ({congestion_pct}%) with {total} vehicles detected.",
                "priority": "Critical",
                "affected_road": camera_location,
            }
        ]
    if congestion_level == "Heavy":
        return [
            {
                "title": "Recommend alternative traffic routing",
                "action": f"Post congestion advisories upstream of {camera_location} and rebalance signal splits.",
                "rationale": f"Heavy congestion ({congestion_pct}%) across {total} vehicles.",
                "priority": "High",
                "affected_road": camera_location,
            }
        ]
    if congestion_level == "Moderate":
        return [
            {
                "title": "Apply proactive traffic-flow adjustments",
                "action": f"Maintain coordinated green-wave timing along {camera_location}.",
                "rationale": f"Moderate traffic ({congestion_pct}%) with {total} vehicles.",
                "priority": "Medium",
                "affected_road": camera_location,
            }
        ]
    return [
        {
            "title": "Maintain current traffic flow plan",
            "action": f"Keep default signal plan active at {camera_location}.",
            "rationale": f"Low traffic ({congestion_pct}%) with {total} vehicles ({counts['car']} cars).",
            "priority": "Low",
            "affected_road": camera_location,
        }
    ]
