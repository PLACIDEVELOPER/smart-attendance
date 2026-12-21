// src/services/notifications.js — Firebase RTDB + Brevo emails
import { ref, get, set, update, push, onValue } from 'firebase/database';
import { rtdb } from './firebase.js';
import {
  welcomeTeacher,
  welcomeStudent,
  welcomeParent,
  approvalStudent,
  sessionActivatedStudent,
  sessionActivatedParent,
  attendanceRecordedParent,
  marksPublishedStudent,      // ← NEW
  marksPublishedParent,       // ← NEW
} from './emailTemplates.js';

/* ==================================================================
   LIVE CACHE — synchronous reads for notificationsFor()
   ================================================================== */
let _all = {};
onValue(ref(rtdb, 'notifications'), (snap) => {
  _all = snap.exists() ? snap.val() : {};
});

/* ==================================================================
   LOW-LEVEL EMAIL SENDER (via /api/send-email → Brevo)
   ================================================================== */
async function sendEmail({ toEmail, toName, subject, message, html, theme = 'info' }) {
  if (!toEmail) return { status: 'skipped' };

  try {
    const res = await fetch('/api/send-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        toEmail,
        toName: toName || undefined,
        subject,
        message,
        html,
        theme,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error('[email] API failed:', res.status, data);
      return { status: 'failed', reason: data?.error || `HTTP ${res.status}` };
    }
    return { status: 'sent', id: data.messageId };
  } catch (e) {
    console.error('[email] network error:', e);
    return { status: 'failed', reason: e.message };
  }
}

/* ==================================================================
   PUBLIC: pushNotification (low-level primitive)
   ================================================================== */
export async function pushNotification({
  toUid = null, toEmail = null, toPhone = null, audience = null,
  title, message, type = 'info', meta = {}, toName = null,
  html = null,
}) {
  const newRef = push(ref(rtdb, 'notifications'));
  const id = newRef.key;

  const record = {
    id, toUid, toEmail, toPhone, audience,
    title, message, type, meta,
    read: false,
    createdAt: new Date().toISOString(),
    delivery: {
      inApp: 'sent',
      email: toEmail ? 'pending' : 'skipped',
      sms: toPhone ? 'simulated' : 'skipped',
    },
  };

  await set(newRef, record);

  if (toEmail) {
    const emailResult = await sendEmail({
      toEmail,
      toName: toName || meta?.toName || null,
      subject: title,
      message,
      html,
      theme: type,
    });

    update(ref(rtdb, `notifications/${id}/delivery`), {
      email: emailResult.status,
      emailId: emailResult.id || null,
      emailError: emailResult.reason || null,
    }).catch(console.error);
  }

  return id;
}

/* ==================================================================
   HIGH-LEVEL HELPERS — one per event
   ================================================================== */

/** 1. TEACHER WELCOME — after teacher registration */
export async function notifyWelcomeTeacher({ teacher }) {
  const dashboardUrl = `${window.location.origin}/teacher`;
  const tpl = welcomeTeacher({
    name: teacher.fullName || teacher.name,
    dashboardUrl,
  });
  const id = await pushNotification({
    toUid: teacher.uid,
    toEmail: teacher.email,
    toName: teacher.fullName || teacher.name,
    title: tpl.subject,
    message: tpl.text,
    html: tpl.html,
    type: 'success',
    meta: { event: 'teacher_welcome' },
  });
  console.info(`[notify] ✓ teacher welcome → ${teacher.email}`);
  return id;
}

/** 2. STUDENT WELCOME — after student registration (pending approval) */
export async function notifyWelcomeStudent({ student, className }) {
  const dashboardUrl = `${window.location.origin}/student`;
  const tpl = welcomeStudent({
    name: student.fullName,
    className,
    studentId: student.studentId,
    dashboardUrl,
  });
  const id = await pushNotification({
    toUid: student.uid,
    toEmail: student.email,
    toName: student.fullName,
    title: tpl.subject,
    message: tpl.text,
    html: tpl.html,
    type: 'info',
    meta: { event: 'student_welcome' },
  });
  console.info(`[notify] ✓ student welcome → ${student.email}`);
  return id;
}

/** 3. STUDENT APPROVAL — after teacher approves */
export async function notifyApprovalStudent({ student, className }) {
  const dashboardUrl = `${window.location.origin}/student`;
  const tpl = approvalStudent({
    name: student.fullName,
    className,
    dashboardUrl,
  });
  const id = await pushNotification({
    toUid: student.uid,
    toEmail: student.email,
    toName: student.fullName,
    title: tpl.subject,
    message: tpl.text,
    html: tpl.html,
    type: 'success',
    meta: { event: 'student_approved' },
  });
  console.info(`[notify] ✓ student approval → ${student.email}`);
  return id;
}

/**
 * 4. SESSION ACTIVATED — notify BOTH students and parents.
 * Reads roster from classMembers AND students.classIds (legacy fallback).
 * Parents deduped by email — one email per parent even if multiple children.
 */
export async function notifySessionActivated({ session, classDoc, students, classMembers }) {
  const dashboardUrl = `${window.location.origin}/student`;

  /* Merge roster from both sources */
  const recipients = new Map();
  Object.entries(classMembers || {}).forEach(([uid, m]) => {
    const s = students[uid];
    if (s) recipients.set(uid, { ...s, __membership: m });
  });
  Object.values(students || {}).forEach(s => {
    if (s.classIds?.[session.classId] && !recipients.has(s.uid)) {
      recipients.set(s.uid, s);
    }
  });

  console.info(
    `[notify] session activated — notifying ${recipients.size} student(s)…`
  );

  const parentEmails = new Set();
  let studentEmailsSent = 0;
  let parentEmailsSent = 0;
  let phoneOnlyParents = 0;
  let noContactParents = 0;

  for (const student of recipients.values()) {
    /* ── Student email ── */
    if (student.email) {
      try {
        const tpl = sessionActivatedStudent({
          name: student.fullName,
          className: session.className,
          course: session.course,
          date: session.date,
          startTime: session.startTime,
          endTime: session.endTime,
          dashboardUrl,
        });
        await pushNotification({
          toUid: student.uid,
          toEmail: student.email,
          toName: student.fullName,
          title: tpl.subject,
          message: tpl.text,
          html: tpl.html,
          type: 'info',
          meta: { event: 'session_activated_student', sessionId: session.id },
        });
        studentEmailsSent++;
      } catch (e) {
        console.error('[notify] student email failed:', student.email, e.message);
      }
    }

    /* ── Parent email (deduped + diagnostics) ── */
    if (student.parentEmail) {
      const key = student.parentEmail.toLowerCase();
      if (!parentEmails.has(key)) {
        parentEmails.add(key);
        try {
          const tpl = sessionActivatedParent({
            parentName: student.parentName,
            studentName: student.fullName,
            className: session.className,
            course: session.course,
            date: session.date,
            startTime: session.startTime,
            endTime: session.endTime,
          });
          await pushNotification({
            toUid: student.parentUid || null,
            toEmail: student.parentEmail,
            toName: student.parentName,
            title: tpl.subject,
            message: tpl.text,
            html: tpl.html,
            type: 'info',
            meta: {
              event: 'session_activated_parent',
              sessionId: session.id,
              studentUid: student.uid,
            },
          });
          parentEmailsSent++;
          console.info(
            `[notify] ✓ session-activated → parent ${student.parentEmail} (for ${student.fullName})`
          );
        } catch (e) {
          console.error('[notify] parent email failed:', student.parentEmail, e.message);
        }
      }
    } else if (student.parentPhone) {
      phoneOnlyParents++;
      console.info(
        `[notify] ⚠ parent of ${student.fullName} has phone only ` +
        `(${student.parentPhone}) — email skipped`
      );
    } else {
      noContactParents++;
      console.info(
        `[notify] ⚠ parent of ${student.fullName} has no contact info — email skipped`
      );
    }
  }

  console.info(
    `[notify] session activated summary — ` +
    `student emails: ${studentEmailsSent}, ` +
    `parent emails: ${parentEmailsSent}, ` +
    `phone-only parents: ${phoneOnlyParents}, ` +
    `no-contact parents: ${noContactParents}`
  );
}

/** 5. ATTENDANCE RECORDED — email to parent only */
export async function notifyAttendanceRecorded({ session, student, record }) {
  /* Guard: no contact info at all → skip */
  if (!student.parentEmail && !student.parentUid && !student.parentPhone) {
    console.info(
      `[notify] ⚠ attendance recorded — ${student.fullName} has no parent contact on file`
    );
    return null;
  }

  /* Phone-only parent — log and skip email */
  if (!student.parentEmail && !student.parentUid) {
    console.info(
      `[notify] ⚠ attendance recorded — parent of ${student.fullName} has phone only ` +
      `(${student.parentPhone}) — email skipped`
    );
    return null;
  }

  const tpl = attendanceRecordedParent({
    parentName: student.parentName,
    studentName: student.fullName,
    className: session.className || session.course,
    course: session.course,
    date: session.date,
    time: record.time?.slice(0, 5) || record.time,
    method: record.verificationMethod || 'RFID + QR Digital Identity',
  });

  const id = await pushNotification({
    toUid: student.parentUid || null,
    toEmail: student.parentEmail || null,
    toPhone: student.parentPhone || null,
    toName: student.parentName,
    title: tpl.subject,
    message: tpl.text,
    html: tpl.html,
    type: 'success',
    meta: {
      event: 'attendance_recorded_parent',
      sessionId: session.id,
      recordId: record.id,
    },
  });

  console.info(
    `[notify] ✓ attendance recorded → parent ${student.parentEmail} (for ${student.fullName})`
  );
  return id;
}

/** 6. PARENT WELCOME — after their child registers */
export async function notifyWelcomeParent({
  student, className, courseCode = '', teacherName = '',
}) {
  /* Guard: no contact info → skip with clear log */
  if (!student.parentEmail && !student.parentPhone) {
    console.info(
      `[notify] ⚠ parent welcome skipped for ${student.fullName} — ` +
      `no parentEmail or parentPhone on record`
    );
    return null;
  }

  /* Phone-only → log and skip */
  if (!student.parentEmail) {
    console.info(
      `[notify] ⚠ parent welcome skipped for ${student.fullName} — ` +
      `only phone on file (${student.parentPhone}), email required`
    );
    return null;
  }

  const tpl = welcomeParent({
    parentName: student.parentName,
    studentName: student.fullName,
    className,
    courseCode,
    teacherName,
  });

  const id = await pushNotification({
    toUid: student.parentUid || null,
    toEmail: student.parentEmail,
    toPhone: student.parentPhone || null,
    toName: student.parentName,
    title: tpl.subject,
    message: tpl.text,
    html: tpl.html,
    type: 'info',
    meta: {
      event: 'welcome_parent',
      studentUid: student.uid,
      studentName: student.fullName,
    },
  });

  console.info(
    `[notify] ✓ parent welcome → ${student.parentEmail} (parent of ${student.fullName})`
  );
  return id;
}

/* ==================================================================
   7. MARKS PUBLISHED — notify every student AND their parent
   ================================================================== */
export async function notifyMarksPublished({ assessment, students }) {
  if (!assessment || !assessment.results) {
    console.warn('[notify] marks — invalid assessment');
    return { studentEmailsSent: 0, parentEmailsSent: 0 };
  }

  const dashboardUrl = `${window.location.origin}/student`;
  const totalRecipients = Object.keys(assessment.results).length;

  console.info(
    `[notify] marks published — "${assessment.title}" (${assessment.examType}) → ` +
    `${totalRecipients} student(s)`
  );

  const parentEmails = new Set();
  let studentEmailsSent = 0;
  let parentEmailsSent = 0;
  let phoneOnlyParents = 0;
  let noContactParents = 0;
  let missingStudents = 0;

  for (const [uid, result] of Object.entries(assessment.results)) {
    const student = students[uid];
    if (!student) {
      missingStudents++;
      console.warn(`[notify] marks — student ${uid} not found in students node`);
      continue;
    }

    /* ── Student email ── */
    if (student.email) {
      try {
        const tpl = marksPublishedStudent({
          name: student.fullName,
          courseName: assessment.courseName,
          courseCode: assessment.courseCode,
          examType: assessment.examType,
          title: assessment.title,
          score: result.score,
          maxScore: assessment.maxScore,
          percentage: result.percentage,
          grade: result.grade,
          term: assessment.term,
        });
        await pushNotification({
          toUid: student.uid,
          toEmail: student.email,
          toName: student.fullName,
          title: tpl.subject,
          message: tpl.text,
          html: tpl.html,
          type: 'info',
          meta: {
            event: 'marks_published_student',
            assessmentId: assessment.id,
            grade: result.grade,
          },
        });
        studentEmailsSent++;
        console.info(
          `[notify] ✓ marks → student ${student.email} (${result.score}/${assessment.maxScore}, ${result.grade})`
        );
      } catch (e) {
        console.error('[notify] marks → student email failed:', student.email, e.message);
      }
    }

    /* ── Parent email (deduped + Kinyarwanda) ── */
    if (student.parentEmail) {
      const key = student.parentEmail.toLowerCase();
      if (!parentEmails.has(key)) {
        parentEmails.add(key);
        try {
          const tpl = marksPublishedParent({
            parentName: student.parentName,
            studentName: student.fullName,
            courseName: assessment.courseName,
            courseCode: assessment.courseCode,
            examType: assessment.examType,
            title: assessment.title,
            score: result.score,
            maxScore: assessment.maxScore,
            percentage: result.percentage,
            grade: result.grade,
            term: assessment.term,
          });
          await pushNotification({
            toUid: student.parentUid || null,
            toEmail: student.parentEmail,
            toName: student.parentName,
            title: tpl.subject,
            message: tpl.text,
            html: tpl.html,
            type: 'info',
            meta: {
              event: 'marks_published_parent',
              assessmentId: assessment.id,
              studentUid: student.uid,
              grade: result.grade,
            },
          });
          parentEmailsSent++;
          console.info(
            `[notify] ✓ marks → parent ${student.parentEmail} (for ${student.fullName}, grade ${result.grade})`
          );
        } catch (e) {
          console.error('[notify] marks → parent email failed:', student.parentEmail, e.message);
        }
      }
    } else if (student.parentPhone) {
      phoneOnlyParents++;
      console.info(
        `[notify] ⚠ marks — parent of ${student.fullName} has phone only ` +
        `(${student.parentPhone}) — email skipped`
      );
    } else {
      noContactParents++;
      console.info(
        `[notify] ⚠ marks — parent of ${student.fullName} has no contact info — email skipped`
      );
    }
  }

  console.info(
    `[notify] marks summary — "${assessment.title}" ` +
    `student emails: ${studentEmailsSent}, ` +
    `parent emails: ${parentEmailsSent}, ` +
    `phone-only: ${phoneOnlyParents}, ` +
    `no-contact: ${noContactParents}` +
    (missingStudents > 0 ? `, missing students: ${missingStudents}` : '')
  );

  return { studentEmailsSent, parentEmailsSent };
}

/* ==================================================================
   READ HELPERS
   ================================================================== */
export function notificationsFor(uid) {
  if (!uid) return [];
  return Object.values(_all)
    .filter(n => n.toUid === uid || (n.audience && n.audience.includes(uid)))
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export function unreadCountFor(uid) {
  return notificationsFor(uid).filter(n => !n.read).length;
}

/* ==================================================================
   MUTATIONS
   ================================================================== */
export function markRead(id) {
  update(ref(rtdb, `notifications/${id}`), { read: true }).catch(console.error);
}

export async function markAllReadForUser(uid) {
  const snap = await get(ref(rtdb, 'notifications'));
  if (!snap.exists()) return;
  const updates = {};
  Object.values(snap.val()).forEach(n => {
    if (n.toUid === uid && !n.read) updates[`notifications/${n.id}/read`] = true;
  });
  if (Object.keys(updates).length) await update(ref(rtdb), updates);
}