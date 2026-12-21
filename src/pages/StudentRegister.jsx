import { useEffect, useState, useRef } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ref, get, set, update, runTransaction } from 'firebase/database';
import { rtdb } from '../services/firebase.js';
import { createUser, login } from '../services/auth.js';
import {
  pushNotification,
  notifyWelcomeStudent,
  notifyWelcomeParent,
} from '../services/notifications.js';
import {
  loadFaceModels,
  detectFaceFromImage,
  descriptorToArray,
} from '../services/faceRecognition.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { Field, Empty } from '../components/ui.jsx';
import {
  School, Calendar, User as UserIcon, MapPin, BookOpen,
  GraduationCap, CreditCard, ShieldCheck, Users, ArrowLeft, Mail,
  Camera, Upload, Check, AlertCircle, X, Loader,
  LogIn, UserPlus, CheckCircle2, LogOut,
} from 'lucide-react';

const EMPTY = {
  fullName: '', studentId: '', email: '', phone: '', gender: '',
  program: '', yearOfStudy: '', parentName: '', parentPhone: '', parentEmail: '',
  password: '', confirm: '', rfidUid: '',
  profilePhoto: null, faceDescriptor: null,
};

export default function StudentRegister() {
  const { code } = useParams();
  const navigate = useNavigate();
  const { session, setSession, logout } = useAuth();
  const toast = useToast();

  /* ── Class + membership state ─────────────────────── */
  const [cls, setCls]                     = useState(null);
  const [checking, setChecking]           = useState(true);
  const [alreadyMember, setAlreadyMember] = useState(false);
  const [memberStatus, setMemberStatus]   = useState(null);
  const [joining, setJoining]             = useState(false);

  /* ── Registration form state ──────────────────────── */
  const [form, setForm]             = useState(EMPTY);
  const [errors, setErrors]         = useState({});
  const [busy, setBusy]             = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photoBusy, setPhotoBusy]   = useState(false);
  const [photoError, setPhotoError] = useState('');
  const videoRef  = useRef(null);
  const streamRef = useRef(null);

  /* ═══════════════════════════════════════════════════
     1. Look up the class by registration code
     ═══════════════════════════════════════════════════ */
  useEffect(() => {
    (async () => {
      try {
        const snap = await get(ref(rtdb, 'classes'));
        if (snap.exists()) {
          const match = Object.values(snap.val()).find(c => c.registrationCode === code);
          setCls(match || null);
          console.log('[StudentRegister] class found:', match?.name);
        }
      } catch (e) {
        console.error('[StudentRegister] class lookup failed:', e);
      }
      setChecking(false);
    })();
  }, [code]);

  /* ═══════════════════════════════════════════════════
     2. Check if signed-in student is already in this class
     ═══════════════════════════════════════════════════ */
  useEffect(() => {
    (async () => {
      if (!cls || !session?.uid || session.role !== 'student') {
        setAlreadyMember(false);
        setMemberStatus(null);
        return;
      }
      try {
        const [memberSnap, studentSnap] = await Promise.all([
          get(ref(rtdb, `classMembers/${cls.id}/${session.uid}`)),
          get(ref(rtdb, `students/${session.uid}`)),
        ]);
        const memberData = memberSnap.exists() ? memberSnap.val() : null;
        const studentData = studentSnap.exists() ? studentSnap.val() : null;
        const isMember = !!memberData || !!studentData?.classIds?.[cls.id];
        setAlreadyMember(isMember);
        setMemberStatus(memberData?.status || studentData?.status || null);
      } catch (e) {
        console.error('[StudentRegister] membership check failed:', e);
      }
    })();
  }, [cls, session?.uid, session?.role]);

  /* ── Preload face models once ──────────────────────── */
  useEffect(() => {
    loadFaceModels().catch(e => {
      console.warn('[StudentRegister] face model preload failed:', e.message);
    });
  }, []);

  /* ── Stop camera on unmount ───────────────────────── */
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(t => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  /* ═══════════════════════════════════════════════════
     3. Join class — existing student, one click
     ═══════════════════════════════════════════════════ */
  const handleJoinClass = async () => {
    if (!session || session.role !== 'student' || !cls) return;
    setJoining(true);
    try {
      /* Add to class roster — status pending so teacher sees them */
      await set(ref(rtdb, `classMembers/${cls.id}/${session.uid}`), {
        studentUid: session.uid,
        studentName: session.name,
        status: 'pending',
        joinedAt: new Date().toISOString(),
        joinedVia: 'link',
      });

      /* Add to student's classIds */
      await update(ref(rtdb, `students/${session.uid}/classIds`), {
        [cls.id]: true,
      });

      /* Notify teacher */
      try {
        await pushNotification({
          toUid: cls.teacherId,
          title: 'Student joined class',
          message: `${session.name} joined ${cls.name} via the class link. Review their roster entry to approve.`,
          type: 'info',
          meta: { classId: cls.id, studentUid: session.uid },
        });
      } catch (e) {
        console.warn('[StudentRegister] teacher notification failed:', e.message);
      }

      toast(
        'Joined class',
        `You've been added to ${cls.name}. Your teacher will approve you shortly.`,
        'success'
      );
      navigate('/student', { replace: true });
    } catch (e) {
      console.error('[StudentRegister] join failed:', e);
      toast('Could not join', e.message || 'Please try again.', 'error');
    } finally {
      setJoining(false);
    }
  };

  const handleSignOutAndContinue = async () => {
    await logout();
    /* Session becomes null → page re-renders → shows registration form */
  };

  /* ═══════════════════════════════════════════════════
     PHOTO — camera capture
     ═══════════════════════════════════════════════════ */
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
      console.warn('[StudentRegister] camera error:', e);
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
    setPhotoBusy(true);
    setPhotoError('');
    try {
      const canvas = document.createElement('canvas');
      canvas.width = videoRef.current.videoWidth;
      canvas.height = videoRef.current.videoHeight;
      canvas.getContext('2d').drawImage(videoRef.current, 0, 0);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);

      const result = await detectFaceFromImage(dataUrl);
      if (!result || !result.descriptor) {
        setPhotoError('No face detected. Try again with better lighting.');
        setPhotoBusy(false);
        return;
      }

      setForm(f => ({ ...f, profilePhoto: dataUrl, faceDescriptor: result.descriptor }));
      setErrors(prev => ({ ...prev, profilePhoto: undefined }));
      closeCamera();
      toast('Photo captured', 'Face detected successfully.', 'success');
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
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const result = await detectFaceFromImage(dataUrl);
      if (!result || !result.descriptor) {
        setPhotoError('No face detected in this image. Try a clearer photo.');
        setPhotoBusy(false);
        return;
      }

      setForm(f => ({ ...f, profilePhoto: dataUrl, faceDescriptor: result.descriptor }));
      setErrors(prev => ({ ...prev, profilePhoto: undefined }));
      toast('Photo uploaded', 'Face detected successfully.', 'success');
    } catch (e) {
      setPhotoError(e.message || 'Could not process photo.');
    } finally {
      setPhotoBusy(false);
    }
  }

  function removePhoto() {
    setForm(f => ({ ...f, profilePhoto: null, faceDescriptor: null }));
    setPhotoError('');
  }

  /* ═══════════════════════════════════════════════════
     4. Registration validate + submit (unchanged)
     ═══════════════════════════════════════════════════ */
  const validate = () => {
    const e = {};
    if (!form.fullName.trim()) e.fullName = 'Required';
    if (!form.studentId.trim()) e.studentId = 'Required';
    if (!/^\S+@\S+\.\S+$/.test(form.email)) e.email = 'Enter a valid email';
    if (!form.phone.trim()) e.phone = 'Required';
    if (!form.password || form.password.length < 6) e.password = 'Minimum 6 characters';
    if (form.password !== form.confirm) e.confirm = 'Passwords do not match';
    if (!form.rfidUid.trim()) e.rfidUid = 'Required';
    if (!form.profilePhoto || !form.faceDescriptor) {
      e.profilePhoto = 'Please add a profile photo for face verification.';
    }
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
    const rfid = form.rfidUid.trim().toUpperCase();
    let uid = null;

    try {
      const claim = await runTransaction(ref(rtdb, `rfidIndex/${rfid}`), (cur) => {
        if (cur === null) return 'PENDING';
        return;
      });
      if (!claim.committed) {
        toast('RFID already used', 'This card is registered to another student.', 'error');
        setBusy(false);
        return;
      }

      uid = await createUser({
        email: form.email,
        password: form.password,
        role: 'student',
        name: form.fullName.trim(),
        profileData: {
          studentId: form.studentId.trim(),
          phone: form.phone.trim(),
          gender: form.gender,
          program: form.program || cls.department,
          yearOfStudy: form.yearOfStudy,
          parentName: form.parentName,
          parentPhone: form.parentPhone,
          parentEmail: form.parentEmail,
          rfidUid: rfid,
          classIds: { [cls.id]: true },
          status: 'pending',
          profilePhoto: form.profilePhoto,
          faceDescriptor: descriptorToArray(form.faceDescriptor),
          faceRegisteredAt: new Date().toISOString(),
        },
      });

      await set(ref(rtdb, `rfidIndex/${rfid}`), uid);

      await set(ref(rtdb, `classMembers/${cls.id}/${uid}`), {
        studentUid: uid,
        studentName: form.fullName.trim(),
        studentId: form.studentId.trim(),
        email: form.email.trim().toLowerCase(),
        rfidUid: rfid,
        status: 'pending',
        joinedAt: new Date().toISOString(),
        hasFacePhoto: true,
      });

      try {
        await pushNotification({
          toUid: cls.teacherId,
          title: 'New student registration',
          message: `${form.fullName} (${form.studentId}) registered for ${cls.name}.`,
          type: 'info',
          meta: { classId: cls.id, studentUid: uid },
        });
      } catch (err) {
        console.warn('[StudentRegister] teacher notification failed:', err.message);
      }

      await new Promise((r) => setTimeout(r, 350));

      const s = await login(form.email, form.password);
      if (!s || !s.role) throw new Error('Login did not resolve a role.');
      setSession(s);

      try {
        await notifyWelcomeStudent({
          student: {
            uid: s.uid,
            email: form.email.trim().toLowerCase(),
            fullName: s.name || form.fullName.trim(),
            studentId: form.studentId.trim(),
          },
          className: cls.name,
        });
      } catch (mailErr) {
        console.error('[StudentRegister] student welcome failed:', mailErr.message);
      }

      if (form.parentEmail || form.parentPhone) {
        try {
          await notifyWelcomeParent({
            student: {
              uid: s.uid,
              fullName: s.name || form.fullName.trim(),
              parentName: form.parentName,
              parentEmail: form.parentEmail || null,
              parentPhone: form.parentPhone || null,
              parentUid: null,
            },
            className: cls.name,
            courseCode: cls.courseCode,
            teacherName: cls.teacherName,
          });
        } catch (mailErr) {
          console.error('[StudentRegister] parent welcome failed:', mailErr.message);
        }
      }

      toast('Welcome, ' + s.name, 'Your registration is pending teacher review.', 'success');
      navigate('/student', { replace: true });
    } catch (ex) {
      if (!uid) {
        try { await set(ref(rtdb, `rfidIndex/${rfid}`), null); } catch {}
      }
      console.error('[StudentRegister] failed:', ex);
      const msg = ex.code === 'auth/email-already-in-use'
        ? 'This email is already registered. Try signing in.'
        : ex.message || 'Registration failed.';
      toast('Registration failed', msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  /* ═══════════════════════════════════════════════════
     5. Render guards
     ═══════════════════════════════════════════════════ */
  if (checking) {
    return (
      <div className="public-page">
        <div className="public-shell">
          <div className="card"><div className="card-body">Loading…</div></div>
        </div>
      </div>
    );
  }

  if (!cls) {
    return (
      <div className="public-page">
        <div className="public-shell">
          <div className="card"><div className="card-body">
            <Empty
              emoji="🔗"
              title="Invalid registration link"
              hint={`The class code "${code}" was not found.`}
            />
            <Link className="btn btn-outline mt-3" to="/">Go home</Link>
          </div></div>
        </div>
      </div>
    );
  }

  /* ── Signed in as a student → show Join flow ────── */
  if (session?.role === 'student') {
    return (
      <SimpleClassPage cls={cls}>
        {alreadyMember ? (
          <AlreadyEnrolledCard
            cls={cls}
            status={memberStatus}
            onGoToDashboard={() => navigate('/student')}
          />
        ) : (
          <JoinClassCard
            cls={cls}
            studentName={session.name}
            joining={joining}
            onJoin={handleJoinClass}
          />
        )}
      </SimpleClassPage>
    );
  }

  /* ── Signed in as another role → wrong role ─────── */
  if (session) {
    return (
      <SimpleClassPage cls={cls}>
        <div
          className="card"
          style={{ maxWidth: 560, margin: '0 auto' }}
        >
          <div className="card-body" style={{ textAlign: 'center', padding: '40px 32px' }}>
            <AlertCircle size={44} style={{ color: 'var(--orange)', marginBottom: 12 }} />
            <h3 style={{ marginBottom: 8 }}>This link is for students</h3>
            <p className="muted small" style={{ marginBottom: 24 }}>
              You're signed in as a <b>{session.role}</b>. To register for this class
              as a student, sign out and use the link again.
            </p>
            <button
              className="btn btn-primary"
              onClick={handleSignOutAndContinue}
              style={{ gap: 8 }}
            >
              <LogOut size={14} /> Sign out & continue
            </button>
          </div>
        </div>
      </SimpleClassPage>
    );
  }

  /* ═══════════════════════════════════════════════════
     6. Not signed in → full registration form
     ═══════════════════════════════════════════════════ */
  return (
    <div className="public-page">
      <div className="public-shell">
        <div className="public-brand">
          <div className="logo">IB</div>
          <div>
            <div style={{ fontWeight: 700, color: 'var(--navy-800)' }}>ISHURIbox</div>
            <div className="small muted">Student registration</div>
          </div>
        </div>

        {/* Sign-in hint banner */}
        <div
          className="card mb-3"
          style={{
            background: 'rgba(59,130,246,.06)',
            border: '1px solid rgba(59,130,246,.2)',
          }}
        >
          <div className="card-body" style={{ padding: '14px 18px' }}>
            <div className="row between wrap" style={{ gap: 10 }}>
              <div style={{ flex: 1, minWidth: 200 }}>
                <div className="small" style={{ fontWeight: 700, color: 'var(--navy-800)' }}>
                  Already have an account?
                </div>
                <div className="small muted" style={{ marginTop: 2 }}>
                  Sign in first to join this class in one click.
                </div>
              </div>
              <Link
                to="/login"
                state={{ from: { pathname: `/register/class/${code}` } }}
                className="btn btn-primary btn-sm"
                style={{ gap: 6 }}
              >
                <LogIn size={13} /> Sign in
              </Link>
            </div>
          </div>
        </div>

        {/* Class preview */}
        <div className="card mb-3">
          <div className="card-body">
            <div className="row" style={{ gap: 12 }}>
              <span style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: 40, height: 40, borderRadius: 10,
                background: 'var(--blue-100)', color: 'var(--blue-500)', flexShrink: 0,
              }}>
                <School size={20} />
              </span>
              <div>
                <h2 style={{ fontSize: 18, margin: 0 }}>{cls.name}</h2>
                <div className="small muted" style={{ marginTop: 4 }}>
                  {cls.courseName} · {cls.courseCode}
                </div>
              </div>
            </div>
            <div className="divider" />
            <div className="grid grid-2" style={{ gap: 12 }}>
              <InfoLine Icon={Users}    label="Teacher"  value={cls.teacherName || '—'} />
              <InfoLine Icon={BookOpen} label="Course"   value={`${cls.courseName} (${cls.courseCode})`} />
              <InfoLine Icon={Calendar} label="Schedule" value={cls.schedule || '—'} />
              <InfoLine Icon={MapPin}   label="Room"     value={cls.room || '—'} />
            </div>
          </div>
        </div>

        <form className="card" onSubmit={submit}>
          <div className="card-header">
            <div className="row" style={{ gap: 10 }}>
              <GraduationCap size={18} style={{ color: 'var(--navy-700)' }} />
              <h3 style={{ margin: 0 }}>Your details</h3>
            </div>
          </div>
          <div className="card-body">
            <h4 style={{ marginBottom: 12 }}>Personal information</h4>
            <div className="form-grid">
              <Field label="Full name" error={errors.fullName}>
                <input value={form.fullName} onChange={set('fullName')} />
              </Field>
              <Field label="Student ID" error={errors.studentId}>
                <input value={form.studentId} onChange={set('studentId')} placeholder="STU011" />
              </Field>
              <Field label="Email address" error={errors.email}>
                <input type="email" value={form.email} onChange={set('email')} />
              </Field>
              <Field label="Telephone" error={errors.phone}>
                <input value={form.phone} onChange={set('phone')} />
              </Field>
              <Field label="Gender">
                <select value={form.gender} onChange={set('gender')}>
                  <option value="">Prefer not to say</option>
                  <option>Female</option><option>Male</option><option>Other</option>
                </select>
              </Field>
              <Field label="Program / Department">
                <input value={form.program} onChange={set('program')} placeholder={cls.department} />
              </Field>
              <Field label="Year of study">
                <select value={form.yearOfStudy} onChange={set('yearOfStudy')}>
                  <option value="">Select year</option>
                  <option>Year 1</option><option>Year 2</option><option>Year 3</option>
                  <option>Year 4</option><option>Year 5</option>
                </select>
              </Field>
            </div>

            {/* Profile photo */}
            <div className="divider" />
            <div className="row" style={{ gap: 10, marginBottom: 12 }}>
              <Camera size={16} style={{ color: 'var(--navy-700)' }} />
              <h4 style={{ margin: 0 }}>Profile photo — required for face verification</h4>
            </div>
            <div style={{
              padding: 20, borderRadius: 12,
              border: `2px dashed ${errors.profilePhoto ? 'var(--red)' : form.profilePhoto ? 'var(--green)' : 'var(--gray-300)'}`,
              background: form.profilePhoto ? 'rgba(22,163,74,.04)' : 'var(--gray-50)',
              textAlign: 'center',
            }}>
              {form.profilePhoto ? (
                <div>
                  <img src={form.profilePhoto} alt="Profile" style={{
                    width: 160, height: 160, objectFit: 'cover',
                    borderRadius: '50%', border: '3px solid var(--green)', marginBottom: 12,
                  }} />
                  <div className="row" style={{ justifyContent: 'center', gap: 8, marginBottom: 8 }}>
                    <span className="badge green"><Check size={11} /> Face registered</span>
                  </div>
                  <div className="small muted" style={{ marginBottom: 12 }}>
                    This photo will be used to verify your identity at every attendance scan.
                  </div>
                  <button type="button" className="btn btn-outline btn-sm" onClick={removePhoto}>
                    <X size={13} /> Retake
                  </button>
                </div>
              ) : (
                <div>
                  <Camera size={44} style={{ color: 'var(--gray-400)', marginBottom: 12 }} />
                  <div className="small" style={{ fontWeight: 700, marginBottom: 6, fontSize: 13.5 }}>
                    Add a clear photo of your face
                  </div>
                  <div className="small muted" style={{ marginBottom: 16 }}>
                    Front-facing · well-lit · no hat or sunglasses
                  </div>
                  <div className="row" style={{ justifyContent: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-primary btn-sm" onClick={openCamera} disabled={photoBusy}>
                      <Camera size={14} /> Use camera
                    </button>
                    <label className="btn btn-outline btn-sm" style={{ cursor: 'pointer', margin: 0 }}>
                      <Upload size={14} /> Upload photo
                      <input type="file" accept="image/*" style={{ display: 'none' }}
                        onChange={(e) => handlePhotoUpload(e.target.files?.[0])} disabled={photoBusy} />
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
              {errors.profilePhoto && !form.profilePhoto && (
                <div className="small" style={{ color: 'var(--red)', marginTop: 12 }}>
                  {errors.profilePhoto}
                </div>
              )}
            </div>

            {/* Parent */}
            <div className="divider" />
            <h4 style={{ marginBottom: 12 }}>Parent / Guardian</h4>
            <div className="form-grid">
              <Field label="Parent full name">
                <input value={form.parentName} onChange={set('parentName')} />
              </Field>
              <Field label="Parent telephone">
                <input value={form.parentPhone} onChange={set('parentPhone')} />
              </Field>
              <Field label="Parent email" className="full" hint="Your parent will receive attendance notifications">
                <input type="email" value={form.parentEmail} onChange={set('parentEmail')} />
              </Field>
            </div>

            {/* RFID & security */}
            <div className="divider" />
            <div className="row" style={{ gap: 10, marginBottom: 12 }}>
              <CreditCard size={16} style={{ color: 'var(--navy-700)' }} />
              <h4 style={{ margin: 0 }}>RFID card & account security</h4>
            </div>
            <div className="form-grid">
              <Field label="RFID card UID" hint="Scan your card or type the printed UID" error={errors.rfidUid}>
                <input className="mono" value={form.rfidUid} onChange={set('rfidUid')} placeholder="A4:B2:C9:21" />
              </Field>
              <Field label="Password" error={errors.password}>
                <input type="password" value={form.password} onChange={set('password')} />
              </Field>
              <Field label="Confirm password" error={errors.confirm}>
                <input type="password" value={form.confirm} onChange={set('confirm')} />
              </Field>
            </div>

            <div className="demo-box mt-3">
              <div className="row" style={{ gap: 8 }}>
                <ShieldCheck size={14} style={{ color: 'var(--green)' }} />
                <span>Your RFID UID is unique — it cannot belong to two students.</span>
              </div>
              <div className="row" style={{ gap: 8, marginTop: 8 }}>
                <Camera size={14} style={{ color: 'var(--blue-500)' }} />
                <span>Your face photo will be compared at every attendance scan.</span>
              </div>
            </div>
          </div>

          <div className="modal-footer" style={{ position: 'static' }}>
            <Link to="/login" className="btn btn-ghost">
              <ArrowLeft size={14} /> Cancel
            </Link>
            <button className="btn btn-primary" disabled={busy}>
              {busy ? 'Submitting…' : 'Register & continue'}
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
              <video ref={videoRef} autoPlay playsInline muted
                style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', display: 'block' }} />
              <div style={{
                position: 'absolute', inset: '15%',
                border: '3px dashed rgba(255,255,255,.5)',
                borderRadius: '50%', pointerEvents: 'none',
              }} />
            </div>
            <div className="small muted" style={{ marginTop: 12, textAlign: 'center' }}>
              Position your face inside the circle · good lighting · no hat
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

/* ══════════════════════════════════════════════════════════════════
   Helper components
   ══════════════════════════════════════════════════════════════════ */

function InfoLine({ Icon, label, value }) {
  return (
    <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
      <span style={{ color: 'var(--gray-500)', marginTop: 2 }}><Icon size={14} /></span>
      <div style={{ minWidth: 0 }}>
        <div className="small muted" style={{ fontSize: 11 }}>{label}</div>
        <div className="small" style={{ fontWeight: 600 }}>{value}</div>
      </div>
    </div>
  );
}

function SimpleClassPage({ cls, children }) {
  return (
    <div className="public-page">
      <div className="public-shell">
        <div className="public-brand">
          <div className="logo">IB</div>
          <div>
            <div style={{ fontWeight: 700, color: 'var(--navy-800)' }}>ISHURIbox</div>
            <div className="small muted">Class invitation</div>
          </div>
        </div>

        <div className="card mb-3">
          <div className="card-body">
            <div className="row" style={{ gap: 12 }}>
              <span style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: 44, height: 44, borderRadius: 10,
                background: 'var(--blue-100)', color: 'var(--blue-500)', flexShrink: 0,
              }}>
                <School size={22} />
              </span>
              <div>
                <h2 style={{ fontSize: 18, margin: 0 }}>{cls.name}</h2>
                <div className="small muted" style={{ marginTop: 4 }}>
                  {cls.courseName} · {cls.courseCode}
                </div>
              </div>
            </div>
            <div className="divider" />
            <div className="grid grid-2" style={{ gap: 12 }}>
              <InfoLine Icon={Users}    label="Teacher"  value={cls.teacherName || '—'} />
              <InfoLine Icon={Calendar} label="Schedule" value={cls.schedule || '—'} />
              <InfoLine Icon={BookOpen} label="Department" value={cls.department || '—'} />
              <InfoLine Icon={MapPin}   label="Room"     value={cls.room || '—'} />
            </div>
          </div>
        </div>

        {children}
      </div>
    </div>
  );
}

function JoinClassCard({ cls, studentName, joining, onJoin }) {
  return (
    <div className="card">
      <div className="card-body" style={{ padding: '32px 28px', textAlign: 'center' }}>
        <div style={{
          width: 64, height: 64, borderRadius: '50%',
          background: 'rgba(59,130,246,.12)', color: 'var(--blue-500)',
          display: 'grid', placeItems: 'center', margin: '0 auto 20px',
        }}>
          <UserPlus size={28} />
        </div>

        <h2 style={{ fontSize: 22, marginBottom: 8, letterSpacing: '-.02em' }}>
          Join this class
        </h2>
        <p className="muted small" style={{ marginBottom: 28, maxWidth: 400, marginLeft: 'auto', marginRight: 'auto' }}>
          Hi <b>{studentName}</b> — you're signed in. Click below to join{' '}
          <b>{cls.name}</b>. Your teacher will see your request and approve you.
        </p>

        <button
          className="btn btn-primary"
          onClick={onJoin}
          disabled={joining}
          style={{ padding: '14px 32px', fontSize: 15, gap: 10 }}
        >
          {joining ? (
            <>
              <Loader size={16} style={{ animation: 'spin 1s linear infinite' }} />
              Joining…
            </>
          ) : (
            <>
              <CheckCircle2 size={16} />
              Join {cls.courseCode || 'class'}
            </>
          )}
        </button>

        <div className="small muted" style={{ marginTop: 20 }}>
          Signed in as <b>{studentName}</b>
        </div>
      </div>
    </div>
  );
}

function AlreadyEnrolledCard({ cls, status, onGoToDashboard }) {
  const isActive = status === 'active';
  return (
    <div className="card">
      <div className="card-body" style={{ padding: '32px 28px', textAlign: 'center' }}>
        <div style={{
          width: 64, height: 64, borderRadius: '50%',
          background: isActive ? 'rgba(22,163,74,.12)' : 'rgba(234,138,4,.12)',
          color: isActive ? 'var(--green)' : 'var(--orange)',
          display: 'grid', placeItems: 'center', margin: '0 auto 20px',
        }}>
          <CheckCircle2 size={30} />
        </div>

        <h2 style={{ fontSize: 22, marginBottom: 8, letterSpacing: '-.02em' }}>
          You're already enrolled
        </h2>
        <p className="muted small" style={{ marginBottom: 8 }}>
          You're in <b>{cls.name}</b>.
        </p>
        <div className="row" style={{ justifyContent: 'center', gap: 8, marginBottom: 28 }}>
          <span className={`badge ${isActive ? 'green' : 'orange'}`}>
            {isActive ? 'Active member' : 'Awaiting approval'}
          </span>
        </div>

        <button
          className="btn btn-primary"
          onClick={onGoToDashboard}
          style={{ padding: '12px 28px', fontSize: 14.5, gap: 8 }}
        >
          <GraduationCap size={16} />
          Go to my dashboard
        </button>
      </div>
    </div>
  );
}