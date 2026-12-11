'use strict';
const RULES_KEY = 'rashTrackingRulesV1';
const VISIBLE_KEY = 'rashWidgetVisibleV1';
const $ = id => document.getElementById(id);
const status = message => { $('status').textContent = message; };
const validHost = raw => {
  const host = String(raw || '').trim().toLowerCase().replace(/^www\./, '');
  if (host.length > 253 || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host)) return '';
  if (host.split('.').some(part => part.startsWith('-') || part.endsWith('-') || part.length > 63)) return '';
  return host;
};
async function render() {
  const data = await chrome.storage.local.get(['rashEnabled', VISIBLE_KEY, RULES_KEY]);
  $('capture-enabled').checked = data.rashEnabled === true;
  $('widget-visible').checked = data[VISIBLE_KEY] !== false;
  const rules = data[RULES_KEY] && typeof data[RULES_KEY] === 'object' ? data[RULES_KEY] : {};
  const container = $('site-rules');
  container.replaceChildren();
  const entries = Object.entries(rules).filter(([host,rule]) => validHost(host) && ['always','never'].includes(rule)).sort(([a],[b])=>a.localeCompare(b));
  if (!entries.length) { const p=document.createElement('p');p.className='hint';p.textContent='No saved website rules yet. New sites will ask for permission.';container.append(p); }
  for (const [host, rule] of entries) {
    const row = document.createElement('div'); row.className='rule-row';
    const summary = document.createElement('span');
    const title=document.createElement('strong');title.textContent=host;
    const detail=document.createElement('small');detail.textContent=rule==='never'?'Blocked from future capture':'Allowed when master capture is on';
    summary.append(title,detail);
    const remove = document.createElement('button');remove.type='button';remove.className='secondary';remove.textContent='Ask again';
    remove.setAttribute('aria-label','Remove tracking rule for '+host);
    remove.addEventListener('click', async () => {
      const latest = await chrome.storage.local.get(RULES_KEY);
      const next={...(latest[RULES_KEY]||{})};delete next[host];
      await chrome.storage.local.set({[RULES_KEY]:next});
      status('Rule removed for '+host);await render();
    });
    row.append(summary,remove);container.append(row);
  }
}
$('capture-enabled').addEventListener('change', async event => {
  const enabled = event.target.checked;
  if (enabled && !confirm('Enable browser capture? Only previously allowed sites will save automatically; new sites still ask.')) {
    event.target.checked=false;return;
  }
  await chrome.runtime.sendMessage({type:'RASH_SET_STATE',enabled,at:Date.now()});
  status(enabled?'Capture enabled. Site rules still apply.':'Capture paused.');
  await render();
});
$('widget-visible').addEventListener('change', async event => {
  await chrome.storage.local.set({[VISIBLE_KEY]:event.target.checked});
  status(event.target.checked?'Assistant visible on webpages.':'Assistant hidden; allowed sites may still be captured.');
});
$('site-form').addEventListener('submit', async event => {
  event.preventDefault();
  const host=validHost($('site-host').value);
  if (!host) { status('Enter a valid domain such as example.com (without https://).');return; }
  const rule=$('site-rule').value;
  if (!['always','never'].includes(rule)) return;
  if (rule==='always' && !confirm('Allow future capture on '+host+' and its subdomains when RaSh is on?')) return;
  const saved=await chrome.storage.local.get(RULES_KEY);
  const rules={...(saved[RULES_KEY]||{})};
  if (!Object.hasOwn(rules,host) && Object.keys(rules).length>=100) { status('Limit of 100 rules reached. Remove an old rule first.');return; }
  rules[host]=rule;await chrome.storage.local.set({[RULES_KEY]:rules});
  $('site-host').value='';status((rule==='never'?'Blocked ':'Allowed ')+host+'.');await render();
});
render().catch(error=>status('Settings could not load: '+error.message));
