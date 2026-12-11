# RaSh private beta — Windows tester guide

This is an **unsigned development build** for trusted testers, not a public release. Its Chrome extension is unpacked, not store-published.

## Requirements
- Windows 10/11 x64, Chrome, internet for the initial AI model download, sufficient disk space.
- Use only non-sensitive sample documents and browser sites until privacy and security testing is complete.
- **No Git, Node.js, VS Code, or GitHub login is required to run the installer.**

## Install
1. Extract the GitHub Actions artifact ZIP to a folder. Keep `beta-extension` there.
2. Verify the installer SHA-256 against `SHA256SUMS.txt` if possible.
3. Run the `RaSh-*.exe` installer, follow prompts, and open **RaSh** from the Start menu.
4. If Windows SmartScreen or antivirus warns about the unsigned build, **do not disable security**. Report the warning; only proceed if you have verified the build and trust the source. A signed release is still pending.
5. Follow RaSh's local AI/Ollama onboarding. Model downloads may be large and take time.

## Chrome extension
1. In Chrome open `chrome://extensions`.
2. Switch on **Developer mode**.
3. Select **Load unpacked**, then choose the extracted `beta-extension` folder (the one with `manifest.json`).
4. Open the extension's **Details → Extension options** to access the new **Privacy Control Center**.
5. Capture defaults off. Enable it only for public/synthetic test sites. A site choice of **Never track** takes priority over an Allow rule.
6. If the RaSh desktop server has to switch away from port **3000**, Chrome integration may disconnect; report it.

## Smoke test
- Confirm main desktop window and Sunny appear.
- Make sure AI setup and basic chat work.
- Add a disposable sample PDF in an approved folder; ask RaSh to locate and quote its contents.
- Set one benign test domain to **Never track**, and another to **Allow tracking**; verify behavior on a fresh tab.
- Hide the Chrome floating assistant using extension options, then show it again.
- Turn capture off and verify no subsequent pages are saved. Hiding the widget alone does **not** pause capture.
- Restart the app and verify permitted memory persists.

## Send feedback
Describe the test case, what you expected, what happened, Windows version, and a screenshot of any error. Do not submit sensitive memory content, passwords, or private files.

**Known limitations:** This build is unsigned; native-app signing, in-app updates, store extension distribution, cloud sync, and full end-to-end privacy audits are not complete. This beta package is created only after the branch's automated test suite passes.
