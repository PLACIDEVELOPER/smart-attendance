import { useState, useEffect } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import {
  LogIn, ArrowLeft, Mail, Lock, UserPlus, Eye, EyeOff, Loader, X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

const BACKGROUND_IMAGE = '/img2.jpg';

const HOME_FOR = {
  teacher:    '/teacher',
  student:    '/student',
  superadmin: '/admin',
  parent:     '/parent',
};

export default function Login() {
  const { login, resetPassword } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const loc = useLocation();

  const [email, setEmail]               = useState('');
  const [password, setPassword]         = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [err, setErr]                   = useState('');
  const [busy, setBusy]                 = useState(false);
  const [mounted, setMounted]           = useState(false);

  const [showReset, setShowReset]       = useState(false);
  const [resetEmail, setResetEmail]     = useState('');
  const [resetBusy, setResetBusy]       = useState(false);
  const [resetMsg, setResetMsg]         = useState('');
  const [resetErr, setResetErr]         = useState('');

  useEffect(() => {
    setMounted(true);
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    setBusy(true);

    try {
      const s = await login(email.trim().toLowerCase(), password);

      if (!s || typeof s !== 'object') {
        throw new Error('Login returned no session. Please try again.');
      }
      if (!s.role) {
        throw new Error('No role was resolved for this account. Contact an administrator.');
      }

      const displayName = s.name || s.email || 'user';
      toast('Signed in', `Welcome back, ${displayName}.`, 'success');

      const next = loc.state?.from?.pathname || HOME_FOR[s.role] || '/';
      navigate(next, { replace: true });
    } catch (ex) {
      const msg = ex?.message || 'Sign-in failed';
      setErr(msg);
      toast('Sign-in failed', msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openReset = () => {
    setResetEmail(email.trim().toLowerCase());
    setResetMsg('');
    setResetErr('');
    setShowReset(true);
  };

  const handleReset = async (e) => {
    e.preventDefault();
    setResetErr('');
    setResetMsg('');
    const target = resetEmail.trim().toLowerCase();
    if (!target) {
      setResetErr('Enter your registered email address.');
      return;
    }

    setResetBusy(true);
    try {
      if (typeof resetPassword !== 'function') {
        throw new Error('Password reset is not available right now.');
      }
      await resetPassword(target);
      setEmail(target);
      setResetMsg('Reset link sent. Check your inbox (and spam folder) to set a new password.');
      toast('Reset link sent', `Check ${target} to complete your password reset.`, 'success');
    } catch (ex) {
      const msg = ex?.message || 'Could not send reset email.';
      setResetErr(msg);
      toast('Reset failed', msg, 'error');
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        overflow: 'hidden',
        padding: '24px',
      }}
    >
      {/* ── Background photo ─────────────────────────────── */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: `url('${BACKGROUND_IMAGE}')`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat',
          transform: 'scale(1.02)',
        }}
      />

      {/* ── Gradient overlay ─────────────────────────────── */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'linear-gradient(135deg, rgba(10,27,51,.35) 0%, rgba(15,37,71,.25) 50%, rgba(37,99,235,.20) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* ── Vignette ─────────────────────────────────────── */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'radial-gradient(ellipse at center, transparent 0%, rgba(10,27,51,.45) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* ═══════════════════════════════════════════════════
          BACK TO HOME — fixed, always visible, top-left
          ═══════════════════════════════════════════════════ */}
      <Link
        to="/"
        className="login-back-btn"
        aria-label="Back to home"
        style={{
          position: 'fixed',
          top: 20,
          left: 20,
          zIndex: 100,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          padding: '11px 18px 11px 14px',
          background: 'rgba(10, 27, 51, 0.85)',
          backdropFilter: 'blur(14px)',
          WebkitBackdropFilter: 'blur(14px)',
          border: '1px solid rgba(255,255,255,.22)',
          borderRadius: 12,
          color: '#fffdfd',
          textDecoration: 'none',
          fontSize: 13.5,
          fontWeight: 600,
          letterSpacing: '-.005em',
          boxShadow: '0 4px 16px rgba(0,0,0,.3)',
          transition: 'background .15s, border-color .15s, transform .15s',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.background = 'rgba(10, 27, 51, 1)';
          e.currentTarget.style.borderColor = 'rgba(255,255,255,.35)';
          e.currentTarget.style.transform = 'translateY(-1px)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.background = 'rgba(10, 27, 51, 0.85)';
          e.currentTarget.style.borderColor = 'rgba(255,255,255,.22)';
          e.currentTarget.style.transform = 'none';
        }}
      >
        <ArrowLeft size={15} />
        <span>Back to home</span>
      </Link>

      {/* ═══════════════════════════════════════════════════
          GLASS CARD
          ═══════════════════════════════════════════════════ */}
      <div
        style={{
          position: 'relative',
          zIndex: 1,
          width: '100%',
          maxWidth: 440,
          padding: 'clamp(32px, 6vw, 44px) clamp(24px, 5vw, 40px) 36px',
          WebkitBackdropFilter: 'blur(20px)',
          borderRadius: 24,
          border: '1px solid rgba(255,255,255,.16)',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.45)',
          opacity: mounted ? 1 : 0,
          transform: mounted ? 'translateY(0)' : 'translateY(12px)',
          transition: 'opacity .45s ease, transform .45s ease',
        }}
      >
        {/* Brand */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            marginBottom: 32,
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 11,
              background: 'linear-gradient(135deg, rgba(123, 141, 170, 0.95), rgba(6,182,212,.95))',
              display: 'grid',
              placeItems: 'center',
              fontWeight: 800,
              color: '#0c0c0c',
              fontSize: 15,
              letterSpacing: '-.03em',
              boxShadow: '0 8px 20px rgba(14, 15, 17, 0.4)',
            }}
          >
            IB
          </div>
          <div>
            <div
              style={{
                fontWeight: 800,
                fontSize: 18,
                color: '#ffffff',
                letterSpacing: '-.02em',
                lineHeight: 1.1,
              }}
            >
              ISHURIbox
            </div>
            <div
              style={{
                fontSize: 13,
                color: 'rgba(12, 10, 10, 0.55)',
                letterSpacing: '.12em',
                textTransform: 'uppercase',
                fontWeight: 600,
                marginTop: 2,
              }}
            >
              Hybrid Attendance
            </div>
          </div>
        </div>

        {/* Heading */}
        <h1
          style={{
            fontSize: 28,
            fontWeight: 800,
            color: '#fff',
            letterSpacing: '-.025em',
            lineHeight: 1.2,
            margin: 0,
            marginBottom: 8,
          }}
        >
          Welcome back
        </h1>
        <p
          style={{
            fontSize: 20,
            color: 'rgba(255, 255, 255, 0.69)',
            margin: 0,
            marginBottom: 28,
            lineHeight: 1.5,
          }}
        >
          Sign in to continue to your dashboard.
        </p>

        {/* Form */}
        <form onSubmit={submit} style={{ display: 'grid', gap: 14 }}>
          {/* Email */}
          <div style={{ display: 'grid', gap: 6 }}>
            <label
              htmlFor="login-email"
              style={{
                fontSize: 20,
                fontWeight: 600,
                color: 'rgba(255,255,255,.75)',
                letterSpacing: '.01em',
              }}
            >
              Email address
            </label>
            <div style={{ position: 'relative' }}>
              <Mail
                size={16}
                style={{
                  position: 'absolute',
                  left: 20,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'rgba(7, 3, 3, 0.4)',
                  pointerEvents: 'none',
                }}
              />
              <input
                id="login-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                autoFocus
                placeholder="you@institution.edu"
                style={{
                  width: '100%',
                  padding: '13px 14px 13px 42px',
                  fontSize: 20,
                  color: '#fff',
                  background: 'rgba(253, 250, 250, 0.06)',
                  border: '1px solid rgba(255,255,255,.12)',
                  borderRadius: 10,
                  outline: 'none',
                  transition: 'border-color .15s, background .15s',
                }}
                onFocus={(e) => {
                  e.target.style.borderColor = 'rgba(59,130,246,.7)';
                  e.target.style.background = 'rgba(255,255,255,.09)';
                }}
                onBlur={(e) => {
                  e.target.style.borderColor = 'rgba(255,255,255,.12)';
                  e.target.style.background = 'rgba(255,255,255,.06)';
                }}
              />
            </div>
          </div>

          {/* Password */}
          <div style={{ display: 'grid', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <label
                htmlFor="login-password"
                style={{
                  fontSize: 20,
                  fontWeight: 600,
                  color: 'rgba(255,255,255,.75)',
                  letterSpacing: '.01em',
                }}
              >
                Password
              </label>
              <button
                type="button"
                onClick={openReset}
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: 0,
                  color: 'rgba(147, 197, 253, 0.9)',
                  fontSize: 13.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  textDecoration: 'underline',
                }}
              >
                Forgot password?
              </button>
            </div>
            <div style={{ position: 'relative' }}>
              <Lock
                size={16}
                style={{
                  position: 'absolute',
                  left: 14,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'rgba(255,255,255,.4)',
                  pointerEvents: 'none',
                }}
              />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                placeholder="••••••••"
                style={{
                  width: '100%',
                  padding: '13px 44px 13px 42px',
                  fontSize: 20,
                  color: '#fff',
                  background: 'rgba(255,255,255,.06)',
                  border: `1px solid ${err ? 'rgba(239,68,68,.6)' : 'rgba(255,255,255,.12)'}`,
                  borderRadius: 10,
                  outline: 'none',
                  transition: 'border-color .15s, background .15s',
                }}
                onFocus={(e) => {
                  e.target.style.borderColor = 'rgba(59,130,246,.7)';
                  e.target.style.background = 'rgba(255,255,255,.09)';
                }}
                onBlur={(e) => {
                  e.target.style.borderColor = err ? 'rgba(239,68,68,.6)' : 'rgba(255,255,255,.12)';
                  e.target.style.background = 'rgba(255,255,255,.06)';
                }}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                style={{
                  position: 'absolute',
                  right: 8,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  display: 'grid',
                  placeItems: 'center',
                  width: 32,
                  height: 32,
                  background: 'transparent',
                  border: 'none',
                  borderRadius: 6,
                  color: 'rgba(255,255,255,.5)',
                  cursor: 'pointer',
                  transition: 'color .15s, background .15s',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.color = 'rgba(255,255,255,.9)';
                  e.currentTarget.style.background = 'rgba(255,255,255,.06)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.color = 'rgba(255,255,255,.5)';
                  e.currentTarget.style.background = 'transparent';
                }}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {err && (
              <div style={{ fontSize: 12, color: '#fca5a5', marginTop: 2 }}>
                {err}
              </div>
            )}
          </div>

          {/* Submit */}
          <button
            type="submit"
            disabled={busy}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              padding: '14px 20px',
              marginTop: 8,
              fontSize: 14.5,
              fontWeight: 600,
              color: '#fff',
              background: busy
                ? 'rgba(37,99,235,.5)'
                : 'linear-gradient(135deg, var(--blue-500), #1d4ed8)',
              border: 'none',
              borderRadius: 10,
              cursor: busy ? 'not-allowed' : 'pointer',
              boxShadow: '0 8px 24px rgba(37,99,235,.4)',
              transition: 'transform .15s, box-shadow .15s',
            }}
            onMouseEnter={(e) => {
              if (!busy) {
                e.currentTarget.style.transform = 'translateY(-1px)';
                e.currentTarget.style.boxShadow = '0 12px 28px rgba(37,99,235,.55)';
              }
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.transform = 'none';
              e.currentTarget.style.boxShadow = '0 8px 24px rgba(37,99,235,.4)';
            }}
          >
            {busy ? (
              <>
                <Loader size={16} style={{ animation: 'spin 1s linear infinite' }} />
                Signing in…
              </>
            ) : (
              <>
                <LogIn size={16} />
                Sign in
              </>
            )}
          </button>
        </form>

        {/* Divider */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            margin: '26px 0 18px',
          }}
        >
          <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,.1)' }} />
          <span
            style={{
              fontSize: 10.5,
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '.1em',
              color: 'rgba(255,255,255,.4)',
            }}
          >
            new here
          </span>
          <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,.1)' }} />
        </div>

        {/* Teacher registration */}
        <Link
          to="/register/teacher"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            padding: '12px 18px',
            fontSize: 13.5,
            fontWeight: 500,
            color: 'rgba(255,255,255,.85)',
            background: 'rgba(255,255,255,.04)',
            border: '1px solid rgba(255,255,255,.12)',
            borderRadius: 10,
            textDecoration: 'none',
            transition: 'background .15s, border-color .15s',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = 'rgba(255,255,255,.09)';
            e.currentTarget.style.borderColor = 'rgba(255,255,255,.2)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = 'rgba(255,255,255,.04)';
            e.currentTarget.style.borderColor = 'rgba(255,255,255,.12)';
          }}
        >
          <UserPlus size={15} />
          Create a teacher account
        </Link>

        {/* Footer */}
        <div
          style={{
            marginTop: 24,
            fontSize: 11,
            color: 'rgba(255,255,255,.35)',
            textAlign: 'center',
            letterSpacing: '.02em',
          }}
        >
          © {new Date().getFullYear()} ISHURIbox
        </div>
      </div>

      {/* ═══════════════════════════════════════════════════
          RESET PASSWORD OVERLAY (matches glass card)
          ═══════════════════════════════════════════════════ */}
      {showReset && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Reset password"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 200,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            background: 'rgba(10, 27, 51, 0.55)',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 420,
              padding: '32px 28px',
              backdropFilter: 'blur(20px)',
              WebkitBackdropFilter: 'blur(20px)',
              borderRadius: 24,
              border: '1px solid rgba(255,255,255,.18)',
              boxShadow: '0 24px 64px rgba(0, 0, 0, 0.5)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: '#fff' }}>
                Reset password
              </h2>
              <button
                type="button"
                onClick={() => setShowReset(false)}
                aria-label="Close reset modal"
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'rgba(255,255,255,.7)',
                  cursor: 'pointer',
                  padding: 4,
                }}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ margin: '0 0 18px', fontSize: 15, color: 'rgba(255,255,255,.72)', lineHeight: 1.5 }}>
              Enter your registered email to receive a Firebase password reset link.
            </p>

            <form onSubmit={handleReset} style={{ display: 'grid', gap: 14 }}>
              <div style={{ position: 'relative' }}>
                <Mail
                  size={16}
                  style={{
                    position: 'absolute',
                    left: 16,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'rgba(255,255,255,.45)',
                    pointerEvents: 'none',
                  }}
                />
                <input
                  type="email"
                  required
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="you@institution.edu"
                  style={{
                    width: '100%',
                    padding: '13px 14px 13px 42px',
                    fontSize: 16,
                    color: '#fff',
                    background: 'rgba(255,255,255,.06)',
                    border: '1px solid rgba(255,255,255,.14)',
                    borderRadius: 10,
                    outline: 'none',
                  }}
                />
              </div>

              {resetErr && <div style={{ fontSize: 13, color: '#fca5a5' }}>{resetErr}</div>}
              {resetMsg && <div style={{ fontSize: 13, color: '#86efac' }}>{resetMsg}</div>}

              <button
                type="submit"
                disabled={resetBusy}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  padding: '13px 18px',
                  fontSize: 14.5,
                  fontWeight: 600,
                  color: '#fff',
                  background: resetBusy
                    ? 'rgba(37,99,235,.5)'
                    : 'linear-gradient(135deg, var(--blue-500), #1d4ed8)',
                  border: 'none',
                  borderRadius: 10,
                  cursor: resetBusy ? 'not-allowed' : 'pointer',
                  boxShadow: '0 8px 24px rgba(37,99,235,.4)',
                }}
              >
                {resetBusy ? (
                  <>
                    <Loader size={16} style={{ animation: 'spin 1s linear infinite' }} />
                    Sending…
                  </>
                ) : (
                  'Send reset link'
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Animations + responsive back button */}
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }

        @media (max-width: 520px) {
          .login-back-btn span { display: none; }
          .login-back-btn {
            padding: 11px 12px !important;
            gap: 0 !important;
          }
        }
      `}</style>
    </div>
  );
}