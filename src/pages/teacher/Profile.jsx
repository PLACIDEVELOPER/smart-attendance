import { useEffect, useRef, useState } from 'react';
import { ref, update } from 'firebase/database';
import { rtdb } from '../../services/firebase.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useDB } from '../../context/DBContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, Field, Avatar } from '../../components/ui.jsx';
import { teacherNav } from './_nav.js';
import { useToast } from '../../context/ToastContext.jsx';
import {
  loadFaceModels, detectFaceFromImage,
} from '../../services/faceRecognition.js';
import {
  Camera, Upload, Check, AlertCircle, X, Loader,
  UserCircle2, Mail, Shield, Calendar,
} from 'lucide-react';

export default function ProfilePage() {
  const ctx = useDB();
  const { session } = useAuth();
  const toast = useToast();

  const teacher = ctx.get(`teachers/${session.uid}`) || {};

  /* Editable fields */
  const [form, setForm] = useState({
    fullName:   teacher.fullName   || session.name || '',
    phone:      teacher.phone      || '',
    department: teacher.department || '',
    title:      teacher.title      || '',
    office:     teacher.office     || '',
  });
  const [saving, setSaving] = useState(false);

  /* Photo state */
  const [photo, setPhoto]           = useState(teacher.profilePhoto || null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photoBusy, setPhotoBusy]   = useState(false);
  const [photoError, setPhotoError] = useState('');
  const videoRef  = useRef(null);
  const streamRef = useRef(null);

  /* Sync from Firebase when teacher record changes */
  useEffect(() => {
    if (teacher.profilePhoto !== undefined) setPhoto(teacher.profilePhoto || null);
    setForm({
      fullName:   teacher.fullName   || session.name || '',
      phone:      teacher.phone      || '',
      department: teacher.department || '',
      title:      teacher.title      || '',
      office:     teacher.office     || '',
    });
  }, [teacher.fullName, teacher.phone, teacher.profilePhoto]);

  /* Preload face models */
  useEffect(() => {
    loadFaceModels().catch(e => {
      console.warn('[TeacherProfile] face model preload failed:', e.message);
    });
  }, []);

  /* Cleanup camera */
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  /* ══════════════════════════════════════════════════════
     PHOTO HELPERS
     ══════════════════════════════════════════════════════ */
  async function downscale(dataUrl, maxSize = 400) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(maxSize / img.width, maxSize / img.height, 1);
        const canvas = document.createElement('canvas');
        canvas.width  = img.width  * scale;
        canvas.height = img.height * scale;
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }

  async function processAndSavePhoto(dataUrl) {
    setPhotoBusy(true);
    setPhotoError('');
    try {
      const result = await detectFaceFromImage(dataUrl);
      if (!result || !result.descriptor) {
        setPhotoError('No face detected. Try a clearer photo.');
        return;
      }
      const resized = await downscale(dataUrl, 400);

      /* Save to Firebase */
      await update(ref(rtdb, `teachers/${session.uid}`), {
        profilePhoto: resized,
        photoUpdatedAt: new Date().toISOString(),
      });

      setPhoto(resized);
      toast('Photo updated', 'Your profile photo has been saved.', 'success');
    } catch (e) {
      console.error('[TeacherProfile] photo save failed:', e);
      setPhotoError(e.message || 'Could not save photo.');
    } finally {
      setPhotoBusy(false);
    }
  }

  async function openCamera() {
    setPhotoError('');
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
    }
  }

  function closeCamera() {
    setCameraOpen(false);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(t => t.stop());
      streamRef.current = null;
    }
  }

  async function capturePhoto() {
    if (!videoRef.current) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width  = videoRef.current.videoWidth;
      canvas.height = videoRef.current.videoHeight;
      canvas.getContext('2d').drawImage(videoRef.current, 0, 0);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      await processAndSavePhoto(dataUrl);
      closeCamera();
    } catch (e) {
      setPhotoError(e.message || 'Could not capture photo.');
    }
  }

  async function handlePhotoUpload(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => processAndSavePhoto(reader.result);
    reader.onerror = () => setPhotoError('Could not read file.');
    reader.readAsDataURL(file);
  }

  async function removePhoto() {
    if (!confirm('Remove your profile photo? Your account will show initials instead.')) return;
    setPhotoBusy(true);
    try {
      await update(ref(rtdb, `teachers/${session.uid}`), {
        profilePhoto: null,
        photoUpdatedAt: new Date().toISOString(),
      });
      setPhoto(null);
      toast('Photo removed', '', 'success');
    } catch (e) {
      toast('Remove failed', e.message, 'error');
    } finally {
      setPhotoBusy(false);
    }
  }

  /* ══════════════════════════════════════════════════════
     SAVE FORM
     ══════════════════════════════════════════════════════ */
  const save = async () => {
    setSaving(true);
    try {
      await update(ref(rtdb, `teachers/${session.uid}`), {
        fullName:   form.fullName.trim(),
        phone:      form.phone.trim(),
        department: form.department,
        title:      form.title,
        office:     form.office,
        updatedAt:  new Date().toISOString(),
      });
      /* Mirror name to users node for consistency */
      await update(ref(rtdb, `users/${session.uid}`), {
        name: form.fullName.trim(),
      });
      toast('Profile saved', 'Your details have been updated.', 'success');
    } catch (e) {
      toast('Save failed', e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  /* ══════════════════════════════════════════════════════
     RENDER
     ══════════════════════════════════════════════════════ */
  return (
    <AppLayout
      title="My profile"
      subtitle="Your teacher account information"
      nav={teacherNav}
    >
      {/* ═══════════════════════════════════════════════════
          PROFILE PHOTO CARD — at the top
          ═══════════════════════════════════════════════════ */}
      <Card
        title="Profile photo"
        subtitle="Shown in the topbar, notifications and dashboards"
      >
        <div className="row" style={{ gap: 24, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          {/* Photo display */}
          <div style={{ flexShrink: 0 }}>
            {photo ? (
              <div style={{ position: 'relative' }}>
                <img
                  src={photo}
                  alt={form.fullName}
                  style={{
                    width: 160, height: 160,
                    objectFit: 'cover',
                    borderRadius: '50%',
                    border: '4px solid var(--green)',
                    boxShadow: '0 8px 24px rgba(15,37,71,.12)',
                  }}
                />
                <div
                  style={{
                    position: 'absolute', bottom: 4, right: 4,
                    width: 38, height: 38, borderRadius: '50%',
                    background: 'var(--green)',
                    border: '3px solid #fff',
                    display: 'grid', placeItems: 'center',
                    color: '#fff',
                    boxShadow: '0 2px 6px rgba(0,0,0,.15)',
                  }}
                >
                  <Check size={18} strokeWidth={3} />
                </div>
              </div>
            ) : (
              <Avatar name={form.fullName || 'Teacher'} size={160} />
            )}
          </div>

          {/* Info + actions */}
          <div style={{ flex: 1, minWidth: 280 }}>
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontWeight: 700, fontSize: 20, color: 'var(--navy-800)' }}>
                {form.fullName || 'Teacher'}
              </div>
              <div className="small muted" style={{ marginTop: 4 }}>
                {session.email}
              </div>
            </div>

            <div className="row" style={{ gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
              <span className="badge green" style={{ gap: 4 }}>
                <Shield size={10} /> Teacher
              </span>
              {photo ? (
                <span className="badge green"><Check size={10} /> Photo set</span>
              ) : (
                <span className="badge orange">No photo</span>
              )}
              {teacher.photoUpdatedAt && (
                <span className="badge gray" style={{ gap: 4 }}>
                  <Calendar size={10} />
                  {new Date(teacher.photoUpdatedAt).toLocaleDateString()}
                </span>
              )}
            </div>

            <div className="small muted" style={{ lineHeight: 1.65, marginBottom: 16 }}>
              {photo ? (
                <>
                  Your photo appears in the topbar, notifications and dashboards.
                  Keep it up to date so students and parents can recognise you.
                </>
              ) : (
                <>
                  Add a professional photo so students and parents can recognise you
                  across the platform. Optional but recommended.
                </>
              )}
            </div>

            <div className="row wrap" style={{ gap: 8 }}>
              <button
                className="btn btn-primary btn-sm"
                onClick={openCamera}
                disabled={photoBusy}
              >
                <Camera size={14} />
                {' '}
                {photo ? 'Retake with camera' : 'Use camera'}
              </button>

              <label className="btn btn-outline btn-sm" style={{ cursor: 'pointer', margin: 0 }}>
                <Upload size={14} />
                {' '}
                {photo ? 'Upload new photo' : 'Upload photo'}
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) => handlePhotoUpload(e.target.files?.[0])}
                  disabled={photoBusy}
                />
              </label>

              {photo && (
                <button
                  className="btn btn-outline btn-sm"
                  onClick={removePhoto}
                  disabled={photoBusy}
                  style={{ color: 'var(--red)', borderColor: 'rgba(220,38,38,.3)' }}
                >
                  <X size={14} /> Remove
                </button>
              )}
            </div>

            {photoBusy && (
              <div className="row" style={{ gap: 8, marginTop: 12, color: 'var(--blue-500)' }}>
                <Loader size={14} style={{ animation: 'spin 1s linear infinite' }} />
                <span className="small" style={{ fontWeight: 600 }}>Processing…</span>
              </div>
            )}
            {photoError && (
              <div className="row" style={{ gap: 6, marginTop: 12, color: 'var(--red)' }}>
                <AlertCircle size={13} />
                <span className="small">{photoError}</span>
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* ═══════════════════════════════════════════════════
          PERSONAL DETAILS
          ═══════════════════════════════════════════════════ */}
      <div className="grid grid-2 mt-3">
        <Card title="Personal details">
          <div className="form-grid">
            <Field label="Full name" className="full">
              <input value={form.fullName} onChange={set('fullName')} />
            </Field>
            <Field label="Email">
              <input value={session.email} disabled />
            </Field>
            <Field label="Phone">
              <input value={form.phone} onChange={set('phone')} placeholder="+250…" />
            </Field>
            <Field label="Title">
              <input value={form.title} onChange={set('title')} placeholder="e.g. Senior Lecturer" />
            </Field>
            <Field label="Department">
              <input value={form.department} onChange={set('department')} />
            </Field>
            <Field label="Office" className="full">
              <input value={form.office} onChange={set('office')} placeholder="Block C, Room 204" />
            </Field>
          </div>
          <button
            className="btn btn-primary mt-3"
            onClick={save}
            disabled={saving}
            style={{ gap: 6 }}
          >
            {saving ? (
              <><Loader size={14} style={{ animation: 'spin 1s linear infinite' }} /> Saving…</>
            ) : (
              <>Save changes</>
            )}
          </button>
        </Card>

        <Card title="Account summary">
          <div className="small" style={{ lineHeight: 2.1 }}>
            <div className="row" style={{ gap: 8 }}>
              <Mail size={13} style={{ color: 'var(--gray-500)' }} />
              <b>Email:</b> {session.email}
            </div>
            <div className="row" style={{ gap: 8 }}>
              <Shield size={13} style={{ color: 'var(--gray-500)' }} />
              <b>Role:</b> Teacher
            </div>
            <div><b>User ID:</b> <span className="mono">{session.uid}</span></div>
            <div><b>Signed in:</b> {new Date(session.loginAt).toLocaleString()}</div>
            {teacher.createdAt && (
              <div><b>Account created:</b> {new Date(teacher.createdAt).toLocaleDateString()}</div>
            )}
          </div>
        </Card>
      </div>

      {/* Camera modal */}
      {cameraOpen && (
        <div
          style={{
            position: 'fixed', inset: 0,
            background: 'rgba(10,27,51,.88)', zIndex: 100,
            display: 'grid', placeItems: 'center', padding: 20,
          }}
          onClick={closeCamera}
        >
          <div
            style={{ background: '#fff', borderRadius: 14, padding: 20, maxWidth: 480, width: '100%' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="row between" style={{ marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>{photo ? 'Update your photo' : 'Take your profile photo'}</h3>
              <button className="icon-btn" onClick={closeCamera}><X size={20} /></button>
            </div>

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
              Position your face inside the circle · good lighting
            </div>

            <div className="row" style={{ justifyContent: 'space-between', marginTop: 16 }}>
              <button type="button" className="btn btn-outline" onClick={closeCamera}>Cancel</button>
              <button type="button" className="btn btn-success" onClick={capturePhoto} disabled={photoBusy}>
                {photoBusy ? (
                  <><Loader size={14} style={{ animation: 'spin 1s linear infinite' }} /> Processing…</>
                ) : (
                  <><Camera size={14} /> Capture</>
                )}
              </button>
            </div>

            {photoError && (
              <div className="row" style={{ gap: 6, marginTop: 12, color: 'var(--red)' }}>
                <AlertCircle size={13} />
                <span className="small">{photoError}</span>
              </div>
            )}
          </div>
        </div>
      )}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </AppLayout>
  );
}