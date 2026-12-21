import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { DBProvider } from './context/DBContext.jsx';
import { ToastProvider } from './context/ToastContext.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';

import Landing from './pages/Landing.jsx';
import Login from './pages/Login.jsx';
import TeacherRegister from './pages/TeacherRegister.jsx';
import StudentRegister from './pages/StudentRegister.jsx';
import VerifyQR from './pages/VerifyQR.jsx';

import TeacherDashboard from './pages/teacher/TeacherDashboard.jsx';
import MyClasses from './pages/teacher/MyClasses.jsx';
import ClassDetail from './pages/teacher/ClassDetail.jsx';
import StudentsPage from './pages/teacher/Students.jsx';
import Sessions from './pages/teacher/Sessions.jsx';
import SessionDetail from './pages/teacher/SessionDetail.jsx';
import Records from './pages/teacher/Records.jsx';
import Analytics from './pages/teacher/Analytics.jsx';
import NotificationsPage from './pages/teacher/Notifications.jsx';
import ProfilePage from './pages/teacher/Profile.jsx';
import Settings from './pages/teacher/Settings.jsx';
import Marks from './pages/teacher/Marks.jsx';
import StudentMarks from './pages/student/StudentMarks.jsx';

import SuperAdminDashboard from './pages/admin/SuperAdminDashboard.jsx';

import StudentDashboard from './pages/student/StudentDashboard.jsx';
import StudentAttendance from './pages/student/StudentAttendance.jsx';
import StudentProfile from './pages/student/StudentProfile.jsx';
import StudentClasses from './pages/student/StudentClasses.jsx';

import ParentDashboard from './pages/parent/ParentDashboard.jsx';
import ParentChild from './pages/parent/ParentChild.jsx';

/* ----------------------------------------------------------------
   Role → landing route
   ---------------------------------------------------------------- */
const HOME_FOR = {
  superadmin: '/admin',
  teacher:    '/teacher',
  student:    '/student',
  parent:     '/parent',
};

function RoleRedirect() {
  const { session } = useAuth();
  if (!session) return <Navigate to="/login" replace />;
  return <Navigate to={HOME_FOR[session.role] || '/login'} replace />;
}

/* ----------------------------------------------------------------
   App
   ---------------------------------------------------------------- */
export default function App() {
  return (
    <AuthProvider>
      <DBProvider>
        <ToastProvider>
          <Routes>
            {/* ---------- Public ---------- */}
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register/teacher" element={<TeacherRegister />} />
            <Route path="/register/class/:code" element={<StudentRegister />} />
            <Route path="/verify/:token" element={<VerifyQR />} />
            <Route path="/app" element={<RoleRedirect />} />

            {/* ---------- Super Admin ---------- */}
            <Route path="/admin" element={
              <ProtectedRoute role="superadmin"><SuperAdminDashboard /></ProtectedRoute>
            } />

            {/* ---------- Teacher (also accessible to superadmin) ---------- */}
            <Route path="/teacher" element={
              <ProtectedRoute role={['teacher', 'superadmin']}><TeacherDashboard /></ProtectedRoute>
            } />
            <Route path="/teacher/classes" element={
              <ProtectedRoute role={['teacher', 'superadmin']}><MyClasses /></ProtectedRoute>
            } />
            <Route path="/teacher/classes/:id" element={
              <ProtectedRoute role={['teacher', 'superadmin']}><ClassDetail /></ProtectedRoute>
            } />
            <Route path="/teacher/students" element={
              <ProtectedRoute role={['teacher', 'superadmin']}><StudentsPage /></ProtectedRoute>
            } />
            <Route path="/teacher/sessions" element={
              <ProtectedRoute role={['teacher', 'superadmin']}><Sessions /></ProtectedRoute>
            } />
            <Route path="/teacher/sessions/:id" element={
              <ProtectedRoute role={['teacher', 'superadmin']}><SessionDetail /></ProtectedRoute>
            } />
            <Route path="/teacher/records" element={
              <ProtectedRoute role={['teacher', 'superadmin']}><Records /></ProtectedRoute>
            } />
            <Route path="/teacher/analytics" element={
              <ProtectedRoute role={['teacher', 'superadmin']}><Analytics /></ProtectedRoute>
            } />
            <Route path="/teacher/notifications" element={
              <ProtectedRoute role={['teacher', 'superadmin']}><NotificationsPage /></ProtectedRoute>
            } />
            <Route path="/teacher/profile" element={
              <ProtectedRoute role={['teacher', 'superadmin']}><ProfilePage /></ProtectedRoute>
            } />
            <Route path="/teacher/settings" element={
              <ProtectedRoute role={['teacher', 'superadmin']}><Settings /></ProtectedRoute>
            } />

            {/* ---------- Student ---------- */}
            <Route path="/student" element={
              <ProtectedRoute role="student"><StudentDashboard /></ProtectedRoute>
            } />
            <Route path="/student/classes" element={
              <ProtectedRoute role="student"><StudentClasses /></ProtectedRoute>
            } />
            <Route path="/student/attendance" element={
              <ProtectedRoute role="student"><StudentAttendance /></ProtectedRoute>
            } />
            <Route path="/student/profile" element={
              <ProtectedRoute role="student"><StudentProfile /></ProtectedRoute>
            } />

            {/* ---------- Parent ---------- */}
            <Route path="/parent" element={
              <ProtectedRoute role="parent"><ParentDashboard /></ProtectedRoute>
            } />
            <Route path="/parent/child/:id" element={
              <ProtectedRoute role="parent"><ParentChild /></ProtectedRoute>
            } />

            {/* ---------- Fallback ---------- */}
            <Route path="*" element={<Navigate to="/" replace />} />
            {/* Teacher marks */}
<Route path="/teacher/marks" element={
  <ProtectedRoute role={['teacher', 'superadmin']}><Marks /></ProtectedRoute>
} />

{/* Student marks */}
<Route path="/student/marks" element={
  <ProtectedRoute role="student"><StudentMarks /></ProtectedRoute>
} />
          </Routes>
        </ToastProvider>
      </DBProvider>
    </AuthProvider>
  );
}