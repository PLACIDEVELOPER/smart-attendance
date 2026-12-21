import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ref, remove } from 'firebase/database';
import { rtdb } from '../../services/firebase.js';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { useAuth } from '../../context/AuthContext.jsx';
import { useDB } from '../../context/DBContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, StatusBadge, Empty, Avatar, Modal } from '../../components/ui.jsx';
import { teacherNav } from './_nav.js';
import { downloadCSV } from '../../utils/format.js';
import { useToast } from '../../context/ToastContext.jsx';
import {
  Eye, ExternalLink, Trash2, FileDown, FileText, AlertTriangle,
  ListChecks, Users, CheckCircle2, XCircle, Clock, Camera, Mail, Phone,
} from 'lucide-react';

export default function Records() {
  const ctx = useDB();
  const { session } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  /* ── View mode: 'records' | 'students' ─────────────── */
  const [viewMode, setViewMode] = useState('records');

  /* ── Shared filters ────────────────────────────────── */
  const [classId, setClassId] = useState('all');
  const [query, setQuery]     = useState('');

  /* ── Records-only filters ──────────────────────────── */
  const [status, setStatus] = useState('all');

  /* ── Students-only filter ──────────────────────────── */
  const [attendanceFilter, setAttendanceFilter] = useState('all'); // all | present | absent | rejected

  /* ── Modals ─────────────────────────────────────────── */
  const [viewing, setViewing]   = useState(null);
  const [deleting, setDeleting] = useState(null);

  const isAdmin = session?.role === 'superadmin';
  const allClasses = ctx.get('classes') || {};

  /* ═══════════════════════════════════════════════════════
     MY CLASSES — tolerant of UID migration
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

  const myClassIds = useMemo(() => new Set(myClasses.map(c => c.id)), [myClasses]);

  const allRecords  = ctx.get('attendanceRecords') || {};
  const allStudents = ctx.get('students')          || {};
  const allMembers  = ctx.get('classMembers')      || {};

  /* ═══════════════════════════════════════════════════════
     FILTERED RECORDS (for Records view)
     ═══════════════════════════════════════════════════════ */
  const records = useMemo(() => {
    return Object.values(allRecords)
      .filter(r => myClassIds.has(r.classId))
      .filter(r => status === 'all' || r.verificationStatus === status)
      .filter(r => classId === 'all' || r.classId === classId)
      .filter(r => {
        if (!query) return true;
        const q = query.toLowerCase();
        return (r.studentName || '').toLowerCase().includes(q)
            || (r.studentId   || '').toLowerCase().includes(q)
            || (r.rfidUid     || '').toLowerCase().includes(q);
      })
      .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
  }, [allRecords, myClassIds, status, classId, query]);

  /* ═══════════════════════════════════════════════════════
     ENROLLED STUDENTS (for Students view)
     Merges classMembers + students.classIds, enriches with
     registration timestamp + attendance summary
     ═══════════════════════════════════════════════════════ */
  const enrolledStudents = useMemo(() => {
    const classesToInclude = classId === 'all'
      ? myClasses
      : myClasses.filter(c => c.id === classId);

    if (classesToInclude.length === 0) return [];

    const classIdSet = new Set(classesToInclude.map(c => c.id));
    const map = new Map(); // key = `${classId}::${uid}`

    /* 1. From classMembers */
    classesToInclude.forEach(cls => {
      const mems = allMembers[cls.id] || {};
      Object.entries(mems).forEach(([uid, m]) => {
        const s = allStudents[uid] || {};
        map.set(`${cls.id}::${uid}`, {
          uid,
          classId: cls.id,
          className: cls.name,
          courseCode: cls.courseCode,
          fullName:     s.fullName     || m.studentName || '—',
          studentId:    s.studentId    || m.studentId   || '—',
          email:        s.email        || m.email       || '—',
          phone:        s.phone        || m.phone       || '—',
          rfidUid:      s.rfidUid      || m.rfidUid     || '—',
          parentName:   s.parentName   || '—',
          parentPhone:  s.parentPhone  || '—',
          status:       m.status       || s.status      || 'pending',
          joinedAt:     m.joinedAt     || s.createdAt,
          hasFacePhoto: Array.isArray(s.faceDescriptor) && s.faceDescriptor.length === 128,
          source: 'classMembers',
        });
      });
    });

    /* 2. From students.classIds (legacy) */
    Object.values(allStudents).forEach(s => {
      if (!s.uid) return;
      Object.keys(s.classIds || {}).forEach(cid => {
        if (!classIdSet.has(cid)) return;
        const key = `${cid}::${s.uid}`;
        if (map.has(key)) return;
        const cls = classesToInclude.find(c => c.id === cid) || {};
        map.set(key, {
          uid: s.uid,
          classId: cid,
          className: cls.name || '—',
          courseCode: cls.courseCode || '—',
          fullName:     s.fullName    || '—',
          studentId:    s.studentId   || '—',
          email:        s.email       || '—',
          phone:        s.phone       || '—',
          rfidUid:      s.rfidUid     || '—',
          parentName:   s.parentName  || '—',
          parentPhone:  s.parentPhone || '—',
          status:       s.status      || 'pending',
          joinedAt:     s.createdAt,
          hasFacePhoto: Array.isArray(s.faceDescriptor) && s.faceDescriptor.length === 128,
          source: 'students.classIds',
        });
      });
    });

    /* 3. Enrich each with attendance summary */
    const allRecs = Object.values(allRecords);
    return Array.from(map.values())
      .map(row => {
        const myRecs = allRecs.filter(
          r => r.classId === row.classId && r.studentUid === row.uid
        );
        const verified = myRecs.filter(r => r.verificationStatus === 'verified');
        const rejected = myRecs.filter(r => r.verificationStatus === 'rejected');
        const lastVerified = verified
          .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))[0];

        let attendanceStatus;
        if (verified.length > 0) attendanceStatus = 'present';
        else if (rejected.length > 0) attendanceStatus = 'rejected-only';
        else attendanceStatus = 'absent';

        return {
          ...row,
          totalRecords:    myRecs.length,
          attendanceCount: verified.length,
          rejectedCount:   rejected.length,
          lastPresent:     lastVerified?.date || null,
          lastPresentTime: (lastVerified?.time || '').slice(0, 8),
          attendanceStatus,
        };
      })
      .filter(row => {
        if (attendanceFilter === 'all') return true;
        if (attendanceFilter === 'present')  return row.attendanceStatus === 'present';
        if (attendanceFilter === 'absent')   return row.attendanceStatus === 'absent';
        if (attendanceFilter === 'rejected') return row.attendanceStatus === 'rejected-only';
        return true;
      })
      .filter(row => {
        if (!query) return true;
        const q = query.toLowerCase();
        return (row.fullName  || '').toLowerCase().includes(q)
            || (row.studentId || '').toLowerCase().includes(q)
            || (row.email     || '').toLowerCase().includes(q)
            || (row.rfidUid   || '').toLowerCase().includes(q);
      })
      .sort((a, b) => (a.fullName || '').localeCompare(b.fullName || ''));
  }, [myClasses, allMembers, allStudents, allRecords, classId, attendanceFilter, query]);

  /* ═══════════════════════════════════════════════════════
     CSV EXPORTS
     ═══════════════════════════════════════════════════════ */

  /* Records CSV */
  const exportRecordsCSV = () => {
    if (records.length === 0) {
      toast('Nothing to export', 'No records match the current filters.', 'warn');
      return;
    }
    const rows = [
      ['Attendance ID', 'Student ID', 'Student Name', 'Course', 'Date', 'Time', 'RFID UID', 'Verification Method', 'Status', 'Device', 'Note'],
      ...records.map(r => [
        r.id, r.studentId, r.studentName, r.course, r.date,
        r.time, r.rfidUid, r.verificationMethod, r.verificationStatus,
        r.deviceId || '', r.note || '',
      ]),
    ];
    downloadCSV(`attendance_records_${new Date().toISOString().slice(0, 10)}.csv`, rows);
    toast('Exported CSV', `${records.length} records downloaded.`, 'success');
  };

  /* Students CSV — the one you asked for */
  const exportStudentsCSV = () => {
    if (enrolledStudents.length === 0) {
      toast('Nothing to export', 'No students match the current filters.', 'warn');
      return;
    }
    const rows = [
      [
        'Course Code', 'Class', 'Student ID', 'Full Name', 'Email', 'Phone',
        'RFID UID', 'Parent Name', 'Parent Phone',
        'Registered At', 'Registration Status', 'Face Photo',
        'Verified Records', 'Rejected Records', 'Total Records',
        'Attendance Status', 'Last Present Date', 'Last Present Time',
      ],
      ...enrolledStudents.map(s => [
        s.courseCode || '',
        s.className  || '',
        s.studentId,
        s.fullName,
        s.email,
        s.phone,
        s.rfidUid,
        s.parentName,
        s.parentPhone,
        s.joinedAt ? new Date(s.joinedAt).toLocaleString() : '—',
        s.status,
        s.hasFacePhoto ? 'Yes' : 'No',
        s.attendanceCount,
        s.rejectedCount,
        s.totalRecords,
        s.attendanceStatus === 'present'
          ? 'Present'
          : s.attendanceStatus === 'rejected-only'
            ? 'Rejected only'
            : 'Absent',
        s.lastPresent || '—',
        s.lastPresentTime || '—',
      ]),
    ];
    const classLabel = classId === 'all' ? 'all_classes' : (myClasses.find(c => c.id === classId)?.courseCode || 'class');
    downloadCSV(`students_${classLabel}_${new Date().toISOString().slice(0, 10)}.csv`, rows);
    toast('Exported CSV', `${enrolledStudents.length} students downloaded.`, 'success');
  };

  /* ═══════════════════════════════════════════════════════
     PDF EXPORTS
     ═══════════════════════════════════════════════════════ */
  const exportRecordsPDF = () => {
    if (records.length === 0) {
      toast('Nothing to export', 'No records match the current filters.', 'warn');
      return;
    }
    try {
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const today = new Date();

      drawHeader(doc, {
        pageWidth,
        title: 'Attendance Records',
        subtitle: filterSummary(records.length, 'records'),
      });

      autoTable(doc, {
        startY: 37,
        head: [['#', 'Student', 'Student ID', 'Course', 'Date', 'Time', 'RFID', 'Method', 'Status']],
        body: records.map((r, i) => [
          String(i + 1), r.studentName || '—', r.studentId || '—', r.course || '—',
          r.date || '—', (r.time || '').slice(0, 8), r.rfidUid || '—',
          r.verificationMethod || '—', (r.verificationStatus || '').toUpperCase(),
        ]),
        ...sharedTableStyles(),
        didParseCell: (data) => {
          if (data.section === 'body' && data.column.index === 8) {
            const v = String(data.cell.raw || '').toUpperCase();
            if (v === 'VERIFIED') { data.cell.styles.textColor = [22, 163, 74]; data.cell.styles.fontStyle = 'bold'; }
            else if (v === 'REJECTED') { data.cell.styles.textColor = [220, 38, 38]; data.cell.styles.fontStyle = 'bold'; }
          }
        },
        didDrawPage: () => drawFooter(doc, { pageWidth, pageHeight, today, text: recordsSummary(records) }),
      });

      doc.save(`attendance_records_${today.toISOString().slice(0, 10)}.pdf`);
      toast('Exported PDF', `${records.length} records.`, 'success');
    } catch (e) {
      console.error('[Records] PDF failed:', e);
      toast('PDF failed', e.message || 'Try again.', 'error');
    }
  };

  const exportStudentsPDF = () => {
    if (enrolledStudents.length === 0) {
      toast('Nothing to export', 'No students match the current filters.', 'warn');
      return;
    }
    try {
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const today = new Date();

      drawHeader(doc, {
        pageWidth,
        title: 'Enrolled Students',
        subtitle: filterSummary(enrolledStudents.length, 'students'),
      });

      autoTable(doc, {
        startY: 37,
        head: [[
          '#', 'Student', 'Student ID', 'Email', 'Phone', 'RFID',
          'Registered', 'Reg. Status', 'Face', 'Attendance', 'Last Present',
        ]],
        body: enrolledStudents.map((s, i) => [
          String(i + 1),
          s.fullName,
          s.studentId,
          s.email,
          s.phone,
          s.rfidUid,
          s.joinedAt ? new Date(s.joinedAt).toLocaleDateString() : '—',
          s.status.toUpperCase(),
          s.hasFacePhoto ? '✓' : '—',
          s.attendanceStatus === 'present'
            ? `PRESENT (${s.attendanceCount})`
            : s.attendanceStatus === 'rejected-only'
              ? `REJECTED (${s.rejectedCount})`
              : 'ABSENT',
          s.lastPresent ? `${s.lastPresent} ${s.lastPresentTime}` : '—',
        ]),
        ...sharedTableStyles(),
        columnStyles: {
          0: { cellWidth: 7,  halign: 'center' },
          1: { cellWidth: 36 },
          2: { cellWidth: 20 },
          3: { cellWidth: 46 },
          4: { cellWidth: 26 },
          5: { cellWidth: 26 },
          6: { cellWidth: 24 },
          7: { cellWidth: 18, halign: 'center' },
          8: { cellWidth: 12, halign: 'center' },
          9: { cellWidth: 30, halign: 'center' },
          10: { cellWidth: 30 },
        },
        didParseCell: (data) => {
          if (data.section !== 'body') return;
          if (data.column.index === 9) {
            const v = String(data.cell.raw || '');
            if (v.startsWith('PRESENT'))       { data.cell.styles.textColor = [22, 163, 74]; data.cell.styles.fontStyle = 'bold'; }
            else if (v.startsWith('ABSENT'))   { data.cell.styles.textColor = [220, 38, 38]; data.cell.styles.fontStyle = 'bold'; }
            else if (v.startsWith('REJECTED')) { data.cell.styles.textColor = [234, 138, 4]; data.cell.styles.fontStyle = 'bold'; }
          }
        },
        didDrawPage: () => {
          const present  = enrolledStudents.filter(s => s.attendanceStatus === 'present').length;
          const absent   = enrolledStudents.filter(s => s.attendanceStatus === 'absent').length;
          const rejected = enrolledStudents.filter(s => s.attendanceStatus === 'rejected-only').length;
          drawFooter(doc, {
            pageWidth, pageHeight, today,
            text: `Present: ${present}  ·  Absent: ${absent}  ·  Rejected only: ${rejected}  ·  Total: ${enrolledStudents.length}`,
          });
        },
      });

      const classLabel = classId === 'all' ? 'all' : (myClasses.find(c => c.id === classId)?.courseCode || 'class');
      doc.save(`students_${classLabel}_${today.toISOString().slice(0, 10)}.pdf`);
      toast('Exported PDF', `${enrolledStudents.length} students.`, 'success');
    } catch (e) {
      console.error('[Records] Students PDF failed:', e);
      toast('PDF failed', e.message || 'Try again.', 'error');
    }
  };

  /* ═══════════════════════════════════════════════════════
     SHARED PDF HELPERS
     ═══════════════════════════════════════════════════════ */
  function drawHeader(doc, { pageWidth, title, subtitle }) {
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
    doc.text('Hybrid Attendance System', 14, 16.5);
    doc.setFontSize(9);
    doc.setTextColor(255, 255, 255);
    doc.text(title, pageWidth - 14, 11, { align: 'right' });
    doc.setFontSize(8);
    doc.setTextColor(180, 200, 230);
    doc.text(
      `Generated: ${today.toLocaleDateString()} ${today.toLocaleTimeString()}`,
      pageWidth - 14, 16.5, { align: 'right' }
    );
    doc.setFontSize(9);
    doc.setTextColor(80, 100, 130);
    doc.text(subtitle, 14, 33);
  }

  function drawFooter(doc, { pageWidth, pageHeight, today, text }) {
    const pageNum = doc.internal.getNumberOfPages();
    const y = pageHeight - 8;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(14, y - 4, pageWidth - 14, y - 4);
    doc.setFontSize(7.5);
    doc.setTextColor(120, 130, 150);
    doc.text(text, 14, y);
    doc.text(`Generated ${today.toLocaleString()}`, pageWidth / 2, y, { align: 'center' });
    doc.text(`Page ${pageNum}`, pageWidth - 14, y, { align: 'right' });
  }

  function sharedTableStyles() {
    return {
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 2, overflow: 'linebreak', lineColor: [226, 232, 240], lineWidth: 0.15 },
      headStyles: { fillColor: [15, 37, 71], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    };
  }

  function filterSummary(count, unit) {
    const parts = [];
    if (classId !== 'all') {
      const cls = myClasses.find(c => c.id === classId);
      parts.push(`Class: ${cls?.name || classId}`);
    }
    if (viewMode === 'records' && status !== 'all') parts.push(`Status: ${status}`);
    if (viewMode === 'students' && attendanceFilter !== 'all') parts.push(`Attendance: ${attendanceFilter}`);
    if (query) parts.push(`Search: "${query}"`);
    parts.push(`${count} ${unit}`);
    return parts.join('  ·  ');
  }

  function recordsSummary(recs) {
    const v = recs.filter(r => r.verificationStatus === 'verified').length;
    const r = recs.filter(r => r.verificationStatus === 'rejected').length;
    return `Verified: ${v}  ·  Rejected: ${r}  ·  Total: ${recs.length}`;
  }

  /* ═══════════════════════════════════════════════════════
     ACTIONS
     ═══════════════════════════════════════════════════════ */
  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await remove(ref(rtdb, `attendanceRecords/${deleting.id}`));
      toast('Record deleted', `${deleting.studentName} · ${deleting.course}`, 'success');
      setDeleting(null);
    } catch (e) {
      console.error('[Records] delete failed:', e);
      toast('Delete failed', e.message || 'Try again.', 'error');
    }
  };

  const goToSession = (record) => {
    if (!record.sessionId) {
      toast('No session', 'This record is not linked to a session.', 'warn');
      return;
    }
    navigate(`/teacher/sessions/${record.sessionId}`);
  };

  /* ── Derived summary ──────────────────────────────── */
  const verifiedCount = records.filter(r => r.verificationStatus === 'verified').length;
  const rejectedCount = records.filter(r => r.verificationStatus === 'rejected').length;
  const studentCount  = enrolledStudents.length;
  const presentCount  = enrolledStudents.filter(s => s.attendanceStatus === 'present').length;
  const absentCount   = enrolledStudents.filter(s => s.attendanceStatus === 'absent').length;

  const showRecordsEmptyState = viewMode === 'records' && records.length === 0;
  const showStudentsEmptyState = viewMode === 'students' && enrolledStudents.length === 0;

  return (
    <AppLayout
      title="Attendance Records"
      subtitle="Full history of verified and rejected scans · student roster with registration data"
      nav={teacherNav}
    >
      {/* ═══════════════════════════════════════════════════
          VIEW MODE TABS
          ═══════════════════════════════════════════════════ */}
      <div className="row wrap mb-3" style={{ gap: 8 }}>
        <button
          className={`btn ${viewMode === 'records' ? 'btn-navy' : 'btn-outline'}`}
          onClick={() => setViewMode('records')}
          style={{ gap: 6 }}
        >
          <ListChecks size={14} />
          Records
          <span className="badge" style={{
            background: viewMode === 'records' ? 'rgba(255,255,255,.2)' : 'var(--gray-200)',
            color: viewMode === 'records' ? '#fff' : 'var(--gray-700)',
            padding: '1px 7px', borderRadius: 10, fontSize: 10.5, fontWeight: 700,
          }}>{records.length}</span>
        </button>
        <button
          className={`btn ${viewMode === 'students' ? 'btn-navy' : 'btn-outline'}`}
          onClick={() => setViewMode('students')}
          style={{ gap: 6 }}
        >
          <Users size={14} />
          Students
          <span className="badge" style={{
            background: viewMode === 'students' ? 'rgba(255,255,255,.2)' : 'var(--gray-200)',
            color: viewMode === 'students' ? '#fff' : 'var(--gray-700)',
            padding: '1px 7px', borderRadius: 10, fontSize: 10.5, fontWeight: 700,
          }}>{enrolledStudents.length}</span>
        </button>
      </div>

      {/* ═══════════════════════════════════════════════════
          SUMMARY CHIPS (context-dependent)
          ═══════════════════════════════════════════════════ */}
      <div className="row wrap mb-3" style={{ gap: 8 }}>
        {viewMode === 'records' ? (
          <>
            <span className="badge gray"  style={{ fontSize: 11.5, padding: '5px 12px' }}>{records.length} total</span>
            <span className="badge green" style={{ fontSize: 11.5, padding: '5px 12px' }}>✓ {verifiedCount} verified</span>
            <span className="badge red"   style={{ fontSize: 11.5, padding: '5px 12px' }}>✕ {rejectedCount} rejected</span>
          </>
        ) : (
          <>
            <span className="badge gray"  style={{ fontSize: 11.5, padding: '5px 12px' }}>{studentCount} enrolled</span>
            <span className="badge green" style={{ fontSize: 11.5, padding: '5px 12px' }}>✓ {presentCount} present</span>
            <span className="badge red"   style={{ fontSize: 11.5, padding: '5px 12px' }}>✕ {absentCount} absent</span>
          </>
        )}
      </div>

      <Card flush>
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
          {/* Filter chips per view */}
          <div className="row wrap" style={{ gap: 6 }}>
            {viewMode === 'records' && ['all', 'verified', 'rejected'].map(s => (
              <button
                key={s}
                className={`btn btn-sm ${status === s ? 'btn-navy' : 'btn-outline'}`}
                onClick={() => setStatus(s)}
              >
                {s.charAt(0).toUpperCase() + s.slice(1)}
              </button>
            ))}
            {viewMode === 'students' && [
              { id: 'all',      label: 'All' },
              { id: 'present',  label: 'Present' },
              { id: 'absent',   label: 'Absent' },
              { id: 'rejected', label: 'Rejected only' },
            ].map(s => (
              <button
                key={s.id}
                className={`btn btn-sm ${attendanceFilter === s.id ? 'btn-navy' : 'btn-outline'}`}
                onClick={() => setAttendanceFilter(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="row wrap" style={{ gap: 8 }}>
            <select
              value={classId}
              onChange={e => setClassId(e.target.value)}
              style={{ padding: '8px 12px', border: '1px solid var(--gray-300)', borderRadius: 8 }}
            >
              <option value="all">All classes</option>
              {myClasses.map(c => (
                <option key={c.id} value={c.id}>{c.courseCode} — {c.name}</option>
              ))}
            </select>
            <input
              placeholder={viewMode === 'records' ? 'Search student / RFID…' : 'Search name / ID / email / RFID…'}
              value={query}
              onChange={e => setQuery(e.target.value)}
              style={{ padding: '8px 12px', border: '1px solid var(--gray-300)', borderRadius: 8 }}
            />
            <button
              className="btn btn-outline btn-sm"
              onClick={viewMode === 'records' ? exportRecordsCSV : exportStudentsCSV}
              style={{ gap: 6 }}
              title="Download CSV"
            >
              <FileDown size={13} /> CSV
            </button>
            <button
              className="btn btn-outline btn-sm"
              onClick={viewMode === 'records' ? exportRecordsPDF : exportStudentsPDF}
              style={{ gap: 6 }}
              title="Download PDF"
            >
              <FileText size={13} /> PDF
            </button>
          </div>
        </div>

        {/* ═══════════════════════════════════════════════
            RECORDS TABLE
            ═══════════════════════════════════════════════ */}
        {viewMode === 'records' && (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Attendance ID</th><th>Student</th><th>Student ID</th>
                  <th>Course</th><th>Date</th><th>Time</th><th>RFID UID</th>
                  <th>Method</th><th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {showRecordsEmptyState && (
                  <tr><td colSpan="10">
                    <RecordsEmptyState
                      studentCount={studentCount}
                      onSwitchToStudents={() => setViewMode('students')}
                      myClassesCount={myClasses.length}
                    />
                  </td></tr>
                )}
                {records.map(r => (
                  <tr key={r.id}>
                    <td className="mono small">{r.id}</td>
                    <td><div className="row"><Avatar name={r.studentName} />{r.studentName}</div></td>
                    <td className="mono small">{r.studentId}</td>
                    <td className="small">{r.course}</td>
                    <td className="small">{r.date}</td>
                    <td className="small">{(r.time || '').slice(0, 8)}</td>
                    <td className="mono small">{r.rfidUid}</td>
                    <td className="small">{r.verificationMethod}</td>
                    <td><StatusBadge status={r.verificationStatus} /></td>
                    <td>
                      <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                        <button className="btn btn-outline btn-sm" title="View record" onClick={() => setViewing(r)} style={{ padding: '5px 8px' }}>
                          <Eye size={13} />
                        </button>
                        <button className="btn btn-outline btn-sm" title="Open session" onClick={() => goToSession(r)} style={{ padding: '5px 8px' }}>
                          <ExternalLink size={13} />
                        </button>
                        <button className="btn btn-outline btn-sm" title="Delete record"
                          onClick={() => setDeleting(r)}
                          style={{ padding: '5px 8px', color: 'var(--red)', borderColor: 'rgba(220,38,38,.3)' }}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* ═══════════════════════════════════════════════
            STUDENTS TABLE — with registration + attendance status
            ═══════════════════════════════════════════════ */}
        {viewMode === 'students' && (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Student ID</th>
                  <th>Email / Phone</th>
                  <th>RFID UID</th>
                  <th>Registered</th>
                  <th>Reg. Status</th>
                  <th>Face</th>
                  <th>Attendance</th>
                  <th>Last Present</th>
                </tr>
              </thead>
              <tbody>
                {showStudentsEmptyState && (
                  <tr><td colSpan="9">
                    <Empty
                      emoji="👥"
                      title="No students enrolled"
                      hint={myClasses.length === 0
                        ? 'Create a class first, then share the registration link.'
                        : 'Share the registration link — students who join will appear here.'}
                    />
                  </td></tr>
                )}
                {enrolledStudents.map(s => (
                  <tr key={`${s.classId}::${s.uid}`}>
                    <td>
                      <div className="row" style={{ gap: 8 }}>
                        <Avatar name={s.fullName} size={28} />
                        <div>
                          <div style={{ fontWeight: 600 }}>{s.fullName}</div>
                          <div className="small muted mono" style={{ fontSize: 10.5 }}>
                            {s.courseCode || '—'}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="mono small">{s.studentId}</td>
                    <td className="small" style={{ lineHeight: 1.5 }}>
                      <div className="row" style={{ gap: 5 }}>
                        <Mail size={10} style={{ color: 'var(--gray-400)', flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 200 }}>
                          {s.email}
                        </span>
                      </div>
                      <div className="row" style={{ gap: 5, marginTop: 2 }}>
                        <Phone size={10} style={{ color: 'var(--gray-400)', flexShrink: 0 }} />
                        <span>{s.phone}</span>
                      </div>
                    </td>
                    <td className="mono small">{s.rfidUid}</td>
                    <td className="small">
                      {s.joinedAt ? (
                        <>
                          <div>{new Date(s.joinedAt).toLocaleDateString()}</div>
                          <div className="muted" style={{ fontSize: 10.5 }}>
                            {new Date(s.joinedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </>
                      ) : '—'}
                    </td>
                    <td><StatusBadge status={s.status} /></td>
                    <td>
                      {s.hasFacePhoto ? (
                        <span className="badge green" title="Face descriptor registered">
                          <Camera size={10} /> ✓
                        </span>
                      ) : (
                        <span className="badge red" title="No face photo — attendance will fail">
                          <AlertTriangle size={10} />
                        </span>
                      )}
                    </td>
                    <td>
                      {s.attendanceStatus === 'present' ? (
                        <span className="badge green" style={{ gap: 4 }}>
                          <CheckCircle2 size={11} /> Present · {s.attendanceCount}
                        </span>
                      ) : s.attendanceStatus === 'rejected-only' ? (
                        <span className="badge orange" style={{ gap: 4 }}>
                          <Clock size={11} /> Rejected only
                        </span>
                      ) : (
                        <span className="badge red" style={{ gap: 4 }}>
                          <XCircle size={11} /> Absent
                        </span>
                      )}
                    </td>
                    <td className="small">
                      {s.lastPresent ? (
                        <>
                          <div>{s.lastPresent}</div>
                          <div className="muted" style={{ fontSize: 10.5 }}>
                            {s.lastPresentTime || ''}
                          </div>
                        </>
                      ) : (
                        <span className="muted">Never</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* ═══════════════════════════════════════════════════
          RECORD VIEW MODAL
          ═══════════════════════════════════════════════════ */}
      {viewing && (
        <Modal
          title="Attendance record details"
          onClose={() => setViewing(null)}
          wide
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setViewing(null)}>Close</button>
              <button className="btn btn-navy"
                onClick={() => { const id = viewing.sessionId; setViewing(null); if (id) navigate(`/teacher/sessions/${id}`); }}
                style={{ gap: 6 }}>
                <ExternalLink size={14} /> Open session
              </button>
            </>
          }
        >
          <div style={{
            display: 'flex', alignItems: 'center', gap: 12,
            padding: 16, borderRadius: 10, marginBottom: 18,
            background: viewing.verificationStatus === 'verified'
              ? 'rgba(22,163,74,.08)' : 'rgba(220,38,38,.08)',
            border: `1px solid ${viewing.verificationStatus === 'verified'
              ? 'rgba(22,163,74,.25)' : 'rgba(220,38,38,.25)'}`,
          }}>
            <Avatar name={viewing.studentName} size={44} />
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700, fontSize: 15 }}>{viewing.studentName}</div>
              <div className="small muted">{viewing.studentId} · {viewing.course}</div>
            </div>
            <StatusBadge status={viewing.verificationStatus} />
          </div>

          <div className="grid grid-2" style={{ gap: 12 }}>
            <DetailRow label="Attendance ID" value={viewing.id} mono />
            <DetailRow label="Session ID" value={viewing.sessionId} mono />
            <DetailRow label="Class ID" value={viewing.classId} mono />
            <DetailRow label="Course code" value={viewing.courseCode} mono />
            <DetailRow label="Date" value={viewing.date} />
            <DetailRow label="Time" value={viewing.time} />
            <DetailRow label="RFID UID" value={viewing.rfidUid} mono />
            <DetailRow label="Verification method" value={viewing.verificationMethod} />
            <DetailRow label="Device" value={viewing.deviceId} mono />
            <DetailRow label="Recorded at" value={viewing.timestamp ? new Date(viewing.timestamp).toLocaleString() : '—'} />
          </div>

          {viewing.note && (
            <div style={{ marginTop: 14 }}>
              <div className="small muted" style={{ fontWeight: 700, marginBottom: 6 }}>Note</div>
              <div style={{ padding: '10px 12px', background: 'var(--gray-50)', borderRadius: 8, fontSize: 12.5, lineHeight: 1.5, color: 'var(--gray-700)' }}>
                {viewing.note}
              </div>
            </div>
          )}

          {viewing.auditImage && (
            <div style={{ marginTop: 14 }}>
              <div className="small muted" style={{ fontWeight: 700, marginBottom: 6 }}>Audit image</div>
              <img src={viewing.auditImage} alt="Audit" style={{ width: '100%', maxWidth: 260, borderRadius: 10, border: '1px solid var(--gray-200)' }} />
            </div>
          )}
        </Modal>
      )}

      {/* ═══════════════════════════════════════════════════
          DELETE CONFIRMATION
          ═══════════════════════════════════════════════════ */}
      {deleting && (
        <Modal
          title="Delete attendance record?"
          onClose={() => setDeleting(null)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setDeleting(null)}>Cancel</button>
              <button className="btn btn-danger" onClick={confirmDelete} style={{ gap: 6 }}>
                <Trash2 size={14} /> Delete permanently
              </button>
            </>
          }
        >
          <div style={{ display: 'flex', gap: 14, padding: 16, background: 'rgba(220,38,38,.05)', border: '1px solid rgba(220,38,38,.2)', borderRadius: 10 }}>
            <AlertTriangle size={22} style={{ color: 'var(--red)', flexShrink: 0, marginTop: 2 }} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>This action cannot be undone</div>
              <div className="small muted" style={{ lineHeight: 1.6 }}>
                You're about to delete the record for <b>{deleting.studentName}</b> ({deleting.studentId}) in{' '}
                <b>{deleting.course}</b> on <b>{deleting.date}</b> at <b>{deleting.time}</b>.
              </div>
            </div>
          </div>
        </Modal>
      )}
    </AppLayout>
  );
}

/* ══════════════════════════════════════════════════════════════════
   Helpers
   ══════════════════════════════════════════════════════════════════ */

function RecordsEmptyState({ studentCount, onSwitchToStudents, myClassesCount }) {
  if (myClassesCount === 0) {
    return (
      <Empty
        emoji="📋"
        title="No records yet"
        hint="Create a class and activate attendance to start collecting records."
      />
    );
  }

  if (studentCount > 0) {
    return (
      <div style={{ padding: '40px 20px', textAlign: 'center' }}>
        <div style={{ fontSize: 36, marginBottom: 12, opacity: 0.5 }}>📋</div>
        <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--navy-800)', marginBottom: 6 }}>
          No attendance records yet
        </div>
        <div className="small muted" style={{ marginBottom: 20, lineHeight: 1.6, maxWidth: 380, margin: '0 auto 20px' }}>
          <b>{studentCount} student{studentCount !== 1 ? 's are' : ' is'} enrolled</b> in the selected class{studentCount !== 1 ? 'es' : ''},
          but no attendance has been recorded yet. Activate a session to start collecting records — or view the student roster.
        </div>
        <button className="btn btn-primary" onClick={onSwitchToStudents} style={{ gap: 6 }}>
          <Users size={14} /> View students & registration info
        </button>
      </div>
    );
  }

  return (
    <Empty
      emoji="📋"
      title="No records"
      hint="Activate an attendance session to begin collecting records."
    />
  );
}

function DetailRow({ label, value, mono }) {
  return (
    <div>
      <div className="small muted" style={{ fontSize: 11, fontWeight: 600, marginBottom: 4 }}>{label}</div>
      <div className={mono ? 'mono' : ''} style={{
        padding: '8px 12px', background: 'var(--gray-50)', borderRadius: 8,
        fontSize: 13, wordBreak: 'break-all', color: 'var(--navy-800)',
      }}>
        {value || '—'}
      </div>
    </div>
  );
}