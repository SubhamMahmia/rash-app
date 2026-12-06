# RaSh Version 1.0 desktop packaging

The desktop shell starts the local RaSh server and opens the dashboard. User data is intentionally excluded from packaged builds.

Build on Windows:

```text
npm install
npm run dist:win
```

Build on macOS:

```text
npm install
npm run dist:mac
```

The Mac `.dmg` must be built on macOS (or a macOS CI runner). The Chrome extension still needs to be installed once through `chrome://extensions`; Chrome does not allow a normal desktop installer to silently install an unpacked extension.
