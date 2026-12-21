export function initials(name = '') {
  return name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
}
export function todayISO() { return new Date().toISOString().slice(0, 10); }
export function nowHM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
}
export function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}
export function fmtTime(t) {
  if (!t) return '—';
  const [h, m] = t.split(':');
  const H = Number(h);
  const ampm = H >= 12 ? 'PM' : 'AM';
  const h12 = H % 12 || 12;
  return `${String(h12).padStart(2,'0')}:${m} ${ampm}`;
}
export function pct(n, d) { return d ? Math.round((n / d) * 100) : 0; }
export function downloadCSV(filename, rows) {
  const csv = rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}