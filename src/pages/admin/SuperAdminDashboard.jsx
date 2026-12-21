import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ref, update, remove, get } from 'firebase/database';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  Shield, School, GraduationCap, Radio, ClipboardList,
  FileDown, FileText, Trash2,
} from 'lucide-react';
import { rtdb } from '../../services/firebase.js';
import { useDB } from '../../context/DBContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, Stat, StatusBadge, Empty, Avatar, Modal } from '../../components/ui.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { downloadCSV } from '../../utils/format.js';
import ClassOverviewModal from '../../components/admin/ClassOverviewModal.jsx';

export const adminNav = [
  { label: 'Overview', items: [
    { to: '/admin', label: 'Super Admin', icon: Shield, end: true },
  ]},
  { label: 'Manage', items: [
    { to: '/admin?tab=classes',  label: 'All Classes',  icon: School },
    { to: '/admin?tab=students', label: 'All Students', icon: GraduationCap },
    { to: '/admin?tab=sessions', label: 'All Sessions', icon: Radio },
    { to: '/admin?tab=records',  label: 'All Records',  icon: ClipboardList },
  ]},
];

const asRows = (obj) =>
  obj && typeof obj === 'object'
    ? Object.entries(obj).map(([key, val]) => ({ __key: key, ...(val || {}) }))
    : [];

const filterRows = (rows, fields, query) => {
  if (!query.trim()) return rows;
  const q = query.toLowerCase();
  return rows.filter(r =>
    fields.some(f => String(r[f] || '').toLowerCase().includes(q))
  );
};

export default function SuperAdminDashboard() {
  const ctx = useDB();
  const { session } = useAuth();
  const toast = useToast();

  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') || 'users');
  const [query, setQuery] = useState('');
  const [busyKey, setBusyKey] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [viewingClass, setViewingClass] = useState(null);

  useEffect(() => {
    setTab(params.get('tab') || 'users');
  }, [params]);

  const changeTab = (id) => {
    setTab(id);
    setParams({ tab: id });
  };

  /* Live RTDB data */
  const users    = asRows(ctx.get('users'));
  const teachers = asRows(ctx.get('teachers'));
  const students = asRows(ctx.get('students'));
  const parents  = asRows(ctx.get('parents'));
  const classes  = asRows(ctx.get('classes'));
  const sessions = asRows(ctx.get('attendanceSessions'));
  const records  = asRows(ctx.get('attendanceRecords'));

  /* Class summaries */
  const classesWithSummary = classes.map(c => {
    const classKey = c.id || c.__key;
    const teacher = teachers.find(t => (t.uid || t.__key) === c.teacherId);
    const classStudents = students.filter(s => s.classIds?.[classKey]);
    const classSessions = sessions.filter(s => s.classId === classKey);
    const classRecords  = records.filter(r => r.classId === classKey);
    const verified      = classRecords.filter(r => r.verificationStatus === 'verified').length;
    return {
      ...c,
      id: classKey,
      __key: c.__key,
      teacherName:   teacher?.fullName || c.teacherName || '—',
      teacherEmail:  teacher?.email || '—',
      studentCount:  classStudents.length,
      sessionCount:  classSessions.length,
      recordCount:   classRecords.length,
      verifiedCount: verified,
    };
  });

  /* Session summaries */
  const sessionsWithSummary = sessions.map(s => {
    const sessionKey = s.id || s.__key;
    const sessionRecords = records.filter(r => r.sessionId === sessionKey);
    const verified = sessionRecords.filter(r => r.verificationStatus === 'verified').length;
    const rejected = sessionRecords.filter(r => r.verificationStatus === 'rejected').length;
    return {
      ...s,
      id: sessionKey,
      __key: s.__key,
      recordCount:   sessionRecords.length,
      verifiedCount: verified,
      rejectedCount: rejected,
    };
  });

  /* Filtered per tab */
  const filtered = {
    users:    filterRows(users,             ['name', 'email', 'uid', 'role'],             query),
    teachers: filterRows(teachers,          ['fullName', 'email', 'uid', 'department'],   query),
    students: filterRows(students,          ['fullName', 'email', 'studentId', 'rfidUid'], query),
    parents:  filterRows(parents,           ['fullName', 'email', 'uid'],                 query),
    classes:  filterRows(classesWithSummary,  ['name', 'courseCode', 'teacherName'],      query),
    sessions: filterRows(sessionsWithSummary, ['course', 'className', 'date'],            query),
    records:  filterRows(records,           ['studentName', 'studentId', 'course', 'rfidUid'], query),
  };

  /* ═══════════════════════════════════════════════════
     ROLE & CASCADE DELETE ACTIONS
     ═══════════════════════════════════════════════════ */
  const changeRole = async (uid, role) => {
    try {
      await update(ref(rtdb, `users/${uid}`), { role, updatedAt: new Date().toISOString() });
      toast('Role updated', `${uid} is now ${role}.`, 'success');
    } catch (e) {
      toast('Update failed', e.message, 'error');
    }
  };

  const deleteUserCascade = async (uid, label) => {
    if (!uid) return;
    if (!confirm(
      `Delete "${label}"?\n\n` +
      `This removes their profile, class memberships, and related records from Realtime Database ` +
      `so teachers and students see the change immediately. ` +
      `(Firebase Auth accounts must still be removed separately in the Firebase Console.)`
    )) return;

    setBusyKey(uid);
    try {
      const updates = {
        [`users/${uid}`]: null,
        [`teachers/${uid}`]: null,
        [`students/${uid}`]: null,
        [`parents/${uid}`]: null,
      };

      /* Clean classMembers & student/parent cross-links */
      const [membersSnap, studentsSnap, parentsSnap, recordsSnap, tokensSnap] = await Promise.all([
        get(ref(rtdb, 'classMembers')),
        get(ref(rtdb, 'students')),
        get(ref(rtdb, 'parents')),
        get(ref(rtdb, 'attendanceRecords')),
        get(ref(rtdb, 'verificationTokens')),
      ]);

      if (membersSnap.exists()) {
        Object.keys(membersSnap.val()).forEach(classId => {
          updates[`classMembers/${classId}/${uid}`] = null;
        });
      }

      if (studentsSnap.exists()) {
        Object.entries(studentsSnap.val()).forEach(([sUid, sVal]) => {
          if (sVal?.parentUid === uid) {
            updates[`students/${sUid}/parentUid`] = null;
          }
        });
      }

      if (parentsSnap.exists()) {
        Object.entries(parentsSnap.val()).forEach(([pUid, pVal]) => {
          if (pVal?.childIds?.[uid]) {
            updates[`parents/${pUid}/childIds/${uid}`] = null;
          }
        });
      }

      if (recordsSnap.exists()) {
        Object.entries(recordsSnap.val()).forEach(([recKey, rec]) => {
          if (rec?.studentUid === uid) {
            updates[`attendanceRecords/${recKey}`] = null;
          }
        });
      }

      if (tokensSnap.exists()) {
        Object.entries(tokensSnap.val()).forEach(([tokKey, tok]) => {
          if (tok?.studentUid === uid) {
            updates[`verificationTokens/${tokKey}`] = null;
          }
        });
      }

      await update(ref(rtdb), updates);
      if (viewing?.uid === uid || viewing?.__key === uid) setViewing(null);
      toast('Account removed', `${label} and linked entries were removed.`, 'success');
    } catch (e) {
      toast('Delete failed', e.message, 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const deleteClassCascade = async (clsRow) => {
    const classId = clsRow.id || clsRow.__key;
    if (!classId) return;
    if (!confirm(
      `Delete class "${clsRow.name || classId}"?\n\n` +
      `This also deletes its roster links, sessions, verification tokens, and attendance records ` +
      `across teacher and student views.`
    )) return;

    setBusyKey(classId);
    try {
      const updates = {
        [`classes/${classId}`]: null,
        [`classMembers/${classId}`]: null,
      };

      const [studentsSnap, sessionsSnap, recordsSnap, tokensSnap] = await Promise.all([
        get(ref(rtdb, 'students')),
        get(ref(rtdb, 'attendanceSessions')),
        get(ref(rtdb, 'attendanceRecords')),
        get(ref(rtdb, 'verificationTokens')),
      ]);

      if (studentsSnap.exists()) {
        Object.entries(studentsSnap.val()).forEach(([sUid, sVal]) => {
          if (sVal?.classIds?.[classId]) {
            updates[`students/${sUid}/classIds/${classId}`] = null;
          }
        });
      }

      if (sessionsSnap.exists()) {
        Object.entries(sessionsSnap.val()).forEach(([sKey, sVal]) => {
          if (sVal?.classId === classId || sKey === sVal?.classId) {
            updates[`attendanceSessions/${sKey}`] = null;
          }
        });
      }

      if (recordsSnap.exists()) {
        Object.entries(recordsSnap.val()).forEach(([rKey, rVal]) => {
          if (rVal?.classId === classId) {
            updates[`attendanceRecords/${rKey}`] = null;
          }
        });
      }

      if (tokensSnap.exists()) {
        Object.entries(tokensSnap.val()).forEach(([tKey, tVal]) => {
          if (tVal?.classId === classId) {
            updates[`verificationTokens/${tKey}`] = null;
          }
        });
      }

      await update(ref(rtdb), updates);
      if (viewingClass?.id === classId || viewingClass?.__key === classId) setViewingClass(null);
      toast('Class deleted', `"${clsRow.name || classId}" and related data removed.`, 'success');
    } catch (e) {
      toast('Delete failed', e.message, 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const deleteSessionCascade = async (sessRow) => {
    const sessionId = sessRow.id || sessRow.__key;
    if (!sessionId) return;
    if (!confirm(
      `Delete session "${sessRow.course || sessionId}" (${sessRow.date || 'no date'})?\n\n` +
      `This also deletes its attendance records and verification tokens.`
    )) return;

    setBusyKey(sessionId);
    try {
      const updates = {
        [`attendanceSessions/${sessionId}`]: null,
      };

      const [recordsSnap, tokensSnap] = await Promise.all([
        get(ref(rtdb, 'attendanceRecords')),
        get(ref(rtdb, 'verificationTokens')),
      ]);

      if (recordsSnap.exists()) {
        Object.entries(recordsSnap.val()).forEach(([rKey, rVal]) => {
          if (rVal?.sessionId === sessionId) {
            updates[`attendanceRecords/${rKey}`] = null;
          }
        });
      }

      if (tokensSnap.exists()) {
        Object.entries(tokensSnap.val()).forEach(([tKey, tVal]) => {
          if (tVal?.sessionId === sessionId) {
            updates[`verificationTokens/${tKey}`] = null;
          }
        });
      }

      await update(ref(rtdb), updates);
      if (viewing?.id === sessionId || viewing?.__key === sessionId) setViewing(null);
      toast('Session deleted', 'Session and its attendance records were removed.', 'success');
    } catch (e) {
      toast('Delete failed', e.message, 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const deleteRecordItem = async (recRow) => {
    const recKey = recRow.id || recRow.__key;
    if (!recKey) return;
    if (!confirm(`Delete attendance record for "${recRow.studentName || recRow.studentId || recKey}"?`)) return;

    setBusyKey(recKey);
    try {
      await remove(ref(rtdb, `attendanceRecords/${recKey}`));
      if (viewing?.id === recKey || viewing?.__key === recKey) setViewing(null);
      toast('Record deleted', 'Attendance record removed from live views.', 'success');
    } catch (e) {
      toast('Delete failed', e.message, 'error');
    } finally {
      setBusyKey(null);
    }
  };

  /* ═══════════════════════════════════════════════════
     CSV & PDF EXPORTS
     ═══════════════════════════════════════════════════ */
  const exportCSV = () => {
    const rows = filtered[tab] || [];
    if (!rows.length) {
      toast('Nothing to export', 'The current tab is empty.', 'warn');
      return;
    }
    const flat = rows.map(r => {
      const o = {};
      Object.entries(r).forEach(([k, v]) => {
        if (k === '__key') return;
        o[k] = (v && typeof v === 'object') ? JSON.stringify(v) : (v ?? '');
      });
      return o;
    });
    const headers = Object.keys(flat[0]);
    const data = [headers, ...flat.map(r => headers.map(h => r[h]))];
    downloadCSV(`unitrack_${tab}_${new Date().toISOString().slice(0, 10)}.csv`, data);
    toast('Exported CSV', `${rows.length} rows.`, 'success');
  };

  const exportPDF = () => {
    const rows = filtered[tab] || [];
    if (!rows.length) {
      toast('Nothing to export', 'The current tab is empty.', 'warn');
      return;
    }

    const COLUMNS = {
      users:    ['Name', 'Email', 'UID', 'Role'],
      teachers: ['Name', 'Email', 'Department', 'Title', 'UID'],
      students: ['Name', 'Student ID', 'Email', 'RFID UID', 'Status'],
      parents:  ['Name', 'Email', 'Phone', 'Children', 'UID'],
      classes:  ['Class', 'Code', 'Teacher', 'Students', 'Sessions', 'Reg. Code', 'Status'],
      sessions: ['Date', 'Course', 'Class', 'Start', 'End', 'Records', 'Status'],
      records:  ['Student', 'Course', 'Date', 'Time', 'RFID', 'Status'],
    };

    const MAP_ROW = {
      users:    (u) => [u.name || '—', u.email || '—', u.__key || '—', u.role || '—'],
      teachers: (t) => [t.fullName || '—', t.email || '—', t.department || '—', t.title || '—', t.__key || '—'],
      students: (s) => [s.fullName || '—', s.studentId || '—', s.email || '—', s.rfidUid || '—', s.status || '—'],
      parents:  (p) => [p.fullName || '—', p.email || '—', p.phone || '—', String(Object.keys(p.childIds || {}).length), p.__key || '—'],
      classes:  (c) => [c.name || '—', c.courseCode || '—', c.teacherName || '—', String(c.studentCount), String(c.sessionCount), c.registrationCode || '—', c.status || '—'],
      sessions: (s) => [s.date || '—', s.course || '—', s.className || '—', s.startTime || '—', s.endTime || '—', `✓ ${s.verifiedCount} / ✕ ${s.rejectedCount}`, s.status || '—'],
      records:  (r) => [r.studentName || '—', r.course || '—', r.date || '—', (r.time || '').slice(0, 8), r.rfidUid || '—', r.verificationStatus || '—'],
    };

    try {
      const doc = new jsPDF({
        orientation: tab === 'records' || tab === 'classes' ? 'landscape' : 'portrait',
        unit: 'mm',
        format: 'a4',
      });
      const pageWidth  = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const today = new Date();

      doc.setFillColor(15, 37, 71);
      doc.rect(0, 0, pageWidth, 26, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(16);
      doc.setFont('helvetica', 'bold');
      doc.text('ISHURIbox', 14, 11);
      doc.setFontSize(8.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(180, 200, 230);
      doc.text('Super Admin · System report', 14, 16.5);

      const TITLES = {
        users: 'Users', teachers: 'Teachers', students: 'Students',
        parents: 'Parents', classes: 'Classes', sessions: 'Sessions', records: 'Records',
      };
      doc.setFontSize(9);
      doc.setTextColor(255, 255, 255);
      doc.text(TITLES[tab] || 'Report', pageWidth - 14, 11, { align: 'right' });
      doc.setFontSize(8);
      doc.setTextColor(180, 200, 230);
      doc.text(
        `Generated: ${today.toLocaleDateString()} ${today.toLocaleTimeString()}`,
        pageWidth - 14, 16.5, { align: 'right' }
      );

      const filterParts = [];
      if (query) filterParts.push(`Search: "${query}"`);
      filterParts.push(`${rows.length} row${rows.length !== 1 ? 's' : ''}`);
      doc.setFontSize(9);
      doc.setTextColor(80, 100, 130);
      doc.text(filterParts.join('  ·  '), 14, 33);

      autoTable(doc, {
        startY: 37,
        head: [COLUMNS[tab]],
        body: rows.map(MAP_ROW[tab]),
        theme: 'grid',
        styles: {
          fontSize: 8, cellPadding: 2.5, overflow: 'linebreak',
          lineColor: [226, 232, 240], lineWidth: 0.15,
        },
        headStyles: {
          fillColor: [15, 37, 71],
          textColor: [255, 255, 255],
          fontStyle: 'bold', fontSize: 8.5,
        },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        didParseCell: (data) => {
          if (data.section !== 'body') return;
          const head = data.table.head[0][data.column.index];
          const val = String(data.cell.raw || '').toLowerCase();
          if (head === 'Status' || head === 'Role') {
            if (val === 'active' || val === 'verified' || val === 'teacher') {
              data.cell.styles.textColor = [22, 163, 74];
              data.cell.styles.fontStyle = 'bold';
            } else if (val === 'rejected' || val === 'superadmin') {
              data.cell.styles.textColor = [220, 38, 38];
              data.cell.styles.fontStyle = 'bold';
            } else if (val === 'pending' || val === 'paused' || val === 'student') {
              data.cell.styles.textColor = [234, 138, 4];
              data.cell.styles.fontStyle = 'bold';
            } else if (val === 'parent') {
              data.cell.styles.textColor = [37, 99, 235];
              data.cell.styles.fontStyle = 'bold';
            }
          }
        },
        didDrawPage: () => {
          const pageNum = doc.internal.getNumberOfPages();
          const footerY = pageHeight - 8;
          doc.setDrawColor(226, 232, 240);
          doc.setLineWidth(0.2);
          doc.line(14, footerY - 4, pageWidth - 14, footerY - 4);
          doc.setFontSize(7.5);
          doc.setTextColor(120, 130, 150);
          doc.text(`${rows.length} ${tab}  ·  Generated ${today.toLocaleString()}`, 14, footerY);
          doc.text(`Page ${pageNum}`, pageWidth - 14, footerY, { align: 'right' });
        },
      });

      doc.save(`unitrack_${tab}_${today.toISOString().slice(0, 10)}.pdf`);
      toast('Exported PDF', `${rows.length} rows.`, 'success');
    } catch (e) {
      console.error('[Admin] PDF failed:', e);
      toast('PDF failed', e.message || 'Try again.', 'error');
    }
  };

  const TABS = [
    { id: 'users',    label: 'Users',    count: users.length },
    { id: 'teachers', label: 'Teachers', count: teachers.length },
    { id: 'students', label: 'Students', count: students.length },
    { id: 'parents',  label: 'Parents',  count: parents.length },
    { id: 'classes',  label: 'Classes',  count: classes.length },
    { id: 'sessions', label: 'Sessions', count: sessions.length },
    { id: 'records',  label: 'Records',  count: records.length },
  ];

  return (
    <AppLayout
      title="Super Admin"
      subtitle="Control accounts, classes, sessions, and records across the system"
      nav={adminNav}
    >
      <div className="grid grid-5">
        <Stat label="Total users" value={users.length}    tone="navy"   icon="👥" />
        <Stat label="Teachers"    value={teachers.length} tone="blue"   icon="👩‍🏫" />
        <Stat label="Students"    value={students.length} tone="green"  icon="🎓" />
        <Stat label="Parents"     value={parents.length}  tone="orange" icon="👨‍👩‍👧" />
        <Stat label="Classes"     value={classes.length}  tone="navy"   icon="🏫" />
      </div>

      <div className="grid grid-4 mt-3">
        <Stat label="Sessions" value={sessions.length} tone="navy" />
        <Stat label="Records"  value={records.length}  tone="navy" />
        <Stat label="Verified" value={records.filter(r => r.verificationStatus === 'verified').length} tone="green" />
        <Stat label="Rejected" value={records.filter(r => r.verificationStatus === 'rejected').length} tone="red" />
      </div>

      <Card className="mt-3" title="Signed in as" subtitle="Super admin session">
        <div className="row" style={{ gap: 14 }}>
          <Avatar name={session?.name || 'Admin'} size={48} />
          <div>
            <div style={{ fontWeight: 700 }}>{session?.name || 'Super Admin'}</div>
            <div className="small muted">{session?.email}</div>
            <div className="mt-1">
              <span className="badge red"><span className="dot" />superadmin</span>
            </div>
          </div>
        </div>
      </Card>

      <Card
        className="mt-3"
        title="System control & cleanup"
        subtitle="Deletions remove linked database entries immediately for teachers, students, and parents"
        flush
        actions={
          <div className="row" style={{ gap: 8 }}>
            <input
              placeholder="Search…"
              value={query}
              onChange={e => setQuery(e.target.value)}
              style={{
                padding: '7px 12px',
                border: '1px solid var(--gray-300)',
                borderRadius: 8,
                minWidth: 220,
                fontSize: 13,
              }}
            />
            <button className="btn btn-outline btn-sm" onClick={exportCSV} style={{ gap: 6 }}>
              <FileDown size={13} /> CSV
            </button>
            <button className="btn btn-navy btn-sm" onClick={exportPDF} style={{ gap: 6 }}>
              <FileText size={13} /> PDF
            </button>
          </div>
        }
      >
        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 6,
          padding: '12px 20px',
          borderBottom: '1px solid var(--gray-200)',
          background: 'var(--gray-50)',
        }}>
          {TABS.map(t => (
            <button
              key={t.id}
              className={`btn btn-sm ${tab === t.id ? 'btn-navy' : 'btn-outline'}`}
              onClick={() => changeTab(t.id)}
            >
              {t.label}
              <span style={{
                marginLeft: 6,
                background: tab === t.id ? 'rgba(255,255,255,.25)' : 'var(--gray-200)',
                color: tab === t.id ? '#fff' : 'var(--gray-700)',
                padding: '1px 7px',
                borderRadius: 10,
                fontSize: 11,
                fontWeight: 700,
              }}>
                {t.count}
              </span>
            </button>
          ))}
        </div>

        <div className="table-wrap">
          {tab === 'users' && (
            filtered.users.length === 0
              ? <Empty emoji="👥" title="No users match" />
              : (
                <table className="tbl">
                  <thead><tr><th>Name</th><th>Email</th><th>UID</th><th>Role</th><th>Actions</th></tr></thead>
                  <tbody>
                    {filtered.users.map(u => (
                      <tr key={u.__key}>
                        <td><div className="row"><Avatar name={u.name || u.email} /><b>{u.name || '—'}</b></div></td>
                        <td className="small">{u.email || '—'}</td>
                        <td className="mono small">{u.__key}</td>
                        <td>
                          <select
                            value={u.role || 'student'}
                            onChange={e => changeRole(u.__key, e.target.value)}
                            style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid var(--gray-300)', fontSize: 12, fontWeight: 600 }}
                          >
                            <option value="teacher">teacher</option>
                            <option value="student">student</option>
                            <option value="parent">parent</option>
                            <option value="superadmin">superadmin</option>
                          </select>
                        </td>
                        <td>
                          <div className="row" style={{ gap: 6 }}>
                            <button className="btn btn-outline btn-sm" onClick={() => setViewing(u)}>View</button>
                            <button
                              className="btn btn-danger btn-sm"
                              disabled={busyKey === u.__key}
                              onClick={() => deleteUserCascade(u.__key, u.name || u.email)}
                              style={{ gap: 4 }}
                            >
                              <Trash2 size={12} /> {busyKey === u.__key ? 'Deleting…' : 'Delete'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
          )}

          {tab === 'teachers' && (
            filtered.teachers.length === 0
              ? <Empty emoji="👩‍🏫" title="No teachers yet" hint="Teachers appear here after they register." />
              : (
                <table className="tbl">
                  <thead><tr><th>Name</th><th>Email</th><th>Department</th><th>Title</th><th>UID</th><th>Actions</th></tr></thead>
                  <tbody>
                    {filtered.teachers.map(t => (
                      <tr key={t.__key}>
                        <td><div className="row"><Avatar name={t.fullName} /><b>{t.fullName || '—'}</b></div></td>
                        <td className="small">{t.email || '—'}</td>
                        <td className="small">{t.department || '—'}</td>
                        <td className="small">{t.title || '—'}</td>
                        <td className="mono small">{t.__key}</td>
                        <td>
                          <div className="row" style={{ gap: 6 }}>
                            <button className="btn btn-outline btn-sm" onClick={() => setViewing(t)}>View</button>
                            <button
                              className="btn btn-danger btn-sm"
                              disabled={busyKey === t.__key}
                              onClick={() => deleteUserCascade(t.__key, t.fullName)}
                              style={{ gap: 4 }}
                            >
                              <Trash2 size={12} /> {busyKey === t.__key ? 'Deleting…' : 'Delete'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
          )}

          {tab === 'students' && (
            filtered.students.length === 0
              ? <Empty emoji="🎓" title="No students yet" hint="Students appear here after they register." />
              : (
                <table className="tbl">
                  <thead><tr><th>Name</th><th>Student ID</th><th>Email</th><th>RFID UID</th><th>Status</th><th>Actions</th></tr></thead>
                  <tbody>
                    {filtered.students.map(s => (
                      <tr key={s.__key}>
                        <td><div className="row"><Avatar name={s.fullName} /><b>{s.fullName || '—'}</b></div></td>
                        <td className="mono small">{s.studentId || '—'}</td>
                        <td className="small">{s.email || '—'}</td>
                        <td className="mono small">{s.rfidUid || '—'}</td>
                        <td><StatusBadge status={s.status || 'pending'} /></td>
                        <td>
                          <div className="row" style={{ gap: 6 }}>
                            <button className="btn btn-outline btn-sm" onClick={() => setViewing(s)}>View</button>
                            <button
                              className="btn btn-danger btn-sm"
                              disabled={busyKey === s.__key}
                              onClick={() => deleteUserCascade(s.__key, s.fullName)}
                              style={{ gap: 4 }}
                            >
                              <Trash2 size={12} /> {busyKey === s.__key ? 'Deleting…' : 'Delete'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
          )}

          {tab === 'parents' && (
            filtered.parents.length === 0
              ? <Empty emoji="👨‍👩‍👧" title="No parents yet" />
              : (
                <table className="tbl">
                  <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Children</th><th>UID</th><th>Actions</th></tr></thead>
                  <tbody>
                    {filtered.parents.map(p => (
                      <tr key={p.__key}>
                        <td><div className="row"><Avatar name={p.fullName} /><b>{p.fullName || '—'}</b></div></td>
                        <td className="small">{p.email || '—'}</td>
                        <td className="small">{p.phone || '—'}</td>
                        <td><span className="badge blue">{Object.keys(p.childIds || {}).length} child(ren)</span></td>
                        <td className="mono small">{p.__key}</td>
                        <td>
                          <div className="row" style={{ gap: 6 }}>
                            <button className="btn btn-outline btn-sm" onClick={() => setViewing(p)}>View</button>
                            <button
                              className="btn btn-danger btn-sm"
                              disabled={busyKey === p.__key}
                              onClick={() => deleteUserCascade(p.__key, p.fullName)}
                              style={{ gap: 4 }}
                            >
                              <Trash2 size={12} /> {busyKey === p.__key ? 'Deleting…' : 'Delete'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
          )}

          {tab === 'classes' && (
            filtered.classes.length === 0
              ? <Empty emoji="🏫" title="No classes yet" hint="Classes appear here when teachers create them." />
              : (
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Class</th><th>Code</th><th>Teacher</th><th>Students</th>
                      <th>Sessions</th><th>Reg. code</th><th>Status</th><th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.classes.map(c => (
                      <tr key={c.__key}>
                        <td><b>{c.name || '—'}</b></td>
                        <td className="mono small">{c.courseCode || '—'}</td>
                        <td className="small">
                          <div style={{ fontWeight: 600 }}>{c.teacherName || '—'}</div>
                          <div className="muted">{c.teacherEmail}</div>
                        </td>
                        <td><span className="badge green">🎓 {c.studentCount} student{c.studentCount !== 1 ? 's' : ''}</span></td>
                        <td><span className="badge blue">📡 {c.sessionCount}</span></td>
                        <td><span className="mono small badge blue">{c.registrationCode || '—'}</span></td>
                        <td><StatusBadge status={c.status || 'active'} /></td>
                        <td>
                          <div className="row" style={{ gap: 6 }}>
                            <button
                              className="btn btn-navy btn-sm"
                              onClick={() => setViewingClass(c)}
                              style={{ gap: 6 }}
                            >
                              <GraduationCap size={13} /> Roster
                            </button>
                            <button
                              className="btn btn-danger btn-sm"
                              disabled={busyKey === c.id}
                              onClick={() => deleteClassCascade(c)}
                              style={{ gap: 4 }}
                            >
                              <Trash2 size={12} /> {busyKey === c.id ? 'Deleting…' : 'Delete'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
          )}

          {tab === 'sessions' && (
            filtered.sessions.length === 0
              ? <Empty emoji="📡" title="No sessions yet" />
              : (
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Date</th><th>Course</th><th>Class</th>
                      <th>Start</th><th>End</th><th>Records</th>
                      <th>Status</th><th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.sessions.map(s => (
                      <tr key={s.__key}>
                        <td>{s.date || '—'}</td>
                        <td><b>{s.course || '—'}</b></td>
                        <td className="small">{s.className || '—'}</td>
                        <td>{s.startTime || '—'}</td>
                        <td>{s.endTime || '—'}</td>
                        <td>
                          <div className="row" style={{ gap: 4 }}>
                            <span className="badge green">✓ {s.verifiedCount}</span>
                            {s.rejectedCount > 0 && <span className="badge red">✕ {s.rejectedCount}</span>}
                          </div>
                        </td>
                        <td><StatusBadge status={s.status || 'closed'} /></td>
                        <td>
                          <div className="row" style={{ gap: 6 }}>
                            <button className="btn btn-outline btn-sm" onClick={() => setViewing(s)}>View</button>
                            <button
                              className="btn btn-danger btn-sm"
                              disabled={busyKey === s.id}
                              onClick={() => deleteSessionCascade(s)}
                              style={{ gap: 4 }}
                            >
                              <Trash2 size={12} /> {busyKey === s.id ? 'Deleting…' : 'Delete'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
          )}

          {tab === 'records' && (
            filtered.records.length === 0
              ? <Empty emoji="📋" title="No records yet" />
              : (
                <table className="tbl">
                  <thead>
                    <tr><th>Student</th><th>Course</th><th>Date</th><th>Time</th><th>RFID</th><th>Status</th><th>Actions</th></tr>
                  </thead>
                  <tbody>
                    {filtered.records.map(r => (
                      <tr key={r.__key}>
                        <td><div className="row"><Avatar name={r.studentName} />{r.studentName || '—'}</div></td>
                        <td className="small">{r.course || '—'}</td>
                        <td className="small">{r.date}</td>
                        <td className="small">{r.time}</td>
                        <td className="mono small">{r.rfidUid || '—'}</td>
                        <td><StatusBadge status={r.verificationStatus || 'pending'} /></td>
                        <td>
                          <div className="row" style={{ gap: 6 }}>
                            <button className="btn btn-outline btn-sm" onClick={() => setViewing(r)}>View</button>
                            <button
                              className="btn btn-danger btn-sm"
                              disabled={busyKey === (r.id || r.__key)}
                              onClick={() => deleteRecordItem(r)}
                              style={{ gap: 4 }}
                            >
                              <Trash2 size={12} /> {busyKey === (r.id || r.__key) ? 'Deleting…' : 'Delete'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
          )}
        </div>
      </Card>

      {viewing && (
        <Modal
          title={viewing.fullName || viewing.name || viewing.studentName || viewing.__key || 'Record'}
          onClose={() => setViewing(null)}
          footer={<button className="btn btn-outline" onClick={() => setViewing(null)}>Close</button>}
        >
          <div style={{ display: 'grid', gap: 10 }}>
            {Object.entries(viewing)
              .filter(([k]) => k !== '__key')
              .map(([k, v]) => (
                <div key={k} className="field">
                  <label style={{ textTransform: 'capitalize' }}>
                    {k.replace(/([A-Z])/g, ' $1')}
                  </label>
                  <div style={{
                    padding: '8px 12px',
                    background: 'var(--gray-50)',
                    borderRadius: 8,
                    fontSize: 13,
                    fontFamily: /^[A-Za-z0-9:_-]+$/.test(String(v)) ? 'ui-monospace, monospace' : 'inherit',
                    wordBreak: 'break-all',
                    whiteSpace: 'pre-wrap',
                  }}>
                    {typeof v === 'object' ? JSON.stringify(v, null, 2) : String(v ?? '—')}
                  </div>
                </div>
              ))}
          </div>
        </Modal>
      )}

      {viewingClass && (
        <ClassOverviewModal
          cls={viewingClass}
          students={ctx.get('students') || {}}
          classMembers={ctx.get('classMembers') || {}}
          records={ctx.get('attendanceRecords') || {}}
          teachers={teachers}
          onClose={() => setViewingClass(null)}
        />
      )}
    </AppLayout>
  );
}