import { Link } from 'react-router-dom';
import { db } from '../../services/db.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useDB } from '../../context/DBContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, Stat, StatusBadge, Empty, Avatar } from '../../components/ui.jsx';
import { parentNav } from './_nav.js';
import { todayISO, pct } from '../../utils/format.js';

export default function ParentDashboard() {
  useDB();
  const { session } = useAuth();
  const parent = db.get(`parents/${session.uid}`) || {};
  const childIds = Object.keys(parent.childIds || {});
  const students = db.get('students') || {};
  const children = childIds.map(id => students[id]).filter(Boolean);

  const today = todayISO();
  const allRecords = Object.values(db.get('attendanceRecords') || {});
  const notifs = Object.values(db.get('notifications') || {})
    .filter(n => n.toUid === session.uid || (n.toEmail || '').toLowerCase() === session.email.toLowerCase())
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, 8);

  return (
    <AppLayout title="Parent dashboard" subtitle="Track your student's attendance in real time" nav={parentNav}>
      {children.length === 0 && (
        <Card><Empty emoji="👨‍👩‍👧" title="No students linked" hint="Contact the school to link your child's account." /></Card>
      )}

      <div className="grid grid-3">
        {children.map(c => {
          const recs = allRecords.filter(r => r.studentUid === c.uid);
          const verified = recs.filter(r => r.verificationStatus === 'verified').length;
          const todayRec = recs.find(r => r.date === today && r.verificationStatus === 'verified');
          return (
            <Card key={c.uid} title={c.fullName} subtitle={`${c.studentId} · ${c.program}`}>
              <div className="row" style={{ gap: 12 }}>
                <Avatar name={c.fullName} size={44} />
                <div className="small" style={{ lineHeight: 1.9 }}>
                  <div>📇 RFID: <span className="mono">{c.rfidUid}</span></div>
                  <div>📅 Attendance: <b>{pct(verified, recs.length || 1)}%</b></div>
                </div>
              </div>
              <div className="divider" />
              <div className="row between">
                <span className="small muted">Today</span>
                {todayRec
                  ? <span className="badge green"><span className="dot" />Present {todayRec.time}</span>
                  : <span className="badge orange"><span className="dot" />Not recorded</span>}
              </div>
              <Link className="btn btn-navy btn-block btn-sm mt-3" to={`/parent/child/${c.uid}`}>
                View full record
              </Link>
            </Card>
          );
        })}
      </div>

      <Card className="mt-3" title="Recent updates" subtitle="Notifications delivered to you" flush>
        {notifs.length === 0 && <Empty emoji="🔔" title="No updates yet" />}
        {notifs.map(n => (
          <div key={n.id} style={{ padding: '14px 20px', borderBottom: '1px solid var(--gray-100)' }}>
            <div className="row between">
              <div>
                <div style={{ fontWeight: 600 }}>{n.title}</div>
                <div className="small muted">{n.message}</div>
              </div>
              <span className="small muted">{new Date(n.createdAt).toLocaleString()}</span>
            </div>
          </div>
        ))}
      </Card>
    </AppLayout>
  );
}