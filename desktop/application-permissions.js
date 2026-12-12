'use strict';
const { PermissionEngine, normalizeIdentity } = require('./permission-engine');

// Detection is identity metadata only. Readers must be explicitly registered;
// a grant never creates or enables an OS content reader.
class ApplicationPermissions {
  constructor({ probe, store, prompt, closePrompt = () => {}, ownPopupFocused = () => false,
    ownProcess = pid => pid === process.pid, onError = () => {}, connectors = {} }) {
    this.probe = probe;
    this.prompt = prompt;
    this.closePrompt = closePrompt;
    this.ownPopupFocused = ownPopupFocused;
    this.ownProcess = ownProcess;
    this.onError = onError;
    this.connectors = connectors;
    this.version = 0;
    this.observation = 0;
    this.busy = false;
    this.failed = false;
    let rows = [];
    try { rows = store.load(); if (!Array.isArray(rows)) throw Error('Invalid permissions'); }
    catch (_) { rows = []; this.failed = true; }
    const supported = {};
    for (const row of rows) {
      if (normalizeIdentity({ path: row?.appId, pid: 1, started: '1' }) && row.scope === 'text') supported[row.appId] = ['text'];
    }
    this.engine = new PermissionEngine({ supported, load: () => rows, save: values => {
      try { store.save(values); }
      catch (error) { this.failed = true; this.onError(); throw error; }
    } });
  }
  enable(value) {
    this.version++;
    this.closePrompt();
    this.engine.setEnabled(value === true && !this.failed);
    if (value && this.failed) this.onError();
    return this.engine.enabled;
  }
  resetRules() {
    this.enable(false);
    try {
      this.engine.save([]);
      this.engine.rules.clear();
      return true;
    } catch (_) { return false; }
  }
  async observe() {
    const version = this.version;
    const observation = ++this.observation;
    let raw = null;
    try { raw = await this.probe(); } catch (_) {}
    if (version !== this.version || observation !== this.observation || !this.engine.enabled) return null;
    // The permission popup is our own window, not a newly activated external app.
    // This exception is only for deciding the displayed request, never capture.
    if (raw && this.ownProcess(raw.pid)) {
      if (this.ownPopupFocused()) return { popup: true };
      raw = null;
    }
    const identity = normalizeIdentity(raw);
    if (identity) this.engine.supported.set(identity.appId, new Set(['text']));
    const epoch = this.engine.epoch;
    const current = this.engine.observe(raw);
    if (epoch !== this.engine.epoch) this.closePrompt();
    return current;
  }
  async tick() {
    if (this.busy || !this.engine.enabled) return;
    this.busy = true;
    try {
      const current = await this.observe();
      if (!current || current.popup) return;
      const request = this.engine.request('text');
      if (request) this.prompt(request, !!this.connectors[current.appId]);
    } finally { this.busy = false; }
  }
  async decide(request, mode) {
    if (!['always_allow', 'never_allow', 'only_this_time', 'always_ask', 'dismiss'].includes(mode)) return false;
    if (!await this.observe()) return false;
    const result = this.engine.decide(request, mode);
    this.closePrompt();
    return result;
  }
  async capture(appId, commit) {
    const connector = this.connectors[appId];
    if (!connector || typeof commit !== 'function') return false;
    const current = await this.observe();
    if (!current || current.popup || current.appId !== appId ||
        !this.engine.allows(appId, 'text', current.session)) return false;
    const epoch = this.engine.epoch, version = this.version;
    // The reader must target this exact process, never whichever window is active.
    const content = await connector.read(current);
    const latest = await this.observe();
    if (!latest || latest.popup || version !== this.version || epoch !== this.engine.epoch ||
        !this.engine.allows(appId, 'text', current.session)) return false;
    // commit must be synchronous; no queued write may outlive its authorization.
    commit(content);
    return true;
  }
}
module.exports = { ApplicationPermissions };
