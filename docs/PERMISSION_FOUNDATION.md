# Permission foundation (development only)

This is not wired to RaSh's current capture paths or UI. No foreground polling starts automatically and no content is read. The default registry is empty. Integration must explicitly supply trusted, verified connector identities and data scopes. Executable path and PID/start time are identification metadata, not proof of publisher or trust. The Windows adapter is an on-demand probe, not a continuous foreground event service.

Rules are per application and data scope. Global enable is false on every process start. Only This Time ends on foreground application/process change or loss of a trustworthy observation. Always Ask is not an allow decision; a subsequent explicit grant is required. No prompt repeats within an activation. A caller must refresh the foreground observation before acting on any pending prompt or authorizing a write.

The optional Electron safeStorage adapter requires OS-backed encryption. Pass an app-private userData filename only; fail closed and present a visible error if storage fails. A failed disk write cannot guarantee durable revocation across restarts; do not enable capture after an unresolved storage error. No content or audit history is persisted here.

Existing website capture and file search are unchanged and are NOT gated by this module. Before any rollout, integrate the permission check at the real capture boundary and validate protected surfaces, sensitive data, pause, revocation, and in-flight writes. No publisher verification, native permission dialog, background poller, or ChatGPT Desktop connector is implemented. Windows foreground API execution must be tested in an interactive Windows session.

Run focused checks: node --test test/permission-foundation.test.js
