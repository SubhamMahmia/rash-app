'use strict';
// Desktop navigation enhances the existing local RaSh workspace. It never authorizes capture.
(() => {
  const root = document.getElementById('view-app');
  const main = root?.querySelector('main.app-workspace-body');
  if (!root || !main) return;

  const nav = [
    ['home','⌂','Home','Overview and setup'],
    ['assistant','✦','AI Assistant','Ask local memory'],
    ['memory','▤','Memory','Saved information'],
    ['applications','▣','Applications','Windows permissions'],
    ['websites','◎','Websites','Browser capture rules'],
    ['files','▱','Files','Approved folders'],
    ['privacy','◈','Privacy','Permissions and services'],
    ['settings','⚙','Settings','AI and preferences']
  ];
  const shell = document.createElement('aside');
  shell.className = 'rash-desktop-sidebar';
  shell.innerHTML = '<div class="rash-desktop-brand"><span class="rash-desktop-mark">R</span><div><strong>RaSh</strong><small>Private desktop assistant</small></div></div>' +
    '<nav aria-label="RaSh sections" class="rash-desktop-navigation">' +
    nav.map(([key,icon,label]) => '<button type="button" data-rash-nav="' + key + '" aria-current="false"><span class="rash-nav-icon" aria-hidden="true">' + icon + '</span><span>' + label + '</span></button>').join('') +
    '</nav><div class="rash-sidebar-foot"><span class="rash-status-led"></span> Local-first workspace <small>Capture permissions are managed separately by each supported integration.</small></div>';
  root.insertBefore(shell, root.firstChild);
  main.classList.add('rash-desktop-content');
  const top = document.createElement('header');
  top.className = 'rash-desktop-section-header';
  top.innerHTML = '<div><p class="rash-eyebrow">MY WORKSPACE</p><h1 id="rash-section-title">Home</h1><p id="rash-section-description">Overview and setup</p></div><span class="rash-private-badge">● LOCAL WORKSPACE</span>';
  main.insertBefore(top,main.firstChild);

  const originalChildren = Array.from(main.children).filter(el => el !== top);
  const panels = new Map();
  for (const [key] of nav) {
    const section = document.createElement('section');
    section.id = 'rash-panel-' + key;
    section.dataset.rashPanel = key;
    section.className = 'rash-desktop-panel';
    section.hidden = true;
    panels.set(key,section);
    main.appendChild(section);
  }
  function move(sel, panel) {
    const el = main.querySelector(sel);
    if (el && !el.closest('[data-rash-panel]')) panels.get(panel).appendChild(el);
  }
  move('.workspace-intro','home');
  move('#onboarding-card','home');
  move('#global-search-zone','assistant');
  move('.topic-matrix-zone','memory');
  move('#cards-grid','memory');
  move('#empty-state','memory');
  move('#privacy-controls','privacy');
  move('#autofill-card','settings');
  move('#digest-card','settings');
  // Keep the existing setup controls alive, inside onboarding, for backwards compatibility.
  const standalone = originalChildren.filter(el => el.parentElement === main);
  for (const el of standalone) {
    if (el.id === 'cmd-k-backdrop') continue; // needed for existing command overlay
    if (el.tagName === 'H2') el.remove(); // duplicate old section headings
    else panels.get('settings').appendChild(el);
  }

  function intro(key,title,description) {
    const div = document.createElement('div');
    div.className = 'rash-panel-intro';
    const h = document.createElement('h2'); h.textContent=title;
    const p = document.createElement('p'); p.textContent=description;
    div.append(h,p); panels.get(key).prepend(div);
  }
  intro('home','Your private workspace','Your assistant, local setup, and saved information in one place.');
  intro('assistant','Ask RaSh','Ask about your saved memories. Answers are limited by available sources and models.');
  intro('memory','Saved memories','Find, filter, add, and manage the information you chose to save.');
  intro('applications','Windows applications','Manage application identity detection. Native app content reading is not available in this beta.');
  intro('websites','Website capture','Edit the existing backend site rules here. Chrome extension consent is still separate.');
  intro('files','File access','Choose approved PDF folders and excluded local folders.');
  intro('privacy','Privacy and permissions','Manage optional services. Capture does not become authorized merely by opening this page.');
  intro('settings','Settings','AI provider, saved profile, digest, and setup preferences.');

  const appPanel=panels.get('applications');
  const appBox=document.createElement('div');
  appBox.className='rash-control-card';
  appBox.innerHTML='<h3>Application detection</h3><p>The beta can identify the active Windows application and request a permission decision. It cannot read ChatGPT, Word, VS Code or other apps yet.</p>' +
    '<p><strong>To enable detection:</strong> use the native RaSh window menu <strong>Privacy → Detect Windows applications</strong>. To pause, uncheck that menu item.</p>' +
    '<p><strong>To revoke saved decisions:</strong> use <strong>Privacy → Reset application permissions and pause</strong>.</p><p class="rash-inline-note">App permission choices do not enable Chrome capture.</p>';
  appPanel.append(appBox);
  const appActions = document.createElement('div');
  appActions.className = 'rash-action-row';
  appActions.innerHTML = '<button type="button" id="rash-detection-toggle" disabled>Checking Windows integration…</button>' +
    '<button type="button" id="rash-app-reset" disabled>Reset app permissions</button>' +
    '<span id="rash-app-status" role="status" aria-live="polite"></span>';
  appBox.append(appActions);
  const appToggle = document.getElementById('rash-detection-toggle');
  const appReset = document.getElementById('rash-app-reset');
  const appStatus = document.getElementById('rash-app-status');
  async function readAppDetection() {
    if (!window.rashDesktop?.getDetectionStatus) {
      appStatus.textContent='Windows app detection is unavailable in this session.';
      appToggle.textContent='Unavailable';
      return;
    }
    try {
      const state = await window.rashDesktop.getDetectionStatus();
      if (state.unavailable) throw Error('Windows app detection unavailable');
      appToggle.disabled=false;
      appReset.disabled=false;
      appToggle.textContent=state.enabled ? 'Pause application detection' : 'Enable application detection';
      appToggle.dataset.enabled=String(state.enabled);
      appStatus.textContent=state.enabled ? 'Detecting app identities only. No native text is captured.' : 'Detection paused.';
    } catch (_) {
      appToggle.disabled=true; appReset.disabled=true;
      appToggle.textContent='Detection unavailable';
      appStatus.textContent='Use the RaSh Privacy menu to inspect permissions.';
    }
  }
  appToggle.addEventListener('click', async () => {
    appToggle.disabled=true;
    try {
      const state=await window.rashDesktop.setDetectionEnabled(appToggle.dataset.enabled!=='true');
      if (state.unavailable) throw Error('Detection unavailable');
    } catch (_) { appStatus.textContent='Could not change detection.'; }
    await readAppDetection();
  });
  appReset.addEventListener('click', async () => {
    if (!window.confirm('Reset all saved Windows application decisions and stop detection?')) return;
    appReset.disabled=true;
    try {
      const result=await window.rashDesktop.resetApplicationPermissions();
      if (!result.ok) throw Error('Permission reset failed; detection remains paused.');
      appStatus.textContent='App permissions reset.';
    } catch (error) { appStatus.textContent=error.message; }
    await readAppDetection();
  });
  readAppDetection();


  const websites=panels.get('websites'), files=panels.get('files');
  const siteBox=document.createElement('div');siteBox.className='rash-control-card';
  siteBox.innerHTML='<h3>Desktop website rules</h3><p>One domain per line. Exclusions take priority. These settings do not replace Chrome extension permission prompts.</p>' +
    '<label for="rash-sites">Selected capture sites</label><textarea id="rash-sites" rows="4" placeholder="example.com"></textarea>' +
    '<label for="rash-site-block">Never capture these sites</label><textarea id="rash-site-block" rows="4" placeholder="private.example.com"></textarea>' +
    '<div class="rash-action-row"><button type="button" id="rash-save-sites">Save website rules</button><span id="rash-site-status" role="status"></span></div>' +
    '<div class="rash-inline-note">Chrome extension controls remain in Chrome → Extensions → RaSh Ambient Capture → Extension options. This beta has no single synchronized browser switch.</div>';
  websites.append(siteBox);
  const fileBox=document.createElement('div');fileBox.className='rash-control-card';
  fileBox.innerHTML='<h3>Local folder permissions</h3><p>Use absolute Windows folder paths, one per line. Removing a folder does not erase previously saved records.</p>' +
    '<label for="rash-approved-folders">Approved PDF folders</label><textarea id="rash-approved-folders" rows="4" placeholder="C:\\Users\\...\\Documents"></textarea>' +
    '<label for="rash-excluded-folders">Excluded folders</label><textarea id="rash-excluded-folders" rows="4" placeholder="C:\\Users\\...\\Private"></textarea>' +
    '<div class="rash-action-row"><button type="button" id="rash-save-folders">Save folder rules</button><span id="rash-folder-status" role="status"></span></div>';
  files.append(fileBox);

  const fields={sites:document.getElementById('rash-sites'),block:document.getElementById('rash-site-block'),approved:document.getElementById('rash-approved-folders'),excluded:document.getElementById('rash-excluded-folders')};
  const toLines = value => value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
  let loaded=false;
  async function refresh() {
    const status=document.getElementById('rash-site-status');
    try {
      const res=await fetch('/api/digest/settings');
      if (!res.ok) throw Error('Settings unavailable');
      const data=await res.json();
      fields.sites.value=(data.captureSites||[]).join('\n');
      fields.block.value=(data.excludedSites||[]).join('\n');
      fields.approved.value=(data.approvedFolders||[]).join('\n');
      fields.excluded.value=(data.excludedFolders||[]).join('\n');
      loaded=true;
      status.textContent='';
    } catch (_) {
      loaded=false;status.textContent='Could not load settings; saving is disabled.';
    }
    document.getElementById('rash-save-sites').disabled=!loaded;
    document.getElementById('rash-save-folders').disabled=!loaded;
  }
  async function save(which) {
    const btn=document.getElementById(which==='sites'?'rash-save-sites':'rash-save-folders');
    const status=document.getElementById(which==='sites'?'rash-site-status':'rash-folder-status');
    if (!loaded) { status.textContent='Load settings before saving.';return; }
    const payload=which==='sites' ? {captureSites:toLines(fields.sites.value),excludedSites:toLines(fields.block.value),confirmed:true} :
      {approvedFolders:toLines(fields.approved.value),excludedFolders:toLines(fields.excluded.value),confirmed:true};
    btn.disabled=true; status.textContent='Saving…';
    try {
      const res=await fetch('/api/digest/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      if (!res.ok) throw Error('Could not save. Check domain names or absolute paths.');
      status.textContent='Saved on this device.';
      await refresh();
      status.textContent='Saved on this device.';
    } catch(error) {status.textContent=error.message;}
    finally {btn.disabled=!loaded;}
  }
  document.getElementById('rash-save-sites').addEventListener('click',()=>save('sites'));
  document.getElementById('rash-save-folders').addEventListener('click',()=>save('folders'));
  refresh();

  function select(key) {
    if (!panels.has(key)) key='home';
    for (const [id,panel] of panels) panel.hidden=id!==key;
    for(const button of shell.querySelectorAll('[data-rash-nav]')) {
      const active=button.dataset.rashNav===key;
      button.classList.toggle('is-active',active);
      button.setAttribute('aria-current',active?'page':'false');
    }
    const data=nav.find(row=>row[0]===key);
    document.getElementById('rash-section-title').textContent=data[2];
    document.getElementById('rash-section-description').textContent=data[3];
    main.scrollTop=0;
    if (key==='applications') readAppDetection();
    if ((key==='websites'||key==='files')&&!document.activeElement?.matches('textarea'))refresh();
  }
  shell.addEventListener('click',event=>{
    const button=event.target.closest('[data-rash-nav]');
    if(button)select(button.dataset.rashNav);
  });
  // Existing onboarding links need to reach Privacy now that it has its own panel.
  root.addEventListener('click',event=>{
    const anchor=event.target.closest('a[href="#privacy-controls"]');
    if(anchor)select('privacy');
  });
  select('home');
})();
