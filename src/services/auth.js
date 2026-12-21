// src/services/auth.js — Bulletproof role resolution
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile,
} from 'firebase/auth';
import { ref, get, set } from 'firebase/database';
import { auth, rtdb } from './firebase.js';

const SUPER_ADMIN_EMAIL = 'placideveloper@gmail.com';

/* ------------------------------------------------------------------
   Safe single-node read — never throws
   ------------------------------------------------------------------ */
async function readNode(path) {
  try {
    const snap = await get(ref(rtdb, path));
    return snap.exists() ? snap.val() : null;
  } catch (e) {
    console.warn(`[auth] read ${path} failed:`, e.message);
    return null;
  }
}

/* ==================================================================
   ROLE RESOLUTION
   Priority: teachers > students > parents > users.role > super-admin email
   ================================================================== */
async function resolveProfile(user) {
  const uid   = user.uid;
  const email = (user.email || '').toLowerCase();

  console.log(`[auth] resolving profile for uid=${uid} email=${email}`);

  /* Load all four nodes in parallel — each read is safe */
  const [teacherData, studentData, parentData, userData] = await Promise.all([
    readNode(`teachers/${uid}`),
    readNode(`students/${uid}`),
    readNode(`parents/${uid}`),
    readNode(`users/${uid}`),
  ]);

  let role = null;
  let name = null;
  let resolvedEmail = email;
  let source = null;

  if (teacherData) {
    role = 'teacher';
    name = teacherData.fullName || user.displayName || email;
    resolvedEmail = teacherData.email || email;
    source = 'teachers/<uid>';
  } else if (studentData) {
    role = 'student';
    name = studentData.fullName || user.displayName || email;
    resolvedEmail = studentData.email || email;
    source = 'students/<uid>';
  } else if (parentData) {
    role = 'parent';
    name = parentData.fullName || user.displayName || email;
    resolvedEmail = parentData.email || email;
    source = 'parents/<uid>';
  } else if (userData && userData.role) {
    role = userData.role;
    name = userData.name || user.displayName || email;
    resolvedEmail = userData.email || email;
    source = 'users/<uid>.role';
  } else if (email === SUPER_ADMIN_EMAIL) {
    role = 'superadmin';
    name = 'Placide (Super Admin)';
    source = 'super-admin-email';
  }

  /* ---------- Fallback: find by email if UID lookup failed ---------- */
  if (!role) {
    console.log('[auth] no profile under current UID — searching by email…');
    const allUsers = await readNode('users');
    if (allUsers) {
      const match = Object.entries(allUsers).find(
        ([, u]) => (u.email || '').toLowerCase() === email
      );
      if (match) {
        const [oldUid, oldUser] = match;
        console.info(`[auth] found profile under ${oldUid} — using it`);

        /* Try to migrate the role-specific node to the new UID */
        const [tOld, sOld, pOld] = await Promise.all([
          readNode(`teachers/${oldUid}`),
          readNode(`students/${oldUid}`),
          readNode(`parents/${oldUid}`),
        ]);

        role = oldUser.role;
        name = oldUser.name || user.displayName || email;
        resolvedEmail = oldUser.email || email;
        source = 'email-lookup';

        /* Best-effort migration to the correct UID */
        try {
          if (tOld && oldUid !== uid) {
            await set(ref(rtdb, `teachers/${uid}`), { ...tOld, uid, _migratedFrom: oldUid });
          }
          if (sOld && oldUid !== uid) {
            await set(ref(rtdb, `students/${uid}`), { ...sOld, uid, _migratedFrom: oldUid });
          }
          if (pOld && oldUid !== uid) {
            await set(ref(rtdb, `parents/${uid}`), { ...pOld, uid, _migratedFrom: oldUid });
          }
        } catch (e) {
          console.warn('[auth] migration write failed:', e.message);
        }
      }
    }
  }

  /* ---------- Still nothing? Throw (only used by login(), not onSessionChange) ---------- */
  if (!role) {
    throw new Error(
      'No profile found for this account. Register first or contact an administrator.'
    );
  }

  /* ---------- Sync users/<uid> to match the authoritative role ---------- */
  const needsSync =
    !userData ||
    userData.role !== role ||
    userData.name !== name ||
    userData.email !== resolvedEmail;

  if (needsSync) {
    try {
      await set(ref(rtdb, `users/${uid}`), {
        uid,
        role,
        name,
        email: resolvedEmail,
        createdAt: userData?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      console.info(`[auth] synced users/${uid} → ${role} (source: ${source})`);
    } catch (e) {
      console.warn('[auth] could not sync users/' + uid + ':', e.message);
    }
  }

  console.log(`[auth] resolved: role=${role} source=${source}`);
  return {
    uid,
    role,
    email: resolvedEmail,
    name,
    loginAt: new Date().toISOString(),
    roleSource: source,
  };
}

/* ==================================================================
   PUBLIC API
   ================================================================== */
export async function createUser({ email, password, role, name, profileData = {} }) {
  const cleanEmail = email.trim().toLowerCase();
  const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  const uid = cred.user.uid;

  if (name) await updateProfile(cred.user, { displayName: name });

  const now = new Date().toISOString();

  /* 1. Mirror node */
  await set(ref(rtdb, `users/${uid}`), {
    uid, email: cleanEmail, role, name, createdAt: now,
  });

  /* 2. Role-specific node (authoritative) */
  const profileNode =
    role === 'teacher' ? 'teachers' :
    role === 'student' ? 'students' :
    role === 'parent'  ? 'parents'  : null;

  if (profileNode) {
    await set(ref(rtdb, `${profileNode}/${uid}`), {
      uid,
      fullName: name,
      email: cleanEmail,
      ...(role === 'parent' ? { childIds: {} } : {}),
      ...profileData,
      createdAt: now,
    });
  }

  console.log(`[auth] created ${role} uid=${uid}`);
  return uid;
}

export async function createAuthUser({ email, password, name }) {
  const cleanEmail = email.trim().toLowerCase();
  const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  if (name) await updateProfile(cred.user, { displayName: name });
  return cred.user.uid;
}

export async function login(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  return resolveProfile(cred.user);
}

export async function logout() {
  await signOut(auth);
}

/* ------------------------------------------------------------------
   Session listener — NEVER wipes session on transient errors
   ------------------------------------------------------------------ */
export function onSessionChange(callback) {
  return onAuthStateChanged(auth, async (user) => {
    /* Genuinely signed out */
    if (!user) {
      callback(null);
      return;
    }

    /* Retry — handles the signup race where profile writes are in flight */
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const profile = await resolveProfile(user);
        callback(profile);
        return;
      } catch (e) {
        if (attempt < 3) {
          const delay = 400 * (attempt + 1);
          console.warn(`[auth] resolve attempt ${attempt + 1} failed, retrying in ${delay}ms…`);
          await new Promise((r) => setTimeout(r, delay));
        } else {
          console.error('[auth] resolve failed after retries:', e.message);
          /* Do NOT call callback(null) — keep any existing session alive.
             The explicit login() call will have already set the session. */
        }
      }
    }
  });
}

export function emailExists() { return false; }