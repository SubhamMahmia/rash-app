# Windows application permission beta

Development branch: feat/windows-permission-popup, based on PR #7. No branch was merged.

## Scope
Windows foreground **identity metadata** detection is connected to the permission engine.
The centered popup implements Always Allow, Never Allow, Only This Time, and Always Ask.
Native application text readers are NOT included. Granting access records a decision but does
not start native content capture. No screenshots, window titles, clipboard, UI Automation, or
application text are collected by this detector. Existing Chrome site permissions remain
separate; these native grants do not authorize Chrome page capture or file search.

Detection starts off on every launch. Sunny starts hidden; View > Show Sunny enables it for
the current session. Privacy > Detect Windows applications starts identity-only polling.
Privacy > Reset application permissions and pause clears rules and disables detection.
Always Ask keeps access blocked and prompts on the next observed app activation.
Only This Time ends when RaSh observes another app/process, loses detection, pauses, or exits.
Popup focus is allowed solely to answer the pending prompt; it cannot authorize a read.
Polling is every 1.5 seconds plus probe time: very brief focus changes can be missed.
Executable paths are identifiers, not publisher verification. No production content connector
should be added without process-targeted readers and sensitive-field exclusion tests.

Rules use Electron OS-backed encryption. Storage errors block detection for the session.
Windows lock/unlock and suspend/resume must invalidate temporary grants.
Form-save prompts in Chrome now retain only a form reference and ask before reading values;
navigation or cleared forms lose the save opportunity. Optional autofill learning is disabled
because it previously inspected values before confirmation.

## Download and install
1. Open the successful Windows permission beta run linked from the pull request.
2. Download the RaSh-Windows-permission-beta artifact (GitHub sign-in required) and extract it.
3. Compare the installer SHA256 with SHA256SUMS.txt using Get-FileHash.
4. Run the included RaSh-1.1.0-win.exe. This is an unsigned development beta, not a production release.
5. Open Privacy > Detect Windows applications, then activate a test application.
6. Check all four choices, closing without a choice, app switches, pause, reset, and restart.
   Confirm Sunny is initially hidden. No native text should be stored with any choice.
7. The bundled beta-extension can be loaded unpacked in Chrome if you want to test the
   separate site-permission and form-consent flow.

CI runs the existing regression suite, the focused permission suite, and a real Electron popup
smoke using synthetic executable identity before packaging. The smoke verifies rendering,
centering, IPC preload, and encrypted Never Allow persistence; it does not validate real
foreground detection in an interactive Windows user session. BUILD-COMMIT.txt identifies
the exact source. Do not report native text capture as tested or supported.
