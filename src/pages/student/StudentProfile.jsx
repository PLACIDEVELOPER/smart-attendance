import { useEffect, useRef, useState } from 'react';
import { ref, update } from 'firebase/database';
import { rtdb } from '../../services/firebase.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useDB } from '../../context/DBContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, StatusBadge, Avatar } from '../../components/ui.jsx';
import { studentNav } from './_nav.js';
import { pushNotification } from '../../services/notifications.js';
import { useToast } from '../../context/ToastContext.jsx';
import {
  loadFaceModels,
  detectFaceFromImage,
  descriptorToArray,
  verifyFace,
  descriptorFromArray,
} from '../../services/faceRecognition.js';
import {
  Camera, Upload, Check, AlertCircle, X, Loader,
  ScanFace, ShieldCheck, Fingerprint, Lock, User as UserIcon,
  Calendar, ShieldAlert, Layers,
} from 'lucide-react';

/* ────────────────────────────────────────────────────────────
   CONSTANTS
   ──────────────────────────────────────────────────────────── */
const FACE_UPDATE_THRESHOLD = 0.50;    // strict — same person
const MAX_TEMPLATES = 5;                // cap at 5 angles

/* ────────────────────────────────────────────────────────────
   HELPER — compare live descriptor to all stored templates
   Returns the best (minimum) distance
   ──────────────────────────────────────────────────────────── */
function bestDistanceToTemplates(liveDesc, templates) {
  if (!Array.isArray(templates) || templates.length === 0) return Infinity;
  let best = Infinity;
  const distances = [];
  for (const t of templates) {
    if (!Array.isArray(t) || t.length !== 128) { distances.push(Infinity); continue; }
    let sumSq = 0;
    for (let i = 0; i < 128; i++) {
      const d = liveDesc[i] - t[i];
      sumSq += d * d;
    }
    const dist = Math.sqrt(sumSq);
    distances.push(dist);
    if (dist < best) best = dist;
  }
  return { best, distances };
}

export default function StudentProfile() {
  const ctx = useDB();
  const { session } = useAuth();
  const toast = useToast();

  const me = ctx.get(`students/${session?.uid}`) || {};

  const [cameraOpen, setCameraOpen]       = useState(false);
  const [photoBusy, setPhotoBusy]         = useState(false);
  const [photoError, setPhotoError]       = useState('');
  const [localPreview, setLocalPreview]   = useState(null);
  const [lastBlock, setLastBlock]         = useState(null);
  const [isAddingAngle, setIsAddingAngle] = useState(false);   // ⭐ mode for adding templates
  const videoRef  = useRef(null);
  const streamRef = useRef(null);

  useEffect(() => {
    loadFaceModels().catch(e => {
      console.warn('[StudentProfile] face model preload failed:', e.message);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  /* ─────────────────────────────────────────────────────
     CAMERA
     ───────────────────────────────────────────────────── */
  async function openCamera(addingAngle = false) {
    setPhotoError('');
    setIsAddingAngle(addingAngle);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: 640, height: 480 },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) videoRef.current.srcObject = stream;
      }, 100);
    } catch (e) {
      setPhotoError('Camera unavailable. Use "Upload photo" instead.');
      console.warn('[StudentProfile] camera error:', e);
    }
  }

  function closeCamera() {
    setCameraOpen(false);
    setIsAddingAngle(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
  }

  async function capturePhoto() {
    if (!videoRef.current) return;
    setPhotoBusy(true);
    setPhotoError('');
    try {
      const canvas = document.createElement('canvas');
      canvas.width  = videoRef.current.videoWidth;
      canvas.height = videoRef.current.videoHeight;
      canvas.getContext('2d').drawImage(videoRef.current, 0, 0);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);

      const result = await detectFaceFromImage(dataUrl);
      if (!result?.descriptor) {
        setPhotoError('No face detected. Try again with better lighting.');
        setPhotoBusy(false);
        return;
      }

      await savePhoto(dataUrl, result.descriptor, isAddingAngle);
      closeCamera();
    } catch (e) {
      setPhotoError(e.message || 'Could not process photo.');
    } finally {
      setPhotoBusy(false);
    }
  }

  async function handlePhotoUpload(file) {
    if (!file) return;
    setPhotoBusy(true);
    setPhotoError('');
    try {
      const reader = new FileReader();
      const dataUrl = await new Promise((resolve, reject) => {
        reader.onload  = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const result = await detectFaceFromImage(dataUrl);
      if (!result?.descriptor) {
        setPhotoError('No face detected in this image. Try a clearer photo.');
        setPhotoBusy(false);
        return;
      }

      await savePhoto(dataUrl, result.descriptor, false);
    } catch (e) {
      setPhotoError(e.message || 'Could not process photo.');
    } finally {
      setPhotoBusy(false);
    }
  }

  /* ─────────────────────────────────────────────────────
     SAVE PHOTO — MULTI-TEMPLATE + PHOTO-SWAP PROTECTION
     
     Security behavior:
       1. On FIRST registration (no templates) → save freely
       2. On UPDATE (templates exist) → new photo MUST match
          at least one existing template (best distance < 0.40)
       3. On "add angle" mode → new photo must match EXISTING
          templates, then gets APPENDED to the array
     ───────────────────────────────────────────────────── */
  async function savePhoto(dataUrl, faceDescriptor, isAddAngle) {
    /* Normalize descriptor */
    let newDesc;
    try {
      newDesc = faceDescriptor instanceof Float32Array
        ? faceDescriptor
        : new Float32Array(Array.from(faceDescriptor));
    } catch {
      throw new Error('Invalid face data — please try again.');
    }
    if (newDesc.length !== 128) {
      throw new Error(`Invalid face descriptor (got ${newDesc.length}, need 128).`);
    }

    /* Build existing template array */
    const existingTemplates = Array.isArray(me.faceDescriptors) && me.faceDescriptors.length > 0
      ? me.faceDescriptors
      : (Array.isArray(me.faceDescriptor) && me.faceDescriptor.length === 128
          ? [me.faceDescriptor]
          : []);

    const hasExisting = existingTemplates.length > 0;

    let updateType = isAddAngle ? 'add-angle' : (hasExisting ? 'self-update' : 'first-registration');
    let distanceCheck = null;
    let templateCount = existingTemplates.length;

    /* ── SECURITY CHECK: any update must match existing templates ── */
    if (hasExisting) {
      const { best, distances } = bestDistanceToTemplates(newDesc, existingTemplates);

      console.info('[StudentProfile] face update check:', {
        bestDistance: best.toFixed(4),
        allDistances: distances.map(d => Number.isFinite(d) ? d.toFixed(4) : 'inf'),
        templateCount: existingTemplates.length,
        threshold: FACE_UPDATE_THRESHOLD,
        match: best < FACE_UPDATE_THRESHOLD,
      });

      if (best >= FACE_UPDATE_THRESHOLD) {
        /* ── BLOCKED — different person ── */
        const distStr = best.toFixed(3);
        const msg =
          `Your new photo does not match your currently registered photo ` +
          `(best distance ${distStr}, threshold ${FACE_UPDATE_THRESHOLD.toFixed(2)}). ` +
          `Your photo was NOT changed. If your appearance has changed ` +
          `significantly, ask your teacher for assistance.`;

        setLastBlock({
          at: new Date().toISOString(),
          distance: best,
          message: msg,
        });

        try {
          await pushNotification({
            toUid: session.uid,
            title: 'Face update blocked',
            message: msg,
            type: 'error',
            meta: {
              action: 'PHOTO_SWAP_BLOCKED',
              distance: best,
              threshold: FACE_UPDATE_THRESHOLD,
            },
          });

          const classIds = Object.keys(me.classIds || {});
          await Promise.allSettled(
            classIds.map(async (classId) => {
              const cls = ctx.get(`classes/${classId}`);
              if (!cls?.teacherId) return;
              await pushNotification({
                toUid: cls.teacherId,
                title: 'Face update blocked — possible tampering',
                message:
                  `${me.fullName || session.uid} tried to update their face photo, ` +
                  `but the new photo does NOT match any of the ${existingTemplates.length} ` +
                  `stored templates (best distance ${distStr}). ` +
                  `This may indicate a photo-swap attempt.`,
                type: 'error',
                meta: {
                  studentUid: session.uid,
                  classId,
                  action: 'PHOTO_SWAP_ATTEMPT',
                  distance: best,
                },
              });
            })
          );
        } catch (e) {
          console.warn('[StudentProfile] block notification failed:', e.message);
        }

        throw new Error(msg);
      }

      distanceCheck = best;
    }

    /* Downscale for storage */
    const resized = await new Promise(resolve => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const scale = Math.min(400 / img.width, 400 / img.height, 1);
        canvas.width  = img.width  * scale;
        canvas.height = img.height * scale;
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });

    setLocalPreview(resized);

    /* Build new templates array */
    const newTemplates = [...existingTemplates, descriptorToArray(newDesc)];
    if (newTemplates.length > MAX_TEMPLATES) {
      newTemplates.shift();   // drop oldest
    }
    templateCount = newTemplates.length;

    /* Write to Firebase */
    try {
      const now = new Date().toISOString();
      const updateCount = (me.faceUpdateCount || 0) + 1;
      const history = me.faceUpdateHistory || {};
      history[Date.now()] = {
        at: now,
        type: updateType,
        ...(distanceCheck !== null
          ? { distance: Number(distanceCheck.toFixed(4)) }
          : {}),
        templateCount,
      };

      await update(ref(rtdb, `students/${session.uid}`), {
        profilePhoto: resized,
        faceDescriptor: descriptorToArray(newDesc),      // latest (legacy)
        faceDescriptors: newTemplates,                    // ⭐ multi-template
        faceTemplateCount: templateCount,
        faceRegisteredAt: now,
        faceUpdateCount: updateCount,
        faceUpdateHistory: history,
      });

      /* Notify teacher */
      try {
        const classIds = Object.keys(me.classIds || {});
        const notifs = classIds.map(async (classId) => {
          const cls = ctx.get(`classes/${classId}`);
          if (!cls?.teacherId) return;
          const titleMap = {
            'first-registration': 'Student registered face photo',
            'self-update': 'Student updated face photo',
            'add-angle': 'Student added face angle',
          };
          const messageMap = {
            'first-registration':
              `${me.fullName || 'A student'} registered their face for the first time.`,
            'self-update':
              `${me.fullName || 'A student'} updated their profile photo ` +
              `(verified same person, distance ${distanceCheck?.toFixed(3)}).`,
            'add-angle':
              `${me.fullName || 'A student'} added a new face angle ` +
              `(${templateCount} templates now stored).`,
          };
          await pushNotification({
            toUid: cls.teacherId,
            title: titleMap[updateType],
            message: messageMap[updateType],
            type: 'info',
            meta: { studentUid: session.uid, classId, updateType, templateCount },
          });
        });
        await Promise.allSettled(notifs);
      } catch (e) {
        console.warn('[StudentProfile] teacher notification failed:', e.message);
      }

      /* Success toast */
      setLastBlock(null);
      const toastTitle =
        updateType === 'self-update'  ? 'Photo updated' :
        updateType === 'add-angle'    ? 'Angle added' :
                                        'Face registered';
      const toastMsg =
        updateType === 'add-angle'
          ? `${templateCount} angle templates stored. Recognition is now more reliable.`
          : updateType === 'self-update'
          ? 'Your face verification photo has been updated.'
          : 'Your face is now registered for attendance.';

      toast(toastTitle, toastMsg, 'success');
    } catch (e) {
      console.error('[StudentProfile] save failed:', e);
      setLocalPreview(null);
      throw e;
    }
  }

  /* ─────────────────────────────────────────────────────
     RENDER STATE
     ───────────────────────────────────────────────────── */
  const currentPhoto = localPreview || me.profilePhoto;

  /* Count templates — supports both old and new schema */
  const templateCount = Array.isArray(me.faceDescriptors) && me.faceDescriptors.length > 0
    ? me.faceDescriptors.length
    : (Array.isArray(me.faceDescriptor) && me.faceDescriptor.length === 128 ? 1 : 0);
  const hasFaceRegistered = templateCount > 0;
  const templateColors = ['green', 'green', 'blue', 'orange', 'gray'];

  const rows = [
    ['Full name',        me.fullName],
    ['Student ID',       me.studentId],
    ['Email',            me.email],
    ['Telephone',        me.phone],
    ['Gender',           me.gender || '—'],
    ['Program',          me.program || '—'],
    ['Year of study',    me.yearOfStudy || '—'],
    ['RFID UID',         me.rfidUid],
    ['Parent / guardian', me.parentName],
    ['Parent telephone', me.parentPhone],
    ['Parent email',     me.parentEmail || '—'],
  ];

  return (
    <AppLayout
      title="My profile"
      subtitle="Your registered identity in the system"
      nav={studentNav}
    >
      {/* Face photo card */}
      <Card
        title="Face verification photo"
        subtitle="Used to verify your identity at every attendance scan"
      >
        {/* Blocked attempt warning */}
        {lastBlock && (
          <div
            style={{
              background: 'rgba(220,38,38,.08)',
              border: '1px solid var(--red)',
              borderRadius: 10,
              padding: 12,
              marginBottom: 16,
              display: 'flex',
              gap: 10,
              alignItems: 'flex-start',
            }}
          >
            <ShieldAlert size={18} style={{ color: 'var(--red)', flexShrink: 0, marginTop: 2 }} />
            <div className="small" style={{ color: 'var(--red-dark)', lineHeight: 1.5 }}>
              <b>Photo update was blocked</b> — your registered photo did not match the new
              one (distance {lastBlock.distance.toFixed(3)}). Your photo was{' '}
              <b>not changed</b>. If your appearance has changed, contact your teacher.
            </div>
          </div>
        )}

        <div className="row" style={{ gap: 24, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          {/* Photo preview */}
          <div style={{ flexShrink: 0 }}>
            {currentPhoto ? (
              <div style={{ position: 'relative' }}>
                <img
                  src={currentPhoto}
                  alt="Profile"
                  style={{
                    width: 176, height: 176,
                    objectFit: 'cover',
                    borderRadius: '50%',
                    border: `4px solid ${hasFaceRegistered ? 'var(--green)' : 'var(--orange)'}`,
                    boxShadow: '0 8px 24px rgba(15,37,71,.12)',
                  }}
                />
                {hasFaceRegistered && (
                  <div
                    style={{
                      position: 'absolute',
                      bottom: 4, right: 4,
                      width: 38, height: 38,
                      borderRadius: '50%',
                      background: 'var(--green)',
                      border: '3px solid #fff',
                      display: 'grid', placeItems: 'center',
                      color: '#fff',
                      boxShadow: '0 2px 6px rgba(0,0,0,.15)',
                    }}
                  >
                    <Check size={18} strokeWidth={3} />
                  </div>
                )}
              </div>
            ) : (
              <div
                style={{
                  width: 176, height: 176,
                  borderRadius: '50%',
                  background: 'var(--gray-100)',
                  display: 'grid', placeItems: 'center',
                  color: 'var(--gray-400)',
                  border: '4px dashed var(--gray-300)',
                }}
              >
                <ScanFace size={64} />
              </div>
            )}
          </div>

          {/* Status + actions */}
          <div style={{ flex: 1, minWidth: 280 }}>
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontWeight: 700, fontSize: 20, color: 'var(--navy-800)' }}>
                {me.fullName || 'Student'}
              </div>
              <div className="small muted" style={{ marginTop: 4 }}>
                {me.studentId} · {me.program}
              </div>
            </div>

            <div className="row" style={{ gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
              <StatusBadge status={me.status} />
              {hasFaceRegistered ? (
                <span className="badge green">
                  <Check size={11} /> Face registered
                </span>
              ) : (
                <span className="badge red">
                  <AlertCircle size={11} /> No face photo
                </span>
              )}
              {/* ⭐ NEW: template count badge */}
              {hasFaceRegistered && (
                <span
                  className={`badge ${templateCount >= 3 ? 'blue' : 'orange'}`}
                  title="Number of face angle templates stored — more is better"
                >
                  <Layers size={10} /> {templateCount} template{templateCount === 1 ? '' : 's'}
                </span>
              )}
              {me.faceRegisteredAt && (
                <span className="badge gray">
                  <Calendar size={10} />{' '}
                  {new Date(me.faceRegisteredAt).toLocaleDateString()}
                </span>
              )}
              {me.faceUpdateCount > 1 && (
                <span className="badge gray" title="Number of times you've changed this photo">
                  Updated {me.faceUpdateCount}×
                </span>
              )}
            </div>

            <div className="small muted" style={{ lineHeight: 1.65, marginBottom: 16 }}>
              {hasFaceRegistered ? (
                <>
                  This photo is compared against the classroom camera at every
                  attendance scan. <b>If you update it, the new photo must
                  match the current one</b> — this prevents someone else from
                  replacing your photo with theirs.
                  {templateCount < 3 && (
                    <>
                      {' '}
                      <b style={{ color: 'var(--orange-dark)' }}>
                        Add {3 - templateCount} more angle{3 - templateCount === 1 ? '' : 's'}
                      </b>{' '}
                      to make recognition more reliable for haircuts and glasses.
                    </>
                  )}
                </>
              ) : (
                <>
                  <b style={{ color: 'var(--red)' }}>
                    You must add a profile photo to record attendance.
                  </b>{' '}
                  Face verification requires a registered photo of you to
                  compare against at each scan.
                </>
              )}
            </div>

            <div className="row wrap" style={{ gap: 8 }}>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => openCamera(false)}
                disabled={photoBusy}
              >
                <Camera size={14} />
                {' '}
                {hasFaceRegistered ? 'Update main photo' : 'Use camera'}
              </button>

              {/* ⭐ NEW: Add angle button — only if already registered & under max */}
              {hasFaceRegistered && templateCount < MAX_TEMPLATES && (
                <button
                  className="btn btn-success btn-sm"
                  onClick={() => openCamera(true)}
                  disabled={photoBusy}
                  title="Capture the same face from a different angle to improve reliability"
                >
                  <Layers size={14} />
                  {' '}
                  Add another angle
                </button>
              )}

              <label
                className="btn btn-outline btn-sm"
                style={{ cursor: 'pointer', margin: 0 }}
              >
                <Upload size={14} />
                {' '}
                {hasFaceRegistered ? 'Upload new photo' : 'Upload photo'}
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) => handlePhotoUpload(e.target.files?.[0])}
                  disabled={photoBusy}
                />
              </label>
            </div>

            {photoBusy && (
              <div className="row" style={{ gap: 8, marginTop: 12, color: 'var(--blue-500)' }}>
                <Loader size={14} style={{ animation: 'spin 1s linear infinite' }} />
                <span className="small" style={{ fontWeight: 600 }}>
                  Detecting face and saving…
                </span>
              </div>
            )}
            {photoError && (
              <div className="row" style={{ gap: 6, marginTop: 12, color: 'var(--red)' }}>
                <AlertCircle size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                <span className="small" style={{ lineHeight: 1.5 }}>{photoError}</span>
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* Personal info + security */}
      <div className="grid grid-2 mt-3">
        <Card title="Personal information">
          <div className="row" style={{ gap: 14, marginBottom: 18 }}>
            <Avatar name={me.fullName} size={56} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 17 }}>{me.fullName}</div>
              <div className="small muted">
                {me.studentId} · {me.program}
              </div>
              <div className="mt-1"><StatusBadge status={me.status} /></div>
            </div>
          </div>
          <div className="grid" style={{ gap: 8 }}>
            {rows.map(([k, v]) => (
              <div
                key={k}
                className="row between"
                style={{ padding: '8px 0', borderBottom: '1px solid var(--gray-100)' }}
              >
                <span className="muted small">{k}</span>
                <span style={{ fontWeight: 500, textAlign: 'right', maxWidth: 220 }}>
                  {v || '—'}
                </span>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Identity & security">
          <div className="demo-box">
            Your identity in ISHURIbox has two halves:{' '}
            <b>the RFID card</b> in your pocket and{' '}
            <b>the face photo</b> on file. Attendance is only accepted when
            both are verified in the same scan.
          </div>

          <div className="divider" />

          <div className="grid" style={{ gap: 14 }}>
            <SecurityRow
              Icon={Fingerprint}
              title="RFID card UID"
              description="Your physical identity. Changes require teacher authorisation."
            />
            <SecurityRow
              Icon={ScanFace}
              title="Face photo"
              description={
                hasFaceRegistered
                  ? `Verified at each scan against the classroom camera (${templateCount} template${templateCount === 1 ? '' : 's'} stored).`
                  : 'Not yet registered — required for attendance.'
              }
              tone={hasFaceRegistered ? 'green' : 'red'}
            />
            <SecurityRow
              Icon={Lock}
              title="Photo update protection"
              description="Your photo can only be updated if the new capture matches at least one existing template. This prevents someone else from replacing your photo with theirs."
              tone="green"
            />
            <SecurityRow
              Icon={ShieldCheck}
              title="Account authentication"
              description="Only you can sign in. Attendance scans require your active session."
            />
            <SecurityRow
              Icon={UserIcon}
              title="Parent notification"
              description="Your parent is notified by email — never your password."
            />
          </div>

          <div className="divider" />

          <div className="small muted" style={{ lineHeight: 1.7 }}>
            <b style={{ color: 'var(--navy-800)' }}>Privacy:</b>{' '}
            Only 128-dimensional face embeddings (about 512 bytes each) and a small
            audit thumbnail are stored. Your original photo is never shared —
            the classroom camera compares live captures against the embeddings.
          </div>
        </Card>
      </div>

      {/* Camera modal */}
      {cameraOpen && (
        <div
          style={{
            position: 'fixed', inset: 0,
            background: 'rgba(10,27,51,.88)',
            zIndex: 100,
            display: 'grid', placeItems: 'center',
            padding: 20,
          }}
          onClick={closeCamera}
        >
          <div
            style={{
              background: '#fff', borderRadius: 14, padding: 20,
              maxWidth: 480, width: '100%',
            }}
            onClick={e => e.stopPropagation()}
          >
            <div className="row between" style={{ marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>
                {isAddingAngle
                  ? 'Add a face angle'
                  : (hasFaceRegistered ? 'Update your photo' : 'Take your profile photo')}
              </h3>
              <button className="icon-btn" onClick={closeCamera}>
                <X size={20} />
              </button>
            </div>

            {/* Security warning for updates */}
            {hasFaceRegistered && !isAddingAngle && (
              <div
                style={{
                  background: 'rgba(245,158,11,.12)',
                  border: '1px solid var(--orange, #f59e0b)',
                  borderRadius: 8,
                  padding: 10,
                  marginBottom: 12,
                  display: 'flex',
                  gap: 8,
                  alignItems: 'flex-start',
                }}
              >
                <ShieldAlert size={15} style={{ color: 'var(--orange-dark, #c2410c)', flexShrink: 0, marginTop: 2 }} />
                <div className="small" style={{ lineHeight: 1.5 }}>
                  <b>Security check:</b> the new photo must match at least one of
                  your {templateCount} existing templates. Photos of another person
                  will be rejected.
                </div>
              </div>
            )}

            {/* Angle guidance */}
            {isAddingAngle && (
              <div
                style={{
                  background: 'rgba(59,130,246,.12)',
                  border: '1px solid var(--blue-500)',
                  borderRadius: 8,
                  padding: 10,
                  marginBottom: 12,
                  display: 'flex',
                  gap: 8,
                  alignItems: 'flex-start',
                }}
              >
                <Layers size={15} style={{ color: 'var(--blue-500)', flexShrink: 0, marginTop: 2 }} />
                <div className="small" style={{ lineHeight: 1.5 }}>
                  <b>Tip:</b> turn your head slightly (10–20°) — keep the same
                  lighting and expression. This makes future matches more reliable.
                  <br />
                  <b>Still must match your existing templates</b> (not a different person).
                </div>
              </div>
            )}

            <div style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', background: '#000' }}>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', display: 'block' }}
              />
              <div style={{
                position: 'absolute', inset: '15%',
                border: '3px dashed rgba(255,255,255,.5)',
                borderRadius: '50%',
                pointerEvents: 'none',
              }} />
            </div>

            <div className="small muted" style={{ marginTop: 12, textAlign: 'center' }}>
              Position your face inside the circle · good lighting · no hat
            </div>

            <div className="row" style={{ justifyContent: 'space-between', marginTop: 16 }}>
              <button type="button" className="btn btn-outline" onClick={closeCamera}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-success"
                onClick={capturePhoto}
                disabled={photoBusy}
              >
                {photoBusy ? (
                  <>
                    <Loader size={14} style={{ animation: 'spin 1s linear infinite' }} />
                    {' '}Processing…
                  </>
                ) : (
                  <>
                    <Camera size={14} /> {isAddingAngle ? 'Capture angle' : 'Capture'}
                  </>
                )}
              </button>
            </div>

            {photoError && (
              <div className="row" style={{ gap: 6, marginTop: 12, color: 'var(--red)' }}>
                <AlertCircle size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                <span className="small" style={{ lineHeight: 1.5 }}>{photoError}</span>
              </div>
            )}
          </div>
        </div>
      )}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </AppLayout>
  );
}

function SecurityRow({ Icon, title, description, tone = 'navy' }) {
  const colors = {
    navy:  { bg: 'rgba(37,99,235,.1)',   fg: 'var(--blue-500)' },
    green: { bg: 'rgba(22,163,74,.1)',   fg: 'var(--green)' },
    red:   { bg: 'rgba(220,38,38,.1)',   fg: 'var(--red)' },
  };
  const c = colors[tone] || colors.navy;

  return (
    <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
      <span
        style={{
          width: 32, height: 32, borderRadius: 8,
          background: c.bg, color: c.fg,
          display: 'grid', placeItems: 'center',
          flexShrink: 0,
        }}
      >
        <Icon size={15} strokeWidth={2} />
      </span>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--navy-800)' }}>
          {title}
        </div>
        <div className="small muted" style={{ lineHeight: 1.5, marginTop: 2 }}>
          {description}
        </div>
      </div>
    </div>
  );
}