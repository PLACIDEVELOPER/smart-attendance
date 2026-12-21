import { db } from '../../services/db.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useDB } from '../../context/DBContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, Empty } from '../../components/ui.jsx';
import { teacherNav } from './_nav.js';
import { markAllReadForUser, markRead, notificationsFor } from '../../services/notifications.js';

export default function NotificationsPage() {
  useDB();
  const { session } = useAuth();
  const list = notificationsFor(session.uid);

  return (
    <AppLayout title="Notifications" subtitle="Real-time alerts from sessions, registrations and verification failures" nav={teacherNav}>
      <Card
        title={`${list.length} notifications`}
        actions={<button className="btn btn-outline btn-sm" onClick={() => markAllReadForUser(session.uid)}>Mark all read</button>}
        flush
      >
        {list.length === 0 && <Empty emoji="🔔" title="No notifications yet" />}
        {list.map(n => (
          <div key={n.id}
            style={{
              padding: '14px 20px',
              borderBottom: '1px solid var(--gray-100)',
              background: n.read ? '#fff' : 'rgba(37,99,235,.04)',
              cursor: 'pointer'
            }}
            onClick={() => markRead(n.id)}
          >
            <div className="row between">
              <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
                <span style={{ fontSize: 18 }}>
                  {n.type === 'success' ? '✅' : n.type === 'error' ? '⚠️' : n.type === 'warn' ? '⏳' : '🔔'}
                </span>
                <div>
                  <div style={{ fontWeight: 600, color: 'var(--navy-800)' }}>{n.title}</div>
                  <div className="small muted" style={{ marginTop: 2 }}>{n.message}</div>
                  <div className="small muted" style={{ marginTop: 4 }}>
                    🕒 {new Date(n.createdAt).toLocaleString()}
                    {n.delivery?.email === 'simulated' && <span> · ✉️ email simulated</span>}
                    {n.delivery?.sms === 'simulated' && <span> · 📱 SMS simulated</span>}
                  </div>
                </div>
              </div>
              {!n.read && <span className="badge blue"><span className="dot" />New</span>}
            </div>
          </div>
        ))}
      </Card>
    </AppLayout>
  );
}