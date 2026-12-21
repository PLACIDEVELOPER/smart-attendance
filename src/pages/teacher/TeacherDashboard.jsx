import { Link, useNavigate } from 'react-router-dom';
import { ref, update } from 'firebase/database';
import { rtdb } from '../../services/firebase.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useDB } from '../../context/DBContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, Stat, StatusBadge, Empty, Avatar } from '../../components/ui.jsx';
import { teacherNav } from './_nav.js';
import { useToast } from '../../context/ToastContext.jsx';
import {
  pushNotification,
  notifyApprovalStudent,
} from '../../services/notifications.js';
import {
  Users, GraduationCap, Radio, AlertTriangle, CheckCircle2,
  UserCheck, UserX, ArrowRight, School, Bell, Play, Clock,
} from 'lucide-react';
import { todayISO } from '../../utils/format.js';

export default function TeacherDashboard() {
  const ctx = useDB();
  const { session } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const isAdmin = session?.role === 'superadmin';

  /* ═══════════════════════════════════════════════════════
     LOAD LIVE DATA
     ═══════════════════════════════════════════════════════ */
  const allClasses  = Object.values(ctx.get('classes') || {});
  const allStudents = ctx.get('students') || {};
  const allMembers  = ctx.get('classMembers') || {};
  const allSessions = Object.values(ctx.get('attendanceSessions') || {});
  const allRecords  = Object.values(ctx.get('attendanceRecords') || {});

  /* ═══════════════════════════════════════════════════════
     CLASS OWNERSHIP FILTER — tolerant of UID migration

     Priority:
       1. UID match (authoritative)
       2. teacherEmail match (fallback for accounts migrated by email)
       3. teacherName match (last-resort for legacy records)
       4. Orphan classes with no teacherId are adopted
     ═══════════════════════════════════════════════════════ */
  const myEmail = (session?.email || '').toLowerCase().trim();
  const myName  = (session?.name  || '').trim();

  const classes = allClasses.filter(c => {
    if (isAdmin) return true;
    if (c.teacherId === session?.uid) return true;
    if (c.teacherEmail && c.teacherEmail.toLowerCase().trim() === myEmail) return true;
    if (c.teacherName && myName && c.teacherName.trim() === myName) return true;
    if (!c.teacherId) return true;
    return false;
  });

  const myClassIds = new Set(classes.map(c => c.id));

  /* ── Dev-only diagnostic: why was each class matched? ─── */
  if (import.meta.env.DEV && !isAdmin) {
    console.table(classes.map(c => ({
      name: c.name,
      teacherId: (c.teacherId || '—').slice(0, 10) + '…',
      currentUid: (session?.uid || '—').slice(0, 10) + '…',
      teacherEmail: c.teacherEmail || '—',
      matchedBy:
        c.teacherId === session?.uid ? 'uid'
        : !c.teacherId ? 'adopted (no teacherId)'
        : c.teacherEmail && c.teacherEmail.toLowerCase() === myEmail ? 'email'
        : c.teacherName === myName ? 'name'
        : 'unknown',
    })));
  }

  /* ═══════════════════════════════════════════════════════
     ROSTER — merges classMembers + students.classIds
     ═══════════════════════════════════════════════════════ */
  const rosterMap = new Map();

  /* 1. From classMembers (primary) */
  classes.forEach(cls => {
    const members = allMembers[cls.id] || {};
    Object.entries(members).forEach(([uid, m]) => {
      const s = allStudents[uid] || {};
      const key = `${cls.id}::${uid}`;
      rosterMap.set(key, {
        uid,
        classId: cls.id,
        className: cls.name,
        courseCode: cls.courseCode,
        fullName: s.fullName || m.studentName || '—',
        studentId: s.studentId || m.studentId || '—',
        email: s.email || m.email || '—',
        rfidUid: s.rfidUid || m.rfidUid || '—',
        status: m.status || s.status || 'pending',
        joinedAt: m.joinedAt,
        source: 'classMembers',
      });
    });
  });

  /* 2. From students.classIds (fallback for old registrations) */
  Object.values(allStudents).forEach(s => {
    const classIds = Object.keys(s.classIds || {});
    classIds.forEach(cid => {
      if (!myClassIds.has(cid)) return;
      const key = `${cid}::${s.uid}`;
      if (rosterMap.has(key)) return;

      const cls = classes.find(c => c.id === cid);
      rosterMap.set(key, {
        uid: s.uid,
        classId: cid,
        className: cls?.name || '—',
        courseCode: cls?.courseCode || '—',
        fullName: s.fullName || '—',
        studentId: s.studentId || '—',
        email: s.email || '—',
        rfidUid: s.rfidUid || '—',
        status: s.status || 'pending',
        joinedAt: s.createdAt,
        source: 'students.classIds',
      });
    });
  });

  const roster = Array.from(rosterMap.values());

  /* ═══════════════════════════════════════════════════════
     STATS
     ═══════════════════════════════════════════════════════ */
  const totalStudents = roster.length;
  const pending  = roster.filter(r => r.status === 'pending');
  const active   = roster.filter(r => r.status === 'active');
  const rejected = roster.filter(r => r.status === 'rejected');
  const uniqueStudents = new Set(roster.map(r => r.uid)).size;

  /* ═══════════════════════════════════════════════════════
     TODAY'S ATTENDANCE
     ═══════════════════════════════════════════════════════ */
  const today = todayISO();
  const activeSessions = allSessions.filter(s =>
    myClassIds.has(s.classId) && s.status === 'active'
  );
  const todayRecords = allRecords.filter(r => r.date === today && myClassIds.has(r.classId));
  const presentToday = new Set(
    todayRecords.filter(r => r.verificationStatus === 'verified').map(r => r.studentUid)
  ).size;
  const failedToday = todayRecords.filter(r => r.verificationStatus === 'rejected').length;

  /* ═══════════════════════════════════════════════════════
     RECENT ACTIVITY
     ═══════════════════════════════════════════════════════ */
  const recent = [...allRecords]
    .filter(r => myClassIds.has(r.classId))
    .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
    .slice(0, 6);

  /* ═══════════════════════════════════════════════════════
     APPROVE / REJECT
     - 'active'   → writes both nodes + sends APPROVAL EMAIL
     - 'rejected' → writes both nodes + in-app only
     ═══════════════════════════════════════════════════════ */
  const setMemberStatus = async (student, status) => {
    try {
      /* Write to BOTH nodes — heals the missing write if the student
         originally registered before classMembers existed. */
      await update(ref(rtdb, `classMembers/${student.classId}/${student.uid}`), {
        studentUid: student.uid,
        studentName: student.fullName,
        studentId: student.studentId,
        email: student.email,
        rfidUid: student.rfidUid,
        status,
        joinedAt: student.joinedAt || new Date().toISOString(),
      });
      await update(ref(rtdb, `students/${student.uid}`), { status });

      /* ── Notification ── */
      if (status === 'active') {
        /* Approval: email + in-app via notifyApprovalStudent */
        try {
          console.log('[TeacherDashboard] sending approval email to', student.email);
          await notifyApprovalStudent({
            student: {
              uid: student.uid,
              email: student.email,
              fullName: student.fullName,
            },
            className: student.className,
          });
          console.log('[TeacherDashboard] ✓ approval email dispatched');
        } catch (e) {
          console.warn('[TeacherDashboard] approval email failed:', e.message);
        }
      } else {
        /* Rejection / suspend: in-app only */
        try {
          await pushNotification({
            toUid: student.uid,
            title: `Registration ${status}`,
            message: status === 'rejected'
              ? `Your registration for ${student.className} has been rejected.`
              : `Your registration for ${student.className} has been ${status}.`,
            type: status === 'rejected' ? 'error' : 'info',
            meta: { classId: student.classId },
          });
        } catch (e) {
          console.warn('[TeacherDashboard] notify failed:', e.message);
        }
      }

      toast(
        status === 'active' ? 'Student approved' : 'Student rejected',
        status === 'active'
          ? `${student.fullName} is now active. Approval email sent.`
          : `${student.fullName} is now ${status}.`,
        status === 'active' ? 'success' : 'info'
      );
    } catch (e) {
      console.error('[TeacherDashboard] status update failed:', e);
      toast('Update failed', e.message, 'error');
    }
  };

  /* ═══════════════════════════════════════════════════════
     RENDER
     ═══════════════════════════════════════════════════════ */
  return (
    <AppLayout
      title="Dashboard"
      subtitle="Real-time overview of your classes and attendance"
      nav={teacherNav}
    >
      {/* ── Stats ─────────────────────────────────────────── */}
      <div className="grid grid-5">
        <Stat label="My classes"      value={classes.length}    tone="navy"   icon="🏫" />
        <Stat
          label="Total students"
          value={totalStudents}
          tone="blue"
          icon="🎓"
          meta={uniqueStudents !== totalStudents ? `${uniqueStudents} unique` : 'enrolled'}
        />
        <Stat label="Active"          value={active.length}     tone="green" />
        <Stat label="Pending"         value={pending.length}    tone="orange" />
        <Stat label="Present today"   value={presentToday}      tone={presentToday > 0 ? 'green' : 'navy'}
              meta={`${todayRecords.length} scans`} />
      </div>

      {/* ── Pending registrations ─────────────────────────── */}
      {pending.length > 0 && (
        <Card
          className="mt-3"
          title="Pending registrations"
          subtitle={`${pending.length} student${pending.length > 1 ? 's' : ''} waiting for approval`}
          style={{ borderColor: 'var(--orange)' }}
          flush
        >
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Student ID</th>
                  <th>Class</th>
                  <th>Email</th>
                  <th>RFID UID</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pending.map(s => (
                  <tr key={`${s.classId}-${s.uid}`}>
                    <td>
                      <div className="row">
                        <Avatar name={s.fullName} />
                        <b>{s.fullName}</b>
                      </div>
                    </td>
                    <td className="mono small">{s.studentId}</td>
                    <td className="small">
                      <div style={{ fontWeight: 600 }}>{s.className}</div>
                      <div className="muted mono" style={{ fontSize: 11 }}>{s.courseCode}</div>
                    </td>
                    <td className="small">{s.email}</td>
                    <td className="mono small">{s.rfidUid}</td>
                    <td>
                      <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                        <button
                          className="btn btn-success btn-sm"
                          onClick={() => setMemberStatus(s, 'active')}
                        >
                          <UserCheck size={13} /> Approve
                        </button>
                        <button
                          className="btn btn-outline btn-sm"
                          onClick={() => setMemberStatus(s, 'rejected')}
                        >
                          <UserX size={13} /> Reject
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ── All-clear banner ──────────────────────────────── */}
      {pending.length === 0 && totalStudents > 0 && (
        <Card className="mt-3" style={{ borderColor: 'var(--green)' }}>
          <div className="card-body row" style={{ gap: 12 }}>
            <CheckCircle2 size={22} style={{ color: 'var(--green)' }} />
            <div>
              <h4 style={{ margin: 0 }}>All registrations reviewed</h4>
              <div className="small muted" style={{ marginTop: 2 }}>
                {active.length} active · {rejected.length} rejected · 0 pending
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* ── Empty state: no students yet ──────────────────── */}
      {totalStudents === 0 && classes.length > 0 && (
        <Card className="mt-3">
          <div className="card-body row between wrap" style={{ gap: 12 }}>
            <div className="row" style={{ gap: 12 }}>
              <span style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: 40, height: 40, borderRadius: 10,
                background: 'var(--blue-100)', color: 'var(--blue-500)',
              }}>
                <GraduationCap size={20} />
              </span>
              <div>
                <h4 style={{ margin: 0 }}>No students registered yet</h4>
                <div className="small muted" style={{ marginTop: 2 }}>
                  Share a class registration link with your students to begin.
                </div>
              </div>
            </div>
            <Link className="btn btn-primary btn-sm" to="/teacher/classes">
              <School size={14} /> Open classes
            </Link>
          </div>
        </Card>
      )}

      {/* ── No classes at all ─────────────────────────────── */}
      {classes.length === 0 && (
        <Card className="mt-3">
          <div className="card-body row between wrap" style={{ gap: 12 }}>
            <div className="row" style={{ gap: 12 }}>
              <span style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: 40, height: 40, borderRadius: 10,
                background: 'var(--gray-100)', color: 'var(--gray-500)',
              }}>
                <School size={20} />
              </span>
              <div>
                <h4 style={{ margin: 0 }}>No classes yet</h4>
                <div className="small muted" style={{ marginTop: 2 }}>
                  Create a class to generate a registration link and start tracking attendance.
                </div>
              </div>
            </div>
            <Link className="btn btn-primary btn-sm" to="/teacher/classes">
              <School size={14} /> Create a class
            </Link>
          </div>
        </Card>
      )}

      {/* ── Live sessions ─────────────────────────────────── */}
      {activeSessions.length > 0 && (
        <Card className="mt-3" title="Live sessions" subtitle="Sessions currently accepting verification" flush>
          {activeSessions.map(sess => {
            const cls = classes.find(c => c.id === sess.classId);
            return (
              <div
                key={sess.id}
                className="row between"
                style={{ padding: '14px 20px', borderBottom: '1px solid var(--gray-100)' }}
              >
                <div className="row" style={{ gap: 12 }}>
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    width: 40, height: 40, borderRadius: 10,
                    background: 'rgba(22,163,74,.12)', color: 'var(--green-dark)',
                  }}>
                    <Radio size={18} />
                  </span>
                  <div>
                    <div className="row" style={{ gap: 8 }}>
                      <span className="pulse-dot" />
                      <div style={{ fontWeight: 600 }}>{cls?.courseName || sess.course}</div>
                    </div>
                    <div className="small muted">
                      {cls?.name || sess.className} · started {sess.startTime}
                    </div>
                  </div>
                </div>
                <Link className="btn btn-navy btn-sm" to={`/teacher/sessions/${sess.id}`}>
                  Open session <ArrowRight size={13} />
                </Link>
              </div>
            );
          })}
        </Card>
      )}

      {/* ── Recent activity + classes ─────────────────────── */}
      <div className="grid grid-2 mt-3">
        <Card title="Recent attendance activity">
          {recent.length === 0 && <Empty emoji="📋" title="No records yet" />}
          {recent.map(r => (
            <div
              key={r.id}
              className="row between"
              style={{ padding: '10px 0', borderBottom: '1px solid var(--gray-100)' }}
            >
              <div className="row">
                <Avatar name={r.studentName} />
                <div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{r.studentName}</div>
                  <div className="small muted">
                    {r.course} · {r.date} · {r.time?.slice(0, 5)}
                  </div>
                </div>
              </div>
              <StatusBadge status={r.verificationStatus} />
            </div>
          ))}
        </Card>

        <Card
          title="Your classes"
          actions={
            <Link className="btn btn-outline btn-sm" to="/teacher/classes">
              View all <ArrowRight size={12} />
            </Link>
          }
        >
          {classes.length === 0 && (
            <Empty
              emoji="🏫"
              title="No classes yet"
              hint="Create your first class to get started."
            />
          )}
          {classes.slice(0, 4).map(c => {
            const classRoster = roster.filter(r => r.classId === c.id);
            const classPending = classRoster.filter(r => r.status === 'pending').length;
            const classActive = classRoster.filter(r => r.status === 'active').length;

            return (
              <div
                key={c.id}
                className="row between"
                style={{ padding: '12px 0', borderBottom: '1px solid var(--gray-100)' }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{c.name}</div>
                  <div className="small muted">
                    {c.courseCode} · {classRoster.length} student{classRoster.length !== 1 ? 's' : ''}
                  </div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  {classPending > 0 && (
                    <span className="badge orange">
                      <Bell size={10} /> {classPending} pending
                    </span>
                  )}
                  {classActive > 0 && classPending === 0 && (
                    <span className="badge green">
                      <CheckCircle2 size={10} /> {classActive} active
                    </span>
                  )}
                  {classRoster.length === 0 && (
                    <span className="badge gray">0 students</span>
                  )}
                  <Link
                    className="btn btn-outline btn-sm"
                    to={`/teacher/classes/${c.id}`}
                  >
                    Open
                  </Link>
                </div>
              </div>
            );
          })}
        </Card>
      </div>
    </AppLayout>
  );
}