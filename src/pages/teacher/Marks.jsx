import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { useDB } from '../../context/DBContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, Stat, StatusBadge, Empty, Avatar, Modal, Field } from '../../components/ui.jsx';
import { teacherNav } from './_nav.js';
import { useToast } from '../../context/ToastContext.jsx';
import { notifyMarksPublished } from '../../services/notifications.js';
import {
  publishAssessment, deleteAssessment, computeGrade, gradeColor,
  getAssessmentsForClass, classAverage, classHighest, classLowest,
} from '../../services/marks.js';
import {
  GraduationCap, Plus, Trash2, Send, Users, Award,
  TrendingUp, BookOpen, ChevronRight, AlertTriangle, CheckCircle2,
  BarChart3, Mail,
} from 'lucide-react';

const EXAM_TYPES = ['CAT', 'Exam', 'Quiz', 'Assignment', 'Practical'];

export default function Marks() {
  const ctx = useDB();
  const { session } = useAuth();
  const toast = useToast();

  const isAdmin = session?.role === 'superadmin';
  const allClasses = Object.values(ctx.get('classes') || {});

  /* ═══════════════════════════════════════════════════════
     MY CLASSES — tolerant of UID migration
     Priority: uid → email → name → adopt orphan
     ═══════════════════════════════════════════════════════ */
  const myEmail = (session?.email || '').toLowerCase().trim();
  const myName  = (session?.name  || '').trim();

  const myClasses = useMemo(() => {
    return allClasses.filter(c => {
      if (isAdmin) return true;
      if (c.teacherId === session?.uid) return true;
      if (c.teacherEmail && c.teacherEmail.toLowerCase().trim() === myEmail) return true;
      if (c.teacherName && myName && c.teacherName.trim() === myName) return true;
      if (!c.teacherId) return true;
      return false;
    });
  }, [allClasses, session?.uid, myEmail, myName, isAdmin]);

  const students = ctx.get('students') || {};
  const members  = ctx.get('classMembers') || {};

  const [selectedClassId, setSelectedClassId] = useState(myClasses[0]?.id || '');
  const [createOpen, setCreateOpen] = useState(false);

  const selectedClass = myClasses.find(c => c.id === selectedClassId);
  const assessments = useMemo(
    () => selectedClassId ? getAssessmentsForClass(selectedClassId) : [],
    [selectedClassId, ctx.get('assessments')] // eslint-disable-line
  );

  /* ═══════════════════════════════════════════════════════
     ROSTER — merges classMembers + students.classIds
     Includes only ACTIVE students
     ═══════════════════════════════════════════════════════ */
  const roster = useMemo(() => {
    if (!selectedClass) return [];

    const map = new Map();

    /* 1. From classMembers (primary) */
    const membersOfClass = members[selectedClass.id] || {};
    Object.entries(membersOfClass).forEach(([uid, m]) => {
      const s = students[uid] || {};
      map.set(uid, {
        uid,
        fullName: s.fullName || m.studentName || '—',
        studentId: s.studentId || m.studentId || '—',
        status: m.status || s.status || 'pending',
      });
    });

    /* 2. From students.classIds (fallback for legacy registrations) */
    Object.values(students).forEach(s => {
      if (!s.uid || map.has(s.uid)) return;
      if (s.classIds?.[selectedClass.id]) {
        map.set(s.uid, {
          uid: s.uid,
          fullName: s.fullName || '—',
          studentId: s.studentId || '—',
          status: s.status || 'pending',
        });
      }
    });

    return Array.from(map.values())
      .filter(s => s.status === 'active')
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [selectedClass, members, students]);

  const removeAssessment = async (assessment) => {
    if (!confirm(`Delete "${assessment.title}" for ${assessment.className}?\n\nThis removes the marks record. Emails already sent cannot be recalled.`)) return;
    try {
      await deleteAssessment(assessment.id);
      toast('Assessment deleted', '', 'success');
    } catch (e) {
      toast('Delete failed', e.message, 'error');
    }
  };

  return (
    <AppLayout
      title="Marks & Assessments"
      subtitle="Publish CAT, exam and quiz results — students and parents are notified automatically"
      nav={teacherNav}
    >
      {myClasses.length === 0 ? (
        <Card>
          <Empty
            emoji="🏫"
            title="No classes yet"
            hint="Create a class first, then upload marks for its students."
          />
          <div style={{ padding: '0 20px 20px', textAlign: 'center' }}>
            <Link className="btn btn-primary" to="/teacher/classes">
              <Plus size={14} /> Create a class
            </Link>
          </div>
        </Card>
      ) : (
        <>
          {/* ── Class selector + New assessment ─────────────── */}
          <div className="row between wrap mb-3" style={{ gap: 12 }}>
            <select
              value={selectedClassId}
              onChange={e => setSelectedClassId(e.target.value)}
              style={{
                padding: '10px 14px',
                border: '1px solid var(--gray-300)',
                borderRadius: 8,
                fontSize: 14,
                fontWeight: 600,
                minWidth: 280,
              }}
            >
              {myClasses.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name} — {c.courseCode}
                </option>
              ))}
            </select>

            <button
              className="btn btn-primary"
              onClick={() => setCreateOpen(true)}
              disabled={roster.length === 0}
            >
              <Plus size={15} /> New assessment
            </button>
          </div>

          {/* ── Stats ───────────────────────────────────────── */}
          <div className="grid grid-4">
            <Stat label="Active students" value={roster.length} tone="navy" icon="🎓" />
            <Stat label="Assessments published" value={assessments.length} tone="blue" icon="📝" />
            <Stat
              label="Latest average"
              value={assessments.length ? `${classAverage(assessments[0])}%` : '—'}
              tone="green"
              icon="📈"
            />
            <Stat
              label="Pass rate (latest)"
              value={assessments.length
                ? `${Math.round(
                    (Object.values(assessments[0].results || {})
                      .filter(r => r.percentage >= 50).length
                    / Object.keys(assessments[0].results || {}).length) * 100
                  )}%`
                : '—'}
              tone="orange"
              icon="✅"
            />
          </div>

          {/* ── Warning if no active students ───────────────── */}
          {roster.length === 0 && (
            <Card className="mt-3" style={{ borderColor: 'var(--orange)' }}>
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
                    <h4 style={{ margin: 0 }}>No active students</h4>
                    <div className="small muted" style={{ marginTop: 2 }}>
                      Approve students in this class before uploading marks.
                    </div>
                  </div>
                </div>
                <Link className="btn btn-outline btn-sm" to={`/teacher/classes/${selectedClassId}`}>
                  Manage roster <ChevronRight size={13} />
                </Link>
              </div>
            </Card>
          )}

          {/* ── Assessments history ─────────────────────────── */}
          <Card className="mt-3" title="Published assessments" flush>
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Published</th>
                    <th>Title</th>
                    <th>Type</th>
                    <th>Term</th>
                    <th>Students</th>
                    <th>Average</th>
                    <th>Range</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {assessments.length === 0 && (
                    <tr><td colSpan="8">
                      <Empty
                        emoji="📝"
                        title="No assessments yet"
                        hint={roster.length === 0
                          ? 'Approve students first.'
                          : 'Click "New assessment" to publish the first set of marks.'}
                      />
                    </td></tr>
                  )}
                  {assessments.map(a => {
                    const avg = classAverage(a);
                    const hi = classHighest(a);
                    const lo = classLowest(a);
                    return (
                      <tr key={a.id}>
                        <td className="small muted">
                          {new Date(a.publishedAt).toLocaleDateString()}
                          <div style={{ fontSize: 11 }}>
                            {new Date(a.publishedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </td>
                        <td><b>{a.title}</b></td>
                        <td>
                          <span className={`badge ${a.examType === 'Exam' ? 'red' : a.examType === 'CAT' ? 'orange' : 'blue'}`}>
                            {a.examType}
                          </span>
                        </td>
                        <td className="small">{a.term}</td>
                        <td>
                          <span className="badge gray">
                            {Object.keys(a.results || {}).length} / {roster.length}
                          </span>
                        </td>
                        <td>
                          <b style={{ color: avg >= 75 ? 'var(--green)' : avg >= 50 ? 'var(--blue)' : 'var(--red)' }}>
                            {avg}%
                          </b>
                        </td>
                        <td className="small muted">
                          {lo}% – {hi}%
                        </td>
                        <td>
                          <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                            <button
                              className="btn btn-outline btn-sm"
                              onClick={() => removeAssessment(a)}
                              title="Delete"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}

      {/* ── Create assessment modal ─────────────────────────── */}
      {createOpen && selectedClass && (
        <CreateAssessmentModal
          classDoc={selectedClass}
          roster={roster}
          teacher={session}
          students={students}
          onClose={() => setCreateOpen(false)}
          toast={toast}
        />
      )}
    </AppLayout>
  );
}

/* ==================================================================
   Create assessment modal — the meat of the flow
   ================================================================== */
function CreateAssessmentModal({ classDoc, roster, teacher, students, onClose, toast }) {
  const [step, setStep] = useState('setup'); // 'setup' | 'scores' | 'review'
  const [examType, setExamType] = useState('CAT');
  const [title, setTitle] = useState('CAT 1');
  const [term, setTerm] = useState('Term 1');
  const [academicYear, setAcademicYear] = useState(classDoc.academicYear || '2025/2026');
  const [maxScore, setMaxScore] = useState(100);
  const [scores, setScores] = useState({});
  const [busy, setBusy] = useState(false);

  const setScore = (uid, value) => {
    setScores(s => ({ ...s, [uid]: value }));
  };

  const filledCount = Object.values(scores).filter(v =>
    v !== '' && v !== null && v !== undefined && !isNaN(Number(v))
  ).length;

  const goToScores = () => {
    if (!title.trim()) { toast('Title required', 'Give the assessment a name.', 'warn'); return; }
    if (!maxScore || Number(maxScore) <= 0) { toast('Max score invalid', 'Enter a valid maximum score.', 'warn'); return; }
    setStep('scores');
  };

  const goToReview = () => {
    if (filledCount === 0) {
      toast('No scores entered', 'Fill at least one student score.', 'warn');
      return;
    }
    setStep('review');
  };

  const publish = async () => {
    setBusy(true);
    try {
      /* 1. Save the assessment */
      const assessment = await publishAssessment({
        classDoc,
        teacher,
        examType,
        title: title.trim(),
        term,
        academicYear,
        maxScore: Number(maxScore),
        scores,
      });

      console.log('[Marks] ✓ published assessment:', assessment.id);

      /* 2. Send emails to all students + parents (fire & forget per student) */
      try {
        await notifyMarksPublished({ assessment, students });
      } catch (e) {
        console.warn('[Marks] email dispatch failed:', e.message);
      }

      toast(
        'Marks published',
        `${Object.keys(assessment.results).length} student(s) notified by email.`,
        'success'
      );
      onClose();
    } catch (e) {
      console.error('[Marks] publish failed:', e);
      toast('Publish failed', e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="New assessment"
      onClose={onClose}
      wide
      footer={
        step === 'setup' ? (
          <>
            <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" onClick={goToScores}>
              Enter scores <ChevronRight size={14} />
            </button>
          </>
        ) : step === 'scores' ? (
          <>
            <button className="btn btn-ghost" onClick={() => setStep('setup')}>← Back</button>
            <button className="btn btn-primary" onClick={goToReview} disabled={filledCount === 0}>
              Review ({filledCount}) <ChevronRight size={14} />
            </button>
          </>
        ) : (
          <>
            <button className="btn btn-ghost" onClick={() => setStep('scores')} disabled={busy}>
              ← Back
            </button>
            <button className="btn btn-success" onClick={publish} disabled={busy}>
              {busy ? 'Publishing…' : <><Send size={14} /> Publish & notify</>}
            </button>
          </>
        )
      }
    >
      {/* ── STEP 1: Setup ─────────────────────────────────── */}
      {step === 'setup' && (
        <>
          <div className="demo-box mb-3" style={{ marginTop: 0 }}>
            <div className="row" style={{ gap: 8 }}>
              <Mail size={14} style={{ color: 'var(--blue-500)', flexShrink: 0 }} />
              <span className="small">
                When you publish, <b>every student and their parent</b> will receive
                their own results by email automatically.
              </span>
            </div>
          </div>

          <div className="grid grid-2" style={{ gap: 14 }}>
            <Field label="Class">
              <div style={{
                padding: '9px 12px',
                background: 'var(--gray-50)',
                borderRadius: 8,
                border: '1px solid var(--gray-200)',
                fontSize: 13.5,
              }}>
                {classDoc.name}
              </div>
            </Field>
            <Field label="Course">
              <div style={{
                padding: '9px 12px',
                background: 'var(--gray-50)',
                borderRadius: 8,
                border: '1px solid var(--gray-200)',
                fontSize: 13.5,
              }}>
                {classDoc.courseName} ({classDoc.courseCode})
              </div>
            </Field>

            <Field label="Exam type">
              <select value={examType} onChange={e => setExamType(e.target.value)}>
                {EXAM_TYPES.map(t => <option key={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="Title" hint="e.g. 'CAT 1', 'Mid-term Exam', 'Quiz 2'">
              <input value={title} onChange={e => setTitle(e.target.value)} placeholder="CAT 1" />
            </Field>
            <Field label="Term">
              <select value={term} onChange={e => setTerm(e.target.value)}>
                <option>Term 1</option><option>Term 2</option><option>Term 3</option>
              </select>
            </Field>
            <Field label="Academic year">
              <input value={academicYear} onChange={e => setAcademicYear(e.target.value)} />
            </Field>
            <Field label="Maximum score" hint="Typically 20 for CAT, 100 for Exam">
              <input
                type="number"
                min="1"
                max="200"
                value={maxScore}
                onChange={e => setMaxScore(e.target.value)}
              />
            </Field>
          </div>
        </>
      )}

      {/* ── STEP 2: Scores ────────────────────────────────── */}
      {step === 'scores' && (
        <>
          <div className="row between mb-3">
            <div>
              <b>{title}</b> · {examType} · out of {maxScore}
            </div>
            <div className="small muted">
              {filledCount} / {roster.length} filled
            </div>
          </div>

          <div className="demo-box mb-3" style={{ marginTop: 0 }}>
            <span className="small">
              Leave a field empty to skip that student (they won't get an email).
            </span>
          </div>

          <div style={{ maxHeight: 480, overflowY: 'auto', border: '1px solid var(--gray-200)', borderRadius: 8 }}>
            <table className="tbl">
              <thead style={{ position: 'sticky', top: 0, background: 'var(--gray-50)', zIndex: 1 }}>
                <tr>
                  <th>Student</th>
                  <th>Student ID</th>
                  <th style={{ width: 120 }}>Score / {maxScore}</th>
                  <th style={{ width: 100 }}>Grade</th>
                </tr>
              </thead>
              <tbody>
                {roster.map(s => {
                  const value = scores[s.uid] ?? '';
                  const num = Number(value);
                  const valid = value !== '' && !isNaN(num) && num >= 0 && num <= maxScore;
                  const percentage = valid ? Math.round((num / maxScore) * 100) : null;
                  const grade = percentage !== null ? computeGrade(percentage) : null;

                  return (
                    <tr key={s.uid}>
                      <td>
                        <div className="row">
                          <Avatar name={s.fullName} />
                          <b>{s.fullName}</b>
                        </div>
                      </td>
                      <td className="mono small">{s.studentId}</td>
                      <td>
                        <input
                          type="number"
                          min="0"
                          max={maxScore}
                          step="0.5"
                          value={value}
                          onChange={e => setScore(s.uid, e.target.value)}
                          placeholder="—"
                          style={{
                            width: '100%',
                            padding: '7px 10px',
                            border: `1px solid ${value && !valid ? 'var(--red)' : 'var(--gray-300)'}`,
                            borderRadius: 7,
                            fontSize: 14,
                            fontWeight: 600,
                            textAlign: 'center',
                          }}
                        />
                      </td>
                      <td>
                        {grade ? (
                          <span style={{
                            display: 'inline-block',
                            padding: '3px 12px',
                            borderRadius: 999,
                            background: gradeColor(grade),
                            color: '#fff',
                            fontWeight: 800,
                            fontSize: 13,
                            minWidth: 32,
                            textAlign: 'center',
                          }}>
                            {grade}
                          </span>
                        ) : (
                          <span className="muted small">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* ── STEP 3: Review + publish ──────────────────────── */}
      {step === 'review' && (
        <>
          <div className="demo-box mb-3" style={{ marginTop: 0, borderColor: 'var(--green)', background: 'rgba(22,163,74,.06)' }}>
            <div className="row" style={{ gap: 8 }}>
              <CheckCircle2 size={16} style={{ color: 'var(--green)' }} />
              <span className="small">
                <b>Ready to publish.</b> Emails will be sent to{' '}
                <b>{filledCount} student(s)</b> and their parents.
              </span>
            </div>
          </div>

          <div className="grid grid-3 mb-3" style={{ gap: 10 }}>
            <PreviewStat label="Students" value={filledCount} />
            <PreviewStat
              label="Average"
              value={`${Math.round(
                Object.values(scores).filter(v => v !== '' && !isNaN(Number(v)))
                  .reduce((sum, v) => sum + (Number(v) / maxScore) * 100, 0)
                / filledCount
              )}%`}
            />
            <PreviewStat label="Out of" value={maxScore} />
          </div>

          <div style={{ maxHeight: 380, overflowY: 'auto', border: '1px solid var(--gray-200)', borderRadius: 8 }}>
            <table className="tbl">
              <thead style={{ position: 'sticky', top: 0, background: 'var(--gray-50)' }}>
                <tr><th>Student</th><th>Score</th><th>%</th><th>Grade</th></tr>
              </thead>
              <tbody>
                {Object.entries(scores)
                  .filter(([, v]) => v !== '' && !isNaN(Number(v)))
                  .map(([uid, v]) => {
                    const student = roster.find(s => s.uid === uid);
                    const percentage = Math.round((Number(v) / maxScore) * 100);
                    const grade = computeGrade(percentage);
                    return (
                      <tr key={uid}>
                        <td>
                          <div className="row">
                            <Avatar name={student?.fullName || '—'} />
                            {student?.fullName || '—'}
                          </div>
                        </td>
                        <td className="mono"><b>{v}/{maxScore}</b></td>
                        <td>{percentage}%</td>
                        <td>
                          <span style={{
                            display: 'inline-block',
                            padding: '2px 10px',
                            borderRadius: 999,
                            background: gradeColor(grade),
                            color: '#fff',
                            fontWeight: 800,
                            fontSize: 12,
                          }}>
                            {grade}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  );
}

function PreviewStat({ label, value }) {
  return (
    <div style={{
      padding: '12px 14px',
      background: 'var(--gray-50)',
      borderRadius: 8,
      border: '1px solid var(--gray-200)',
      textAlign: 'center',
    }}>
      <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--gray-500)', fontWeight: 700 }}>
        {label}
      </div>
      <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--navy-800)', marginTop: 2 }}>
        {value}
      </div>
    </div>
  );
}