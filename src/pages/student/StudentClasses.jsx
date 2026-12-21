import { Link } from 'react-router-dom';
import { useDB } from '../../context/DBContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, StatusBadge, Empty, Stat } from '../../components/ui.jsx';
import { studentNav } from './_nav.js';
import {
  School, Calendar, MapPin, User as UserIcon,
  Radio, TrendingUp, ClipboardList,
} from 'lucide-react';

export default function StudentClasses() {
  const ctx = useDB();
  const { session } = useAuth();

  const me = ctx.get(`students/${session.uid}`) || {};
  const allClasses = Object.values(ctx.get('classes') || {});
  const allSessions = Object.values(ctx.get('attendanceSessions') || {});
  const allRecords = Object.values(ctx.get('attendanceRecords') || {});
  const allMembers = ctx.get('classMembers') || {};

  /* ── Merge classIds from BOTH sources ─────────────────── */
  const classIdsFromProfile = Object.keys(me.classIds || {});
  const classIdsFromMembership = Object.keys(allMembers).filter(
    classId => allMembers[classId]?.[session.uid]
  );
  const myClassIds = new Set([...classIdsFromProfile, ...classIdsFromMembership]);

  const classes = allClasses.filter(c => myClassIds.has(c.id));

  console.log('[StudentClasses] enrolled in', classes.length, 'classes', myClassIds);

  /* ── Per-class stats ──────────────────────────────────── */
  const statsFor = (cls) => {
    const sessions = allSessions.filter(s => s.classId === cls.id);
    const activeSession = sessions.find(s => s.status === 'active');
    const myRecords = allRecords.filter(
      r => r.classId === cls.id && r.studentUid === session.uid
    );
    const verified = myRecords.filter(r => r.verificationStatus === 'verified').length;
    const rate = myRecords.length ? Math.round((verified / myRecords.length) * 100) : 0;
    return { sessionCount: sessions.length, activeSession, rate, recordCount: myRecords.length };
  };

  const liveCount = classes.filter(c => statsFor(c).activeSession).length;

  return (
    <AppLayout
      title="My Classes"
      subtitle={`You are enrolled in ${classes.length} class${classes.length !== 1 ? 'es' : ''}`}
      nav={studentNav}
    >
      {/* Overview */}
      <div className="grid grid-3 mb-3">
        <Stat label="Enrolled classes" value={classes.length} tone="navy" icon="🏫" />
        <Stat
          label="Live sessions now"
          value={liveCount}
          tone={liveCount > 0 ? 'green' : 'navy'}
          icon="📡"
        />
        <Stat
          label="Registration"
          value={me.status || 'pending'}
          tone={me.status === 'active' ? 'green' : 'orange'}
          icon="🎓"
        />
      </div>

      {classes.length === 0 && (
        <Card>
          <Empty
            emoji="🏫"
            title="You haven't joined any class yet"
            hint="Ask your teacher for a registration link."
          />
        </Card>
      )}

      {/* Class cards */}
      <div className="grid grid-2">
        {classes.map(c => {
          const stats = statsFor(c);
          const isLive = !!stats.activeSession;
          return (
            <Card
              key={c.id}
              title={c.name}
              subtitle={`${c.courseName} · ${c.courseCode}`}
              actions={
                isLive ? (
                  <span className="badge green"><span className="pulse-dot" /> LIVE</span>
                ) : (
                  <StatusBadge status={c.status || 'active'} />
                )
              }
            >
              <div className="small" style={{ lineHeight: 2 }}>
                <IconLine Icon={UserIcon}   text={c.teacherName || '—'} />
                <IconLine Icon={School}     text={c.department + ' · ' + c.semester} />
                <IconLine Icon={Calendar}   text={c.schedule || 'No schedule'} />
                {c.room && <IconLine Icon={MapPin} text={c.room} />}
              </div>

              <div className="divider" />

              <div className="grid grid-3" style={{ gap: 8 }}>
                <MiniStat label="Sessions"   value={stats.sessionCount} />
                <MiniStat label="Records"    value={stats.recordCount} />
                <MiniStat
                  label="My rate"
                  value={`${stats.rate}%`}
                  tone={stats.rate >= 75 ? 'green' : stats.rate >= 50 ? 'orange' : 'red'}
                />
              </div>

              {isLive && (
                <div
                  className="demo-box mt-3"
                  style={{
                    borderColor: 'var(--green)',
                    background: 'rgba(22,163,74,.08)',
                    borderStyle: 'solid',
                  }}
                >
                  <div className="row" style={{ gap: 8 }}>
                    <Radio size={16} style={{ color: 'var(--green-dark)' }} />
                    <div>
                      <b style={{ color: 'var(--green-dark)' }}>Attendance is live</b>
                      <div className="small mt-1">
                        Scan your RFID card on the classroom reader to record your presence.
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div className="row mt-3" style={{ gap: 8 }}>
                <Link className="btn btn-outline btn-sm" to="/student/attendance">
                  <ClipboardList size={14} /> My attendance
                </Link>
              </div>
            </Card>
          );
        })}
      </div>
    </AppLayout>
  );
}

function IconLine({ Icon, text }) {
  return (
    <div className="row" style={{ gap: 8 }}>
      <span style={{ color: 'var(--gray-400)', flexShrink: 0 }}>
        <Icon size={14} />
      </span>
      <span className="small">{text}</span>
    </div>
  );
}

function MiniStat({ label, value, tone = 'navy' }) {
  const colors = {
    navy: 'var(--navy-800)', green: 'var(--green)',
    orange: 'var(--orange)', red: 'var(--red)',
  };
  return (
    <div style={{
      padding: '8px 10px',
      background: 'var(--gray-50)',
      borderRadius: 8,
      border: '1px solid var(--gray-200)',
      textAlign: 'center',
    }}>
      <div style={{
        fontSize: 10, textTransform: 'uppercase', letterSpacing: '.05em',
        color: 'var(--gray-500)', fontWeight: 700,
      }}>
        {label}
      </div>
      <div style={{ fontSize: 16, fontWeight: 800, color: colors[tone], marginTop: 2 }}>
        {value}
      </div>
    </div>
  );
}