import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { ref, onValue } from 'firebase/database';
import { rtdb } from '../services/firebase.js';
import { useAuth } from '../context/AuthContext.jsx';
import { verifyFaceForToken } from '../services/attendance.js';
import FaceCapture from '../components/FaceCapture.jsx';
import { Empty } from '../components/ui.jsx';
import {
  ShieldCheck, CheckCircle2, XCircle, LogIn,
} from 'lucide-react';

// ── Firebase path — MUST match attendance.js's createVerificationToken ──
// attendance.js writes to `verificationTokens/<token>` — this must match.
const TOKEN_PATH = 'verificationTokens';

export default function VerifyFace() {
  const { token } = useParams();
  const { session, login } = useAuth();
  const navigate = useNavigate();

  const [vt, setVt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tokenError, setTokenError] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');

  /* ─── Subscribe to the token (re-runs on sign-in) ─── */
  useEffect(() => {
    setLoading(true);
    setTokenError('');

    const tokenRef = ref(rtdb, `${TOKEN_PATH}/${token}`);
    const unsub = onValue(
      tokenRef,
      (snap) => {
        setVt(snap.exists() ? snap.val() : null);
        setLoading(false);
      },
      (error) => {
        console.error('[VerifyFace] subscribe failed:', error);
        setTokenError(error?.message || 'Could not load verification token');
        setLoading(false);
      }
    );
    return () => unsub();
  }, [token, session]);

  /* ─── Safe expiry parser ─── */
  const parseExpiry = (val) => {
    if (!val) return 0;
    if (typeof val === 'number') return val;
    if (typeof val === 'string') {
      const t = new Date(val).getTime();
      return isNaN(t) ? 0 : t;
    }
    if (typeof val === 'object' && val['.sv']) return Date.now();
    return 0;
  };

  /* ─── Face capture handler ─── */
  const handleFaceCaptured = async (descriptor, thumbnail) => {
    setBusy(true);
    try {
      const res = await verifyFaceForToken({
        token,
        descriptor,
        thumbnail,
        authUid: session?.uid || null,
        verifiedByTeacher: false,
      });
      setResult(res);
    } catch (e) {
      setResult({ ok: false, message: e?.message || 'Verification failed' });
    } finally {
      setBusy(false);
    }
  };

  /* ─── Sign-in handler ─── */
  const handleSignIn = async (e) => {
    e.preventDefault();
    setAuthError('');
    setBusy(true);
    try {
      await login(email, password);
    } catch (e) {
      setAuthError(e?.message || 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  /* ═══════ RENDER STATES ═══════ */

  // 1. Loading
  if (loading) {
    return (
      <div className="public-page"><div className="public-shell">
        <div className="card"><div className="card-body">Loading…</div></div>
      </div></div>
    );
  }

  // 2. Token not found
  if (!vt) {
    return (
      <div className="public-page"><div className="public-shell">
        <div className="card"><div className="card-body">
          <Empty
            emoji="🔗"
            title="Invalid link"
            hint={
              tokenError
                ? `Could not load token: ${tokenError}`
                : 'This verification link was not found.'
            }
          />
          <Link className="btn btn-outline mt-3" to="/">Go home</Link>
        </div></div>
      </div></div>
    );
  }

  // 3. Already verified
  if (vt.status === 'verified') {
    return (
      <div className="public-page"><div className="public-shell">
        <div className="card"><div className="card-body">
          <div className="verify-result ok">
            <div className="big"><CheckCircle2 size={56} style={{ color: 'var(--green-dark)' }} /></div>
            <h2>Already verified</h2>
            <p className="muted">Your attendance for this session is already recorded.</p>
          </div>
          <Link className="btn btn-primary btn-block mt-3" to="/student">
            View my dashboard
          </Link>
        </div></div>
      </div></div>
    );
  }

  // 4. Expired
  const expiresAt = parseExpiry(vt.expiresAt);
  const isExpired =
    vt.status === 'expired' ||
    vt.status === 'used' ||
    (expiresAt > 0 && expiresAt < Date.now());

  if (isExpired) {
    return (
      <div className="public-page"><div className="public-shell">
        <div className="card"><div className="card-body">
          <div className="verify-result fail">
            <div className="big"><XCircle size={56} style={{ color: 'var(--red-dark)' }} /></div>
            <h2>Link expired</h2>
            <p className="muted">Ask your teacher to scan your card again.</p>
          </div>
          <Link className="btn btn-outline btn-block mt-3" to="/student">
            Back to dashboard
          </Link>
        </div></div>
      </div></div>
    );
  }

  // 5. Not signed in → sign-in form
  if (!session) {
    return (
      <div className="public-page"><div className="public-shell" style={{ maxWidth: 420 }}>
        <div className="public-brand">
          <div className="logo">IB</div>
          <div>
            <div style={{ fontWeight: 700, color: 'var(--navy-800)' }}>ISHURIbox</div>
            <div className="small muted">Face verification</div>
          </div>
        </div>

        <div className="card mb-3"><div className="card-body">
          <div className="row" style={{ gap: 12 }}>
            <ShieldCheck size={32} style={{ color: 'var(--blue-500)' }} />
            <div>
              <h3 style={{ margin: 0 }}>Sign in to verify</h3>
              <div className="small muted" style={{ marginTop: 4 }}>
                Verify as <b>{vt.studentName || 'student'}</b>
                {vt.studentId ? ` (${vt.studentId})` : ''}
              </div>
            </div>
          </div>
        </div></div>

        <form className="card" onSubmit={handleSignIn}>
          <div className="card-body">
            <div className="field">
              <label>Email</label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                disabled={busy}
              />
            </div>
            <div className="field mt-2">
              <label>Password</label>
              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                disabled={busy}
              />
            </div>
            {authError && (
              <div className="small mt-2" style={{ color: 'var(--red)' }}>{authError}</div>
            )}
            <button
              type="submit"
              className="btn btn-primary btn-block mt-3"
              disabled={busy}
              style={{ gap: 8 }}
            >
              <LogIn size={16} /> {busy ? 'Signing in…' : 'Sign in to continue'}
            </button>
          </div>
        </form>
      </div></div>
    );
  }

  // 6. Signed in as wrong user
  if (vt.studentUid && session.uid !== vt.studentUid) {
    return (
      <div className="public-page"><div className="public-shell">
        <div className="card"><div className="card-body">
          <div className="verify-result fail">
            <div className="big"><XCircle size={56} style={{ color: 'var(--red-dark)' }} /></div>
            <h2>Wrong account</h2>
            <p className="muted">
              This verification is for <b>{vt.studentName || 'another student'}</b>,
              but you are signed in as a different user.
            </p>
          </div>
          <Link className="btn btn-outline btn-block mt-3" to="/login">
            Switch account
          </Link>
        </div></div>
      </div></div>
    );
  }

  // 7. Result
  if (result) {
    return (
      <div className="public-page"><div className="public-shell">
        <div className="card"><div className="card-body">
          {result.ok ? (
            <div className="verify-result ok">
              <div className="big"><CheckCircle2 size={56} style={{ color: 'var(--green-dark)' }} /></div>
              <h2>Attendance recorded</h2>
              <p className="muted">{result.message}</p>
              {result.record && (
                <div className="demo-box mt-3" style={{ textAlign: 'left' }}>
                  <b>Time:</b> {result.record.time}<br />
                  <b>Method:</b> {result.record.verificationMethod}<br />
                  <b>Class:</b> {result.record.course}
                </div>
              )}
            </div>
          ) : (
            <div className="verify-result fail">
              <div className="big"><XCircle size={56} style={{ color: 'var(--red-dark)' }} /></div>
              <h2>Verification failed</h2>
              <p className="muted">{result.message}</p>
            </div>
          )}
          <Link className="btn btn-primary btn-block mt-3" to="/student">
            Back to dashboard
          </Link>
        </div></div>
      </div></div>
    );
  }

  // 8. Face capture
  return (
    <div className="public-page"><div className="public-shell" style={{ maxWidth: 480 }}>
      <div className="public-brand">
        <div className="logo">IB</div>
        <div>
          <div style={{ fontWeight: 700, color: 'var(--navy-800)' }}>ISHURIbox</div>
          <div className="small muted">Face verification</div>
        </div>
      </div>

      <div className="card mb-3"><div className="card-body">
        <div className="row" style={{ gap: 12 }}>
          <ShieldCheck size={24} style={{ color: 'var(--blue-500)' }} />
          <div>
            <div style={{ fontWeight: 600 }}>Verify your identity</div>
            <div className="small muted">
              Signed in as <b>{session.name || session.email || 'student'}</b>
            </div>
            <div className="small muted">
              {vt.course || 'Course'} · {vt.sessionId ? vt.sessionId.slice(-6) : '—'}
            </div>
          </div>
        </div>
      </div></div>

      <div className="card"><div className="card-body">
        <FaceCapture
          mode="verify"
          onCapture={handleFaceCaptured}
          onCancel={() => navigate('/student')}
          buttonLabel="Verify attendance"
          headerHint="Position your face in the circle, then capture."
        />
        {busy && (
          <div className="small muted mt-3" style={{ textAlign: 'center' }}>
            Verifying…
          </div>
        )}
      </div></div>
    </div>
  );
}