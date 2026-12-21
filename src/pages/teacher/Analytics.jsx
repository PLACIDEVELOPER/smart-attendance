import { useMemo } from 'react';
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend
} from 'recharts';
import { useAuth } from '../../context/AuthContext.jsx';
import { useDB } from '../../context/DBContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, Stat, Empty, Avatar } from '../../components/ui.jsx';
import { teacherNav } from './_nav.js';
import { pct } from '../../utils/format.js';

const COLORS = ['#16a34a', '#dc2626', '#ea8a04'];

export default function Analytics() {
  const ctx = useDB();
  const { session } = useAuth();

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

  const myClassIds = useMemo(
    () => new Set(myClasses.map(c => c.id)),
    [myClasses]
  );

  const allRecords = Object.values(ctx.get('attendanceRecords') || {});
  const all = useMemo(
    () => allRecords.filter(r => myClassIds.has(r.classId)),
    [allRecords, myClassIds]
  );

  const students = ctx.get('students') || {};

  /* ═══════════════════════════════════════════════════════
     ANALYTICS COMPUTATION
     ═══════════════════════════════════════════════════════ */
  const { daily, weekly, monthly, totals, perStudent } = useMemo(() => {
    /* Daily aggregation */
    const byDate = {};
    all.forEach(r => {
      byDate[r.date] = byDate[r.date] || { date: r.date, present: 0, failed: 0 };
      if (r.verificationStatus === 'verified') byDate[r.date].present++;
      else byDate[r.date].failed++;
    });
    const daily = Object.values(byDate)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14)
      .map(d => ({
        ...d,
        label: new Date(d.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
      }));

    /* Weekly aggregation */
    const byWeek = {};
    all.forEach(r => {
      const d = new Date(r.date);
      const key = `${d.getFullYear()}-W${String(Math.ceil(d.getDate() / 7)).padStart(2, '0')}`;
      byWeek[key] = byWeek[key] || { week: key, present: 0, failed: 0 };
      if (r.verificationStatus === 'verified') byWeek[key].present++;
      else byWeek[key].failed++;
    });
    const weekly = Object.values(byWeek).sort((a, b) => a.week.localeCompare(b.week));

    /* Monthly aggregation */
    const byMonth = {};
    all.forEach(r => {
      const k = r.date.slice(0, 7);
      byMonth[k] = byMonth[k] || { month: k, present: 0, failed: 0 };
      if (r.verificationStatus === 'verified') byMonth[k].present++;
      else byMonth[k].failed++;
    });
    const monthly = Object.values(byMonth).sort((a, b) => a.month.localeCompare(b.month));

    /* Totals */
    const present = all.filter(r => r.verificationStatus === 'verified').length;
    const failed = all.filter(r => r.verificationStatus === 'rejected').length;
    const totals = { present, failed, total: all.length, rate: pct(present, all.length || 1) };

    /* Per-student rates */
    const map = {};
    all.forEach(r => {
      if (!r.studentUid) return;
      map[r.studentUid] = map[r.studentUid] || {
        uid: r.studentUid,
        name: r.studentName,
        present: 0,
        total: 0,
      };
      map[r.studentUid].total++;
      if (r.verificationStatus === 'verified') map[r.studentUid].present++;
    });
    const perStudent = Object.values(map)
      .map(s => ({ ...s, rate: pct(s.present, s.total) }))
      .sort((a, b) => b.rate - a.rate);

    return { daily, weekly, monthly, totals, perStudent };
  }, [all]);

  const pieData = [
    { name: 'Present', value: totals.present },
    { name: 'Rejected', value: totals.failed },
  ];

  return (
    <AppLayout
      title="Attendance Analytics"
      subtitle="Trends, percentages and student-level insight"
      nav={teacherNav}
    >
      {/* ── Stats ─────────────────────────────────────────── */}
      <div className="grid grid-4">
        <Stat label="Total records" value={totals.total} tone="navy" icon="📋" />
        <Stat label="Verified" value={totals.present} tone="green" icon="✅" />
        <Stat label="Rejected" value={totals.failed} tone="red" icon="⛔" />
        <Stat label="Attendance rate" value={`${totals.rate}%`} tone="blue" icon="📈" />
      </div>

      {/* ── No data state ─────────────────────────────────── */}
      {all.length === 0 && (
        <Card className="mt-3">
          <Empty
            emoji="📊"
            title="No attendance data yet"
            hint={myClasses.length === 0
              ? 'Create a class and activate attendance to start collecting analytics.'
              : 'Activate attendance in your classes — data will appear here automatically.'}
          />
        </Card>
      )}

      {/* ── Daily + Weekly ────────────────────────────────── */}
      {all.length > 0 && (
        <>
          <div className="grid grid-2 mt-3">
            <Card title="Daily attendance" subtitle="Last 14 days">
              <ResponsiveContainer width="100%" height={240}>
                <LineChart data={daily}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="label" fontSize={11} />
                  <YAxis fontSize={11} allowDecimals={false} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line type="monotone" dataKey="present" stroke="#16a34a" strokeWidth={2} name="Present" />
                  <Line type="monotone" dataKey="failed" stroke="#dc2626" strokeWidth={2} name="Rejected" />
                </LineChart>
              </ResponsiveContainer>
            </Card>

            <Card title="Weekly attendance" subtitle="Grouped by week number">
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={weekly}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="week" fontSize={11} />
                  <YAxis fontSize={11} allowDecimals={false} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="present" fill="#2563eb" name="Present" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="failed" fill="#ea8a04" name="Rejected" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </Card>
          </div>

          <div className="grid grid-2 mt-3">
            <Card title="Monthly overview">
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={monthly}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="month" fontSize={11} />
                  <YAxis fontSize={11} allowDecimals={false} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="present" fill="#16a34a" name="Present" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="failed" fill="#dc2626" name="Rejected" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </Card>

            <Card title="Present vs rejected">
              <ResponsiveContainer width="100%" height={240}>
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={60}
                    outerRadius={90}
                    paddingAngle={3}
                  >
                    {pieData.map((_, i) => <Cell key={i} fill={COLORS[i]} />)}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </Card>
          </div>

          <Card
            className="mt-3"
            title="Student attendance rates"
            subtitle="Highest to lowest"
            flush
          >
            <div className="table-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Present</th>
                    <th>Total records</th>
                    <th>Attendance</th>
                  </tr>
                </thead>
                <tbody>
                  {perStudent.length === 0 && (
                    <tr><td colSpan="4"><Empty emoji="📊" title="No data yet" /></td></tr>
                  )}
                  {perStudent.map(s => (
                    <tr key={s.uid}>
                      <td>
                        <div className="row">
                          <Avatar name={s.name} />
                          {s.name}
                        </div>
                      </td>
                      <td>{s.present}</td>
                      <td>{s.total}</td>
                      <td style={{ minWidth: 200 }}>
                        <div className="row" style={{ gap: 10 }}>
                          <div className="progress" style={{ flex: 1 }}>
                            <span
                              style={{
                                width: `${s.rate}%`,
                                background:
                                  s.rate >= 75 ? 'var(--green)'
                                  : s.rate >= 50 ? 'var(--orange)'
                                  : 'var(--red)',
                              }}
                            />
                          </div>
                          <b style={{ minWidth: 40, textAlign: 'right' }}>{s.rate}%</b>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </AppLayout>
  );
}