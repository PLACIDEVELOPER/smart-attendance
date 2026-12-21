import { useState, useMemo, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ref, update, remove } from 'firebase/database';
import { rtdb } from '../../services/firebase.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useDB } from '../../context/DBContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, Modal, Field, StatusBadge, Empty, Stat, Avatar } from '../../components/ui.jsx';
import { teacherNav } from './_nav.js';
import { useToast } from '../../context/ToastContext.jsx';
import { activateSession } from '../../services/attendance.js';
import { todayISO, nowHM } from '../../utils/format.js';
import {
  Radio, Play, Pause, Square, Plus,
  AlertTriangle, ChevronRight, Mail,
} from 'lucide-react';

export default function Sessions() {
  const ctx = useDB();
  const { session } = useAuth();
  const toast = useToast();
  const loc = useLocation();
  const navigate = useNavigate();

  const isAdmin = session?.role === 'superadmin';
  const myEmail = (session?.email || '').toLowerCase().trim();
  const myName  = (session?.name  || '').trim();
  const myUid   = session?.uid;

  /* ── Memoized data ──────────────────────────────────────── */
  const allClasses = useMemo(
    () => Object.values(ctx.get('classes') || {}),
    [ctx]
  );

  const myClasses = useMemo(() => {
    if (!session) return [];
    return allClasses.filter(c => {
      if (isAdmin) return true;
      if (c.teacherId === myUid) return true;
      if (c.teacherEmail && c.teacherEmail.toLowerCase().trim() === myEmail) return true;
      if (c.teacherName && myName && c.teacherName.trim() === myName) return true;
      if (!c.teacherId) return true;   // adopt orphan
      return false;
    });
  }, [allClasses, myUid, myEmail, myName, isAdmin, session]);

  const myClassIds = useMemo(
    () => new Set(myClasses.map(c => c.id)),
    [myClasses]
  );

  const allSessions = useMemo(
    () => Object.values(ctx.get('attendanceSessions') || {}),
    [ctx]
  );

  const sessions = useMemo(() => {
    return allSessions
      .filter(s => isAdmin || myClassIds.has(s.classId))
      .sort((a, b) =>
        (b.date || '').localeCompare(a.date || '') ||
        (b.startTime || '').localeCompare(a.startTime || '')
      );
  }, [allSessions, isAdmin, myClassIds]);

  const allRecords = useMemo(
    () => Object.values(ctx.get('attendanceRecords') || {}),
    [ctx]
  );

  /* ── Form state ─────────────────────────────────────────── */
  const [open, setOpen] = useState(!!loc.state?.classId);
  const [form, setForm] = useState({
    classId: loc.state?.classId || myClasses[0]?.id || '',
    date: todayISO(),
    startTime: nowHM(),
    duration: 60,
    type: 'Lecture',
  });
  const [filter, setFilter] = useState('all');
  const [teacherFilter, setTeacherFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState(null);

  /* FIX: sync form.classId when classes finish loading ─────── */
  useEffect(() => {
    if (!form.classId && myClasses.length > 0) {
      setForm(f => ({ ...f, classId: myClasses[0].id }));
    }
  }, [myClasses, form.classId]);

  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  /* ── Stats ─────────────────────────────────────────────── */
  const today = todayISO();
  const activeCount = sessions.filter(s => s.status === 'active').length;
  const pausedCount = sessions.filter(s => s.status === 'paused').length;
  const todayCount  = sessions.filter(s => s.date === today).length;

  const teachersInSessions = useMemo(() => {
    const map = new Map();
    sessions.forEach(s => {
      if (s.teacherId) map.set(s.teacherId, s.teacherName || 'Unknown');
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [sessions]);

  const filtered = useMemo(() => {
    let list = sessions;
    if (filter !== 'all') list = list.filter(s => s.status === filter);
    if (teacherFilter !== 'all') list = list.filter(s => s.teacherId === teacherFilter);
    return list;
  }, [filter, teacherFilter, sessions]);

  /* ── Action: activate ──────────────────────────────────── */
  const activate = async () => {
    if (!form.classId) {
      toast('Pick a class', 'Select which class this session belongs to.', 'warn');
      return;
    }

    const clash = sessions.find(
      s => s.classId === form.classId &&
           (s.status === 'active' || s.status === 'paused')
    );
    if (clash) {
      toast('Already active', 'Pause or close the current session first.', 'warn');
      return;
    }

    setBusy(true);
    try {
      const s = await activateSession({ ...form, teacherId: myUid });

      toast(
        'Attendance activated',
        `Session for ${s.course} is now live. Students and parents notified.`,
        'success'
      );

      setOpen(false);

      /* FIX: wait for DBContext to receive the new session before
         navigating — prevents a brief "Session not found" flash on
         the detail page. Retries up to 2s (20 × 100ms). */
      for (let i = 0; i < 20; i++) {
        if (ctx.get(`attendanceSessions/${s.id}`)) break;
        await new Promise(r => setTimeout(r, 100));
      }

      navigate(`/teacher/sessions/${s.id}`);
    } catch (ex) {
      toast('Could not activate', ex?.message || 'Unknown error', 'error');
    } finally {
      setBusy(false);
    }
  };

  /* ── Action: change status ─────────────────────────────── */
  const setStatus = async (sessionId, status) => {
    setRowBusy(sessionId);
    try {
      await update(ref(rtdb, `attendanceSessions/${sessionId}`), {
        status,
        updatedAt: new Date().toISOString(),
        ...(status === 'closed' ? { closedAt: new Date().toISOString() } : {}),
      });
      toast(
        `Session ${status}`,
        status === 'closed' ? 'Attendance is closed.' : `Attendance is now ${status}.`,
        status === 'closed' ? 'warn' : 'success'
      );
    } catch (e) {
      toast('Update failed', e?.message || 'Unknown error', 'error');
    } finally {
      setRowBusy(null);
    }
  };

  /* ── Action: delete ────────────────────────────────────── */
  const deleteSession = async (s) => {
    if (!confirm(`Delete session ${s.id}?`)) return;
    setRowBusy(s.id);
    try {
      await remove(ref(rtdb, `attendanceSessions/${s.id}`));
      toast('Session deleted', '', 'success');
    } catch (e) {
      toast('Delete failed', e?.message || 'Unknown error', 'error');
    } finally {
      setRowBusy(null);
    }
  };

  /* ── Render ────────────────────────────────────────────── */
  return (
    <AppLayout
      title="Attendance Sessions"
      subtitle="Activate, pause and close attendance for your classes"
      nav={teacherNav}
    >
      <div className="grid grid-4">
        <Stat label="Total sessions" value={sessions.length} tone="navy" icon="📡" />
        <Stat label="Live now" value={activeCount} tone={activeCount > 0 ? 'green' : 'navy'} />
        <Stat label="Paused" value={pausedCount} tone={pausedCount > 0 ? 'orange' : 'navy'} />
        <Stat label="Held today" value={todayCount} tone="blue" />
      </div>

      <div className="row between wrap mt-3 mb-3" style={{ gap: 12 }}>
        <div className="row wrap" style={{ gap: 12 }}>
          <div className="row" style={{ gap: 6 }}>
            {[
              { id: 'all', label: 'All', count: sessions.length },
              { id: 'active', label: 'Active', count: activeCount },
              { id: 'paused', label: 'Paused', count: pausedCount },
              { id: 'closed', label: 'Closed', count: sessions.filter(s => s.status === 'closed').length },
            ].map(f => (
              <button
                key={f.id}
                className={`btn btn-sm ${filter === f.id ? 'btn-navy' : 'btn-outline'}`}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
                <span style={{
                  marginLeft: 6,
                  background: filter === f.id ? 'rgba(255,255,255,.25)' : 'var(--gray-200)',
                  color: filter === f.id ? '#fff' : 'var(--gray-700)',
                  padding: '1px 7px', borderRadius: 10, fontSize: 11, fontWeight: 700,
                }}>
                  {f.count}
                </span>
              </button>
            ))}
          </div>

          {isAdmin && teachersInSessions.length > 1 && (
            <select
              value={teacherFilter}
              onChange={e => setTeacherFilter(e.target.value)}
              style={{
                padding: '7px 12px',
                border: '1px solid var(--gray-300)',
                borderRadius: 8,
                fontSize: 13,
              }}
            >
              <option value="all">All teachers</option>
              {teachersInSessions.map(t => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          )}
        </div>

        <button
          className="btn btn-primary"
          onClick={() => setOpen(true)}
          disabled={myClasses.length === 0}
        >
          <Radio size={15} /> Activate attendance
        </button>
      </div>

      {myClasses.length === 0 && (
        <Card style={{ borderColor: 'var(--orange)' }}>
          <div className="card-body row between wrap">
            <div className="row" style={{ gap: 12 }}>
              <span style={{
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                width: 40, height: 40, borderRadius: 10,
                background: 'rgba(234,138,4,.12)', color: 'var(--orange-dark)',
              }}>
                <AlertTriangle size={20} />
              </span>
              <div>
                <h4 style={{ margin: 0 }}>No classes yet</h4>
                <div className="small muted" style={{ marginTop: 2 }}>
                  Create a class first, then activate its attendance.
                </div>
              </div>
            </div>
            <Link className="btn btn-primary btn-sm" to="/teacher/classes">
              <Plus size={14} /> Create a class
            </Link>
          </div>
        </Card>
      )}

      <Card flush>
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Date</th>
                <th>Course</th>
                <th>Class</th>
                <th>Teacher</th>
                <th>Time</th>
                <th>Type</th>
                <th>Records</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr><td colSpan="9">
                  <Empty
                    emoji="📡"
                    title={filter === 'all' ? 'No sessions yet' : `No ${filter} sessions`}
                    hint={myClasses.length === 0
                      ? 'Create a class first.'
                      : 'Activate your first attendance session to begin.'}
                  />
                </td></tr>
              )}
              {filtered.map(s => {
                const sRecords = allRecords.filter(r => r.sessionId === s.id);
                const verified = sRecords.filter(r => r.verificationStatus === 'verified').length;
                const rejected = sRecords.filter(r => r.verificationStatus === 'rejected').length;
                const isRowBusy = rowBusy === s.id;

                const cls = allClasses.find(c => c.id === s.classId);
                const teacherName = s.teacherName || cls?.teacherName || 'Unknown';

                return (
                  <tr key={s.id}>
                    <td>
                      <b>{s.date}</b>
                      {s.date === today && (
                        <span className="badge blue" style={{ marginLeft: 8, fontSize: 9 }}>TODAY</span>
                      )}
                    </td>
                    <td>
                      <b>{s.course}</b>
                      <div className="small muted mono">{s.courseCode}</div>
                    </td>
                    <td className="small">{s.className}</td>
                    <td>
                      <div className="row" style={{ gap: 8 }}>
                        <Avatar name={teacherName} size={24} />
                        <span className="small" style={{ fontWeight: 600 }}>{teacherName}</span>
                      </div>
                    </td>
                    <td>
                      <div className="small">
                        <b>{s.startTime}</b> – {s.endTime}
                      </div>
                    </td>
                    <td className="small">{s.type}</td>
                    <td>
                      {sRecords.length === 0
                        ? <span className="muted small">—</span>
                        : (
                          <div className="row" style={{ gap: 4 }}>
                            {verified > 0 && <span className="badge green">✓ {verified}</span>}
                            {rejected > 0 && <span className="badge red">✕ {rejected}</span>}
                          </div>
                        )}
                    </td>
                    <td><StatusBadge status={s.status} /></td>
                    <td>
                      <div className="row" style={{ gap: 5, justifyContent: 'flex-end' }}>
                        {s.status === 'active' && (
                          <button className="btn btn-outline btn-sm" title="Pause"
                            disabled={isRowBusy}
                            onClick={() => setStatus(s.id, 'paused')}>
                            <Pause size={13} />
                          </button>
                        )}
                        {s.status === 'paused' && (
                          <button className="btn btn-success btn-sm" title="Resume"
                            disabled={isRowBusy}
                            onClick={() => setStatus(s.id, 'active')}>
                            <Play size={13} />
                          </button>
                        )}
                        {s.status !== 'closed' && (
                          <button className="btn btn-danger btn-sm" title="Close"
                            disabled={isRowBusy}
                            onClick={() => {
                              if (confirm(`Close session for ${s.course}?`)) setStatus(s.id, 'closed');
                            }}>
                            <Square size={13} />
                          </button>
                        )}
                        {s.status === 'closed' && sRecords.length === 0 && (
                          <button className="btn btn-outline btn-sm" title="Delete"
                            disabled={isRowBusy}
                            onClick={() => deleteSession(s)}>
                            ×
                          </button>
                        )}
                        <Link className="btn btn-navy btn-sm" to={`/teacher/sessions/${s.id}`} title="Open">
                          <ChevronRight size={13} />
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {open && (
        <Modal
          title="Activate attendance session"
          onClose={() => !busy && setOpen(false)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </button>
              <button
                className="btn btn-success"
                onClick={activate}
                disabled={busy || myClasses.length === 0}
              >
                {busy ? 'Activating…' : <><Play size={14} /> Activate now</>}
              </button>
            </>
          }
        >
          <div className="demo-box mb-3" style={{ marginTop: 0 }}>
            <b>Students cannot record attendance until you activate.</b>
            <div className="row mt-2" style={{ gap: 8, alignItems: 'flex-start' }}>
              <Mail size={13} style={{ color: 'var(--blue-500)', marginTop: 2, flexShrink: 0 }} />
              <div className="small">
                <b>Emails will be sent automatically to:</b>
                <div className="row mt-1" style={{ gap: 6, paddingLeft: 2 }}>
                  <span className="badge blue">Students</span>
                  <span className="small muted">attendance is live now</span>
                </div>
                <div className="row mt-1" style={{ gap: 6, paddingLeft: 2 }}>
                  <span className="badge orange">Parents</span>
                  <span className="small muted">session opened for their child</span>
                </div>
              </div>
            </div>
          </div>

          <div className="form-grid">
            <Field label="Class" className="full">
              <select value={form.classId} onChange={set('classId')}>
                {myClasses.length === 0 && <option value="">No classes available</option>}
                {myClasses.map(c => (
                  <option key={c.id} value={c.id}>{c.name} — {c.courseCode}</option>
                ))}
              </select>
            </Field>
            <Field label="Date">
              <input type="date" value={form.date} onChange={set('date')} />
            </Field>
            <Field label="Start time">
              <input type="time" value={form.startTime} onChange={set('startTime')} />
            </Field>
            <Field label="Duration (minutes)">
              <input type="number" min="10" max="240"
                value={form.duration} onChange={set('duration')} />
            </Field>
            <Field label="Session type">
              <select value={form.type} onChange={set('type')}>
                <option>Lecture</option><option>Lab</option>
                <option>Tutorial</option><option>Exam</option>
              </select>
            </Field>
          </div>
        </Modal>
      )}
    </AppLayout>
  );
}