// src/services/attendance.js
// Firebase Realtime Database version.
// Cache subscriptions are now AUTH-AWARE — they fire only after
// onAuthStateChanged confirms a user, avoiding permission_denied
// errors on module load.

import { ref, get, set, update, push, onValue } from 'firebase/database';
import { getAuth, onAuthStateChanged } from 'firebase/auth';
import { rtdb } from './firebase.js';
import {
  pushNotification,
  notifySessionActivated,
  notifyAttendanceRecorded,
} from './notifications.js';
import {
  verifyFace,
  descriptorFromArray,
} from './faceRecognition.js';

/* ================================================================
   LIVE CACHE — feeds synchronous reads across the UI
   FIX: subscriptions now happen AFTER auth is confirmed
   ================================================================ */
let _sessions     = {};
let _students     = {};
let _classMembers = {};
let _classes      = {};

let _unsubs      = [];
let _cacheReady  = false;

/* Helper — attaches error callback so failures are visible */
const sub = (path, setter) => onValue(
  ref(rtdb, path),
  (s) => setter(s.exists() ? s.val() : {}),
  (err) => console.error(`[attendance] ${path} subscription failed:`, err?.message || err)
);

/* Setup all cache subscriptions — called only after auth confirmed */
function setupCache() {
  // Tear down any prior subs (defensive)
  _unsubs.forEach(u => { try { u(); } catch {} });
  _unsubs = [];

  console.info('[attendance] auth ready — subscribing to cache paths');

  _unsubs.push(sub('attendanceSessions', (v) => {
    _sessions = v;
    console.info('[attendance] ✓ attendanceSessions loaded:', Object.keys(v).length, 'sessions');
  }));
  _unsubs.push(sub('students', (v) => {
    _students = v;
    console.info('[attendance] ✓ students loaded:', Object.keys(v).length);
  }));
  _unsubs.push(sub('classMembers', (v) => { _classMembers = v; }));
  _unsubs.push(sub('classes', (v) => { _classes = v; }));

  _cacheReady = true;
}

/* Clear cache on sign-out */
function clearCache() {
  _unsubs.forEach(u => { try { u(); } catch {} });
  _unsubs = [];
  _sessions = {};
  _students = {};
  _classMembers = {};
  _classes = {};
  _cacheReady = false;
  console.info('[attendance] cache cleared — user signed out');
}

/* ─── Trigger setup when auth becomes available ─── */
try {
  const _auth = getAuth();
  onAuthStateChanged(_auth, (user) => {
    if (user) {
      console.info('[attendance] signed in as uid:', user.uid);
      setupCache();
    } else {
      console.info('[attendance] signed out');
      clearCache();
    }
  });
} catch (e) {
  console.error('[attendance] auth listener setup failed:', e.message);
  console.error('[attendance] → Make sure firebase/auth is configured and the app is initialized');
}

/* Export — lets UI check if cache is ready to avoid race conditions */
export function isCacheReady() {
  return _cacheReady;
}

/* ================================================================
   SESSION HELPERS
   ================================================================ */
export function getActiveSessionForClass(classId) {
  return Object.values(_sessions)
    .filter(s => s.classId === classId && (s.status === 'active' || s.status === 'paused'))
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))[0] || null;
}

export function getSessionById(id) {
  return _sessions[id] || null;
}

export async function activateSession({ classId, teacherId, date, startTime, duration, type }) {
  const clsSnap = await get(ref(rtdb, `classes/${classId}`));
  if (!clsSnap.exists()) throw new Error('Class not found.');
  const cls = clsSnap.val();

  const existing = getActiveSessionForClass(classId);
  if (existing) throw new Error('An active session already exists for this class.');

  const [h, m] = (startTime || '08:00').split(':').map(Number);
  const end = new Date();
  end.setHours(h, m + Number(duration || 60), 0, 0);

  const sessionsRef = push(ref(rtdb, 'attendanceSessions'));
  const id = sessionsRef.key;

  const session = {
    id,
    classId,
    teacherId,
    teacherName:  cls.teacherName || cls.teacherEmail || 'Unknown teacher',
    teacherEmail: cls.teacherEmail || '',
    className: cls.name,
    course: cls.courseName,
    courseCode: cls.courseCode,
    date,
    startTime,
    endTime: end.toTimeString().slice(0, 5),
    duration: Number(duration || 60),
    type: type || 'Lecture',
    status: 'active',
    createdAt: new Date().toISOString(),
  };

  await set(sessionsRef, session);

  /* Send emails to all students + parents (branded templates) */
  await notifySessionOpen(cls, session);

  return session;
}

export function setSessionStatus(sessionId, status) {
  update(ref(rtdb, `attendanceSessions/${sessionId}`), {
    status,
    updatedAt: new Date().toISOString(),
    ...(status === 'closed' ? { closedAt: new Date().toISOString() } : {}),
  }).catch(console.error);
}

/* ================================================================
   RFID & MEMBERSHIP LOOKUPS
   ================================================================ */
export function findStudentByRfid(rfidUid) {
  const norm = (rfidUid || '').trim().toUpperCase();
  return Object.values(_students)
    .find(s => (s.rfidUid || '').toUpperCase() === norm) || null;
}

export function isStudentInClass(studentUid, classId) {
  if (_classMembers?.[classId]?.[studentUid]) return true;
  const stu = _students?.[studentUid];
  if (stu?.classIds && stu.classIds[classId]) return true;
  return false;
}

export function classRoster(classId) {
  const map = new Map();

  /* 1. classMembers/<classId> */
  const members = _classMembers?.[classId] || {};
  Object.entries(members).forEach(([uid, m]) => {
    const s = _students[uid] || {};
    map.set(uid, {
      ...s,
      uid,
      status: m.status || s.status || 'pending',
      __source: 'classMembers',
    });
  });

  /* 2. students with classIds[classId] = true */
  Object.values(_students).forEach(s => {
    if (!s.uid || map.has(s.uid)) return;
    if (s.classIds?.[classId]) {
      map.set(s.uid, {
        ...s,
        status: s.status || 'pending',
        __source: 'students.classIds',
      });
    }
  });

  return Array.from(map.values());
}

/* ================================================================
   VERIFICATION TOKENS (QR)
   ================================================================ */
const TOKEN_TTL_MS = 2 * 60 * 1000; // 2 minutes

export function createVerificationToken({ session, student }) {
  const token =
    'VT' + Math.random().toString(36).slice(2, 8).toUpperCase() +
           Math.random().toString(36).slice(2, 5).toUpperCase();

  const now = Date.now();
  const record = {
    token,
    sessionId: session.id,
    classId: session.classId,
    course: session.course,
    studentUid: student.uid,
    studentId: student.studentId,
    studentName: student.fullName,
    rfidUid: student.rfidUid,
    deviceId: 'CLASSROOM_01',
    status: 'pending',
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + TOKEN_TTL_MS).toISOString(),
  };

  set(ref(rtdb, `verificationTokens/${token}`), record).catch(console.error);

  return record;
}

/* ================================================================
   THE CORE: DUAL VERIFICATION (QR-based)
   ================================================================ */
export async function consumeVerificationToken(token, authUid) {
  /* 1. Token */
  const tSnap = await get(ref(rtdb, `verificationTokens/${token}`));
  if (!tSnap.exists())
    return { ok: false, reason: 'INVALID_TOKEN', message: 'Verification token not found.' };
  const t = tSnap.val();

  if (t.status === 'verified')
    return { ok: false, reason: 'ALREADY_USED', message: 'This QR has already been used.' };
  if (t.status === 'expired')
    return { ok: false, reason: 'TOKEN_EXPIRED', message: 'This QR has expired.' };

  if (new Date(t.expiresAt).getTime() < Date.now()) {
    await update(ref(rtdb, `verificationTokens/${token}`), { status: 'expired' });
    return {
      ok: false,
      reason: 'TOKEN_EXPIRED',
      message: 'This QR has expired. Ask your teacher to rescan.',
    };
  }

  /* 2. Session */
  const sSnap = await get(ref(rtdb, `attendanceSessions/${t.sessionId}`));
  if (!sSnap.exists())
    return { ok: false, reason: 'NO_SESSION', message: 'Session not found.' };
  const session = sSnap.val();
  if (session.status === 'closed')
    return { ok: false, reason: 'SESSION_CLOSED',
             message: 'Attendance has been closed for this session.' };

  /* 3. Student on the card */
  const stSnap = await get(ref(rtdb, `students/${t.studentUid}`));
  if (!stSnap.exists())
    return { ok: false, reason: 'NO_STUDENT', message: 'Registered student not found.' };
  const student = stSnap.val();

  /* 4. DUAL IDENTITY COMPARISON */
  if (student.uid !== authUid) {
    await update(ref(rtdb, `verificationTokens/${token}`), {
      status: 'failed',
      failedAt: new Date().toISOString(),
      attemptedBy: authUid,
    });

    const attSnap = await get(ref(rtdb, `students/${authUid}`));
    const attacker = attSnap.exists() ? attSnap.val() : {};

    await recordFailure({
      session,
      token: t,
      attemptedBy: authUid,
      attemptedName: attacker.fullName || 'Unknown',
      reason: 'IDENTITY_MISMATCH',
    });

    return {
      ok: false,
      reason: 'IDENTITY_MISMATCH',
      message: `RFID card belongs to ${student.fullName} (${student.studentId}), ` +
               `but the authenticated account is different. Attendance rejected.`,
    };
  }

  /* 5. MATCH — record attendance */
  const existingSnap = await get(ref(rtdb, 'attendanceRecords'));
  if (existingSnap.exists()) {
    const already = Object.values(existingSnap.val()).find(
      r => r.sessionId === session.id &&
           r.studentUid === student.uid &&
           r.verificationStatus === 'verified'
    );
    if (already) {
      await update(ref(rtdb, `verificationTokens/${token}`), { status: 'verified' });
      return {
        ok: true,
        already: true,
        record: already,
        message: 'Attendance already recorded for this session.',
      };
    }
  }

  const record = await createAttendanceRecord({
    session,
    student,
    rfidUid: student.rfidUid,
    verificationMethod: 'RFID + QR Digital Identity',
    verificationStatus: 'verified',
    deviceId: t.deviceId,
  });

  await update(ref(rtdb, `verificationTokens/${token}`), {
    status: 'verified',
    verifiedAt: new Date().toISOString(),
  });

  /* Send parent notification (branded template) */
  await notifyAttendanceSuccess({ session, student, record });

  return { ok: true, record, message: 'Identity verified. Attendance recorded.' };
}

/* ================================================================
   FACE VERIFICATION VIA TOKEN — student self-verify flow
   Used by VerifyFace.jsx when a student opens the verification link.
   ================================================================ */
export async function verifyFaceForToken({
  token,
  descriptor,
  thumbnail,
  authUid,
  verifiedByTeacher = false,
}) {
  /* 0. Descriptor must be present */
  if (!descriptor) {
    return { ok: false, reason: 'NO_DESCRIPTOR', message: 'No face data received.' };
  }

  /* 1. Token */
  const tSnap = await get(ref(rtdb, `verificationTokens/${token}`));
  if (!tSnap.exists()) {
    return { ok: false, reason: 'INVALID_TOKEN', message: 'Verification link not found.' };
  }
  const t = tSnap.val();

  if (t.status === 'verified') {
    return { ok: false, reason: 'ALREADY_USED', message: 'This verification was already used.' };
  }
  if (t.status === 'expired') {
    return { ok: false, reason: 'TOKEN_EXPIRED', message: 'This verification link has expired.' };
  }
  if (new Date(t.expiresAt).getTime() < Date.now()) {
    await update(ref(rtdb, `verificationTokens/${token}`), { status: 'expired' });
    return {
      ok: false,
      reason: 'TOKEN_EXPIRED',
      message: 'This link expired. Ask your teacher to scan again.',
    };
  }

  /* 2. Session */
  const sSnap = await get(ref(rtdb, `attendanceSessions/${t.sessionId}`));
  if (!sSnap.exists()) {
    return { ok: false, reason: 'NO_SESSION', message: 'Session not found.' };
  }
  const session = sSnap.val();

  if (session.status === 'closed') {
    return {
      ok: false,
      reason: 'SESSION_CLOSED',
      message: 'Attendance for this session is closed.',
    };
  }
  if (session.status === 'paused') {
    return {
      ok: false,
      reason: 'SESSION_PAUSED',
      message: 'Session is paused. Wait for your teacher.',
    };
  }

  /* 3. Student */
  const stSnap = await get(ref(rtdb, `students/${t.studentUid}`));
  if (!stSnap.exists()) {
    return { ok: false, reason: 'NO_STUDENT', message: 'Student record not found.' };
  }
  const student = stSnap.val();

  /* 4. Identity check */
  if (!verifiedByTeacher && authUid && authUid !== t.studentUid) {
    await update(ref(rtdb, `verificationTokens/${token}`), {
      status: 'failed',
      failedAt: new Date().toISOString(),
      attemptedBy: authUid,
      reason: 'IDENTITY_MISMATCH',
    });
    return {
      ok: false,
      reason: 'IDENTITY_MISMATCH',
      message: 'This verification link belongs to a different student.',
    };
  }

  /* 5. Face descriptor on file */
  if (
    !student.faceDescriptor ||
    !Array.isArray(student.faceDescriptor) ||
    student.faceDescriptor.length !== 128
  ) {
    return {
      ok: false,
      reason: 'NO_FACE_ON_FILE',
      message: 'No face photo on file. Please register your face first.',
    };
  }

  /* 6. Normalize live descriptor */
  let liveDesc;
  if (
    descriptor?.descriptor &&
    (Array.isArray(descriptor.descriptor) || descriptor.descriptor instanceof Float32Array)
  ) {
    liveDesc = descriptor;
  } else if (Array.isArray(descriptor) || descriptor instanceof Float32Array) {
    liveDesc = descriptorFromArray(Array.from(descriptor));
  } else {
    return {
      ok: false,
      reason: 'INVALID_DESCRIPTOR',
      message: 'Could not read face data from the capture.',
    };
  }

  const storedDesc = descriptorFromArray(student.faceDescriptor);
  if (!storedDesc) {
    return {
      ok: false,
      reason: 'DESCRIPTOR_ERROR',
      message: 'Could not process stored face data.',
    };
  }

  /* 7. Face comparison */
  const result = verifyFace(liveDesc, storedDesc, { threshold: 0.55 });
  console.info(
    `[attendance] verifyFaceForToken — ${student.fullName}: ` +
    `distance=${result.distance}, confidence=${result.confidence}%, match=${result.match}`
  );

  if (!result.match) {
    await update(ref(rtdb, `verificationTokens/${token}`), {
      status: 'failed',
      failedAt: new Date().toISOString(),
      reason: 'FACE_MISMATCH',
    });
    return {
      ok: false,
      reason: 'FACE_MISMATCH',
      message: `Face did not match (${result.confidence}% confidence). Try again or update your photo.`,
    };
  }

  /* 8. Idempotent */
  const existingSnap = await get(ref(rtdb, 'attendanceRecords'));
  if (existingSnap.exists()) {
    const already = Object.values(existingSnap.val()).find(
      r =>
        r.sessionId === session.id &&
        r.studentUid === student.uid &&
        r.verificationStatus === 'verified'
    );
    if (already) {
      await update(ref(rtdb, `verificationTokens/${token}`), { status: 'verified' });
      return {
        ok: true,
        already: true,
        record: already,
        message: 'Your attendance is already recorded for this session.',
      };
    }
  }

  /* 9. Create attendance record */
  const record = await createAttendanceRecord({
    session,
    student,
    rfidUid: student.rfidUid || t.rfidUid || '',
    verificationMethod: 'Face Verification',
    verificationStatus: 'verified',
    deviceId: t.deviceId || 'CLASSROOM_01',
    note: `Face distance ${result.distance}, confidence ${result.confidence}%`,
  });

  /* 10. Mark token verified */
  await update(ref(rtdb, `verificationTokens/${token}`), {
    status: 'verified',
    verifiedAt: new Date().toISOString(),
  });

  /* 11. Notify */
  try {
    await notifyAttendanceSuccess({ session, student, record });
  } catch (e) {
    console.warn('[attendance] notifyAttendanceSuccess failed:', e.message);
  }

  return {
    ok: true,
    record,
    confidence: result.confidence,
    message: 'Face verified. Attendance recorded.',
  };
}

/* ================================================================
   RECORD WRITERS
   ================================================================ */
export async function createAttendanceRecord({
  session, student, rfidUid, verificationMethod,
  verificationStatus, deviceId, note,
}) {
  const recRef = push(ref(rtdb, 'attendanceRecords'));
  const now = new Date();

  const rec = {
    id: recRef.key,
    sessionId: session.id,
    classId: session.classId,
    course: session.course,
    courseCode: session.courseCode,
    studentUid: student.uid,
    studentId: student.studentId,
    studentName: student.fullName,
    date: session.date,
    time: now.toTimeString().slice(0, 8),
    timestamp: now.toISOString(),
    rfidUid: rfidUid || '',
    verificationMethod,
    verificationStatus,
    deviceId: deviceId || 'CLASSROOM_01',
    note: note || null,
  };

  await set(recRef, rec);
  return rec;
}

async function recordFailure({ session, token, attemptedBy, attemptedName, reason }) {
  await createAttendanceRecord({
    session,
    student: {
      uid: token.studentUid,
      studentId: token.studentId,
      fullName: token.studentName,
    },
    rfidUid: token.rfidUid,
    verificationMethod: 'RFID + QR Digital Identity',
    verificationStatus: 'rejected',
    deviceId: token.deviceId,
    note: `${reason}: presented card of ${token.studentName}, authenticated as ${attemptedName}`,
  });

  await pushNotification({
    toUid: session.teacherId,
    title: 'Verification failed',
    message: `Identity mismatch on ${session.course}: RFID ${token.rfidUid} ` +
             `(${token.studentName}) presented while authenticated as ${attemptedName}.`,
    type: 'error',
    meta: { sessionId: session.id, reason },
  });
}

export function finalizeUnknownCard({ rfidUid, session, deviceId }) {
  (async () => {
    const recRef = push(ref(rtdb, 'attendanceRecords'));
    await set(recRef, {
      id: recRef.key,
      sessionId: session.id,
      classId: session.classId,
      course: session.course,
      courseCode: session.courseCode,
      studentUid: null,
      studentId: null,
      studentName: 'Unknown card',
      date: session.date,
      time: new Date().toTimeString().slice(0, 8),
      timestamp: new Date().toISOString(),
      rfidUid,
      verificationMethod: 'RFID only',
      verificationStatus: 'rejected',
      deviceId: deviceId || 'CLASSROOM_01',
      note: 'UNKNOWN_RFID: card not registered to any student',
    });
  })().catch(console.error);
}

/* ================================================================
   NOTIFICATIONS
   ================================================================ */
async function notifySessionOpen(cls, session) {
  try {
    const [studentsSnap, membersSnap] = await Promise.all([
      get(ref(rtdb, 'students')),
      get(ref(rtdb, `classMembers/${cls.id}`)),
    ]);

    const students     = studentsSnap.exists() ? studentsSnap.val() : {};
    const classMembers = membersSnap.exists() ? membersSnap.val() : {};

    console.info(
      `[attendance] session opened for ${cls.name} — ` +
      `notifying ${Object.keys(classMembers).length} members + ` +
      `${Object.values(students).filter(s => s.classIds?.[cls.id]).length} legacy`
    );

    await notifySessionActivated({
      session,
      classDoc: cls,
      students,
      classMembers,
    });

    console.info('[attendance] ✓ session notifications dispatched');
  } catch (e) {
    console.error('[attendance] session notification failed:', e.message);
  }
}

async function notifyAttendanceSuccess({ session, student, record }) {
  try {
    await pushNotification({
      toUid: student.uid,
      title: 'Attendance recorded',
      message: `Your attendance for ${session.course} on ${session.date} ` +
               `has been successfully recorded at ${record.time.slice(0, 5)}.`,
      type: 'success',
      meta: { sessionId: session.id, recordId: record.id },
    });
  } catch (e) {
    console.warn('[attendance] student in-app notification failed:', e.message);
  }

  try {
    console.info(
      `[attendance] sending attendance-recorded email to parent of ${student.fullName}`
    );
    await notifyAttendanceRecorded({ session, student, record });
    console.info('[attendance] ✓ parent notification dispatched');
  } catch (e) {
    console.error('[attendance] parent notification failed:', e.message);
  }
}
/* ================================================================
   FACE PHOTO UPDATE — SECURE VERSION
   Blocks "photo swap" attacks: new photo MUST match the currently
   stored descriptor. Attacker can't change the photo to theirs.
   ================================================================ */
export async function updateStudentFace({
  uid,
  newDescriptor,              // Float32Array or number[128]
  requirePassword = null,     // optional: pass current password for extra check
  allowFirstTime = true,      // first-time registration allowed
}) {
  if (!uid || !newDescriptor) {
    return { ok: false, message: 'Missing uid or newDescriptor' };
  }

  // Normalize new descriptor
  let newDesc;
  try {
    newDesc = newDescriptor instanceof Float32Array
      ? newDescriptor
      : new Float32Array(Array.from(newDescriptor));
  } catch (e) {
    return { ok: false, message: 'Invalid face data' };
  }
  if (newDesc.length !== 128) {
    return { ok: false, message: `Invalid descriptor length: ${newDesc.length}` };
  }

  // ── Load current student record ──
  const snap = await get(ref(rtdb, `students/${uid}`));
  if (!snap.exists()) {
    return { ok: false, message: 'Student record not found' };
  }
  const student = snap.val();

  // ── Check if there's an existing descriptor ──
  const hasOldFace =
    Array.isArray(student.faceDescriptor) &&
    student.faceDescriptor.length === 128;

  // ── First-time registration: allowed (no old face to compare) ──
  if (!hasOldFace) {
    if (!allowFirstTime) {
      return {
        ok: false,
        message: 'First face registration requires teacher approval.',
        reason: 'FIRST_TIME_BLOCKED',
      };
    }

    await update(ref(rtdb, `students/${uid}`), {
      faceDescriptor: Array.from(newDesc),
      faceUpdatedAt: new Date().toISOString(),
      faceUpdateCount: 1,
      faceRegistrationType: 'first',
    });

    console.info(`[attendance] ✓ First face registration for ${student.fullName || uid}`);
    return { ok: true, message: 'Face registered. You can now use the terminal.' };
  }

  // ── SUBSEQUENT UPDATES: new photo MUST match old photo ──
  const oldDesc = descriptorFromArray(student.faceDescriptor);
  if (!oldDesc) {
    return { ok: false, message: 'Stored face data is corrupted. Contact a teacher.' };
  }

  // 0.40 = strict — the new photo must clearly be the same person
  const result = verifyFace(newDesc, oldDesc, { threshold: 0.40 });

  console.info(
    `[attendance] face update check — ${student.fullName || uid}: ` +
    `distance=${result.distance.toFixed(4)} threshold=0.4 match=${result.match}`
  );

  // ── Face-match failed → BLOCK THE UPDATE ──
  if (!result.match) {
    // Log the attempt
    await pushNotification({
      toUid: uid,
      title: 'Face update rejected',
      message:
        `A face update attempt did not match your currently registered photo ` +
        `(distance ${result.distance.toFixed(3)} — threshold 0.40). ` +
        `If your appearance has changed, ask your teacher to help update your photo.`,
      type: 'error',
      meta: { studentUid: uid, distance: result.distance, reason: 'PHOTO_SWAP_BLOCKED' },
    });

    // Also notify the teacher — evidence of tampering
    try {
      const teacherQuery = await get(ref(rtdb, `students/${uid}/teacherId`));
      if (teacherQuery.exists()) {
        await pushNotification({
          toUid: teacherQuery.val(),
          title: 'Face update blocked — possible tampering',
          message:
            `${student.fullName || uid} attempted to update their photo but ` +
            `the new photo did NOT match the stored one (distance ${result.distance.toFixed(3)}). ` +
            `This may indicate a photo-swap attempt.`,
          type: 'error',
          meta: { studentUid: uid, action: 'PHOTO_SWAP_ATTEMPT_BLOCKED' },
        });
      }
    } catch {}

    return {
      ok: false,
      reason: 'PHOTO_MISMATCH',
      distance: result.distance,
      message:
        `New photo does not match your current registered photo ` +
        `(distance ${result.distance.toFixed(3)}, threshold 0.40). ` +
        `If your appearance has changed, ask a teacher for assistance.`,
    };
  }

  // ── Same person confirmed — allow update ──
  const now = new Date().toISOString();
  const history = student.faceUpdateHistory || {};
  history[Date.now()] = {
    at: now,
    oldDescriptorHash: hashDescriptor(oldDesc),
    distance: result.distance,
    method: 'self-update',
  };

  await update(ref(rtdb, `students/${uid}`), {
    faceDescriptor: Array.from(newDesc),
    faceUpdatedAt: now,
    faceUpdateCount: (student.faceUpdateCount || 0) + 1,
    faceUpdateHistory: history,
  });

  console.info(`[attendance] ✓ Face updated for ${student.fullName || uid} (distance=${result.distance.toFixed(4)})`);

  // Notify teacher of change (optional — can be disabled)
  try {
    const teacherQuery = await get(ref(rtdb, `students/${uid}/teacherId`));
    if (teacherQuery.exists()) {
      await pushNotification({
        toUid: teacherQuery.val(),
        title: 'Student updated face photo',
        message: `${student.fullName || uid} updated their face photo (distance ${result.distance.toFixed(3)} — verified same person).`,
        type: 'info',
        meta: { studentUid: uid, action: 'FACE_UPDATE' },
      });
    }
  } catch {}

  return {
    ok: true,
    message: 'Face photo updated successfully.',
    distance: result.distance,
  };
}

/* Simple non-cryptographic hash for audit logging */
function hashDescriptor(desc) {
  let h = 0;
  for (let i = 0; i < desc.length; i++) {
    h = ((h << 5) - h) + Math.round(desc[i] * 10000);
    h = h & h;
  }
  return h.toString(16);
}