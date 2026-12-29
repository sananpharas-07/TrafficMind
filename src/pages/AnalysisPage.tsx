import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Film,
  Loader2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import DetectionOverlay from '../components/DetectionOverlay';
import VehicleClassFilter, {
  ALL_VEHICLE_CLASSES,
} from '../components/VehicleClassFilter';
import {
  analyzeCameraSnapshot,
  analyzeImageFile,
  analyzeSampleScene,
  analyzeVideoFrames,
  getCongestionBarColor,
  getCongestionColor,
} from '../lib/api';
import type {
  AnalysisDetailResponse,
  SampleScene,
  VehicleType,
} from '../types/traffic';

type InputMode = 'image' | 'video' | 'camera' | 'samples';

interface AnalysisPageProps {
  sampleScenes: SampleScene[];
  onAnalysisComplete: () => Promise<void>;
}

async function extractVideoFrames(file: File, maxFrames = 4): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    const objectUrl = URL.createObjectURL(file);
    video.src = objectUrl;

    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
      video.removeAttribute('src');
      video.load();
    };

    video.onerror = () => {
      cleanup();
      reject(new Error('Could not decode video file. Try MP4 (H.264) or WebM format.'));
    };

    video.onloadedmetadata = async () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
      const count = duration < 1.5 ? 1 : Math.min(maxFrames, Math.max(2, Math.floor(duration)));
      const frames: string[] = [];

      const canvas = document.createElement('canvas');
      const maxWidth = 960;
      const scale = video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
      canvas.width = Math.max(320, Math.round((video.videoWidth || 640) * scale));
      canvas.height = Math.max(180, Math.round((video.videoHeight || 360) * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        cleanup();
        reject(new Error('Canvas 2D context is unavailable for video frame extraction.'));
        return;
      }

      try {
        for (let i = 0; i < count; i++) {
          const targetTime =
            count === 1
              ? Math.min(0.2, duration * 0.5)
              : (duration * (i + 0.5)) / count;
          await new Promise<void>((seekResolve, seekReject) => {
            video.onseeked = () => seekResolve();
            video.onerror = () => seekReject(new Error('Video frame seek failed.'));
            video.currentTime = Math.min(targetTime, Math.max(0, duration - 0.05));
          });
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          frames.push(canvas.toDataURL('image/jpeg', 0.85));
        }
        cleanup();
        resolve(frames);
      } catch (err) {
        cleanup();
        reject(err instanceof Error ? err : new Error('Failed to extract video frames.'));
      }
    };
  });
}

export default function AnalysisPage({
  sampleScenes,
  onAnalysisComplete,
}: AnalysisPageProps) {
  const [mode, setMode] = useState<InputMode>('samples');
  const [cameraLocation, setCameraLocation] = useState('CAM-01 · Primary Junction');
  const [analyzing, setAnalyzing] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [result, setResult] = useState<AnalysisDetailResponse | null>(null);
  const [selectedClasses, setSelectedClasses] = useState<VehicleType[]>([
    ...ALL_VEHICLE_CLASSES,
  ]);

  // Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  useEffect(() => {
    if (mode !== 'camera') {
      stopCamera();
    }
  }, [mode]);

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live camera access is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch {
      setCameraError(
        'Camera permission was denied or no camera device is available. Upload an image or select a sample road scene instead.'
      );
    }
  };

  const handleCaptureFrame = async () => {
    const video = videoRef.current;
    if (!video || !cameraActive) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);

    setPreviewUrl(dataUrl);
    setResult(null);
    setError(null);
    setAnalyzing(true);
    setStatusMessage('Analyzing live camera frame...');
    try {
      const res = await analyzeCameraSnapshot(
        dataUrl,
        cameraLocation.trim() || 'Live Camera Feed'
      );
      setResult(res);
      await onAnalysisComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Camera frame analysis failed.');
    } finally {
      setAnalyzing(false);
      setStatusMessage('');
    }
  };

  const handleImageFile = async (file: File | undefined) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Unsupported image format. Please choose a JPG, PNG, or WebP file.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setError('Image exceeds the 12 MB upload limit.');
      return;
    }

    const localUrl = URL.createObjectURL(file);
    setPreviewUrl(localUrl);
    setResult(null);
    setError(null);
    setAnalyzing(true);
    setStatusMessage('Running computer vision vehicle detection...');
    try {
      const res = await analyzeImageFile(
        file,
        cameraLocation.trim() || 'Uploaded Traffic Image'
      );
      setResult(res);
      await onAnalysisComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image analysis failed.');
    } finally {
      setAnalyzing(false);
      setStatusMessage('');
    }
  };

  const handleVideoFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('video/')) {
      setError('Unsupported video format. Please upload an MP4 or WebM traffic clip.');
      return;
    }
    if (file.size > 60 * 1024 * 1024) {
      setError('Video exceeds the 60 MB limit for in-browser frame sampling.');
      return;
    }

    setResult(null);
    setError(null);
    setAnalyzing(true);
    setStatusMessage('Extracting sequential frames from video clip...');

    try {
      const frames = await extractVideoFrames(file, 4);
      setPreviewUrl(frames[0]);
      setStatusMessage(
        `Analyzing ${frames.length} extracted video frame${frames.length > 1 ? 's' : ''}...`
      );
      const res = await analyzeVideoFrames(
        frames,
        file.name,
        cameraLocation.trim() || 'Video Corridor Feed'
      );
      setResult(res);
      await onAnalysisComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Video analysis failed.');
    } finally {
      setAnalyzing(false);
      setStatusMessage('');
    }
  };

  const handleRunSample = async (scene: SampleScene) => {
    setPreviewUrl(scene.image_url);
    setCameraLocation(scene.camera_location);
    setResult(null);
    setError(null);
    setAnalyzing(true);
    setStatusMessage(`Analyzing "${scene.title}" on server CV engine...`);
    try {
      const res = await analyzeSampleScene(scene.id, scene.camera_location);
      setResult(res);
      await onAnalysisComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sample scene analysis failed.');
    } finally {
      setAnalyzing(false);
      setStatusMessage('');
    }
  };

  return (
    <div className="space-y-6 page-enter">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
          Traffic Analysis
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Submit a road image, video clip, live camera snapshot, or sample scene for real computer vision vehicle detection and congestion classification.
        </p>
      </div>

      {/* Mode Selector + Camera Label */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-xl border border-slate-700/40 bg-[#0b152b] p-4">
        <div className="flex flex-wrap items-center gap-1 bg-[#060d1f] p-1 rounded-lg">
          {(
            [
              { id: 'samples', label: 'Sample scenes', icon: Camera },
              { id: 'image', label: 'Upload image', icon: Upload },
              { id: 'video', label: 'Upload video', icon: Film },
              { id: 'camera', label: 'Live camera', icon: Video },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setMode(tab.id);
                  setError(null);
                }}
                className={`inline-flex items-center gap-2 px-3 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === tab.id
                    ? 'bg-sky-500/20 text-cyan-300'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <label className="flex items-center gap-2.5 text-xs text-slate-400 min-w-0">
          <span className="whitespace-nowrap shrink-0">Camera / Road</span>
          <input
            type="text"
            value={cameraLocation}
            onChange={(e) => setCameraLocation(e.target.value)}
            maxLength={90}
            className="w-full sm:w-64 rounded-lg border border-slate-700/60 bg-[#060d1f] px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-400"
            placeholder="e.g. CAM-02 · Main St & 5th"
          />
        </label>
      </div>

      {/* Input Zone */}
      {mode === 'samples' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {sampleScenes.map((scene) => (
            <div
              key={scene.id}
              className="group rounded-xl border border-slate-700/40 bg-[#0b152b] overflow-hidden flex flex-col justify-between hover:border-cyan-500/50 transition-colors"
            >
              <div>
                <div className="aspect-video w-full overflow-hidden bg-[#060d1f]">
                  <img
                    src={scene.image_url}
                    alt={scene.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </div>
                <div className="p-4">
                  <div className="text-xs text-cyan-300">{scene.camera_location}</div>
                  <h3 className="font-display text-base font-semibold text-white mt-1">
                    {scene.title}
                  </h3>
                  <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                    {scene.description}
                  </p>
                </div>
              </div>
              <div className="px-4 pb-4">
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={() => handleRunSample(scene)}
                  className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-sky-500/15 border border-sky-500/40 text-sky-200 hover:bg-sky-500/25 disabled:opacity-50 text-xs font-semibold transition-colors cursor-pointer"
                >
                  {analyzing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" />
                  )}
                  Run live analysis
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {mode === 'image' && (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleImageFile(e.dataTransfer.files?.[0]);
          }}
          className="rounded-xl border border-dashed border-slate-600/80 bg-[#0b152b] p-10 text-center hover:border-cyan-400/70 transition-colors"
        >
          <input
            ref={imageInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => handleImageFile(e.target.files?.[0])}
          />
          <Upload className="w-8 h-8 text-cyan-400 mx-auto mb-3" />
          <h3 className="font-display text-lg font-semibold text-white">
            Drop a road traffic image here
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            Accepts JPG, PNG, or WebP files up to 12 MB
          </p>
          <button
            type="button"
            disabled={analyzing}
            onClick={() => imageInputRef.current?.click()}
            className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-[#050b18] text-xs font-semibold transition-colors cursor-pointer"
          >
            Select image file
          </button>
        </div>
      )}

      {mode === 'video' && (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleVideoFile(e.dataTransfer.files?.[0]);
          }}
          className="rounded-xl border border-dashed border-slate-600/80 bg-[#0b152b] p-10 text-center hover:border-cyan-400/70 transition-colors"
        >
          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            className="hidden"
            onChange={(e) => handleVideoFile(e.target.files?.[0])}
          />
          <Film className="w-8 h-8 text-cyan-400 mx-auto mb-3" />
          <h3 className="font-display text-lg font-semibold text-white">
            Upload a traffic video clip
          </h3>
          <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
            Sequential frames are extracted directly in your browser (MP4/WebM up to 60 MB) and sent to the server CV engine to detect vehicle counts and stationary anomalies.
          </p>
          <button
            type="button"
            disabled={analyzing}
            onClick={() => videoInputRef.current?.click()}
            className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-[#050b18] text-xs font-semibold transition-colors cursor-pointer"
          >
            Select video clip
          </button>
        </div>
      )}

      {mode === 'camera' && (
        <div className="rounded-xl border border-slate-700/40 bg-[#0b152b] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                Live browser camera feed
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Capture a live frame when camera permissions are enabled.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {!cameraActive ? (
                <button
                  type="button"
                  onClick={startCamera}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-[#050b18] text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Video className="w-3.5 h-3.5" />
                  Enable camera
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={analyzing}
                    onClick={handleCaptureFrame}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-[#050b18] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Capture & analyze
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-600 text-slate-200 hover:text-white text-xs font-medium cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Stop
                  </button>
                </>
              )}
            </div>
          </div>

          {cameraError && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              {cameraError}
            </div>
          )}

          <div className="aspect-video w-full overflow-hidden rounded-lg bg-[#060d1f] border border-slate-800 flex items-center justify-center">
            <video
              ref={videoRef}
              muted
              playsInline
              className={`w-full h-full object-contain ${cameraActive ? 'block' : 'hidden'}`}
            />
            {!cameraActive && (
              <p className="text-xs text-slate-500">Camera preview inactive</p>
            )}
          </div>
        </div>
      )}

      {/* Error Message */}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200 flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Processing Indicator */}
      {analyzing && (
        <div className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-3 text-sm text-cyan-200 flex items-center gap-3">
          <Loader2 className="w-4 h-4 animate-spin text-cyan-300 shrink-0" />
          <span>{statusMessage || 'Analyzing traffic frame...'}</span>
        </div>
      )}

      {/* Results Area */}
      {previewUrl && (() => {
        const isFiltered = selectedClasses.length < ALL_VEHICLE_CLASSES.length;
        const classCounts: Record<VehicleType, number> | undefined = result
          ? {
              car: result.analysis.cars,
              bus: result.analysis.buses,
              truck: result.analysis.trucks,
              motorcycle: result.analysis.motorcycles,
              bicycle: result.analysis.bicycles,
            }
          : undefined;
        const visibleBoxCount = result
          ? result.detections.filter((d) =>
              selectedClasses.includes(d.vehicle_type)
            ).length
          : 0;
        const filteredVehicleTotal = classCounts
          ? selectedClasses.reduce((sum, cls) => sum + classCounts[cls], 0)
          : 0;

        return (
          <div className="grid grid-cols-1 xl:grid-cols-5 gap-5">
            <div className="xl:col-span-3 rounded-xl border border-slate-700/40 bg-[#0b152b] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-semibold text-white">
                  Detection output
                </h2>
                {result && (
                  <span className="text-xs text-slate-400 font-mono tabular-nums">
                    {result.analysis.analysis_engine} · {result.analysis.processing_ms} ms ·{' '}
                    {isFiltered
                      ? `${visibleBoxCount} / ${result.detections.length} boxes`
                      : `${result.detections.length} boxes`}
                  </span>
                )}
              </div>

              <VehicleClassFilter
                selected={selectedClasses}
                onChange={setSelectedClasses}
                counts={classCounts}
              />

              <DetectionOverlay
                imageUrl={previewUrl}
                detections={result?.detections ?? []}
                selectedClasses={selectedClasses}
                isAnalyzing={analyzing}
                alt={result?.analysis.source_name ?? 'Uploaded traffic scene'}
              />
            </div>

            <div className="xl:col-span-2 space-y-4">
              {result ? (
                <>
                  <div className="rounded-xl border border-slate-700/40 bg-[#0b152b] p-5 space-y-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <div className="text-xs text-slate-400">Congestion classification</div>
                        <div
                          className={`font-display text-2xl font-semibold mt-0.5 ${getCongestionColor(
                            result.analysis.congestion_level
                          )}`}
                        >
                          {result.analysis.congestion_level}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-2xl font-semibold text-white">
                          {Math.round(result.analysis.congestion_percentage)}%
                        </div>
                        <div className="text-xs text-slate-400">
                          Density {result.analysis.density_score.toFixed(1)}%
                        </div>
                      </div>
                    </div>

                    <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full ${getCongestionBarColor(
                          result.analysis.congestion_level
                        )}`}
                        style={{ width: `${result.analysis.congestion_percentage}%` }}
                      />
                    </div>

                    <p className="text-xs text-slate-300 leading-relaxed">
                      {result.analysis.summary}
                    </p>

                    <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-800 text-center">
                      <div className="rounded-lg bg-[#060d1f] py-2 px-1">
                        <div className="font-mono text-base font-semibold text-white tabular-nums">
                          {isFiltered ? filteredVehicleTotal : result.analysis.total_vehicles}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {isFiltered
                            ? `Filtered / ${result.analysis.total_vehicles}`
                            : 'Total'}
                        </div>
                      </div>
                      {(
                        [
                          { cls: 'car', label: 'Cars', val: result.analysis.cars },
                          { cls: 'bus', label: 'Buses', val: result.analysis.buses },
                          { cls: 'truck', label: 'Trucks', val: result.analysis.trucks },
                          { cls: 'motorcycle', label: 'Motorcycles', val: result.analysis.motorcycles },
                          { cls: 'bicycle', label: 'Bicycles', val: result.analysis.bicycles },
                        ] as const
                      ).map((s) => {
                        const isActive = selectedClasses.includes(s.cls);
                        return (
                          <div
                            key={s.cls}
                            className={`rounded-lg bg-[#060d1f] py-2 px-1 transition-opacity ${
                              isActive ? 'opacity-100' : 'opacity-35'
                            }`}
                          >
                            <div className="font-mono text-base font-semibold text-white tabular-nums">
                              {s.val}
                            </div>
                            <div className="text-[11px] text-slate-400">{s.label}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                {/* Detected Incidents */}
                <div className="rounded-xl border border-slate-700/40 bg-[#0b152b] p-5 space-y-3">
                  <h3 className="font-display text-sm font-semibold text-white">
                    Unusual road conditions ({result.incidents.length})
                  </h3>
                  {result.incidents.length === 0 ? (
                    <div className="flex items-center gap-2 text-xs text-emerald-300">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      No unusual road obstructions or collision-like patterns flagged.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {result.incidents.map((inc) => (
                        <div
                          key={inc.id}
                          className="rounded-lg border border-amber-500/35 bg-amber-500/5 p-3 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-amber-300">
                              {inc.category}
                            </span>
                            <span className="font-mono text-slate-300 tabular-nums">
                              {Math.round(inc.confidence * 100)}% conf.
                            </span>
                          </div>
                          <p className="text-xs text-slate-200 leading-relaxed">
                            {inc.description}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            Evidence note: {inc.evidence_note}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Generated Recommendations */}
                <div className="rounded-xl border border-slate-700/40 bg-[#0b152b] p-5 space-y-3">
                  <h3 className="font-display text-sm font-semibold text-white">
                    Traffic-flow recommendations ({result.recommendations.length})
                  </h3>
                  <div className="space-y-2.5">
                    {result.recommendations.map((rec) => (
                      <div
                        key={rec.id}
                        className="rounded-lg bg-[#060d1f] p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-slate-100">{rec.title}</span>
                          <span className="font-mono text-cyan-300">{rec.priority}</span>
                        </div>
                        <p className="text-xs text-slate-400 leading-relaxed">{rec.action}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <div className="rounded-xl border border-slate-700/40 bg-[#0b152b] p-6 text-center text-xs text-slate-400">
                Waiting for detection results...
              </div>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
