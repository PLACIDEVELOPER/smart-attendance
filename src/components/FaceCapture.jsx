// src/components/FaceCapture.jsx
import { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, Check, AlertTriangle, X, Upload } from 'lucide-react';
import {
  detectFaceFromElement,
  detectFaceFromImage,
  captureThumbnail,
  captureThumbnailFromImage,
} from '../services/faceRecognition.js';
import { useToast } from '../context/ToastContext.jsx';

/**
 * Face capture component.
 * Props:
 *   mode        'enroll' | 'verify'
 *   onCapture   (descriptor: Float32Array, thumbnail: string) => void
 *   onCancel    () => void
 *   buttonLabel string   (default: "Use this photo")
 *   headerHint  string   (optional)
 */
export default function FaceCapture({
  mode = 'enroll',
  onCapture,
  onCancel,
  buttonLabel,
  headerHint,
}) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileInputRef = useRef(null);

  const toast = useToast();

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [detecting, setDetecting] = useState(false);
  const [detected, setDetected] = useState(false);
  const [countdown, setCountdown] = useState(null);
  const [preview, setPreview] = useState(null);   // { descriptor, thumbnail }
  const [processing, setProcessing] = useState(false);

  /* ── Start camera on mount ─────────────────────────────── */
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setCameraReady(true);
        }
      } catch (e) {
        console.error('[FaceCapture] camera error:', e);
        setCameraError(
          e.name === 'NotAllowedError'
            ? 'Camera permission denied. Please allow camera access in your browser.'
            : e.message || 'Could not access camera.'
        );
      }
    })();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  /* ── Detect face in real time ───────────────────────────── */
  useEffect(() => {
    if (!cameraReady || preview) return;

    const interval = setInterval(async () => {
      if (!videoRef.current || videoRef.current.readyState < 2) return;
      try {
        const result = await detectFaceFromElement(videoRef.current);
        setDetected(!!result);
      } catch {
        setDetected(false);
      }
    }, 800);

    return () => clearInterval(interval);
  }, [cameraReady, preview]);

  /* ── Manual capture ─────────────────────────────────────── */
  const handleCapture = async () => {
    if (preview) return;
    setProcessing(true);
    try {
      const result = await detectFaceFromElement(videoRef.current);
      if (!result) {
        toast('No face detected', 'Please position your face in the circle.', 'warn');
        setProcessing(false);
        return;
      }
      const thumbnail = captureThumbnail(videoRef.current, 160);
      setPreview({ descriptor: result.descriptor, thumbnail });
    } catch (e) {
      toast('Capture failed', e.message, 'error');
    } finally {
      setProcessing(false);
    }
  };

  /* ── Auto-capture after countdown (better for verification) ── */
  const handleAutoCapture = async () => {
    if (!detected || preview) {
      if (!detected) toast('Position your face', 'Move closer to the camera.', 'warn');
      return;
    }

    setCountdown(3);
    for (let i = 3; i > 0; i--) {
      setCountdown(i);
      await new Promise(r => setTimeout(r, 700));
    }
    setCountdown(null);
    await handleCapture();
  };

  /* ── File upload path ───────────────────────────────────── */
  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      toast('File too large', 'Please choose an image under 5MB.', 'error');
      return;
    }

    setProcessing(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const result = await detectFaceFromImage(dataUrl);
      if (!result) {
        toast('No face found', 'Please upload a photo where your face is clearly visible.', 'warn');
        setProcessing(false);
        return;
      }

      /* Thumbnail from the same image */
      const img = new Image();
      img.src = dataUrl;
      await new Promise(r => { img.onload = r; });
      const thumbnail = captureThumbnailFromImage(img, 160);

      setPreview({ descriptor: result.descriptor, thumbnail });
    } catch (e) {
      toast('Upload failed', e.message, 'error');
    } finally {
      setProcessing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  /* ── Confirm ─────────────────────────────────────────────── */
  const handleConfirm = () => {
    if (!preview) return;
    onCapture(preview.descriptor, preview.thumbnail);
  };

  /* ── Retake ──────────────────────────────────────────────── */
  const handleRetake = () => {
    setPreview(null);
    setDetected(false);
  };

  /* ══════════════════════════════════════════════════════════
     RENDER
     ══════════════════════════════════════════════════════════ */
  return (
    <div>
      {/* Header hint */}
      {headerHint && (
        <div className="demo-box mb-3" style={{ marginTop: 0 }}>
          {headerHint}
        </div>
      )}

      {/* Camera error */}
      {cameraError && (
        <div
          className="demo-box mb-3"
          style={{
            borderColor: 'var(--red)',
            background: 'var(--red-bg)',
            borderStyle: 'solid',
            marginTop: 0,
          }}
        >
          <div className="row" style={{ gap: 8 }}>
            <AlertTriangle size={16} style={{ color: 'var(--red-dark)', flexShrink: 0 }} />
            <div>
              <b>Camera unavailable</b>
              <div className="small" style={{ marginTop: 4 }}>{cameraError}</div>
            </div>
          </div>
        </div>
      )}

      {/* Video preview / photo preview */}
      <div style={{
        position: 'relative',
        width: '100%',
        aspectRatio: '4 / 3',
        borderRadius: 12,
        overflow: 'hidden',
        background: '#0a1b33',
        marginBottom: 16,
      }}>
        {!preview ? (
          <>
            <video
              ref={videoRef}
              muted
              playsInline
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                transform: 'scaleX(-1)',   // mirror so it feels like a selfie
              }}
            />

            {/* Face guide overlay */}
            <svg
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                pointerEvents: 'none',
              }}
              viewBox="0 0 400 300"
              preserveAspectRatio="xMidYMid meet"
            >
              <ellipse
                cx="200" cy="150"
                rx="90" ry="120"
                fill="none"
                stroke={detected ? '#22c55e' : '#94a3b8'}
                strokeWidth="3"
                strokeDasharray={detected ? '0' : '8 8'}
                style={{ transition: 'stroke .2s ease' }}
              />
            </svg>

            {/* Status pill */}
            <div style={{
              position: 'absolute',
              top: 12,
              left: '50%',
              transform: 'translateX(-50%)',
              padding: '6px 14px',
              borderRadius: 999,
              background: detected ? 'rgba(34,197,94,.95)' : 'rgba(0,0,0,.6)',
              color: '#fff',
              fontSize: 12,
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}>
              <Camera size={12} />
              {detected ? 'Face detected' : 'Looking for a face…'}
            </div>

            {/* Countdown overlay */}
            {countdown !== null && (
              <div style={{
                position: 'absolute',
                inset: 0,
                background: 'rgba(0,0,0,.6)',
                display: 'grid',
                placeItems: 'center',
                color: '#fff',
                fontSize: 96,
                fontWeight: 800,
                textShadow: '0 4px 12px rgba(0,0,0,.5)',
              }}>
                {countdown}
              </div>
            )}
          </>
        ) : (
          <img
            src={preview.thumbnail}
            alt="Captured"
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
            }}
          />
        )}
      </div>

      {/* Controls */}
      {!preview ? (
        <div style={{ display: 'grid', gap: 10 }}>
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={handleAutoCapture}
            disabled={!cameraReady || processing}
            style={{ padding: '12px', gap: 8 }}
          >
            {processing ? (
              'Capturing…'
            ) : countdown !== null ? (
              `Capturing in ${countdown}…`
            ) : (
              <>
                <Camera size={16} />
                Capture face
              </>
            )}
          </button>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => fileInputRef.current?.click()}
              disabled={processing}
              style={{ flex: 1, gap: 8 }}
            >
              <Upload size={14} /> Upload a photo
            </button>
            {onCancel && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={onCancel}
                disabled={processing}
                style={{ gap: 6 }}
              >
                <X size={14} /> Cancel
              </button>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileUpload}
            style={{ display: 'none' }}
          />
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          <button
            type="button"
            className="btn btn-success btn-block"
            onClick={handleConfirm}
            style={{ padding: '12px', gap: 8 }}
          >
            <Check size={16} />
            {buttonLabel || (mode === 'enroll' ? 'Use this photo' : 'Verify with this photo')}
          </button>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-outline"
              onClick={handleRetake}
              style={{ flex: 1, gap: 8 }}
            >
              <RefreshCw size={14} /> Retake
            </button>
            {onCancel && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={onCancel}
                style={{ gap: 6 }}
              >
                <X size={14} /> Cancel
              </button>
            )}
          </div>
        </div>
      )}

      {/* Privacy note */}
      <div className="small muted mt-3" style={{ textAlign: 'center', fontSize: 11 }}>
        Your photo stays on this device. Only a 128-number face signature is saved.
      </div>
    </div>
  );
}