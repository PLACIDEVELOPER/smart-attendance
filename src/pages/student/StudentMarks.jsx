import { useMemo } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useDB } from '../../context/DBContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, Stat, Empty, StatusBadge } from '../../components/ui.jsx';
import { studentNav } from './_nav.js';
import {
  getAssessmentsForStudent, classAverage, gradeColor,
} from '../../services/marks.js';
import {
  GraduationCap, BookOpen, Award, TrendingUp, Calendar,
} from 'lucide-react';

export default function StudentMarks() {
  const ctx = useDB();
  const { session } = useAuth();

  const assessments = useMemo(
    () => getAssessmentsForStudent(session.uid),
    [session.uid, ctx.get('assessments')] // eslint-disable-line
  );

  const me = ctx.get(`students/${session.uid}`) || {};

  /* Aggregate stats */
  const stats = useMemo(() => {
    if (assessments.length === 0) {
      return { count: 0, avg: 0, best: 0, bestGrade: '—' };
    }
    const percentages = assessments.map(a => a.results[session.uid].percentage);
    const avg = Math.round(percentages.reduce((a, b) => a + b, 0) / percentages.length);
    const best = Math.max(...percentages);
    const bestAssessment = assessments.find(a => a.results[session.uid].percentage === best);
    return {
      count: assessments.length,
      avg,
      best,
      bestGrade: bestAssessment.results[session.uid].grade,
    };
  }, [assessments, session.uid]);

  return (
    <AppLayout
      title="My marks"
      subtitle="Results from all your published assessments"
      nav={studentNav}
    >
      <div className="grid grid-4">
        <Stat label="Assessments" value={stats.count} tone="navy" icon="📝" />
        <Stat
          label="Overall average"
          value={`${stats.avg}%`}
          tone={stats.avg >= 75 ? 'green' : stats.avg >= 50 ? 'blue' : 'orange'}
          icon="📈"
        />
        <Stat
          label="Best result"
          value={`${stats.best}%`}
          tone="green"
          icon="🏆"
        />
        <Stat
          label="Best grade"
          value={stats.bestGrade}
          tone="green"
          icon="🎖️"
        />
      </div>

      {assessments.length === 0 ? (
        <Card className="mt-3">
          <Empty
            emoji="📝"
            title="No marks published yet"
            hint="When your teacher publishes CAT or exam results, they'll appear here."
          />
        </Card>
      ) : (
        <Card className="mt-3" title="All results" flush>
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
                  <th>Class avg</th>
                  <th>Grade</th>
                </tr>
              </thead>
              <tbody>
                {assessments.map(a => {
                  const myResult = a.results[session.uid];
                  const clsAvg = classAverage(a);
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
                        <b>{myResult.score}</b>
                        <span className="muted">/{a.maxScore}</span>
                      </td>
                      <td>
                        <b style={{
                          color: myResult.percentage >= 75 ? 'var(--green)'
                                : myResult.percentage >= 50 ? 'var(--blue)' : 'var(--red)',
                        }}>
                          {myResult.percentage}%
                        </b>
                      </td>
                      <td className="small muted">{clsAvg}%</td>
                      <td>
                        <span style={{
                          display: 'inline-block',
                          padding: '3px 12px',
                          borderRadius: 999,
                          background: gradeColor(myResult.grade),
                          color: '#fff',
                          fontWeight: 800,
                          fontSize: 12,
                        }}>
                          {myResult.grade}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </AppLayout>
  );
}