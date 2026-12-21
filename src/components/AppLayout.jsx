import { useState } from 'react';
import { NavLink, useNavigate, Link } from 'react-router-dom';
import { Menu, LogOut, Mail } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useDB } from '../context/DBContext.jsx';
import { initials } from '../utils/format.js';

function NavIcon({ icon }) {
  if (!icon) return null;
  if (typeof icon === 'string') {
    return <span className="nav-ico nav-ico-text">{icon}</span>;
  }
  const Icon = icon;
  try {
    return (
      <span className="nav-ico">
        <Icon size={18} strokeWidth={2} />
      </span>
    );
  } catch {
    return null;
  }
}

export default function AppLayout({ title, subtitle, nav, children }) {
  const ctx = useDB();
  const { session, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  const profile =
    session?.role === 'student'
      ? ctx.get(`students/${session.uid}`)
      : session?.role === 'teacher'
        ? ctx.get(`teachers/${session.uid}`)
        : ctx.get(`users/${session.uid}`);

  const profilePhoto = profile?.profilePhoto || profile?.photoURL || null;
  const displayName  = profile?.fullName || session?.name || 'User';
  const displayEmail = profile?.email || session?.email || '';
  const displayRole  = session?.role || 'guest';

  const profilePath =
    session?.role === 'student'    ? '/student/profile' :
    session?.role === 'teacher'    ? '/teacher/profile' :
    session?.role === 'superadmin' ? '/admin' :
                                     '/';

  const unread = Object.values(ctx.get('notifications') || {})
    .filter(n => n.toUid === session?.uid && !n.read).length;

  return (
    <div className="app-shell">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <div className="logo">IB</div>
          <div>
            <div className="brand-text">ISHURIbox</div>
            <span className="brand-sub">Attendance</span>
          </div>
        </div>

        <nav className="sidebar-nav" onClick={() => setOpen(false)}>
          {nav.map((group, i) => (
            <div key={i}>
              {group.label && <div className="sidebar-section-label">{group.label}</div>}
              {group.items.map(item => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                >
                  <NavIcon icon={item.icon} />
                  <span>{item.label}</span>
                  {item.to.includes('notifications') && unread > 0 && (
                    <span className="nav-badge">{unread}</span>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button
            className="btn btn-outline btn-sm btn-block"
            onClick={() => { logout(); navigate('/login'); }}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}
          >
            <LogOut size={14} />
            Sign out
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <button
            className="menu-btn"
            onClick={() => setOpen(o => !o)}
            aria-label="Menu"
          >
            <Menu size={20} />
          </button>

          <div className="topbar-title">
            <h1>{title}</h1>
            {subtitle && <div className="subtitle">{subtitle}</div>}
          </div>

          {/* ═══════════════════════════════════════════════════
              PROFILE — name, role, email
              ═══════════════════════════════════════════════════ */}
          <div className="topbar-profile">
            <Link
              to={profilePath}
              className="topbar-profile-inner"
              title="Open profile"
            >
              {/* Photo */}
              <div className="topbar-photo-wrap">
                {profilePhoto ? (
                  <img src={profilePhoto} alt={displayName} className="topbar-photo" />
                ) : (
                  <div className="topbar-avatar-fallback">
                    {initials(displayName)}
                  </div>
                )}
              </div>

              {/* Info */}
              <div className="topbar-profile-info">
                <div className="tp-name-row">
                  <span className="tp-name">{displayName}</span>
                  <span className={`tp-role tp-role-${displayRole}`}>
                    {displayRole}
                  </span>
                </div>

                {displayEmail && (
                  <div className="tp-email-row">
                    <Mail size={12} />
                    <span className="tp-email-text">{displayEmail}</span>
                  </div>
                )}
              </div>
            </Link>

            <span className="topbar-live">
              <span className="pulse-dot" /> Live
            </span>
          </div>
        </header>

        <main className="app-content">{children}</main>
      </div>
    </div>
  );
}