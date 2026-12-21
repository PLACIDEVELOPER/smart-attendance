// src/services/faceRecognition.js
// Face detection, descriptor extraction, and matching.
// Runs 100% in the browser. Only 128-float descriptors go to Firebase.
//
// INPUTS SUPPORTED:
//   - HTMLVideoElement  (for the pre-scan flow, still available)
//   - HTMLImageElement  (for uploaded photos)
//   - data URL string   (for base64 photos)
//   - raw base64 JPEG   (for ESP32-CAM uploads — no data: prefix)

import * as faceapi from 'face-api.js';

const MODEL_URL = '/models';
const MATCH_THRESHOLD = 0.5;      // lower = stricter. 0.5 = face-api default.
const DESCRIPTOR_LENGTH = 128;

/* Multiple thresholds for reference / tuning */
export const THRESHOLDS = {
  STRICT:       0.40,   // extremely confident — same photo re-shot
  CONFIDENT:    0.50,   // same person, same day, similar lighting
  BALANCED:     0.55,   // recommended for classroom attendance
  LENIENT:      0.60,   // sensitive — accepts some false positives
};

let modelsLoaded = false;
let loadingPromise = null;

/* ==================================================================
   LOAD MODELS
   ================================================================== */
export async function loadFaceModels() {
  if (modelsLoaded) return;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    console.info('[face] loading models from', MODEL_URL);
    const start = Date.now();

    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
    ]);

    modelsLoaded = true;
    console.info(`[face] ✓ models loaded in ${Date.now() - start}ms`);
  })();

  try {
    await loadingPromise;
  } catch (e) {
    loadingPromise = null;
    console.error('[face] failed to load models:', e);
    throw new Error(
      'Face recognition models failed to load. ' +
      'Make sure the 7 files are in public/models/.'
    );
  }
}

export function areModelsLoaded() {
  return modelsLoaded;
}

/* ==================================================================
   CORE DETECTION — from any element (video or image)
   Returns { descriptor: Float32Array(128), box } or null.
   ================================================================== */
export async function detectFaceFromElement(element) {
  await loadFaceModels();

  const detection = await faceapi
    .detectSingleFace(
      element,
      new faceapi.TinyFaceDetectorOptions({
        inputSize: 320,          // up from 224 — better for small ESP32-CAM images
        scoreThreshold: 0.5,
      })
    )
    .withFaceLandmarks()
    .withFaceDescriptor();

  if (!detection) return null;

  return {
    descriptor: detection.descriptor,
    box: detection.detection.box,
    score: detection.detection.score,
  };
}

/* ==================================================================
   FROM A DATA URL OR AN IMAGE ELEMENT
   ================================================================== */
export async function detectFaceFromImage(src) {
  const url = typeof src === 'string' ? src : src.src;

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = async () => {
      try {
        const result = await detectFaceFromElement(img);
        resolve(result);
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = url;
  });
}

/* ==================================================================
   ⬇⬇⬇ NEW — ESP32-CAM BASE64 PIPELINE ⬇⬇⬇
   The ESP32-CAM uploads a raw base64 JPEG string (no data: prefix).
   These helpers normalize the input and route it through the same
   detection path used elsewhere.
   ================================================================== */

/**
 * Normalize any base64-ish string into a proper data URL.
 * Handles:
 *   - Already-prefixed data URLs         → "data:image/jpeg;base64,..."
 *   - Raw base64 with JPEG magic bytes   → "/9j/..."
 *   - Base64 without /9j/ prefix         → prepend /9j/ (best guess)
 */
export function normalizeBase64ToDataUrl(input) {
  if (!input || typeof input !== 'string') return null;

  if (input.startsWith('data:')) return input;

  if (input.startsWith('/9j/')) {
    return `data:image/jpeg;base64,${input}`;
  }

  if (input.startsWith('iVBOR')) {
    return `data:image/png;base64,${input}`;
  }

  // Fallback — assume JPEG
  return `data:image/jpeg;base64,${input}`;
}

/**
 * Detect a face in a base64 image and return a descriptor.
 * Used by the teacher's browser when the ESP32-CAM uploads.
 *
 * @param {string} base64Input   raw base64 OR data URL
 * @returns {Promise<Float32Array(128)|null>}
 */
export async function descriptorFromBase64(base64Input) {
  if (!base64Input) return null;
  const dataUrl = normalizeBase64ToDataUrl(base64Input);
  if (!dataUrl) return null;

  const result = await detectFaceFromImage(dataUrl);
  return result?.descriptor || null;
}

/**
 * Same as above but returns the full detection result
 * (descriptor + bounding box + score). Useful for showing
 * the teacher where the face was found in the image.
 */
export async function detectFromBase64(base64Input) {
  if (!base64Input) return null;
  const dataUrl = normalizeBase64ToDataUrl(base64Input);
  if (!dataUrl) return null;
  return detectFaceFromImage(dataUrl);
}

/**
 * Quick sanity check — does this base64 string look like a valid image?
 * Avoids wasting a detection attempt on corrupt uploads.
 */
export function isValidImageBase64(base64Input) {
  if (!base64Input || typeof base64Input !== 'string') return false;
  const s = base64Input.startsWith('data:') ? base64Input.split(',')[1] : base64Input;
  if (s.length < 100) return false;               // too small to be a face
  if (s.length > 2_000_000) return false;         // > ~1.5 MB is suspicious
  return true;
}

/* ==================================================================
   DESCRIPTOR COMPARISON
   ================================================================== */
export function compareDescriptors(a, b, opts = {}) {
  const threshold = opts.threshold ?? MATCH_THRESHOLD;

  if (!a || !b) {
    return {
      match: false,
      distance: Infinity,
      confidence: 0,
      threshold,
      reason: !a ? 'NO_LIVE' : 'NO_STORED',
    };
  }

  const d1 = toFloat32(a);
  const d2 = toFloat32(b);

  if (d1.length !== DESCRIPTOR_LENGTH || d2.length !== DESCRIPTOR_LENGTH) {
    return {
      match: false,
      distance: Infinity,
      confidence: 0,
      threshold,
      reason: 'INVALID_LENGTH',
    };
  }

  /* Euclidean distance — the standard face-api.js metric */
  let sum = 0;
  for (let i = 0; i < DESCRIPTOR_LENGTH; i++) {
    const diff = d1[i] - d2[i];
    sum += diff * diff;
  }
  const distance = Math.sqrt(sum);

  /* Confidence: face-api treats 0.6 as "same person boundary".
     Map distance → confidence so 0.5 ≈ 60%, 0.4 ≈ 80%, 0.3 ≈ 95% */
  const confidence = Math.max(0, Math.min(100, Math.round((1 - distance / 0.75) * 100)));

  return {
    match: distance < threshold,
    distance: Number(distance.toFixed(4)),
    confidence,
    threshold,
    reason: distance < threshold ? 'MATCH' : 'MISMATCH',
  };
}

/**
 * Convenience wrapper with a friendly message for UI display.
 */
export function verifyFace(liveDescriptor, storedDescriptor, opts = {}) {
  const result = compareDescriptors(liveDescriptor, storedDescriptor, opts);

  const threshold = opts.threshold ?? MATCH_THRESHOLD;
  if (result.reason === 'NO_LIVE') {
    return { ...result, message: 'No face detected in the captured image.' };
  }
  if (result.reason === 'NO_STORED') {
    return { ...result, message: 'No profile photo registered for this student.' };
  }
  if (result.reason === 'INVALID_LENGTH') {
    return { ...result, message: 'Face data is corrupted. Please re-register.' };
  }

  if (result.match) {
    return {
      ...result,
      message: `Face verified — ${result.confidence}% confidence.`,
    };
  }
  return {
    ...result,
    message:
      `Face does not match the registered photo ` +
      `(${result.confidence}% confidence, need ≥ ${Math.round(
        (1 - threshold / 0.75) * 100
      )}%).`,
  };
}

/**
 * Compare a live descriptor against multiple stored descriptors.
 * Returns the best match. Useful if a student has several registered photos.
 */
export function bestMatch(liveDescriptor, storedDescriptors, opts = {}) {
  if (!Array.isArray(storedDescriptors) || storedDescriptors.length === 0) {
    return { match: false, distance: Infinity, reason: 'NO_STORED', index: -1 };
  }

  let best = { distance: Infinity, index: -1, match: false };
  storedDescriptors.forEach((stored, i) => {
    const r = compareDescriptors(liveDescriptor, stored, opts);
    if (r.distance < best.distance) {
      best = { ...r, index: i };
    }
  });
  return best;
}

/* ==================================================================
   CONVERSION HELPERS — Firebase can't store Float32Array
   ================================================================== */
export function descriptorToArray(descriptor) {
  if (!descriptor) return null;
  return Array.from(toFloat32(descriptor));
}

export function arrayToDescriptor(arr) {
  if (!arr || !Array.isArray(arr) || arr.length !== DESCRIPTOR_LENGTH) return null;
  return new Float32Array(arr);
}

/* Legacy alias — kept for compatibility */
export const descriptorFromArray = arrayToDescriptor;

function toFloat32(x) {
  if (x instanceof Float32Array) return x;
  if (Array.isArray(x)) return new Float32Array(x);
  if (x && typeof x === 'object' && x.length) return new Float32Array(Object.values(x));
  return new Float32Array(0);
}

/* ==================================================================
   FACE THUMBNAIL — small image for human audit
   ================================================================== */
export function captureThumbnail(videoEl, size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(videoEl, 0, 0, size, size);
  return canvas.toDataURL('image/jpeg', 0.7);
}

export function captureThumbnailFromImage(imgEl, size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(imgEl, 0, 0, size, size);
  return canvas.toDataURL('image/jpeg', 0.7);
}

/**
 * Downscale a base64 image to a maximum dimension.
 * Keeps Firebase storage lean — ESP32-CAM JPEGs may be 20–40 KB base64.
 * The 128-D descriptor is what matters; the image is only for audit.
 */
export async function shrinkBase64(base64Input, maxSize = 240, quality = 0.7) {
  const dataUrl = normalizeBase64ToDataUrl(base64Input);
  if (!dataUrl) return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(maxSize / img.width, maxSize / img.height, 1);
      const canvas = document.createElement('canvas');
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

/* ==================================================================
   CONFIG EXPORT
   ================================================================== */
export const FACE_CONFIG = {
  MATCH_THRESHOLD,
  DESCRIPTOR_LENGTH,
  THRESHOLDS,
  MODEL_URL,
};