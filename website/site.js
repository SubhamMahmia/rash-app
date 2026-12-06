'use strict';
// Release URLs intentionally absent. Add only after explicit release approval.
const selector = document.getElementById('platform');
const status = document.getElementById('platform-status');
if (selector && status) {
  const hint = navigator.userAgentData?.platform || navigator.platform || '';
  selector.value = /mac/i.test(hint) ? 'mac' : /win/i.test(hint) ? 'windows' : 'other';
  const update = () => { status.textContent = selector.value === 'mac' ? 'macOS: Coming soon. A tested DMG is not yet available.' : selector.value === 'windows' ? 'Windows: awaiting a verified public release.' : 'Choose Windows or macOS to review availability. Other systems are not currently supported.'; };
  selector.addEventListener('change', update); update();
}
