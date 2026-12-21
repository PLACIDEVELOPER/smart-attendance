import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function ProtectedRoute({ role, children }) {
  const { session } = useAuth();
  const loc = useLocation();
  if (!session) return <Navigate to="/login" state={{ from: loc }} replace />;

  const allowed = Array.isArray(role) ? role : role ? [role] : null;
  if (allowed && !allowed.includes(session.role)) {
    const home =
      session.role === 'superadmin' ? '/admin'   :
      session.role === 'teacher'    ? '/teacher' :
      session.role === 'student'    ? '/student' :
                                      '/parent';
    return <Navigate to={home} replace />;
  }
  return children;
}