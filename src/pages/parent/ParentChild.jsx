import { useParams, Link } from 'react-router-dom';
import { db } from '../../services/db.js';
import { useDB } from '../../context/DBContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, Stat, StatusBadge, Empty, Avatar } from '../../components/ui.jsx';
import { parentNav } from './_nav.js';
import { todayISO, pct } from '../../utils/format.js';
import { getAssessmentsForStudent, gradeColor, computeGrade } from '../../services/marks.js';
import {
  ClipboardList, TrendingUp, CheckCircle2, XCircle, Clock,
  GraduationCap, Award, BookOpen, Calendar,
} from 'lucide-react';

export default function ParentChild() {
  useDB();
  const { id } = useParams();
  const student = db.get(`students/${id}`);
  const records = Object.values(db.get('attendanceRecords') || {})
    .filter(r => r.studentUid === id)
    .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));

  const verified = records.filter(r => r.verificationStatus === 'verified').length;
  const today = todayISO();
  const todayRec = records.find(r => r.date === today && r.verificationStatus === 'verified');

  /* Marks */
  const assessments = student ? getAssessmentsForStudent(id) : [];

  const marksStats = (() => {
    if (assessments.length === 0) {
      return { count: 0, avg: 0, best: 0, bestGrade: '—' };
    }
    const percentages = assessments.map(a => a.results[id].percentage);
    const avg = Math.round(percentages.reduce((a, b) => a + b, 0) / percentages.length);
    const best = Math.max(...percentages);
    const bestA = assessments.find(a => a.results[id].percentage === best);
    return {
      count: assessments.length,
      avg,
      best,
      bestGrade: bestA.results[id].grade,
    };
  })();

  if (!student) {
    return (
      <AppLayout title="Student not found" nav={parentNav}>
        <Empty title="Unknown student" />
      </AppLayout>
    );
  }

  return (
    <AppLayout
      title={student.fullName}
      subtitle={`${student.studentId} · ${student.program}`}
      nav={parentNav}
    >
      <div className="row mb-3">
        <Link to="/parent" className="btn btn-ghost btn-sm">← Back to dashboard</Link>
      </div>

      {/* ── Attendance stats ─────────────────────────────── */}
      <div className="grid grid-4">
        <Stat
          label="Attendance rate"
          value={`${pct(verified, records.length || 1)}%`}
          tone={pct(verified, records.length || 1) >= 75 ? 'green' : 'orange'}
        />
        <Stat label="Present records" value={verified} tone="green" />
        <Stat label="Missed records" value={records.length - verified} tone="red" />
        <Stat
          label="Today"
          value={todayRec ? 'Present' : 'Not recorded'}
          tone={todayRec ? 'green' : 'orange'}
        />
      </div>

      {/* ── Attendance history ───────────────────────────── */}
      <Card className="mt-3" title="Attendance history" flush>
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Course</th>
                <th>Date</th>
                <th>Time</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {records.length === 0 && (
                <tr><td colSpan="4"><Empty emoji="📋" title="No records" /></td></tr>
              )}
              {records.map(r => (
                <tr key={r.id}>
                  <td>{r.course}</td>
                  <td>{r.date}</td>
                  <td>{r.time}</td>
                  <td><StatusBadge status={r.verificationStatus} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* ═══════════════════════════════════════════════════
          MARKS — parent view of child's academic results
          ═══════════════════════════════════════════════════ */}
      {assessments.length > 0 && (
        <>
          {/* Marks stats */}
          <div className="grid grid-4 mt-3">
            <Stat
              label="Assessments"
              value={marksStats.count}
              tone="navy"
              icon="📝"
            />
            <Stat
              label="Overall average"
              value={`${marksStats.avg}%`}
              tone={marksStats.avg >= 75 ? 'green' : marksStats.avg >= 50 ? 'blue' : 'orange'}
              icon="📈"
            />
            <Stat
              label="Best result"
              value={`${marksStats.best}%`}
              tone="green"
              icon="🏆"
            />
            <Stat
              label="Best grade"
              value={marksStats.bestGrade}
              tone="green"
              icon="🎖️"
            />
          </div>

          {/* Marks table */}
          <Card
            className="mt-3"
            title="Marks"
            subtitle={`${assessments.length} assessment${assessments.length !== 1 ? 's' : ''} published`}
            flush
          >
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Assessment</th>
                    <th>Course</th>
                    <th>Term</th>
                    <th>Score</th>
                    <th>Percentage</th>
                    <th>Grade</th>
                  </tr>
                </thead>
                <tbody>
                  {assessments.map(a => {
                    const r = a.results[id];
                    return (
                      <tr key={a.id}>
                        <td className="small muted">
                          {new Date(a.publishedAt).toLocaleDateString()}
                        </td>
                        <td>
                          <b>{a.title}</b>
                          <div className="small muted">{a.examType}</div>
                        </td>
                        <td className="small">
                          {a.courseName}
                          <div className="mono small muted">{a.courseCode}</div>
                        </td>
                        <td className="small">{a.term}</td>
                        <td className="mono">
                          <b>{r.score}</b>
                          <span className="muted">/{a.maxScore}</span>
                        </td>
                        <td>
                          <b style={{
                            color: r.percentage >= 75 ? 'var(--green)'
                                  : r.percentage >= 50 ? 'var(--blue)' : 'var(--red)',
                          }}>
                            {r.percentage}%
                          </b>
                        </td>
                        <td>
                          <span style={{
                            display: 'inline-block',
                            padding: '3px 12px',
                            borderRadius: 999,
                            background: gradeColor(r.grade),
                            color: '#fff',
                            fontWeight: 800,
                            fontSize: 12,
                            minWidth: 32,
                            textAlign: 'center',
                          }}>
                            {r.grade}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Grade legend — helps parents understand the scale */}
          <Card className="mt-3">
            <div className="card-body">
              <div className="small" style={{ fontWeight: 700, marginBottom: 12 }}>
                Ubusobanuro bw'amanota · Grade scale
              </div>
              <div className="grid grid-5" style={{ gap: 8 }}>
                {[
                  { grade: 'A', range: '80-100%', label: 'Byiza cyane' },
                  { grade: 'B', range: '70-79%',  label: 'Byiza' },
                  { grade: 'C', range: '60-69%',  label: 'Bihagije' },
                  { grade: 'D', range: '50-59%',  label: 'Bikenewe gukomezwa' },
                  { grade: 'F', range: '0-49%',   label: 'Biteye impungenge' },
                ].map(g => (
                  <div
                    key={g.grade}
                    style={{
                      padding: '12px 8px',
                      background: 'var(--gray-50)',
                      borderRadius: 8,
                      border: '1px solid var(--gray-200)',
                      textAlign: 'center',
                    }}
                  >
                    <div style={{
                      display: 'inline-block',
                      padding: '3px 14px',
                      borderRadius: 999,
                      background: gradeColor(g.grade),
                      color: '#fff',
                      fontWeight: 800,
                      fontSize: 14,
                      marginBottom: 6,
                    }}>
                      {g.grade}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--gray-600)', fontWeight: 600 }}>
                      {g.range}
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--gray-500)', marginTop: 2 }}>
                      {g.label}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </>
      )}

      {/* ── No marks yet ──────────────────────────────────── */}
      {assessments.length === 0 && (
        <Card className="mt-3">
          <Empty
            emoji="📝"
            title="No marks published yet"
            hint="When the teacher publishes CAT or exam results, they will appear here."
          />
        </Card>
      )}
    </AppLayout>
  );
}