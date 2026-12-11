# Known issues and verification gaps
- Original local Codex sessions and unpushed work not recovered; pushed repository survives.
- Current test suite and evaluation have not been executed in this audit.
- Clean Windows and macOS installer, signing/notarization, browser store availability and runtime model performance not verified.
- Verify unknown requests never return unrelated files; validate changed/revoked evidence, exact citations, consent and isolation.
- Branch comparison against main on 2026-12-11: feature/smart-recall 0 ahead/15 behind; rash-desktop-build-review 6 ahead/12 behind (desktop/server/package/build changes); build/macos-latest-20261206 6 ahead/7 behind (Mac workflow). Do not blindly merge diverged branches.
- Repository public; do not commit secrets, real user data, private conversations or local databases.
