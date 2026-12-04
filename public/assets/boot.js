// Runs before first paint so the right page, theme and palette show without a flash.
// It is an external file, not inline, so the Content-Security-Policy can forbid inline scripts.
document.documentElement.dataset.page = location.pathname === '/profile' ? 'profile' : 'timer';
try {
  var saved = JSON.parse(localStorage.getItem('study_timer_settings') || 'null') || {};
  var root = document.documentElement;
  if (saved.theme === 'light' || saved.theme === 'dark') root.dataset.theme = saved.theme;
  if (/^[a-z]+$/.test(saved.palette || '')) root.dataset.palette = saved.palette;
  if (saved.fillEffect === true || saved.clock === 'fill') root.dataset.fill = 'on';
} catch {
  // Storage can be blocked; the defaults then apply.
}
