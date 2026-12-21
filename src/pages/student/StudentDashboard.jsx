import { Link } from 'react-router-dom';
import { useDB } from '../../context/DBContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, Stat, StatusBadge, Empty, Avatar } from '../../components/ui.jsx';
import { studentNav } from './_nav.js';
import { todayISO, pct } from '../../utils/format.js';
import {
  School, ClipboardList, TrendingUp, Radio, CheckCircle2,
  Clock, Bell, ArrowRight, User as UserIcon,
} from 'lucide-react';

export default function StudentDashboard() {
  const ctx = useDB();
  const { session } = useAuth();

  const me = ctx.get(`students/${session.uid}`) || {};
  const allClasses = Object.values(ctx.get('classes') || {});
  const allSessions = Object.values(ctx.get('attendanceSessions') || {});
  const allRecords = Object.values(ctx.get('attendanceRecords') || {});
  const allMembers = ctx.get('classMembers') || {};

  /* Merge class membership from both sources */
  const classIdsFromProfile = Object.keys(me.classIds || {});
  const classIdsFromMembership = Object.keys(allMembers).filter(
    classId => allMembers[classId]?.[session.uid]
  );
  const myClassIds = new Set([...classIdsFromProfile, ...classIdsFromMembership]);
  const classes = allClasses.filter(c => myClassIds.has(c.id));

  /* My attendance records */
  const records = allRecords
    .filter(r => r.studentUid === session.uid)
    .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));

  const today = todayISO();
  const todayRec = records.find(r => r.date === today && r.verificationStatus === 'verified');
  const verified = records.filter(r => r.verificationStatus === 'verified').length;
  const rate = pct(verified, records.length || 1);

  /* Active sessions for my classes */
  const activeSessions = allSessions.filter(s =>
    myClassIds.has(s.classId) && s.status === 'active'
  );

  const notifs = Object.values(ctx.get('notifications') || {})
    .filter(n => n.toUid === session.uid)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, 5);

  return (
    <AppLayout title="My dashboard" subtitle="Your attendance at a glance" nav={studentNav}>
      {/* Stats */}
      <div className="grid grid-4">
        <Stat label="Registered classes" value={classes.length} tone="navy" icon="🏫" />
        <Stat
          label="Attendance rate"
          value={`${rate}%`}
          tone={rate >= 75 ? 'green' : 'orange'}
          icon="📈"
        />
        <Stat label="Records verified" value={verified} tone="green" icon="✅" />
        <Stat
          label="Registration"
          value={me.status || '—'}
          tone={me.status === 'active' ? 'green' : 'orange'}
          icon="🎓"
        />
      </div>

      {/* Live session alert */}
      {activeSessions.length > 0 && (
        <Card className="mt-3" style={{ borderColor: 'var(--green)' }}>
          <div className="card-body row between wrap">
            <div className="row" style={{ gap: 14 }}>
              <span style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: 44, height: 44, borderRadius: 12,
                background: 'rgba(22,163,74,.12)', color: 'var(--green-dark)',
              }}>
                <Radio size={22} />
              </span>
              <div>
                <div className="row" style={{ gap: 8 }}>
                  <span className="pulse-dot" />
                  <h4 style={{ margin: 0 }}>Attendance is live now</h4>
                </div>
                <div className="small muted" style={{ marginTop: 4 }}>
                  {activeSessions.map(s => s.course).join(' · ')} — scan your RFID card to record your presence.
                </div>
              </div>
            </div>
            <Link className="btn btn-success btn-sm" to="/student/attendance">
              View attendance <ArrowRight size={14} />
            </Link>
          </div>
        </Card>
      )}

      <div className="grid grid-2 mt-3">
        {/* Today's attendance */}
        <Card title="Today's attendance">
          {todayRec ? (
            <div className="verify-result ok">
              <div className="big">
                <CheckCircle2 size={52} style={{ color: 'var(--green-dark)' }} />
              </div>
              <h2>Present</h2>
              <div className="muted">Recorded at {todayRec.time}</div>
              <div className="small muted mt-1">
                {todayRec.course} · {todayRec.verificationMethod}
              </div>
            </div>
          ) : (
            <Empty
              emoji="⏳"
              title="Not yet recorded"
              hint="Wait for your teacher to activate a session, then scan your RFID card."
            />
          )}
        </Card>

        {/* Profile */}
        <Card title="My profile">
          <div className="row" style={{ gap: 14 }}>
            <Avatar name={me.fullName || session.name} size={54} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 16 }}>{me.fullName || session.name}</div>
              <div className="small muted">{me.studentId} · {me.program}</div>
              <div className="small muted">
                RFID: <span className="mono">{me.rfidUid}</span>
              </div>
            </div>
          </div>
          <div className="divider" />
          <div className="row between small">
            <span className="muted">Registration status</span>
            <StatusBadge status={me.status} />
          </div>
          <Link to="/student/profile" className="btn btn-outline btn-block mt-3 btn-sm">
            <UserIcon size={14} /> View full profile
          </Link>
        </Card>
      </div>

      {/* Classes preview */}
      <Card
        className="mt-3"
        title="My classes"
        subtitle={`${classes.length} enrolled`}
        actions={
          <Link className="btn btn-outline btn-sm" to="/student/classes">
            View all <ArrowRight size={12} />
          </Link>
        }
        flush
      >
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr><th>Class</th><th>Course</th><th>Teacher</th><th>Schedule</th><th>Status</th></tr>
            </thead>
            <tbody>
              {classes.length === 0 && (
                <tr><td colSpan="5"><Empty emoji="🏫" title="No classes yet" /></td></tr>
              )}
              {classes.slice(0, 5).map(c => (
                <tr key={c.id}>
                  <td><b>{c.name}</b></td>
                  <td className="small">{c.courseName} · {c.courseCode}</td>
                  <td className="small">{c.teacherName || '—'}</td>
                  <td className="small">{c.schedule || '—'}</td>
                  <td><StatusBadge status={c.status || 'active'} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* History */}
      <Card className="mt-3" title="Recent attendance history" flush>
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr><th>Course</th><th>Date</th><th>Time</th><th>Method</th><th>Status</th></tr>
            </thead>
            <tbody>
              {records.slice(0, 8).length === 0 && (
                <tr><td colSpan="5"><Empty emoji="📋" title="No records yet" /></td></tr>
              )}
              {records.slice(0, 8).map(r => (
                <tr key={r.id}>
                  <td>{r.course}</td>
                  <td>{r.date}</td>
                  <td>{r.time}</td>
                  <td className="small">{r.verificationMethod}</td>
                  <td><StatusBadge status={r.verificationStatus} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Notifications */}
      <Card className="mt-3" title="Notifications" flush>
        {notifs.length === 0 && <Empty emoji="🔔" title="No notifications yet" />}
        {notifs.map(n => (
          <div key={n.id} style={{ padding: '12px 20px', borderBottom: '1px solid var(--gray-100)' }}>
            <div className="row" style={{ gap: 10 }}>
              <Bell size={14} style={{ color: 'var(--blue-500)', marginTop: 3, flexShrink: 0 }} />
              <div>
                <div style={{ fontWeight: 600 }}>{n.title}</div>
                <div className="small muted">{n.message}</div>
                <div className="small muted mt-1">{new Date(n.createdAt).toLocaleString()}</div>
              </div>
            </div>
          </div>
        ))}
      </Card>
    </AppLayout>
  );
}