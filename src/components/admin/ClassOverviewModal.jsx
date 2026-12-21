// src/components/admin/ClassOverviewModal.jsx
import { useMemo } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Modal, StatusBadge, Avatar } from '../ui.jsx';
import {
  Users, FileDown, FileText, Calendar, CheckCircle2, XCircle, Clock,
  GraduationCap, Mail, Phone, Camera, AlertTriangle,
} from 'lucide-react';
import { downloadCSV } from '../../utils/format.js';
import { useToast } from '../../context/ToastContext.jsx';

export default function ClassOverviewModal({
  cls, students, classMembers, records, teachers, onClose,
}) {
  const toast = useToast();

  /* ══════════════════════════════════════════════════════
     ROSTER — merges classMembers + students.classIds
     ══════════════════════════════════════════════════════ */
  const roster = useMemo(() => {
    if (!cls) return [];
    const map = new Map();

    /* 1. From classMembers */
    const members = classMembers?.[cls.id] || {};
    Object.entries(members).forEach(([uid, m]) => {
      const s = students[uid] || {};
      map.set(uid, {
        uid,
        fullName:     s.fullName     || m.studentName || '—',
        studentId:    s.studentId    || m.studentId   || '—',
        email:        s.email        || m.email       || '—',
        phone:        s.phone        || '—',
        rfidUid:      s.rfidUid      || m.rfidUid     || '—',
        parentName:   s.parentName   || '—',
        parentPhone:  s.parentPhone  || '—',
        parentEmail:  s.parentEmail  || '—',
        status:       m.status       || s.status      || 'pending',
        joinedAt:     m.joinedAt     || s.createdAt,
        hasFacePhoto: Array.isArray(s.faceDescriptor) && s.faceDescriptor.length === 128,
      });
    });

    /* 2. From students.classIds (legacy) */
    Object.values(students || {}).forEach(s => {
      if (!s.uid || map.has(s.uid)) return;
      if (s.classIds?.[cls.id]) {
        map.set(s.uid, {
          uid: s.uid,
          fullName:     s.fullName    || '—',
          studentId:    s.studentId   || '—',
          email:        s.email       || '—',
          phone:        s.phone       || '—',
          rfidUid:      s.rfidUid     || '—',
          parentName:   s.parentName  || '—',
          parentPhone:  s.parentPhone || '—',
          parentEmail:  s.parentEmail || '—',
          status:       s.status      || 'pending',
          joinedAt:     s.createdAt,
          hasFacePhoto: Array.isArray(s.faceDescriptor) && s.faceDescriptor.length === 128,
        });
      }
    });

    /* 3. Enrich with attendance summary */
    const allRecs = Object.values(records || {});
    return Array.from(map.values())
      .map(s => {
        const myRecs = allRecs.filter(
          r => r.classId === cls.id && r.studentUid === s.uid
        );
        const verified = myRecs.filter(r => r.verificationStatus === 'verified');
        const rejected = myRecs.filter(r => r.verificationStatus === 'rejected');
        const lastVerified = verified
          .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))[0];
        const rate = myRecs.length > 0
          ? Math.round((verified.length / myRecs.length) * 100)
          : 0;

        return {
          ...s,
          totalRecords:    myRecs.length,
          attendanceCount: verified.length,
          rejectedCount:   rejected.length,
          rate,
          attendanceStatus:
            verified.length > 0 ? 'present'
            : rejected.length > 0 ? 'rejected-only'
            : 'absent',
          lastPresent:     lastVerified?.date || null,
          lastPresentTime: (lastVerified?.time || '').slice(0, 8),
        };
      })
      .sort((a, b) => (a.fullName || '').localeCompare(b.fullName || ''));
  }, [cls, students, classMembers, records]);

  /* ══════════════════════════════════════════════════════
     STATS
     ══════════════════════════════════════════════════════ */
  const stats = useMemo(() => {
    const total    = roster.length;
    const active   = roster.filter(s => s.status === 'active').length;
    const pending  = roster.filter(s => s.status === 'pending').length;
    const rejected = roster.filter(s => s.status === 'rejected').length;
    const withFace = roster.filter(s => s.hasFacePhoto).length;
    const present  = roster.filter(s => s.attendanceStatus === 'present').length;
    const absent   = total - present;
    const rate     = total > 0 ? Math.round((present / total) * 100) : 0;
    return { total, active, pending, rejected, withFace, present, absent, rate };
  }, [roster]);

  /* ══════════════════════════════════════════════════════
     CSV EXPORT
     ══════════════════════════════════════════════════════ */
  const exportCSV = () => {
    if (roster.length === 0) {
      toast('Nothing to export', 'This class has no students yet.', 'warn');
      return;
    }
    const rows = [
      [
        'Course Code', 'Class', 'Student ID', 'Full Name', 'Email', 'Phone',
        'RFID UID', 'Parent Name', 'Parent Phone', 'Parent Email',
        'Registered At', 'Registration Status', 'Face Photo',
        'Verified Records', 'Rejected Records', 'Total Records', 'Attendance Rate',
        'Attendance Status', 'Last Present',
      ],
      ...roster.map(s => [
        cls.courseCode || '', cls.name || '',
        s.studentId, s.fullName, s.email, s.phone, s.rfidUid,
        s.parentName, s.parentPhone, s.parentEmail,
        s.joinedAt ? new Date(s.joinedAt).toLocaleString() : '—',
        s.status,
        s.hasFacePhoto ? 'Yes' : 'No',
        s.attendanceCount, s.rejectedCount, s.totalRecords, `${s.rate}%`,
        s.attendanceStatus === 'present'
          ? 'Present'
          : s.attendanceStatus === 'rejected-only' ? 'Rejected only' : 'Absent',
        s.lastPresent ? `${s.lastPresent} ${s.lastPresentTime}` : '—',
      ]),
    ];
    const safeName = (cls.courseCode || 'class').replace(/[^A-Za-z0-9_-]/g, '');
    downloadCSV(
      `${safeName}_students_${new Date().toISOString().slice(0, 10)}.csv`,
      rows
    );
    toast('Exported CSV', `${roster.length} students downloaded.`, 'success');
  };

  /* ══════════════════════════════════════════════════════
     PDF EXPORT
     ══════════════════════════════════════════════════════ */
  const exportPDF = () => {
    if (roster.length === 0) {
      toast('Nothing to export', 'This class has no students yet.', 'warn');
      return;
    }
    try {
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageWidth  = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const today = new Date();

      /* Header */
      doc.setFillColor(15, 37, 71);
      doc.rect(0, 0, pageWidth, 26, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(16);
      doc.setFont('helvetica', 'bold');
      doc.text('ISHURIbox', 14, 11);
      doc.setFontSize(8.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(180, 200, 230);
      doc.text('Class Roster & Attendance', 14, 16.5);
      doc.setFontSize(9);
      doc.setTextColor(255, 255, 255);
      doc.text(cls.name, pageWidth - 14, 11, { align: 'right' });
      doc.setFontSize(8);
      doc.setTextColor(180, 200, 230);
      doc.text(
        `${cls.courseCode || ''}  ·  ${cls.teacherName || ''}  ·  ${today.toLocaleDateString()}`,
        pageWidth - 14, 16.5, { align: 'right' }
      );

      /* Summary */
      doc.setFontSize(9);
      doc.setTextColor(80, 100, 130);
      doc.text(
        `Total: ${stats.total}  ·  Active: ${stats.active}  ·  Pending: ${stats.pending}  ·  ` +
        `Present: ${stats.present}  ·  Absent: ${stats.absent}  ·  Rate: ${stats.rate}%`,
        14, 33
      );

      /* Table */
      autoTable(doc, {
        startY: 37,
        head: [['#', 'Student', 'Student ID', 'Email', 'Phone', 'RFID', 'Registered', 'Reg. Status', 'Face', 'Attendance', 'Last Present']],
        body: roster.map((s, i) => [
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
        theme: 'grid',
        styles: { fontSize: 7.5, cellPadding: 2, overflow: 'linebreak', lineColor: [226, 232, 240], lineWidth: 0.15 },
        headStyles: { fillColor: [15, 37, 71], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.5 },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: {
          0:  { cellWidth: 7,  halign: 'center' },
          1:  { cellWidth: 36 },
          2:  { cellWidth: 20 },
          3:  { cellWidth: 44 },
          4:  { cellWidth: 26 },
          5:  { cellWidth: 26 },
          6:  { cellWidth: 22 },
          7:  { cellWidth: 18, halign: 'center' },
          8:  { cellWidth: 12, halign: 'center' },
          9:  { cellWidth: 30, halign: 'center' },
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
          const pageNum = doc.internal.getNumberOfPages();
          const footerY = pageHeight - 8;
          doc.setDrawColor(226, 232, 240);
          doc.setLineWidth(0.2);
          doc.line(14, footerY - 4, pageWidth - 14, footerY - 4);
          doc.setFontSize(7.5);
          doc.setTextColor(120, 130, 150);
          doc.text(`Generated ${today.toLocaleString()}  ·  ISHURIbox`, 14, footerY);
          doc.text(`Page ${pageNum}`, pageWidth - 14, footerY, { align: 'right' });
        },
      });

      const safeName = (cls.courseCode || 'class').replace(/[^A-Za-z0-9_-]/g, '');
      doc.save(`${safeName}_roster_${today.toISOString().slice(0, 10)}.pdf`);
      toast('Exported PDF', `${roster.length} students.`, 'success');
    } catch (e) {
      console.error('[ClassOverview] PDF failed:', e);
      toast('PDF failed', e.message || 'Try again.', 'error');
    }
  };

  if (!cls) return null;

  return (
    <Modal
      title={`${cls.name} — ${cls.courseCode || ''}`}
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>Close</button>
          <button className="btn btn-outline" onClick={exportCSV} disabled={roster.length === 0} style={{ gap: 6 }}>
            <FileDown size={14} /> CSV
          </button>
          <button className="btn btn-primary" onClick={exportPDF} disabled={roster.length === 0} style={{ gap: 6 }}>
            <FileText size={14} /> PDF
          </button>
        </>
      }
    >
      {/* Class info pills */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 18 }}>
        <InfoPill Icon={Users}         label="Teacher"    value={cls.teacherName || '—'} />
        <InfoPill Icon={GraduationCap} label="Course"     value={`${cls.courseName} (${cls.courseCode})`} />
        <InfoPill Icon={Calendar}      label="Schedule"   value={cls.schedule || '—'} />
        <InfoPill Icon={Users}         label="Department" value={cls.department || '—'} />
      </div>

      {/* Mini stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 8, marginBottom: 18 }}>
        <MiniStat label="Total"      value={stats.total}  tone="navy" />
        <MiniStat label="Active"     value={stats.active} tone="green" />
        <MiniStat label="Pending"    value={stats.pending} tone="orange" />
        <MiniStat label="Present"    value={stats.present} tone="green" />
        <MiniStat label="Absent"     value={stats.absent} tone="red" />
        <MiniStat label="With photo" value={`${stats.withFace}/${stats.total}`} tone="blue" />
        <MiniStat label="Rate"       value={`${stats.rate}%`}
          tone={stats.rate >= 75 ? 'green' : stats.rate >= 50 ? 'orange' : 'red'} />
      </div>

      {/* Roster table */}
      <div style={{ overflowX: 'auto', borderRadius: 10, border: '1px solid var(--gray-200)' }}>
        <table className="tbl">
          <thead>
            <tr>
              <th>Student</th><th>ID</th><th>Email / Phone</th><th>RFID</th>
              <th>Registered</th><th>Reg. Status</th><th>Face</th><th>Attendance</th>
            </tr>
          </thead>
          <tbody>
            {roster.length === 0 && (
              <tr>
                <td colSpan="8" style={{ textAlign: 'center', padding: 40, color: 'var(--gray-500)' }}>
                  <Users size={32} style={{ marginBottom: 10, opacity: 0.3 }} />
                  <div style={{ fontWeight: 600, color: 'var(--navy-800)' }}>No students registered in this class yet</div>
                  <div className="small" style={{ marginTop: 4 }}>Share the registration link to add students.</div>
                </td>
              </tr>
            )}
            {roster.map(s => (
              <tr key={s.uid}>
                <td>
                  <div className="row" style={{ gap: 8 }}>
                    <Avatar name={s.fullName} size={26} />
                    <span style={{ fontWeight: 600 }}>{s.fullName}</span>
                  </div>
                </td>
                <td className="mono small">{s.studentId}</td>
                <td className="small" style={{ lineHeight: 1.5 }}>
                  <div className="row" style={{ gap: 5 }}>
                    <Mail size={10} style={{ color: 'var(--gray-400)', flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 180 }}>{s.email}</span>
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
                    <span className="badge green" title="Face descriptor registered"><Camera size={10} /> ✓</span>
                  ) : (
                    <span className="badge red" title="No face photo — attendance will fail"><AlertTriangle size={10} /></span>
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
                  {s.lastPresent && (
                    <div className="muted" style={{ fontSize: 10.5, marginTop: 2 }}>
                      Last: {s.lastPresent}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="small muted" style={{ marginTop: 14, lineHeight: 1.6 }}>
        <b>Attendance status</b> counts only verified records for this class — a student shows
        <b> Present</b> if they have at least one verified attendance, otherwise <b>Absent</b>.
      </div>
    </Modal>
  );
}

function InfoPill({ Icon, label, value }) {
  return (
    <div style={{ padding: '10px 12px', background: 'var(--gray-50)', borderRadius: 8, border: '1px solid var(--gray-200)' }}>
      <div className="row" style={{ gap: 6, marginBottom: 3 }}>
        <Icon size={11} style={{ color: 'var(--gray-500)' }} />
        <span className="small muted" style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.05em' }}>{label}</span>
      </div>
      <div className="small" style={{ fontWeight: 600, color: 'var(--navy-800)' }}>{value}</div>
    </div>
  );
}

function MiniStat({ label, value, tone = 'navy' }) {
  const colors = {
    navy:   { bg: 'var(--navy-800)', fg: '#fff' },
    green:  { bg: 'var(--green)',    fg: '#fff' },
    orange: { bg: 'var(--orange)',   fg: '#fff' },
    red:    { bg: 'var(--red)',      fg: '#fff' },
    blue:   { bg: 'var(--blue-500)', fg: '#fff' },
  };
  const c = colors[tone] || colors.navy;
  return (
    <div style={{ padding: '10px 12px', background: c.bg, borderRadius: 8, color: c.fg, textAlign: 'center' }}>
      <div style={{ fontSize: 20, fontWeight: 800, lineHeight: 1.1 }}>{value}</div>
      <div style={{ fontSize: 10, opacity: 0.85, textTransform: 'uppercase', letterSpacing: '.05em', marginTop: 3, fontWeight: 600 }}>{label}</div>
    </div>
  );
}