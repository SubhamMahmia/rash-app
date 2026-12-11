# Developer recovery/setup
Install Git, a supported Node.js version (verify against repository/CI and native dependencies), and the necessary platform build tools. Use separate GitHub accounts with appropriate access.
```sh
git clone https://github.com/SubhamMahmia/rash-app.git
cd rash-app
git fetch --all
git switch main
npm ci
npm test
npm run eval
npm run desktop
```
If dependencies or tests fail, record exact commands/errors; do not bypass checks. Review model provisioning and permissions during onboarding. Package on appropriate OS with npm run dist:win or npm run dist:mac; scripts provision OCR first. Verify clean install/uninstall and first-run behavior. Never copy private local databases or credentials to GitHub.
For work: git switch -c feature/<short-name>; commit reviewed changes and open PR. Keep main stable.
