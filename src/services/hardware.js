/**
 * hardware.js
 * ---------------------------------------------------------------
 * Bridge between the React app and the physical hardware terminal.
 * ESP32-CAM writes to Firebase RTDB; this service subscribes and
 * delivers events to the app, then writes responses back.
 * ---------------------------------------------------------------
 */

import {
  ref,
  onChildAdded,
  onChildRemoved,
  set,
  remove,
  get,
  query,
  orderByChild,
  limitToLast,
} from 'firebase/database';
import { rtdb } from './firebase.js';

/* ==================================================================
   SIMULATOR — in-app testing without hardware
   ================================================================== */
const _simListeners = new Set();

export function onHardwareScan(cb) {
  _simListeners.add(cb);
  return () => _simListeners.delete(cb);
}

export function emitHardwareScan({ rfidUid, imageBase64 = null, deviceId, timestamp }) {
  const payload = {
    rfidUid: (rfidUid || '').trim().toUpperCase(),
    imageBase64,
    deviceId: deviceId || 'CLASSROOM_01',
    timestamp: timestamp || new Date().toISOString(),
  };
  _simListeners.forEach(cb => {
    try { cb(payload); }
    catch (e) { console.error('[hardware:sim] listener threw:', e); }
  });
  return payload;
}

/* ==================================================================
   REAL HARDWARE — Firebase RTDB subscription
   ================================================================== */

/**
 * Subscribe to live hardware events for a device.
 *
 * FIX: now includes an error callback — if the browser is blocked
 * by Firebase rules, you'll see a clear console message instead of
 * silent failure. This was the missing piece in diagnosing the
 * "poll timeout" issue.
 *
 * FIX: also listens for `onChildRemoved` so if the event disappears
 * before processing (e.g., another tab deleted it), you know.
 *
 * @param {string}   deviceId   e.g. "CLASSROOM_01"
 * @param {Function} onEvent    receives { key, rfidUid, imageBase64, deviceId, timestamp }
 * @param {Function} [onError]  optional — called if subscription fails
 * @returns {Function}          unsubscribe
 */
export function subscribeToHardwareEvents(deviceId, onEvent, onError = null) {
  if (!deviceId) {
    console.warn('[hardware] subscribe skipped — no deviceId');
    return () => {};
  }

  const path = `hardwareEvents/${deviceId}`;
  const eventsRef = ref(rtdb, path);

  console.info(`[hardware] subscribing to ${path}`);

  // ── Main listener — fires for each existing + new event ──
  const unsub = onChildAdded(
    eventsRef,
    (snap) => {
      if (!snap.exists()) return;

      const raw = snap.val();
      const event = {
        key: snap.key,
        rfidUid:     raw.rfidUid,
        imageBase64: raw.imageBase64 || null,
        deviceId:    raw.deviceId || deviceId,
        timestamp:   raw.timestamp,
        __receivedAt: Date.now(),
      };

      const imgLen = event.imageBase64?.length || 0;
      console.info(
        `[hardware] ⚡ event ${event.key} — ` +
        `RFID ${event.rfidUid || '(none)'} · image ${imgLen} chars`
      );

      try {
        onEvent(event);
      } catch (e) {
        console.error('[hardware] handler threw:', e);
      }
    },
    // ── FIX: error callback — surfaces permission denied, network errors ──
    (error) => {
      console.error('[hardware] ✗ subscription FAILED:', error?.code || '', error?.message || error);
      console.error(
        '[hardware] → Check: Firebase rules for "hardwareEvents" must allow reads. ' +
        'The subscribed user is:',
        // Don't import auth here to avoid circular deps — just hint
        '(check Firebase Console → Rules)'
      );
      if (onError) {
        try { onError(error); }
        catch (e) { console.error('[hardware] onError callback threw:', e); }
      }
    }
  );

  // ── Child removed — event deleted before processing ──
  const unsubRemoved = onChildRemoved(
    eventsRef,
    (snap) => {
      console.info(`[hardware] 🗑️ event ${snap.key} removed (already processed?)`);
    }
  );

  // Return combined unsubscribe
  return () => {
    console.info(`[hardware] unsubscribing from ${path}`);
    unsub();
    unsubRemoved();
  };
}

/**
 * Send a response back to the ESP32.
 * The ESP32 polls `hardwareResponses/<eventKey>` for up to 20s.
 *
 * @param {string} eventKey
 * @param {Object} payload    { status, lcd_line1, lcd_line2, ... }
 */
export async function pushHardwareResponse(eventKey, payload) {
  if (!eventKey) {
    console.warn('[hardware] pushHardwareResponse: no eventKey');
    return;
  }

  const safe = {
    ...payload,
    lcd_line1: truncate16(payload.lcd_line1 || 'Verifying...'),
    lcd_line2: truncate16(payload.lcd_line2 || ''),
    respondedAt: new Date().toISOString(),
  };

  try {
    await set(ref(rtdb, `hardwareResponses/${eventKey}`), safe);
    console.info(
      `[hardware] ← response ${eventKey} · ${safe.status} · ` +
      `"${safe.lcd_line1} / ${safe.lcd_line2}"`
    );
  } catch (e) {
    console.error(`[hardware] ✗ failed to write response ${eventKey}:`, e.message);
  }
}

/**
 * Delete a hardware event after processing.
 * Keeps Firebase lean — base64 images are ~10–20 KB each.
 */
export async function cleanupHardwareEvent(deviceId, eventKey) {
  if (!deviceId || !eventKey) return;
  try {
    await remove(ref(rtdb, `hardwareEvents/${deviceId}/${eventKey}`));
    console.info(`[hardware] ✓ cleaned up event ${eventKey}`);
  } catch (e) {
    console.warn('[hardware] cleanup failed:', e.message);
  }
}

/**
 * Clear ALL hardware events for a device.
 * Called on session close so pending events don't linger.
 */
export async function cleanupAllHardwareEvents(deviceId) {
  if (!deviceId) return;
  try {
    await remove(ref(rtdb, `hardwareEvents/${deviceId}`));
    console.info(`[hardware] ✓ cleared all events for ${deviceId}`);
  } catch (e) {
    console.warn('[hardware] clearAll failed:', e.message);
  }
}

/**
 * Clear all pending responses.
 * Called at end of session.
 */
export async function clearHardwareResponses() {
  try {
    await remove(ref(rtdb, 'hardwareResponses'));
    console.info('[hardware] cleared all responses');
  } catch (e) {
    console.warn('[hardware] clear responses failed:', e.message);
  }
}

/* ==================================================================
   DIAGNOSTICS — call from browser console to check health
   ================================================================== */

/**
 * Diagnose the hardware subscription setup.
 * Call from browser console: `await __hwDebug()`
 *
 * Reports:
 *  - Whether rules allow read/write to the hardware nodes
 *  - Whether events exist currently
 *  - Whether responses exist currently
 */
export async function diagnose(deviceId = 'CLASSROOM_01') {
  console.group('[hardware] DIAGNOSTICS');
  console.log('Device ID:', deviceId);

  // ── Test 1: can we READ hardwareEvents? ──
  try {
    const snap = await get(ref(rtdb, `hardwareEvents/${deviceId}`));
    const events = snap.exists() ? snap.val() : {};
    const keys = Object.keys(events);
    console.info(`✓ READ hardwareEvents/${deviceId} — ${keys.length} pending event(s)`);
    keys.forEach(k => {
      const ev = events[k];
      console.info(`   • ${k}: RFID=${ev.rfidUid || '(none)'} image=${ev.imageBase64?.length || 0} chars`);
    });
    if (keys.length === 0) {
      console.warn('   ⚠ No events pending. ESP32 needs to upload before browser can process.');
    }
  } catch (e) {
    console.error(`✗ READ hardwareEvents/${deviceId} FAILED:`, e.code || '', e.message);
  }

  // ── Test 2: can we WRITE hardwareResponses? ──
  const testKey = `__diag_${Date.now()}`;
  try {
    await set(ref(rtdb, `hardwareResponses/${testKey}`), {
      status: 'diagnostic',
      lcd_line1: 'Test OK',
      lcd_line2: '',
    });
    console.info('✓ WRITE hardwareResponses — test succeeded');
    await remove(ref(rtdb, `hardwareResponses/${testKey}`));
    console.info('✓ DELETE hardwareResponses — test succeeded');
  } catch (e) {
    console.error('✗ WRITE hardwareResponses FAILED:', e.code || '', e.message);
  }

  // ── Test 3: count existing responses ──
  try {
    const snap = await get(ref(rtdb, 'hardwareResponses'));
    const resp = snap.exists() ? snap.val() : {};
    const keys = Object.keys(resp);
    console.info(`ℹ hardwareResponses has ${keys.length} entries`);
    keys.slice(0, 5).forEach(k => {
      console.info(`   • ${k}: status=${resp[k].status || '(none)'}`);
    });
  } catch (e) {
    console.error('✗ READ hardwareResponses FAILED:', e.code || '', e.message);
  }

  console.groupEnd();
}

// Expose diagnostic globally so it can be run from DevTools
if (typeof window !== 'undefined') {
  window.__hwDebug = diagnose;
}

/* ==================================================================
   HELPERS
   ================================================================== */

function truncate16(s) {
  return String(s || '').substring(0, 16);
}

/* ==================================================================
   LEGACY
   ================================================================== */
export function connectHardware() { return () => {}; }

/* ==================================================================
   SCHEMAS
   ================================================================== */
export const HARDWARE_EVENT_SCHEMA = {
  rfidUid:     'string (uppercase hex, colon-separated)',
  imageBase64: 'string (raw JPEG base64, no data: prefix)',
  deviceId:    'string',
  timestamp:   'ISO-8601 string',
};

export const HARDWARE_RESPONSE_SCHEMA = {
  status:    'verified | failed | unknown_card | no_photo | not_enrolled | session_closed | session_paused',
  lcd_line1: 'string (16 chars max) — ESP32 displays this',
  lcd_line2: 'string (16 chars max) — ESP32 displays this',
  studentName: 'string (optional)',
  confidence:  'number (optional)',
  reason:      'string (optional)',
  respondedAt: 'ISO-8601 string',
};

export const ESP32_REFERENCE = {
  postUrl:  'hardwareEvents/<deviceId>.json',
  pollUrl:  'hardwareResponses/<eventKey>.json',
  pollDelay: 400,
  pollTimeout: 20000,
  jpegQuality: 12,
  frameSize: 'QVGA',
};