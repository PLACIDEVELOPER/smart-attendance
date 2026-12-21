import AppLayout from '../../components/AppLayout.jsx';
import { Card } from '../../components/ui.jsx';
import { teacherNav } from './_nav.js';
import { db } from '../../services/db.js';
import { useToast } from '../../context/ToastContext.jsx';

export default function Settings() {
  const toast = useToast();
  const reset = () => {
    if (!confirm('Reset all demo data? This will clear every record and reload the seed.')) return;
    db.reset();
    localStorage.removeItem('unitrack_session');
    toast('Data reset', 'Reloading…', 'warn');
    setTimeout(() => window.location.reload(), 800);
  };

  return (
    <AppLayout title="Settings" subtitle="System preferences and demo controls" nav={teacherNav}>
      <div className="grid grid-2">
        <Card title="Verification rules" subtitle="Enforced by the system">
          <ul className="small" style={{ lineHeight: 2, paddingLeft: 18 }}>
            <li>Attendance requires an <b>active</b> teacher session</li>
            <li>A single RFID UID cannot be used by two students</li>
            <li>One student cannot hold more than one active account</li>
            <li>QR verification tokens expire after <b>2 minutes</b></li>
            <li>Closed sessions reject all new attendance</li>
            <li>Student identity must match the RFID-registered record</li>
          </ul>
        </Card>

        <Card title="Notification channels">
          <div className="small" style={{ lineHeight: 2.1 }}>
            <div>🔔 In-app notifications — <b>enabled</b></div>
            <div>✉️ Email delivery — <b>simulated</b> (plug in SendGrid later)</div>
            <div>📱 SMS delivery — <b>simulated</b> (plug in Twilio later)</div>
            <div>🔐 Parent notifications contain no authentication data</div>
          </div>
        </Card>

        <Card title="Hardware bridge" subtitle="Decoupled from the UI">
          <div className="small" style={{ lineHeight: 2 }}>
            <div>Current: <b>In-app RFID simulator</b></div>
            <div>Next: <b>ESP32 + MFRC522 via Wi-Fi</b></div>
          </div>
          <pre className="mono mt-2" style={{
            background: 'var(--gray-50)', padding: 12, borderRadius: 8,
            fontSize: 11.5, overflowX: 'auto', border: '1px solid var(--gray-200)'
          }}>{`{
  "rfidUid": "A4:B2:C9:21",
  "deviceId": "CLASSROOM_01",
  "timestamp": "2026-10-08T08:14:23"
}`}</pre>
        </Card>

        <Card title="Danger zone" subtitle="Destructive actions">
          <p className="small muted">Reset the local database to its original seeded state.</p>
          <button className="btn btn-danger mt-3" onClick={reset}>Reset demo data</button>
        </Card>
      </div>
    </AppLayout>
  );
}