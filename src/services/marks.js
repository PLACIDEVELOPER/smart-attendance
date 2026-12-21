// src/services/marks.js — Marks/Assessments management
import { ref, set, remove, onValue } from 'firebase/database';
import { rtdb } from './firebase.js';

/* ==================================================================
   LIVE CACHE
   ================================================================== */
let _assessments = {};
onValue(ref(rtdb, 'assessments'), (snap) => {
  _assessments = snap.exists() ? snap.val() : {};
});

/* ==================================================================
   GRADE SCALE (Rwanda secondary / university)
   ================================================================== */
export function computeGrade(percentage) {
  if (percentage >= 80) return 'A';
  if (percentage >= 70) return 'B';
  if (percentage >= 60) return 'C';
  if (percentage >= 50) return 'D';
  return 'F';
}

export function gradeColor(grade) {
  switch (grade) {
    case 'A': return 'var(--green)';
    case 'B': return '#0d9488';
    case 'C': return 'var(--blue-500)';
    case 'D': return 'var(--orange)';
    default:  return 'var(--red)';
  }
}

/* ==================================================================
   READ HELPERS
   ================================================================== */
export function getAssessmentsForClass(classId) {
  return Object.values(_assessments)
    .filter(a => a.classId === classId)
    .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
}

export function getAssessmentsForStudent(studentUid) {
  return Object.values(_assessments)
    .filter(a => a.results?.[studentUid])
    .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
}

export function getAllAssessmentsForTeacher(teacherUid) {
  return Object.values(_assessments)
    .filter(a => a.teacherId === teacherUid)
    .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
}

/* ==================================================================
   WRITE — publish a complete assessment
   ================================================================== */
export async function publishAssessment({
  classDoc,
  teacher,
  examType,        // "CAT" | "Exam" | "Quiz" | "Assignment"
  title,           // "CAT 1"
  term,            // "Term 1"
  academicYear,
  maxScore,
  scores,          // { <studentUid>: number }
}) {
  if (!classDoc || !teacher) throw new Error('Missing class or teacher');

  const assessmentId = 'ASMT' + Date.now().toString(36).toUpperCase();
  const results = {};

  Object.entries(scores).forEach(([uid, score]) => {
    if (score === '' || score === null || score === undefined) return;
    const num = Number(score);
    if (isNaN(num) || num < 0 || num > maxScore) return;

    const percentage = Math.round((num / maxScore) * 100);
    results[uid] = {
      score: num,
      percentage,
      grade: computeGrade(percentage),
    };
  });

  if (Object.keys(results).length === 0) {
    throw new Error('No valid scores to publish');
  }

  const assessment = {
    id: assessmentId,
    classId: classDoc.id,
    className: classDoc.name,
    courseName: classDoc.courseName,
    courseCode: classDoc.courseCode,
    examType,
    title,
    term,
    academicYear,
    maxScore: Number(maxScore),
    teacherId: teacher.uid,
    teacherName: teacher.name || teacher.email,
    publishedAt: new Date().toISOString(),
    results,
  };

  await set(ref(rtdb, `assessments/${assessmentId}`), assessment);
  return assessment;
}

export async function deleteAssessment(assessmentId) {
  await remove(ref(rtdb, `assessments/${assessmentId}`));
}

/* ==================================================================
   ANALYTICS HELPERS
   ================================================================== */
export function classAverage(assessment) {
  const scores = Object.values(assessment.results || {}).map(r => r.percentage);
  if (scores.length === 0) return 0;
  return Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
}

export function classHighest(assessment) {
  const scores = Object.values(assessment.results || {}).map(r => r.percentage);
  return scores.length ? Math.max(...scores) : 0;
}

export function classLowest(assessment) {
  const scores = Object.values(assessment.results || {}).map(r => r.percentage);
  return scores.length ? Math.min(...scores) : 0;
}