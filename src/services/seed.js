// src/services/seed.js
// ---------------------------------------------------------------
// In Firebase mode, demo data is seeded ONCE via scripts/seed-firebase.js
// (see README). Firebase Auth owns user creation, so the client-side
// seeder that used to hash passwords is no longer appropriate.
// This stub keeps the export shape so main.jsx keeps compiling.
// ---------------------------------------------------------------

export function seedIfEmpty() {
  // No-op in Firebase mode.
  // Run `node scripts/seed-firebase.js` once to populate demo data.
  if (typeof window !== 'undefined' && !window.__unitrack_seed_notice) {
    window.__unitrack_seed_notice = true;
    console.info(
      '[seed] Firebase mode — demo data is seeded via scripts/seed-firebase.js'
    );
  }
}

// Kept for compatibility if any file still imports it.
export const SEED_VERSION = 'firebase-v1';