import { createContext, useContext, useEffect, useState } from 'react';
import { ref, onValue } from 'firebase/database';
import { rtdb } from '../services/firebase.js';
import { useAuth } from './AuthContext.jsx';

const Ctx = createContext({
  data: {},
  loading: true,
  get: () => null,
});

export function DBProvider({ children }) {
  const { session } = useAuth();
  const [data, setData] = useState({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    /* Not signed in → nothing to subscribe to */
    if (!session) {
      setData({});
      setLoading(false);
      return;
    }

    console.log('[DBContext] subscribing to Firebase root…');

    /* Single root subscription — every change re-renders consumers */
    const unsub = onValue(
      ref(rtdb, '/'),
      (snap) => {
        const value = snap.exists() ? snap.val() : {};
        console.log(
          '[DBContext] snapshot received ·',
          Object.keys(value).length, 'top-level nodes ·',
          Object.keys(value.classes || {}).length, 'classes'
        );
        setData(value);
        setLoading(false);
      },
      (err) => {
        console.error('[DBContext] subscription error:', err);
        setLoading(false);
      }
    );

    return unsub;
  }, [session]);

  /* Synchronous reader that mirrors the old db.get() API */
  const get = (path) => {
    if (!path) return data;
    return path.split('/').filter(Boolean).reduce(
      (a, k) => (a == null ? a : a[k]),
      data
    );
  };

  return (
    <Ctx.Provider value={{ data, loading, get }}>
      {children}
    </Ctx.Provider>
  );
}

export function useDB() {
  return useContext(Ctx);
}