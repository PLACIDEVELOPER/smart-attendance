import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { createUser, login } from '../services/auth.js';
import { notifyWelcomeTeacher } from '../services/notifications.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Field } from '../components/ui.jsx';
import {
  loadFaceModels, detectFaceFromImage,
} from '../services/faceRecognition.js';
import {
  Camera, Upload, Check, AlertCircle, X, Loader, UserCircle2,
} from 'lucide-react';

const EMPTY = {
  fullName: '', email: '', phone: '', department: 'Computer Science',
  title: 'Lecturer', office: '', password: '', confirm: '',
  profilePhoto: null,
};

export default function TeacherRegister() {
  const navigate = useNavigate();
  const { setSession } = useAuth();
  const toast = useToast();

  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  /* Photo state */
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photoBusy, setPhotoBusy]   = useState(false);
  const [photoError, setPhotoError] = useState('');
  const videoRef  = useRef(null);
  const streamRef = useRef(null);

  /* Preload face models (validates photo contains a face) */
  useEffect(() => {
    loadFaceModels().catch(e => {
      console.warn('[TeacherRegister] face model preload failed:', e.message);
    });
  }, []);

  /* Camera cleanup */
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
     PHOTO — camera + upload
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

  async function processAndSetPhoto(dataUrl) {
    setPhotoBusy(true);
    setPhotoError('');
    try {
      /* Validate a face exists — prevents random photos */
      const result = await detectFaceFromImage(dataUrl);
      if (!result || !result.descriptor) {
        setPhotoError('No face detected. Try again with a clear photo.');
        return;
      }
      /* Downscale before saving to keep Firebase lean */
      const resized = await downscale(dataUrl, 400);
      setForm(f => ({ ...f, profilePhoto: resized }));
      toast('Photo added', 'Profile photo detected successfully.', 'success');
    } catch (e) {
      setPhotoError(e.message || 'Could not process photo.');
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
      console.warn('[TeacherRegister] camera error:', e);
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
      await processAndSetPhoto(dataUrl);
      closeCamera();
    } catch (e) {
      setPhotoError(e.message || 'Could not capture photo.');
    }
  }

  async function handlePhotoUpload(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => processAndSetPhoto(reader.result);
    reader.onerror = () => setPhotoError('Could not read file.');
    reader.readAsDataURL(file);
  }

  function removePhoto() {
    setForm(f => ({ ...f, profilePhoto: null }));
    setPhotoError('');
  }

  /* ══════════════════════════════════════════════════════
     VALIDATION + SUBMIT
     ══════════════════════════════════════════════════════ */
  const validate = () => {
    const e = {};
    if (!form.fullName.trim()) e.fullName = 'Required';
    if (!/^\S+@\S+\.\S+$/.test(form.email)) e.email = 'Enter a valid email';
    if (!form.phone.trim()) e.phone = 'Required';
    if (!form.password || form.password.length < 6) e.password = 'Minimum 6 characters';
    if (form.password !== form.confirm) e.confirm = 'Passwords do not match';
    return e;
  };

  const submit = async (ev) => {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) {
      toast('Check the form', 'Some fields need attention.', 'warn');
      return;
    }

    setBusy(true);
    try {
      const uid = await createUser({
        email: form.email,
        password: form.password,
        role: 'teacher',
        name: form.fullName.trim(),
        profileData: {
          phone: form.phone.trim(),
          department: form.department,
          title: form.title,
          office: form.office,
          /* Photo — saved to teachers/<uid> if provided */
          profilePhoto: form.profilePhoto || null,
          photoUpdatedAt: form.profilePhoto ? new Date().toISOString() : null,
        },
      });
      console.log('[TeacherRegister] ✓ created teacher uid:', uid);

      await new Promise((r) => setTimeout(r, 300));

      const session = await login(form.email, form.password);
      if (!session || !session.role) {
        throw new Error('Login succeeded but no role was resolved.');
      }
      setSession(session);

      try {
        await notifyWelcomeTeacher({
          teacher: {
            uid: session.uid,
            email: form.email.trim().toLowerCase(),
            fullName: session.name || form.fullName.trim(),
          },
        });
      } catch (mailErr) {
        console.warn('[TeacherRegister] welcome email failed:', mailErr.message);
      }

      toast('Welcome, ' + session.name, 'Your teacher account is ready.', 'success');
      navigate('/teacher', { replace: true });

    } catch (ex) {
      console.error('[TeacherRegister] failed:', ex);
      const msg = ex.code === 'auth/email-already-in-use'
        ? 'This email is already registered. Try signing in instead.'
        : ex.message || 'Registration failed.';
      toast('Registration failed', msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  /* ══════════════════════════════════════════════════════
     RENDER
     ══════════════════════════════════════════════════════ */
  return (
    <div className="public-page">
      <div className="public-shell" style={{ maxWidth: 640 }}>
        <div className="public-brand">
          <div className="logo">IB</div>
          <div>
            <div style={{ fontWeight: 700, color: 'var(--navy-800)' }}>ISHURIbox</div>
            <div className="small muted">Teacher registration</div>
          </div>
        </div>

        <form className="card" onSubmit={submit}>
          <div className="card-header"><h3>Create your teacher account</h3></div>
          <div className="card-body">
            <div className="form-grid">
              <Field label="Full name" className="full" error={errors.fullName}>
                <input
                  value={form.fullName}
                  onChange={set('fullName')}
                  placeholder="e.g. Dr. Aline Uwase"
                />
              </Field>
              <Field label="Email address" error={errors.email}>
                <input type="email" value={form.email} onChange={set('email')} />
              </Field>
              <Field label="Telephone" error={errors.phone}>
                <input value={form.phone} onChange={set('phone')} placeholder="+250…" />
              </Field>
              <Field label="Department">
                <input value={form.department} onChange={set('department')} />
              </Field>
              <Field label="Academic title">
                <select value={form.title} onChange={set('title')}>
                  <option>Lecturer</option>
                  <option>Senior Lecturer</option>
                  <option>Assistant Lecturer</option>
                  <option>Professor</option>
                  <option>Teaching Assistant</option>
                </select>
              </Field>
              <Field label="Office" className="full">
                <input value={form.office} onChange={set('office')} placeholder="Block C, Room 204" />
              </Field>
              <Field label="Password" error={errors.password}>
                <input type="password" value={form.password} onChange={set('password')} />
              </Field>
              <Field label="Confirm password" error={errors.confirm}>
                <input type="password" value={form.confirm} onChange={set('confirm')} />
              </Field>
            </div>

            {/* ═══════════════════════════════════════════════
                PROFILE PHOTO
                ═══════════════════════════════════════════════ */}
            <div className="divider" />
            <div className="row" style={{ gap: 10, marginBottom: 12 }}>
              <Camera size={16} style={{ color: 'var(--navy-700)' }} />
              <h4 style={{ margin: 0 }}>Profile photo <span className="small muted">(optional but recommended)</span></h4>
            </div>

            <div style={{
              padding: 20, borderRadius: 12,
              border: `2px dashed ${form.profilePhoto ? 'var(--green)' : 'var(--gray-300)'}`,
              background: form.profilePhoto ? 'rgba(22,163,74,.04)' : 'var(--gray-50)',
              textAlign: 'center',
            }}>
              {form.profilePhoto ? (
                <div>
                  <img
                    src={form.profilePhoto}
                    alt="Profile"
                    style={{
                      width: 160, height: 160,
                      objectFit: 'cover',
                      borderRadius: '50%',
                      border: '3px solid var(--green)',
                      marginBottom: 12,
                    }}
                  />
                  <div className="row" style={{ justifyContent: 'center', gap: 8, marginBottom: 8 }}>
                    <span className="badge green"><Check size={11} /> Photo added</span>
                  </div>
                  <div className="small muted" style={{ marginBottom: 12 }}>
                    This photo will appear in your dashboard and notifications.
                  </div>
                  <button type="button" className="btn btn-outline btn-sm" onClick={removePhoto}>
                    <X size={13} /> Retake
                  </button>
                </div>
              ) : (
                <div>
                  <UserCircle2 size={44} style={{ color: 'var(--gray-400)', marginBottom: 12 }} />
                  <div className="small" style={{ fontWeight: 700, marginBottom: 6, fontSize: 13.5 }}>
                    Add a clear photo of your face
                  </div>
                  <div className="small muted" style={{ marginBottom: 16 }}>
                    Front-facing · well-lit · professional
                  </div>
                  <div className="row" style={{ justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={openCamera}
                      disabled={photoBusy}
                    >
                      <Camera size={14} /> Use camera
                    </button>
                    <label className="btn btn-outline btn-sm" style={{ cursor: 'pointer', margin: 0 }}>
                      <Upload size={14} /> Upload photo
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
                    <div className="row" style={{ justifyContent: 'center', gap: 8, marginTop: 12, color: 'var(--blue-500)' }}>
                      <Loader size={14} style={{ animation: 'spin 1s linear infinite' }} />
                      <span className="small" style={{ fontWeight: 600 }}>Detecting face…</span>
                    </div>
                  )}
                  {photoError && (
                    <div className="row" style={{ justifyContent: 'center', gap: 6, marginTop: 12, color: 'var(--red)' }}>
                      <AlertCircle size={13} />
                      <span className="small">{photoError}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="demo-box mt-3">
              After creating your account, you'll be able to create classes,
              generate registration links, and activate attendance sessions.
            </div>
          </div>

          <div className="modal-footer" style={{ position: 'static' }}>
            <Link to="/login" className="btn btn-ghost">I already have an account</Link>
            <button className="btn btn-primary" disabled={busy}>
              {busy ? 'Creating account…' : 'Create account & continue'}
            </button>
          </div>
        </form>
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
              <h3 style={{ margin: 0 }}>Take your profile photo</h3>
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
    </div>
  );
}