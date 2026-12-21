// src/services/emailTemplates.js
// All email content lives here so you can edit copy without touching logic.

const BRAND = {
  navy:   '#0f2547',
  blue:   '#2563eb',
  green:  '#16a34a',
  orange: '#ea8a04',
  red:    '#dc2626',
  gray:   '#64748b',
  bg:     '#f8fafc',
  border: '#e2e8f0',
};

/* ── Base shell used by every email ─────────────────────────── */
function shell({ title, subtitle = 'UniTrack', accent = BRAND.blue, body, cta }) {
  return `<!doctype html>
<html><body style="margin:0;padding:0;background:${BRAND.bg};font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.bg};padding:32px 16px;">
<tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 12px rgba(15,37,71,.08);">
  <tr><td style="background:${BRAND.navy};padding:20px 32px;">
    <table width="100%"><tr>
      <td>
        <div style="color:#fff;font-size:18px;font-weight:800;letter-spacing:-.02em;">ISHURIbox</div>
        <div style="color:rgba(255,255,255,.6);font-size:11px;text-transform:uppercase;letter-spacing:.08em;margin-top:2px;">${subtitle}</div>
      </td>
      <td align="right">
        <div style="width:32px;height:32px;border-radius:8px;background:rgba(255,255,255,.15);color:#fff;font-weight:800;font-size:13px;line-height:32px;text-align:center;">UT</div>
      </td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:32px;">
    <h1 style="margin:0 0 16px;font-size:20px;color:${BRAND.navy};">${title}</h1>
    ${body}
    ${cta ? `
      <div style="margin-top:28px;">
        <a href="${cta.url}" style="display:inline-block;background:${accent};color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;font-size:14px;font-weight:600;">${cta.label}</a>
      </div>
    ` : ''}
  </td></tr>
  <tr><td style="padding:20px 32px;background:${BRAND.bg};border-top:1px solid ${BRAND.border};">
    <p style="margin:0;font-size:11px;color:#94a3b8;line-height:1.6;">
      Automated message from ISHURIbox · Do not reply.<br />
      Contact your institution for support.
    </p>
  </td></tr>
</table>
</td></tr>
</table>
</body></html>`;
}

function para(text) {
  return `<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#475569;">${text}</p>`;
}

function details(rows) {
  return `
    <table cellpadding="0" cellspacing="0" style="width:100%;background:${BRAND.bg};border-radius:8px;padding:16px;margin:16px 0;">
      ${rows.map(([k, v]) => `
        <tr>
          <td style="padding:6px 0;font-size:12px;color:${BRAND.gray};text-transform:uppercase;letter-spacing:.04em;font-weight:600;width:40%;">${k}</td>
          <td style="padding:6px 0;font-size:14px;color:${BRAND.navy};font-weight:600;">${v}</td>
        </tr>
      `).join('')}
    </table>
  `;
}

function list(items) {
  return `<ul style="margin:0 0 16px;padding-left:20px;color:#475569;font-size:14px;line-height:1.8;">
    ${items.map(i => `<li>${i}</li>`).join('')}
  </ul>`;
}

/* ==================================================================
   1. TEACHER WELCOME
   ================================================================== */
export function welcomeTeacher({ name, dashboardUrl }) {
  const subject = `Welcome to ISHURIbox, ${name.split(' ')[0]}!`;
  const html = shell({
    title: `Welcome, ${name.split(' ')[0]} 👋`,
    subtitle: 'Teacher account ready',
    accent: BRAND.blue,
    body:
      para(`Your teacher account on <b>ISHURIbox</b> is ready.`) +
      para(`You can now:`) +
      list([
        'Create classes and generate registration links',
        'Activate attendance sessions with RFID + QR verification',
        'Track student attendance and verification in real time',
        'Notify parents automatically when sessions open',
      ]) +
      para(`<b>Sign in:</b> ${dashboardUrl}`),
    cta: { url: dashboardUrl, label: 'Open my dashboard' },
  });
  const text = `Welcome to ISHURIbox, ${name}!

Your teacher account is ready.

You can now:
- Create classes and generate registration links
- Activate attendance sessions with RFID + QR verification
- Track student attendance in real time
- Notify parents automatically

Sign in: ${dashboardUrl}

— ISHURIbox`;
  return { subject, html, text };
}

/* ==================================================================
   2. STUDENT WELCOME (pending approval)
   ================================================================== */
export function welcomeStudent({ name, className, studentId, dashboardUrl }) {
  const subject = `Your registration is pending — ${className}`;
  const html = shell({
    title: `Welcome, ${name.split(' ')[0]}!`,
    subtitle: 'Registration received',
    accent: BRAND.orange,
    body:
      para(`Your registration for <b>${className}</b> has been received.`) +
      details([
        ['Student ID', studentId],
        ['Registered for', className],
        ['Status', 'Pending approval'],
      ]) +
      para(`Your teacher will review and approve your registration shortly. You'll receive another email when you're approved.`),
    cta: { url: dashboardUrl, label: 'View my dashboard' },
  });
  const text = `Welcome to ISHURIbox, ${name}!

Your registration for ${className} has been received.
Student ID: ${studentId}
Status: Pending approval

Your teacher will review and approve your registration shortly.

View dashboard: ${dashboardUrl}

— ISHURIbox`;
  return { subject, html, text };
}

/* ==================================================================
   3. STUDENT APPROVAL
   ================================================================== */
export function approvalStudent({ name, className, dashboardUrl }) {
  const subject = `✅ You're approved for ${className}`;
  const html = shell({
    title: `You're in! 🎉`,
    subtitle: 'Registration approved',
    accent: BRAND.green,
    body:
      para(`Great news, ${name.split(' ')[0]}! Your registration for <b>${className}</b> has been approved.`) +
      para(`You can now:`) +
      list([
        'View the full class information',
        'Record attendance with RFID + QR verification',
        'Track your attendance history and percentage',
      ]) +
      para(`Your next step: attend class and scan your RFID card when your teacher activates attendance.`),
    cta: { url: dashboardUrl, label: 'Open my dashboard' },
  });
  const text = `You're approved, ${name}!

Your registration for ${className} has been approved.

You can now view the class, record attendance with RFID + QR, and track your history.

Dashboard: ${dashboardUrl}

— ISHURIbox`;
  return { subject, html, text };
}

/* ==================================================================
   4. SESSION ACTIVATED — to STUDENT
   ================================================================== */
export function sessionActivatedStudent({ name, className, course, date, startTime, endTime, dashboardUrl }) {
  const subject = `🔴 Attendance is live — ${course}`;
  const html = shell({
    title: 'Attendance is live now',
    subtitle: 'Session activated',
    accent: BRAND.green,
    body:
      para(`Hi ${name.split(' ')[0]}, your teacher has activated attendance for:`) +
      details([
        ['Class', className],
        ['Course', course],
        ['Date', date],
        ['Time', `${startTime} – ${endTime}`],
      ]) +
      para(`<b>How to record your attendance:</b>`) +
      list([
        'Tap your RFID card on the classroom reader',
        'A QR code will appear on the teacher\'s screen',
        'Scan it with your phone to verify your identity',
        'Your attendance is recorded instantly',
      ]),
    cta: { url: dashboardUrl, label: 'Open dashboard' },
  });
  const text = `Attendance is live for ${course}

Class: ${className}
Date: ${date}
Time: ${startTime} – ${endTime}

Tap your RFID card on the reader and scan the QR to record your attendance.

— ISHURIbox`;
  return { subject, html, text };
}

/* ==================================================================
   5. SESSION ACTIVATED — to PARENT (Kinyarwanda)
   ================================================================== */
export function sessionActivatedParent({ parentName, studentName, className, course, date, startTime, endTime }) {
  const subject = `📢 Isomo Riratangiye mu ishuri umwana wawe yigamo ${studentName.split(' ')[0]}`;
  const html = shell({
    title: 'Isomo ryatangiye',
    subtitle: 'Ubutumwa ku babyeyi',
    accent: BRAND.blue,
    body:
      para(`Mubyeyi / Murezi mwiza,`) +
      para(`Umwarimu wa <b>${studentName}</b> aherutse gutangiza gahunda yo kwandika abitabiriye isomo:`) +
      details([
        ['Umunyeshuri', studentName],
        ['Itsinda', className],
        ['Isomo', course],
        ['Itariki', date],
        ['Igihe', `${startTime} – ${endTime}`],
      ]) +
      para(`Muzabona ubutumwa bubikurikira igihe ${studentName.split(' ')[0]} azaba yanditse ko yitabiriye.`),
  });
  const text = `Isomo ryatangiye kubw'umwana wawe ${studentName}

Mubyeyi / Murezi mwiza,

Umwarimu wa ${studentName} aherutse gutangiza gahunda yo kwandika abitabiriye isomo:
Itsinda: ${className}
Isomo: ${course}
Itariki: ${date}
Igihe: ${startTime} – ${endTime}

Muzabona ubutumwa bubikurikira igihe umwana wawe azaba yanditse.

— ISHURIbox`;
  return { subject, html, text };
}

/* ==================================================================
   6. ATTENDANCE RECORDED — to PARENT (Kinyarwanda)
   ================================================================== */
export function attendanceRecordedParent({ parentName, studentName, className, course, date, time, method }) {
  const subject = `✅ ${studentName.split(' ')[0]} yitabiriye isomo rya ${course}`;
  const html = shell({
    title: 'Ubwitabire bwanditswe',
    subtitle: 'Ubutumwa ku babyeyi',
    accent: BRAND.green,
    body:
      para(`Mubyeyi / Murezi mwiza,`) +
      para(`Umwana wawe <b>${studentName}</b> yanditse ko yitabiriye isomo:`) +
      details([
        ['Umunyeshuri', studentName],
        ['Itsinda', className],
        ['Isomo', course],
        ['Itariki', date],
        ['Igihe yandikiwe', time],
        ['Uburyo bwo kugenzura', method],
        ['Uko bimeze', '<span style="color:' + BRAND.green + ';font-weight:700;">YITABIRIYE ✅</span>'],
      ]) +
      para(`Ubwitabire bwemejwe hakoreshejwe ikarita ya RFID (indangamuntu y'umubiri) n'ikoranabuhanga rya QR (indangamuntu y'ikoranabuhanga), bigaragaza ko ari umunyeshuri nyirizina.`),
  });
  const text = `${studentName} yitabiriye isomo rya ${course}

Mubyeyi / Murezi mwiza,

${studentName} yanditse ko yitabiriye isomo:
Itsinda: ${className}
Isomo: ${course}
Itariki: ${date}
Igihe: ${time}
Uburyo: ${method}
Uko bimeze: YITABIRIYE

— ISHURIbox`;
  return { subject, html, text };
}

/* ==================================================================
   7. WELCOME PARENT (when their child registers)
   — Kinyarwanda version
   ================================================================== */
export function welcomeParent({ parentName, studentName, className, courseCode, teacherName }) {
  const subject = `Umwana wawe ${studentName} yiyandikishije muri ${className}`;

  const html = shell({
    title: 'Umwana wawe yiyandikishije',
    subtitle: 'Ubutumwa ku babyeyi',
    accent: BRAND.blue,
    body:
      para(`Mubyeyi / Murezi mwiza,`) +
      para(
        `Umwana wawe <b>${studentName}</b> yiyandikishije mu isomo kuri <b>ISHURIbox</b>, ` +
        `gahunda ikoreshwa n'ikigo cye mu kugenzura ko abanyeshuri bitabira amasomo.`
      ) +
      details([
        ['Umunyeshuri', studentName],
        ['Itsinda', className],
        ['Isomo', courseCode || '—'],
        ['Umwarimu', teacherName || '—'],
      ]) +
      para(`<b>Ubu muzajya mubona :</b>`) +
      list([
        'Ubutumwa igihe umwarimu atangije gahunda yo kwandika abitabiriye isomo',
        'Icyemeza ndetse nighe umwana wawe yitabiriye ishuri amasaha yagereye mwishuri',
        'Urubuga rwawe rwo kureba amateka yose y\'ubwitabire bw\'umwana wawe',
      ]) +
      para(
        `Ntuzigera wakira amakuru y'ubwitabire bw'amasomo atari ay'umwana wawe, ` +
        `kandi nta makuru y'ijambo ry'ibanga cyangwa ibindi byangombwa byo kwinjira bizigera bikubwirwa. ` +
        `Ibanga ry'umwana wawe rizarindwa buri gihe.`
      ),
  });

  const text = `Umwana wawe yiyandikishije muri ${className}

Mubyeyi / Murezi mwiza,

Umwana wawe ${studentName} aherutse kwiyandikisha mu isomo rya ${className} (${courseCode || '—'}) kuri ISHURIbox.

Uzajya wakira:
- Ubutumwa igihe umwarimu atangije gahunda yo kwandika abitabiriye isomo
- Icyemeza ndetse nighe umwana wawe yitabiriye ishuri amasaha yagereye mwishuri
- Urubuga rwawe rwo kureba amateka yose y'ubwitabire bwe

Nta makuru y'ijambo ry'ibanga cyangwa ibindi byangombwa byo kwinjira bizigera bikubwirwa.

— ISHURIbox`;

  return { subject, html, text };
}

/* ==================================================================
   8. MARKS PUBLISHED — to STUDENT
   ================================================================== */
export function marksPublishedStudent({
  name, courseName, courseCode, examType, title,
  score, maxScore, percentage, grade, term,
}) {
  const subject = `📊 ${title} results — ${courseName}`;
  const gradeColorMap = {
    A: BRAND.green, B: '#0d9488', C: BRAND.blue, D: BRAND.orange, F: BRAND.red,
  };

  const html = shell({
    title: 'Your results are in',
    subtitle: 'Marks published',
    accent: BRAND.blue,
    body:
      para(`Hi ${name.split(' ')[0]}, your teacher has published your results for:`) +
      details([
        ['Assessment', title],
        ['Type', examType],
        ['Course', `${courseName} (${courseCode})`],
        ['Term', term],
      ]) +
      `<div style="background:${BRAND.bg};border-radius:10px;padding:24px;text-align:center;margin:20px 0;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:${BRAND.gray};font-weight:700;margin-bottom:8px;">Your score</div>
        <div style="font-size:38px;font-weight:800;color:${BRAND.navy};line-height:1;">${score}<span style="font-size:20px;color:${BRAND.gray};font-weight:600;">/${maxScore}</span></div>
        <div style="margin-top:8px;font-size:16px;font-weight:700;color:${BRAND.navy};">${percentage}%</div>
        <div style="margin-top:12px;display:inline-block;padding:6px 18px;border-radius:999px;background:${gradeColorMap[grade]};color:#fff;font-weight:800;font-size:18px;letter-spacing:.02em;">Grade ${grade}</div>
      </div>` +
      para(`Keep up the work, and check your dashboard for your full results history.`),
  });

  const text = `Your ${title} results for ${courseName}

Assessment: ${title} (${examType})
Course: ${courseName} (${courseCode})
Term: ${term}

Score: ${score}/${maxScore}
Percentage: ${percentage}%
Grade: ${grade}

Check your dashboard for the full history.

— ISHURIbox`;

  return { subject, html, text };
}

/* ==================================================================
   9. MARKS PUBLISHED — to PARENT (Kinyarwanda)
   ================================================================== */
export function marksPublishedParent({
  parentName, studentName, courseName, courseCode, examType, title,
  score, maxScore, percentage, grade, term,
}) {
  const subject = `Amanota ya ${studentName.split(' ')[0]} — ${courseName}`;
  const gradeColorMap = {
    A: BRAND.green, B: '#0d9488', C: BRAND.blue, D: BRAND.orange, F: BRAND.red,
  };

  const html = shell({
    title: 'Amanota y\'umwana wawe yasohotse',
    subtitle: 'Ubutumwa ku babyeyi',
    accent: BRAND.blue,
    body:
      para(`Mubyeyi / Murezi mwiza,`) +
      para(`Umwarimu wa <b>${studentName}</b> aherutse gusohora amanota y'isuzuma:`) +
      details([
        ['Umunyeshuri', studentName],
        ['Isuzuma', title],
        ['Ubwoko', examType],
        ['Isomo', `${courseName} (${courseCode})`],
        ['Igihembwe', term],
      ]) +
      `<div style="background:${BRAND.bg};border-radius:10px;padding:24px;text-align:center;margin:20px 0;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:${BRAND.gray};font-weight:700;margin-bottom:8px;">Amanota y'umwana wawe</div>
        <div style="font-size:38px;font-weight:800;color:${BRAND.navy};line-height:1;">${score}<span style="font-size:20px;color:${BRAND.gray};font-weight:600;">/${maxScore}</span></div>
        <div style="margin-top:8px;font-size:16px;font-weight:700;color:${BRAND.navy};">${percentage}%</div>
        <div style="margin-top:12px;display:inline-block;padding:6px 18px;border-radius:999px;background:${gradeColorMap[grade]};color:#fff;font-weight:800;font-size:18px;letter-spacing:.02em;">ICYICIRO ${grade}</div>
      </div>` +
      para(
        `<b>Ubusobanuro bw'amanota:</b>`
      ) +
      list([
        'A: 80-100% — Byiza cyane',
        'B: 70-79% — Byiza',
        'C: 60-69% — Bihagije',
        'D: 50-59% — Bikenewe gukomezwa',
        'F: 0-49% — Biteye impungenge, bikenewe gukurikirana',
      ]) +
      para(
        `Mushobora kureba amanota yose y'umwana wawe ku rubuga rwawe rw'ababyeyi. ` +
        `Turabashishikariza gukurikirana kenshi kugira ngo mufashe umwana wawe gutsinda.`
      ),
  });

  const text = `Amanota ya ${studentName}

Mubyeyi / Murezi mwiza,

Umwarimu wa ${studentName} aherutse gusohora amanota y'isuzuma:
Isuzuma: ${title} (${examType})
Isomo: ${courseName} (${courseCode})
Igihembwe: ${term}

Amanota: ${score}/${maxScore}
Ijanisha: ${percentage}%
Icyiciro: ${grade}

Ubusobanuro:
A (80-100%) — Byiza cyane
B (70-79%) — Byiza
C (60-69%) — Bihagije
D (50-59%) — Bikenewe gukomezwa
F (0-49%) — Biteye impungenge

Murebe amanota yose ku rubuga rwanyu.

— ISHURIbox`;

  return { subject, html, text };
}