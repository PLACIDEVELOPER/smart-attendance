import { Link } from 'react-router-dom';
import { LogIn } from 'lucide-react';

/* Background image — this must match a file in your public/ folder */
const BACKGROUND_IMAGE = '/img.jpg';

export default function Landing() {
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
      {/* ── 1. Background photo ──────────────────────────────── */}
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

      {/* ── 2. Light gradient overlay (photo visible) ────────── */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'linear-gradient(135deg, rgba(10,27,51,.35) 0%, rgba(15,37,71,.25) 50%, rgba(37,99,235,.20) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* ── 3. Vignette (darker edges, bright center) ────────── */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'radial-gradient(ellipse at center, transparent 0%, rgba(10,27,51,.45) 100%)',
          pointerEvents: 'none',
        }}
      />

      {/* ── 4. Glass card ────────────────────────────────────── */}
      <div
        style={{
          position: 'relative',
          zIndex: 1,
          maxWidth: 560,
          width: '100%',
          textAlign: 'center',
          padding: '48px 40px',
         
         
          borderRadius: 24,
          border: '1px solid rgba(255,255,255,.18)',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.45)',
        }}
      >
        {/* Brand */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 12,
            marginBottom: 32,
          }}
        >
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: 12,
              background:
                'linear-gradient(135deg, rgba(59,130,246,.95), rgba(6,182,212,.95))',
              display: 'grid',
              placeItems: 'center',
              fontWeight: 800,
              color: '#fff',
              fontSize: 16,
              letterSpacing: '-.03em',
              boxShadow: '0 8px 24px rgba(37,99,235,.4)',
            }}
          >
            IB
          </div>
          <div style={{ textAlign: 'left' }}>
            <div
              style={{
                fontWeight: 800,
                fontSize: 20,
                color: '#fff',
                letterSpacing: '-.02em',
                lineHeight: 1.1,
              }}
            >
              ISHURIbox
            </div>
            <div
              style={{
                fontSize: 10.5,
                color: 'rgba(255,255,255,.55)',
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

        {/* Welcome */}
        <h1
          style={{
            fontSize: 42,
            lineHeight: 1.1,
            fontWeight: 800,
            color: '#fff',
            letterSpacing: '-.03em',
            margin: 0,
            marginBottom: 16,
          }}
        >
          Welcome to ISHURIbox
        </h1>

        <p
          style={{
            fontSize: 16,
            lineHeight: 1.65,
            color: 'rgba(255,255,255,.82)',
            margin: 0,
            marginBottom: 40,
            maxWidth: 440,
            marginLeft: 'auto',
            marginRight: 'auto',
          }}
        >
          The attendance system used by your institution — every scan is
          verified twice before it becomes a record.
        </p>

        {/* Sign in */}
        <Link
          to="/login"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            padding: '16px 36px',
            fontSize: 15,
            fontWeight: 600,
            color: '#fff',
            background: 'linear-gradient(135deg, var(--blue-500), #8893b6)',
            borderRadius: 12,
            textDecoration: 'none',
            boxShadow: '0 8px 24px rgba(236, 239, 247, 0.5)',
            transition: 'transform .15s ease, box-shadow .15s ease',
            minWidth: 240,
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.transform = 'translateY(-2px)';
            e.currentTarget.style.boxShadow = '0 12px 32px rgba(37,99,235,.6)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.transform = 'none';
            e.currentTarget.style.boxShadow = '0 8px 24px rgba(37,99,235,.5)';
          }}
        >
          <LogIn size={18} />
          Sign in to your account
        </Link>

        {/* Footer */}
        <div
          style={{
            marginTop: 40,
            fontSize: 11.5,
            color: 'rgba(255,255,255,.5)',
            letterSpacing: '.02em',
          }}
        >
          © {new Date().getFullYear()} ISHURIbox · Final-year Computer Science project
        </div>
      </div>
    </div>
  );
}