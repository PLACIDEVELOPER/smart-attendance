import { useMemo, useState } from 'react';
import { db } from '../../services/db.js';
import { useDB } from '../../context/DBContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, StatusBadge, Empty, Avatar, Modal } from '../../components/ui.jsx';
import { teacherNav } from './_nav.js';
import { useToast } from '../../context/ToastContext.jsx';
import {
  pushNotification,
  notifyApprovalStudent,
} from '../../services/notifications.js';

export default function StudentsPage() {
  const ctx = useDB();
  const { session } = useAuth();
  const toast = useToast();

  const [filter, setFilter]   = useState('all');
  const [query, setQuery]     = useState('');
  const [view, setView]       = useState(null);
  const [busyUid, setBusyUid] = useState(null);

  const isAdmin = session?.role === 'superadmin';

  /* ═══════════════════════════════════════════════════════
     RAW DATA
     ═══════════════════════════════════════════════════════ */
  const allClasses = ctx.get('classes') || {};
  const members    = ctx.get('classMembers') || {};
  const students   = ctx.get('students') || {};

  /* ═══════════════════════════════════════════════════════
     MY CLASSES — tolerant of UID migration
     Priority: uid → email → name → adopt orphan
     ═══════════════════════════════════════════════════════ */
  const myEmail = (session?.email || '').toLowerCase().trim();
  const myName  = (session?.name  || '').trim();

  const myClasses = useMemo(() => {
    return Object.values(allClasses).filter(c => {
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

  /* ═══════════════════════════════════════════════════════
     VISIBLE ROSTER — merges BOTH sources
     ═══════════════════════════════════════════════════════ */
  const visible = useMemo(() => {
    const map = new Map();

    /* 1. From students.classIds */
    Object.values(students).forEach(s => {
      if (Object.keys(s.classIds || {}).some(cid => myClassIds.has(cid))) {
        map.set(s.uid, s);
      }
    });

    /* 2. From classMembers — catches legacy entries */
    myClasses.forEach(cls => {
      const mems = members[cls.id] || {};
      Object.keys(mems).forEach(uid => {
        if (map.has(uid)) return;
        if (students[uid]) map.set(uid, students[uid]);
      });
    });

    /* 3. Filter by status + query */
    return Array.from(map.values()).filter(s => {
      if (filter !== 'all' && s.status !== filter) return false;
      if (query) {
        const q = query.toLowerCase();
        return (s.fullName || '').toLowerCase().includes(q)
            || (s.studentId || '').toLowerCase().includes(q)
            || (s.email || '').toLowerCase().includes(q)
            || (s.rfidUid || '').toLowerCase().includes(q);
      }
      return true;
    });
  }, [students, members, filter, query, myClasses, myClassIds]);

  /* ═══════════════════════════════════════════════════════
     APPROVE / REJECT
     - 'active'   → status + classMembers writes + APPROVAL EMAIL
     - 'rejected' → status + classMembers writes + in-app only
     ═══════════════════════════════════════════════════════ */
  const setStatus = async (s, status) => {
    setBusyUid(s.uid);
    try {
      /* 1. Update the student node */
      await db.set(`students/${s.uid}/status`, status);

      /* 2. Update (or heal) classMembers in every class this student belongs to */
      const classIds = Object.keys(s.classIds || {});
      for (const cid of classIds) {
        const existing = db.get(`classMembers/${cid}/${s.uid}`);
        if (existing) {
          await db.set(`classMembers/${cid}/${s.uid}/status`, status);
        } else {
          /* Heal: write the full member record so the roster isn't missing this student */
          await db.set(`classMembers/${cid}/${s.uid}`, {
            studentUid: s.uid,
            studentName: s.fullName,
            studentId: s.studentId,
            email: s.email,
            rfidUid: s.rfidUid,
            status,
            joinedAt: new Date().toISOString(),
          });
        }
      }

      /* 3. Notify the student */
      if (status === 'active') {
        /* Collect class names for the approval email */
        const classNames = classIds
          .map(cid => myClasses.find(c => c.id === cid)?.name)
          .filter(Boolean);
        const className = classNames.length > 0
          ? classNames.join(' · ')
          : 'your class';

        try {
          console.log('[Students] sending approval email to', s.email);
          await notifyApprovalStudent({
            student: {
              uid: s.uid,
              email: s.email,
              fullName: s.fullName,
            },
            className,
          });
          console.log('[Students] ✓ approval email dispatched');
        } catch (e) {
          console.warn('[Students] approval email failed:', e.message);
        }
      } else {
        /* Reject / suspend → in-app notification only */
        try {
          await pushNotification({
            toUid: s.uid,
            toEmail: s.email,
            title: `Registration ${status}`,
            message: status === 'rejected'
              ? `Your registration has been rejected by ${session.name}.`
              : `Your registration has been ${status} by ${session.name}.`,
            type: status === 'rejected' ? 'error' : 'info',
          });
        } catch (e) {
          console.warn('[Students] in-app notify failed:', e.message);
        }
      }

      toast(
        status === 'active' ? 'Student approved' : `Student ${status}`,
        status === 'active'
          ? 'Approval email sent.'
          : `${s.fullName} is now ${status}.`,
        status === 'active' ? 'success' : 'info'
      );
    } catch (e) {
      console.error('[Students] status update failed:', e);
      toast('Update failed', e.message, 'error');
    } finally {
      setBusyUid(null);
    }
  };

  /* ═══════════════════════════════════════════════════════
     RENDER
     ═══════════════════════════════════════════════════════ */
  return (
    <AppLayout
      title="Students"
      subtitle="Review, verify and activate student registrations"
      nav={teacherNav}
    >
      <Card flush>
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div className="row wrap" style={{ gap: 6 }}>
            {['all', 'pending', 'active', 'verified', 'rejected'].map(f => (
              <button
                key={f}
                className={`btn btn-sm ${filter === f ? 'btn-navy' : 'btn-outline'}`}
                onClick={() => setFilter(f)}
              >
                {f.charAt(0).toUpperCase() + f.slice(1)}
              </button>
            ))}
          </div>
          <input
            placeholder="Search by name, ID, email or RFID…"
            value={query}
            onChange={e => setQuery(e.target.value)}
            style={{
              padding: '8px 12px',
              border: '1px solid var(--gray-300)',
              borderRadius: 8,
              minWidth: 260,
            }}
          />
        </div>

        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Student</th>
                <th>Student ID</th>
                <th>Email</th>
                <th>Telephone</th>
                <th>RFID UID</th>
                <th>Parent</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 && (
                <tr><td colSpan="8">
                  <Empty emoji="🔍" title="No students match" />
                </td></tr>
              )}
              {visible.map(s => {
                const isBusy = busyUid === s.uid;
                return (
                  <tr key={s.uid}>
                    <td>
                      <div className="row">
                        <Avatar name={s.fullName} />
                        <b>{s.fullName}</b>
                      </div>
                    </td>
                    <td className="mono">{s.studentId}</td>
                    <td className="small">{s.email}</td>
                    <td className="small">{s.phone}</td>
                    <td className="mono small">{s.rfidUid}</td>
                    <td className="small">
                      <div>{s.parentName || '—'}</div>
                      <div className="muted">{s.parentPhone || '—'}</div>
                    </td>
                    <td><StatusBadge status={s.status} /></td>
                    <td>
                      <div className="row" style={{ gap: 6 }}>
                        <button
                          className="btn btn-outline btn-sm"
                          onClick={() => setView(s)}
                          disabled={isBusy}
                        >
                          View
                        </button>
                        {s.status !== 'active' && (
                          <button
                            className="btn btn-success btn-sm"
                            onClick={() => setStatus(s, 'active')}
                            disabled={isBusy}
                          >
                            {isBusy ? '…' : 'Activate'}
                          </button>
                        )}
                        {s.status === 'pending' && (
                          <button
                            className="btn btn-danger btn-sm"
                            onClick={() => setStatus(s, 'rejected')}
                            disabled={isBusy}
                          >
                            Reject
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {view && (
        <Modal
          title={view.fullName}
          onClose={() => setView(null)}
          footer={<button className="btn btn-outline" onClick={() => setView(null)}>Close</button>}
        >
          <div className="grid grid-2" style={{ gap: 10 }}>
            {[
              ['Student ID', view.studentId],
              ['Email', view.email],
              ['Telephone', view.phone],
              ['Gender', view.gender || '—'],
              ['Program', view.program || '—'],
              ['Year of study', view.yearOfStudy || '—'],
              ['RFID UID', view.rfidUid],
              ['Status', view.status],
              ['Parent name', view.parentName || '—'],
              ['Parent phone', view.parentPhone || '—'],
              ['Parent email', view.parentEmail || '—'],
              ['Registered',
                view.createdAt ? new Date(view.createdAt).toLocaleString() : '—'],
            ].map(([k, v]) => (
              <div key={k} className="field">
                <label>{k}</label>
                <div style={{
                  padding: '8px 12px',
                  background: 'var(--gray-50)',
                  borderRadius: 8,
                  fontSize: 13.5,
                }}>
                  {v}
                </div>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </AppLayout>
  );
}