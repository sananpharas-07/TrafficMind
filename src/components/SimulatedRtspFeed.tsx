import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import { ALL_VEHICLE_CLASSES } from './VehicleClassFilter';
import type { VehicleType } from '../types/traffic';

export type FeedSceneKind =
  | 'expressway'
  | 'junction'
  | 'tunnel'
  | 'bridge'
  | 'arterial-incident'
  | 'avenue-bike';

export interface CameraFeedConfig {
  id: string;
  code: string;
  name: string;
  location: string;
  rtspUrl: string;
  category: 'Highway' | 'Urban' | 'Bridge & Tunnel';
  scene: FeedSceneKind;
  density: 'low' | 'moderate' | 'heavy' | 'critical';
  nominalFps: number;
  bitrateMbps: number;
  resolution: string;
  seed: number;
}

export interface FeedSnapshotMetrics {
  visibleVehicles: number;
  avgSpeedKmh: number;
  fps: number;
  statusText: string;
  classCounts: Record<VehicleType, number>;
}

export interface SimulatedRtspFeedHandle {
  captureFrameDataUrl: () => string | null;
}

interface SimulatedRtspFeedProps {
  config: CameraFeedConfig;
  paused: boolean;
  showOverlays: boolean;
  selectedClasses?: VehicleType[];
  onMetrics?: (metrics: FeedSnapshotMetrics) => void;
  className?: string;
}

interface SimVehicle {
  lane: number;
  x: number; // 0..1 normalized along road direction
  speed: number;
  len: number;
  wid: number;
  color: string;
  kind: 'car' | 'bus' | 'truck' | 'motorcycle' | 'bicycle';
  dir: 1 | -1;
  stopped?: boolean;
}

function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function initVehicles(config: CameraFeedConfig): SimVehicle[] {
  const rng = makeRng(config.seed);
  const count =
    config.density === 'critical'
      ? 18
      : config.density === 'heavy'
        ? 14
        : config.density === 'moderate'
          ? 10
          : 6;

  const palette = ['#cbd5e1', '#38bdf8', '#2563eb', '#94a3b8', '#1e3a8a', '#e2e8f0', '#0284c7'];
  const vehicles: SimVehicle[] = [];

  for (let i = 0; i < count; i++) {
    const r = rng();
    const kind: SimVehicle['kind'] =
      config.scene === 'avenue-bike' && i % 5 === 0
        ? 'bicycle'
        : r > 0.88
          ? 'truck'
          : r > 0.78
            ? 'bus'
            : r > 0.68
              ? 'motorcycle'
              : 'car';

    const laneCount = config.scene === 'expressway' ? 6 : 4;
    const lane = i % laneCount;
    const dir: 1 | -1 = lane < laneCount / 2 ? 1 : -1;

    const baseSpeed =
      config.density === 'critical'
        ? 0.055
        : config.density === 'heavy'
          ? 0.095
          : config.density === 'moderate'
            ? 0.145
            : 0.2;

    const dims =
      kind === 'bus'
        ? { len: 0.115, wid: 20, color: '#0ea5e9' }
        : kind === 'truck'
          ? { len: 0.105, wid: 19, color: '#e2e8f0' }
          : kind === 'motorcycle'
            ? { len: 0.036, wid: 7, color: '#a78bfa' }
            : kind === 'bicycle'
              ? { len: 0.03, wid: 6, color: '#10b981' }
              : {
                  len: 0.058 + rng() * 0.012,
                  wid: 13 + rng() * 2,
                  color: palette[Math.floor(rng() * palette.length)],
                };

    vehicles.push({
      lane,
      x: (i / count + rng() * 0.08) % 1,
      speed: baseSpeed * (0.82 + rng() * 0.42),
      dir,
      kind,
      ...dims,
    });
  }

  // Add stationary vehicles for the arterial obstruction scene
  if (config.scene === 'arterial-incident') {
    vehicles.push({
      lane: 0,
      x: 0.56,
      speed: 0,
      len: 0.085,
      wid: 18,
      color: '#f8fafc',
      kind: 'truck',
      dir: 1,
      stopped: true,
    });
    vehicles.push({
      lane: 1,
      x: 0.51,
      speed: 0,
      len: 0.06,
      wid: 14,
      color: '#1e293b',
      kind: 'car',
      dir: 1,
      stopped: true,
    });
  }

  return vehicles;
}

const SimulatedRtspFeed = forwardRef<SimulatedRtspFeedHandle, SimulatedRtspFeedProps>(
  function SimulatedRtspFeed(
    {
      config,
      paused,
      showOverlays,
      selectedClasses = ALL_VEHICLE_CLASSES,
      onMetrics,
      className = '',
    },
    ref
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const pausedRef = useRef(paused);
    const overlaysRef = useRef(showOverlays);
    const selectedClassesRef = useRef<VehicleType[]>(selectedClasses);
    const onMetricsRef = useRef(onMetrics);

    pausedRef.current = paused;
    overlaysRef.current = showOverlays;
    selectedClassesRef.current = selectedClasses;
    onMetricsRef.current = onMetrics;

    useImperativeHandle(ref, () => ({
      captureFrameDataUrl: () => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        try {
          return canvas.toDataURL('image/jpeg', 0.88);
        } catch {
          return null;
        }
      },
    }));

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const W = 640;
      const H = 360;
      canvas.width = W;
      canvas.height = H;

      const vehicles = initVehicles(config);
      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      let rafId = 0;
      let lastTs = performance.now();
      let metricAccum = 0;
      let frameCounter = 0;
      let simElapsed = 0;

      const drawFrame = (dt: number, nowTs: number) => {
        const isPaused = pausedRef.current || reducedMotion;
        const laneCount = config.scene === 'expressway' ? 6 : 4;
        const roadTop = config.scene === 'junction' ? 92 : 66;
        const roadBottom = config.scene === 'junction' ? 268 : 294;
        const roadH = roadBottom - roadTop;
        const laneH = roadH / laneCount;

        if (!isPaused) {
          simElapsed += dt;
        }

        // Background atmosphere per camera environment
        const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
        if (config.scene === 'tunnel') {
          bgGrad.addColorStop(0, '#091020');
          bgGrad.addColorStop(0.5, '#0b1428');
          bgGrad.addColorStop(1, '#060c1a');
        } else if (config.scene === 'bridge') {
          bgGrad.addColorStop(0, '#0b1e3b');
          bgGrad.addColorStop(0.5, '#0d1b33');
          bgGrad.addColorStop(1, '#061226');
        } else {
          bgGrad.addColorStop(0, '#0a162c');
          bgGrad.addColorStop(1, '#060e20');
        }
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, W, H);

        // Bridge cables / water accents or Tunnel arch walls
        if (config.scene === 'bridge') {
          ctx.fillStyle = 'rgba(14, 116, 144, 0.16)';
          ctx.fillRect(0, 0, W, roadTop - 10);
          ctx.fillRect(0, roadBottom + 10, W, H - roadBottom);
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
          ctx.lineWidth = 2;
          for (let i = 0; i < 9; i++) {
            ctx.beginPath();
            ctx.moveTo(W * 0.15, 0);
            ctx.lineTo(i * 80, roadTop);
            ctx.stroke();
          }
        } else if (config.scene === 'tunnel') {
          ctx.fillStyle = '#0e172a';
          ctx.fillRect(0, 0, W, roadTop);
          ctx.fillRect(0, roadBottom, W, H - roadBottom);
          // Overhead tunnel portal glow strips
          for (let x = 32; x < W; x += 92) {
            ctx.fillStyle = 'rgba(254, 243, 199, 0.14)';
            ctx.fillRect(x, roadTop - 12, 46, 5);
          }
        }

        // Cross-street for Junction camera
        if (config.scene === 'junction') {
          ctx.fillStyle = '#141d30';
          ctx.fillRect(245, 0, 150, H);
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.65)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(320, 0);
          ctx.lineTo(320, H);
          ctx.stroke();
        }

        // Main asphalt road surface
        ctx.fillStyle = '#162033';
        ctx.fillRect(0, roadTop, W, roadH);

        // Bike lane tint on avenue-bike scene
        if (config.scene === 'avenue-bike') {
          ctx.fillStyle = 'rgba(16, 185, 129, 0.22)';
          ctx.fillRect(0, roadBottom - laneH * 0.65, W, laneH * 0.65);
        }

        // Side curbs / shoulders
        ctx.fillStyle = '#253552';
        ctx.fillRect(0, roadTop - 6, W, 6);
        ctx.fillRect(0, roadBottom, W, 6);

        // Lane dashes & double yellow median
        for (let l = 1; l < laneCount; l++) {
          const y = roadTop + l * laneH;
          if (l === laneCount / 2) {
            ctx.fillStyle = '#f59e0b';
            ctx.fillRect(0, y - 2.5, W, 2);
            ctx.fillRect(0, y + 1, W, 2);
          } else {
            ctx.strokeStyle = 'rgba(203, 213, 225, 0.42)';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([18, 18]);
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(W, y);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }

        // Signal cycle for junction camera
        const cyclePos = simElapsed % 12;
        const ewGreen = config.scene !== 'junction' || cyclePos < 7;
        const ewAmber = config.scene === 'junction' && cyclePos >= 7 && cyclePos < 8.5;

        if (config.scene === 'junction') {
          // Crosswalk stripes
          ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
          for (let y = roadTop + 8; y < roadBottom - 8; y += 16) {
            ctx.fillRect(228, y, 12, 8);
            ctx.fillRect(400, y, 12, 8);
          }
          // Signal indicator bars
          const sigColor = ewGreen ? '#10b981' : ewAmber ? '#f59e0b' : '#ef4444';
          ctx.fillStyle = sigColor;
          ctx.fillRect(222, roadTop, 4, roadH / 2);
          ctx.fillRect(414, roadTop + roadH / 2, 4, roadH / 2);
        }

        // Update & draw vehicles
        const activeClasses = selectedClassesRef.current;
        const isFiltered = activeClasses.length < ALL_VEHICLE_CLASSES.length;
        let speedSum = 0;
        const classCounts: Record<VehicleType, number> = {
          car: 0,
          bus: 0,
          truck: 0,
          motorcycle: 0,
          bicycle: 0,
        };

        for (const v of vehicles) {
          classCounts[v.kind] += 1;
          const matchesFilter = activeClasses.includes(v.kind);
          let effectiveSpeed = v.stopped ? 0 : v.speed;

          // Respect red/amber signal on junction
          if (!v.stopped && config.scene === 'junction' && !ewGreen) {
            const stopX = v.dir === 1 ? 0.34 : 0.66;
            const dist = (stopX - v.x) * v.dir;
            if (dist > 0.005 && dist < 0.09) {
              effectiveSpeed = 0;
            }
          }

          // Maintain safe gap from vehicles ahead in same lane
          if (!v.stopped) {
            for (const o of vehicles) {
              if (o === v || o.lane !== v.lane) continue;
              const gap = (o.x - v.x) * v.dir;
              const minGap = (v.len + o.len) * 0.55 + 0.035;
              if (gap > 0 && gap < minGap) {
                effectiveSpeed = Math.min(effectiveSpeed, o.speed * 0.25);
              }
            }
          }

          if (!isPaused && !v.stopped) {
            v.x += effectiveSpeed * v.dir * dt;
            if (v.dir === 1 && v.x > 1.12) v.x = -0.12;
            if (v.dir === -1 && v.x < -0.12) v.x = 1.12;
          }

          speedSum += effectiveSpeed * 280;

          const px = v.x * W;
          const py = roadTop + v.lane * laneH + laneH / 2;
          const vw = v.len * W;
          const vh = v.wid;

          // Dim non-matching vehicles so isolated classes stand out clearly
          ctx.globalAlpha = isFiltered && !matchesFilter ? 0.22 : 1;

          // Soft shadow
          ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
          ctx.fillRect(px - vw / 2 + 2, py - vh / 2 + 3, vw, vh);

          // Body
          ctx.fillStyle = v.color;
          ctx.beginPath();
          ctx.roundRect(px - vw / 2, py - vh / 2, vw, vh, 3);
          ctx.fill();

          // Windshield strip
          if (v.kind === 'car' || v.kind === 'bus' || v.kind === 'truck') {
            ctx.fillStyle = '#0f172a';
            const wx = v.dir === 1 ? px + vw * 0.14 : px - vw * 0.26;
            ctx.fillRect(wx, py - vh * 0.36, vw * 0.15, vh * 0.72);
          }

          // Headlights & brake/hazard lights
          const frontX = v.dir === 1 ? px + vw / 2 - 2 : px - vw / 2;
          const rearX = v.dir === 1 ? px - vw / 2 : px + vw / 2 - 2;
          ctx.fillStyle = '#bae6fd';
          ctx.fillRect(frontX, py - vh * 0.36, 2.5, 3);
          ctx.fillRect(frontX, py + vh * 0.16, 2.5, 3);

          const hazardsBlink = v.stopped && Math.floor(nowTs / 380) % 2 === 0;
          if (hazardsBlink) {
            ctx.fillStyle = '#f59e0b';
            ctx.fillRect(px - vw / 2 - 1, py - vh / 2 - 2, 4, 4);
            ctx.fillRect(px + vw / 2 - 3, py + vh / 2 - 2, 4, 4);
          } else {
            ctx.fillStyle = effectiveSpeed < 0.03 ? '#ef4444' : 'rgba(239,68,68,0.65)';
            ctx.fillRect(rearX, py - vh * 0.36, 2.5, 3);
            ctx.fillRect(rearX, py + vh * 0.16, 2.5, 3);
          }

          ctx.globalAlpha = 1;

          // Optional simulated bounding box overlay (filtered by selected vehicle classes)
          if (overlaysRef.current && matchesFilter) {
            const boxColor = v.stopped
              ? '#ef4444'
              : v.kind === 'bus'
                ? '#06b6d4'
                : v.kind === 'truck'
                  ? '#f59e0b'
                  : v.kind === 'bicycle'
                    ? '#10b981'
                    : v.kind === 'motorcycle'
                      ? '#a78bfa'
                      : '#38bdf8';

            ctx.strokeStyle = boxColor;
            ctx.lineWidth = 1.5;
            ctx.strokeRect(px - vw / 2 - 3, py - vh / 2 - 3, vw + 6, vh + 6);

            ctx.fillStyle = boxColor;
            ctx.font = '10px "JetBrains Mono", monospace';
            const tag = v.stopped ? `${v.kind} [stop]` : v.kind;
            ctx.fillText(tag, px - vw / 2 - 3, py - vh / 2 - 6);
          }
        }

        // Subtle CCTV scanline texture
        ctx.fillStyle = 'rgba(255, 255, 255, 0.015)';
        for (let y = 0; y < H; y += 4) {
          ctx.fillRect(0, y, W, 1);
        }

        // Top camera HUD stamp inside canvas so frame captures preserve context
        const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
        ctx.fillStyle = 'rgba(6, 13, 31, 0.72)';
        ctx.fillRect(0, 0, W, 24);
        ctx.font = '11px "JetBrains Mono", monospace';
        ctx.fillStyle = '#7dd3fc';
        ctx.fillText(`${config.code}  ${config.name}`, 10, 16);
        ctx.fillStyle = '#cbd5e1';
        ctx.textAlign = 'right';
        ctx.fillText(`${stamp} UTC`, W - 10, 16);
        ctx.textAlign = 'left';

        frameCounter++;
        metricAccum += dt;
        if (metricAccum >= 0.75) {
          const avgSpeedKmh = Math.round(speedSum / Math.max(1, vehicles.length));
          const measuredFps = Math.min(config.nominalFps, Math.round(frameCounter / metricAccum));
          onMetricsRef.current?.({
            visibleVehicles: vehicles.length,
            avgSpeedKmh,
            fps: isPaused ? 0 : Math.max(12, measuredFps),
            statusText: isPaused ? 'Paused' : 'Streaming',
            classCounts,
          });
          metricAccum = 0;
          frameCounter = 0;
        }
      };

      const loop = (ts: number) => {
        const dt = Math.min((ts - lastTs) / 1000, 0.05);
        lastTs = ts;
        drawFrame(dt, ts);
        rafId = requestAnimationFrame(loop);
      };

      drawFrame(0.016, performance.now());
      rafId = requestAnimationFrame(loop);

      return () => {
        cancelAnimationFrame(rafId);
      };
    }, [config]);

    return (
      <canvas
        ref={canvasRef}
        className={`block w-full h-full object-cover bg-[#060d1f] ${className}`}
        aria-label={`Simulated RTSP traffic feed ${config.code} ${config.name}`}
      />
    );
  }
);

export default SimulatedRtspFeed;
