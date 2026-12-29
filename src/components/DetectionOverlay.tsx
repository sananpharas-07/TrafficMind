import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { ALL_VEHICLE_CLASSES, VEHICLE_CLASS_META } from './VehicleClassFilter';
import type { VehicleDetectionRecord, VehicleType } from '../types/traffic';

interface DetectionOverlayProps {
  imageUrl: string;
  detections: VehicleDetectionRecord[];
  selectedClasses?: VehicleType[];
  isAnalyzing?: boolean;
  alt?: string;
}

const TYPE_STYLES: Record<VehicleType, { border: string; labelBg: string; label: string }> = {
  car: { border: '#38bdf8', labelBg: 'rgba(14, 165, 233, 0.92)', label: 'Car' },
  bus: { border: '#06b6d4', labelBg: 'rgba(6, 182, 212, 0.92)', label: 'Bus' },
  truck: { border: '#f59e0b', labelBg: 'rgba(217, 119, 6, 0.92)', label: 'Truck' },
  motorcycle: { border: '#a78bfa', labelBg: 'rgba(124, 58, 237, 0.92)', label: 'Motorcycle' },
  bicycle: { border: '#10b981', labelBg: 'rgba(5, 150, 105, 0.92)', label: 'Bicycle' },
};

export default function DetectionOverlay({
  imageUrl,
  detections,
  selectedClasses = ALL_VEHICLE_CLASSES,
  isAnalyzing = false,
  alt = 'Traffic analysis frame',
}: DetectionOverlayProps) {
  const [showBoxes, setShowBoxes] = useState(true);
  const [hoveredId, setHoveredId] = useState<number | null>(null);

  const isFiltered = selectedClasses.length < ALL_VEHICLE_CLASSES.length;
  const visibleDetections = detections.filter((det) =>
    selectedClasses.includes(det.vehicle_type)
  );

  return (
    <div className="space-y-3">
      <div className="relative w-full overflow-hidden rounded-xl border border-slate-700/50 bg-[#060d1f] aspect-video">
        <img
          src={imageUrl}
          alt={alt}
          referrerPolicy="no-referrer"
          className="w-full h-full object-contain bg-[#060d1f]"
        />

        {/* Animated scanning sweep while processing */}
        {isAnalyzing && (
          <div className="absolute inset-0 pointer-events-none overflow-hidden">
            <div className="scan-sweep w-full h-1/3 bg-gradient-to-b from-transparent via-cyan-400/25 to-cyan-400/5 border-b border-cyan-400/80" />
          </div>
        )}

        {/* Normalized 0..1000 bounding boxes */}
        {showBoxes && !isAnalyzing && visibleDetections.length > 0 && (
          <div className="absolute inset-0 pointer-events-none">
            <svg
              viewBox="0 0 1000 1000"
              preserveAspectRatio="none"
              className="w-full h-full"
              aria-label={`${visibleDetections.length} vehicle detection bounding boxes`}
            >
              {visibleDetections.map((det) => {
                const style = TYPE_STYLES[det.vehicle_type] ?? TYPE_STYLES.car;
                const strokeColor = det.is_stationary ? '#ef4444' : style.border;
                const isHovered = hoveredId === det.id;
                const w = Math.max(8, det.bbox_xmax - det.bbox_xmin);
                const h = Math.max(8, det.bbox_ymax - det.bbox_ymin);

                return (
                  <g
                    key={det.id}
                    className="pointer-events-auto cursor-crosshair"
                    onMouseEnter={() => setHoveredId(det.id)}
                    onMouseLeave={() => setHoveredId(null)}
                  >
                    <rect
                      x={det.bbox_xmin}
                      y={det.bbox_ymin}
                      width={w}
                      height={h}
                      fill={isHovered ? `${strokeColor}26` : 'transparent'}
                      stroke={strokeColor}
                      strokeWidth={isHovered ? 5 : 3}
                      vectorEffect="non-scaling-stroke"
                    />
                  </g>
                );
              })}
            </svg>

            {/* Crisp DOM label tooltips for hovered or stationary detections */}
            {visibleDetections
              .filter((d) => d.id === hoveredId || d.is_stationary === 1)
              .map((det) => {
                const style = TYPE_STYLES[det.vehicle_type] ?? TYPE_STYLES.car;
                const topPct = Math.max(0.5, det.bbox_ymin / 10 - 3.6);
                const leftPct = Math.min(82, Math.max(0.5, det.bbox_xmin / 10));
                return (
                  <div
                    key={`lbl-${det.id}`}
                    style={{
                      top: `${topPct}%`,
                      left: `${leftPct}%`,
                      backgroundColor: det.is_stationary
                        ? 'rgba(220, 38, 38, 0.94)'
                        : style.labelBg,
                    }}
                    className="absolute px-1.5 py-0.5 rounded text-[10px] font-mono font-medium text-white whitespace-nowrap pointer-events-none"
                  >
                    {style.label} · {Math.round(det.confidence * 100)}%
                    {det.is_stationary ? ' · Stationary' : ''}
                  </div>
                );
              })}
          </div>
        )}

        {/* Empty filter notice when detections exist but none match selected classes */}
        {showBoxes && !isAnalyzing && detections.length > 0 && visibleDetections.length === 0 && (
          <div className="absolute bottom-3 left-3 rounded-md border border-slate-700/70 bg-[#060d1f]/90 px-2.5 py-1.5 text-[11px] text-slate-200 pointer-events-none">
            {selectedClasses.length === 0
              ? 'No vehicle classes selected — select one or more classes to display boxes.'
              : `No matching boxes for ${selectedClasses
                  .map((c) => VEHICLE_CLASS_META[c].plural.toLowerCase())
                  .join(', ')}.`}
          </div>
        )}
      </div>

      {/* Compact Legend & Visibility Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          {ALL_VEHICLE_CLASSES.map((type) => {
            const s = TYPE_STYLES[type];
            const active = selectedClasses.includes(type);
            return (
              <span
                key={type}
                className={`inline-flex items-center gap-1.5 transition-opacity ${
                  active ? 'opacity-100' : 'opacity-35 line-through'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-sm inline-block"
                  style={{ backgroundColor: s.border }}
                  aria-hidden="true"
                />
                {s.label}
              </span>
            );
          })}
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-sm inline-block bg-red-500"
              aria-hidden="true"
            />
            Stationary flag
          </span>
        </div>

        <div className="flex items-center gap-3">
          {detections.length > 0 && isFiltered && (
            <span className="font-mono text-[11px] text-cyan-300 tabular-nums whitespace-nowrap">
              {visibleDetections.length} of {detections.length} boxes
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowBoxes((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-700/60 text-slate-200 hover:border-cyan-500/60 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {showBoxes ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {showBoxes ? 'Hide boxes' : 'Show boxes'}
          </button>
        </div>
      </div>
    </div>
  );
}
