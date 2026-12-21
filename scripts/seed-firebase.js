// scripts/seed-firebase.js
// Run with: node scripts/seed-firebase.js
import { initializeApp } from 'firebase/app';
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword } from 'firebase/auth';
import { getDatabase, ref, set } from 'firebase/database';

const firebaseConfig = { /* paste your config here */ };
const app  = initializeApp(firebaseConfig);
const auth = getAuth(app);
const rtdb = getDatabase(app);

const PW = 'demo1234';

async function ensureAuthUser(email) {
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, PW);
    return cred.user.uid;
  } catch (e) {
    if (e.code === 'auth/email-already-in-use') {
      const cred = await signInWithEmailAndPassword(auth, email, PW);
      return cred.user.uid;
    }
    throw e;
  }
}

async function seed() {
  // Teacher
  const tUid = await ensureAuthUser('teacher@demo.edu');
  await set(ref(rtdb, `users/${tUid}`), {
    uid: tUid, email: 'teacher@demo.edu', role: 'teacher',
    name: 'Dr. Aline Uwase', createdAt: new Date().toISOString()
  });
  await set(ref(rtdb, `teachers/${tUid}`), {
    uid: tUid, fullName: 'Dr. Aline Uwase', email: 'teacher@demo.edu',
    phone: '+250788000100', department: 'Computer Science', title: 'Senior Lecturer'
  });

  // Class
  await set(ref(rtdb, 'classes/CLASS001'), {
    id: 'CLASS001',
    name: 'Software Engineering — Group A',
    courseName: 'Software Engineering', courseCode: 'SE301',
    academicYear: '2025/2026', semester: 'Semester 1',
    department: 'Computer Science',
    description: 'Advanced software engineering principles.',
    teacherId: tUid, teacherName: 'Dr. Aline Uwase',
    schedule: 'Mon & Wed · 08:00 – 10:00', room: 'Lab 3',
    registrationCode: 'SE301A', status: 'active',
    createdAt: new Date().toISOString()
  });

  // Parent
  const pUid = await ensureAuthUser('parent@demo.edu');
  await set(ref(rtdb, `users/${pUid}`), {
    uid: pUid, email: 'parent@demo.edu', role: 'parent',
    name: 'Mr. Joseph Mutabaruka', createdAt: new Date().toISOString()
  });
  await set(ref(rtdb, `parents/${pUid}`), {
    uid: pUid, fullName: 'Mr. Joseph Mutabaruka',
    email: 'parent@demo.edu', phone: '+250788200000', childIds: {}
  });

  // Students
  const students = [
    ['Placide Mutabaruka', 'STU001', 'student@demo.edu', '+250788111001', 'A4:B2:C9:21'],
    ['Aline Mukamana',     'STU002', 'aline@demo.edu',   '+250788111002', 'B7:C1:D4:88'],
    ['Eric Nshimiyimana',  'STU003', 'eric@demo.edu',    '+250788111003', 'C3:E9:A2:47'],
  ];

  for (const [name, sid, email, phone, rfid] of students) {
    const uid = await ensureAuthUser(email);
    await set(ref(rtdb, `users/${uid}`), {
      uid, email, role: 'student', name, createdAt: new Date().toISOString()
    });
    await set(ref(rtdb, `students/${uid}`), {
      uid, fullName: name, studentId: sid, email, phone,
      program: 'Computer Science', yearOfStudy: 'Year 3',
      parentName: 'Mr. Joseph Mutabaruka',
      parentPhone: '+250788200000',
      parentEmail: 'parent@demo.edu',
      parentUid: pUid,
      rfidUid: rfid,
      classIds: { CLASS001: true },
      status: 'active',
      createdAt: new Date().toISOString()
    });
    await set(ref(rtdb, `classMembers/CLASS001/${uid}`), {
      studentUid: uid, status: 'active', joinedAt: new Date().toISOString()
    });
    await set(ref(rtdb, `rfidIndex/${rfid}`), uid);
  }

  // Link first student to the parent
  await set(ref(rtdb, `parents/${pUid}/childIds`), { [Object.keys(students)[0]]: true });

  console.log('✓ Seed complete.');
}

seed().catch(console.error);