import { useMemo, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ref, update } from 'firebase/database';
import { rtdb } from '../../services/firebase.js';
import { useDB } from '../../context/DBContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, Stat, StatusBadge, Empty, Avatar, Modal, Field } from '../../components/ui.jsx';
import { teacherNav } from './_nav.js';
import { useToast } from '../../context/ToastContext.jsx';
import {
  pushNotification,
  notifyApprovalStudent,
  notifySessionActivated,
} from '../../services/notifications.js';
import {
  ArrowLeft, Radio, Copy, Check, UserCheck, UserX, Play, Pause,
  Square, Users, Calendar, MapPin, BookOpen, Link as LinkIcon,
  School, Clock, TrendingUp, AlertTriangle, CheckCircle2, BarChart3,
  ChevronRight, Award,
} from 'lucide-react';
import { todayISO, nowHM } from '../../utils/format.js';

export default function ClassDetail() {
  const ctx = useDB();
  const { id } = useParams();
  const { session } = useAuth();
  const toast = useToast();

  const [copied, setCopied]             = useState(false);
  const [activateOpen, setActivateOpen] = useState(false);
  const [drillDate, setDrillDate]       = useState(null);

  /* ── Class ─────────────────────────────────────────────── */
  const cls = ctx.get(`classes/${id}`);

  /* ══════════════════════════════════════════════════════════
     ROSTER — merges classMembers + students.classIds
     ══════════════════════════════════════════════════════════ */
  const members  = ctx.get(`classMembers/${id}`) || {};
  const students = ctx.get('students') || {};

  const rosterMap = new Map();

  Object.entries(members).forEach(([uid, m]) => {
    const s = students[uid] || {};
    rosterMap.set(uid, {
      uid,
      fullName:  s.fullName  || m.studentName || '—',
      studentId: s.studentId || m.studentId   || '—',
      email:     s.email     || m.email       || '—',
      rfidUid:   s.rfidUid   || m.rfidUid     || '—',
      status:    m.status    || s.status      || 'pending',
      joinedAt:  m.joinedAt,
      __source:  'classMembers',
    });
  });

  Object.values(students).forEach(s => {
    if (!s.uid || rosterMap.has(s.uid)) return;
    if (s.classIds?.[id]) {
      rosterMap.set(s.uid, {
        uid: s.uid,
        fullName:  s.fullName  || '—',
        studentId: s.studentId || '—',
        email:     s.email     || '—',
        rfidUid:   s.rfidUid   || '—',
        status:    s.status    || 'pending',
        joinedAt:  s.createdAt,
        __source:  'students.classIds',
      });
    }
  });

  const roster = Array.from(rosterMap.values())
    .sort((a, b) => (a.fullName || '').localeCompare(b.fullName || ''));

  /* ── Sessions ────────────────────────────────────────── */
  const allSessions = ctx.get('attendanceSessions') || {};
  const sessions = Object.values(allSessions)
    .filter(s => s.classId === id)
    .sort((a, b) =>
      (b.date || '').localeCompare(a.date || '') ||
      (b.startTime || '').localeCompare(a.startTime || '')
    );

  const today = todayISO();
  const activeSession = sessions.find(s => s.status === 'active');
  const pausedSession = sessions.find(s => s.status === 'paused');
  const liveSession   = activeSession || pausedSession;
  const todaySessions = sessions.filter(s => s.date === today);

  /* ── Records ──────────────────────────────────────────── */
  const allRecords = ctx.get('attendanceRecords') || {};
  const records = Object.values(allRecords).filter(r => r.classId === id);

  /* ── Marks count for this class ──────────────────────── */
  const allAssessments = ctx.get('assessments') || {};
  const classAssessments = Object.values(allAssessments)
    .filter(a => a.classId === id);

  /* ── Today stats ─────────────────────────────────────── */
  const todayStats = useMemo(() => {
    const sessionIds = new Set(todaySessions.map(s => s.id));
    const dayRecords = records.filter(r => sessionIds.has(r.sessionId));
    const presentUids = new Set(
      dayRecords.filter(r => r.verificationStatus === 'verified').map(r => r.studentUid)
    );
    const failed = dayRecords.filter(r => r.verificationStatus === 'rejected').length;
    const totalActive = roster.filter(r => r.status === 'active').length;
    const absent = Math.max(0, totalActive - presentUids.size);
    return {
      present: presentUids.size,
      absent,
      failed,
      total: totalActive,
      rate: totalActive ? Math.round((presentUids.size / totalActive) * 100) : 0,
      presentUids,
    };
  }, [todaySessions, records, roster]);

  /* ── Per-day report ──────────────────────────────────── */
  const dailyReports = useMemo(() => {
    const byDate = {};
    sessions.forEach(s => {
      byDate[s.date] = byDate[s.date] || [];
      byDate[s.date].push(s);
    });

    return Object.entries(byDate).map(([date, daySessions]) => {
      const ids = new Set(daySessions.map(s => s.id));
      const dayRecords = records.filter(r => ids.has(r.sessionId));
      const present = new Set(
        dayRecords.filter(r => r.verificationStatus === 'verified').map(r => r.studentUid)
      ).size;
      const failed = dayRecords.filter(r => r.verificationStatus === 'rejected').length;
      const totalActive = roster.filter(r => r.status === 'active').length;
      const rate = totalActive ? Math.round((present / totalActive) * 100) : 0;

      const status =
        daySessions.some(s => s.status === 'active') ? 'active' :
        daySessions.some(s => s.status === 'paused') ? 'paused' :
        'closed';

      return {
        date,
        sessionCount: daySessions.length,
        sessions: daySessions,
        recordCount: dayRecords.length,
        present,
        absent: Math.max(0, totalActive - present),
        failed,
        rate,
        status,
      };
    }).sort((a, b) => b.date.localeCompare(a.date));
  }, [sessions, records, roster]);

  /* ── Drill-down ──────────────────────────────────────── */
  const drillReport = useMemo(() => {
    if (!drillDate) return null;
    const daySessions = sessions.filter(s => s.date === drillDate);
    const ids = new Set(daySessions.map(s => s.id));
    const dayRecords = records.filter(r => ids.has(r.sessionId));

    const rows = roster
      .filter(s => s.status === 'active')
      .map(s => {
        const rec = dayRecords.find(
          r => r.studentUid === s.uid && r.verificationStatus === 'verified'
        );
        const failed = dayRecords.find(
          r => r.studentUid === s.uid && r.verificationStatus === 'rejected'
        );
        return {
          ...s,
          present: !!rec,
          time: rec?.time,
          method: rec?.verificationMethod,
          failed: !!failed,
          failedNote: failed?.note,
        };
      });

    return { date: drillDate, sessions: daySessions, rows };
  }, [drillDate, sessions, records, roster]);

  /* ══════════════════════════════════════════════════════════
     ACTIONS
     ══════════════════════════════════════════════════════════ */

  const regLink = `${window.location.origin}/register/class/${cls?.registrationCode || ''}`;

  const copy = () => {
    navigator.clipboard.writeText(regLink);
    setCopied(true);
    toast('Link copied', 'Share it with your students.', 'success');
    setTimeout(() => setCopied(false), 1800);
  };

  /* ──────────────────────────────────────────────────────────
     Approve / Reject
     - 'active'   → writes both nodes + sends approval email
     - 'rejected' → writes both nodes + in-app notification only
     - 'pending'  → writes both nodes + in-app notification only (suspend)
     ────────────────────────────────────────────────────────── */
  const setMemberStatus = async (uid, status) => {
    try {
      const entry = roster.find(r => r.uid === uid);

      /* Heal the classMembers record with the full data */
      await update(ref(rtdb, `classMembers/${id}/${uid}`), {
        studentUid: uid,
        studentName: entry?.fullName  || '—',
        studentId:   entry?.studentId || '—',
        email:       entry?.email     || '—',
        rfidUid:     entry?.rfidUid   || '—',
        status,
        joinedAt: entry?.joinedAt || new Date().toISOString(),
      });
      await update(ref(rtdb, `students/${uid}`), { status });

      /* ── Send the correct notification ── */
      if (status === 'active') {
        try {
          console.info(`[ClassDetail] sending approval email to ${entry?.email || 'student'}…`);
          const notifId = await notifyApprovalStudent({
            student: {
              uid,
              email:     entry?.email    || null,
              fullName:  entry?.fullName || 'Student',
            },
            className: cls.name,
          });
          if (notifId) {
            console.info(`[ClassDetail] ✓ approval email queued: ${notifId}`);
          } else {
            console.warn('[ClassDetail] ✗ approval email returned no id');
          }
        } catch (e) {
          console.warn('[ClassDetail] approval email failed:', e.message);
        }

        toast(
          'Student approved',
          `Approval email sent to ${entry?.email || 'the student'}.`,
          'success'
        );
      } else {
        /* Rejection / suspend: in-app only */
        try {
          await pushNotification({
            toUid: uid,
            title: `Registration ${status}`,
            message: status === 'pending'
              ? `Your registration for ${cls.name} has been suspended.`
              : `Your registration for ${cls.name} has been ${status}.`,
            type: 'info',
            meta: { classId: id },
          });
        } catch (e) {
          console.warn('[ClassDetail] in-app notify failed:', e.message);
        }

        toast(`Student ${status}`, 'Roster updated.', 'info');
      }
    } catch (e) {
      console.error('[ClassDetail] status update failed:', e);
      toast('Update failed', e.message, 'error');
    }
  };

  /* ──────────────────────────────────────────────────────────
     Session status control
     ────────────────────────────────────────────────────────── */
  const setSessionStatus = async (sessionId, status) => {
    try {
      await update(ref(rtdb, `attendanceSessions/${sessionId}`), {
        status,
        updatedAt: new Date().toISOString(),
        ...(status === 'closed' ? { closedAt: new Date().toISOString() } : {}),
      });
      toast(
        `Session ${status}`,
        status === 'closed'
          ? "Today's attendance is now closed."
          : `Attendance is now ${status}.`,
        status === 'closed' ? 'warn' : 'success'
      );
    } catch (e) {
      toast('Update failed', e.message, 'error');
    }
  };

  /* ──────────────────────────────────────────────────────────
     Activate session
     - writes session node
     - calls notifySessionActivated → emails ALL students AND all parents
     - reports the actual email counts in the toast
     ────────────────────────────────────────────────────────── */
  const createSession = async ({ startTime, duration, type }) => {
    if (activeSession) {
      toast('Already active', 'Pause or close the current session first.', 'warn');
      return;
    }

    try {
      const sessionId = 'SESSION' +
        Date.now().toString(36).toUpperCase() +
        Math.random().toString(36).slice(2, 5).toUpperCase();

      const [h, m] = (startTime || nowHM()).split(':').map(Number);
      const end = new Date();
      end.setHours(h, m + Number(duration || 60), 0, 0);

      const newSession = {
        id: sessionId,
        classId: id,
        teacherId: session.uid,
        teacherName:  cls.teacherName  || session.name  || session.email || 'Unknown teacher',
        teacherEmail: cls.teacherEmail || session.email || '',
        className: cls.name,
        course: cls.courseName,
        courseCode: cls.courseCode,
        date: today,
        startTime,
        endTime: end.toTimeString().slice(0, 5),
        duration: Number(duration),
        type,
        status: 'active',
        createdAt: new Date().toISOString(),
      };

      await update(ref(rtdb, `attendanceSessions/${sessionId}`), newSession);

      /* ── Notify students + parents, capture counts for the toast ── */
      let summary = null;
      try {
        summary = await notifySessionActivated({
          session: newSession,
          classDoc: cls,
          students,
          classMembers: members,
        });
      } catch (e) {
        console.warn('[ClassDetail] session notification failed:', e.message);
      }

      /* Build a toast that reflects exactly what was sent */
      const detail = summary
        ? `${summary.studentEmailsSent || 0} student(s) + ${summary.parentEmailsSent || 0} parent(s) notified`
        : 'Session is live';

      toast(
        'Attendance activated',
        `${cls.courseName} · ${startTime} · ${detail}`,
        'success'
      );
      setActivateOpen(false);
    } catch (e) {
      toast('Activation failed', e.message, 'error');
    }
  };

  /* ── Guard: class not found ───────────────────────────── */
  if (!cls) {
    return (
      <AppLayout title="Class not found" nav={teacherNav}>
        <Empty emoji="🏫" title="This class does not exist" />
      </AppLayout>
    );
  }

  const pendingCount  = roster.filter(r => r.status === 'pending').length;
  const activeCount   = roster.filter(r => r.status === 'active').length;
  const rejectedCount = roster.filter(r => r.status === 'rejected').length;
  const legacyCount   = roster.filter(r => r.__source === 'students.classIds').length;

  return (
    <AppLayout
      title={cls.name}
      subtitle={`${cls.courseName} · ${cls.courseCode}`}
      nav={teacherNav}
    >
      {/* ── Header ───────────────────────────────────────── */}
      <div className="row between wrap mb-3">
        <Link to="/teacher/classes" className="btn btn-ghost btn-sm">
          <ArrowLeft size={14} /> Back to classes
        </Link>
        <div className="row wrap" style={{ gap: 8 }}>
          <Link
            className="btn btn-outline btn-sm"
            to="/teacher/marks"
            state={{ classId: id }}
            title="Publish marks for this class"
          >
            <Award size={14} /> Marks
            {classAssessments.length > 0 && (
              <span style={{
                marginLeft: 4,
                background: 'var(--gray-200)',
                color: 'var(--gray-700)',
                padding: '1px 6px',
                borderRadius: 10,
                fontSize: 10,
                fontWeight: 700,
              }}>
                {classAssessments.length}
              </span>
            )}
          </Link>
          <Link className="btn btn-outline btn-sm" to="/teacher/sessions">
            <Radio size={14} /> All sessions
          </Link>
        </div>
      </div>

      {/* ── Stats ────────────────────────────────────────── */}
      <div className="grid grid-4">
        <Stat label="Enrolled" value={roster.length} tone="navy" icon="🎓" />
        <Stat label="Active"   value={activeCount}   tone="green" />
        <Stat label="Pending"  value={pendingCount}  tone="orange" />
        <Stat
          label="Present today"
          value={todayStats.present}
          tone={todayStats.present > 0 ? 'green' : 'navy'}
          meta={`of ${todayStats.total} active`}
        />
      </div>

      {/* ── Registered students banner ───────────────────── */}
      <Card className="mt-3">
        <div className="card-body">
          <div className="row between wrap" style={{ gap: 16 }}>
            <div className="row" style={{ gap: 16 }}>
              <span style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: 56, height: 56, borderRadius: 14,
                background: 'linear-gradient(135deg, var(--blue-100), #eff6ff)',
                color: 'var(--blue-500)',
              }}>
                <Users size={28} />
              </span>
              <div>
                <div className="small muted" style={{
                  fontSize: 11, textTransform: 'uppercase',
                  letterSpacing: '.05em', fontWeight: 700,
                }}>
                  Registered students
                </div>
                <div style={{
                  fontSize: 36, fontWeight: 800,
                  color: 'var(--navy-800)', lineHeight: 1.05,
                }}>
                  {roster.length}
                </div>
                <div className="small muted">
                  <b style={{ color: 'var(--green-dark)' }}>{activeCount} active</b>
                  {' · '}
                  <b style={{ color: 'var(--orange-dark)' }}>{pendingCount} pending</b>
                  {' · '}
                  {rejectedCount} rejected
                  {legacyCount > 0 && (
                    <>
                      {' · '}
                      <span style={{ color: 'var(--orange-dark)' }}>
                        {legacyCount} legacy
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <Link className="btn btn-outline btn-sm" to="/teacher/students">
              All students <ChevronRight size={13} />
            </Link>
          </div>
        </div>
      </Card>

      {/* ── Live session bar ─────────────────────────────── */}
      {liveSession ? (
        <Card
          className="mt-3"
          style={{
            borderColor: liveSession.status === 'active' ? 'var(--green)' : 'var(--orange)',
            background: liveSession.status === 'active'
              ? 'linear-gradient(135deg, rgba(22,163,74,.06), rgba(22,163,74,.02))'
              : 'linear-gradient(135deg, rgba(234,138,4,.06), rgba(234,138,4,.02))',
          }}
        >
          <div className="card-body row between wrap" style={{ gap: 16 }}>
            <div className="row" style={{ gap: 14 }}>
              <span style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: 48, height: 48, borderRadius: 12,
                background: liveSession.status === 'active'
                  ? 'rgba(22,163,74,.15)' : 'rgba(234,138,4,.15)',
                color: liveSession.status === 'active'
                  ? 'var(--green-dark)' : 'var(--orange-dark)',
              }}>
                <Radio size={22} />
              </span>
              <div>
                <div className="row" style={{ gap: 8 }}>
                  {liveSession.status === 'active' && <span className="pulse-dot" />}
                  <h3 style={{ margin: 0 }}>
                    {liveSession.status === 'active'
                      ? 'Attendance is LIVE'
                      : 'Attendance is PAUSED'}
                  </h3>
                </div>
                <div className="small muted" style={{ marginTop: 4 }}>
                  {liveSession.type} · started {liveSession.startTime} · ends {liveSession.endTime}
                  {liveSession.teacherName && (
                    <> · activated by <b>{liveSession.teacherName}</b></>
                  )}
                </div>
                <div className="small muted mt-1">
                  <span className="mono">{liveSession.id}</span>
                </div>
              </div>
            </div>

            <div className="row wrap" style={{ gap: 8 }}>
              {liveSession.status === 'active' && (
                <button className="btn btn-outline btn-sm"
                  onClick={() => setSessionStatus(liveSession.id, 'paused')}>
                  <Pause size={14} /> Pause
                </button>
              )}
              {liveSession.status === 'paused' && (
                <button className="btn btn-success btn-sm"
                  onClick={() => setSessionStatus(liveSession.id, 'active')}>
                  <Play size={14} /> Resume
                </button>
              )}
              <button className="btn btn-danger btn-sm"
                onClick={() => {
                  if (confirm('Close this attendance session? Students will no longer be able to scan.')) {
                    setSessionStatus(liveSession.id, 'closed');
                  }
                }}>
                <Square size={14} /> Close
              </button>
              <Link className="btn btn-navy btn-sm" to={`/teacher/sessions/${liveSession.id}`}>
                Open session <ChevronRight size={14} />
              </Link>
            </div>
          </div>
        </Card>
      ) : (
        <Card className="mt-3">
          <div className="card-body row between wrap" style={{ gap: 16 }}>
            <div className="row" style={{ gap: 14 }}>
              <span style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: 48, height: 48, borderRadius: 12,
                background: 'var(--gray-100)', color: 'var(--gray-500)',
              }}>
                <Clock size={22} />
              </span>
              <div>
                <h3 style={{ margin: 0 }}>No active session</h3>
                <div className="small muted" style={{ marginTop: 4 }}>
                  {todaySessions.length > 0
                    ? `${todaySessions.length} session${todaySessions.length > 1 ? 's' : ''} held today — all closed.`
                    : 'Activate attendance to let students scan their RFID cards.'}
                </div>
              </div>
            </div>
            <button className="btn btn-success"
              onClick={() => setActivateOpen(true)}
              disabled={pendingCount > 0 && activeCount === 0}>
              <Play size={16} /> Activate attendance
            </button>
          </div>
        </Card>
      )}

      {/* ── Today's summary ──────────────────────────────── */}
      {todaySessions.length > 0 && (
        <Card
          className="mt-3"
          title={`Today's attendance — ${today}`}
          subtitle={`${todaySessions.length} session${todaySessions.length > 1 ? 's' : ''} · ${todayStats.rate}% present`}
        >
          <div className="grid grid-4">
            <SummaryTile Icon={CheckCircle2} label="Present" value={todayStats.present}
              color="var(--green-dark)" bg="rgba(22,163,74,.12)" />
            <SummaryTile Icon={Users} label="Absent" value={todayStats.absent}
              color="var(--red-dark)" bg="rgba(220,38,38,.12)" />
            <SummaryTile Icon={AlertTriangle} label="Failed verifications" value={todayStats.failed}
              color="var(--orange-dark)" bg="rgba(234,138,4,.12)" />
            <SummaryTile Icon={TrendingUp} label="Attendance rate" value={`${todayStats.rate}%`}
              color="var(--navy-800)" bg="rgba(37,99,235,.12)" />
          </div>
        </Card>
      )}

      {/* ── Class info + registration link ───────────────── */}
      <div className="grid grid-2 mt-3">
        <Card title="Class information">
          <div className="small" style={{ lineHeight: 2 }}>
            <IconLine Icon={BookOpen}  label="Course"        value={`${cls.courseName} (${cls.courseCode})`} />
            <IconLine Icon={School}    label="Department"    value={cls.department} />
            <IconLine Icon={Calendar}  label="Academic year" value={`${cls.academicYear} · ${cls.semester}`} />
            <IconLine Icon={Clock}     label="Schedule"      value={cls.schedule || '—'} />
            <IconLine Icon={MapPin}    label="Room"          value={cls.room || '—'} />
            <IconLine Icon={Users}     label="Teacher"       value={cls.teacherName || '—'} />
          </div>

          {/* Marks quick-link */}
          <div className="divider" />
          <Link
            to="/teacher/marks"
            state={{ classId: id }}
            className="row between"
            style={{
              textDecoration: 'none',
              padding: '10px 12px',
              borderRadius: 8,
              background: 'var(--gray-50)',
              border: '1px solid var(--gray-200)',
            }}
          >
            <div className="row" style={{ gap: 10 }}>
              <span style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: 32, height: 32, borderRadius: 8,
                background: 'var(--blue-100)', color: 'var(--blue-500)',
              }}>
                <Award size={16} />
              </span>
              <div>
                <div className="small" style={{ fontWeight: 600 }}>Marks & assessments</div>
                <div className="small muted">
                  {classAssessments.length > 0
                    ? `${classAssessments.length} assessment${classAssessments.length > 1 ? 's' : ''} published`
                    : 'Publish CAT, exam or quiz results'}
                </div>
              </div>
            </div>
            <ChevronRight size={14} style={{ color: 'var(--gray-400)' }} />
          </Link>
        </Card>

        <Card title="Registration link" subtitle="Share this with students">
          <div className="row" style={{ gap: 6 }}>
            <input
              readOnly
              value={regLink}
              className="mono"
              style={{
                flex: 1, padding: '9px 12px',
                border: '1px solid var(--gray-300)', borderRadius: 8,
                background: 'var(--gray-50)', fontSize: 11.5,
              }}
            />
            <button className="btn btn-navy btn-sm" onClick={copy}>
              {copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}
            </button>
          </div>
          <div className="small muted mt-2">
            Registration code: <b className="mono">{cls.registrationCode}</b>
          </div>
          <div className="demo-box mt-3">
            <div className="row" style={{ gap: 8 }}>
              <LinkIcon size={14} style={{ color: 'var(--blue-500)' }} />
              <span>Only students who open this link can register.</span>
            </div>
          </div>
        </Card>
      </div>

      {/* ── Roster ──────────────────────────────────────── */}
      <Card
        className="mt-3"
        title="All students in this class"
        subtitle={`${roster.length} registered · ${activeCount} active · ${pendingCount} pending`}
        flush
      >
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Student</th>
                <th>Student ID</th>
                <th>Email</th>
                <th>RFID UID</th>
                <th>Registration</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {roster.length === 0 && (
                <tr><td colSpan="7">
                  <Empty
                    emoji="👥"
                    title="No students yet"
                    hint="Share the registration link — students appear here."
                  />
                </td></tr>
              )}
              {roster.map(s => (
                <tr key={s.uid}>
                  <td>
                    <div className="row">
                      <Avatar name={s.fullName} />
                      <b>{s.fullName}</b>
                    </div>
                  </td>
                  <td className="mono small">{s.studentId}</td>
                  <td className="small">{s.email}</td>
                  <td className="mono small">{s.rfidUid}</td>
                  <td>
                    {s.__source === 'students.classIds' ? (
                      <span className="badge orange" title="Registered before classMembers existed">
                        Legacy
                      </span>
                    ) : (
                      <span className="badge gray">Direct</span>
                    )}
                  </td>
                  <td><StatusBadge status={s.status} /></td>
                  <td>
                    <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                      {s.status === 'pending' && (
                        <>
                          <button className="btn btn-success btn-sm"
                            onClick={() => setMemberStatus(s.uid, 'active')}>
                            <UserCheck size={13} /> Approve
                          </button>
                          <button className="btn btn-outline btn-sm"
                            onClick={() => setMemberStatus(s.uid, 'rejected')}>
                            <UserX size={13} /> Reject
                          </button>
                        </>
                      )}
                      {s.status === 'active' && (
                        <button className="btn btn-outline btn-sm"
                          onClick={() => setMemberStatus(s.uid, 'pending')}>
                          Suspend
                        </button>
                      )}
                      {s.status === 'rejected' && (
                        <button className="btn btn-outline btn-sm"
                          onClick={() => setMemberStatus(s.uid, 'active')}>
                          Reinstate
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* ── Per-day report ──────────────────────────────── */}
      <Card
        className="mt-3"
        title="Attendance reports"
        subtitle="One row per day · click a day to see the details"
        flush
      >
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Date</th>
                <th>Sessions</th>
                <th>Status</th>
                <th>Present</th>
                <th>Absent</th>
                <th>Failed</th>
                <th>Rate</th>
                <th style={{ textAlign: 'right' }}></th>
              </tr>
            </thead>
            <tbody>
              {dailyReports.length === 0 && (
                <tr><td colSpan="8">
                  <Empty
                    emoji="📊"
                    title="No attendance yet"
                    hint="Activate attendance to begin — reports appear here."
                  />
                </td></tr>
              )}
              {dailyReports.map(d => (
                <tr
                  key={d.date}
                  onClick={() => setDrillDate(d.date)}
                  style={{ cursor: 'pointer' }}
                >
                  <td>
                    <b>{d.date}</b>
                    {d.date === today && (
                      <span className="badge blue" style={{ marginLeft: 8 }}>Today</span>
                    )}
                  </td>
                  <td>{d.sessionCount}</td>
                  <td><StatusBadge status={d.status} /></td>
                  <td><span className="badge green">✓ {d.present}</span></td>
                  <td><span className="badge red">✕ {d.absent}</span></td>
                  <td>
                    {d.failed > 0
                      ? <span className="badge orange">⚠ {d.failed}</span>
                      : <span className="muted small">—</span>}
                  </td>
                  <td>
                    <div className="row" style={{ gap: 8 }}>
                      <div className="progress" style={{ width: 60 }}>
                        <span style={{
                          width: `${d.rate}%`,
                          background: d.rate >= 75 ? 'var(--green)'
                                    : d.rate >= 50 ? 'var(--orange)' : 'var(--red)',
                        }} />
                      </div>
                      <b style={{ minWidth: 36 }}>{d.rate}%</b>
                    </div>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <BarChart3 size={14} style={{ color: 'var(--gray-400)' }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* ── Activate modal ──────────────────────────────── */}
      {activateOpen && (
        <ActivateModal
          classInfo={cls}
          defaultDate={today}
          onClose={() => setActivateOpen(false)}
          onActivate={createSession}
        />
      )}

      {/* ── Drill-down modal ────────────────────────────── */}
      {drillReport && (
        <Modal
          title={`Attendance — ${drillReport.date}`}
          onClose={() => setDrillDate(null)}
          wide
          footer={
            <button className="btn btn-outline" onClick={() => setDrillDate(null)}>
              Close
            </button>
          }
        >
          <div className="mb-3">
            <div className="small muted mb-2" style={{ fontWeight: 700 }}>
              Sessions held
            </div>
            <div className="row wrap" style={{ gap: 8 }}>
              {drillReport.sessions.map(s => (
                <div key={s.id} className="row" style={{
                  gap: 8, padding: '6px 12px', borderRadius: 8,
                  border: '1px solid var(--gray-200)', background: 'var(--gray-50)',
                }}>
                  <Clock size={12} style={{ color: 'var(--gray-500)' }} />
                  <span className="small">{s.startTime} – {s.endTime} · {s.type}</span>
                  <StatusBadge status={s.status} />
                </div>
              ))}
            </div>
          </div>

          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Student ID</th>
                  <th>Time</th>
                  <th>Method</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {drillReport.rows.length === 0 && (
                  <tr><td colSpan="5"><Empty title="No active students" /></td></tr>
                )}
                {drillReport.rows.map(r => (
                  <tr key={r.uid}>
                    <td>
                      <div className="row">
                        <Avatar name={r.fullName} />
                        <b>{r.fullName}</b>
                      </div>
                    </td>
                    <td className="mono small">{r.studentId}</td>
                    <td className="small">{r.time || '—'}</td>
                    <td className="small">{r.method || '—'}</td>
                    <td>
                      {r.present && <StatusBadge status="verified" />}
                      {!r.present && r.failed && (
                        <span className="badge red" title={r.failedNote}>
                          Failed
                        </span>
                      )}
                      {!r.present && !r.failed && <StatusBadge status="pending" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Modal>
      )}
    </AppLayout>
  );
}

/* ══════════════════════════════════════════════════════════════════
   Sub-components
   ══════════════════════════════════════════════════════════════════ */

function SummaryTile({ Icon, label, value, color, bg }) {
  return (
    <div className="row" style={{ gap: 12 }}>
      <span style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: 40, height: 40, borderRadius: 10,
        background: bg, color,
      }}>
        <Icon size={20} />
      </span>
      <div>
        <div className="small muted">{label}</div>
        <div style={{ fontSize: 22, fontWeight: 800, color }}>{value}</div>
      </div>
    </div>
  );
}

function IconLine({ Icon, label, value }) {
  return (
    <div className="row" style={{ gap: 10, alignItems: 'flex-start', padding: '4px 0' }}>
      <span style={{ color: 'var(--gray-400)', marginTop: 4, flexShrink: 0 }}>
        <Icon size={14} />
      </span>
      <div style={{ minWidth: 0 }}>
        <div className="small muted" style={{ fontSize: 11 }}>{label}</div>
        <div className="small" style={{ fontWeight: 600 }}>{value}</div>
      </div>
    </div>
  );
}

function ActivateModal({ classInfo, defaultDate, onClose, onActivate }) {
  const [startTime, setStartTime] = useState(nowHM());
  const [duration, setDuration]   = useState(60);
  const [type, setType]           = useState('Lecture');
  const [busy, setBusy]           = useState(false);

  const submit = async () => {
    setBusy(true);
    await onActivate({ startTime, duration: Number(duration), type });
    setBusy(false);
  };

  return (
    <Modal
      title="Activate attendance"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn-success" onClick={submit} disabled={busy}>
            {busy ? 'Activating…' : <><Play size={14} /> Activate now</>}
          </button>
        </>
      }
    >
      <div className="demo-box mb-3" style={{ marginTop: 0 }}>
        Students cannot record attendance until you activate.
        <b> Students and their parents will be notified by email.</b>
      </div>

      <div className="grid grid-2" style={{ gap: 12 }}>
        <Field label="Class">
          <div style={{
            padding: '9px 12px', background: 'var(--gray-50)',
            borderRadius: 8, border: '1px solid var(--gray-200)', fontSize: 13.5,
          }}>
            {classInfo.name}
          </div>
        </Field>
        <Field label="Date">
          <div style={{
            padding: '9px 12px', background: 'var(--gray-50)',
            borderRadius: 8, border: '1px solid var(--gray-200)', fontSize: 13.5,
          }}>
            {defaultDate}
          </div>
        </Field>
        <Field label="Start time">
          <input type="time" value={startTime} onChange={e => setStartTime(e.target.value)} />
        </Field>
        <Field label="Duration (minutes)">
          <input type="number" min="10" max="240" value={duration}
            onChange={e => setDuration(e.target.value)} />
        </Field>
        <Field label="Session type" className="full">
          <select value={type} onChange={e => setType(e.target.value)}>
            <option>Lecture</option>
            <option>Lab</option>
            <option>Tutorial</option>
            <option>Exam</option>
          </select>
        </Field>
      </div>
    </Modal>
  );
}