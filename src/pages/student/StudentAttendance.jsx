import { db } from '../../services/db.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useDB } from '../../context/DBContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, Stat, StatusBadge, Empty } from '../../components/ui.jsx';
import { studentNav } from './_nav.js';
import { pct } from '../../utils/format.js';

export default function StudentAttendance() {
  useDB();
  const { session } = useAuth();
  const records = Object.values(db.get('attendanceRecords') || {})
    .filter(r => r.studentUid === session.uid)
    .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
  const verified = records.filter(r => r.verificationStatus === 'verified').length;
  const rejected = records.filter(r => r.verificationStatus === 'rejected').length;

  return (
    <AppLayout title="My attendance" subtitle="Complete history of your attendance records" nav={studentNav}>
      <div className="grid grid-4">
        <Stat label="Total records" value={records.length} tone="navy" icon="📋" />
        <Stat label="Present" value={verified} tone="green" icon="✅" />
        <Stat label="Rejected" value={rejected} tone="red" icon="⛔" />
        <Stat label="Attendance rate" value={`${pct(verified, records.length || 1)}%`} tone="blue" icon="📈" />
      </div>

      <Card className="mt-3" title="History" flush>
        <div className="table-wrap">
          <table className="tbl">
            <thead><tr><th>Attendance ID</th><th>Course</th><th>Date</th><th>Time</th><th>RFID</th><th>Method</th><th>Status</th></tr></thead>
            <tbody>
              {records.length === 0 && <tr><td colSpan="7"><Empty emoji="📋" title="No attendance records yet" /></td></tr>}
              {records.map(r => (
                <tr key={r.id}>
                  <td className="mono small">{r.id}</td>
                  <td>{r.course}</td>
                  <td>{r.date}</td>
                  <td>{r.time}</td>
                  <td className="mono small">{r.rfidUid}</td>
                  <td className="small">{r.verificationMethod}</td>
                  <td><StatusBadge status={r.verificationStatus} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </AppLayout>
  );
}