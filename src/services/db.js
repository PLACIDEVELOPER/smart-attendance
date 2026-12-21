// src/services/db.js — Firebase RTDB with live sync cache
import { ref, get, set, update, push, remove, onValue } from 'firebase/database';
import { rtdb } from './firebase.js';

/* ==================================================================
   LIVE CACHE
   One root subscription keeps an in-memory mirror of the database.
   db.get() reads from this mirror synchronously, so existing pages
   that call `db.get('users')` during render keep working.
   ================================================================== */
let _cache = {};
let _ready = false;
const _listeners = new Set();

onValue(ref(rtdb, '/'), (snap) => {
  _cache = snap.exists() ? snap.val() : {};
  _ready = true;
  _listeners.forEach(fn => fn(_cache));
});

/* Deep read helper for dotted paths */
function deepGet(obj, path) {
  if (!path) return obj;
  return path.split('/').filter(Boolean).reduce(
    (a, k) => (a == null ? a : a[k]),
    obj
  );
}

export const db = {
  /* ---------- SYNCHRONOUS reads from the live cache ---------- */
  get(path) {
    return deepGet(_cache, path);
  },

  /* Is the initial snapshot loaded yet? */
  isReady() { return _ready; },

  /* Subscribe to cache changes (for components that need to re-render) */
  onCache(fn) {
    _listeners.add(fn);
    return () => _listeners.delete(fn);
  },

  /* ---------- ASYNC writes go straight to Firebase ---------- */
  async set(path, value) {
    await set(ref(rtdb, path), value);
  },

  async update(path, obj) {
    await update(ref(rtdb, path), obj);
  },

  async push(path, value) {
    const newRef = push(ref(rtdb, path));
    await set(newRef, value);
    return newRef.key;
  },

  async remove(path) {
    await remove(ref(rtdb, path));
  },

  /* ---------- Explicit async read (rarely needed) ---------- */
  async fetch(path) {
    const snap = await get(ref(rtdb, path));
    return snap.exists() ? snap.val() : null;
  },

  /* ---------- Legacy subscription API (kept for compatibility) ---------- */
  subscribe(path, callback) {
    return onValue(ref(rtdb, path), (snap) => {
      callback(snap.exists() ? snap.val() : null);
    });
  },
};

export function genKey(prefix = 'K') {
  return prefix + Date.now().toString(36).toUpperCase() +
         Math.random().toString(36).slice(2, 5).toUpperCase();
}