'use strict';
(async () => {
  const details = await window.permission.details();
  if (!details) { document.getElementById('error').textContent = 'This request has expired. Close this window.'; return; }
  document.getElementById('app').textContent = details.appId.split('\\').pop();
  document.getElementById('path').textContent = details.appId;
  document.getElementById('availability').textContent = details.available
    ? 'Permission applies to text only. Password and payment fields remain excluded.'
    : 'This beta has no text reader for this application. Your choice is saved, but granting permission does not start capture.';
  document.getElementById('dismiss').focus();
})();
let sending = false;
document.addEventListener('click', async event => {
  const button = event.target.closest('button[data-mode]');
  if (!button || sending) return;
  sending = true;
  for (const item of document.querySelectorAll('button')) item.disabled = true;
  try {
    if (!await window.permission.choose(button.dataset.mode)) document.getElementById('error').textContent = 'Request expired or permission could not be saved. Access remains blocked.';
  } catch (_) { document.getElementById('error').textContent = 'Permission unavailable. Access remains blocked.'; }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') document.getElementById('dismiss').click();
});
