import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { db, genKey } from '../../services/db.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useDB } from '../../context/DBContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, Modal, Field, StatusBadge, Empty } from '../../components/ui.jsx';
import { teacherNav } from './_nav.js';
import { useToast } from '../../context/ToastContext.jsx';

const EMPTY = {
  name: '', courseName: '', courseCode: '',
  academicYear: '2025/2026', semester: 'Semester 1',
  department: 'Computer Science', description: '',
  schedule: '', room: ''
};

export default function MyClasses() {
  const ctx = useDB();
  const { session } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [open, setOpen]       = useState(false);
  const [form, setForm]       = useState(EMPTY);
  const [busy, setBusy]       = useState(false);
  const [copied, setCopied]   = useState(null);

  /* ---------- Live data ---------- */
  const allClasses  = Object.values(ctx.get('classes') || {});
  const allStudents = ctx.get('students') || {};
  const allMembers  = ctx.get('classMembers') || {};
  const allSessions = Object.values(ctx.get('attendanceSessions') || {});
  const allRecords  = Object.values(ctx.get('attendanceRecords') || {});

  /* ═══════════════════════════════════════════════════════
     CLASS OWNERSHIP FILTER — tolerant of UID migration
     Matches by uid → email → name → adopt orphan
     ═══════════════════════════════════════════════════════ */
  const isAdmin = session?.role === 'superadmin';
  const myEmail = (session?.email || '').toLowerCase().trim();
  const myName  = (session?.name  || '').trim();

  const classes = allClasses
    .filter(c => {
      if (isAdmin) return true;
      if (c.teacherId === session?.uid) return true;
      if (c.teacherEmail && c.teacherEmail.toLowerCase().trim() === myEmail) return true;
      if (c.teacherName && myName && c.teacherName.trim() === myName) return true;
      if (!c.teacherId) return true;
      return false;
    })
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  /* ═══════════════════════════════════════════════════════
     Per-class summary — merges BOTH roster sources
     (classMembers + students.classIds) so no student is missed
     ═══════════════════════════════════════════════════════ */
  const summary = (c) => {
    /* Students from classMembers */
    const fromMembers = new Set(Object.keys(allMembers[c.id] || {}));
    /* Students from students.classIds */
    Object.values(allStudents).forEach(s => {
      if (s.classIds?.[c.id]) fromMembers.add(s.uid);
    });

    const sessions = allSessions.filter(s => s.classId === c.id);
    const records  = allRecords.filter(r => r.classId === c.id);
    const verified = records.filter(r => r.verificationStatus === 'verified').length;
    const rate     = records.length ? Math.round((verified / records.length) * 100) : 0;

    /* Pending vs active breakdown */
    const pending = Array.from(fromMembers).filter(uid => {
      const s = allStudents[uid] || {};
      const m = allMembers[c.id]?.[uid] || {};
      return (m.status || s.status) === 'pending';
    }).length;

    return {
      studentCount: fromMembers.size,
      pendingCount: pending,
      activeCount: fromMembers.size - pending,
      sessionCount: sessions.length,
      recordCount: records.length,
      rate,
    };
  };

  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  /* ---------- Create class ---------- */
  const create = async () => {
    if (!form.name.trim() || !form.courseName.trim() || !form.courseCode.trim()) {
      toast('Missing fields', 'Class name, course name and course code are required.', 'warn');
      return;
    }

    setBusy(true);
    try {
      const id = genKey('CLASS');
      const registrationCode =
        form.courseCode.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 5) +
        Math.random().toString(36).slice(2, 4).toUpperCase();

      await db.set(`classes/${id}`, {
        id,
        ...form,
        name: form.name.trim(),
        courseName: form.courseName.trim(),
        courseCode: form.courseCode.trim().toUpperCase(),
        teacherId: session.uid,
        /* ⬇⬇ NEW — email + name stamped for the tolerant filter ⬇⬇ */
        teacherEmail: (session.email || '').toLowerCase(),
        teacherName: session.name || session.email,
        /* ⬆⬆ NEW ⬆⬆ */
        registrationCode,
        status: 'active',
        createdAt: new Date().toISOString(),
      });

      toast('Class created', `Registration code: ${registrationCode}`, 'success');
      setForm(EMPTY);
      setOpen(false);
    } catch (e) {
      console.error('[MyClasses] create failed:', e);
      toast('Create failed', e.message || 'Could not create class.', 'error');
    } finally {
      setBusy(false);
    }
  };

  /* ---------- Quick actions ---------- */
  const regLink = (code) => `${window.location.origin}/register/class/${code}`;

  const copy = (code) => {
    navigator.clipboard.writeText(regLink(code));
    setCopied(code);
    toast('Link copied', 'Share it with your students.', 'success');
    setTimeout(() => setCopied(null), 2000);
  };

  const startSession = (classId) => {
    navigate('/teacher/sessions', { state: { classId } });
  };

  /* Total students across all classes (unique) */
  const totalStudents = (() => {
    const uids = new Set();
    classes.forEach(c => {
      Object.keys(allMembers[c.id] || {}).forEach(uid => uids.add(uid));
      Object.values(allStudents).forEach(s => {
        if (s.classIds?.[c.id]) uids.add(s.uid);
      });
    });
    return uids.size;
  })();

  return (
    <AppLayout
      title="My Classes"
      subtitle="Create classes, share registration links, and start attendance"
      nav={teacherNav}
    >
      {/* ---------- Header row ---------- */}
      <div className="row between wrap mb-3">
        <div className="muted small">
          {classes.length} class{classes.length !== 1 ? 'es' : ''} ·{' '}
          {totalStudents} student{totalStudents !== 1 ? 's' : ''} total
        </div>
        <button className="btn btn-primary" onClick={() => setOpen(true)}>
          + Create class
        </button>
      </div>

      {/* ---------- Empty state ---------- */}
      {classes.length === 0 && (
        <Card>
          <Empty
            emoji="🏫"
            title="No classes yet"
            hint="Create a class to generate a registration link for your students."
          />
        </Card>
      )}

      {/* ---------- Class cards ---------- */}
      <div className="grid grid-2">
        {classes.map(c => {
          const s = summary(c);
          return (
            <Card
              key={c.id}
              title={c.name}
              subtitle={`${c.courseName} · ${c.courseCode}`}
              actions={<StatusBadge status={c.status || 'active'} />}
            >
              {/* Meta */}
              <div className="small" style={{ lineHeight: 1.9 }}>
                <div>🏛 {c.department} · {c.semester}</div>
                <div>🗓 {c.schedule || 'No schedule set'}</div>
                {c.room && <div>📍 {c.room}</div>}
              </div>

              {/* Stats */}
              <div className="grid grid-3 mt-2" style={{ gap: 8 }}>
                <Mini
                  label="Students"
                  value={s.studentCount}
                  sub={s.pendingCount > 0 ? `${s.pendingCount} pending` : null}
                />
                <Mini label="Sessions" value={s.sessionCount} />
                <Mini
                  label="Rate"
                  value={`${s.rate}%`}
                  tone={s.rate >= 75 ? 'green' : s.rate >= 50 ? 'orange' : 'red'}
                />
              </div>

              <div className="divider" />

              {/* Registration link */}
              <div className="small muted" style={{ marginBottom: 6 }}>Registration link</div>
              <div className="row" style={{ gap: 6 }}>
                <input
                  readOnly
                  value={regLink(c.registrationCode)}
                  className="mono"
                  style={{
                    flex: 1, padding: '7px 10px',
                    border: '1px solid var(--gray-300)',
                    borderRadius: 8, background: 'var(--gray-50)',
                    fontSize: 11.5,
                  }}
                />
                <button
                  className="btn btn-outline btn-sm"
                  onClick={() => copy(c.registrationCode)}
                >
                  {copied === c.registrationCode ? '✓ Copied' : 'Copy'}
                </button>
              </div>

              {/* Actions */}
              <div className="row mt-3" style={{ gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="btn btn-success btn-sm"
                  onClick={() => startSession(c.id)}
                  title="Open the sessions page with this class selected"
                >
                  📡 Activate attendance
                </button>
                <Link className="btn btn-navy btn-sm" to={`/teacher/classes/${c.id}`}>
                  Open class
                </Link>
                <Link className="btn btn-outline btn-sm" to={`/teacher/classes/${c.id}`}>
                  👥 Roster ({s.studentCount})
                </Link>
              </div>
            </Card>
          );
        })}
      </div>

      {/* ---------- Create modal ---------- */}
      {open && (
        <Modal
          title="Create a new class"
          onClose={() => setOpen(false)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={create} disabled={busy}>
                {busy ? 'Creating…' : 'Create class'}
              </button>
            </>
          }
        >
          <div className="form-grid">
            <Field label="Class name" className="full">
              <input
                value={form.name}
                onChange={set('name')}
                placeholder="e.g. Software Engineering — Group A"
              />
            </Field>
            <Field label="Course / module name">
              <input
                value={form.courseName}
                onChange={set('courseName')}
                placeholder="Software Engineering"
              />
            </Field>
            <Field label="Course code">
              <input
                value={form.courseCode}
                onChange={set('courseCode')}
                placeholder="SE301"
              />
            </Field>
            <Field label="Academic year">
              <input value={form.academicYear} onChange={set('academicYear')} />
            </Field>
            <Field label="Semester">
              <select value={form.semester} onChange={set('semester')}>
                <option>Semester 1</option>
                <option>Semester 2</option>
                <option>Trimester 1</option>
                <option>Trimester 2</option>
              </select>
            </Field>
            <Field label="Department / program">
              <input value={form.department} onChange={set('department')} />
            </Field>
            <Field label="Room">
              <input value={form.room} onChange={set('room')} placeholder="Lab 3" />
            </Field>
            <Field label="Schedule" className="full">
              <input
                value={form.schedule}
                onChange={set('schedule')}
                placeholder="Mon & Wed · 08:00 – 10:00"
              />
            </Field>
            <Field label="Description" className="full">
              <textarea value={form.description} onChange={set('description')} />
            </Field>
          </div>

          <div className="demo-box mt-3">
            After creating the class, a <b>unique registration code</b> is generated
            automatically. Share the link with your students so they can register.
          </div>
        </Modal>
      )}
    </AppLayout>
  );
}

/* ---------- Small helper component ---------- */
function Mini({ label, value, sub, tone = 'navy' }) {
  const colors = {
    navy:   'var(--navy-800)',
    green:  'var(--green)',
    orange: 'var(--orange)',
    red:    'var(--red)',
  };
  return (
    <div style={{
      padding: '8px 10px',
      background: 'var(--gray-50)',
      borderRadius: 8,
      border: '1px solid var(--gray-200)',
      textAlign: 'center',
    }}>
      <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.05em', color: 'var(--gray-500)', fontWeight: 700 }}>
        {label}
      </div>
      <div style={{ fontSize: 18, fontWeight: 800, color: colors[tone] || colors.navy, marginTop: 2 }}>
        {value}
      </div>
      {sub && (
        <div style={{ fontSize: 9.5, color: 'var(--orange-dark)', marginTop: 1, fontWeight: 600 }}>
          {sub}
        </div>
      )}
    </div>
  );
}