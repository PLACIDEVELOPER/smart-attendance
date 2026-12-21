import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { db } from '../services/db.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useDB } from '../context/DBContext.jsx';
import { login as svcLogin } from '../services/auth.js';
import { consumeVerificationToken } from '../services/attendance.js';
import { Field } from '../components/ui.jsx';

export default function VerifyQR() {
  useDB();
  const { token } = useParams();
  const { session, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const vt = db.get(`verificationTokens/${token}`);

  useEffect(() => {
    if (!vt || !session || result) return;
    if (session.role !== 'student') {
      setResult({ ok: false, message: 'Only the student themselves can verify attendance.' });
      return;
    }
    setBusy(true);
    const r = consumeVerificationToken(token, session.uid);
    setResult(r);
    setBusy(false);
  }, [vt, session, token, result]);

  const doLogin = async (e) => {
    e.preventDefault();
    try { await login(email, password); }
    catch (ex) { setResult({ ok: false, message: ex.message }); }
  };

  if (!vt) {
    return (
      <div className="public-page"><div className="public-shell"><div className="card">
        <div className="card-body">
          <div className="verify-result fail">
            <div className="big">❌</div>
            <h2>Invalid verification link</h2>
            <p className="muted">This QR token is unknown or has been removed.</p>
          </div>
          <Link className="btn btn-outline" to="/">Go home</Link>
        </div>
      </div></div></div>
    );
  }

  const cls = db.get(`classes/${vt.classId}`);

  return (
    <div className="public-page">
      <div className="public-shell" style={{ maxWidth: 560 }}>
        <div className="public-brand">
          <div className="logo">UT</div>
          <div>
            <div style={{ fontWeight: 700, color: 'var(--navy-800)' }}>UniTrack</div>
            <div className="small muted">Dual-identity attendance verification</div>
          </div>
        </div>

        <div className="card mb-3">
          <div className="card-body">
            <h3>{cls?.courseName || vt.course}</h3>
            <div className="small muted mt-1">
              Session {vt.sessionId} · RFID {vt.rfidUid} · expires {new Date(vt.expiresAt).toLocaleTimeString()}
            </div>
          </div>
        </div>

        {!session && (
          <form className="card" onSubmit={doLogin}>
            <div className="card-header"><h3>Sign in to confirm your attendance</h3></div>
            <div className="card-body">
              <Field label="Student email">
                <input type="email" value={email} onChange={e => setEmail(e.target.value)} required />
              </Field>
              <div style={{ height: 12 }} />
              <Field label="Password">
                <input type="password" value={password} onChange={e => setPassword(e.target.value)} required />
              </Field>
              <button className="btn btn-primary btn-block mt-3" disabled={busy}>Sign in & verify</button>
              <div className="demo-box">Use <code>student@demo.edu</code> / <code>demo1234</code> for the demo.</div>
            </div>
          </form>
        )}

        {session && (
          <div className="card">
            <div className="card-body">
              {busy && !result && <div className="verify-result"><div className="big">⏳</div><h2>Verifying identity…</h2></div>}
              {result && result.ok && (
                <div className="verify-result ok">
                  <div className="big">✅</div>
                  <h2>{result.already ? 'Already recorded' : 'Verified & recorded'}</h2>
                  <p className="muted">{result.message}</p>
                  {result.record && (
                    <div className="demo-box" style={{ textAlign: 'left' }}>
                      <b>Attendance ID:</b> <span className="mono">{result.record.id}</span><br />
                      <b>Student:</b> {result.record.studentName} ({result.record.studentId})<br />
                      <b>Time:</b> {result.record.time}<br />
                      <b>Method:</b> {result.record.verificationMethod}
                    </div>
                  )}
                </div>
              )}
              {result && !result.ok && (
                <div className="verify-result fail">
                  <div className="big">⛔</div>
                  <h2>Verification failed</h2>
                  <p className="muted">{result.message}</p>
                </div>
              )}
              <div className="row" style={{ justifyContent: 'center', marginTop: 16 }}>
                <button className="btn btn-outline" onClick={() => navigate('/student')}>
                  Go to my dashboard
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}