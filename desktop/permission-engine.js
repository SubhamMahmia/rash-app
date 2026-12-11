'use strict';

function normalizeIdentity(value) {
  if (!value || typeof value.path !== 'string' || value.path.length > 1024 ||
      !/^[a-z]:\\[^<>:"/|?*\u0000-\u001f]+\.exe$/i.test(value.path) ||
      value.path.split('\\').some(p => p === '.' || p === '..') ||
      !Number.isSafeInteger(value.pid) || value.pid <= 0 ||
      typeof value.started !== 'string' || !/^\d{1,20}$/.test(value.started)) return null;
  return { appId: value.path.toLowerCase(), session: `${value.pid}:${value.started}` };
}

class PermissionEngine {
  constructor({ supported = {}, load = () => [], save = () => { throw Error('Permission storage unavailable'); } } = {}) {
    this.supported = new Map(Object.entries(supported).map(([id, scopes]) => [id.toLowerCase(), new Set(scopes)]));
    this.save = save;
    this.rules = new Map();
    this.enabled = false;
    this.current = null;
    this.epoch = 0;
    this.prompted = new Set();
    this.pending = new Map();
    this.temporary = new Set();
    try {
      const rows = load();
      if (!Array.isArray(rows)) throw Error('Invalid permission storage');
      for (const row of rows) {
        if (!row || !this.supported.get(row.appId)?.has(row.scope) ||
            !['always_allow','never_allow','always_ask'].includes(row.mode)) continue;
        const key = this.key(row.appId, row.scope);
        // A duplicate may mean corruption; discard the entire snapshot.
        if (this.rules.has(key)) throw Error('Duplicate permission');
        this.rules.set(key, row.mode);
      }
    } catch (_) { this.rules.clear(); }
  }
  key(id, scope) { return JSON.stringify([id, scope]); }
  reset() {
    this.current = null;
    this.epoch++;
    this.prompted.clear();
    this.pending.clear();
    this.temporary.clear();
  }
  setEnabled(value) {
    if (value !== true) { this.enabled = false; this.reset(); }
    else if (!this.enabled) { this.reset(); this.enabled = true; }
  }
  observe(raw) {
    if (!this.enabled) return null;
    const next = normalizeIdentity(raw);
    if (!next || !this.supported.has(next.appId)) {
      if (this.current) this.reset();
      return null;
    }
    if (!this.current || this.current.appId !== next.appId || this.current.session !== next.session) {
      this.reset();
      this.current = next;
    }
    return { ...this.current };
  }
  request(scope) {
    const appId = this.current?.appId;
    if (!this.enabled || !this.supported.get(appId)?.has(scope)) return null;
    const key = this.key(appId, scope);
    if (this.prompted.has(key) || this.temporary.has(key) ||
        ['always_allow','never_allow'].includes(this.rules.get(key))) return null;
    const token = this.epoch;
    this.prompted.add(key);
    this.pending.set(key, token);
    return { appId, scope, token };
  }
  decide(request, mode) {
    if (!request || !this.enabled || request.appId !== this.current?.appId ||
        !this.supported.get(request.appId)?.has(request.scope)) return false;
    const key = this.key(request.appId, request.scope);
    if (!this.pending.has(key) || this.pending.get(key) !== request.token || request.token !== this.epoch) return false;
    this.pending.delete(key);
    if (mode === 'dismiss') return true;
    if (mode === 'only_this_time') { this.temporary.add(key); return true; }
    return this.setRule(request.appId, request.scope, mode);
  }
  setRule(appId, scope, mode) {
    if (!this.supported.get(appId)?.has(scope) ||
        !['always_allow','never_allow','always_ask','not_configured'].includes(mode)) return false;
    const key = this.key(appId, scope);
    this.temporary.delete(key);
    this.pending.delete(key);
    const next = new Map(this.rules);
    if (mode === 'not_configured') next.delete(key);
    else next.set(key, mode);
    try {
      this.save([...next].map(([encoded, value]) => {
        const [id, dataType] = JSON.parse(encoded);
        return { appId: id, scope: dataType, mode: value };
      }));
    } catch (_) {
      // Fail closed for this process, including any previous allow decision.
      this.rules.clear();
      this.setEnabled(false);
      return false;
    }
    this.rules = next;
    return true;
  }
  // A consent check, not a complete capture authorization. The caller must still
  // verify connector identity, OS access, sensitive-surface exclusions and content.
  allows(appId, scope, session) {
    if (!this.enabled || this.current?.appId !== appId || this.current?.session !== session ||
        !this.supported.get(appId)?.has(scope)) return false;
    const key = this.key(appId, scope);
    const mode = this.rules.get(key);
    return mode !== 'never_allow' && (mode === 'always_allow' || this.temporary.has(key));
  }
}

function encryptedRuleStore(filename, safeStorage) {
  const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
  const available = () => {
    if (!safeStorage.isEncryptionAvailable() || safeStorage.getSelectedStorageBackend?.() === 'basic_text') throw Error('OS-backed encryption unavailable');
  };
  return {
    load() {
      available();
      try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(filename))); }
      catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    },
    save(rows) {
      available();
      const temp = path.join(path.dirname(filename), '.permission-' + crypto.randomUUID());
      try {
        fs.writeFileSync(temp, safeStorage.encryptString(JSON.stringify(rows)), { flag:'wx', mode:0o600 });
        fs.renameSync(temp, filename);
      } catch (error) {
        try { fs.unlinkSync(temp); } catch (_) {}
        // A failed revocation must not silently restore an older allow on restart.
        // The caller must surface the storage failure and keep capture disabled.
        throw error;
      }
    }
  };
}

module.exports = { PermissionEngine, normalizeIdentity, encryptedRuleStore };
