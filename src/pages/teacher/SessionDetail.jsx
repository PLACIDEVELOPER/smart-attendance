import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ref, get } from 'firebase/database';              // ← NEW: for fallback
import { rtdb } from '../../services/firebase.js';          // ← NEW: for fallback
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { useDB } from '../../context/DBContext.jsx';
import AppLayout from '../../components/AppLayout.jsx';
import { Card, Stat, StatusBadge, Empty, Avatar } from '../../components/ui.jsx';
import { teacherNav } from './_nav.js';
import { useToast } from '../../context/ToastContext.jsx';
import {
  emitHardwareScan,
  onHardwareScan,
  subscribeToHardwareEvents,
  pushHardwareResponse,
  cleanupHardwareEvent,
} from '../../services/hardware.js';
import {
  setSessionStatus,
  findStudentByRfid,
  isStudentInClass,
  classRoster,
  createAttendanceRecord,
  finalizeUnknownCard,
} from '../../services/attendance.js';
import { pushNotification } from '../../services/notifications.js';
import {
  loadFaceModels,
  descriptorFromBase64,
  verifyFace,
  descriptorFromArray,
  shrinkBase64,
  isValidImageBase64,
} from '../../services/faceRecognition.js';
import { downloadCSV } from '../../utils/format.js';
import {
  ArrowLeft, Pause, Play, Square,
  CheckCircle2, XCircle,
  ScanLine, Loader,
  ShieldCheck, ShieldX, Upload, FileDown, FileText,
} from 'lucide-react';

export default function SessionDetail() {
  const ctx = useDB();                    // ← FIX: keep the return value
  const { id } = useParams();
  const toast = useToast();
  const deviceId = 'CLASSROOM_01';

  /* ─── SESSION RESOLUTION — cache first, then Firebase fallback ───
     FIX: reads from ctx (same source as Sessions list) instead of db.get()
     Also falls back to a direct Firebase fetch if the cache misses,
     which handles the race when DBContext hasn't synced yet. */
  const [session, setSession] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionError, setSessionError] = useState(null);

  // Read from DBContext cache on every render (reactive via useDB)
  const cachedSession = ctx.get(`attendanceSessions/${id}`);

  useEffect(() => {
    // 1. If cache has it — use immediately, no fetch
    if (cachedSession) {
      setSession(cachedSession);
      setSessionLoading(false);
      setSessionError(null);
      return;
    }

    // 2. Cache miss — try a direct Firebase read (handles race + newly-created)
    let cancelled = false;
    (async () => {
      try {
        const snap = await get(ref(rtdb, `attendanceSessions/${id}`));
        if (cancelled) return;
        if (snap.exists()) {
          setSession(snap.val());
          setSessionError(null);
        } else {
          setSession(null);
          setSessionError({ code: 'NOT_FOUND', message: `Session ID: ${id}` });
        }
      } catch (e) {
        if (cancelled) return;
        console.error('[SessionDetail] fallback fetch failed:', e);
        setSession(null);
        setSessionError({ code: e?.code || 'FETCH_ERROR', message: e?.message || 'Could not load session' });
      } finally {
        if (!cancelled) setSessionLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [id, cachedSession]);

  /* ─── Other session-scoped data ─── */
  const [rfidInput, setRfidInput] = useState('');
  const [scanLog, setScanLog] = useState([]);
  const [processing, setProcessing] = useState(null);
  const [subStatus, setSubStatus] = useState('checking');

  const students = ctx.get('students') || {};
  const records = useMemo(
    () => Object.values(ctx.get('attendanceRecords') || {}).filter(r => r.sessionId === id),
    [ctx, id]
  );

  const roster = useMemo(
    () => session ? classRoster(session.classId) : [],
    [session?.classId, students]
  );

  const verified = records.filter(r => r.verificationStatus === 'verified');
  const failed = records.filter(r => r.verificationStatus === 'rejected');
  const presentUids = new Set(verified.map(r => r.studentUid));
  const absent = roster.filter(s => !presentUids.has(s.uid) && s.status !== 'rejected');
  const rate = roster.length ? Math.round((presentUids.size / roster.length) * 100) : 0;

  const simDefaultUid = useMemo(() => {
    const withFace = roster.find(s => Array.isArray(s.faceDescriptor) && s.faceDescriptor.length === 128);
    const first = withFace || roster[0];
    return first?.rfidUid || 'A4:B2:C9:21';
  }, [roster]);

  /* Preload face models */
  useEffect(() => {
    loadFaceModels().catch(e => {
      console.warn('[SessionDetail] face model preload failed:', e.message);
    });
  }, []);

  /* Diagnostic state log */
  useEffect(() => {
    console.log('[SessionDetail] state:', {
      urlId: id,
      sessionExists: !!session,
      sessionId: session?.id,
      sessionStatus: session?.status,
      deviceId,
      studentsLoaded: Object.keys(students).length,
      recordsCount: records.length,
      sessionLoading,
      sessionError,
    });
  }, [id, session, deviceId, students, records.length, sessionLoading, sessionError]);

  /* ══════════════════════════════════════════════════════
     handleHardwareEvent — unchanged logic (same as your current file)
     ══════════════════════════════════════════════════════ */
  const handleHardwareEvent = async (event) => {
    if (!session) return;
    const isSim = !!event.__simulated;

    const logEntry = (ok, msg) => {
      setScanLog(l => [
        { ok, msg: `${isSim ? '[SIM] ' : ''}${msg}`, at: new Date().toLocaleTimeString() },
        ...l,
      ].slice(0, 8));
    };

    if (session.status === 'closed') {
      if (!isSim) {
        await pushHardwareResponse(event.key, {
          status: 'session_closed',
          lcd_line1: 'Session closed',
          lcd_line2: 'See teacher',
        });
        await cleanupHardwareEvent(deviceId, event.key);
      }
      logEntry(false, 'Session closed — scan rejected');
      return;
    }
    if (session.status === 'paused') {
      if (!isSim) {
        await pushHardwareResponse(event.key, {
          status: 'session_paused',
          lcd_line1: 'Session paused',
          lcd_line2: 'See teacher',
        });
        await cleanupHardwareEvent(deviceId, event.key);
      }
      logEntry(false, 'Session paused — scan rejected');
      return;
    }

    if (!event.imageBase64 || !isValidImageBase64(event.imageBase64)) {
      if (!isSim) {
        await pushHardwareResponse(event.key, {
          status: 'failed',
          reason: 'NO_IMAGE',
          lcd_line1: 'Camera error',
          lcd_line2: 'Try again',
        });
        await cleanupHardwareEvent(deviceId, event.key);
      }
      logEntry(false, `No valid image from ${event.rfidUid}`);
      toast('Camera error', 'No valid image received from the reader.', 'error');
      return;
    }

    const student = findStudentByRfid(event.rfidUid);
    if (!student) {
      if (!isSim) {
        await pushHardwareResponse(event.key, {
          status: 'unknown_card',
          lcd_line1: 'Unknown card',
          lcd_line2: 'See teacher',
        });
        await cleanupHardwareEvent(deviceId, event.key);
        finalizeUnknownCard({ rfidUid: event.rfidUid, session, deviceId });
      }
      logEntry(false, `Unknown card ${event.rfidUid}`);
      toast('Unknown card', `${event.rfidUid} is not registered.`, 'error');
      return;
    }

    const displayName =
      student.fullName || student.name || student.displayName || student.studentName || 'Student';
    const firstName = displayName.split(' ')[0];

    if (!isStudentInClass(student.uid, session.classId)) {
      if (!isSim) {
        await pushHardwareResponse(event.key, {
          status: 'not_enrolled',
          studentName: displayName,
          lcd_line1: 'Not in this class',
          lcd_line2: firstName.substring(0, 16),
        });
        await cleanupHardwareEvent(deviceId, event.key);
      }
      logEntry(false, `${displayName} not in this class`);
      toast('Not enrolled', `${displayName} is not in this class.`, 'error');
      return;
    }

    if (!student.faceDescriptor || !Array.isArray(student.faceDescriptor) || student.faceDescriptor.length !== 128) {
      if (!isSim) {
        await pushHardwareResponse(event.key, {
          status: 'no_photo',
          studentName: displayName,
          lcd_line1: 'No photo on file',
          lcd_line2: 'Update online',
        });
        await cleanupHardwareEvent(deviceId, event.key);
      }
      logEntry(false, `${displayName} has no face photo`);
      toast('No profile photo', `${displayName} hasn't registered a face.`, 'error');
      return;
    }

    setProcessing({ student, imageBase64: event.imageBase64, result: null, eventKey: event.key });
    logEntry(true, `Card ${event.rfidUid} → ${displayName}`);

    const setResultForThisEvent = (updater) => {
      setProcessing(p => (p && p.eventKey === event.key) ? updater(p) : p);
    };

    try {
      const liveDescriptor = await descriptorFromBase64(event.imageBase64);

      if (!liveDescriptor) {
        if (!isSim) {
          await pushHardwareResponse(event.key, {
            status: 'failed',
            reason: 'NO_FACE_IN_IMAGE',
            studentName: displayName,
            lcd_line1: 'Come close',
            lcd_line2: 'to camera',
          });
        }

        setResultForThisEvent(p => ({
          ...p,
          result: {
            match: false,
            distance: Infinity,
            confidence: 0,
            message: 'No face detected in the captured image.',
          },
        }));

        logEntry(false, `No face in image for ${displayName}`);
        toast('No face detected', 'Ask the student to face the camera directly.', 'error');
        return;
      }

      const storedDescriptor = descriptorFromArray(student.faceDescriptor);
      const result = verifyFace(liveDescriptor, storedDescriptor, { threshold: 0.45 });

      console.info(
        `[SessionDetail] face verify — ${displayName}: ` +
        `distance=${result.distance}, confidence=${result.confidence}%, match=${result.match}`
      );

      const auditImage = await shrinkBase64(event.imageBase64, 240, 0.7);

      if (result.match) {
        const record = await createAttendanceRecord({
          session,
          student,
          rfidUid: student.rfidUid,
          verificationMethod: 'RFID + Face Recognition',
          verificationStatus: 'verified',
          deviceId: event.deviceId || deviceId,
          note: `Face distance ${result.distance}, confidence ${result.confidence}%`,
        });

        if (auditImage && record?.id) {
          try {
            const { ref: rtRef, update } = await import('firebase/database');
            const { rtdb: rRef } = await import('../../services/firebase.js');
            await update(rtRef(rRef, `attendanceRecords/${record.id}`), { auditImage });
          } catch (e) {
            console.warn('[SessionDetail] auditImage save failed:', e.message);
          }
        }

        if (!isSim) {
          const timeStr = (record?.time || '00:00').slice(0, 5);
          await pushHardwareResponse(event.key, {
            status: 'verified',
            studentName: displayName,
            confidence: result.confidence,
            lcd_line1: `Verified: ${firstName}`.substring(0, 16),
            lcd_line2: `${timeStr} - Present`.substring(0, 16),
          });
        }

        try {
          await pushNotification({
            toUid: student.uid,
            title: 'Attendance recorded',
            message: `Your attendance for ${session.course} on ${session.date} has been recorded at ${(record?.time || '').slice(0, 5)}.`,
            type: 'success',
            meta: { sessionId: session.id, recordId: record?.id },
          });

          if (student.parentEmail) {
            const notif = {
              toEmail: student.parentEmail,
              toName: student.parentName,
              title: `${firstName} is present in ${session.course}`,
              message: `Your student ${displayName} recorded attendance for ${session.course} on ${session.date} at ${(record?.time || '').slice(0, 5)}. Verification: RFID + Face Recognition.`,
              type: 'success',
              meta: { sessionId: session.id, studentUid: student.uid },
            };
            if (student.parentUid) notif.toUid = student.parentUid;
            await pushNotification(notif);
          }
        } catch (e) {
          console.warn('[SessionDetail] notification failed:', e.message);
        }

        setResultForThisEvent(p => ({ ...p, result, record }));
        logEntry(true, `✓ ${displayName} — ${result.confidence}% confidence`);
        toast('Verified', `${displayName} — ${result.confidence}%`, 'success');
      } else {
        await createAttendanceRecord({
          session,
          student,
          rfidUid: student.rfidUid,
          verificationMethod: 'RFID + Face Recognition',
          verificationStatus: 'rejected',
          deviceId: event.deviceId || deviceId,
          note: `FACE_MISMATCH: distance ${result.distance}, confidence ${result.confidence}%, threshold 0.55`,
        });

        if (!isSim) {
          await pushHardwareResponse(event.key, {
            status: 'failed',
            reason: 'FACE_MISMATCH',
            confidence: result.confidence,
            studentName: displayName,
            lcd_line1: 'Face mismatch',
            lcd_line2: 'Update photo online',
          });
        }

        try {
          await pushNotification({
            toUid: session.teacherId,
            title: 'Face verification failed',
            message: `${displayName}'s face did not match their registered photo (${result.confidence}% confidence).`,
            type: 'error',
            meta: { sessionId: session.id, studentUid: student.uid },
          });
        } catch {}

        setResultForThisEvent(p => ({ ...p, result }));
        logEntry(false, `✗ ${displayName} — ${result.confidence}% (mismatch)`);
        toast('Verification failed', `Face did not match — ${result.confidence}% confidence.`, 'error');
      }
    } catch (e) {
      console.error('[SessionDetail] face processing failed:', e);
      if (!isSim) {
        await pushHardwareResponse(event.key, {
          status: 'failed',
          reason: 'PROCESSING_ERROR',
          lcd_line1: 'System error',
          lcd_line2: 'See teacher',
        });
      }
      logEntry(false, `Processing error: ${e.message}`);
      toast('Verification error', e.message, 'error');
    } finally {
      if (!isSim) await cleanupHardwareEvent(deviceId, event.key);
    }
  };

  const handleRef = useRef(handleHardwareEvent);
  handleRef.current = handleHardwareEvent;

  /* ══════════════════════════════════════════════════════
     HARDWARE SUBSCRIPTION — with diagnostics
     ══════════════════════════════════════════════════════ */
  useEffect(() => {
    if (!session?.id) {
      console.warn('[SessionDetail] SUBSCRIPTION BLOCKED — no session.id yet');
      setSubStatus('blocked');
      return;
    }
    if (session.status !== 'active' && session.status !== 'paused') {
      console.warn(
        `[SessionDetail] SUBSCRIPTION BLOCKED — session.status is "${session.status}". ` +
        `Must be "active" or "paused".`
      );
      setSubStatus('blocked');
      return;
    }

    console.log(`[SessionDetail] ✓ SUBSCRIBING to hardwareEvents/${deviceId}`);
    setSubStatus('subscribed');

    const unsub = subscribeToHardwareEvents(
      deviceId,
      (event) => {
        console.log('[SessionDetail] ⚡ EVENT FROM HARDWARE:', {
          key: event?.key,
          rfidUid: event?.rfidUid,
          imageLength: event?.imageBase64?.length,
        });
        handleRef.current?.(event);
      },
      (error) => {
        console.error('[SessionDetail] SUBSCRIPTION ERROR:', error);
        setSubStatus('error');
      }
    );

    return () => {
      console.log(`[SessionDetail] unsubscribing from hardwareEvents/${deviceId}`);
      unsub();
    };
  }, [session?.id, session?.status, deviceId]);

  /* ══════════════════════════════════════════════════════
     SIMULATOR SUBSCRIPTION
     ══════════════════════════════════════════════════════ */
  useEffect(() => {
    const unsub = onHardwareScan((payload) => {
      const event = {
        key: `SIM-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        rfidUid: payload.rfidUid,
        imageBase64: payload.imageBase64,
        deviceId: payload.deviceId || deviceId,
        timestamp: payload.timestamp,
        __simulated: true,
      };
      handleRef.current?.(event);
    });
    return unsub;
  }, [deviceId]);

  /* ══════════════════════════════════════════════════════
     RENDER GUARDS — loading / not found
     ══════════════════════════════════════════════════════ */
  if (sessionLoading) {
    return (
      <AppLayout title="Loading session…" nav={teacherNav}>
        <Empty
          emoji="⏳"
          title="Loading session…"
          hint={`Looking up session ${id}`}
        />
      </AppLayout>
    );
  }

  if (!session) {
    return (
      <AppLayout title="Session not found" nav={teacherNav}>
        <div className="card">
          <div className="card-body">
            <Empty
              emoji="❓"
              title="This session does not exist"
              hint={
                sessionError?.code === 'PERMISSION_DENIED'
                  ? `Permission denied reading ${id}. Are you signed in?`
                  : `Session ID: ${id}${sessionError?.message ? ' — ' + sessionError.message : ''}`
              }
            />
            <div className="row" style={{ gap: 8, marginTop: 16, justifyContent: 'center' }}>
              <Link to="/teacher/sessions" className="btn btn-primary btn-sm">
                <ArrowLeft size={14} /> Back to sessions
              </Link>
              <button
                className="btn btn-outline btn-sm"
                onClick={() => window.location.reload()}
              >
                Reload page
              </button>
            </div>
            <div className="small muted" style={{ marginTop: 16, textAlign: 'center' }}>
              If this session was just activated, it may still be syncing.
              Try reloading in a few seconds.
            </div>
          </div>
        </div>
      </AppLayout>
    );
  }

  /* ══════════════════════════════════════════════════════
     Compute derived data
     ══════════════════════════════════════════════════════ */
  const allClasses = Object.values(ctx.get('classes') || {});
  const parentClass = allClasses.find(c => c.id === session.classId);
  const teacherName = session.teacherName || parentClass?.teacherName || 'Unknown teacher';

  /* ═══════════════ ACTION HANDLERS ═══════════════ */
  const submitManual = (e) => {
    e.preventDefault();
    if (!rfidInput.trim()) return;
    emitHardwareScan({ rfidUid: rfidInput.trim(), deviceId });
    setRfidInput('');
  };

  const handleSimulatedImageScan = (file, rfidUid) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result;
      const base64 = dataUrl.split(',')[1];
      emitHardwareScan({ rfidUid, imageBase64: base64, deviceId });
      toast('Simulated scan', `Verifying ${rfidUid}…`, 'info');
    };
    reader.readAsDataURL(file);
  };

  const setStatus = (s) => {
    setSessionStatus(session.id, s);
    toast(`Session ${s}`, `Attendance is now ${s}.`, s === 'closed' ? 'warn' : 'success');
  };

  /* CSV EXPORT */
  const exportCSV = () => {
    if (records.length === 0) {
      toast('Nothing to export', 'No records yet for this session.', 'warn');
      return;
    }
    const rows = [
      ['Attendance ID', 'Student ID', 'Student Name', 'Course', 'Date', 'Time', 'RFID UID', 'Verification Method', 'Status', 'Note'],
      ...records.map(r => [
        r.id, r.studentId, r.studentName, r.course, r.date, r.time,
        r.rfidUid, r.verificationMethod, r.verificationStatus, r.note || '',
      ]),
    ];
    downloadCSV(`attendance_${session.id}_${session.date}.csv`, rows);
    toast('Exported CSV', `${records.length} records downloaded.`, 'success');
  };

  /* PDF EXPORT */
  const exportPDF = () => {
    if (records.length === 0 && absent.length === 0) {
      toast('Nothing to export', 'No students or records in this session.', 'warn');
      return;
    }

    try {
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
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
      doc.text('Session Report', 14, 16.5);

      doc.setFontSize(9);
      doc.setTextColor(255, 255, 255);
      doc.text(session.course || session.className || 'Session', pageWidth - 14, 11, { align: 'right' });
      doc.setFontSize(8);
      doc.setTextColor(180, 200, 230);
      doc.text(
        `${session.date}  ·  ${session.startTime} – ${session.endTime}`,
        pageWidth - 14, 16.5, { align: 'right' }
      );

      doc.setFontSize(9);
      doc.setTextColor(80, 100, 130);
      doc.text(
        `Class: ${session.className || '—'}   ·   Course code: ${session.courseCode || '—'}   ·   Type: ${session.type || '—'}`,
        14, 33
      );
      doc.text(
        `Teacher: ${teacherName}   ·   Session status: ${(session.status || '').toUpperCase()}   ·   Generated: ${today.toLocaleString()}`,
        14, 39
      );

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.3);
      doc.line(14, 44, pageWidth - 14, 44);

      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 37, 71);
      doc.text(
        `Total: ${roster.length}    Present: ${presentUids.size}    Absent: ${absent.length}    Failed: ${failed.length}    Rate: ${rate}%`,
        14, 51
      );

      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 37, 71);
      doc.text('Attendance Records', 14, 61);

      autoTable(doc, {
        startY: 65,
        head: [['#', 'Student', 'Student ID', 'Time', 'RFID', 'Method', 'Status', 'Note']],
        body: records.map((r, i) => [
          String(i + 1),
          r.studentName || '—',
          r.studentId || '—',
          (r.time || '').slice(0, 8),
          r.rfidUid || '—',
          r.verificationMethod || '—',
          (r.verificationStatus || '').toUpperCase(),
          (r.note || '').slice(0, 60),
        ]),
        theme: 'grid',
        styles: {
          fontSize: 7.5, cellPadding: 2, overflow: 'linebreak',
          lineColor: [226, 232, 240], lineWidth: 0.15,
        },
        headStyles: {
          fillColor: [15, 37, 71],
          textColor: [255, 255, 255],
          fontStyle: 'bold', fontSize: 8,
        },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        columnStyles: {
          0: { cellWidth: 7,  halign: 'center' },
          1: { cellWidth: 42 },
          2: { cellWidth: 20 },
          3: { cellWidth: 18 },
          4: { cellWidth: 30 },
          5: { cellWidth: 42 },
          6: { cellWidth: 20, halign: 'center' },
          7: { cellWidth: 'auto' },
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.column.index === 6) {
            const v = String(data.cell.raw || '').toUpperCase();
            if (v === 'VERIFIED')      { data.cell.styles.textColor = [22, 163, 74]; data.cell.styles.fontStyle = 'bold'; }
            else if (v === 'REJECTED') { data.cell.styles.textColor = [220, 38, 38]; data.cell.styles.fontStyle = 'bold'; }
          }
        },
      });

      if (absent.length > 0) {
        const nextY = (doc.lastAutoTable?.finalY || 65) + 10;
        const needNewPage = nextY + 20 > pageHeight - 20;
        if (needNewPage) doc.addPage();

        const startY = needNewPage ? 20 : nextY;

        doc.setFontSize(10);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 37, 71);
        doc.text('Absent Students', 14, startY);

        autoTable(doc, {
          startY: startY + 4,
          head: [['#', 'Student', 'Student ID', 'Email', 'Phone', 'RFID', 'Face Photo']],
          body: absent.map((s, i) => [
            String(i + 1),
            s.fullName || '—',
            s.studentId || '—',
            s.email || '—',
            s.phone || '—',
            s.rfidUid || '—',
            (Array.isArray(s.faceDescriptor) && s.faceDescriptor.length === 128) ? '✓' : '✗',
          ]),
          theme: 'grid',
          styles: {
            fontSize: 7.5, cellPadding: 2, overflow: 'linebreak',
            lineColor: [226, 232, 240], lineWidth: 0.15,
          },
          headStyles: {
            fillColor: [220, 38, 38],
            textColor: [255, 255, 255],
            fontStyle: 'bold', fontSize: 8,
          },
          alternateRowStyles: { fillColor: [254, 242, 242] },
          columnStyles: {
            0: { cellWidth: 7,  halign: 'center' },
            1: { cellWidth: 45 },
            2: { cellWidth: 22 },
            3: { cellWidth: 55 },
            4: { cellWidth: 35 },
            5: { cellWidth: 35 },
            6: { cellWidth: 22, halign: 'center' },
          },
        });
      }

      const pageCount = doc.internal.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        const footerY = pageHeight - 8;
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.2);
        doc.line(14, footerY - 4, pageWidth - 14, footerY - 4);
        doc.setFontSize(7.5);
        doc.setTextColor(120, 130, 150);
        doc.text(
          `Session ${session.id}  ·  ${session.course || ''}  ·  ${session.date}`,
          14, footerY
        );
        doc.text(`Page ${i} of ${pageCount}`, pageWidth - 14, footerY, { align: 'right' });
      }

      const filename = `session_${(session.courseCode || session.id).replace(/[^A-Za-z0-9_-]/g, '')}_${session.date}.pdf`;
      doc.save(filename);
      toast('Exported PDF', `${records.length} records · ${filename}`, 'success');
    } catch (e) {
      console.error('[SessionDetail] PDF export failed:', e);
      toast('PDF export failed', e.message || 'Try again.', 'error');
    }
  };

  /* ═══════════════ RENDER ═══════════════ */
  return (
    <AppLayout
      title={`${session.course} — live session`}
      subtitle={`${session.className} · ${session.date} · ${session.startTime}`}
      nav={teacherNav}
    >
      <div className="row between wrap mb-3">
        <Link to="/teacher/sessions" className="btn btn-ghost btn-sm">
          <ArrowLeft size={14} /> All sessions
        </Link>
        <div className="row wrap" style={{ gap: 8 }}>
          {session.status === 'active' && (
            <button className="btn btn-outline btn-sm" onClick={() => setStatus('paused')}>
              <Pause size={14} /> Pause
            </button>
          )}
          {session.status === 'paused' && (
            <button className="btn btn-success btn-sm" onClick={() => setStatus('active')}>
              <Play size={14} /> Resume
            </button>
          )}
          {session.status !== 'closed' && (
            <button
              className="btn btn-danger btn-sm"
              onClick={() => {
                if (confirm('Close this session? Students will no longer be able to scan.')) {
                  setStatus('closed');
                }
              }}
            >
              <Square size={14} /> Close session
            </button>
          )}
          <button
            className="btn btn-outline btn-sm"
            onClick={exportCSV}
            style={{ gap: 6 }}
            disabled={records.length === 0}
          >
            <FileDown size={14} /> CSV
          </button>
          <button
            className="btn btn-navy btn-sm"
            onClick={exportPDF}
            style={{ gap: 6 }}
            disabled={records.length === 0 && absent.length === 0}
          >
            <FileText size={14} /> PDF
          </button>
        </div>
      </div>

      {/* DIAGNOSTIC BANNER */}
      {subStatus === 'blocked' && (
        <div
          style={{
            background: 'rgba(220, 38, 38, 0.1)',
            border: '1px solid var(--red)',
            borderRadius: 10,
            padding: 14,
            marginBottom: 16,
            color: 'var(--red-dark)',
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: 6 }}>
            ⚠ Hardware subscription is BLOCKED
          </div>
          <div className="small">
            Session status is <b>"{session.status}"</b>. The page only subscribes
            to hardware events when status is <b>"active"</b> or <b>"paused"</b>.
          </div>
          {session.status !== 'active' && session.status !== 'paused' && session.status !== 'closed' && (
            <div style={{ marginTop: 10 }}>
              <button
                className="btn btn-success btn-sm"
                onClick={() => setStatus('active')}
                style={{ gap: 6 }}
              >
                <Play size={14} /> Activate session now
              </button>
            </div>
          )}
        </div>
      )}

      <Card className="mb-3">
        <div className="card-body">
          <div className="row between wrap" style={{ gap: 16 }}>
            <div className="row" style={{ gap: 14 }}>
              <Avatar name={teacherName} size={48} />
              <div>
                <div className="small muted" style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.05em', fontWeight: 700 }}>
                  Session activated by
                </div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{teacherName}</div>
                <div className="small muted">
                  Started {session.startTime} · ends {session.endTime} · {session.type}
                  {' '}· <span className="mono">{session.id}</span>
                </div>
              </div>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <span
                className={`badge ${session.status === 'active' ? 'green' : session.status === 'paused' ? 'orange' : 'gray'}`}
                style={{ fontSize: 12 }}
              >
                {session.status === 'active' && <span className="pulse-dot" />}
                {session.status.toUpperCase()}
              </span>
            </div>
          </div>
        </div>
      </Card>

      <div className="grid grid-5">
        <Stat
          label="Students in class"
          value={roster.length}
          tone="navy"
          icon="🎓"
          meta={`${roster.filter(r => r.status === 'active').length} active`}
        />
        <Stat label="Present" value={presentUids.size} tone="green" icon="✅" />
        <Stat label="Absent" value={absent.length} tone="red" icon="❌" />
        <Stat label="Failed" value={failed.length} tone="orange" icon="⚠️" />
        <Stat
          label="Attendance rate"
          value={`${rate}%`}
          tone={rate >= 75 ? 'green' : rate >= 50 ? 'orange' : 'red'}
          icon="📈"
        />
      </div>

      <Card className="mt-3">
        <div className="card-body">
          <div className="row between" style={{ marginBottom: 8 }}>
            <div className="small muted" style={{ fontWeight: 600 }}>
              Live attendance progress
            </div>
            <div className="small" style={{ fontWeight: 700 }}>
              {presentUids.size} / {roster.length} present
            </div>
          </div>
          <div className="progress" style={{ height: 10 }}>
            <span
              style={{
                width: `${rate}%`,
                background: rate >= 75 ? 'var(--green)' : rate >= 50 ? 'var(--orange)' : 'var(--red)',
              }}
            />
          </div>
        </div>
      </Card>

      <div className="grid grid-2 mt-3">
        <div className="scanner-panel">
          <div className="row between">
            <div>
              <div className="row" style={{ gap: 8 }}>
                <ScanLine size={18} style={{ color: '#fff' }} />
                <h3 style={{ margin: 0 }}>RFID + Camera — {deviceId}</h3>
              </div>
              <div className="hint">
                ESP32-CAM uploads RFID + face image to Firebase · this page verifies
              </div>
            </div>
            {subStatus === 'subscribed' && (
              <span className="badge green" style={{ background: 'rgba(34,197,94,.18)', color: '#bbf7d0' }}>
                <span className="pulse-dot" /> Listening
              </span>
            )}
            {subStatus === 'blocked' && (
              <span className="badge red" style={{ background: 'rgba(220,38,38,.18)', color: '#fecaca' }}>
                ⚠ Blocked
              </span>
            )}
            {subStatus === 'error' && (
              <span className="badge red" style={{ background: 'rgba(220,38,38,.18)', color: '#fecaca' }}>
                ✗ Error
              </span>
            )}
            {subStatus === 'checking' && (
              <span className="badge orange" style={{ background: 'rgba(245,158,11,.18)', color: '#fde68a' }}>
                ⋯ Checking…
              </span>
            )}
          </div>

          <form className="scanner-input" onSubmit={submitManual}>
            <input
              value={rfidInput}
              onChange={e => setRfidInput(e.target.value)}
              placeholder="Type RFID UID (no image — will fail)"
            />
            <button className="btn btn-primary" type="submit">Scan</button>
          </form>

          <div className="mt-3" style={{
            padding: 12,
            borderRadius: 8,
            background: 'rgba(255,255,255,.06)',
            border: '1px solid rgba(255,255,255,.15)',
          }}>
            <div className="small" style={{ color: '#fff', fontWeight: 600, marginBottom: 8 }}>
              🧪 Simulation — pick a photo of the student
            </div>
            <div className="small" style={{ color: '#cbd5e1', marginBottom: 8, fontSize: 11 }}>
              Sim UID: <span className="mono">{simDefaultUid}</span>
            </div>
            <label
              className="btn btn-sm btn-block"
              style={{
                background: 'rgba(255,255,255,.12)',
                color: '#fff',
                border: '1px solid rgba(255,255,255,.25)',
                cursor: 'pointer',
                margin: 0,
              }}
            >
              <Upload size={13} />
              {' '}
              Upload face image & scan
              <input
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleSimulatedImageScan(file, simDefaultUid);
                  e.target.value = '';
                }}
              />
            </label>
          </div>

          <div className="mt-3 row wrap" style={{ gap: 6 }}>
            {['A4:B2:C9:21', 'B7:C1:D4:88', 'C3:E9:A2:47', 'D1:F4:B8:62'].map(uid => (
              <button
                key={uid}
                type="button"
                className="btn btn-sm"
                style={{
                  background: 'rgba(255,255,255,.1)',
                  color: '#fff',
                  border: '1px solid rgba(255,255,255,.2)',
                }}
                onClick={() => emitHardwareScan({ rfidUid: uid, deviceId })}
                title="Scan without image — will fail (for testing)"
              >
                {uid}
              </button>
            ))}
          </div>

          {scanLog.length > 0 && (
            <>
              <div className="divider" style={{ background: 'rgba(255,255,255,.15)' }} />
              <div style={{ maxHeight: 140, overflowY: 'auto' }}>
                {scanLog.map((s, i) => (
                  <div
                    key={i}
                    className="row between small"
                    style={{
                      color: s.ok ? '#bbf7d0' : '#fecaca',
                      padding: '3px 0',
                    }}
                  >
                    <span>
                      {s.ok
                        ? <CheckCircle2 size={11} style={{ marginRight: 4 }} />
                        : <XCircle size={11} style={{ marginRight: 4 }} />}
                      {s.msg}
                    </span>
                    <span style={{ opacity: .6 }}>{s.at}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <Card
          title="Face verification"
          subtitle="Camera on the reader captures and uploads each face"
        >
          {!processing && (
            <Empty
              emoji="📷"
              title="Waiting for a card scan"
              hint="The ESP32-CAM will upload an image automatically when a card is tapped."
            />
          )}

          {processing && (
            <div style={{ textAlign: 'center' }}>
              <img
                src={
                  processing.imageBase64?.startsWith('data:')
                    ? processing.imageBase64
                    : `data:image/jpeg;base64,${processing.imageBase64}`
                }
                alt="Captured face"
                style={{
                  width: '100%',
                  maxWidth: 320,
                  borderRadius: 12,
                  border: `3px solid ${
                    processing.result
                      ? processing.result.match
                        ? 'var(--green)'
                        : 'var(--red)'
                      : 'var(--gray-300)'
                  }`,
                  background: '#000',
                  margin: '0 auto',
                  display: 'block',
                }}
              />

              <div style={{ marginTop: 12, fontWeight: 700, fontSize: 15 }}>
                {processing.student.fullName || processing.student.name || 'Student'}
              </div>
              <div className="small muted">
                {processing.student.studentId || '—'} · card {processing.student.rfidUid || '—'}
              </div>

              {!processing.result && (
                <div
                  className="row"
                  style={{
                    justifyContent: 'center',
                    gap: 8,
                    marginTop: 14,
                    color: 'var(--blue-500)',
                    fontWeight: 600,
                  }}
                >
                  <Loader size={16} style={{ animation: 'spin 1s linear infinite' }} />
                  Verifying face…
                </div>
              )}

              {processing.result && (
                <div
                  style={{
                    marginTop: 16,
                    padding: 14,
                    borderRadius: 10,
                    background: processing.result.match
                      ? 'rgba(22,163,74,.08)'
                      : 'rgba(220,38,38,.08)',
                    border: `1px solid ${
                      processing.result.match ? 'var(--green)' : 'var(--red)'
                    }`,
                    textAlign: 'left',
                  }}
                >
                  <div
                    className="row"
                    style={{
                      justifyContent: 'center',
                      gap: 8,
                      fontWeight: 700,
                      marginBottom: 8,
                      color: processing.result.match
                        ? 'var(--green-dark)'
                        : 'var(--red-dark)',
                    }}
                  >
                    {processing.result.match ? (
                      <><ShieldCheck size={18} /> Face verified — attendance recorded</>
                    ) : (
                      <><ShieldX size={18} /> Face mismatch — attendance rejected</>
                    )}
                  </div>
                  <div className="small" style={{ textAlign: 'center', color: 'var(--gray-600)' }}>
                    Confidence: <b>{processing.result.confidence}%</b>
                    {' · '}Distance:{' '}
                    <b>
                      {typeof processing.result.distance === 'number' && isFinite(processing.result.distance)
                        ? processing.result.distance.toFixed(3)
                        : '∞'}
                    </b>
                    {' · '}Threshold: <b>0.55</b>
                  </div>
                  {!processing.result.match && (
                    <div className="small" style={{ marginTop: 8, color: 'var(--orange-dark)', textAlign: 'center' }}>
                      <b>LCD shown:</b> "Face mismatch / Update photo online"
                    </div>
                  )}
                </div>
              )}

              {processing.result && (
                <button
                  className="btn btn-outline btn-sm"
                  style={{ marginTop: 14 }}
                  onClick={() => setProcessing(null)}
                >
                  Dismiss
                </button>
              )}
            </div>
          )}
        </Card>
      </div>

      <Card
        className="mt-3"
        title="Live attendance table"
        subtitle="Updates in real time without refresh"
        flush
      >
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Student</th>
                <th>Time</th>
                <th>RFID</th>
                <th>Verification</th>
                <th>Status</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {records.length === 0 && (
                <tr><td colSpan="6">
                  <Empty emoji="📋" title="No records yet" hint="Scan an RFID card to begin." />
                </td></tr>
              )}
              {[...records]
                .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
                .map(r => (
                  <tr key={r.id}>
                    <td>
                      <div className="row">
                        <Avatar name={r.studentName} />
                        <b>{r.studentName}</b>
                      </div>
                    </td>
                    <td>{r.time}</td>
                    <td className="mono small">{r.rfidUid}</td>
                    <td className="small">{r.verificationMethod}</td>
                    <td><StatusBadge status={r.verificationStatus} /></td>
                    <td className="small muted">{r.note || '—'}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card
        className="mt-3"
        title="Absent students"
        subtitle={`${absent.length} not yet marked present`}
        flush
      >
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Student</th>
                <th>Student ID</th>
                <th>RFID</th>
                <th>Face photo</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {absent.length === 0 && (
                <tr><td colSpan="5">
                  <Empty emoji="🎉" title="Everyone is present" />
                </td></tr>
              )}
              {absent.map(s => (
                <tr key={s.uid}>
                  <td>
                    <div className="row">
                      <Avatar name={s.fullName} />
                      {s.fullName}
                    </div>
                  </td>
                  <td className="mono">{s.studentId}</td>
                  <td className="mono small">{s.rfidUid}</td>
                  <td>
                    {Array.isArray(s.faceDescriptor) && s.faceDescriptor.length === 128 ? (
                      <span className="badge green">Registered</span>
                    ) : (
                      <span className="badge red">Missing</span>
                    )}
                  </td>
                  <td><StatusBadge status="pending" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>
    </AppLayout>
  );
}