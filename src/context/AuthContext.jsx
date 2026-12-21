import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { auth } from '../services/firebase.js';
import { login as svcLogin, logout as svcLogout, onSessionChange } from '../services/auth.js';

const Ctx = createContext({
  session: null,
  login: async () => { throw new Error('AuthProvider missing'); },
  logout: async () => {},
  resetPassword: async () => {},
  setSession: () => {},
  isAuthed: false,
});

const LOADING_TIMEOUT_MS = 6000;

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const resolvedRef = useRef(false);

  useEffect(() => {
    console.log('[AuthContext] mounting — subscribing to Firebase auth…');

    /* Safety timeout: unblock the UI no matter what */
    const timeout = setTimeout(() => {
      if (!resolvedRef.current) {
        console.warn(
          `[AuthContext] Auth listener did not resolve in ${LOADING_TIMEOUT_MS}ms — unblocking UI.`
        );
        resolvedRef.current = true;
        setLoading(false);
      }
    }, LOADING_TIMEOUT_MS);

    const unsub = onSessionChange((s) => {
      console.log('[AuthContext] onSessionChange fired:', s);
      resolvedRef.current = true;
      clearTimeout(timeout);
      setSession(s);
      setLoading(false);
    });

    return () => {
      clearTimeout(timeout);
      unsub();
    };
  }, []);

  const login = async (email, password) => {
    console.log('[AuthContext] login() called for:', email);
    const s = await svcLogin(email, password);
    console.log('[AuthContext] svcLogin returned:', s);

    if (!s || typeof s !== 'object' || !s.role) {
      throw new Error(
        'svcLogin returned an invalid session. Check [auth] logs in the console.'
      );
    }

    setSession(s);
    return s;
  };

  const logout = async () => {
    await svcLogout();
    setSession(null);
  };

  const resetPassword = async (email) => {
    const normalized = String(email || '').trim().toLowerCase();
    if (!normalized) {
      throw new Error('Please enter a valid email address.');
    }
    await sendPasswordResetEmail(auth, normalized);
  };

  if (loading) {
    return (
      <div style={{
        display: 'grid', placeItems: 'center',
        minHeight: '100vh', color: '#64748b',
        fontFamily: 'Inter, system-ui, sans-serif',
      }}>
        <div style={{ textAlign: 'center' }}>
          <div style={{
            width: 40, height: 40, margin: '0 auto 16px',
            border: '3px solid #e2e8f0',
            borderTopColor: '#2563eb',
            borderRadius: '50%',
            animation: 'spin 0.8s linear infinite',
          }} />
          <div>Loading…</div>
        </div>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  return (
    <Ctx.Provider
      value={{
        session,
        login,
        logout,
        resetPassword,
        setSession,
        isAuthed: !!session,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export const useAuth = () => useContext(Ctx);