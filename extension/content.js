// RaSh Ambient Capture - content script
// Draws the floating widget (Ask panel + ON/OFF switch) and reads page TEXT.
// Never screenshots or pixels. Text is only saved when the master switch is ON.

(function () {
  // Only run in the top page of normal websites
  if (window.top !== window) return;
  if (!/^https?:$/.test(location.protocol)) return;
  // Never capture RaSh's own local server pages
  if (location.hostname === "localhost" || location.hostname === "127.0.0.1") return;
  // Don't inject twice (extension reload / duplicate injection)
  if (document.getElementById("rash-widget-host")) return;

  // Bumped whenever routing changes, so a stale content script in an already-open tab is obvious
  // from the console instead of looking like a detection bug. Chrome keeps running the old script
  // in open tabs until the extension is reloaded AND the tab refreshed.
  console.log("[RaSh] content script loaded (routing v2: gmail + file recall + page/memory)");

  const MAX_CHARS = 8000;
const MIN_CHARS = 80;
  const CHAT_KEY = "rashChatHistory"; // shared conversation in chrome.storage.local (see background.js)

  // ---------- Privacy: private sites and sensitive numbers ----------
  const PRIVATE_HOSTS = ["mail.google.com", "outlook.live.com", "outlook.office.com", "mail.yahoo.com"];
  const PRIVATE_HOST_WORDS = /bank|netbanking|paytm|phonepe|hdfcbank|icicibank|sbi|axisbank/;

  function isPrivateHost(host) {
    const h = String(host || "").toLowerCase();
    return PRIVATE_HOSTS.some((p) => h === p || h.endsWith("." + p)) || PRIVATE_HOST_WORDS.test(h);
  }

  // Remove OTP-like numbers (4-8 digits near otp / code / pin) and card-like numbers (13-19 digits)
  function scrubSensitive(text) {
    return String(text || "")
      .replace(/\b(?:\d[ -]?){12,18}\d\b/g, "[removed]")
      .replace(/\b(otp|code|pin|passcode)\b([^\d\n]{0,25})\d{4,8}\b/gi, "$1$2[removed]")
      .replace(/\b\d{4,8}\b(?=[^\d\n]{0,25}\b(?:otp|code|pin|passcode)\b)/gi, "[removed]");
  }

  function safeCaptureUrl(value) {
    try {
      const url = new URL(value);
      return url.origin + url.pathname;
    } catch (_) { return "[page URL unavailable]"; }
  }

  let enabled = false;
  let lastCaptured = "";
  let captureInFlight = "";
  let pageEnteredAt = Date.now();
  const DWELL_MS = 25000;
  let panelOpen = false;

  // Every local change to `enabled` is timestamped. The cross-tab sync listener further down only
  // accepts an incoming update if it's not older than the last one this tab has already applied, so
  // a delayed echo of a stale change (from this tab's own earlier write, or another tab's) can never
  // clobber a more recent local change, no matter how many rapid on/off cycles happen in between.
  let lastEnabledChangeAt = 0;
  function setEnabledLocally(next, callback) {
    const at = Date.now();
    lastEnabledChangeAt = at;
    enabled = next;
    render();
    safeSend({ type: "RASH_SET_STATE", enabled: next, at: at }, callback);
  }

  // ---------- Icons (small inline SVG, no emoji) ----------
  const ICON_PATHS = {
    send: '<path d="M12 19V5"/><path d="M5 12l7-7 7 7"/>',
    close: '<path d="M6 6l12 12"/><path d="M18 6L6 18"/>',
    trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6"/><path d="M14 11v6"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0"/><path d="M12 18v3"/>',
    clip: '<path d="M21.44 11.05l-9.19 9.19a5 5 0 0 1-7.07-7.07l9.19-9.19a3.5 3.5 0 0 1 4.95 4.95l-9.2 9.19a1.5 1.5 0 0 1-2.12-2.12l8.49-8.48"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6 1.65 1.65 0 0 0 10 3.09V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    external: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6"/><path d="M9 17h6"/>',
    sheet: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16"/><path d="M4 15h16"/><path d="M10 4v16"/>',
    slides: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8"/><path d="M12 16v4"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 9"/>',
    archive: '<path d="M4 8h16v12H4z"/><path d="M3 4h18v4H3z"/><path d="M10 12h4"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    play: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9.5v5l4.5-2.5z"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18"/><path d="M8 3v4"/><path d="M16 3v4"/>',
    arrow: '<path d="M5 12h14"/><path d="M13 6l6 6-6 6"/>'
  };
  function icon(name, size) {
    return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="none" stroke="currentColor" ' +
      'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICON_PATHS[name] || "") + '</svg>';
  }

  // ---------- RaSh's mark: one small geometric glyph (a node in a hexagon), the same at every size ----------
  // Header, side tab, chat avatar, searching row and the empty chat all use it. The state is still a class on the
  // wrapper; it only changes how the mark is lit: a slow pulse while searching, a steady glow while listening or
  // answering, one brief brighter flash on a found answer or a saved page, dim and still when nothing was found,
  // the AI engine or server is down, or RaSh is OFF. No face, no expressions.
  const MARK_SVG = '<svg class="mk" viewBox="0 0 32 32" aria-hidden="true" focusable="false">' +
    '<circle class="mk-halo" cx="16" cy="16" r="15"/>' +
    '<path d="M16 4.5L25.96 10.25V21.75L16 27.5L6.04 21.75V10.25Z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>' +
    '<path d="M16 16V9.5M16 16L21.63 19.25M16 16L10.37 19.25" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>' +
    '<circle class="mk-core" cx="16" cy="16" r="3.2" fill="currentColor"/>' +
    "</svg>";

  // ---------- The dog: a small sitting companion in the panel's bottom-right corner ----------
  // Simple geometric shapes in the navy theme, facing the chat. Each moving part is its own group, so CSS
  // can turn it on its own pivot: the whole dog (bounce), tail (wag), head (tilt), ear (twitch), eye (blink).
  const DOG_SVG = '<svg class="dg" viewBox="0 0 64 64" aria-hidden="true" focusable="false">' +
    '<ellipse class="dg-shadow" cx="32" cy="60.3" rx="17" ry="2.2"/>' +
    '<g class="dg-dog">' +
      '<g class="dg-tail"><path class="dg-tailfur" d="M44 48.5C51.5 48 55.2 42.5 53.4 34.8"/><circle class="dg-light" cx="53.4" cy="34.8" r="2.4"/></g>' +
      '<rect class="dg-dark" x="30" y="47" width="5" height="12" rx="2.5"/>' +
      '<ellipse class="dg-fur" cx="40.5" cy="50.5" rx="9" ry="8.5"/>' +
      '<ellipse class="dg-fur" cx="32" cy="45.5" rx="11" ry="12"/>' +
      '<ellipse class="dg-light" cx="25" cy="45" rx="4.6" ry="7.8"/>' +
      '<rect class="dg-fur" x="23.5" y="46.5" width="5.6" height="12.6" rx="2.8"/>' +
      '<ellipse class="dg-light" cx="26.3" cy="59" rx="3.8" ry="1.9"/>' +
      '<ellipse class="dg-light" cx="32.5" cy="59.2" rx="3.2" ry="1.7"/>' +
      '<ellipse class="dg-light" cx="43.5" cy="59" rx="4.6" ry="2"/>' +
      '<path class="dg-collar" d="M20.5 34.5Q28 39 36.5 34"/><circle class="dg-light" cx="27.8" cy="38.2" r="1.7"/>' +
      '<g class="dg-head">' +
        '<circle class="dg-fur" cx="27" cy="24.5" r="10.5"/>' +
        '<ellipse class="dg-light" cx="18.2" cy="28.4" rx="7" ry="4.9"/>' +
        '<ellipse class="dg-ink" cx="12" cy="26.7" rx="2.4" ry="1.9"/>' +
        '<path class="dg-mouth" d="M14.8 31.1q2.6 1.7 5.2 0"/>' +
        '<g class="dg-eye"><ellipse class="dg-ink" cx="22.6" cy="21.6" rx="1.8" ry="2"/><circle class="dg-shine" cx="23.2" cy="21" r="0.6"/></g>' +
        '<g class="dg-ear"><ellipse class="dg-dark" cx="32.5" cy="23.5" rx="4.2" ry="8" transform="rotate(16 32.5 23.5)"/></g>' +
      "</g>" +
    "</g>" +
    "</svg>";

  const SUNNY_SPRITE_URL = (() => { try { return chrome.runtime.getURL("assets/RaSh-Sunny-standing-sheet.png"); } catch (_) { return ""; } })();
  const SUNNY_DESK_URL = (() => { try { return chrome.runtime.getURL("assets/RaSh-Sunny-sprite-sheet.png"); } catch (_) { return ""; } })();

  const MASCOT_LABELS = {
    files: "RaSh, searching files", reading: "RaSh, reading", saving: "RaSh, saving locally", clarification: "RaSh needs clarification", error: "RaSh, error", cancelled: "RaSh, cancelled", idle: "RaSh", greet: "RaSh", hello: "RaSh", smile: "RaSh", listening: "RaSh, listening",
    thinking: "RaSh, searching", talking: "RaSh, answering", happy: "RaSh, found an answer",
    notfound: "RaSh, nothing found", offline: "RaSh, AI engine not responding", nod: "RaSh saved this page", paused: "RaSh is paused"
  };
  const MASCOT_ONE_SHOT = { greet: 1500, happy: 1300, smile: 1200, hello: 900, nod: 1000 }; // ms; one timeout back to rest, no loops

  function mascotNode(size, state, opts) {
    const o = opts || {};
    const head = o.head != null ? o.head : size < 60;
    const w = document.createElement("span");
    w.className = "rmw" + (head ? " rm-head" : "") + (o.tiny ? " tiny" : "") + (o.small ? " sm" : "");
    w.style.setProperty("--s", size + "px");
    w.style.height = size + "px";
    w.style.width = size + "px";
    if (o.decorative) w.setAttribute("aria-hidden", "true");
    else w.setAttribute("role", "img");
    const float = document.createElement("span"); // dims as a whole (not found, offline, OFF)
    float.className = "rm";
    const react = document.createElement("span"); // the side tab's hover lift
    react.className = "rj";
    react.innerHTML = MARK_SVG; // fixed markup, no page or user text
    if (SUNNY_SPRITE_URL) {
      const sunny = document.createElement("span");
      sunny.className = "sunny-sprite";
      sunny.style.backgroundImage = `url("${SUNNY_SPRITE_URL}")`;
      react.appendChild(sunny);
    }
    float.appendChild(react);
    w.appendChild(float);
    setMascot(w, state || "idle");
    return w;
  }
  function mascotState(w) {
    const c = w ? [...w.classList].find((x) => x.startsWith("is-")) : null;
    return c ? c.slice(3) : "idle";
  }
  function setMascot(w, state) {
    if (!w) return;
    clearTimeout(w._rmTimer);
    const replay = !!MASCOT_ONE_SHOT[state] || mascotState(w) === state;
    [...w.classList].filter((c) => c.startsWith("is-") || c.startsWith("fx-")).forEach((c) => w.classList.remove(c));
    if (replay && w.isConnected) void w.getBoundingClientRect(); // lets a one-shot animation play again
    w.classList.add("is-" + state);
    // Animation is silent. Speech belongs to an actual reply, not to every pose change.
    if (w.getAttribute("role") === "img") w.setAttribute("aria-label", MASCOT_LABELS[state] || "RaSh");
    if (MASCOT_ONE_SHOT[state]) w._rmTimer = setTimeout(() => setMascot(w, w._rmRest ? w._rmRest() : "idle"), MASCOT_ONE_SHOT[state]);
  }

  // ---------- Theme: monochrome black/white set of CSS variables on the shadow host ----------
  // Contrast checked: primary text and controls remain high-contrast while secondary text and borders stay subdued.
  const THEME_CSS = `
      :host {
        color-scheme: dark;
        --rs-bg: #080d15; --rs-surface: #0d1726; --rs-surface2: #16263b; --rs-input: #090f19;
        --rs-text: #F7F7F5; --rs-text2: #A4A4A4;
        --rs-accent: #a8ceff; --rs-accent-text: #c2ddff; --rs-accent-soft: #203551; --rs-cite: #c2ddff; --rs-on-accent: #091321;
        --rs-line: #3A3A3E; --rs-dot-off: #707070;
        --rs-tab: #141416; --rs-tab-ring: #D8D8D8; --rs-tab-text: #F7F7F5;
        --rs-shadow: 0 1px 2px rgba(0, 0, 0, 0.5), 0 18px 50px rgba(0, 0, 0, 0.62);
        --rs-tab-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
      }
  `;
  const FONT_STACK = 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif';

  // ---------- Floating widget (Shadow DOM keeps it isolated from the page) ----------
  const host = document.createElement("div");
  host.id = "rash-widget-host";
  host.style.cssText = "all:initial;position:fixed;top:0;right:0;width:0;height:0;z-index:2147483647;";
  const shadow = host.attachShadow({ mode: "closed" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
${THEME_CSS}
      * { box-sizing: border-box; }
      .wrap {
        position: fixed; top: 50%; right: 0; display: flex; align-items: center;
        font-family: ${FONT_STACK};
        font-size: 13px; line-height: 1.5; color: var(--rs-text); -webkit-font-smoothing: antialiased;
        transform: translateY(-50%);
      }
      button { font-family: inherit; }
      .switch:focus-visible, .x:focus-visible, .chip:focus-visible, .send:focus-visible, .mic:focus-visible, .btn:focus-visible,
      .dock:focus-visible, a.source:focus-visible, .src:focus-visible, .cite:focus-visible, .seg button:focus-visible {
        outline: 2px solid var(--rs-accent); outline-offset: 2px;
      }

      /* ---- Panel: restrained border and layered shadow create premium depth without gloss ---- */
      .panel {
        display: none; flex-direction: column;
        width: min(440px, calc(100vw - 24px)); max-width: calc(100vw - 24px); max-height: min(680px, 86vh);
        margin-right: 12px;
        background: var(--rs-bg); color: var(--rs-text);
        border: 1px solid #303034; border-radius: 16px; overflow: hidden;
        box-shadow: var(--rs-shadow);
        transform-origin: right center;
      }
      .panel.show { display: flex; animation: enter 0.2s cubic-bezier(0.2, 0.8, 0.2, 1); }
      @keyframes enter { from { opacity: 0; transform: translateX(8px) scale(0.97); } to { opacity: 1; transform: none; } }

      /* gap 8 and the icon buttons a little closer, so "Saving pages" stays on one line */
      .head { display: flex; align-items: center; gap: 8px; padding: 14px 10px 10px 14px; flex: none; background: linear-gradient(180deg, rgba(22,38,59,0.42), transparent); border-bottom: 1px solid rgba(58,58,62,0.55); }
      .head .x:not([hidden]) + .x { margin-left: -4px; }
      .logo { width: 34px; height: 34px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; }
      .titles { flex: 1; min-width: 0; }
      .ttl { font-weight: 650; font-size: 14px; letter-spacing: -0.01em; color: var(--rs-text); white-space: nowrap; }
      .sub { font-size: 12px; color: var(--rs-text2); display: flex; align-items: center; gap: 6px; white-space: nowrap; min-width: 0; }
      .sub span:last-child { overflow: hidden; text-overflow: ellipsis; }
      .dot { width: 7px; height: 7px; flex-shrink: 0; border-radius: 50%; background: var(--rs-dot-off); }
      .dot.on { background: var(--rs-accent); animation: save-pulse 1.8s ease-in-out infinite; }
      @keyframes save-pulse { 0%, 100% { box-shadow: 0 0 0 0 transparent; } 50% { box-shadow: 0 0 0 3px color-mix(in srgb, var(--rs-accent) 22%, transparent); } }
      .onoff { flex-shrink: 0; font-size: 12px; font-weight: 600; white-space: nowrap; color: var(--rs-text2); }
      .onoff.on { color: var(--rs-accent-text); }

      /* Switch: OFF is an outlined track with a small knob; ON fills with the accent (fades in) and the knob slides */
      .switch {
        all: unset; cursor: pointer; position: relative; flex-shrink: 0;
        width: 38px; height: 22px; border-radius: 999px; background: var(--rs-surface2); box-shadow: inset 0 0 0 1.5px var(--rs-line);
      }
      .switch::before { content: ""; position: absolute; inset: 0; border-radius: inherit; background: var(--rs-accent); opacity: 0; transition: opacity 0.2s ease; }
      .switch::after {
        content: ""; position: absolute; top: 2px; left: 2px; width: 18px; height: 18px;
        border-radius: 50%; background: var(--rs-text2); transform: scale(0.7); transition: transform 0.2s ease;
      }
      .switch.on::before { opacity: 1; }
      .switch.on::after { background: var(--rs-on-accent); transform: translateX(16px); box-shadow: 0 1px 2px rgba(0,0,0,0.25); }

      .x {
        all: unset; cursor: pointer; width: 30px; height: 30px; flex-shrink: 0;
        display: flex; align-items: center; justify-content: center; border-radius: 10px; color: var(--rs-text2);
      }
      .x:hover { background: var(--rs-surface2); color: var(--rs-text); }
      .x[hidden] { display: none; }

      /* ---- Attached file (paperclip / drag-and-drop) ---- */
      .attach-row[hidden] { display: none; }
      .attach-row { padding: 0 16px; }
      .attach-row .card { padding: 10px 12px; }
      .attach-row .file { padding: 0; background: none; }
      .panel.drag-over { outline: 2px dashed var(--rs-accent); outline-offset: -4px; }
      .x.confirm {
        width: auto; padding: 0 9px; font-size: 12px; font-weight: 600; white-space: nowrap;
        color: var(--rs-accent-text); background: var(--rs-accent-soft); box-shadow: inset 0 0 0 1.5px var(--rs-accent);
      }

      /* ---- Conversation ---- */
      /* The bottom padding is the dog's spot: scrolled to the newest message, nothing sits under it */
      .chat { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 16px 16px 64px; display: flex; flex-direction: column; gap: 12px; overscroll-behavior: contain; }
      /* Thin rounded scrollbar; overflow:auto means it only appears when there is something to scroll */
      .chat::-webkit-scrollbar { width: 10px; }
      .chat::-webkit-scrollbar-track { background: transparent; }
      .chat::-webkit-scrollbar-thumb { background: var(--rs-line); border-radius: 10px; border: 3px solid transparent; background-clip: padding-box; }
      .chat::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
      /* Empty chat: the mark, a greeting, and three suggestions */
      .empty { text-align: center; padding: 2px 4px 4px; color: var(--rs-text2); }
      .hero { display: flex; justify-content: center; margin: 6px 0 14px; }
      .empty .big { font-size: 16px; font-weight: 650; color: var(--rs-text); margin-bottom: 4px; letter-spacing: -0.01em; text-wrap: balance; }
      .empty .lede { font-size: 12.5px; color: var(--rs-text2); text-wrap: balance; }
      .empty .big, .empty .lede { animation: rise 0.32s ease both; }
      .empty .lede { animation-delay: 0.04s; }
      .chips { display: flex; flex-direction: column; gap: 8px; margin-top: 18px; }
      .chip {
        all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; gap: 10px; width: 100%;
        padding: 9px 12px 9px 8px; border-radius: 10px; text-align: left;
        background: var(--rs-surface2); color: var(--rs-text); font-size: 13px;
        animation: rise 0.32s ease both;
      }
      .chip:nth-child(2) { animation-delay: 0.05s; }
      .chip:nth-child(3) { animation-delay: 0.1s; }
      .chip .ci {
        flex-shrink: 0; width: 28px; height: 28px; border-radius: 9px; display: flex; align-items: center; justify-content: center;
        background: var(--rs-surface); color: var(--rs-text2);
      }
      .chip .ct { flex: 1; min-width: 0; }
      .chip .ca { flex-shrink: 0; display: flex; color: var(--rs-accent-text); opacity: 0; transform: translateX(-4px); transition: opacity 0.2s ease, transform 0.2s ease; }
      .chip:hover, .chip:focus-visible { background: var(--rs-accent-soft); }
      .chip:hover .ci, .chip:focus-visible .ci { color: var(--rs-accent-text); }
      .chip:hover .ca, .chip:focus-visible .ca { opacity: 1; transform: none; }
      .chip.sm { padding: 6px 10px 6px 6px; font-size: 12.5px; }
      .chip.sm .ci { width: 24px; height: 24px; border-radius: 8px; }
      @keyframes rise { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
      /* After "not found": up to two follow-up questions */
      .follow { display: flex; flex-direction: column; gap: 6px; }
      .follow .fl { font-size: 12px; color: var(--rs-text2); margin: 0 2px; }

      .me {
        align-self: flex-end; max-width: 85%; padding: 8px 12px; word-break: break-word;
        background: var(--rs-accent-soft); color: var(--rs-text); border-radius: 14px 14px 4px 14px;
      }
      .card { align-self: stretch; padding: 16px 14px 12px; border: 1px solid #29292D; border-radius: 11px; position: relative; background: var(--rs-surface); color: var(--rs-text); }
      .card, .me { animation: bubble-in 0.15s ease both; }
      @keyframes bubble-in { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
      /* The newest answer's avatar sits on the card's top edge, in a ring of the panel colour */
      .card > .peek {
        position: absolute; top: -13px; left: 10px; width: 30px; height: 30px; border-radius: 50%;
        display: flex; align-items: center; justify-content: center; background: var(--rs-bg);
      }
      /* Sunny belongs to the edge companion. Answer cards stay clean and content-focused. */
      .card > .peek { display: none !important; }
      .card.muted { color: var(--rs-text2); }
      .card.error { color: var(--rs-text); box-shadow: inset 3px 0 0 var(--rs-accent); }
      .label { font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--rs-text2); margin-bottom: 6px; }
      .ctitle { font-weight: 650; color: var(--rs-text); margin-bottom: 4px; word-break: break-word; letter-spacing: -0.005em; }
      .body { color: var(--rs-text); word-break: break-word; white-space: pre-wrap; }
      .meta { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin-top: 12px; font-size: 12px; color: var(--rs-text2); }
      a.source {
        display: inline-flex; align-items: center; gap: 5px; max-width: 100%;
        padding: 3px 10px; border-radius: 999px; text-decoration: none; background: var(--rs-surface2); color: var(--rs-text);
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      a.source:hover { background: var(--rs-accent-soft); }
      a.source svg { flex-shrink: 0; }

      /* Sources under an answer, and the [n] badges in its text that point at them */
      .cite {
        all: unset; cursor: pointer; display: inline-block; min-width: 9px; padding: 0 5px; margin: 0 1px;
        font-size: 10.5px; font-weight: 650; line-height: 16px; text-align: center; vertical-align: 1px;
        border-radius: 6px; background: var(--rs-accent-soft); color: var(--rs-cite);
      }
      .cite:hover, .cite:focus-visible { background: var(--rs-accent); color: var(--rs-on-accent); }
      .srcs { display: flex; flex-direction: column; gap: 6px; margin-top: 12px; }
      .src {
        all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 9px; width: 100%;
        padding: 7px 10px; border-radius: 11px; background: var(--rs-surface2); cursor: pointer; font-family: inherit;
      }
      .src:hover, .src:focus-visible { background: var(--rs-accent-soft); }
      .src.static { cursor: default; }
      .src.static:hover { background: var(--rs-surface2); }
      .src.flash { background: var(--rs-accent-soft); box-shadow: inset 0 0 0 1.5px var(--rs-accent); }
      .src .n { flex-shrink: 0; min-width: 10px; font-size: 10.5px; color: var(--rs-text2); text-align: right; }
      .src .av {
        flex-shrink: 0; width: 24px; height: 24px; border-radius: 7px; background: var(--rs-surface); color: var(--rs-text);
        display: flex; align-items: center; justify-content: center; font-size: 11px; font-weight: 650;
      }
      .src .txt { min-width: 0; flex: 1; display: flex; flex-direction: column; }
      .src .st { color: var(--rs-text); font-size: 12.5px; line-height: 1.35; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .src .sm { color: var(--rs-text2); font-size: 11.5px; line-height: 1.35; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .card.calm { color: var(--rs-text); }
      .tip { margin-top: 6px; font-size: 12px; color: var(--rs-text2); }

      .file { display: flex; flex-direction: column; gap: 10px; padding: 10px 12px; margin-top: 8px; border: 1px solid #303034; border-radius: 10px; background: var(--rs-surface2); }
      .frow1 { display: flex; gap: 10px; align-items: center; }
      .ficon {
        width: 32px; height: 32px; flex-shrink: 0; display: flex; align-items: center; justify-content: center;
        border-radius: 9px; background: var(--rs-surface); color: var(--rs-text2);
      }
      .fname { font-weight: 600; color: var(--rs-text); word-break: break-word; }
      .fpath { font-size: 12px; color: var(--rs-text2); }
      .frow { display: flex; gap: 8px; }
      .btn {
        all: unset; cursor: pointer; padding: 6px 12px; border-radius: 10px; font-size: 12px; font-weight: 600;
        background: var(--rs-accent); color: var(--rs-on-accent); transition: transform 0.15s ease;
      }
      .btn:hover { transform: translateY(-1px); }
      .btn.ghost { background: transparent; color: var(--rs-text); box-shadow: inset 0 0 0 1px var(--rs-line); }
      .btn.ghost:hover { background: var(--rs-surface2); transform: none; }
      .btn:disabled { cursor: wait; opacity: 0.58; transform: none; }

      /* ---- Searching: the pulsing mark, a small prop for what RaSh is looking through, and one honest line ---- */
      .thinkrow { align-self: flex-start; display: flex; align-items: center; gap: 8px; }
      .thinkbub {
        display: flex; align-items: center; gap: 8px; padding: 7px 12px 7px 9px; border-radius: 14px;
        background: var(--rs-surface); color: var(--rs-text2); font-size: 12.5px;
      }
      .thinkbub:empty { display: none; }
      .thinkbub::after { content: "···"; letter-spacing: 2px; animation: typing 0.9s ease-in-out infinite; }
      @keyframes typing { 0%, 100% { opacity: 0.35; } 50% { opacity: 1; } }
      .prop { width: 20px; height: 20px; flex-shrink: 0; color: var(--rs-accent); overflow: visible; }
      .pr-paper { animation: pr-bob 1.4s ease-in-out infinite; }
      .pr-tri { transform-box: fill-box; transform-origin: center; animation: pr-pulse 1.2s ease-in-out infinite; }
      .pr-hands { transform-box: view-box; transform-origin: 12px 12px; animation: pr-rewind 1.8s linear infinite; }
      .pr-sheet { transform-box: fill-box; transform-origin: 50% 0; animation: pr-flip 1.6s ease-in-out infinite; }
      .pr-meridian { transform-box: fill-box; transform-origin: center; animation: pr-spin 1.8s ease-in-out infinite; }
      .pr-scan { animation: pr-scan 1.6s ease-in-out infinite; }
      .pr-glass { animation: pr-orbit 1.8s ease-in-out infinite; }
      @keyframes pr-bob { 0%, 100% { transform: translateY(1.5px); } 50% { transform: translateY(-2px); } }
      @keyframes pr-pulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.22); } }
      @keyframes pr-rewind { to { transform: rotate(-360deg); } }
      @keyframes pr-flip { 0%, 30% { transform: scaleY(1); opacity: 1; } 50% { transform: scaleY(0); opacity: 0.2; } 70%, 100% { transform: scaleY(1); opacity: 1; } }
      @keyframes pr-spin { 0%, 100% { transform: scaleX(1); } 50% { transform: scaleX(0.12); } }
      @keyframes pr-scan { 0% { transform: translateY(0); opacity: 0; } 15%, 85% { opacity: 0.9; } 100% { transform: translateY(8px); opacity: 0; } }
      @keyframes pr-orbit { 0%, 100% { transform: translate(0, 0); } 25% { transform: translate(1.5px, -1.5px); } 50% { transform: translate(0, -3px); } 75% { transform: translate(-1.5px, -1.5px); } }

      /* ---- Input ---- */
      .foot { display: flex; gap: 8px; padding: 10px 12px 12px; flex: none; background: linear-gradient(0deg, rgba(22,38,59,0.42), transparent); border-top: 1px solid rgba(58,58,62,0.55); }
      input[type="text"] {
        flex: 1; min-width: 0; height: 38px; padding: 0 12px; border-radius: 12px; outline: none;
        border: 1px solid var(--rs-line); background: var(--rs-input); color: var(--rs-text); font-size: 13px; font-family: inherit;
      }
      input[type="text"]::placeholder { color: var(--rs-text2); }
      input[type="text"]:focus { border-color: var(--rs-accent); box-shadow: 0 0 0 1px var(--rs-accent); }
      input[type="checkbox"] { accent-color: var(--rs-accent); }
      .mic, .send {
        all: unset; box-sizing: border-box; cursor: pointer; position: relative; width: 38px; height: 38px; flex-shrink: 0;
        display: flex; align-items: center; justify-content: center; border-radius: 12px;
      }
      .mic { box-shadow: inset 0 0 0 1px var(--rs-line); color: var(--rs-text2); }
      .mic:hover { background: var(--rs-surface2); color: var(--rs-text); }
      .mic.listening { background: var(--rs-accent-soft); color: var(--rs-accent-text); box-shadow: inset 0 0 0 1.5px var(--rs-accent); }
      .mic.listening::after {
        content: ""; position: absolute; inset: 0; border-radius: inherit; box-shadow: 0 0 0 2px var(--rs-accent);
        animation: ring 1.2s ease-out infinite; pointer-events: none;
      }
      @keyframes ring { from { opacity: 0.7; transform: scale(1); } to { opacity: 0; transform: scale(1.3); } }
      .send { background: var(--rs-accent); color: var(--rs-on-accent); transition: transform 0.15s ease; }
      .send:hover { transform: translateY(-1px); }

      /* ---- Status pill ---- */
      .status {
        display: none; position: absolute; right: 12px; bottom: calc(100% + 10px);
        max-width: min(360px, calc(100vw - 32px)); font-size: 12px; color: var(--rs-text); white-space: normal; overflow-wrap: anywhere; background: var(--rs-surface);
        box-shadow: var(--rs-tab-shadow), inset 0 0 0 1.5px var(--rs-tab-ring); padding: 6px 12px; border-radius: 999px;
      }

      /* ---- Side tab: a soft pill on the page edge. Hover shows an "Ask RaSh" label beside it. ---- */
      .dock {
        all: unset; box-sizing: border-box; cursor: pointer; position: relative; display: flex;
        transition: transform 0.22s ease, opacity 0.22s ease, visibility 0s linear 0s;
      }
      .dock .strip {
        width: 32px; padding: 7px 0 12px; display: flex; flex-direction: column; align-items: center; gap: 7px;
        background: var(--rs-tab); border: 1.5px solid var(--rs-tab-ring); border-right: none; border-radius: 16px 0 0 16px;
        box-shadow: var(--rs-tab-shadow);
      }
      .dock .lbl {
        position: absolute; right: calc(100% + 6px); top: 50%; padding: 4px 10px; border-radius: 999px; white-space: nowrap; pointer-events: none;
        background: var(--rs-tab); border: 1.5px solid var(--rs-tab-ring); color: var(--rs-tab-text); font-size: 12px; font-weight: 600;
        box-shadow: var(--rs-tab-shadow); opacity: 0; transform: translate(6px, -50%); transition: opacity 0.2s ease, transform 0.2s ease;
      }
      .wrap.open .dock .lbl, .dock:focus-visible .lbl { opacity: 1; transform: translate(0, -50%); }
      .dock .name {
        writing-mode: vertical-rl; transform: rotate(180deg);
        font-size: 10px; font-weight: 700; letter-spacing: 0.14em; color: var(--rs-tab-text);
      }
      .dock .state { width: 6px; height: 6px; border-radius: 50%; background: var(--rs-accent); opacity: 0; transition: opacity 0.2s ease; }
      /* While the panel is open the tab tucks away off the edge, so it never sits beside the panel like a second widget */
      .panel.show ~ .dock {
        position: relative; right: auto; top: auto; bottom: auto; margin: auto 0; height: max-content;
        opacity: 1; transform: none; pointer-events: auto; visibility: visible;
        transition: transform 0.22s ease, opacity 0.22s ease;
      }
      /* The slim edge tab is the panel control; Sunny lives separately below. */
      .dogbar { display: none !important; }
      .dock .strip { width: 32px; padding: 7px 0 12px; border: 1.5px solid var(--rs-tab-ring); border-right: 0; border-radius: 16px 0 0 16px; }
      .dock .face { width: 108px; height: 118px; align-items: center; justify-content: center; overflow: visible; }
      .dock .face .rmw { width: 104px !important; height: 104px !important; }
      .dock .face .sunny-sprite { inset: -16%; }
      .dock .name { display: block; }
      .dock .state { display: block; }
      .dock .face .sunny-sprite { animation: sunny-edge-float 3.2s ease-in-out infinite; }
      .dock .lbl { display: none; }
      .hero { display: none !important; }
      /* Slim floating pet mode: Sunny walks along the right edge and opens the normal panel when tapped. */
      .wrap { top: 50%; right: 0; width: auto; height: auto; align-items: center; transform: translateY(-50%); pointer-events: none; }
      .panel, .dock { pointer-events: auto; }
      .panel.show { margin-right: 12px; }
      .dock { position: relative; right: auto; top: auto; height: auto; transform: none; }
      .panel.show ~ .dock { opacity: 1; visibility: visible; pointer-events: auto; transform: none; }
      .dock .face { width: 22px; height: 22px; overflow: visible; }
      .dock .face .rmw { width: 22px !important; height: 22px !important; }
      .dock .face .sunny-sprite { inset: -14%; animation: sunny-walk 5.8s ease-in-out infinite; }
      .dock:hover .face .sunny-sprite { animation-play-state: paused; }
      .dock .face .sunny-sprite, .logo .sunny-sprite { display: none; }
      .dock .face .mk, .logo .mk { opacity: 1; }
      .sunny-pet {
        position: fixed; right: 26px; bottom: 18px; width: 120px; height: 124px;
        border: 0; padding: 0; background: transparent; cursor: pointer;
        z-index: 2; pointer-events: auto; filter: drop-shadow(0 5px 8px rgba(0,0,0,.35));
        transition: transform .25s ease; touch-action: none;
      }
      .sunny-pet:hover { transform: translateY(-4px); }
      .sunny-pet .rmw { width: 112px !important; height: 112px !important; }
      .sunny-pet .rmw .mk { display: none; }
      .sunny-pet .rmw .sunny-sprite { inset: 0; }
      .sunny-pet.is-panel-open { right: min(466px, calc(100vw - 128px)); }
      .sunny-pet.is-dragging { transition: none; }
      .sunny-pet.is-obscured { visibility: hidden; pointer-events: none; }
      .sunny-pet .speech {
        display: none; position: absolute; right: 78px; bottom: 76px;
        width: max-content; max-width: min(220px, calc(100vw - 130px));
        padding: 8px 11px; border-radius: 12px; background: #101c2c;
        border: 1px solid #5c779d; color: #f7f7f5; font: 13px/1.35 ${FONT_STACK};
        box-shadow: 0 5px 16px rgba(0,0,0,.3); white-space: normal;
      }
      .sunny-pet.speaking .speech { display: block; }
      .sunny-pet.is-greeting .rmw { animation: sunny-greet .75s ease-in-out 2; }
      .sunny-pet.is-leaving { pointer-events: none; animation: sunny-sad-exit 2.2s ease-in forwards; }
      .sunny-pet.is-leaving .speech { display: block; opacity: 1; color: #c8d2e5; }
      .sunny-pet .rmw.is-walk { animation: sunny-patrol 1.4s ease-in-out 1; }
      .sunny-pet .rmw.is-look { animation: sunny-look 2.2s ease-in-out 1; }
      .sunny-pet.is-panel-open .rmw.is-idle .sunny-sprite,
      .sunny-pet.is-panel-open .rmw.is-paused .sunny-sprite { background-position: 80% 50%; }
      .sunny-pet.is-panel-open .rmw.is-look .sunny-sprite,
      .sunny-pet.is-panel-open .rmw.is-thinking .sunny-sprite,
      .sunny-pet.is-panel-open .rmw.is-talking .sunny-sprite { background-position: 40% 50%; }
      .sunny-pet.is-panel-open .rmw.is-happy .sunny-sprite,
      .sunny-pet.is-panel-open .rmw.is-smile .sunny-sprite { background-position: 60% 50%; }
      @keyframes sunny-patrol { 0%,100% { transform: translateX(0) translateY(0); } 25% { transform: translateX(-7px) translateY(-3px); } 65% { transform: translateX(7px) translateY(-2px); } }
      @keyframes sunny-look { 0%,100% { transform: rotate(0); } 40% { transform: rotate(-3deg); } 70% { transform: rotate(2deg); } }
      @keyframes sunny-sad-exit { 0% { transform: translateX(0) translateY(0); opacity: 1; } 22% { transform: translateX(-18px) translateY(4px); } 55% { transform: translateX(8px) translateY(2px); } 100% { transform: translateX(150px) translateY(8px); opacity: 0; } }
      .sunny-pet.still .rmw, .sunny-pet.still .rmw * { animation: none !important; transition: none !important; }
      .sunny-pet.still, .sunny-pet.still:hover { transform:none;transition:none; }
      @media (max-width: 600px) {
        .sunny-pet { right: 18px; bottom: 14px; width: 84px; height: 88px; }
        .sunny-pet .rmw { width: 80px !important; height: 80px !important; }
        .sunny-pet.is-panel-open { right: 18px; bottom: 72px; }
      }
      @keyframes sunny-walk {
        0%, 100% { transform: translate(0, 2px) rotate(-2deg); }
        20% { transform: translate(-8px, -5px) rotate(2deg); }
        45% { transform: translate(3px, -12px) rotate(-1deg); }
        70% { transform: translate(-5px, -4px) rotate(2deg); }
      }
      @keyframes sunny-edge-float { 0%, 100% { transform: translateY(1px) rotate(-1deg); } 50% { transform: translateY(-4px) rotate(1deg); } }

      /* ---- "RaSh is watching" pulse (only while ON) and save toast ---- */
      .dock .state.on { opacity: 1; animation: watch 2.6s ease-in-out infinite; }
      @keyframes watch { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }
      .toast {
        position: fixed; top: 16px; right: 16px; max-width: min(320px, calc(100vw - 32px));
        padding: 8px 14px; border-radius: 999px; pointer-events: none;
        background: var(--rs-surface); box-shadow: var(--rs-tab-shadow), inset 0 0 0 1.5px var(--rs-tab-ring); color: var(--rs-text);
        font-family: ${FONT_STACK}; font-size: 12px; line-height: 1.4;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        opacity: 0; transform: translateY(-6px); transition: opacity 0.2s ease, transform 0.2s ease;
      }
      .toast.show { opacity: 1; transform: none; }

      /* ---- Form consent panel (also the options popover and the one-time notices) ---- */
      .consent {
        position: fixed; right: 16px; bottom: 16px; width: 340px; max-width: calc(100vw - 32px);
        padding: 16px; border-radius: 16px; background: var(--rs-bg); box-shadow: var(--rs-shadow);
        font-family: ${FONT_STACK}; font-size: 13px; line-height: 1.5; color: var(--rs-text);
      }
      .consent .ctext { margin-bottom: 12px; }
      .consent .crow { display: flex; flex-wrap: wrap; gap: 8px; }
      .consent.options-popover {
        width: 380px; max-height: min(720px, calc(100vh - 28px)); overflow-y: scroll;
        overscroll-behavior: contain; -webkit-overflow-scrolling: touch; touch-action: pan-y;
        scrollbar-width: thin; border: 1px solid rgba(151,178,220,.28); background: rgba(10,15,25,.98);
      }
      .consent.options-popover .settings-head { position: sticky; top: -16px; z-index: 2; padding: 2px 0 12px; margin-bottom: 12px; background: rgba(10,15,25,.98); border-bottom: 1px solid rgba(151,178,220,.16); }
      .consent.options-popover .settings-head .ctext { margin: 0; font-weight: 700; font-size: 16px; }
      .consent.options-popover .setrow { min-height: 42px; padding: 7px 0; border-bottom: 1px solid rgba(151,178,220,.10); }
      .consent.options-popover .setrow:last-of-type { border-bottom: 0; }
      .consent.options-popover .crow { align-items: center; }
      .consent.tracking-consent { width: 360px; padding: 18px; border: 1px solid var(--rs-tab-ring); }
      .tracking-consent .ctext { font-weight: 700; font-size: 14px; margin-bottom: 4px; }
      .tracking-consent .fpath { color: var(--rs-text2); font-size: 12px; margin-bottom: 14px; }
      .tracking-consent .crow { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
      .tracking-consent .crow button { min-height: 38px; white-space: normal; }
      .tracking-consent .crow button:last-child { grid-column: 1 / -1; }

      /* ---- "Hey RaSh" wake-phrase row ---- */
      .wakerow {
        display: flex; align-items: center; justify-content: space-between; gap: 10px;
        margin: 0 12px; padding: 6px 8px 6px 12px; border-radius: 12px; background: var(--rs-surface2);
        font-size: 12px; color: var(--rs-text2);
      }
      .wakerow.on { color: var(--rs-text); }

      /* ================= RaSh's mark: states show only as light (opacity and scale) ================= */
      .rmw { position: relative; display: inline-block; flex-shrink: 0; line-height: 0; color: var(--rs-accent); }
      .rmw > .rm, .rmw .rj { position: absolute; inset: 0; display: block; }
      .rmw .rj { transition: transform 0.2s ease; }
      .rmw .mk { width: 100%; height: 100%; display: block; overflow: visible; }
      .rmw .sunny-sprite {
        position: absolute; inset: -18%; display: block; pointer-events: none;
         background-repeat: no-repeat; background-size: 600% auto; background-position: 100% 50%;
        image-rendering: pixelated; filter: drop-shadow(0 3px 8px rgba(70, 112, 190, .24));
      }
      .rmw .sunny-sprite { opacity: .98; }
      .rmw .mk { opacity: 0; }
      .rmw.is-greet .sunny-sprite, .rmw.is-hello .sunny-sprite { background-position: 0% 50%; animation: sunny-greet .75s ease-in-out; }
      .rmw.is-files .sunny-sprite, .rmw.is-reading .sunny-sprite, .rmw.is-saving .sunny-sprite, .rmw.is-walk .sunny-sprite { background-position: 20% 50%; animation: sunny-search 1.15s ease-in-out infinite; }
      .rmw.is-look .sunny-sprite { background-position: 40% 50%; }
      .rmw.is-thinking .sunny-sprite, .rmw.is-talking .sunny-sprite { background-position: 60% 50%; animation: sunny-think 1.7s ease-in-out infinite; }
      .rmw.is-happy .sunny-sprite, .rmw.is-smile .sunny-sprite, .rmw.is-nod .sunny-sprite { background-position: 80% 50%; animation: sunny-found .8s ease-out; }
      .rmw.is-idle .sunny-sprite, .rmw.is-listening .sunny-sprite, .rmw.is-paused .sunny-sprite { background-position: 100% 50%; animation: sunny-blink 4.8s ease-in-out infinite; }
      .rmw.is-notfound .sunny-sprite, .rmw.is-error .sunny-sprite, .rmw.is-cancelled .sunny-sprite { background-position: 60% 50%; filter: grayscale(.2) drop-shadow(0 3px 8px rgba(70, 112, 190, .18)); }
      @keyframes sunny-greet { 0%, 100% { transform: translateY(0); } 35% { transform: translateY(-3px) rotate(-2deg); } 70% { transform: translateY(0) rotate(2deg); } }
      @keyframes sunny-search { 0%, 100% { transform: translateY(1px); } 50% { transform: translateY(-2px); } }
      @keyframes sunny-think { 0%, 100% { transform: rotate(-1deg); } 50% { transform: rotate(2deg) translateY(-1px); } }
      @keyframes sunny-found { 0% { transform: scale(.92); } 55% { transform: scale(1.08) rotate(-2deg); } 100% { transform: scale(1); } }
      @keyframes sunny-blink { 0%, 92%, 100% { transform: none; } 95% { transform: scaleY(.96); } }
      .rmw .mk-halo { fill: var(--rs-accent); opacity: 0; transform-box: fill-box; transform-origin: center; }
      .rmw .mk-core { transform-box: fill-box; transform-origin: center; }
      /* Searching: a slow, gentle pulse */
      .rmw.is-thinking .mk-halo { animation: mk-pulse 1.6s ease-in-out infinite; }
      .rmw.is-thinking .mk-core { animation: mk-core 1.6s ease-in-out infinite; }
      /* Listening, or an answer streaming in: a steady soft glow */
      .rmw.is-listening .mk-halo, .rmw.is-talking .mk-halo { opacity: 0.22; }
      /* A found answer, a quick reply, or the side tab saving this page: one brief, brighter flash */
      .rmw.is-happy .mk-halo, .rmw.is-smile .mk-halo, .rmw.is-nod .mk-halo { animation: mk-flash 0.7s ease-out; }
      .rmw.is-happy .mk-core, .rmw.is-smile .mk-core, .rmw.is-nod .mk-core { animation: mk-pop 0.7s ease-out; }
      /* Nothing found, AI engine or server down, RaSh OFF: dim and still */
      .rmw.is-notfound > .rm, .rmw.is-offline > .rm { opacity: 0.5; }
      .rmw.is-error > .rm, .rmw.is-cancelled > .rm { opacity: 0.62; }
      .rmw.is-reading .mk-halo, .rmw.is-files .mk-halo, .rmw.is-saving .mk-halo { opacity: 0.3; animation: mk-pulse 1.4s ease-in-out infinite; }
      .rmw.is-saving .mk-core { animation: mk-pop 1s ease-in-out infinite; }
      .rmw.is-clarification .mk-halo { opacity: 0.25; animation: mk-pulse 1.8s ease-in-out infinite; }
      .rmw.is-paused > .rm { opacity: 0.4; }
      @keyframes mk-pulse { 0%, 100% { opacity: 0; transform: scale(0.85); } 50% { opacity: 0.3; transform: scale(1); } }
      @keyframes mk-core { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.3); } }
      @keyframes mk-flash { 0% { opacity: 0; } 25% { opacity: 0.55; } 100% { opacity: 0; } }
      @keyframes mk-pop { 0%, 100% { transform: scale(1); } 25% { transform: scale(1.35); } }

      /* ---- The side tab's mark: always on screen, so it stays still unless something real happens ---- */
      .dock .face { display: flex; }
      .dock:hover .rmw.is-idle .rj, .dock:focus-visible .rmw.is-idle .rj { transform: scale(1.08); }

      /* ---- The dog: decorative only. It sits just above the input row, never takes a click, and only
         transform and opacity animate (pivots are in the 64x64 drawing's own units) ---- */
      .dogbar { position: relative; flex: none; height: 0; }
      .dog {
        position: absolute; right: 12px; bottom: 0; z-index: 2; width: 60px; height: 60px;
        pointer-events: none; line-height: 0;
      }
      .dog .dg { width: 100%; height: 100%; display: block; overflow: visible; }
      .dog .dg-fur { fill: #D8D8D8; }
      .dog .dg-dark { fill: var(--rs-accent-soft); }
      .dog .dg-light { fill: var(--rs-accent-text); }
      .dog .dg-ink { fill: #111113; }
      .dog .dg-shine { fill: #FFFFFF; }
      .dog .dg-shadow { fill: #000000; opacity: 0.35; }
      .dog .dg-tailfur { fill: none; stroke: #D8D8D8; stroke-width: 4.4; stroke-linecap: round; }
      .dog .dg-collar { fill: none; stroke: var(--rs-accent-soft); stroke-width: 2.4; stroke-linecap: round; }
      .dog .dg-mouth { fill: none; stroke: #111113; stroke-width: 1; stroke-linecap: round; }
      .dog .dg-dog, .dog .dg-tail, .dog .dg-head, .dog .dg-ear, .dog .dg-eye, .dog .dg-shadow { transform-box: view-box; }
      .dog .dg-shadow { transform-origin: 32px 60px; }
      .dog .dg-tail { transform-origin: 44px 48.5px; animation: dg-wag 0.8s ease-in-out infinite alternate; }
      .dog .dg-head { transform-origin: 29px 34px; transition: transform 0.3s ease; }
      .dog .dg-ear { transform-origin: 30.5px 16.5px; transition: transform 0.25s ease; animation: dg-twitch 7s ease-in-out infinite; }
      .dog .dg-eye { transform-origin: 22.6px 21.6px; animation: dg-blink 4.6s ease-in-out infinite; }
      /* Searching: alert, ears up, a small bounce */
      .dog.is-thinking .dg-dog { animation: dg-bounce 0.45s ease-in-out infinite alternate; }
      .dog.is-thinking .dg-shadow { animation: dg-shadow 0.45s ease-in-out infinite alternate; }
      .dog.is-thinking .dg-head { transform: translateY(-1px) rotate(-4deg); }
      .dog.is-thinking .dg-ear { animation: none; transform: rotate(-50deg); }
      /* An answer: the tail wags faster for two seconds */
      .dog.is-happy .dg-tail { animation-duration: 0.15s; }
      /* Nothing found: a puzzled head tilt */
      .dog.is-tilt .dg-head { transform: rotate(16deg); }
      .dog.is-tilt .dg-ear { animation: none; transform: rotate(14deg); }
      .dog.is-tilt .dg-tail { animation-duration: 1.6s; }
      @keyframes dg-wag { from { transform: rotate(-10deg); } to { transform: rotate(14deg); } }
      @keyframes dg-blink { 0%, 93%, 100% { transform: none; } 96% { transform: scaleY(0.1); } }
      @keyframes dg-twitch { 0%, 86%, 100% { transform: none; } 89% { transform: rotate(-18deg); } 92% { transform: none; } 95% { transform: rotate(-10deg); } }
      @keyframes dg-bounce { from { transform: none; } to { transform: translateY(-3px); } }
      @keyframes dg-shadow { from { transform: none; opacity: 0.35; } to { transform: scaleX(0.82); opacity: 0.2; } }

      /* "Animated character" switched OFF in the options, or reduced motion: nothing moves, the states still show */
      .wrap.still .rmw, .wrap.still .rmw *, .wrap.still .prop * { animation: none !important; transition: none !important; }
      .wrap.still .dog * { animation: none !important; transition: none !important; }
      .wrap.still .dog.is-happy .dg-tail { transform: rotate(-12deg); }
      .wrap.still .rmw.is-thinking .mk-halo { opacity: 0.22; }
      .wrap.still .rmw.is-happy .mk-halo, .wrap.still .rmw.is-smile .mk-halo, .wrap.still .rmw.is-nod .mk-halo { opacity: 0.35; }
      .setrow { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; color: var(--rs-text); }
      /* Reduced motion: nothing moves or fades, but the mark still shows each state */
      @media (prefers-reduced-motion: reduce) {
        *, *::before, *::after { animation: none !important; transition: none !important; }
        .rmw.is-thinking .mk-halo { opacity: 0.22; }
        .rmw.is-happy .mk-halo, .rmw.is-smile .mk-halo, .rmw.is-nod .mk-halo { opacity: 0.35; }
        .dog.is-happy .dg-tail { transform: rotate(-12deg); } /* the tail held up instead of wagging */
      }
      @media (max-height: 640px) {
        .panel { max-height: calc(100vh - 18px); }
        .chat { padding-top: 10px; padding-bottom: 48px; }
        .head { padding-top: 9px; padding-bottom: 7px; }
        .foot { padding-top: 7px; padding-bottom: 8px; }
      }
      @media (max-width: 480px) {
        .panel { width: calc(100vw - 12px); max-width: calc(100vw - 12px); margin-right: 6px; border-radius: 14px; }
        .head { padding-left: 10px; padding-right: 7px; gap: 6px; }
        .chat { padding-left: 11px; padding-right: 11px; }
        .foot { padding-left: 8px; padding-right: 8px; }
        .onoff { display: none; }
      }
    </style>
    <div class="wrap" id="wrap">
      <div class="status" id="status"></div>
      <div class="panel" id="panel" role="dialog" aria-label="Ask RaSh">
        <div class="head">
          <div class="logo" id="logo"></div>
          <div class="titles">
            <div class="ttl">Ask RaSh</div>
            <div class="sub"><span class="dot" id="dot"></span><span id="subtext">Not saving pages</span></div>
          </div>
          <span class="onoff" id="onoff">RaSh OFF</span>
          <button id="toggle" class="switch" role="switch" aria-checked="false" title="Save pages I read"></button>
          <button id="clear" class="x" title="Clear history" aria-label="Clear history" hidden>${icon("trash", 15)}</button>
          <button id="settings" class="x" title="Options" aria-label="Options">${icon("gear", 15)}</button>
          <button id="close" class="x" title="Close (Esc)" aria-label="Close">${icon("close", 16)}</button>
        </div>
        <div class="wakerow" id="wakeRow">
          <span id="wakeLabel">Listen for &quot;Hey RaSh&quot;</span>
          <button id="wakeToggle" class="switch" role="switch" aria-checked="false" title="Listen for 'Hey RaSh, turn on' / 'turn off'"></button>
        </div>
        <div class="chat" id="answer"></div>
        <span id="dog" hidden aria-hidden="true"></span>
        <div class="attach-row" id="attachRow" hidden></div>
        <div class="foot">
          <input id="q" type="text" placeholder="Ask about anything you've read..."
            autocomplete="off" autocorrect="off" spellcheck="false" name="rash-question"
            data-lpignore="true" data-1p-ignore="true" data-form-type="other" />
          <input id="attachFile" type="file" accept=".pdf,.txt,image/png,image/jpeg,image/gif,image/webp" hidden />
          <button id="attach" class="mic" title="Attach a file" aria-label="Attach a file">${icon("clip", 16)}</button>
          <button id="mic" class="mic" title="Speak your question" aria-label="Speak your question">${icon("mic", 16)}</button>
          <button id="go" class="send" title="Ask" aria-label="Send">${icon("send", 16)}</button>
        </div>
      </div>
      <button id="ask" class="dock" title="Ask RaSh">
        <span class="strip"><span class="face" id="dockFace"></span><span class="state" id="state"></span><span class="name" aria-hidden="true">RaSh</span></span>
        <span class="lbl" aria-hidden="true">Ask RaSh</span>
      </button>
    </div>
    <button id="sunnyPet" class="sunny-pet" type="button" aria-label="Open RaSh chat"><span class="speech" aria-live="polite"></span></button>
  `;
  const wrap = shadow.getElementById("wrap");
  const panel = shadow.getElementById("panel");
  const answerEl = shadow.getElementById("answer");
  const input = shadow.getElementById("q");
  const goBtn = shadow.getElementById("go");
  const micBtn = shadow.getElementById("mic");
  const attachBtn = shadow.getElementById("attach");
  const attachFileInput = shadow.getElementById("attachFile");
  const attachRow = shadow.getElementById("attachRow");
  const wakeRow = shadow.getElementById("wakeRow");
  const wakeToggleBtn = shadow.getElementById("wakeToggle");
  const settingsBtn = shadow.getElementById("settings");
  const closeBtn = shadow.getElementById("close");
  const clearBtn = shadow.getElementById("clear");
  const askBtn = shadow.getElementById("ask");
  const toggleBtn = shadow.getElementById("toggle");
  const statusEl = shadow.getElementById("status");
  const dotEl = shadow.getElementById("dot");
  const subEl = shadow.getElementById("subtext");
  const stateEl = shadow.getElementById("state");
  const onoffEl = shadow.getElementById("onoff");
  const headerMascot = mascotNode(34, "idle");
  shadow.getElementById("logo").appendChild(headerMascot);
  const sunnyPet = shadow.getElementById("sunnyPet");
  const sunnyPetMascot = mascotNode(112, "idle", { decorative: true });
  sunnyPet.appendChild(sunnyPetMascot);
  const sunnySprite = sunnyPetMascot.querySelector(".sunny-sprite");
  let sunnySpeechTimer = null;
  let sunnyActivityUntil = 0;
  let sunnyAmbientStep = 0;
  let sunnyVoiceEnabled = true;
  let lastSunnyReplyAt = 0;
  let activeSunnyUtterance = null;
  let sunnyUtteranceVersion = 0;
  let lastSunnySpokenText = "";
  const SUNNY_SPEECH_KEY = "rashSunnyReplyVoice";
  try { chrome.storage.local.get(SUNNY_SPEECH_KEY, r => { if (r && r[SUNNY_SPEECH_KEY] === false) sunnyVoiceEnabled = false; }); } catch (_) {}
  function sunnyReact(state) {
    sunnyActivityUntil = Date.now() + (state === "files" || state === "reading" || state === "thinking" ? 8000 : 3000);
    setMascot(sunnyPetMascot, state);
  }
  function hideSunnyPet() {
    stopSunnyReply();
    sunnyPet.classList.remove("speaking");
    sunnyPet.classList.add("is-leaving");
    setMascot(sunnyPetMascot, "error");
    const speech = sunnyPet.querySelector(".speech");
    if (speech) speech.textContent = "I’ll be here when you need me…";
    window.setTimeout(() => { sunnyPet.hidden = true; sunnyPet.classList.remove("is-leaving"); }, 2200);
  }
  setInterval(() => {
    if (!characterAnimated || document.hidden || Date.now() < sunnyActivityUntil || sunnyPet.classList.contains("speaking") || busy) return;
    const states = panelOpen ? ["idle", "look", "idle"] : ["idle", "look", "idle", "walk", "idle", "look"];
    setMascot(sunnyPetMascot, states[sunnyAmbientStep++ % states.length]);
  }, 2800);
  function syncSunnyScene() {
    if (sunnySprite) sunnySprite.style.backgroundImage = `url("${panelOpen ? SUNNY_DESK_URL : SUNNY_SPRITE_URL}")`;
    sunnyAmbientStep = 0;
    setMascot(sunnyPetMascot, "idle");
  }
  function stopSunnyReply() {
    if (!activeSunnyUtterance) return;
    sunnyUtteranceVersion++;
    activeSunnyUtterance = null;
    try { window.speechSynthesis?.cancel(); } catch (_) {}
  }
  function speakSunnyText(raw, { greeting = false } = {}) {
    if (!sunnyVoiceEnabled || !panelOpen || document.hidden || (!greeting && Date.now() - lastSunnyReplyAt < 12000)) return;
    const words = String(raw || "").replace(/\[[0-9]+\]/g, "").replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
    if (!words || (!greeting && words === lastSunnySpokenText) || !window.speechSynthesis || !window.SpeechSynthesisUtterance || window.speechSynthesis.speaking) return;
    const localVoices = window.speechSynthesis.getVoices().filter(v => v.localService === true);
    if (!localVoices.length) return;
    const hindi = /[\u0900-\u097F]/.test(words);
    const voice = localVoices.find(v => (hindi ? /^hi[-_]/i : /^en[-_]/i).test(v.lang) && /natural|neural|premium/i.test(v.name))
      || localVoices.find(v => (hindi ? /^hi[-_]/i : /^en[-_]/i).test(v.lang));
    if (!voice) return;
    const utterance = new SpeechSynthesisUtterance(words.slice(0, 280));
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = 1;
    utterance.pitch = 1;
    stopSunnyReply();
    const utteranceVersion = ++sunnyUtteranceVersion;
    activeSunnyUtterance = utterance;
    lastSunnyReplyAt = Date.now();
    lastSunnySpokenText = words;
    sunnyReact("talking");
    const finished = () => {
      if (sunnyUtteranceVersion !== utteranceVersion) return;
      activeSunnyUtterance = null;
      if (panelOpen) sunnyReact("idle");
    };
    utterance.onend = finished;
    utterance.onerror = finished;
    try { window.speechSynthesis.speak(utterance); } catch (_) { finished(); }
  }
  function speakSunnyReply(items) {
    if (Math.random() >= .75) return;
    const last = Array.isArray(items) ? items.filter(x => x && x.role !== "user").pop() : null;
    if (!last || (last.role !== "answer" && last.role !== "files")) return;
    if (last.role === "files") return; // file cards already show the matches; no canned announcement
    speakSunnyText(last.answer || last.text || "");
  }
  function sunnySay(message) {
    const speech = sunnyPet.querySelector(".speech");
    speech.textContent = message;
    sunnyPet.classList.add("speaking", "is-greeting");
    clearTimeout(sunnySpeechTimer);
    sunnySpeechTimer = setTimeout(() => sunnyPet.classList.remove("speaking", "is-greeting"), 4300);
  }
  sunnyPet.addEventListener("click", () => { if (!panelOpen) openPanel(); else input.focus(); });
  // Persist only viewport coordinates. Dragging never reads or captures page content.
  let sunnyPosition = null, sunnyDrag = null, sunnyDragged = false;
  function placeSunny() {
    const size=sunnyPet.getBoundingClientRect(), width=size.width||120, height=size.height||124;
    let x=sunnyPosition?.x ?? window.innerWidth-width-26, y=sunnyPosition?.y ?? window.innerHeight-height-18;
    x=Math.max(8,Math.min(window.innerWidth-width-8,x));y=Math.max(8,Math.min(window.innerHeight-height-8,y));
    const p=panelOpen?panel.getBoundingClientRect():null;
    sunnyPet.classList.toggle('is-obscured',!!p&&p.left<width+24&&y<p.bottom&&y+height>p.top);
    if(p&&x+width>p.left-12&&x<p.right&&y+height>p.top&&y<p.bottom)x=Math.max(8,p.left-width-12);
    sunnyPet.style.left=x+'px';sunnyPet.style.top=y+'px';sunnyPet.style.right='auto';sunnyPet.style.bottom='auto';
  }
  try{chrome.storage.local.get('rashSunnyPosition',r=>{const p=r?.rashSunnyPosition;if(Number.isFinite(p?.x)&&Number.isFinite(p?.y))sunnyPosition=p;placeSunny();});}catch(_){placeSunny();}
  sunnyPet.addEventListener('pointerdown',event=>{
    if(event.button!==0)return;const p=sunnyPet.getBoundingClientRect();sunnyDragged=false;
    sunnyDrag={id:event.pointerId,x:event.clientX,y:event.clientY,left:p.left,top:p.top};sunnyPet.setPointerCapture(event.pointerId);
  });
  sunnyPet.addEventListener('pointermove',event=>{
    if(!sunnyDrag||sunnyDrag.id!==event.pointerId)return;
    if(Math.hypot(event.clientX-sunnyDrag.x,event.clientY-sunnyDrag.y)>5)sunnyDragged=true;
    if(!sunnyDragged)return;
    sunnyPet.classList.add('is-dragging');sunnyPosition={x:sunnyDrag.left+event.clientX-sunnyDrag.x,y:sunnyDrag.top+event.clientY-sunnyDrag.y};placeSunny();
  });
  const endSunnyDrag=()=>{if(!sunnyDrag)return;sunnyDrag=null;sunnyPet.classList.remove('is-dragging');if(sunnyDragged)try{chrome.storage.local.set({rashSunnyPosition:sunnyPosition});}catch(_){}};
  sunnyPet.addEventListener('pointerup',endSunnyDrag);sunnyPet.addEventListener('pointercancel',endSunnyDrag);
  sunnyPet.addEventListener('click',event=>{if(sunnyDragged){event.stopImmediatePropagation();event.preventDefault();sunnyDragged=false;}},true);
  sunnyPet.addEventListener('keydown',event=>{
    if(!event.altKey||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
    event.preventDefault();const p=sunnyPet.getBoundingClientRect();sunnyPosition={x:p.left+(event.key==='ArrowLeft'?-20:event.key==='ArrowRight'?20:0),y:p.top+(event.key==='ArrowUp'?-20:event.key==='ArrowDown'?20:0)};placeSunny();
    try{chrome.storage.local.set({rashSunnyPosition:sunnyPosition});}catch(_){}
  });
  sunnyPet.title='Open RaSh. Drag to move, or use Alt + arrow keys.';
  window.addEventListener('resize',()=>{placeSunny();positionTrackingConsent();});

  // ---------- The dog's state: idle (tail wag, blink, ear twitch), thinking (while searching), happy (a
  // faster wag for 2 s when an answer arrives), tilt (nothing found). One timeout back to idle, no loops.
  const dogEl = shadow.getElementById("dog");
  const DOG_ONE_SHOT = { happy: 2000, tilt: 2600 }; // ms
  let dogTimer = null;
  function setDog(state) {
    clearTimeout(dogTimer);
    ["idle", "thinking", "happy", "tilt"].forEach((s) => dogEl.classList.toggle("is-" + s, s === state));
    if (DOG_ONE_SHOT[state]) dogTimer = setTimeout(() => setDog("idle"), DOG_ONE_SHOT[state]);
  }
  // The same reaction the mark gets for this tab's newest answer
  function dogReact(reaction) {
    if (reaction === "happy" || reaction === "smile") setDog("happy");
    else if (reaction === "notfound") setDog("tilt");
    else setDog("idle");
  }

  // ---------- The side tab's mark (22px): on every page, so it stays still ----------
  // It reacts only to real events: this page saved (one flash, at most once per page), the local server not
  // reachable (dim), RaSh switched OFF (dimmer), hover, and "Hey RaSh" heard (a glow). At most one reaction
  // every 30 s; the paused and offline states always show.
  const dockMascot = mascotNode(22, "idle", { tiny: true, decorative: true }); // the button itself carries the label
  shadow.getElementById("dockFace").appendChild(dockMascot);
  const DOCK_TIPS = { idle: "Ask RaSh", paused: "RaSh is paused", offline: "RaSh's server isn't running" };
  const CHARACTER_KEY = "rashCharacterAnimated"; // the "Animated character" option, shared by every tab
  let characterAnimated = true;
  let stateKnown = false;   // until the ON/OFF state arrives, don't show "paused"
  let serverDown = false;   // from save and answer results this tab already gets; the server is never polled
  let lastDockReactionAt = 0;
  let nodHref = "";
  dockMascot._rmRest = dockState;

  function dockState() {
    if (!stateKnown) return "idle";
    return !enabled ? "paused" : serverDown ? "offline" : "idle";
  }
  function syncDock() {
    const st = dockState();
    const cur = mascotState(dockMascot);
    const reacting = cur === "nod" || cur === "listening"; // a reaction finishes on its own
    if (cur !== st && !(st === "idle" && reacting)) setMascot(dockMascot, st);
    askBtn.title = DOCK_TIPS[st];
    askBtn.setAttribute("aria-label", DOCK_TIPS[st]);
  }
  function dockReact(state) {
    if (dockState() !== "idle" || Date.now() - lastDockReactionAt < 30000) return false;
    lastDockReactionAt = Date.now();
    setMascot(dockMascot, state);
    return true;
  }
  // A save or an answer this tab already asked for: a failed fetch means the local server isn't running
  function noteServerResult(res) {
    if (res && res.ok === false && res.error && !serverDown) { serverDown = true; syncDock(); }
    else if (res && res.ok && serverDown) { serverDown = false; syncDock(); }
  }
  function applyCharacterAnimated(on) {
    characterAnimated = on !== false;
    wrap.classList.toggle("still", !characterAnimated);
    sunnyPet.classList.toggle("still", !characterAnimated);
  }
  try {
    chrome.storage.local.get(CHARACTER_KEY, (r) => { if (!chrome.runtime.lastError && r) applyCharacterAnimated(r[CHARACTER_KEY]); });
  } catch (e) {}

  // ---------- Slide in / slide out ----------
  let closeTimer = null;
  function openWidget() {
    clearTimeout(closeTimer);
    wrap.classList.add("open");
  }
  function scheduleClose(ms) {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (!panelOpen) wrap.classList.remove("open");
    }, ms);
  }
  wrap.addEventListener("mouseenter", openWidget);
  wrap.addEventListener("mouseleave", () => scheduleClose(800));

  function render() {
    toggleBtn.classList.toggle("on", enabled);
    toggleBtn.setAttribute("aria-checked", enabled ? "true" : "false");
    dotEl.classList.toggle("on", enabled);
    stateEl.classList.toggle("on", enabled);
    subEl.textContent = enabled ? "Saving pages" : "Not saving pages";
    onoffEl.textContent = enabled ? "RaSh ON" : "RaSh OFF";
    onoffEl.classList.toggle("on", enabled);
    if (!enabled) { closeSensitive(); closeDest(); } // OFF discards anything waiting for an answer
    syncDock();
  }

  let statusTimer = null;
  function setStatus(msg) {
    statusEl.textContent = msg;
    statusEl.style.display = "block";
    openWidget();
    scheduleClose(3000);
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => { statusEl.style.display = "none"; }, 3000);
  }

  function safeSend(message, callback) {
    let settled = false;
    const timer = setTimeout(() => finish({ok:false, error:"Request timed out. Please try again."}),
      message.type === "RASH_CHAT_APPEND" ? 3000 : 65000);
    function finish(response) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (callback) callback(response);
    }
    try {
      chrome.runtime.sendMessage(message, response => finish(chrome.runtime.lastError ? null : response));
    } catch (_) {
      finish(null);
    }
  }

  // ---------- Ask panel: open / close ----------
  let pendingPageRequest = null;
  let pageTopic = null;
  let assistantContextToken = null; // opaque server selection; never persisted with chat
  let queryTurn = 0;
  let queryInProgress = false;
  let memoryTurns = [];
  const WELCOME_INTERVAL_MS = 60 * 60 * 1000;
  let welcomeCheckInFlight = false;
  let lastWelcomeInMemory=0;
  function maybeWelcome() {
    if (welcomeCheckInFlight || Date.now()-lastWelcomeInMemory<WELCOME_INTERVAL_MS) return;
    welcomeCheckInFlight = true;
    const finish = (welcome) => {
      welcomeCheckInFlight = false;
      if (!welcome || !panelOpen) return;
      lastWelcomeInMemory=Date.now();
      sunnyReact("greet");
      sunnySay("Hi, how are you doing?");
    };
    try {
      safeSend({type:'RASH_CLAIM_GREETING'},res=>finish(res?.ok===true&&res.welcome===true));
    } catch (_) { finish(false); }
  }
  function openPanel() {
    const wasOpen = panelOpen;
    panelOpen = true;
    panel.classList.add("show");
    placeSunny();positionTrackingConsent();
    sunnyPet.classList.add("is-panel-open");
    if (!wasOpen) syncSunnyScene();
    openWidget();
    if (!wasOpen) {
      greetTurn++; // a fresh greeting, suggestions and placeholder each time the panel opens
      const empty = answerEl.querySelector(".empty");
      if (empty) { empty.remove(); showEmptyState(); }
      else input.placeholder = placeholderFor(siteKind(location.hostname), greetTurn, []);
      if (!busy) maybeWelcome();
    }
    scrollToEnd(); // messages may have arrived while the panel was hidden
    input.focus();
  }
  function closePanel() {
    stopAllVoice();
    stopSunnyReply();
    if (pendingPageRequest !== null) {
      safeSend({type: "RASH_CANCEL_PAGE", requestId: pendingPageRequest});
      pendingPageRequest = null;
      busy = false;
      removeThinking();
    }
    if (activeStreamRequestId !== null || queryInProgress) busy = false;
    queryInProgress = false;
    queryTurn++;
    if (activeStreamRequestId !== null) removeStreamingAnswer();
    activeStreamRequestId = null;
    if (!busy) removeThinking();
    panelOpen = false;
    placeSunny();positionTrackingConsent();
    panel.classList.remove("show");
    sunnyPet.classList.remove("is-panel-open", "speaking", "is-greeting");
    syncSunnyScene();
    scheduleClose(800);
  }

  closeBtn.addEventListener("click", closePanel);
  askBtn.addEventListener("click", () => {
    if (panelOpen) closePanel();
    else openPanel();
  });

  // Esc closes the panel (also when the page has focus)
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && panelOpen) closePanel();
  });

  function privacySettings() {
    return new Promise(resolve => safeSend({ type: "RASH_PRIVACY_GET" }, res => resolve(res && res.ok ? res.data : {})));
  }
  function stopAllVoice() {
    if (recognizer) { try { recognizer.abort(); } catch (_) {} }
    stopWakeRecognizer();
    if (wakeRecognizer) { try { wakeRecognizer.abort(); } catch (_) {} }
    setWakeToggleUI(false);
    try { chrome.storage.local.set({ rashWakeWordEnabledV1: false }); } catch (_) {}
  }
  setInterval(async () => {
    if ((listening || recognizer?.processing || wakeShouldRun) && !(await privacySettings()).voiceEnabled) stopAllVoice();
  }, 1000);

  // ---------- Push-to-talk microphone ----------
  function createLocalSpeechRecognition(transcribe) {
    return class LocalSpeechRecognition {
      static localOnly = true;
      static wav(chunks, rate) {
        const input = new Float32Array(chunks.reduce((n,c)=>n+c.length,0));
        let offset=0;for(const chunk of chunks){input.set(chunk,offset);offset+=chunk.length;}
        const count=Math.floor(input.length*16000/rate), buffer=new ArrayBuffer(44+count*2), view=new DataView(buffer);
        const text=(at,value)=>[...value].forEach((c,i)=>view.setUint8(at+i,c.charCodeAt(0)));
        text(0,'RIFF');view.setUint32(4,buffer.byteLength-8,true);text(8,'WAVE');text(12,'fmt ');
        view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,16000,true);
        view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);text(36,'data');view.setUint32(40,count*2,true);
        for(let i=0;i<count;i++){
          const from=Math.floor(i*rate/16000),to=Math.max(from+1,Math.floor((i+1)*rate/16000));
          let value=0;for(let j=from;j<to&&j<input.length;j++)value+=input[j];
          value=Math.max(-1,Math.min(1,value/(to-from)));view.setInt16(44+i*2,value<0?value*32768:value*32767,true);
        }
        return buffer;
      }
      async start() {
        if(this.active)return;
        this.controller?.abort();
        this.active=true;const turn=this.turn=(this.turn||0)+1;this.chunks=[];
        try {
          const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true},video:false});
          if(!this.active||turn!==this.turn){stream.getTracks().forEach(t=>t.stop());return;}
          this.stream=stream;this.context=new (window.AudioContext||window.webkitAudioContext)();
          this.source=this.context.createMediaStreamSource(stream);this.processor=this.context.createScriptProcessor(4096,1,1);
          const silent=this.context.createGain();silent.gain.value=0;this.silent=silent;
          this.processor.onaudioprocess=event=>{if(this.active)this.chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)));};
          this.source.connect(this.processor);this.processor.connect(silent);silent.connect(this.context.destination);
          await this.context.resume();this.onstart?.();this.timer=setTimeout(()=>this.stop(),45000);
        }catch(error){this.onerror?.({error:'Local microphone unavailable: '+error.message});this.abort();}
      }
      release() {
        clearTimeout(this.timer);this.stream?.getTracks().forEach(t=>t.stop());this.stream=null;
        this.source?.disconnect();this.processor?.disconnect();this.silent?.disconnect();this.context?.close().catch(()=>{});
      }
      async stop() {
        if(!this.active)return;
        this.active=false;const turn=this.turn,rate=this.context?.sampleRate||16000;
        this.release();this.onstop?.();this.processing=true;this.controller=new AbortController();
        try {
          if(!this.chunks.length)throw Error('No speech was recorded.');
          const wav=this.constructor.wav(this.chunks,rate);this.chunks=[];
          const transcript=await transcribe(wav,this.controller.signal);
          if(turn===this.turn)this.onresult?.({resultIndex:0,results:[[{transcript}]]});
        }catch(error){if(turn===this.turn&&error.name!=='AbortError')this.onerror?.({error:error.message});}
        finally{if(turn===this.turn){this.processing=false;this.onend?.();}}
      }
      abort(){this.turn=(this.turn||0)+1;this.active=false;this.processing=false;this.chunks=[];this.controller?.abort();this.release();this.onend?.();}
    };
  }

  const SpeechRecognitionCtor = createLocalSpeechRecognition((wav, signal) => new Promise((resolve,reject) => {
    const requestId='voice-'+(++streamRequestSeq);
    const cancel=()=>{safeSend({type:'RASH_CANCEL_PAGE',requestId});reject(new DOMException('Cancelled','AbortError'));};
    signal.addEventListener('abort',cancel,{once:true});
    safeSend({type:'RASH_FILE_TEXT',name:'speech.wav',data:bufferToBase64(wav),requestId},res=>{
      signal.removeEventListener('abort',cancel);
      if(signal.aborted)return;
      if(!res?.ok)reject(Error(res?.data?.error||'Local transcription failed.'));else resolve(res.data.text);
    });
  }));
  let recognizer = null;
  let listening = false;

  if (SpeechRecognitionCtor) {
    recognizer = new SpeechRecognitionCtor();
    recognizer.continuous = false;
    recognizer.interimResults = false;
    recognizer.lang = "en-US";
    recognizer.onstop=()=>{listening=false;micBtn.classList.remove('listening');setStatus('Transcribing locally…');syncListening();};

    recognizer.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      input.value = transcript;
      input.focus();
    };

    recognizer.onerror = (event) => {
      setStatus("Mic error: " + (event.error || "unknown"));
    };

    recognizer.onend = () => {
      listening = false;
      micBtn.classList.remove("listening");
      syncListening();
    };
  } else {
    micBtn.style.display = "none"; // browser doesn't support speech recognition
  }

  micBtn.addEventListener("click", async () => {
    if (!recognizer) return;
    if (listening) {
      recognizer.stop();
      listening = false;
      micBtn.classList.remove("listening");
      syncListening();
      return;
    }
    openPanel();
    try {
      if (!(await privacySettings()).voiceEnabled) { setStatus("Voice is off. Enable it in Options first."); return; }
      recognizer.start();
      listening = true;
      micBtn.classList.add("listening");
      syncListening();
      setStatus("Listening...");
    } catch (e) {
      // start() throws if called twice in a row too quickly; ignore
    }
  });

  // ---------- "Hey RaSh, turn on / turn off" wake phrase ----------
  // A separate, continuous recognizer from the push-to-talk mic above. Off by default; nothing about
  // what is heard is saved anywhere, it is only checked in memory against the two phrases below.
  const WAKE_ENABLED_KEY = "rashWakeWordEnabledV1"; // legacy permission is deliberately not reused
  const WAKE_NOTICE_KEY = "rashWakeNoticeSeen"; // the one-time consent notice, shown once ever
  const WAKE_WORD = "(?:hey\\s+)?(?:rash|rashe|rasch|rach|rush|rosh|rosch|roach|roche|raj|ra\\s*sh)\\b";
  const WAKE_ON = new RegExp(WAKE_WORD + ".{0,12}\\bturn(?:ed)?\\s+on\\b", "i");
  const WAKE_OFF = new RegExp(WAKE_WORD + ".{0,12}\\bturn(?:ed)?\\s+off\\b", "i");
  const WAKE_HEARD = new RegExp("\\bhey\\s+" + WAKE_WORD, "i"); // "Hey RaSh" itself: the mark shows it heard

  // Observation only: when neither pattern above matches but the phrase still ends "turn on/off",
  // log the likely stand-in word for "RaSh" so the accepted list above can be grown from real samples.
  // This never changes the switch or shows anything in the panel.
  const WAKE_TAIL = /\bturn\s+(on|off)\s*$/i;
  const WAKE_FALLBACK_SKIP = new Set(["hey", "the", "please", "okay", "ok", "turn", "on", "off"]);
  function logPossibleWakePhrase(text) {
    if (!WAKE_TAIL.test(text)) return;
    const words = text.toLowerCase().replace(/[^a-z\s]/g, "").trim().split(/\s+/);
    const candidate = words.slice(0, 3).find((w) => w.length >= 3 && w.length <= 6 && !WAKE_FALLBACK_SKIP.has(w));
    if (candidate) {
    }
  }

  let wakeEnabled = false;      // reflected in the switch; mirrors WAKE_ENABLED_KEY
  let wakeRecognizer = null;
  let wakeShouldRun = false;    // the user's intent (on/off), independent of whether it is running right now
  let wakeActive = false;       // whether wakeRecognizer.start() has been called and not yet ended
  let wakeRestartTimer = null;
  let wakeErrorStreak = 0;
  let wakeHandledIndices = new Set(); // result indices already acted on; reset each time the recognizer (re)starts

  function setWakeToggleUI(on) {
    wakeEnabled = on;
    wakeToggleBtn.classList.toggle("on", on);
    wakeToggleBtn.setAttribute("aria-checked", on ? "true" : "false");
    wakeRow.classList.toggle("on", on);
  }

  function ensureWakeRecognizer() {
    if (wakeRecognizer || !SpeechRecognitionCtor || SpeechRecognitionCtor.localOnly) return;
    wakeRecognizer = new SpeechRecognitionCtor();
    wakeRecognizer.lang = "en-US";
    wakeRecognizer.continuous = true;
    wakeRecognizer.interimResults = true;

    // Finds where a pattern's LAST match starts in the text, or -1 if it doesn't match at all.
    // Used when both "turn on" and "turn off" are present in one growing transcript, so we act on
    // whichever was actually said most recently, not just whichever regex happens to be checked first.
    function lastMatchIndex(re, text) {
      const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
      let last = -1, m;
      while ((m = g.exec(text))) last = m.index;
      return last;
    }

    wakeRecognizer.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = ((result[0] && result[0].transcript) || "").trim();
        if (!text) continue;
        wakeErrorStreak = 0;
        if (WAKE_HEARD.test(text) || WAKE_ON.test(text) || WAKE_OFF.test(text)) markWakeHeard();

        // Only ignore repeats of THIS SAME utterance (same result index) — a later, different
        // utterance can still fire, without needing to wait for the recognizer to restart.
        if (wakeHandledIndices.has(i)) continue;

        // Checked on every result, interim or final, so the switch reacts the moment the phrase is
        // heard instead of waiting for the browser to decide the utterance is finished.
        const isOn = WAKE_ON.test(text);
        const isOff = WAKE_OFF.test(text);
        // If both are present in this same growing transcript, the one that appears LAST is the
        // one most recently said, and is the one we should act on.
        let action = null;
        if (isOn && isOff) {
          action = lastMatchIndex(WAKE_OFF, text) > lastMatchIndex(WAKE_ON, text) ? "off" : "on";
        } else if (isOn) {
          action = "on";
        } else if (isOff) {
          action = "off";
        }
        if (action === "on" && !enabled) {
          wakeHandledIndices.add(i);
          setEnabledLocally(true);
          if (enabled) capture();
          showToast("RaSh is turned on.");
        } else if (action === "off" && enabled) {
          wakeHandledIndices.add(i);
          setEnabledLocally(false);
          showToast("RaSh is turned off.");
        } else if (result.isFinal && !action) {
          logPossibleWakePhrase(text);
        }
      }
    };

    wakeRecognizer.onerror = (event) => {
      const err = event.error;
      if (err === "no-speech") return; // harmless; onend will restart it
      if (err === "audio-capture" || err === "not-allowed" || err === "service-not-allowed") {
        // The mic is unavailable or access was denied/revoked; stop, and don't keep re-prompting
        wakeShouldRun = false;
        setWakeToggleUI(false);
        try { chrome.storage.local.set({ [WAKE_ENABLED_KEY]: false }); } catch (e) {}
        setStatus(err === "audio-capture"
          ? "No microphone found for 'Hey RaSh'."
          : "Microphone access was blocked. Allow it in this site's settings to use 'Hey RaSh' again.");
        return;
      }
      wakeErrorStreak++; // a network hiccup or similar: back off a little more each time, then give up
    };

    wakeRecognizer.onend = () => {
      wakeActive = false;
      if (!wakeShouldRun || document.hidden) return; // paused (tab hidden) or turned off: do not restart
      if (wakeErrorStreak > 6) {
        wakeShouldRun = false;
        setWakeToggleUI(false);
        setStatus("'Hey RaSh' listening stopped after repeated errors.");
        return;
      }
      clearTimeout(wakeRestartTimer);
      wakeRestartTimer = setTimeout(startWakeRecognizer, wakeErrorStreak > 0 ? 1200 : 250);
    };
  }

  async function startWakeRecognizer() {
    if (SpeechRecognitionCtor.localOnly) return; // local push-to-talk never enables an always-listening cloud fallback
    if (!wakeShouldRun || wakeActive || document.hidden) return;
    ensureWakeRecognizer();
    if (!wakeRecognizer) return;
    try {
      if (!(await privacySettings()).voiceEnabled || !wakeShouldRun || document.hidden || wakeActive) return;
      wakeRecognizer.start();
      wakeActive = true;
      wakeHandledIndices = new Set(); // a fresh listening session: forget which utterances were already handled
    } catch (e) {
      // start() throws if called while already starting; the existing onend/onerror cycle will retry
    }
  }

  function stopWakeRecognizer() {
    wakeShouldRun = false;
    clearTimeout(wakeRestartTimer);
    if (wakeRecognizer && wakeActive) {
      try { wakeRecognizer.stop(); } catch (e) {}
    }
  }

  function beginWakeListening() {
    wakeShouldRun = true;
    wakeErrorStreak = 0;
    if (!document.hidden) startWakeRecognizer();
  }

  // Pause while the tab is hidden (no point listening on a tab you're not looking at), resume when visible
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if(recognizer)recognizer.abort();
      if (wakeActive && wakeRecognizer) { try { wakeRecognizer.stop(); } catch (e) {} }
    } else if (wakeShouldRun) {
      startWakeRecognizer();
    }
  });

  let wakeNoticeEl = null;
  function closeWakeNotice() {
    if (wakeNoticeEl) { wakeNoticeEl.remove(); wakeNoticeEl = null; }
  }

  // Shown once, ever, before the microphone is used for this feature for the first time
  function showWakeNotice() {
    closeWakeNotice();
    wakeNoticeEl = el("div", "consent");
    wakeNoticeEl.setAttribute("role", "dialog");
    wakeNoticeEl.setAttribute("aria-label", "Turn on 'Hey RaSh' listening");
    wakeNoticeEl.appendChild(el("div", "ctext", "Turning this on lets RaSh listen for “Hey RaSh, turn on/off.”"));
    wakeNoticeEl.appendChild(el("div", "fpath", "Your microphone audio may be sent to Google by Chrome for speech recognition while listening. Continue?"));
    const row = el("div", "crow");
    row.style.marginTop = "12px";
    const yes = el("button", "btn", "Continue");
    const no = el("button", "btn ghost", "Cancel");
    yes.addEventListener("click", async () => {
      if (!(await privacySettings()).voiceEnabled) { setStatus("Enable voice in Options first."); closeWakeNotice(); return; }
      closeWakeNotice();
      try { chrome.storage.local.set({ [WAKE_NOTICE_KEY]: true, [WAKE_ENABLED_KEY]: true }); } catch (e) {}
      setWakeToggleUI(true);
      beginWakeListening();
    });
    no.addEventListener("click", closeWakeNotice);
    row.appendChild(yes);
    row.appendChild(no);
    wakeNoticeEl.appendChild(row);
    shadow.appendChild(wakeNoticeEl);
  }

  if (!SpeechRecognitionCtor || SpeechRecognitionCtor.localOnly) {
    wakeRow.style.display = "none"; // browser doesn't support speech recognition
  } else {
    wakeToggleBtn.addEventListener("click", () => {
      if (wakeEnabled) {
        setWakeToggleUI(false);
        stopWakeRecognizer();
        try { chrome.storage.local.set({ [WAKE_ENABLED_KEY]: false }); } catch (e) {}
        return;
      }
      showWakeNotice();
    });

    // Restore state on load, and follow it if it's changed from another tab
    try {
      chrome.storage.local.get(WAKE_ENABLED_KEY, (r) => {
        if (!chrome.runtime.lastError && r && r[WAKE_ENABLED_KEY] === true) {
          setWakeToggleUI(true);
          beginWakeListening(); // permission was already granted on an earlier use; this should not re-prompt
        }
      });
    } catch (e) {}
  }

  // ---------- Conversation rendering ----------
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function scrollToEnd() {
    answerEl.scrollTop = answerEl.scrollHeight;
  }

  // ---------- Shared conversation ----------
  // The conversation lives in chrome.storage.local (key rashChatHistory), so every tab shows the same
  // messages. Tabs read it on load and re-render whenever it changes. Writes go through background.js.
  let history = [];
  let renderedIds = [];
  let busy = false;       // this tab is waiting for an answer (local only)
  let thinkingEl = null;  // "..." dots, local only
  let heroMascot = null;       // the large mark above the greeting in the empty chat
  let pendingReaction = null;  // how the mark reacts to the answer this tab is about to show

  // Streaming: a request id guards against a token from an old/aborted question landing after a
  // new one has started. The live bubble is local-only, exactly like the thinking dots it
  // replaces - the real answer is still only ever persisted once the full response arrives.
  let streamRequestSeq = 0;
  let activeStreamRequestId = null;
  let streamingEl = null;
  let streamingTextEl = null;

  function removeThinking() {
    if (thinkingEl) { thinkingEl.remove(); thinkingEl = null; }
    if (dogEl.classList.contains("is-thinking")) setDog("idle"); // an answer's own reaction comes after
  }

  function appendStreamingToken(text) {
    if (!streamingEl) {
      removeThinking();
      streamingEl = el("div", "card");
      streamingTextEl = el("div", "body", "");
      streamingEl.appendChild(streamingTextEl);
      answerEl.appendChild(streamingEl);
      clearPeeks();
      addPeek(streamingEl, "talking"); // the mouth moves only while words are actually streaming in
    }
    streamingTextEl.textContent += text;
    scrollToEnd();
  }

  function removeStreamingAnswer() {
    if (streamingEl) { streamingEl.remove(); streamingEl = null; streamingTextEl = null; }
  }

  try {
    chrome.runtime.onMessage.addListener((message) => {
      if (message && message.type === "RASH_STREAM_TOKEN" && message.requestId === activeStreamRequestId) {
        appendStreamingToken(message.text || "");
      }
    });
  } catch (e) {}

  // Last 4 real turns (user question / assistant answer), for the server to resolve short
  // follow-ups like "and before that?" - file cards and notes aren't part of the conversation text.
  function recentHistoryForServer() {
    return history
      .map((m) => {
        if (m.role === "user") return { role: "user", text: m.text || "" };
        if (m.role === "answer") return { role: "assistant", text: m.answer || "" };
        return null;
      })
      .filter(Boolean)
      .slice(-4);
  }

  // ---------- While RaSh searches: a small prop and one honest line about what it is looking through ----------
  // Picked from the question's wording and the route the widget is actually taking, set once (no fake progress).
  // The row goes away when the answer starts streaming, or when the answer arrives.
  const PROP_A = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
  const PROPS = { // fixed markup
    files: '<path d="M3 18V6.5A1.5 1.5 0 0 1 4.5 5h4.2l1.8 2h9A1.5 1.5 0 0 1 21 8.5V18" ' + PROP_A + '/><rect class="pr-paper" x="6.5" y="6.5" width="11" height="8" rx="1" ' + PROP_A + '/>' +
      '<path d="M2.6 10.5h18.8l-1.1 8.2a1.6 1.6 0 0 1-1.6 1.3H5.3a1.6 1.6 0 0 1-1.6-1.3z" style="fill:var(--rs-surface)" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
    saving: '<path d="M4 12h16M12 4v16M7 7l10 10M17 7 7 17" ' + PROP_A + '/>',
    video: '<rect x="3" y="5" width="18" height="14" rx="3" ' + PROP_A + '/><path class="pr-tri" d="M10 9.3v5.4l4.6-2.7z" fill="currentColor" stroke="currentColor" stroke-width="1" stroke-linejoin="round"/>',
    email: '<rect class="pr-paper" x="6" y="3.5" width="12" height="10" rx="1" ' + PROP_A + '/><rect x="3" y="9" width="18" height="11" rx="2" style="fill:var(--rs-surface)" stroke="currentColor" stroke-width="1.8"/><path d="M3.6 10.2l8.4 5.6 8.4-5.6" ' + PROP_A + '/>',
    order: '<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6" ' + PROP_A + '/><path d="M3.5 3.5V7.5h4" ' + PROP_A + '/><g class="pr-hands"><path d="M12 12V7.5" ' + PROP_A + '/><path d="M12 12l3 1.8" ' + PROP_A + "/></g>",
    window: '<rect x="3" y="5" width="18" height="16" rx="2" ' + PROP_A + '/><path d="M3 10h18M8 3v4M16 3v4" ' + PROP_A + '/><g class="pr-sheet"><path d="M7.5 14h3M7.5 17.5h6" ' + PROP_A + "/></g>",
    site: '<circle cx="12" cy="12" r="9" ' + PROP_A + '/><path d="M3 12h18" ' + PROP_A + '/><ellipse class="pr-meridian" cx="12" cy="12" rx="4" ry="9" ' + PROP_A + "/>",
    page: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" ' + PROP_A + '/><path d="M14 3v5h5M9 13h6M9 17h6" ' + PROP_A + '/><rect class="pr-scan" x="7.5" y="9.3" width="9" height="2" rx="1" fill="currentColor" opacity=".45"/>',
    search: '<g class="pr-glass"><circle cx="10.5" cy="10.5" r="6" ' + PROP_A + '/><path d="M15 15l4.5 4.5" ' + PROP_A + "/></g>",
  };
  const FILE_WORDS = /\b(files?|pdfs?|docs?|documents?|attachments?|spreadsheets?|slides?|presentations?|uploads?)\b/i;
  const VIDEO_WORDS = /\b(videos?|youtube|yt|watch(?:ed|ing)?|netflix|hotstar|vimeo|twitch)\b/i;
  const EMAIL_WORDS = /\b(e-?mails?|gmail|inbox|mails?)\b/i;
  // The site names the server itself understands (smart-recall.js SITES); YouTube and Netflix count as videos above
  const SITE_NAMES = [
    [/\b(wikipedia|wiki)\b/i, "Wikipedia"], [/\bgoogle\b/i, "Google"], [/\bgithub\b/i, "GitHub"], [/\breddit\b/i, "Reddit"],
    [/\blinkedin\b/i, "LinkedIn"], [/\btwitter\b/i, "Twitter"], [/\bfacebook\b/i, "Facebook"], [/\b(instagram|insta)\b/i, "Instagram"],
    [/\bamazon\b/i, "Amazon"], [/\bflipkart\b/i, "Flipkart"], [/\bstackoverflow\b/i, "Stack Overflow"], [/\bquora\b/i, "Quora"],
    [/\bmedium\b/i, "Medium"], [/\bchatgpt\b/i, "ChatGPT"], [/\b(cricinfo|espncricinfo)\b/i, "ESPNcricinfo"],
  ];
  // Time windows the server's router understands (smart-recall.js parseWindow), with an optional part of the day
  const MONTH_WORDS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
  const WEEKDAY_WORDS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const WINDOW_RE = new RegExp(
    "\\b(?:(?:the\\s+)?day\\s+before\\s+yesterday|yesterday|today|tonight|last\\s+night|this\\s+(?:morning|afternoon|evening)" +
    "|(?:\\d{1,2}|one|two|three|four|five|six|seven)\\s+days?\\s+ago" +
    "|(?:the\\s+)?(?:past|last)\\s+(?:7|seven)\\s+days|(?:the\\s+)?(?:this\\s+)?past\\s+week" +
    "|this\\s+week|last\\s+week|this\\s+month|last\\s+month" +
    "|(?:(?:on|last|this)\\s+)?(?:" + WEEKDAY_WORDS.join("|") + ")" +
    "|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:" + MONTH_WORDS + ")|(?:" + MONTH_WORDS + ")\\s+\\d{1,2}(?:st|nd|rd|th)?" +
    ")(?:\\s+(?:morning|afternoon|evening|night))?\\b", "i");

  function searchActivity(q, route) {
    if (route === 'file') return ['files', 'Searching your files…'];
    if (route === 'general') return ['search', 'Thinking…'];
    // File intent must be shown before the generic page/unclear label. This keeps
    // "where is my file?" honest even when the current tab is a webpage.
    if (route === 'memory' && isSavedFileList(q)) return ['files', 'Checking saved files…'];
    if (route === "page" || route === "unclear") {
      return ["page", isSummaryRequest(q) ? "Reading this page… this one takes a little longer" : "Reading this page…"];
    }
    if (VIDEO_WORDS.test(q)) return ["video", "Checking what you watched…"];
    if (EMAIL_WORDS.test(q)) return ["email", "Looking through your saved emails…"];
    if (/\b(before|after)\b/i.test(q)) return ["order", "Rewinding your timeline…"];
    const w = q.match(WINDOW_RE);
    if (w) {
      let named = w[0].replace(/\s+/g, " ").trim().replace(/^on /i, "");
      if (/^(past|last (7|seven) days)/i.test(named)) named = "the " + named;
      return ["window", "Flipping back to " + named + "…"];
    }
    const site = SITE_NAMES.find(([re]) => re.test(q));
    if (site) return ["site", "Checking your " + site[1] + " pages…"];
    return ["search", "Searching your memory…"];
  }

  let thinkingAct = null; // [prop, line] for the question being answered now
  function fillThinking() {
    const bub = thinkingEl && thinkingEl.querySelector(".thinkbub");
    if (!bub || !thinkingAct) return;
    bub.innerHTML = '<svg class="prop" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + PROPS[thinkingAct[0]] + "</svg>"; // fixed markup
    bub.appendChild(el("span", "", thinkingAct[1])); // textContent only
  }
  function thinkingActivity(prop, line) {
    stopSunnyReply();
    setMascot(headerMascot, prop === "page" ? "reading" : prop === "files" ? "files" : prop === "saving" ? "saving" : prop === "clarification" ? "clarification" : "thinking");
    sunnyReact(prop === "files" ? "files" : prop === "page" ? "reading" : "thinking");
    thinkingAct = [prop, line];
    fillThinking();
  }

  function setPanelBusy(value) {
    if (typeof panel !== "undefined" && panel) panel.setAttribute("aria-busy", value ? "true" : "false");
  }

  function reactToItems(items) {
    const latest = Array.isArray(items) ? items.filter(Boolean).slice(-1)[0] : null;
    if (!latest) return;
    if (latest.role === "files") { setMascot(headerMascot, "happy"); sunnyReact("happy"); }
    else if (latest.role === "answer" && latest.kind === "clarification") { setMascot(headerMascot, "clarification"); sunnyReact("clarification"); }
    else if (latest.role === "answer") { setMascot(headerMascot, "happy"); sunnyReact("happy"); }
    else if (latest.role === "note" && latest.kind === "error") { setMascot(headerMascot, "error"); sunnyReact("error"); }
    else if (latest.role === "note") { setMascot(headerMascot, "idle"); sunnyReact("idle"); }
    speakSunnyReply(items);
  }

  function showThinking() {
    removeThinking();
    setPanelBusy(true);
    clearPeeks(); // while searching, the searching row carries the mark
    thinkingEl = el("div", "thinkrow");
    const bub = el("div", "thinkbub");
    bub.setAttribute("role", "status"); // read out once, politely
    thinkingEl.appendChild(mascotNode(26, "thinking", { small: true }));
    thinkingEl.appendChild(bub);
    answerEl.appendChild(thinkingEl);
    fillThinking();
    setDog("thinking");
    scrollToEnd();
  }

  // ---------- After "not found": up to two follow-ups that the router handles ----------
  // A question that named a time window gets the same question with the next wider window (today -> this week);
  // otherwise, or as the second one, a general question. Each is checked against the widget's own routing so it
  // goes to the memory search, never to page mode or live Gmail. Only for this tab's newest answer.
  let followUpFor = "";
  const WIDER_WINDOWS = ["this week", "in the past week", "this month"];
  function windowBounds(phrase, now) {
    const p = phrase.toLowerCase().replace(/\s+/g, " ").trim().replace(/^in /, "");
    const day = (n) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n).getTime();
    const monday = -((now.getDay() + 6) % 7);
    let m;
    if (/^(today|tonight|this (morning|afternoon|evening))/.test(p)) return [day(0), day(1)];
    if (/^(the )?day before yesterday/.test(p)) return [day(-2), day(-1)];
    if (/^(yesterday|last night)/.test(p)) return [day(-1), day(0)];
    if ((m = p.match(/^(\d{1,2}|one|two|three|four|five|six|seven) days? ago/))) {
      const n = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7 }[m[1]] || +m[1];
      return [day(-n), day(-n + 1)];
    }
    if (/^(the )?(this )?past week|^(the )?(past|last) (7|seven) days/.test(p)) return [day(-7), day(1)];
    if (/^this week/.test(p)) return [day(monday), day(1)];
    if (/^last week/.test(p)) return [day(monday - 7), day(monday)];
    if (/^this month/.test(p)) return [new Date(now.getFullYear(), now.getMonth(), 1).getTime(), day(1)];
    if (/^last month/.test(p)) return [new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime(), new Date(now.getFullYear(), now.getMonth(), 1).getTime()];
    if ((m = p.match(/^(?:(on|last|this) )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)/))) {
      const back = (now.getDay() - WEEKDAY_WORDS.indexOf(m[2]) + 7) % 7;
      const d = back === 0 && m[1] !== "this" ? -7 : -back;
      return [day(d), day(d + 1)];
    }
    return null; // a date like "12 Sep": no wider window offered
  }
  // Day < week < past week < month: a follow-up never steps down this order, even when the dates would allow it
  // (early in a month "this week" covers more days than "this month", but it would read as narrower)
  function windowRank(phrase) {
    return /month/i.test(phrase) ? 3 : /past week|(7|seven) days/i.test(phrase) ? 2 : /week/i.test(phrase) ? 1 : 0;
  }
  function sameQuestion(a, b) {
    const n = (x) => String(x).toLowerCase().replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, " ").trim();
    return n(a) === n(b);
  }
  function routesToMemory(q) {
    return !classifyInstantIntent(q) && !smallTalkKind(q) && !isGmailQuestion(q) && classifyQuestion(q) === "memory";
  }
  function followUpsFor(q) {
    const out = [];
    const add = (ic, text) => {
      if (out.length < 2 && text && !sameQuestion(text, q) && !out.some((x) => sameQuestion(x[1], text)) && routesToMemory(text)) out.push([ic, text]);
    };
    const w = q.match(WINDOW_RE);
    if (w) {
      const now = new Date();
      const asked = windowBounds(w[0], now);
      if (asked) {
        for (const wider of WIDER_WINDOWS) {
          const b = windowBounds(wider, now);
          if (windowRank(wider) <= windowRank(w[0])) continue;
          if (!b || b[0] > asked[0] || b[1] < asked[1] || b[1] - b[0] <= asked[1] - asked[0]) continue;
          const text = q.replace(w[0], wider).replace(/\s+/g, " ").trim();
          if (routesToMemory(text)) { add("calendar", text); break; }
        }
      }
    } else if (isFileRequest(q) || isSavedFileList(q) || FILE_WORDS.test(q)) add("doc", "Show my last 3 files");
    else if (VIDEO_WORDS.test(q)) add("play", "What did I watch this week?");
    add("clock", "What did I read today?");
    add("calendar", "What did I read this week?");
    return out;
  }
  function placeFollowUps() {
    const old = answerEl.querySelector(":scope > .follow");
    if (old) old.remove();
    const last = history[history.length - 1];
    if (!followUpFor || busy || !last || last.role !== "note" || last.kind === "error") return;
    const list = followUpsFor(followUpFor);
    if (!list.length) return;
    const box = el("div", "follow");
    box.appendChild(el("span", "fl", "You could try"));
    list.forEach(([ic, text]) => {
      const c = el("button", "chip sm");
      c.type = "button";
      c.setAttribute("aria-label", "Ask: " + text);
      const ci = el("span", "ci");
      ci.innerHTML = icon(ic, 13); // fixed inline SVG
      const ca = el("span", "ca");
      ca.innerHTML = icon("arrow", 13);
      c.appendChild(ci);
      c.appendChild(el("span", "ct", text));
      c.appendChild(ca);
      c.addEventListener("click", () => { input.value = text; submitQuestion(); });
      box.appendChild(c);
    });
    answerEl.appendChild(box);
  }
  function isNotFoundResult(res) {
    const d = res && res.ok && res.kind !== "file" ? res.data : null;
    return !!(d && d.found === false && !d.error);
  }

  function messageNode(m) {
    if (m.role === "user") return el("div", "me", m.text || "");
    let node;
    if (m.role === "files") node = fileCard(m.items || []);
    else if (m.role === "answer") node = answerCard(m);
    else if (m.role === "note" && m.text === NOT_FOUND_TEXT) node = notFoundCard(m.text);
    else node = el("div", "card " + (m.kind === "error" ? "error" : "muted"), m.text || "");
    node.dataset.rest = restingState(m); // the state the avatar keeps on this message while it is the newest
    return node;
  }

  function renderHistory(list) {
    history = Array.isArray(list) ? list : [];
    const ids = history.map((m) => m.id);
    // Only append new messages when the old ones are unchanged; otherwise redraw everything
    const unchanged = renderedIds.length <= ids.length && renderedIds.every((id, i) => id === ids[i]);
    removeThinking();
    if (!unchanged || history.length === 0) {
      answerEl.textContent = "";
      renderedIds = [];
    }
    if (history.length === 0) {
      showEmptyState();
    } else {
      const empty = answerEl.querySelector(".empty");
      if (empty) empty.remove();
      history.slice(renderedIds.length).forEach((m) => {
        answerEl.appendChild(messageNode(m));
        renderedIds.push(m.id);
      });
    }
    placeAvatar();
    placeFollowUps();
    if (busy) showThinking();
    clearBtn.hidden = history.length === 0;
    scrollToEnd();
  }

  function loadHistory() {
    try {
      chrome.storage.local.get(CHAT_KEY, (r) => {
        if (chrome.runtime.lastError) { renderHistory([]); return; }
        renderHistory(r && r[CHAT_KEY]);
      });
    } catch (e) {
      renderHistory([]); // extension was reloaded; refresh the page
    }
  }

  function addToHistory(items, done, reaction) {
    const r = reaction || reactionFor(items);
    if (r) { pendingReaction = r; dogReact(r); }
    safeSend({ type: "RASH_CHAT_APPEND", items: items }, (ack) => {
      if (!ack || !ack.ok) {
        // Could not save (for example the extension was reloaded): still show it in this tab
        const empty = answerEl.querySelector(".empty");
        if (empty) empty.remove();
        items.forEach((m) => answerEl.appendChild(messageNode(m)));
        placeAvatar();
        placeFollowUps();
        scrollToEnd();
      }
      if (done) done();
    });
  }

  // "Clear history" asks twice (second click within 3s) so it cannot be triggered by accident
  let clearTimer = null;
  function resetClearBtn() {
    clearTimeout(clearTimer);
    clearBtn.classList.remove("confirm");
    clearBtn.setAttribute("aria-label", "Clear history");
    clearBtn.innerHTML = icon("trash", 15);
  }
  clearBtn.addEventListener("click", () => {
    if (!clearBtn.classList.contains("confirm")) {
      clearBtn.classList.add("confirm");
      clearBtn.setAttribute("aria-label", "Confirm clear history");
      clearBtn.textContent = "Clear all?";
      clearTimer = setTimeout(resetClearBtn, 3000);
      return;
    }
    resetClearBtn();
    resetConversationContext();
    safeSend({ type: "RASH_CHAT_CLEAR" });
  });

  function resetConversationContext() {
    if (pendingPageRequest !== null) safeSend({ type: "RASH_CANCEL_PAGE", requestId: pendingPageRequest });
    pendingPageRequest = null;
    queryTurn++;
    queryInProgress = false;
    busy = false;
    activeStreamRequestId = null;
    removeStreamingAnswer();
    removeThinking();
    assistantContextToken = null;
    lastReadFile = null;
    memoryTurns = [];
    pageTopic = null;
    followUpFor = "";
    pendingAttachment = null;
    snippetById.clear();
    updateAttachChip();
  }

  // ---------- Greeting: changes with the laptop's clock, rotates on every open ----------
  const GREETINGS = {
    morning: [
      "Morning! What should I dig up for you?",
      "Good morning. What are we looking for today?",
      "Fresh start. Need something from yesterday?",
      "Coffee in one hand, a half-remembered page in the other?"
    ],
    afternoon: [
      "Afternoon! What can I find for you?",
      "Lost a tab somewhere? Let's track it down.",
      "Good afternoon. What should I pull up from your memory?",
      "Midday check-in: what do you need to find?"
    ],
    evening: [
      "Evening! Need something from earlier today?",
      "Winding down? I can recap your day.",
      "Good evening. What should I find?",
      "That thing you read earlier? Let's find it."
    ],
    night: [
      "Burning the midnight oil? Ask me anything you've seen.",
      "Night owl mode. What are we finding?",
      "Up late? I'll keep it quick.",
      "Quiet hours, sharp memory. What did you lose track of?"
    ],
    any: [
      "Hey! I remember what you read, so you don't have to.",
      "Ask away. If you've seen it, I can probably find it."
    ]
  };
  // The optional email digest goes out through Gmail, so no line promises that nothing ever leaves the laptop.
  const SUBTITLES = [
    "Pages, files and emails you've seen, kept on this laptop.",
    "I search the pages, files and emails you've saved, right here on this laptop.",
    "Anything you've read or saved, answered by a local AI on this laptop.",
    "Your pages, files and emails, stored and searched on this laptop."
  ];
  function dayPart(hour) {
    if (hour >= 5 && hour < 12) return "morning";
    if (hour >= 12 && hour < 17) return "afternoon";
    if (hour >= 17 && hour < 22) return "evening";
    return "night";
  }
  function pick(list, n) { return list[((n % list.length) + list.length) % list.length]; }

  // ---------- Site-aware suggestions (from the page address only, no server calls) ----------
  // Watch questions appear only on video sites, worded "today" / "this week" (those usually include the
  // video you're on); elsewhere a "watch" question with no videos in its window is simply not found.
  // Each one was checked end to end (this widget's routing, then a RaSh server on the eval fixtures, and
  // on real data): it reaches memory and answers well when there is data for it. While RaSh is ON the page
  // you're on is saved about 4 s after it loads, so "what was the last ..." would just answer with this page;
  // lists and time windows are used instead. "The last article I read" stays on search engines only:
  // results pages are skipped for reading questions, so it finds the page before the search.
  // "Summarize this page" is not offered as a chip (a whole-page summary takes the local model ~25 s),
  // but it still works when typed.
  const S = (q, i) => ({ q: q, i: i });
  const SUGGEST = {
    search: [S("What was the last article I read?", "doc"), S("What did I read today?", "clock")],
    video: [S("What did I watch today?", "play"), S("What did I watch this week?", "play")], // usually include the video you're on
    wiki: [S("What did I read on Wikipedia this week?", "doc"), S("What did I read today?", "clock")],
    code: [S("Show my last 3 files", "file"), S("What did I read today?", "clock")],
    study: [S("Show my last 3 files", "file"), S("Show my last 3 PDFs", "file")],
    email: [S("What emails did I save this week?", "mail"), S("What did I save this week?", "calendar")],
    shop: [S("What did I save today?", "clock")],
    read: [S("What did I read today?", "clock"), S("What did I read yesterday?", "calendar")],
    any: []
  };
  const SITE_EXTRA = { // a site's own suggestion; "drop" removes a near-duplicate
    google: { s: S("What did I google today?", "search") },
    youtube: { s: S("What did I watch on YouTube this week?", "play"), drop: "What did I watch this week?" }
  };
  const GENERIC = [
    S("What did I read today?", "clock"), S("What did I do yesterday?", "calendar"), S("Show my last 3 files", "file"),
    S("What did I read yesterday?", "calendar"), S("What did I read this week?", "calendar"), S("What did I save this week?", "calendar")
  ];
  const HINTS = [
    "Try: what did I read this week?", "Try: show my last 3 files", "Try: what did I do yesterday?",
    "Ask about anything you've read..."
  ];
  const SITE_HINTS = {
    search: "Try: what was the last article I read?", video: "Try: what did I watch today?",
    wiki: "Try: what did I read on Wikipedia this week?", email: "Try: what emails did I save this week?"
  };

  function siteKind(hostname) {
    const h = String(hostname || "").toLowerCase().replace(/^www\./, "");
    if (/^mail\.google\.com$|^outlook\.(live|office|office365)\.com$/.test(h)) return { kind: "email", site: "" };
    if (/^(docs|drive|classroom)\.google\.com$|(^|\.)notion\.(so|site)$|(^|\.)(coursera\.org|khanacademy\.org)$|\.edu(\.[a-z]{2})?$|\.ac\.[a-z]{2}$/.test(h)) return { kind: "study", site: "" };
    if (/^google\.[a-z.]+$/.test(h)) return { kind: "search", site: "google" };
    if (/^(bing\.com|duckduckgo\.com|search\.yahoo\.com|ecosia\.org|search\.brave\.com)$/.test(h)) return { kind: "search", site: "" };
    if (/(^|\.)(youtube\.com|youtu\.be)$/.test(h)) return { kind: "video", site: "youtube" };
    if (/(^|\.)(vimeo\.com|twitch\.tv|netflix\.com|primevideo\.com|hotstar\.com|jiocinema\.com|dailymotion\.com)$/.test(h)) return { kind: "video", site: "" };
    if (/(^|\.)wikipedia\.org$/.test(h)) return { kind: "wiki", site: "" };
    if (/^github\.com$/.test(h)) return { kind: "code", site: "github" };
    if (/(^|\.)(gitlab\.com|stackoverflow\.com|stackexchange\.com|developer\.mozilla\.org)$/.test(h)) return { kind: "code", site: "" };
    if (/(^|\.)amazon\.[a-z.]+$/.test(h)) return { kind: "shop", site: "amazon" };
    if (/(^|\.)(flipkart\.com|myntra\.com|ebay\.[a-z.]+)$/.test(h)) return { kind: "shop", site: "" };
    if (/(^|\.)(medium\.com|substack\.com|nytimes\.com|bbc\.com|bbc\.co\.uk|theguardian\.com|thehindu\.com|indiatimes\.com|ndtv\.com|hindustantimes\.com)$/.test(h)) return { kind: "read", site: "" };
    return { kind: "any", site: "" };
  }

  // Three suggestions: two of the site's own (rotating) plus general ones, or three general ones
  function suggestionsFor(where, n) {
    const extra = where.site ? SITE_EXTRA[where.site] : null;
    const drop = (x) => !(extra && extra.drop === x.q);
    const own = (extra ? [extra.s] : []).concat(SUGGEST[where.kind] || []).filter(drop);
    const generic = GENERIC.filter((g) => drop(g) && !own.some((o) => o.q === g.q));
    const out = [];
    const add = (x) => { if (x && !out.some((o) => o.q === x.q)) out.push(x); };
    if (own.length) { add(pick(own, n)); add(pick(own, n + 1)); }
    for (let i = 0; out.length < 3 && i < generic.length + own.length; i++) add(pick(generic, n * 2 + i));
    return out.slice(0, 3);
  }
  // The placeholder never repeats a suggestion that is already on screen, even in other words
  function hintTopic(text) {
    const m = String(text).toLowerCase().match(/last night|article|files|pdfs|wikipedia|emails|google|youtube|yesterday|today|this week/);
    return m ? m[0] : String(text).toLowerCase();
  }
  function placeholderFor(where, n, shown) {
    const onScreen = new Set(shown.map((x) => hintTopic(x.q)));
    const list = [SITE_HINTS[where.kind]].concat(HINTS)
      .filter((h, i, a) => h && a.indexOf(h) === i && !onScreen.has(hintTopic(h)));
    return pick(list, n);
  }

  let greetTurn = Math.floor(Math.random() * 12); // each page starts at a different point in the rotation

  function showEmptyState() {
    const where = siteKind(location.hostname);
    const shown = suggestionsFor(where, greetTurn);
    const box = el("div", "empty");
    const hero = el("div", "hero");
    heroMascot = mascotNode(56, listening ? "listening" : "idle");
    hero.appendChild(heroMascot);
    const big = el("div", "big", "What can I help you find?");
    big.setAttribute("role", "heading");
    big.setAttribute("aria-level", "2");
    box.appendChild(hero);
    box.appendChild(big);
    box.appendChild(el("div", "lede", pick(SUBTITLES, greetTurn)));
    const chips = el("div", "chips");
    shown.forEach((x) => {
      const c = el("button", "chip");
      c.type = "button";
      c.setAttribute("aria-label", "Ask: " + x.q);
      const ci = el("span", "ci");
      ci.innerHTML = icon(x.i, 14); // fixed inline SVG
      const ca = el("span", "ca");
      ca.innerHTML = icon("arrow", 14);
      c.appendChild(ci);
      c.appendChild(el("span", "ct", x.q));
      c.appendChild(ca);
      c.addEventListener("click", () => { input.value = x.q; submitQuestion(); });
      chips.appendChild(c);
    });
    box.appendChild(chips);
    answerEl.appendChild(box);
    input.placeholder = placeholderFor(where, greetTurn, shown);
  }

  // ---------- Which mark reacts, and how ----------
  // The empty-chat mark when it's showing, otherwise the header badge
  function primaryMascot() {
    return heroMascot && heroMascot.isConnected ? heroMascot : headerMascot;
  }

  // Messages keep a resting state for the avatar: not found and "AI engine not responding" stay dim until a
  // newer answer arrives, everything else rests at idle.
  const NOT_FOUND_LIKE = /^(I couldn't find that in your memory\.|I could not find that\.|I couldn't answer from this file\.|No emails found)/;
  function restingState(m) {
    const t = String((m.role === "answer" ? m.answer : m.text) || "");
    if (m.role === "answer" && t === AI_DOWN_TEXT) return "offline";
    if (m.role === "note" && m.kind === "error") return "offline";
    if (NOT_FOUND_LIKE.test(t)) return "notfound";
    return "idle";
  }
  // The reaction when this tab gets its answer: sources (lists, files, time-order...) = happy,
  // an answer without sources (time, page summary) = a quick flash too, otherwise the resting state.
  function reactionFor(items) {
    const last = (items || []).filter((m) => m && m.role !== "user").pop();
    if (!last) return null;
    const rest = restingState(last);
    if (rest !== "idle") return rest;
    if (last.role === "files") return "happy";
    if (last.role === "answer") return Array.isArray(last.sources) && last.sources.length ? "happy" : "smile";
    if (last.role === "note" && last.kind !== "error") {
      if (/^Showed your/.test(last.text || "")) return "happy";
      if (/^Saved successfully/.test(last.text || "")) return "nod";
      if (/^Saved "/.test(last.text || "")) return "smile";
    }
    return "idle";
  }

  // The small avatar lives on the thinking row, or on the newest answer only
  function clearPeeks(except) {
    answerEl.querySelectorAll(".peek").forEach((p) => { if (p.parentNode !== except) p.remove(); });
  }
  function addPeek(card, state) {
    let peek = card.querySelector(":scope > .peek");
    if (peek) { setMascot(peek.firstChild, state); return; }
    peek = el("span", "peek");
    peek.appendChild(mascotNode(26, state, { small: true }));
    card.appendChild(peek);
  }
  function placeAvatar() {
    if (busy) { clearPeeks(); return; } // the thinking row carries it
    const cards = answerEl.querySelectorAll(":scope > .card");
    const target = cards[cards.length - 1];
    clearPeeks(target || null);
    if (!target) return;
    const reaction = pendingReaction;
    pendingReaction = null;
    if (reaction) addPeek(target, reaction);
    else if (!target.querySelector(":scope > .peek")) addPeek(target, target.dataset.rest || "idle");
  }

  // Listening: the push-to-talk mic, or "Hey RaSh" just heard
  let wakeHeard = false;
  let wakeHeardTimer = null;
  function markWakeHeard() {
    wakeHeard = true;
    clearTimeout(wakeHeardTimer);
    wakeHeardTimer = setTimeout(() => { wakeHeard = false; syncListening(); }, 2500);
    syncListening();
  }
  function syncListening() {
    const on = listening || wakeHeard;
    [headerMascot, heroMascot].forEach((m) => {
      if (!m || (m !== headerMascot && !m.isConnected)) return;
      const st = mascotState(m);
      if (on && st !== "listening") setMascot(m, "listening");
      else if (!on && st === "listening") setMascot(m, "idle");
    });
    // The side tab shows "Hey RaSh" was heard (a reaction: at most one every 30 s, never over paused/sleepy)
    if (wakeHeard && mascotState(dockMascot) !== "listening") dockReact("listening");
    else if (!wakeHeard && mascotState(dockMascot) === "listening") setMascot(dockMascot, dockState());
  }

  // ---------- Small talk: a greeting, thanks or goodbye on its own (at most 4 words) ----------
  const SMALL_TALK_LABEL = "RaSh";
  const SMALL_TALK = {
    hello: /^(hi+|hey+|hello+|hiya|heya|yo|howdy|namaste|hi there|hey there|hello there|good (morning|afternoon|evening|day))$/,
    thanks: /^(thanks?|thank (you|u)|thanks (a lot|so much)|thank you (so|very) much|many thanks|thx|ty|tysm|cheers|(ok|okay|great|cool|nice|awesome) (thanks?|thank you))$/,
    bye: /^(bye+|bye bye|goodbye|good bye|good night|gn|see (you|ya)|see you (later|soon|tomorrow)|cya|later|take care)$/
  };
  const SMALL_TALK_REPLIES = {
    hello: ["Hey! What should I find?", "Hi. Ask me about anything you've seen.", "Hello! What are we looking for?"],
    thanks: ["Anytime. Ask me whenever something slips your mind.", "You're welcome. Ask whenever you need something back.", "No problem. I'm right here in the side tab."],
    byeOn: ["See you. I'll keep saving pages while RaSh is ON.", "Bye for now. I'll keep saving pages while RaSh is ON."],
    byeOff: ["See you. RaSh is paused, so nothing new is being saved.", "Bye for now. Turn RaSh ON whenever you want pages saved."]
  };
  const smallTalkTurn = {};
  function smallTalkKind(q) {
    const t = String(q || "").toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
    if (!t || t.split(" ").length > 4) return null;
    const core = t.replace(/^rash\s+/, "").replace(/\s+rash$/, ""); // "thanks rash", "hey rash"
    for (const k of Object.keys(SMALL_TALK)) if (SMALL_TALK[k].test(core)) return k;
    return null;
  }
  function smallTalkReply(kind) {
    const key = kind === "bye" ? (enabled ? "byeOn" : "byeOff") : kind;
    const list = SMALL_TALK_REPLIES[key];
    smallTalkTurn[key] = (smallTalkTurn[key] || 0) + 1;
    return list[smallTalkTurn[key] % list.length];
  }

  function lastFolderName(folderPath) {
    const parts = String(folderPath || "").split(/[\\/]/).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : "";
  }

  function fileIcon(name) {
    const ext = (String(name).split(".").pop() || "").toLowerCase();
    if (["pdf", "doc", "docx", "txt", "md", "rtf"].includes(ext)) return icon("doc", 18);
    if (["xls", "xlsx", "csv"].includes(ext)) return icon("sheet", 18);
    if (["ppt", "pptx"].includes(ext)) return icon("slides", 18);
    if (["png", "jpg", "jpeg", "gif", "webp", "heic"].includes(ext)) return icon("image", 18);
    if (["zip", "rar", "7z"].includes(ext)) return icon("archive", 18);
    return icon("file", 18);
  }

  function timeAgo(sqlDate) {
    if (!sqlDate) return "";
    const t = Date.parse(String(sqlDate).replace(" ", "T") + "Z"); // SQLite stores UTC
    if (isNaN(t)) return "";
    const s = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (s < 60) return "just now";
    if (s < 3600) return Math.round(s / 60) + " min ago";
    if (s < 86400) return Math.round(s / 3600) + " h ago";
    return Math.round(s / 86400) + " d ago";
  }

  function safeHost(url) {
    try { return new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return ""; }
  }

  function doOpen(filePath, reveal, btn, label, page, quote) {
    btn.textContent = "Opening...";
    safeSend({ type: "RASH_OPEN", path: filePath, reveal: reveal, page, quote }, (res) => {
      if (res && res.ok) {
        btn.textContent = reveal ? "Shown" : page && !res.data?.pageOpened ? `Opened · page ${page}` : "Opened";
      } else {
        btn.textContent = "Failed";
        const msg = res && res.data && res.data.error ? res.data.error : "Could not open the file. Is the RaSh server running?";
        addToHistory([{ role: "note", kind: "error", text: msg }]);
      }
      setTimeout(() => { btn.textContent = label; }, 2500);
    });
  }

  let lastReadFile = null;

  function doRead(filePath, btn) {
    const turn = queryTurn;
    const url = location.href;
    btn.textContent = "Reading...";
    safeSend({ type: "RASH_READ_FILE", path: filePath }, (res) => {
      if (turn !== queryTurn || !panelOpen || location.href !== url) { btn.textContent = "Read"; return; }
      if (res && res.ok && res.data && res.data.text) {
        btn.textContent = "Read";
        lastReadFile = { name: res.data.name || "File", path: res.data.path || filePath, text: res.data.text };
        assistantContextToken = null; // a deliberate new selection replaces an earlier file context
        addToHistory([{ role: "answer", kind: "answer", title: res.data.name || "File", answer: res.data.text.slice(0, 6000), source_label: "Read from your saved file", source_url: "", last_updated: "" }]);
      } else {
        btn.textContent = "Failed";
        addToHistory([{ role: "note", kind: "error", text: res?.data?.error || "Could not read this file." }]);
      }
      setTimeout(() => { btn.textContent = "Read"; }, 2500);
    });
  }

  function fileCard(items) {
    const card = el("div", "card");
    card.appendChild(el("div", "label", items.length > 1 ? `From your files · I found ${items.length} matching files.` : "From your files · I found one matching file."));
    items.forEach((f) => {
      const box = el("div", "file");

      const top = el("div", "frow1");
      const ficon = el("div", "ficon");
      ficon.innerHTML = fileIcon(f.name); // fixed inline SVG from our own icon table, no page or file text
      top.appendChild(ficon);
      const info = el("div", "");
      info.appendChild(el("div", "fname", f.name));
      const location = el("div", "fpath", (f.name.split(".").pop().toUpperCase() || "File") + " · " + (lastFolderName(f.folder) || "Saved locally"));
      location.style.whiteSpace = "normal";
      location.style.overflowWrap = "anywhere";
      info.appendChild(location);
      if (f.quote) {
        info.appendChild(el("div", "fpath", `Page ${f.page}${f.extraction === 'ocr' ? ' · OCR; check original scan' : ''}`));
        info.appendChild(el("blockquote", "", f.quote));
      }
      if (f.modified) info.appendChild(el("div", "fpath", new Date(f.modified).toLocaleDateString()));
      top.appendChild(info);

      const row = el("div", "frow");
      const openBtn = el("button", "btn", "Open");
      openBtn.addEventListener("click", () => doOpen(f.path, false, openBtn, "Open", f.page, f.quote));
      const readBtn = el("button", "btn ghost", "Read");
      readBtn.addEventListener("click", () => doRead(f.path, readBtn));
      row.appendChild(openBtn);
      if (f.canRead === true) row.appendChild(readBtn);

      box.appendChild(top);
      box.appendChild(row);
      card.appendChild(box);
    });
    return card;
  }

  // ---------- Sources under an answer ----------
  // Everything here comes from saved web pages, so it is untrusted: built with createElement and
  // textContent only, never innerHTML (the only innerHTML is our own fixed icon SVG).
  const NOT_FOUND_TEXT = "I couldn't find that in your memory.";
  const AI_DOWN_TEXT = "RaSh's AI engine isn't responding right now. Here are the closest matches.";
  const snippetById = new Map(); // record id -> snippet, this tab only: saved page text never goes into history

  // "today at 2:21 PM" -> "today 2:21 PM", "yesterday evening (6:40 PM)" -> "yesterday 6:40 PM",
  // "Thursday 24 Sep at night (10:05 PM)" -> "Thu 24 Sep 10:05 PM"
  function compactWhen(when) {
    const w = String(when || "");
    const clock = (w.match(/\d{1,2}:\d{2}\s?[AP]M/i) || [""])[0];
    if (/^today/i.test(w)) return ("today " + clock).trim();
    if (/^(yesterday|last night)/i.test(w)) return ("yesterday " + clock).trim();
    const m = w.match(/^(?:on\s+)?([A-Z][a-z]{2})[a-z]*\s+(\d{1,2}\s+[A-Z][a-z]{2}(?:\s+\d{4})?)/);
    if (m) return (m[1] + " " + m[2] + (clock ? " " + clock : "")).trim();
    return w;
  }

  // "en.wikipedia.org" -> "wikipedia.org", "www.youtube.com" -> "youtube.com"
  function shortSite(site) {
    const s = String(site || "");
    if (!/\./.test(s)) return s; // "Gmail", "Saved file"
    const parts = s.replace(/^www\./i, "").split(".");
    if (parts.length >= 3 && /^([a-z]{2}|m|mobile)$/i.test(parts[0])) parts.shift();
    return parts.join(".");
  }

  function isWebUrl(u) {
    if (!/^https?:\/\//i.test(String(u || ""))) return false;
    try { const p = new URL(u); return p.protocol === "http:" || p.protocol === "https:"; } catch (e) { return false; }
  }

  function sourceAvatar(src) {
    const av = el("span", "av");
    if (src.site === "Saved file") av.innerHTML = icon("doc", 13); // fixed inline SVG
    else if (src.site === "Gmail") av.innerHTML = icon("mail", 13); // fixed inline SVG
    else av.textContent = (shortSite(src.site).replace(/[^a-z0-9]/gi, "").charAt(0) || "•").toUpperCase();
    return av;
  }

  function openSourceFile(filePath, chip, page, quote) {
    chip.classList.add("flash");
    safeSend({ type: "RASH_OPEN", path: filePath, reveal: false, page, quote }, (res) => {
      setTimeout(() => chip.classList.remove("flash"), 600);
      if (!res || !res.ok) {
        const msg = res && res.data && res.data.error ? res.data.error : "Could not open the file. Is the RaSh server running?";
        addToHistory([{ role: "note", kind: "error", text: msg }]);
      }
    });
  }

  // One chip per source: web pages open in a new tab (http/https only), saved files through the
  // usual open-file flow, anything else (an email) is shown but not clickable.
  function sourceChip(src) {
    let chip;
    if (isWebUrl(src.urlOrPath)) {
      chip = el("a", "src");
      chip.href = src.urlOrPath;
      chip.target = "_blank";
      chip.rel = "noopener noreferrer";
    } else if (src.site === "Saved file" && src.urlOrPath) {
      chip = el("button", "src");
      chip.type = "button";
      chip.addEventListener("click", () => openSourceFile(src.urlOrPath, chip, src.page, src.quote));
    } else {
      chip = el("div", "src static");
    }
    const meta = [src.type || 'Memory', shortSite(src.site), compactWhen(src.when)].filter(Boolean).join(" · ");
    chip.appendChild(el("span", "n", String(src.n)));
    chip.appendChild(sourceAvatar(src));
    const txt = el("span", "txt");
    txt.appendChild(el("span", "st", src.title || "Saved memory"));
    if (meta) txt.appendChild(el("span", "sm", meta));
    if (src.quote && src.site === "Saved file") {
      if (Number.isInteger(src.page) && src.page > 0) txt.appendChild(el("span", "sm", `Page ${src.page}${src.extraction === "ocr" ? " · OCR; check original scan" : ""}`));
      txt.appendChild(el("span", "sm", src.quote));
    }
    const description = snippetById.get(src.id);
    if (description) txt.appendChild(el("span", "sm", description));
    chip.appendChild(txt);
    chip.title = [src.title, meta].filter(Boolean).join("\n");
    return chip;
  }

  function sourcesBlock(sources) {
    const block = el("div", "srcs");
    const byN = new Map();
    sources.forEach((src) => {
      const chip = sourceChip(src);
      byN.set(src.n, chip);
      block.appendChild(chip);
    });
    return { block, byN };
  }

  // The answer text, with each [n] that matches a source turned into a small badge that points at
  // its chip. Plain text nodes only.
  function answerBody(text, byN) {
    const body = el("div", "body");
    const s = String(text || "");
    const re = /\[(\d{1,2})\]/g;
    let last = 0;
    let m;
    while ((m = re.exec(s))) {
      const chip = byN && byN.get(Number(m[1]));
      if (!chip) continue;
      if (m.index > last) body.appendChild(document.createTextNode(s.slice(last, m.index)));
      const badge = el("button", "cite", m[1]);
      badge.type = "button";
      badge.setAttribute("aria-label", "Source " + m[1]);
      badge.addEventListener("click", () => {
        chip.scrollIntoView({ block: "nearest", behavior: "smooth" });
        chip.classList.add("flash");
        setTimeout(() => chip.classList.remove("flash"), 1200);
      });
      body.appendChild(badge);
      last = m.index + m[0].length;
    }
    if (last < s.length) body.appendChild(document.createTextNode(s.slice(last)));
    return body;
  }

  // Not found: calm, with a small tip. The sentence itself is exactly what the server sent.
  function notFoundCard(text) {
    const card = el("div", "card calm");
    card.appendChild(el("div", "body", text));
    card.appendChild(el("div", "tip", "Tip: RaSh only remembers pages saved while it's ON."));
    return card;
  }

  function answerCard(d) {
    const card = el("div", "card");
    const sources = Array.isArray(d.sources) ? d.sources : [];
    if (sources.length) {
      // Smart Recall answer: the text with [n] badges, then its sources as chips
      const { block, byN } = sourcesBlock(sources);
      if (d.answer === AI_DOWN_TEXT) card.classList.add("calm");
      card.appendChild(el("div", "label", d.source_label || "From saved memory"));
      card.appendChild(answerBody(d.answer, byN));
      card.appendChild(block);
    } else if (d.source_label === SMALL_TALK_LABEL) {
      card.appendChild(el("div", "body", d.answer || "")); // a reply to "hi" / "thanks" / "bye": nothing to cite
    } else if (d.source_label) {
      // New style: one short answer, then a small line saying where it came from
      card.appendChild(el("div", "body", d.answer || "I could not find that."));
      const from = el("div", "fpath", d.source_label);
      from.style.marginTop = "8px";
      card.appendChild(from);
    } else {
      card.appendChild(el("div", "label", d.kind === "recent" ? "Last page you read" : "From your memory"));
      if (d.title) card.appendChild(el("div", "ctitle", d.title));
      card.appendChild(el("div", "body", d.answer || "No answer."));
    }

    const meta = el("div", "meta");
    if (!sources.length && d.source_url && /^https?:\/\//i.test(d.source_url)) { // chips already link it
      const a = el("a", "source");
      a.innerHTML = icon("external", 12); // fixed inline SVG
      a.appendChild(document.createTextNode(safeHost(d.source_url) || "Open page"));
      a.href = d.source_url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      meta.appendChild(a);
    }
    const ago = d.source_label || sources.length ? "" : timeAgo(d.last_updated); // the source line/chips already name the saved date
    if (ago) meta.appendChild(el("span", "", "Saved " + ago));
    if (meta.childNodes.length) card.appendChild(meta);

    // Unclear question answered from the page: let the user try their saved memory instead
    if (d.offer_memory && d.question) {
      const more = el("button", "btn ghost", "Search my memory instead?");
      more.style.marginTop = "10px";
      more.addEventListener("click", () => {
        if (busy) return;
        more.disabled = true;
        busy = true;
        thinkingAct = null;
        followUpFor = "";
        showThinking();
        thinkingActivity(...searchActivity(d.question, "memory"));
        safeSend({ type: "RASH_QUERY", question: d.question, mode: "memory-only", history: recentHistoryForServer() }, (res) => {
          busy = false;
          removeThinking();
          if (isNotFoundResult(res)) followUpFor = d.question;
          addToHistory(resultToItems(res));
        });
      });
      card.appendChild(more);
    }
    return card;
  }

  // Turn the server's reply into the small records kept in the shared history
  // (a file result keeps only name, folder and path; nothing from saved pages is copied)
  function resultToItems(res, opts) {
    if (!res || !res.ok) {
      return [{ role: "note", kind: "error", text: "RaSh desktop is not connected. Open RaSh and try again." }];
    }
    const d = res.data || {};
    const sources = (Array.isArray(d.sources) ? d.sources : []).filter(s => s && typeof s === "object");
    // Hover snippets stay local; PDF citations keep their source page and quote.
    sources.forEach((s) => { if (s.id && s.description) snippetById.set(s.id, String(s.description)); });
    const answer = {
      role: "answer", kind: d.kind === "recent" ? "recent" : "answer",
      title: d.title || "", answer: d.answer || d.message || "", source_url: d.source_url || "", last_updated: d.last_updated || "",
      source_label: d.source_label || "",
      sources: sources.map((s) => ({ n: s.n, id: s.id, title: s.title, type: s.type, urlOrPath: s.urlOrPath, site: s.site, category: s.category, when: s.when,
        canRead: s.canRead === true, page: s.page, quote: s.quote, extraction: s.extraction })),
      offer_memory: !!(opts && opts.offer), question: opts && opts.offer ? opts.question : ""
    };
    const files = (Array.isArray(d.results) ? d.results : [])
      .filter(f => f && f.path && (f.displayName || f.name)).slice(0, 5)
      .map(f => ({ name: f.displayName || f.name, folder: f.folder, path: f.path, modified: f.modified, canRead: f.canRead === true,
        page: f.page, quote: f.quote, extraction: f.extraction }));
    if (files.length) {
      // Keep the server's answer, including an ambiguity question, above the existing file cards.
      return [...(answer.answer ? [{ ...answer, sources: [] }] : []), { role: "files", items: files }];
    }
    if (d.found || d.action === "capability" || d.action === "clarify" || d.status === "capability" || d.status === "clarification") return [answer];
    if (d.status) return [{ role: "note", kind: d.status === "search_error" ? "error" : "muted", text: d.message || d.answer || d.error || "I could not complete that request." }];
    if (d.error) return [{ role: "note", kind: "error", text: "RaSh could not complete that request. Please try again." }];
    return [{ role: "note", kind: "muted", text: d.message || "I could not find that." }];
  }

  // ---------- Instant time/date/day: answered from the browser clock, before any routing
  // decision or server call. This is what stops "time?" from ever reaching page mode: without
  // this check, a question with no recall-words and no page-words match falls through to
  // classifyQuestion's "unclear" branch, which runQuery treats the same as "page" - it reads the
  // page and sends mode:"page" to the server, where the server's own instant-answer check used to
  // be skipped for page mode. Typo-tolerant via a small fixed alias list plus a length-gated
  // Levenshtein fallback (only for words of 4+ letters, matched only against 4+ letter keywords),
  // so short unrelated words like "page" or "may" can't get misread as "date"/"day".
  const RASH_TIMEZONE = "Asia/Kolkata";
  const INSTANT_KEY_TOKENS = ["time", "current", "date", "today", "day"];
  const INSTANT_ALIASES = {
    tym: "time", tim: "time", tme: "time",
    curent: "current", curnt: "current", currnt: "current",
    dat: "date", dte: "date",
    tdy: "today",
    rn: "now", wat: "what", wats: "whats",
  };

  function levenshtein(a, b) {
    const m = a.length, n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    const row = new Array(n + 1);
    for (let j = 0; j <= n; j++) row[j] = j;
    for (let i = 1; i <= m; i++) {
      let prev = row[0];
      row[0] = i;
      for (let j = 1; j <= n; j++) {
        const tmp = row[j];
        row[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, row[j], row[j - 1]);
        prev = tmp;
      }
    }
    return row[n];
  }

  // Corrects only the handful of words this router cares about; a typo anywhere else in the
  // question is left completely alone, so this never changes the meaning of a real question.
  function correctInstantWords(question) {
    return String(question || "").toLowerCase().split(/\s+/).map((raw) => {
      const w = raw.replace(/[^a-z']/g, "");
      if (!w) return raw;
      if (INSTANT_ALIASES[w]) return INSTANT_ALIASES[w];
      if (INSTANT_KEY_TOKENS.includes(w)) return raw;
      if (w.length < 4) return raw; // too short to fuzzy-match safely ("day"/"may"/"way" collisions)
      let best = null, bestDist = Infinity;
      for (const key of INSTANT_KEY_TOKENS) {
        if (key.length < 4) continue; // "day" only ever matches via an alias or its exact spelling
        const d = levenshtein(w, key);
        if (d < bestDist) { bestDist = d; best = key; }
      }
      return best && bestDist <= 1 ? best : raw;
    }).join(" ");
  }

  const INSTANT_TIME_RE = /^\s*(?:wh?at'?s?\s+)?(?:the\s+)?(?:current\s+)?time(?:\s+is\s+it)?(?:\s+now)?(?:\s+in\s+[a-z]+)?\s*\??\s*$/i;
  const INSTANT_DATE_RE = /^\s*(?:wh?at\s+is\s+|wh?at'?s?\s+)?(?:today'?s?\s+|the\s+)?date\s*\??\s*$/i;
  const INSTANT_DAY_RE = /^\s*(?:wh?at\s+)?day\s+is\s+it\s*\??\s*$|^\s*wh?at\s+day\s*(?:is\s+(?:it|today))?\s*\??\s*$|^\s*day\s+today\s*\??\s*$/i;

  // Pure routing decision: "time" | "date" | "day" | null. No DOM, no server, unit-testable as-is.
  function classifyInstantIntent(rawQuestion) {
    const q = String(rawQuestion || "").trim();
    if (!q) return null;
    const corrected = correctInstantWords(q);
    if (INSTANT_TIME_RE.test(corrected)) return "time";
    if (INSTANT_DAY_RE.test(corrected)) return "day";
    if (INSTANT_DATE_RE.test(corrected)) return "date";
    return null;
  }

  // A few warm phrasings, rotating; each states exactly the same time or date.
  const INSTANT_WORDINGS = {
    time: [(v) => "It's " + v + " (IST).", (v) => "Right now it's " + v + " (IST).", (v) => v + " (IST), on the dot-ish.", (v) => "The clock says " + v + " (IST)."],
    day: [(v) => "Today is " + v + ".", (v) => "It's " + v + " today.", (v) => v + ", all day today."],
    date: [(v) => "Today is " + v + ".", (v) => "It's " + v + ".", (v) => "Today's date: " + v + "."],
  };
  const instantTurn = { time: 0, day: 0, date: 0 };

  function instantClockAnswer(kind) {
    const now = new Date();
    const fmt = (opts) => new Intl.DateTimeFormat("en-US", { timeZone: RASH_TIMEZONE, ...opts }).format(now);
    const value = kind === "time" ? fmt({ hour: "numeric", minute: "2-digit", hour12: true })
      : kind === "day" ? fmt({ weekday: "long" })
      : fmt({ weekday: "long", month: "long", day: "numeric", year: "numeric" });
    const list = INSTANT_WORDINGS[kind] || INSTANT_WORDINGS.date;
    return list[instantTurn[kind in instantTurn ? kind : "date"]++ % list.length](value);
  }

  // ---------- Where should a question be answered from? ----------
  // recall words -> saved memory; page words -> this page only; otherwise this page plus a "search memory" button
  const RECALL_WORDS = /\b(what|which|where)\s+(did|was|have|were)\s+i\s+(read|visit|visited|see|saw|open|opened|browse|browsed|watch|watched|look|looked|save|saved)|\bdid\s+i\s+(read|save|visit|see|open|watch)\b|\b(yesterday|today|tonight|last night|last week|last month|this week|this morning|this afternoon|this evening|earlier|days? ago|weeks? ago|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\b(last|latest|most recent|previous)\s+(article|page|site|website|tab|thing|post|blog|video)\b|\bthe\s+(page|article|site|post|video)\s+(about|on|called|named)\b|\bmy\s+(memory|memories)\b|\b(kal|parso|pichle|pichhle|padha|padhi|padhe|dekha|dekhi)\b/i;

  function isFileRequest(q) {
    return (/\b(videos?|clips?|decks?|reports?|presentations?|file|files|document|documents|pdf|docx?|pptx?|xlsx?|resume|photo|picture|image|assignment)\b/i.test(q) &&
      /\b(find|where|locate|open|give me|show me|send me)\b/i.test(q)) ||
      /\bwhere\s+(?:did|do)\s+i\s+mention\b|\bwhich\s+(?:file|document|pdf)\b/i.test(q);
  }

  // "show my last 3 files", "my latest PDFs", "the files I saved": a list of what RaSh has saved. Without
  // this, such questions fell through to "unclear" (neither recall words nor "find/where/show me"), which
  // answers from the page behind the panel. They now go to the server's file/recency route, the same one
  // npm run eval asks, and skip the laptop-wide file finder (see runQuery). A question that points at the
  // page itself ("the last line of this document") still stays with the page.
  const POINTS_AT_PAGE = /\b(this|these|current)\s+(page|pdf|doc|document|file|article|site|tab)\b/i;
  function isSavedFileList(q) {
    return isFileRecallPhrase(q) && !POINTS_AT_PAGE.test(q);
  }

  // History questions about articles/pages must be answered from RaSh's local
  // timeline before the selected-page/file follow-up path gets a chance to run.
  // Explicit summaries still belong to the page/model flow.
  function isArticleHistoryQuestion(q) {
    const text = String(q || "");
    if (isSummaryRequest(text) || /\b(?:selected|highlighted|current)\s+(?:text|page|article|tab)\b.*\b(?:summarize|summarise|summary|explain)\b/i.test(text)) return false;
    return /\b(?:article|articles|page|pages|read|reading)\b/i.test(text) &&
      /\b(?:last|latest|recent|recently|yesterday|today|this week|last week|this month|what did|show|where)\b/i.test(text);
  }

  function isVisualIdentityQuestion(q) {
    return /\bwho(?:[\x27\u2019]s| is) (?:this|that|the) (?:guy|woman|man|person)|\b(?:shirt|jacket|hoodie|dress) (?:guy|woman|man|person)\b/i.test(q);
  }

  function namedSubject(q) {
    return q.trim().match(/^who (?:is|was) ([\p{L}][\p{L}'’-]*(?: [\p{L}][\p{L}'’-]*){1,4})[?.!]*$/iu)?.[1] || "";
  }

  function pageMentions(name) {
    if (!name || pageNotReadable() || isSensitiveUrl()) return false;
    const contains = text => String(text || "").toLowerCase().includes(name.toLowerCase());
    if (contains(document.title)) return true;
    const root = document.querySelector("main,article") || document.body;
    return Array.from(root.querySelectorAll("h1,h2,p")).some(node => !insideNoise(node, root) && contains(node.innerText));
  }

  function classifyQuestion(q, subjectOnPage = false, previousSubject = "") {
    if (isVisualIdentityQuestion(q)) return "clarification";
    if (/\bpdfs?\b/i.test(q) && !isSavedFileList(q) && !/\b(?:saved|uploaded|attached)\b/i.test(q)) return "file";
    if (isFileRequest(q) && !isSavedFileList(q) && !/\b(?:watched|saved|visited|read last)\b/i.test(q)) return "file";
    if (typeof memoryTurns !== "undefined" && memoryTurns.length && /^(?:and\s+|what\s+about\s+)*(?:before|after)\s+that\??$/i.test(q.trim())) return "memory";
    if (subjectOnPage) return "page";
    if (/^(?:what about (?:him|her|them)|[\p{L}-]+\?)[?!. ]*$/iu.test(q) && !isSummaryRequest(q)) {
      return previousSubject ? "page" : "clarification";
    }
    if (isArticleHistoryQuestion(q)) return "memory";
    if (POINTS_AT_PAGE.test(q) || /^(?:what(?:\x27s| is) this|summari[sz]e (?:this|it)|tl;?dr)[?.! ]*$/i.test(q)) return "page";
    if (/^\s*(?:please\s+)?(?:find|locate|open|show me)\b/i.test(q) && !/\b(?:how to|explain|meaning)\b/i.test(q)) return "memory";
    if (RECALL_WORDS.test(q) || isFileRequest(q) || isSavedFileList(q)) return "memory"; // saved memory (and the file finder)
    return POINTS_AT_PAGE.test(q) || /\b(?:this|current|selected|highlighted) (?:video|text|selection|website|screen)|on (?:this|the) page|^summari[sz]e (?:this|it)\b/i.test(q) ? "page" : "general";
  }

  // "What's on this page" vs "where did he study": both route to mode "page", but a whole-page
  // summary needs different extraction (first ~3,000 words in reading order, not the passages
  // that happen to match the question's own keywords) and a different prompt.
  const SUMMARY_INTENT = /\bsummar(?:y|ize|ise)\b|\btl;?dr\b|\bwhat(?:['’]?s| is) (?:on (?:this|my|the) (?:page|screen)|this(?: (?:page|article|site|tab)(?: about)?)?)[?!. ]*$/i;
  function isSummaryRequest(q) {
    return SUMMARY_INTENT.test(String(q || "").trim());
  }

  // ---------- Reading the current page as plain text (used only to answer; never saved) ----------
  const PAGE_NOISE = 'nav, header, footer, aside, form, script, style, noscript, iframe, button, select, ' +
    '[role="navigation"], [role="banner"], [role="complementary"], [role="search"], [aria-hidden="true"], ' +
    '[aria-label*="advert" i], [id*="cookie" i], [class*="cookie" i], [class*="advert" i], [class*="sidebar" i], ' +
    '[class*="navbox" i], [class*="reflist" i], [class*="mw-editsection"], [class*="menu" i], .ad, .ads, #ad';
  const PAGE_BLOCKS = "h1,h2,h3,h4,p,li,td,th,blockquote,figcaption,dd,dt,pre";
  const FOOTNOTES = /\[\[[^\]]{1,20}\]\]|\[\d{1,3}\]|\[[a-z]\]|\[(?:citation needed|edit|note \d+|clarification needed|when\?|who\?|dubious[^\]]*)\]/gi;
  const PAGE_MAX_CHARS = 8000;
  const PAGE_SUMMARY_MAX_CHARS = 18000; // a whole-page summary needs far more room than one targeted fact does - stays under the server's 20,000-char limit
  const SUMMARY_WORD_LIMIT = 3000;

  const INFOBOX = 'table[class*="infobox"], .infobox, .vcard, [class*="infobox"], [class*="quick-facts"], [class*="key-facts"], [class*="factbox"], [class*="fact-box"]';

  // Words that mean the same thing when looking for the right passage ("education" also finds "attended college")
  const SYNONYM_GROUPS = [
    ["education", "educated", "school", "college", "university", "study", "studied", "degree", "graduate", "graduated", "attended", "attend", "dropped out", "alumnus", "padhai", "shiksha"],
    ["born", "birth", "birthday", "birthplace", "age", "old", "umar", "janm"],
    ["spouse", "married", "marry", "marriage", "wife", "husband", "shaadi", "biwi", "patni"],
    ["job", "work", "works", "worked", "occupation", "profession", "career", "ceo", "founder", "chairman", "employer", "kaam", "naukri"],
    ["launch", "launched", "found", "founded", "founder", "established", "created", "started", "co-founder"],
    ["net worth", "worth", "wealth", "billion", "billionaire", "salary", "income"],
    ["children", "child", "kids", "daughter", "daughters", "son", "sons"],
    ["resides", "residence", "lives", "live", "home", "based", "residing"],
    ["height", "tall"],
    ["award", "awards", "prize", "honors", "honours"],
    ["died", "death", "dead", "passed away"],
    ["parents", "parent", "mother", "father"],
    ["nationality", "citizenship", "citizen", "country"]
  ];
  const SCORE_SKIP = new Set(["what", "when", "where", "which", "who", "whom", "does", "did", "this", "that", "with", "about", "tell",
    "his", "her", "him", "she", "the", "and", "was", "are", "you", "for", "how", "why", "can", "could", "has", "have", "from", "they",
    "them", "their", "there", "these", "those", "person", "screen", "page", "article", "explain", "summarize", "summary", "written",
    "please", "yeh", "isse", "iske", "iska", "iski", "isme", "kaun", "kya", "batao", "bataiye", "hai", "hain"]);

  function cleanPageText(t) {
    return String(t || "")
      .replace(/https?:\/\/\S+|www\.\S+/gi, "")
      .replace(FOOTNOTES, "")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{2,}/g, "\n")
      .trim();
  }

  function blockText(n) {
    return (n.innerText || "").replace(/\s+/g, " ").trim();
  }

  function insideNoise(n, root) {
    const noise = n.closest(PAGE_NOISE);
    return !!(noise && noise !== root && root.contains(noise));
  }

  // Info box / key-facts tables, one "Label: value" line per row
  function keyFacts(root) {
    const lines = [];
    root.querySelectorAll(INFOBOX).forEach((box) => {
      if (box.parentElement && box.parentElement.closest(INFOBOX)) return; // outermost box only
      const rows = box.querySelectorAll("tr");
      if (rows.length === 0) { lines.push(blockText(box).slice(0, 1500)); return; }
      rows.forEach((tr) => {
        const th = tr.querySelector("th");
        const td = tr.querySelector("td");
        const a = th ? blockText(th) : "";
        const b = td ? blockText(td).slice(0, 300) : "";
        if (a && b) lines.push(a + ": " + b);
        else if (a || b) lines.push(a || b);
      });
    });
    return lines.slice(0, 60).join("\n");
  }

  // The first three real paragraphs
  function introParagraphs(root) {
    const out = [];
    for (const p of root.querySelectorAll("p")) {
      if (insideNoise(p, root) || p.closest(INFOBOX)) continue;
      const t = cleanPageText(blockText(p));
      if (t.length >= 60) out.push(t);
      if (out.length === 3) break;
    }
    return out;
  }

  // The question's words (weight 2) plus their synonyms (weight 1), as whole-word patterns
  function expandQuestion(question) {
    const words = question.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/)
      .filter((w) => w.length >= 3 && !SCORE_SKIP.has(w));
    const weights = new Map();
    words.forEach((w) => {
      const n = w.replace(/(ing|ed|es|s)$/, "");
      if (n.length >= 3) weights.set(n, 2);
      SYNONYM_GROUPS.forEach((group) => {
        if (group.some((t) => t === w || t === n || (n.length >= 4 && t.startsWith(n)))) {
          group.forEach((t) => { if (!weights.has(t)) weights.set(t, 1); });
        }
      });
    });
    return [...weights].map(([term, weight]) => ({
      re: new RegExp("\\b" + term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + (term.length <= 4 ? "\\b" : ""), "i"),
      weight: weight
    }));
  }

  // Fill the space that is left with the lines that best match the question
  function pickPassages(lines, question, budget) {
    if (budget <= 0 || lines.length === 0) return "";
    const total = lines.reduce((n, l) => n + l.length + 1, 0);
    if (total <= budget) return lines.join("\n");
    const terms = expandQuestion(question);
    const scored = lines.map((line, i) => ({ i, line, s: terms.reduce((n, t) => n + (t.re.test(line) ? t.weight : 0), 0) }));
    let order = scored.filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.i - b.i);
    if (order.length === 0) order = scored; // nothing matched: the start of the page
    const keep = [];
    let size = 0;
    for (const x of order) {
      if (size + x.line.length + 1 > budget) {
        if (keep.length === 0) keep.push({ i: x.i, line: x.line.slice(0, budget - 1) }); // one very long paragraph
        continue;
      }
      keep.push(x);
      size += x.line.length + 1;
    }
    return keep.sort((a, b) => a.i - b.i).map((x) => x.line).join("\n");
  }

  // Headings in reading order (h1-h6), deduped - gives a summary prompt the page's own outline
  // even when the question has no keywords of its own to search for.
  function pageHeadings(root) {
    const seen = new Set();
    const out = [];
    root.querySelectorAll("h1,h2,h3,h4,h5,h6").forEach((h) => {
      if (insideNoise(h, root)) return;
      const t = cleanPageText(blockText(h));
      if (t.length < 2 || t.length > 200 || seen.has(t)) return;
      seen.add(t);
      out.push(t);
    });
    return out.slice(0, 25).join("\n");
  }

  // The first N words of a block of text, in its original order - used for whole-page summaries,
  // where the goal is broad coverage rather than the passages that best match the question.
  function takeFirstWords(text, maxWords) {
    const words = String(text || "").split(/\s+/).filter(Boolean);
    if (words.length <= maxWords) return words.join(" ");
    return words.slice(0, maxWords).join(" ");
  }

  // Title, key facts, first three paragraphs, then the best matching passages, within PAGE_MAX_CHARS
  function buildPageText(question, summaryMode) {
    const root = document.querySelector("article") || document.querySelector("main") || document.body;
    const headings = pageHeadings(root);
    const intro = introParagraphs(root);
    const introText = intro.join("\n").slice(0, 2500);
    const introSet = new Set(intro);

    let rest = [];
    root.querySelectorAll(PAGE_BLOCKS).forEach((n) => {
      if (n.querySelector(PAGE_BLOCKS)) return; // only the innermost blocks, so nothing is repeated
      if (insideNoise(n, root) || n.closest(INFOBOX)) return;
      const t = cleanPageText(blockText(n));
      if (t.length > 1 && !introSet.has(t)) rest.push(t);
    });
    if (rest.join("").length + introText.length < 200) { // pages built from plain divs
      rest = cleanPageText(root.innerText || "").split("\n").filter((l) => l.trim().length > 1);
    }

    let text = "Page title: " + (document.title || "") + "\n";
    if (headings) text += "Headings:\n" + headings + "\n";

    if (summaryMode) {
      // "What's this page about" needs broad, front-loaded coverage in reading order - not the
      // narrow, keyword-scored passages the fact-lookup path below uses.
      const bodyText = takeFirstWords([introText, rest.join("\n")].filter(Boolean).join("\n"), SUMMARY_WORD_LIMIT);
      if (!headings && !bodyText) return "";
      if (bodyText) text += "Main content:\n" + bodyText;
      return text.slice(0, PAGE_SUMMARY_MAX_CHARS).trim();
    }

    const facts = cleanPageText(keyFacts(root)).slice(0, 2500);
    if (facts) text += "Key facts:\n" + facts + "\n";
    if (introText) text += "Introduction:\n" + introText + "\n";
    const picked = pickPassages(rest, question, PAGE_MAX_CHARS - text.length - 20);
    if (!headings && !facts && !introText && !picked) return "";
    if (picked) text += "Other passages:\n" + picked;
    return text.slice(0, PAGE_MAX_CHARS).trim();
  }

  // Mail, banking, payment and login pages are never read
  function pageNotReadable() {
    return isPrivateHost(location.hostname) || isSensitivePage() ||
      /\b(checkout|payment|billing|netbanking|login|signin|sign-in)\b/i.test(location.pathname);
  }

  // ---------- Gmail (read-only, fetched live only when asked; never saved anywhere) ----------
  let gmailConnected = false;
  let gmailPollTimer = null;
  let gmailPollsLeft = 0;

  // Turns a refused or failed request into something that explains itself, rather than a silent no-op
  function gmailProblem(res) {
    if (!res) return "The RaSh extension could not send that request. Try reloading the page.";
    if (res.status === 403) {
      return "The RaSh server refused that request (403). It only accepts Gmail requests from this extension, on this computer.";
    }
    if (res.data && res.data.error) return res.data.error;
    if (res.status === 0) return "Can't reach the RaSh server. Start it (node server.js) and try again.";
    return "Gmail request failed (" + (res.status || "unknown") + ").";
  }

  // Status is only ever asked for when something actually needs it (the settings popover), because
  // /api/gmail/recent already reports connected: false when a question can't be answered.
  function fetchGmailStatus(done) {
    safeSend({ type: "RASH_GMAIL_STATUS" }, (res) => {
      gmailConnected = !!(res && res.ok && res.data && res.data.connected === true);
      done(res && res.ok ? res.data : null, res);
    });
  }

  function stopGmailPolling() {
    clearTimeout(gmailPollTimer);
    gmailPollsLeft = 0;
  }

  // Opens the Google sign-in tab, then waits for the server to report a token (about two minutes).
  // onConnected runs once it succeeds, which is how the question that triggered this gets re-asked.
  function startGmailConnect(onConnected, onProblem) {
    safeSend({ type: "RASH_GMAIL_CONNECT" }, (res) => {
      if (!res || !res.ok || !res.data || !res.data.url) {
        onProblem(gmailProblem(res));
        return;
      }
      setStatus("Finish signing in on the Google tab that just opened.");

      stopGmailPolling();
      gmailPollsLeft = 60;
      const tick = () => {
        if (gmailPollsLeft-- <= 0) {
          onProblem("Gmail sign-in wasn't completed. Ask again to retry.");
          return;
        }
        fetchGmailStatus((status) => {
          if (status && status.connected === true) {
            stopGmailPolling();
            showToast("Gmail connected.");
            onConnected();
            return;
          }
          gmailPollTimer = setTimeout(tick, 2000);
        });
      };
      gmailPollTimer = setTimeout(tick, 2000);
    });
  }

  // "any new emails", "show me my last 3 emails". A mail word alone isn't enough - "what did I read
  // about email marketing" is an ordinary memory question - so a possessive or recency word is also
  // required. This runs before the usual routing, otherwise an old saved Gmail *page* in memory
  // could answer instead of the live inbox.
  const MAIL_NOUNS = /\b(email|emails|e-mail|e-mails|gmail|inbox|mail)\b/i;
  const MAIL_SIGNALS = /\b(my|new|recent|recently|latest|last|any|unread|check)\b/i;

  function isGmailQuestion(q) {
    return MAIL_NOUNS.test(q) && MAIL_SIGNALS.test(q);
  }

  const WEB_SEARCH_INTENT = /\b(search|look|find|check)\b.{0,20}\b(web|online|internet)\b|\b(latest|current|today's|recent)\b.{0,20}\b(news|price|release|update|information)\b/i;

  function isWebSearchQuestion(q) {
    return WEB_SEARCH_INTENT.test(String(q || ""));
  }

  function runWebQuery(q) {
    safeSend({ type: "RASH_WEB_SEARCH", query: q }, (res) => {
      busy = false;
      removeThinking();
      if (!res || !res.ok) {
        addToHistory([{ role: "note", kind: "error", text: res?.data?.error || "Web search is unavailable." }]);
        return;
      }
      const data = res.data || {};
      if (!data.found || !Array.isArray(data.results) || data.results.length === 0) {
        addToHistory([{ role: "note", kind: "muted", text: "I couldn't find web results for that search." }]);
        return;
      }
      const sources = data.results.map((item, i) => ({
        n: i + 1, id: 0, title: item.title, urlOrPath: item.url, site: "Web", category: "Web", when: ""
      }));
      const answer = data.results.map((item, i) => `[${i + 1}] ${item.title}${item.snippet ? " — " + item.snippet : ""}`).join("\n");
      addToHistory([{ role: "answer", kind: "answer", title: data.query || q, answer, source_label: "Web results (not saved to RaSh)", sources }]);
    });
  }

  // Explicit number wins; otherwise a plural asks for 3 and a singular for 1. The server caps at 3.
  function askedEmailCount(q) {
    const m = q.match(/\b(\d{1,2}|one|two|three)\s+(?:most\s+recent\s+|recent\s+|latest\s+|last\s+|new\s+|unread\s+)?(?:e-?mails?|messages?)\b/i);
    if (m) {
      const words = { one: 1, two: 2, three: 3 };
      const n = words[m[1].toLowerCase()] || parseInt(m[1], 10);
      return Math.min(Math.max(Number.isFinite(n) ? n : 1, 1), 3);
    }
    return /\b(e-?mails|messages)\b/i.test(q) ? 3 : 1;
  }

  // Email content is deliberately NOT put through addToHistory: that is saved to chrome.storage.
  // The card below lives in this tab's DOM only, and is gone on reload.
  function emailCard(emails) {
    const card = el("div", "card");
    card.appendChild(el("div", "label", emails.length === 1 ? "Your most recent email" : "Your " + emails.length + " most recent emails"));
    emails.forEach((mail) => {
      const box = el("div", "file");
      box.appendChild(el("div", "fname", (mail.from || "Unknown sender") + " - " + (mail.subject || "(no subject)")));
      if (mail.when) box.appendChild(el("div", "fpath", mail.when));
      if (mail.preview) box.appendChild(el("div", "body", mail.preview));
      card.appendChild(box);
    });
    const note = el("div", "fpath", "Shown from Gmail. If Gmail saving is enabled, subjects, senders, message IDs and bodies are stored in your local memory database.");
    note.style.marginTop = "10px";
    card.appendChild(note);
    return card;
  }

  // Draws straight into the chat area, bypassing the saved history
  function showSessionOnly(node) {
    const empty = answerEl.querySelector(".empty");
    if (empty) empty.remove();
    answerEl.appendChild(node);
    placeAvatar();
    scrollToEnd();
  }

  // Shown in the chat itself when Gmail isn't connected, instead of a row that sits there all the time.
  // Connecting from here re-runs the question that prompted it, so the user doesn't have to retype it.
  function connectPromptCard(reason, retryQuestion) {
    const card = el("div", "card");
    const text = el("div", "body", reason);
    card.appendChild(text);
    const btn = el("button", "btn", "Connect Gmail");
    btn.style.marginTop = "10px";
    btn.addEventListener("click", () => {
      btn.disabled = true;
      btn.textContent = "Waiting for Google...";
      startGmailConnect(
        () => {
          card.remove(); // the question is about to be answered properly, so drop the prompt
          if (retryQuestion) {
            busy = true;
            thinkingAct = ["email", "Checking your Gmail…"];
            showThinking();
            runGmailQuery(retryQuestion);
          }
        },
        (problem) => {
          btn.disabled = false;
          btn.textContent = "Connect Gmail";
          text.textContent = problem;
        }
      );
    });
    card.appendChild(btn);
    return card;
  }

  function runGmailQuery(q) {
    const finish = (items) => { busy = false; removeThinking(); if (items) addToHistory(items); };

    safeSend({ type: "RASH_GMAIL_RECENT", limit: askedEmailCount(q) }, (res) => {
      if (!res || !res.ok) {
        finish([{ role: "note", kind: "error", text: gmailProblem(res) }]);
        return;
      }
      const data = res.data || {};

      if (data.connected === false) {
        busy = false;
        removeThinking();
        gmailConnected = false;
        showSessionOnly(connectPromptCard("Gmail isn't connected yet, so I can't read your inbox.", q));
        return;
      }
      gmailConnected = true;
      if (!data.found || !Array.isArray(data.emails) || data.emails.length === 0) {
        finish([{ role: "note", kind: "muted", text: data.message || 'No emails found in your inbox.' }]);
        return;
      }

      busy = false;
      removeThinking();
      showSessionOnly(emailCard(data.emails));
      // Only a content-free placeholder is saved, so the conversation still reads sensibly later
      addToHistory([{
        role: "note",
        kind: "muted",
        text: 'Showed your ' + data.emails.length + (data.emails.length === 1 ? ' most recent email' : ' most recent emails') + ' (storage follows your Gmail saving setting).',
      }]);
    });
  }

  // ---------- Settings popover (gear in the header) ----------
  // A quiet home for things that shouldn't sit in the chat view. Gmail's Disconnect lives here, and
  // the status is only fetched when the popover is actually opened.
  let settingsEl = null;

  function closeSettings() {
    if (settingsEl) { settingsEl.remove(); settingsEl = null; }
  }

  function openSettings() {
    closeSettings();
    settingsEl = el("div", "consent");
    settingsEl.classList.add("options-popover");
    settingsEl.setAttribute("role", "dialog");
    settingsEl.setAttribute("aria-label", "RaSh options");
    const settingsTitle = el("div", "crow");
    settingsTitle.classList.add("settings-head");
    settingsTitle.style.alignItems = "center";
    settingsTitle.style.justifyContent = "space-between";
    const back = el("button", "btn ghost", "‹  Back");
    back.type = "button";
    back.setAttribute("aria-label", "Back to RaSh chat");
    back.addEventListener("click", () => { closeSettings(); openPanel(); });
    settingsTitle.appendChild(back);
    settingsTitle.appendChild(el("div", "ctext", "Options"));
    settingsEl.appendChild(settingsTitle);
    settingsEl.tabIndex = -1;
    try {
      const noticeContainer = settingsEl;
      chrome.storage.local.get('rashPrivacyResetNotice', r => {
        if (settingsEl === noticeContainer && r && r.rashPrivacyResetNotice) noticeContainer.appendChild(el('div', 'fpath', r.rashPrivacyResetNotice));
      });
    } catch (_) {}
    settingsEl.appendChild(el("div", "fpath", "Nothing leaves your laptop unless you turn on Gmail, web search, email digest or voice."));
    const privacyContainer = settingsEl;
    privacySettings().then(settings => {
      if (settingsEl !== privacyContainer) return;
      const switches = [
        ["gmailEnabled", "Gmail reading", "RaSh sends authorization tokens and inbox requests to Google Gmail to read your messages."],
        ["gmailSaveEnabled", "Save Gmail to memory", "RaSh stores subjects, senders, message IDs and bodies in the unencrypted local memory database, where local searches can use them."],
        ["digestEnabled", "Email digest", "RaSh sends your memory-derived weekly summary and recipient address through Gmail SMTP to the configured recipient."],
        ["voiceEnabled", "Local microphone (Whisper)", "Recordings are transcribed by Whisper on this computer. No cloud speech service is used. The local runtime and model must be available."],
        ["webSearchEnabled", "Web search", "Your search question will be sent to an external web-search provider. Results are not saved to RaSh memory."]
      ];
      for (const [key, label, warning] of switches) {
        const button = el("button", "btn ghost", label + ": " + (settings[key] ? "On" : "Off"));
        button.setAttribute("role", "switch");
        button.setAttribute("aria-checked", String(!!settings[key]));
        button.disabled = settings.privacyVersion !== 1 || (key === "gmailSaveEnabled" && !settings.gmailEnabled);
        button.addEventListener("click", () => {
          const enabled = !settings[key];
          if (enabled && !window.confirm(warning)) return;
          button.disabled = true;
          if (key === "voiceEnabled" && !enabled) stopAllVoice();
          safeSend({ type: "RASH_PRIVACY_SET", settings: { [key]: enabled, confirmed: enabled } }, res => {
            if (!res || !res.ok) setStatus("Could not change privacy settings.");
            closeSettings(); openSettings();
          });
        });
        privacyContainer.appendChild(button);
      }
    });

    // "Animated character": when off, RaSh's mark still shows its state but nothing moves (like reduced motion)
    const animRow = el("div", "setrow");
    animRow.appendChild(el("span", "", "Animated character"));
    const animSwitch = el("button", "switch" + (characterAnimated ? " on" : ""));
    animSwitch.type = "button";
    animSwitch.setAttribute("role", "switch");
    animSwitch.setAttribute("aria-checked", characterAnimated ? "true" : "false");
    animSwitch.setAttribute("aria-label", "Animated character");
    animSwitch.title = "When off, RaSh's icon still shows what it's doing but doesn't move";
    animSwitch.addEventListener("click", () => {
      const next = !characterAnimated;
      applyCharacterAnimated(next);
      animSwitch.classList.toggle("on", next);
      animSwitch.setAttribute("aria-checked", next ? "true" : "false");
      try { chrome.storage.local.set({ [CHARACTER_KEY]: next }); } catch (e) {}
    });
    animRow.appendChild(animSwitch);
    settingsEl.appendChild(animRow);

    const voiceRow = el("div", "setrow");
    voiceRow.appendChild(el("span", "", "Sunny speaks replies"));
    const sunnyVoiceSwitch = el("button", "switch" + (sunnyVoiceEnabled ? " on" : ""));
    sunnyVoiceSwitch.type = "button";
    sunnyVoiceSwitch.setAttribute("role", "switch");
    sunnyVoiceSwitch.setAttribute("aria-label", "Sunny speaks replies using a local system voice");
    sunnyVoiceSwitch.setAttribute("aria-checked", String(sunnyVoiceEnabled));
    sunnyVoiceSwitch.title = "Only local system voices are used. Some answers stay quiet.";
    sunnyVoiceSwitch.addEventListener("click", () => {
      sunnyVoiceEnabled = !sunnyVoiceEnabled;
      if (!sunnyVoiceEnabled) stopSunnyReply();
      sunnyVoiceSwitch.classList.toggle("on", sunnyVoiceEnabled);
      sunnyVoiceSwitch.setAttribute("aria-checked", String(sunnyVoiceEnabled));
      try { chrome.storage.local.set({ [SUNNY_SPEECH_KEY]: sunnyVoiceEnabled }); } catch (_) {}
    });
    voiceRow.appendChild(sunnyVoiceSwitch);
    settingsEl.appendChild(voiceRow);

    const privacyCenterButton = el('button', 'btn ghost', 'Open Privacy Control Center');
    privacyCenterButton.type = 'button';
    privacyCenterButton.setAttribute('aria-label', 'Manage website allow and block rules and RaSh visibility');
    privacyCenterButton.addEventListener('click', () => {
      try { chrome.runtime.openOptionsPage(); }
      catch (_) { setStatus('Open RaSh extension options from Chrome Extensions.'); }
    });
    settingsEl.appendChild(privacyCenterButton);

    const trackingSettings=el('div','fpath','Site tracking choices are stored only on this device.');
    settingsEl.appendChild(trackingSettings);
    const trackingOwner=settingsEl;
    try{chrome.storage.local.get(TRACKING_RULES_KEY,r=>{
      if(settingsEl!==trackingOwner)return;
      for(const [host,rule] of Object.entries(r?.[TRACKING_RULES_KEY]||{})){
        if(!['always','never'].includes(rule))continue;
        const row=el('div','setrow');row.appendChild(el('span','',host+': '+(rule==='always'?'Always track':'Never track')));
        const reset=el('button','btn ghost','Ask again');reset.type='button';reset.setAttribute('aria-label','Ask again before tracking '+host);
        reset.addEventListener('click',()=>chrome.storage.local.get(TRACKING_RULES_KEY,latest=>{
          const rules={...(latest?.[TRACKING_RULES_KEY]||{})};delete rules[host];oneTimeTrackingPage='';
          chrome.storage.local.set({[TRACKING_RULES_KEY]:rules},()=>{closeSettings();openSettings();});
        }));row.appendChild(reset);trackingOwner.appendChild(row);
      }
    });}catch(_){}

    // Where saves go: Normal by default. The button opens the Vault/Normal question, the only place it appears.
    const destRow = el("div", "setrow");
    destRow.appendChild(el("span", "", "Save pages and files to"));
    const destBtn = el("button", "btn ghost", "Normal");
    destBtn.type = "button";
    destBtn.title = "Change where pages and files are saved";
    destBtn.setAttribute("aria-label", "Save pages and files to: Normal. Change");
    try {
      chrome.storage.local.get(CHOICE_KEY, (r) => {
        if (chrome.runtime.lastError || !r || r[CHOICE_KEY] !== "vault") return;
        destBtn.textContent = "Vault";
        destBtn.setAttribute("aria-label", "Save pages and files to: Vault. Change");
      });
    } catch (e) {}
    destBtn.addEventListener("click", () => {
      closeSettings();
      askDestination((vault, remembered) => {
        if (!remembered) showToast("Not remembered, so RaSh keeps saving to Normal.");
        else showToast(vault ? "Pages and files will be saved to your Vault." : "Pages and files will be saved to Normal.");
      });
    });
    destRow.appendChild(destBtn);
    settingsEl.appendChild(destRow);

    const line = el("div", "fpath", "Checking Gmail...");
    settingsEl.appendChild(line);

    const row = el("div", "crow");
    row.style.marginTop = "12px";
    const close = el("button", "btn ghost", "Close");
    close.addEventListener("click", closeSettings);

    fetchGmailStatus((status, res) => {
      if (!settingsEl) return; // closed while the status was in flight
      if (!status) {
        line.textContent = gmailProblem(res);
      } else if (status.configured !== true) {
        line.textContent = "Gmail isn't set up on the server yet.";
      } else if (status.connected !== true) {
        line.textContent = "Gmail is not connected. Enable Gmail reading above, then ask about your email to connect it.";
      } else {
        line.textContent = "Gmail is connected.";
        const disconnect = el("button", "btn", "Disconnect Gmail");
        disconnect.addEventListener("click", () => {
          disconnect.disabled = true;
          safeSend({ type: "RASH_GMAIL_DISCONNECT" }, (dres) => {
            if (dres && dres.ok) {
              gmailConnected = false;
              closeSettings();
              showToast("Gmail disconnected.");
            } else {
              disconnect.disabled = false;
              line.textContent = gmailProblem(dres);
            }
          });
        });
        row.insertBefore(disconnect, close);
      }
    });

    row.appendChild(close);
    settingsEl.appendChild(row);
    shadow.appendChild(settingsEl);
  }

  settingsBtn.addEventListener("click", () => {
    if (settingsEl) closeSettings();
    else openSettings();
  });

  // ---------- Chat attachment (paperclip / drag-and-drop) ----------
  // Held in page memory only, until either "remember this" saves it, or the message is sent without
  // a save phrase (then it is simply discarded). Never written to chrome.storage or the chat history.
  const ATTACH_MAX_BYTES = 20 * 1024 * 1024;
  const SAVE_INTENT = /\b(remember|save|keep|store)\s+(this|it)\b|\bplease\s+(remember|save)\b/i;
  // The attached file stays "active" after a question is asked, so follow-ups about the same file
  // work without attaching it again. Cleared by the x on the chip, by saving it, by clearing the
  // conversation, or by reloading the page. { name, size, buffer, kind, text? }
  let pendingAttachment = null;

  function attachFileIcon(name) {
    const ext = (String(name).split(".").pop() || "").toLowerCase();
    if (["png", "jpg", "jpeg", "gif", "webp"].includes(ext)) return icon("image", 18);
    return icon("doc", 18);
  }

  function updateAttachChip() {
    attachRow.innerHTML = "";
    if (!pendingAttachment) { attachRow.hidden = true; return; }
    attachRow.hidden = false;
    const card = el("div", "card");
    const box = el("div", "file");
    const top = el("div", "frow1");
    const ic = el("div", "ficon");
    ic.innerHTML = attachFileIcon(pendingAttachment.name);
    top.appendChild(ic);
    const info = el("div", "");
    info.appendChild(el("div", "fname", pendingAttachment.name));
    // An image is read or described, never saved as a memory, so it gets its own wording
    const sizeKb = Math.max(1, Math.round(pendingAttachment.size / 1024));
    const hint = isImageAttachment(pendingAttachment)
      ? sizeKb + " KB - ask what's in it"
      : sizeKb + " KB - ask about it, or say \"remember this\" to save it";
    info.appendChild(el("div", "fpath", hint));
    top.appendChild(info);
    const remove = el("button", "x", "");
    remove.innerHTML = icon("close", 14);
    remove.title = "Remove attachment";
    remove.setAttribute("aria-label", "Remove attachment");
    remove.addEventListener("click", () => { pendingAttachment = null; updateAttachChip(); });
    top.appendChild(remove);
    box.appendChild(top);
    card.appendChild(box);
    attachRow.appendChild(card);
  }

  async function handleAttachedFile(file) {
    if (!file) return;
    if (file.size > ATTACH_MAX_BYTES) { setStatus("That file is larger than 20 MB."); return; }
    const supportedExt = /\.(pdf|txt|md|markdown|csv|tsv|json|log|html?|xml|ya?ml|js|ts|css|sql|py|sh|docx|pptx|odt|odp|xlsx|xls|ods)$/i;
    const supportedMime = /^(text\/|application\/pdf|application\/(json|xml)|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|presentationml\.presentation|spreadsheetml\.sheet)|application\/vnd\.ms-excel|application\/vnd\.oasis\.opendocument\.[a-z0-9.+-]+|image\/(png|jpeg|gif|webp))$/i;
    if (!supportedExt.test(file.name || "") && !supportedMime.test(file.type || "")) {
      setStatus("RaSh can read PDF, text, Word, PowerPoint, Excel, OpenDocument, and common image files. This file type is not supported yet.");
      return;
    }
    try {
      const buffer = await file.arrayBuffer();
      pendingAttachment = { name: file.name, size: file.size, type: file.type, buffer: buffer };
      updateAttachChip();
      openPanel();
    } catch (e) {
      setStatus("Could not read that file.");
    }
  }

  // Chrome extension messages must be JSON-safe, so the file goes to background.js as base64
  function bufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  // ---------- Asking about the attached file ----------
  // "read the total" style questions need the printed characters exactly right, so they go to the
  // server's text reader. "what is this" style questions go to the vision model. The user never
  // picks; the wording decides, the same way every other route in this panel is chosen.
  const IMAGE_READ_WORDS = /\b(read|reads|reading|says?|said|text|written|writing|transcribe|transcription|word|words|number|numbers|code|total|amount|price|cost|due|date|invoice|receipt|reference|serial|how much|what does it say)\b/i;

  function wantsImageText(q) {
    return IMAGE_READ_WORDS.test(q);
  }

  // Deciding between "about the attached file" and "about my saved memories".
  // Pointing words win outright: "what does this say" is about the attachment even though it also
  // looks a bit like a recall question. Otherwise the memory phrases below keep their normal route,
  // so having a file attached never hijacks "what did I read yesterday".
  const POINTS_AT_ATTACHMENT = /\b(this|these|attached|attachment)\b/i;
  const SAVED_FILE_NOUNS = /\b(file|files|pdf|pdfs|document|documents|doc|docs|attachment|attachments)\b/i;
  const SAVED_FILE_RECALL = /\b(save|saved|saving|upload|uploaded|attach|attached|added|recent|recently|last|latest)\b/i;

  // Mirrors the server's file-recall rule, so "what were the last 3 files I saved" still goes to memory
  function isFileRecallPhrase(q) {
    return SAVED_FILE_NOUNS.test(q) && SAVED_FILE_RECALL.test(q);
  }

  function isAboutAttachment(q) {
    if (POINTS_AT_ATTACHMENT.test(q)) return true;
    return !RECALL_WORDS.test(q) && !isFileRequest(q) && !isFileRecallPhrase(q);
  }

  function isReadFileFollowup(q) {
    if (!/\b(?:it|this|that|selected)\b/i.test(q)) return false;
    if (!lastReadFile || isFileRequest(q) || isFileRecallPhrase(q)) return false;
    return /^(what|what's|summari[sz]e|explain|tell me|who|when|where|how|give me|list|describe|read|show|which|why)\b/i.test(String(q).trim())
      || /\b(inside|content|conclusion|main point|key point|pricing|deadline|date|amount|total)\b/i.test(q);
  }

  function isImageAttachment(file) {
    return /^image\//i.test(file.type || "") || /\.(png|jpe?g|gif|webp)$/i.test(file.name || "");
  }

  // Shrinks a photo before sending it: the models don't need more than this, and it keeps the
  // request small enough for the server's JSON limit.
  function downscaleImage(file, maxSide, done) {
    try {
      const blob = new Blob([file.buffer], { type: file.type || "image/png" });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        try {
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
          URL.revokeObjectURL(url);
          done(dataUrl.slice(dataUrl.indexOf(",") + 1));
        } catch (e) {
          URL.revokeObjectURL(url);
          done(null);
        }
      };
      img.onerror = () => { URL.revokeObjectURL(url); done(null); };
      img.src = url;
    } catch (e) {
      done(null);
    }
  }

  // Reads a supported document's text once, then keeps it on the attachment for follow-up questions
  function ensureFileText(file, done) {
    if (typeof file.text === "string") { done(file.text); return; }
    safeSend({ type: "RASH_FILE_TEXT", name: file.name, data: bufferToBase64(file.buffer) }, (res) => {
      if (res && res.ok && res.data && typeof res.data.text === "string") {
        file.text = res.data.text;
        done(file.text);
      } else {
        done(null, (res && res.data && res.data.error) || "I couldn't read that file.");
      }
    });
  }

  function answerFromFile(q, file) {
    const turn = queryTurn;
    const url = location.href;
    const current = () => turn === queryTurn && panelOpen && location.href === url;
    queryInProgress = true;
    const done = (items) => {
      if (!current()) return;
      queryInProgress = false;
      busy = false;
      removeThinking();
      addToHistory(items);
    };
    const card = (data) => {
      if (!current()) return;
      if (Object.prototype.hasOwnProperty.call(data, "contextToken")) {
        assistantContextToken = typeof data.contextToken === "string" && data.contextToken ? data.contextToken : null;
      }
      done(resultToItems({ ok: true, kind: "answer", data: { ...data, source_label: data.source_label || "From this file" } }));
    };
    const failed = (res) => done([{ role: "note", kind: "error", text: res?.data?.error || res?.error || "I couldn't answer from this file. Check the RaSh server and try again." }]);

    if (typeof file.path === "string" && /\.pdf$/i.test(file.path)) {
      // The server rereads and revalidates this source. Cached text is not evidence.
      safeSend({ type: "RASH_ASK_FILE", question: q, path: file.path }, (res) => {
        if (!current()) return;
        if (!res || !res.ok) { failed(res); return; }
        card(res.data || {});
      });
      return;
    }

    if (isImageAttachment(file)) {
      const mode = wantsImageText(q) ? "read" : "describe";
      console.log("[RaSh] file question: image,", mode);

      // Text already read out of this image? Then follow-ups need no second look at it.
      if (mode === "read" && typeof file.text === "string" && file.text) {
        safeSend({ type: "RASH_ASK_FILE", question: q, text: file.text.slice(0, 300000) }, (res) => {
          if (!res || !res.ok) { failed(res); return; }
          card(res.data || {});
        });
        return;
      }

      downscaleImage(file, 1024, (base64) => {
        if (!current()) return;
        if (!base64) { done([{ role: "note", kind: "error", text: "I couldn't open that image." }]); return; }
        safeSend({ type: "RASH_ASK_FILE", question: q, image: base64, mode: mode }, (res) => {
          if (!current()) return;
          if (!res || !res.ok) { failed(res); return; }
          const data = res.data || {};
          if (typeof data.extracted_text === "string" && data.extracted_text) file.text = data.extracted_text;
          card(data);
        });
      });
      return;
    }

    console.log("[RaSh] file question: document");
    ensureFileText(file, (text, problem) => {
      if (!current()) return;
      if (!text) { done([{ role: "note", kind: "error", text: problem || "I couldn't read that file." }]); return; }
      safeSend({ type: "RASH_ASK_FILE", question: q, text: text.slice(0, 300000) }, (res) => {
        if (!res || !res.ok) { failed(res); return; }
        card(res.data || {});
      });
    });
  }

  function saveAttachedFile(file) {
    const card = el("div", "card");
    card.appendChild(el("div", "fname", file.name));
    card.appendChild(el("div", "fpath", file.type || "File"));
    const status = el("div", "label", "Saving…");
    status.setAttribute("role", "status");
    card.appendChild(status);
    const retry = el("button", "btn", "Try again");
    retry.hidden = true;
    card.appendChild(retry);
    answerEl.appendChild(card);
    scrollToEnd();

    function finish(success, message) {
      busy = false;
      removeThinking();
      status.textContent = message;
      retry.hidden = success;
      setMascot(headerMascot, success ? "nod" : "error");
    }
    function attempt() {
      busy = true;
      retry.hidden = true;
      status.textContent = "Saving…";
      chooseDestination(vault => {
        if (vault === null) {
          finish(false, "Could not read the local save destination.");
          return;
        }
        safeSend({ type: "RASH_SAVE_ATTACHMENT", name: file.name,
          data: bufferToBase64(file.buffer), is_sensitive: vault }, res => {
          if (res?.ok && res.data?.success) finish(true, vault ? "Saved successfully to Vault." : "Saved successfully.");
          else finish(false, res?.data?.error || res?.error || "Save unconfirmed. Check your memories before retrying.");
        });
      });
    }
    retry.addEventListener("click", () => { if (!busy) attempt(); });
    attempt();
  }

  attachBtn.addEventListener("click", () => attachFileInput.click());
  attachFileInput.addEventListener("change", () => {
    const f = attachFileInput.files && attachFileInput.files[0];
    attachFileInput.value = "";
    if (f) handleAttachedFile(f);
  });

  // Dropping a file onto the open panel attaches it, the same as using the paperclip button
  ["dragover", "dragenter"].forEach((evt) => panel.addEventListener(evt, (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) {
      e.preventDefault();
      panel.classList.add("drag-over");
    }
  }));
  ["dragleave", "drop"].forEach((evt) => panel.addEventListener(evt, () => panel.classList.remove("drag-over")));
  panel.addEventListener("drop", (e) => {
    if (!e.dataTransfer || !e.dataTransfer.files || e.dataTransfer.files.length === 0) return;
    e.preventDefault();
    handleAttachedFile(e.dataTransfer.files[0]);
  });

  function submitQuestion() {
    const q = input.value.trim();
    if (!q || busy) return; // an attachment with no typed text at all: do nothing (Send is a no-op)
    input.value = "";
    if (/^(?:please\s+)?(?:hide|remove|dismiss|put away|go away)(?:\s+the)?\s+(?:pet|sunny|companion|rash)\s*[!.?]*$/i.test(q) ||
        /(?:hide|remove|dismiss)\s+(?:the\s+)?(?:pet|sunny|companion)/i.test(q)) {
      addToHistory([{ role: "user", text: q }, { role: "answer", kind: "answer", title: "", answer: "Okay. I’m going to step away for now." }]);
      hideSunnyPet();
      return;
    }
    const turn = ++queryTurn;
    const url = location.href;
    const previousSubject = pageTopic?.url === location.href ? pageTopic.subject : "";
    pageTopic = null;

    // Instant time/date/day: answered from the browser clock, before anything else - no server
    // call, no page read, no attachment/Gmail/routing checks at all.
    const instantKind = classifyInstantIntent(q);
    if (instantKind) {
      addToHistory([
        { role: "user", text: q },
        { role: "answer", kind: "answer", title: "", answer: instantClockAnswer(instantKind), source_url: "", last_updated: "", source_label: "Instant answer" },
      ]);
      return;
    }

    // "hi", "thanks", "bye" on their own: answered right here, no server call, so they never get
    // "I couldn't find that in your memory". Anything longer or with a real question goes on as usual.
    if (isVisualIdentityQuestion(q)) {
      addToHistory([{ role: "user", text: q }, { role: "answer", kind: "answer", answer: "Which person do you mean? I cannot reliably identify someone from page text alone." }]);
      return;
    }
    const talk = smallTalkKind(q);
    if (talk) {
      addToHistory([
        { role: "user", text: q },
        { role: "answer", kind: "answer", title: "", answer: smallTalkReply(talk), source_url: "", last_updated: "", source_label: SMALL_TALK_LABEL },
      ], null, talk === "thanks" ? "happy" : "greet");
      return;
    }

    busy = true;
    thinkingAct = null;
    followUpFor = "";
    showThinking();

    const attachment = pendingAttachment;

    // Saving consumes the attachment, as before. Asking about it does not: it stays active so
    // follow-up questions about the same file work without attaching it again.
    if (attachment && SAVE_INTENT.test(q)) {
      thinkingActivity("saving", "Saving " + attachment.name + " · " + (attachment.type || "File"));
      pendingAttachment = null;
      updateAttachChip();
      addToHistory([{ role: "user", text: q }], () => saveAttachedFile(attachment));
      return;
    }

    // Asking about the inbox goes to Gmail, live, before any page or memory search
    if (isGmailQuestion(q)) {
      thinkingActivity("email", "Checking your Gmail…");
      addToHistory([{ role: "user", text: q }], () => runGmailQuery(q));
      return;
    }

    if (isWebSearchQuestion(q)) {
      thinkingActivity("search", "Searching the web…");
      addToHistory([{ role: "user", text: q }], () => runWebQuery(q));
      return;
    }

    const subject = namedSubject(q);
    const mode = classifyQuestion(q, subject && pageMentions(subject), previousSubject);
    if (mode === "clarification" && !assistantContextToken) {
      busy = false;
      removeThinking();
      addToHistory([{ role: "user", text: q }, { role: "note", kind: "muted",
        text: "Which person, page, file, or saved memory do you mean?" }]);
      return;
    }

    const explicitPage = !!(subject && pageMentions(subject)) ||
      /\b(?:this|these|current|selected|highlighted)\s+(?:page|article|site|tab|website|screen|text|selection|video)\b|\bon (?:this|the) page\b/i.test(q) ||
      !!(previousSubject && /^(?:what about (?:him|her|them)|[\p{L}-]+\?)[?!. ]*$/iu.test(q));
    if (!attachment && !explicitPage && !isArticleHistoryQuestion(q) && isReadFileFollowup(q)) {
      const selectedFile = lastReadFile;
      thinkingActivity("page", "Reading the selected file…");
      addToHistory([{ role: "user", text: q }], () => {
        if (turn === queryTurn && panelOpen && location.href === url) answerFromFile(q, selectedFile);
      });
      return;
    }

    // A file is attached: answer about it, unless the wording is clearly about saved memories
    // ("what did I read yesterday", "what PDF did I save"), which should still reach memory.
    if (attachment && !explicitPage && !isFileRequest(q) && /\b(?:this|attached|attachment|it|inside)\b/i.test(q) && isAboutAttachment(q)) {
      thinkingActivity("page", "Reading your attached file…");
      addToHistory([{ role: "user", text: q }], () => {
        if (turn === queryTurn && panelOpen && location.href === url) answerFromFile(q, attachment);
      });
      return;
    }

    // No attachment, or a question aimed at memory instead: answer as usual.
    // If a file IS attached and we got here, the wording was memory-ish ("the last 3 files I
    // saved"), so it goes to memory - never to page mode, which would read the web page behind
    // the panel and answer from something the user isn't even asking about.
    if (mode !== 'memory') memoryTurns = [];
    const scopedMemory = /\b(?:my\s+(?:saved\s+)?memor(?:y|ies)|saved\s+memor(?:y|ies)|(?:in|from|search|check)\s+(?:my\s+)?(?:memory|memories|vault))\b/i.test(q) ||
      (/\b(?:saved|uploaded)\b/i.test(q) && /\b(?:files?|pdfs?|documents?|attachments?|pages?|articles?|videos?|records?)\b/i.test(q));
    const scopedPage = mode === "unclear" || (mode === "page" && (!assistantContextToken || explicitPage));
    if (!scopedMemory && !scopedPage) thinkingActivity("search", "Checking your request…");
    else thinkingActivity(...searchActivity(q, scopedMemory ? "memory" : "page"));
    queryInProgress = true;
    const followUpSubject = /^(?:what about (?:him|her|them)|[\p{L}-]+\?)[?!. ]*$/iu.test(q) ? previousSubject : '';
    addToHistory([{ role: 'user', text: q }], () => {
      if (turn === queryTurn && panelOpen && location.href === url) runQuery(q, mode, subject || followUpSubject, turn, url);
    });
  }

  function runQuery(q, mode, subject, turn, url) {
    const current = () => turn === queryTurn && panelOpen && location.href === url;
    if (!current()) return;
    function acceptContext(data) {
      if (current() && Object.prototype.hasOwnProperty.call(data || {}, "contextToken")) {
        assistantContextToken = typeof data.contextToken === "string" && data.contextToken ? data.contextToken : null;
      }
    }
    const done = items => {
      if (!current()) return;
      queryInProgress = false;
      busy = false;
      if (typeof panel !== "undefined" && panel) panel.setAttribute("aria-busy", "false");
      removeThinking();
      reactToItems(items);
      addToHistory(items);
    };
    function retryFailure(res) {
      if (!current()) return true;
      if (res?.ok && res.data?.kind !== "model-unavailable" && res.data?.status !== "search_error" &&
          (!res.data?.error || res.data?.status)) return false;
      queryInProgress = false;
      busy = false;
      if (typeof panel !== "undefined" && panel) panel.setAttribute("aria-busy", "false");
      removeThinking();
      const card = el("div", "card error", res?.data?.status === "search_error" ? (res.data.message || "RaSh could not complete this search. Please try again.") :
        res?.data?.kind === "model-unavailable" ? "Local model unavailable. Start Ollama and try again." :
        /timed out|cancelled/i.test(res?.error || "") ? "Request timed out. Try again." : "RaSh is not connected to the desktop app. Open RaSh and try again.");
      card.setAttribute("role", "status");
      const retry = el("button", "btn", "Retry");
      retry.addEventListener("click", () => {
        if (busy || location.href !== url) return;
        retry.disabled = true;
        if (subject && mode === "page") pageTopic = {subject, url};
        input.value = q;
        submitQuestion();
      });
      card.appendChild(retry);
      answerEl.appendChild(card);
      setMascot(headerMascot, "error");
      scrollToEnd();
      return true;
    }

    // Legacy classifier labels remain UI hints. Only an explicit evidence scope
    // constrains the request; the server decides all other intent, including PDFs.
    const memoryOnly = mode === "memory-only" ||
      /\b(?:my\s+(?:saved\s+)?memor(?:y|ies)|saved\s+memor(?:y|ies)|(?:in|from|search|check)\s+(?:my\s+)?(?:memory|memories|vault))\b/i.test(q) ||
      (/\b(?:saved|uploaded)\b/i.test(q) && /\b(?:files?|pdfs?|documents?|attachments?|pages?|articles?|videos?|records?)\b/i.test(q));
    const contextToken = typeof assistantContextToken === "string" ? assistantContextToken : "";
    const pageScope = mode === "unclear" || (mode === "page" && (!!subject || !contextToken ||
      /\b(?:this|these|current|selected|highlighted)\s+(?:page|article|site|tab|website|screen|text|selection|video)\b|\bon (?:this|the) page\b/i.test(q)));
    if (!memoryOnly && !pageScope) {
      const requestId = ++streamRequestSeq;
      pendingPageRequest = requestId; // the existing cancel message also aborts auto JSON requests
      const turns = recentHistoryForServer().slice();
      if (turns.at(-1)?.role === "user" && turns.at(-1).text?.trim() === q.trim()) turns.pop();
      safeSend({ type: "RASH_QUERY", mode: "auto", question: q, history: turns, contextToken, requestId }, res => {
        if (!current() || pendingPageRequest !== requestId) return;
        pendingPageRequest = null;
        if (res?.ok) acceptContext(res.data);
        if (retryFailure(res)) return;
        if (typeof noteServerResult === "function") noteServerResult(res);
        if (res.data?.status === "no_match") followUpFor = q;
        done(resultToItems(res));
      });
      return;
    }
    assistantContextToken = null; // an explicit page/memory scope cannot inherit a previous file selection
    if (memoryOnly) {
      const requestId = ++streamRequestSeq;
      activeStreamRequestId = requestId;
      const message = { type: "RASH_QUERY", mode: 'memory-only', question: q, history: memoryTurns,
        contextToken: typeof assistantContextToken === "string" ? assistantContextToken : "", requestId: requestId };
      safeSend(
        message,
        (res) => {
          if (!current()) return;
          if (res?.ok) acceptContext(res.data);
          noteServerResult(res);
          if (activeStreamRequestId === requestId) activeStreamRequestId = null;
          removeStreamingAnswer();
          if (retryFailure(res)) return;
          memoryTurns = [...memoryTurns, { role: 'user', text: q }, { role: 'assistant', text: (res.data?.sources || []).map(s => JSON.stringify(s.title)).join(', ') }].slice(-4);
          if (isNotFoundResult(res)) followUpFor = q;
          done(resultToItems(res));
        }
      );
      return;
    }

    // "page" or "unclear": answer only from this page's text. Unclear questions also offer the memory search.
    const opts = mode === "unclear" ? { offer: true, question: q } : null;
    const cardOnly = (answer, label) => done([{
      role: "answer", kind: "answer", title: "", answer: answer, source_url: "", last_updated: "",
      source_label: label, offer_memory: !!opts, question: opts ? q : ""
    }]);

    if (pageNotReadable() || isSensitiveUrl()) {
      cardOnly("I'm sorry, I can't read this page because it looks sensitive. Thank you for understanding.", "This page was not read");
      return;
    }
    const summaryIntent = isSummaryRequest(q);
    const text = scrubSensitive(buildPageText([subject, q].filter(Boolean).join(' '), summaryIntent));
    // A summary needs page text; a fact question is still sent, so the server can answer it from
    // general knowledge when the page has little or nothing to read
    if (!text) { cardOnly("I couldn’t verify that from the available page, files, or saved memories.", "From this page"); return; }

    if (!panelOpen) { busy = false; removeThinking(); return; }
    const requestId = ++streamRequestSeq;
    pendingPageRequest = requestId;
    safeSend(
      { type: "RASH_QUERY", requestId, question: q, mode: "page", page: { title: document.title || "", url: location.href, text, subject, summary: summaryIntent } },
      (res) => {
        if (pendingPageRequest !== requestId) return;
        pendingPageRequest = null;
        if (res?.ok) acceptContext(res.data);
        if (retryFailure(res)) return;
        if (subject && res.data?.source === 'page' && res.data.found) pageTopic = {subject, url};
        noteServerResult(res);
        // A file-intent query can originate from page mode, but background.js deliberately
        // routes it to the local file finder before using the current page. Render that result
        // directly instead of treating the file response as an old-server page response.
        if (res && res.ok && res.kind === "file") {
          done(resultToItems(res));
          return;
        }
        // Only a server that confirms it answered from the page (or, when the page didn't say, from
        // general knowledge) may answer; an old server would search memory
        const d = res && res.data;
        if (res && res.ok && d && !d.error && d.source !== "page") {
          cardOnly("Sorry, I could not answer from this page. Please restart the RaSh server so it has the latest update.", "This page was not answered");
          return;
        }
        done(resultToItems(res, opts));
      }
    );
  }

  // Keep the page's own keyboard shortcuts from firing while typing in the box
  ["keydown", "keyup", "keypress"].forEach((evt) => {
    input.addEventListener(evt, (e) => {
      e.stopPropagation();
      if (evt === "keydown" && e.key === "Enter") submitQuestion();
      if (evt === "keydown" && e.key === "Escape") closePanel();
    });
  });
  goBtn.addEventListener("click", submitQuestion);

  loadHistory();

  // ---------- Pure text extraction from the page DOM ----------
  function extractText() {
    const root = document.querySelector("article") || document.querySelector("main") || document.body;
    let text = (root.innerText || "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return text.slice(0, MAX_CHARS);
  }

  // Login / payment pages must never be auto-saved
  function isSensitivePage() {
    return !!document.querySelector('input[type="password"], input[autocomplete*="cc-number"], input[autocomplete*="current-password"], input[autocomplete*="new-password"]');
  }

  // Left over from the old content-based sensitivity prompt. Nothing sets these now that an
  // automatic capture never asks anything; closeSensitive() is kept because render() calls it.
  let sensitiveEl = null;
  let pendingCapture = null;

  function closeSensitive() {
    pendingCapture = null; // discard anything that was waiting
    if (sensitiveEl) { sensitiveEl.remove(); sensitiveEl = null; }
  }

  // Small, non-blocking note that fades after about 4 seconds. Only called after the server confirmed a save.
  let toastEl = null;
  let toastTimer = null;
  function showToast(text) {
    clearTimeout(toastTimer);
    if (!toastEl) {
      toastEl = el("div", "toast");
      toastEl.setAttribute("role", "status");
      toastEl.setAttribute("aria-live", "polite");
      shadow.appendChild(toastEl);
    }
    toastEl.textContent = text;
    toastEl.classList.add("show");
    toastTimer = setTimeout(() => { if (toastEl) toastEl.classList.remove("show"); }, 4000);
  }

  // ---------- Vault or Normal ----------
  // Saves go to Normal silently unless the user picked Vault (and ticked "Remember my choice") from
  // Options > "Save pages and files to". That is the only place the Vault/Normal question appears.
  const CHOICE_KEY = "rashSaveChoice"; // "vault" or "normal" in chrome.storage.local
  let destEl = null;

  function closeDest() {
    if (destEl) { destEl.remove(); destEl = null; }
  }

  // Opened from Options only. onChoose(vaultBool, remembered) runs once the user has picked.
  // "Remember my choice" starts ticked; unticked, any saved choice is cleared and saves go back to
  // the Normal default.
  function askDestination(onChoose) {
    closeDest();
    destEl = el("div", "consent");
    destEl.setAttribute("role", "dialog");
    destEl.setAttribute("aria-label", "Save destination");
    if (consentEl || sensitiveEl) destEl.style.bottom = "170px"; // do not cover another panel
    destEl.appendChild(el("div", "ctext", "Save pages and files to Vault or Normal?"));
    destEl.appendChild(el("div", "fpath", "Normal is the default. Vault hides records behind a PIN in RaSh; the database and files are not encrypted on disk."));

    const remember = el("input");
    remember.type = "checkbox";
    remember.checked = true;
    remember.id = "rash-remember";
    remember.style.cssText = "flex:none;width:14px;height:14px;min-width:14px;padding:0;margin:0;";
    const rememberLabel = el("label", "fpath", "Remember my choice");
    rememberLabel.setAttribute("for", "rash-remember");
    rememberLabel.style.cursor = "pointer";
    const rememberRow = el("div", "");
    rememberRow.style.cssText = "display:flex;align-items:center;gap:8px;margin-top:10px;";
    rememberRow.appendChild(remember);
    rememberRow.appendChild(rememberLabel);
    destEl.appendChild(rememberRow);

    const row = el("div", "crow");
    row.style.marginTop = "12px";
    const pick = (dest, label, cls) => {
      const b = el("button", cls, label);
      b.addEventListener("click", () => {
        const keep = remember.checked;
        closeDest();
        try {
          if (keep) chrome.storage.local.set({ [CHOICE_KEY]: dest });
          else chrome.storage.local.remove(CHOICE_KEY);
        } catch (e) {}
        onChoose(dest === "vault", keep);
      });
      return b;
    };
    row.appendChild(pick("vault", "Vault", "btn"));
    row.appendChild(pick("normal", "Normal", "btn ghost"));
    destEl.appendChild(row);
    shadow.appendChild(destEl);
  }

  // The remembered choice, or Normal when there is none. Never asks.
  function chooseDestination(onChoose) {
    let settled = false;
    const timer = setTimeout(() => finish(null), 3000);
    function finish(value) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      onChoose(value);
    }
    try {
      chrome.storage.local.get(CHOICE_KEY, r => finish(chrome.runtime.lastError ? null : r?.[CHOICE_KEY] === "vault"));
    } catch (_) {
      finish(null);
    }
  }

  function sendCapture(payload, confirmed, vault, captureKey, attempt = 0) {
    safeSend(
      { type: "RASH_CAPTURE", title: payload.title, content: payload.content, confirmed: confirmed === true, is_sensitive: vault === true },
      (res) => {
        noteServerResult(res);
        if (res && res.ok) {
          if (captureKey) { lastCaptured = captureKey; captureInFlight = ""; }
          showToast("RaSh saved: " + (document.title || location.hostname).trim().slice(0, 60));
          if (nodHref !== location.href && dockReact("nod")) nodHref = location.href; // one small nod, at most once per page
        } else if (res && res.reason === "private") setStatus("Not saved: private site");
        else if (res && res.reason === "off") setStatus("RaSh is OFF");
        else if (attempt < 2) {
          setStatus("RaSh will retry this capture.");
          setTimeout(() => sendCapture(payload, confirmed, vault, captureKey, attempt + 1), 1500 * (attempt + 1));
        } else {
          captureInFlight = "";
          setStatus("Capture could not be saved; RaSh will try again on this page.");
        }
      }
    );
  }

  // Whether the page itself is the kind of place where saving deserves a choice. Only the host
  // and path are checked, never the query string: searching Google for "bank" must not make the
  // results page look like a bank.
  const SENSITIVE_URL = /(login|signin|sign-in|signup|sign-up|account|payment|checkout|bank|wallet|otp|verify|password|auth)/i;
  function isSensitiveUrl() {
    return SENSITIVE_URL.test(location.hostname + location.pathname);
  }

  // Page tracking is opt-in per site. A site rule is deliberately separate from the master
  // RaSh switch so users can keep RaSh enabled without silently tracking every new tab.
  const TRACKING_RULES_KEY = "rashTrackingRulesV1";
  const WIDGET_VISIBLE_KEY = 'rashWidgetVisibleV1';
  let oneTimeTrackingPage = '';
  const trackingRuleCache = new Map();
  function trackingHostKey(host) {
    return String(host || '').toLowerCase().replace(/^www\./, '');
  }
  function trackingRule(host, done) {
    const key = trackingHostKey(host);
    if (trackingRuleCache.has(key)) { done(trackingRuleCache.get(key)); return; }
    try {
      chrome.storage.local.get(TRACKING_RULES_KEY, (r) => {
        const rules = r && r[TRACKING_RULES_KEY];
        // Match a configured domain and its subdomains, never an unrelated parent.
        // Deny takes precedence over allow, including conflicting nested rules.
        const applicable = Object.entries(rules || {})
          .filter(([savedHost]) => key === savedHost || key.endsWith('.' + savedHost))
          .map(([,value]) => value);
        const rule = applicable.includes('never') ? 'never' : applicable.includes('always') ? 'always' : 'ask';
        const result = rule === 'never' ? 'never' : rule === 'always' || oneTimeTrackingPage === location.href ? 'always' : 'ask';
        trackingRuleCache.set(key, result);
        done(result);
      });
    } catch (_) { done("ask"); }
  }

  function saveTrackingRule(host, rule) {
    const key = trackingHostKey(host);
    trackingRuleCache.set(key, rule);
    try {
      chrome.storage.local.get(TRACKING_RULES_KEY, (r) => {
        const rules = { ...(r && r[TRACKING_RULES_KEY] || {}) };
        rules[key] = rule;
        const keys = Object.keys(rules);
        if (keys.length > 100) delete rules[keys[0]];
        chrome.storage.local.set({ [TRACKING_RULES_KEY]: rules });
      });
    } catch (_) {}
  }

  function positionTrackingConsent() {
    if (!consentEl?.classList.contains('tracking-consent')) return;
    consentEl.hidden=false;consentEl.style.right='16px';consentEl.style.left='auto';consentEl.style.bottom='16px';consentEl.style.top='auto';
    if(!panelOpen)return;
    const p=panel.getBoundingClientRect(),c=consentEl.getBoundingClientRect();
    if(p.left>=c.width+28){consentEl.style.right=(window.innerWidth-p.left+12)+'px';return;}
    if(p.top>=c.height+28){consentEl.style.bottom=(window.innerHeight-p.top+12)+'px';return;}
    if(window.innerHeight-p.bottom>=c.height+28){consentEl.style.top=(p.bottom+12)+'px';consentEl.style.bottom='auto';return;}
    // Small viewports defer consent instead of covering the conversation.
    consentEl.hidden=true;setStatus('Close the panel to review page tracking.');
  }

  function showTrackingConsent(onTrack, captureKey) {
    closeConsent();
    pendingCapture = { onTrack, captureKey };
    consentEl = el("div", "consent tracking-consent");
    consentEl.setAttribute("role", "dialog");
    consentEl.setAttribute("aria-label", "Track this page");
    consentEl.appendChild(el("div", "ctext", "Save pages from this site?"));
    consentEl.appendChild(el("div", "fpath", "Only readable text is saved locally. Sensitive pages stay blocked."));
    const row = el("div", "crow");
    const choose = (action, label, rule) => {
      const b = el("button", action === "track" ? "btn" : "btn ghost", label);
      b.type='button';b.setAttribute('aria-label',label);
      b.addEventListener("click", () => {
        const data = pendingCapture;
        pendingCapture = null;
        closeConsent();
        if (!data) return;
        if (rule) saveTrackingRule(location.hostname, rule);
        else if(action==='track')oneTimeTrackingPage=location.href;
        if (action === "track") data.onTrack();
        else { captureInFlight = ""; setStatus("This page was not tracked"); }
      });
      return b;
    };
    row.appendChild(choose("track", "Always track", "always"));
    row.appendChild(choose("skip", "Never track", "never"));
    row.appendChild(choose("track", "Allow this time"));
    consentEl.appendChild(row);
    shadow.appendChild(consentEl);
    const previousFocus=shadow.activeElement;
    consentEl.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();closeConsent();previousFocus?.focus();}});
    positionTrackingConsent();if(!consentEl.hidden)row.querySelector('button')?.focus();
  }

  // ---------- Google Search capture ----------
  // When RaSh is ON and you search on Google, it saves your query + top result titles.
  // This lets you ask "what was I researching about React hooks last Tuesday" and get a real answer.
  function captureGoogleSearch() {
    try {
      const params = new URLSearchParams(location.search);
      const query = params.get("q");
      if (!query || !query.trim()) return false;

      // Extract top result titles and URLs (organic results only, skip ads)
      const results = [];
      const resultEls = document.querySelectorAll("h3");
      for (const el of resultEls) {
        const anchor = el.closest("a");
        const href = anchor ? anchor.href : "";
        // Skip Google's own pages, ads, and empty titles
        if (!href || /google\.com\/(search|aclk|url\?)/i.test(href)) continue;
        const title = el.textContent.trim();
        if (title && title.length > 5) {
          results.push("- " + title + " (" + href.split("?")[0] + ")");
          if (results.length >= 5) break; // top 5 results only
        }
      }

      const content = [
        "Source: " + safeCaptureUrl(location.href),
        "Search Query: " + query.trim(),
        results.length > 0 ? "\nTop results:\n" + results.join("\n") : "",
      ].filter(Boolean).join("\n");

      const key = location.href + "|" + query;
      if (key === lastCaptured || key === captureInFlight) return true;
      captureInFlight = key;

      sendCapture({
        title: "Google Search: " + query.trim() + " (google.com)",
        content: scrubSensitive(content),
        category: "Search",
      }, false, false, key);
      return true;
    } catch (e) {
      return false;
    }
  }

  function isGoogleSearch() {
    return /^(www\.)?google\.(com|co\.in|co\.uk|com\.au)$/.test(location.hostname) &&
      location.pathname === "/search";
  }

  function capture() {
    if (!enabled) return;
    // Email sites are never saved and never asked about
    if (PRIVATE_HOSTS.some((p) => location.hostname === p || location.hostname.endsWith("." + p))) {
      setStatus("Not saved: private site");
      return;
    }
    if (pendingCapture) return; // still waiting for an answer about another page

    if (pageNotReadable() || isSensitiveUrl()) return;
    const url = location.href;
    function track(approvedThisTime = false) {
      const wait = Math.max(0, DWELL_MS - (Date.now() - pageEnteredAt));
      setTimeout(() => {
        if (enabled && location.href === url && !pageNotReadable() && !isSensitiveUrl()) {
          // Recheck a rule that may have been revoked while the dwell timer ran.
          trackingRule(location.hostname, currentRule => {
            if ((currentRule === 'always' || (approvedThisTime && currentRule !== 'never')) && enabled && location.href === url) captureConsentedPage();
          });
        }
      }, wait);
    }
    trackingRule(location.hostname, rule => {
      if (!enabled || location.href !== url || pendingCapture || rule === "never") return;
      if (rule === "always") track();
      else showTrackingConsent(() => track(true), url);
    });
  }

  function captureConsentedPage() {
    // Google Search: save the query + top results instead of the raw page DOM
    if (isGoogleSearch()) {
      captureGoogleSearch();
      return;
    }

    const raw = extractText();
    if (raw.length < MIN_CHARS) { setStatus("Not enough text here"); return; }
    const key = location.href + "|" + raw.length;
    if (key === lastCaptured || key === captureInFlight) return;
    captureInFlight = key;

    // Card numbers and one-time codes are stripped from the text before it ever leaves the page
    const payload = {
      title: scrubSensitive((document.title || location.hostname) + " (" + location.hostname + ")"),
      content: "Source: " + safeCaptureUrl(location.href) + "\n\n" + scrubSensitive(raw)
    };
    sendCapture(payload, false, false, key);
  }

  // ---------- Form consent ----------
  // Form submission opens a prompt without reading field values. Read only after an explicit choice.
  const SECRET_FIELD = /\bpass(word|wd|code)?\b|passwd|card|cc-|ccnum|cvv|cvc|csc|otp|one.?time|verification.?code|\bpin\b|security.?code|expir/i;
  let pendingForm = null; // DOM reference only; no copied values before consent
  let consentEl = null;

  function fieldLabel(f) {
    let label = "";
    try { if (f.labels && f.labels[0]) label = f.labels[0].textContent; } catch (e) {}
    return (label || f.getAttribute("aria-label") || f.placeholder || f.name || f.id || f.type || "Field")
      .replace(/\s+/g, " ").trim().slice(0, 80);
  }

  function isSecretField(f) {
    if (f.type === "password") return true;
    const ac = (f.getAttribute("autocomplete") || "").toLowerCase();
    if (/^cc-|current-password|new-password|one-time-code/.test(ac)) return true;
    if (f.inputMode === "numeric" && f.maxLength >= 3 && f.maxLength <= 4 && /cv|sec/i.test(f.name + f.id)) return true;
    return SECRET_FIELD.test([f.name, f.id, f.placeholder, f.getAttribute("aria-label"), fieldLabel(f)].join(" "));
  }

  function collectForm(form) {
    // A login / sign-up form (any password field) is never offered for saving
    if (form.querySelector('input[type="password"]')) return null;
    const fields = [];
    Array.from(form.elements || []).forEach((f) => {
      const tag = (f.tagName || "").toLowerCase();
      if (tag !== "input" && tag !== "textarea" && tag !== "select") return;
      const type = (f.type || "").toLowerCase();
      if (["hidden", "password", "file", "submit", "button", "reset", "image"].includes(type)) return;
      if ((type === "checkbox" || type === "radio") && !f.checked) return;
      if (isSecretField(f)) return;
      let value = tag === "select"
        ? Array.from(f.selectedOptions || []).map((o) => o.textContent).join(", ")
        : (type === "checkbox" || type === "radio" ? "Yes" : f.value);
      value = scrubSensitive(String(value || "").trim()).slice(0, 500);
      if (!value) return;
      fields.push({ label: fieldLabel(f), value: value, type: type });
    });
    if (fields.length === 0) return null;
    // A lone search box is not a form worth saving
    if (fields.length === 1 && (fields[0].type === "search" || /^(q|query|search|s|keyword|keywords)$/i.test(fields[0].label))) return null;
    if ((form.getAttribute("role") || "").toLowerCase() === "search") return null;
    return fields.map((f) => ({ label: f.label, value: f.value }));
  }

  function closeConsent() {
    pendingCapture = null;
    pendingForm = null; // drop the collected data from memory
    if (consentEl) { consentEl.remove(); consentEl = null; }
  }

  function showConsent(form) {
    closeConsent();
    pendingForm = { form, url: location.href };
    consentEl = el("div", "consent");
    consentEl.setAttribute("role", "dialog");
    consentEl.setAttribute("aria-label", "Save form information");
    consentEl.appendChild(el("div", "ctext", "RaSh noticed you filled a form on " + location.hostname + ". Save this information?"));
    const row = el("div", "crow");
    const choose = (sensitive, label) => {
      const b = el("button", sensitive === "vault" ? "btn" : "btn ghost", label);
      b.addEventListener("click", () => {
        const data = pendingForm;
        closeConsent();
        if (sensitive === null || !data) return; // "Don't save": do nothing at all
        if (!enabled || location.href !== data.url || !data.form.isConnected || isPrivateHost(location.hostname)) return;
        const fields = collectForm(data.form);
        if (!fields) return;
        safeSend({ type: "RASH_SAVE_FORM", fields, is_sensitive: sensitive === "vault" }, (res) => {
          if (res && res.ok) setStatus(sensitive === "vault" ? "Saved to Vault" : "Saved to RaSh");
          else if (res && res.reason === "private") setStatus("Not saved: private site");
          else setStatus("Could not save the form");
        });
      });
      return b;
    };
    row.appendChild(choose("vault", "Save to Vault"));
    row.appendChild(choose("normal", "Save normally"));
    row.appendChild(choose(null, "Don't save"));
    consentEl.appendChild(row);
    shadow.appendChild(consentEl);
  }

  // Ask before reading values. Navigation or a cleared form intentionally loses this opportunity.
  document.addEventListener("submit", (e) => {
    if (!enabled || isPrivateHost(location.hostname)) return;
    const form = e.target;
    if (!form || form.tagName !== "FORM") return;
    try {
      showConsent(form);
    } catch (err) {}
  }, true);

  // ---------- Smart form autofill ----------
  // Detects a form's fields, matches them against the user's own saved profile (a flat local
  // file, never rash.db), and offers to fill it - only while RaSh is ON, never on a private or
  // sign-in/payment-looking page, and never into a password, OTP, card or CVV field.
  const AUTOFILL_DOB_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec",
    "january", "february", "march", "april", "june", "july", "august", "september", "october", "november", "december"];

  // Pure, DOM-independent field classification: given the field's combined text (name, id,
  // placeholder, aria-label, associated <label>) plus its type/autocomplete, decide what it is.
  // Kept free of any DOM access so it can be tested directly against plain strings.
  const AUTOFILL_CATEGORIES = [
    ["firstName", /\bfirst[\s_-]?name\b|\bfname\b|\bgiven[\s_-]?name\b/i],
    ["lastName", /\blast[\s_-]?name\b|\blname\b|\bsurname\b|\bfamily[\s_-]?name\b/i],
    ["email", /\be-?mail\b/i],
    ["phone", /\bphone\b|\bmobile\b|\bcell\b|\bcontact[\s_-]?(no|number)\b|\btel(ephone)?\b/i],
    ["pincode", /\bpin[\s_-]?code\b|\bpincode\b/i],
    ["zip", /\bzip(code)?\b|\bpostal[\s_-]?code\b/i],
    ["street", /\bstreet\b|\baddress(\s*line\s*1?)?\b|\baddr(1)?\b/i],
    ["city", /\bcity\b|\btown\b/i],
    ["state", /\bstate\b|\bprovince\b/i],
    ["college", /\bcollege\b|\buniversity\b/i],
    ["gender", /\bgender\b|\bsex\b/i],
    ["day", /\bd[.\s_-]?o[.\s_-]?b[.\s_-]?day\b|\bbirth[\s_-]?day\b|\bday\b|\bdd\b/i],
    ["month", /\bd[.\s_-]?o[.\s_-]?b[.\s_-]?month\b|\bbirth[\s_-]?month\b|\bmonth\b|\bmm\b/i],
    ["year", /\bd[.\s_-]?o[.\s_-]?b[.\s_-]?year\b|\bbirth[\s_-]?year\b|\byear\b|\byyyy\b|\byy\b/i],
  ];

  function classifyAutofillField(signal, type, autocomplete) {
    const ac = (autocomplete || "").toLowerCase();
    if (type === "email" || ac === "email") return "email";
    if (type === "tel" || ac === "tel") return "phone";
    for (const [category, re] of AUTOFILL_CATEGORIES) {
      if (re.test(signal)) return category;
    }
    return null;
  }

  // Never autofilled, full stop - reuses the same password/card/CVV/OTP pattern already trusted
  // elsewhere in this file, plus a login PIN. "PIN Code"/"Pincode" is deliberately NOT caught here
  // (it is a real, requested profile field, an Indian postal code, not a security PIN) - only a
  // bare "PIN" with no "code"/"postal" nearby is treated as a login PIN.
  function isNeverAutofillField(signal, type, autocomplete) {
    if (type === "password") return true;
    const ac = (autocomplete || "").toLowerCase();
    if (/^cc-/.test(ac) || ac === "current-password" || ac === "new-password" || ac === "one-time-code") return true;
    if (SECRET_FIELD.test(signal)) {
      // SECRET_FIELD's bare \bpin\b would also catch a legitimate "PIN Code" field - let that
      // one through unless it's clearly a login PIN with nothing postal/code-like alongside it.
      const isBarePinOnly = /\bpin\b/i.test(signal) && !/\bpin[\s_-]?code\b|\bpincode\b|\bpostal\b/i.test(signal);
      const matchesSomethingElseToo = /\bpass(word|wd|code)?\b|passwd|card|cc-|ccnum|cvv|cvc|csc|otp|one.?time|verification.?code|security.?code|\bexpir/i.test(signal);
      if (matchesSomethingElseToo || isBarePinOnly) return true;
      return false; // only matched because of the bare-pin part, and it's actually a postal code
    }
    return false;
  }

  function autofillFieldSignal(f) {
    return [f.name, f.id, f.placeholder, f.getAttribute && f.getAttribute("aria-label"), fieldLabel(f)]
      .filter(Boolean).join(" ").toLowerCase();
  }

  // A <select> with no name/id/label of its own, sitting in a row of similar anonymous selects
  // under one "Date of Birth" heading - very common on Indian forms. Guessed from its own options,
  // only ever used as a fallback when name/id/label matching found nothing for that field.
  function guessDobSelectFromOptions(select) {
    const options = Array.from(select.options || []).map((o) => (o.value || o.textContent || "").trim().toLowerCase()).filter(Boolean);
    if (options.length < 3) return null;
    const numeric = options.map(Number).filter((n) => !isNaN(n));
    if (numeric.length >= options.length - 1) {
      if (numeric.every((n) => n >= 1 && n <= 31) && Math.max(...numeric) > 12) return "day";
      if (numeric.every((n) => n >= 1 && n <= 12)) return "month";
      if (numeric.every((n) => n >= 1900 && n <= 2100)) return "year";
    }
    if (options.some((o) => AUTOFILL_DOB_MONTHS.includes(o))) return "month";
    return null;
  }

  function isVisible(el) {
    return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  }

  // Sets a value the way a real user typing would, so frameworks (React, Vue, ...) that hook the
  // native property setter still notice the change - a plain "el.value = x" is often invisible to
  // them, leaving the on-screen text right but the form's real state empty on submit.
  function setAutofillValue(f, value) {
    const tag = (f.tagName || "").toLowerCase();
    if (tag === "select") {
      const proto = Object.getPrototypeOf(f);
      const setter = Object.getOwnPropertyDescriptor(proto, "value") || Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
      if (setter && setter.set) setter.set.call(f, value); else f.value = value;
    } else {
      const proto = Object.getPrototypeOf(f);
      const setter = Object.getOwnPropertyDescriptor(proto, "value") || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
      if (setter && setter.set) setter.set.call(f, value); else f.value = value;
    }
    f.dispatchEvent(new Event("input", { bubbles: true }));
    f.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // A <select> for gender: match the option whose value/text is closest to "male"/"female"/"other"
  function fillGenderSelect(select, gender) {
    const target = String(gender || "").toLowerCase();
    if (!target) return false;
    const option = Array.from(select.options || []).find((o) => {
      const t = (o.value + " " + o.textContent).toLowerCase();
      if (target === "male") return /\bmale\b/.test(t) && !/female/.test(t) || /^m$/.test(t.trim());
      if (target === "female") return /\bfemale\b/.test(t) || /^f$/.test(t.trim());
      return /\bother\b|\bprefer|\bnon-binary\b/.test(t);
    });
    if (!option) return false;
    setAutofillValue(select, option.value);
    return true;
  }

  // A group of radio buttons named e.g. "gender": check the one matching the target value
  function fillGenderRadios(radios, gender) {
    const target = String(gender || "").toLowerCase();
    if (!target) return false;
    const match = radios.find((r) => {
      const t = (r.value + " " + autofillFieldSignal(r)).toLowerCase();
      if (target === "male") return /\bmale\b/.test(t) && !/female/.test(t) || /^m$/.test((r.value || "").trim());
      if (target === "female") return /\bfemale\b/.test(t) || /^f$/.test((r.value || "").trim());
      return /\bother\b|\bprefer|\bnon-binary\b/.test(t);
    });
    if (!match) return false;
    match.checked = true;
    match.dispatchEvent(new Event("input", { bubbles: true }));
    match.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }

  // Scans one form, returns [{ field, category, value }] for every field RaSh can confidently
  // and safely fill - already excluding anything secret, and already excluding a category the
  // profile has nothing to offer for.
  function planFormAutofill(form, profile) {
    const plan = [];
    const claimed = new Set(); // one field per category per form, first match wins
    const genderRadiosByName = new Map();

    const elements = Array.from(form.elements || []).filter((f) => {
      const tag = (f.tagName || "").toLowerCase();
      return (tag === "input" || tag === "select" || tag === "textarea") && !f.disabled && !f.readOnly && isVisible(f);
    });

    // Radios are grouped by name first, since a group is one logical field, not many
    elements.forEach((f) => {
      if ((f.type || "").toLowerCase() === "radio" && f.name) {
        if (!genderRadiosByName.has(f.name)) genderRadiosByName.set(f.name, []);
        genderRadiosByName.get(f.name).push(f);
      }
    });

    for (const f of elements) {
      const type = (f.type || "").toLowerCase();
      if (["hidden", "submit", "button", "reset", "image", "file", "checkbox"].includes(type)) continue;

      const signal = autofillFieldSignal(f);
      const autocomplete = f.getAttribute("autocomplete") || "";
      if (isNeverAutofillField(signal, type, autocomplete)) continue;

      if (type === "radio") {
        if (!/\bgender\b|\bsex\b/i.test(f.name + " " + signal)) continue;
        if (claimed.has("gender")) continue;
        const group = genderRadiosByName.get(f.name) || [f];
        if (!profile.gender || group.some((radio) => radio.checked)) continue;
        claimed.add("gender");
        plan.push({ field: null, category: "gender", value: profile.gender, fillGroup: group });
        continue;
      }

      let category = classifyAutofillField(signal, type, autocomplete);
      if (!category && (f.tagName || "").toLowerCase() === "select") {
        category = guessDobSelectFromOptions(f);
      }
      if (!category || claimed.has(category) || String(f.value || '').trim()) continue;

      const value = profile[category];
      if (!value) continue; // nothing saved for this category - don't offer it
      if (category === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value).trim())) continue;
      if (category === "phone" && (typeof value !== "string" || !/^\+?[\d ()-]+$/.test(value)
          || !/^\d{7,15}$/.test(value.replace(/\D/g, "")))) continue;

      claimed.add(category);
      plan.push({ field: f, category, value });
    }

    return plan;
  }

  function applyAutofillPlan(plan) {
    let filled = 0;
    for (const item of plan) {
      try {
        if (item.category === "gender" && item.fillGroup) {
          if (!item.fillGroup.some((radio) => radio.checked) && fillGenderRadios(item.fillGroup, item.value)) filled++;
          continue;
        }
        if (String(item.field.value || '').trim()) continue;
        if ((item.field.tagName || "").toLowerCase() === "select" && item.category === "gender") {
          if (fillGenderSelect(item.field, item.value)) filled++;
          continue;
        }
        setAutofillValue(item.field, item.value);
        filled++;
      } catch (e) {}
    }
    return filled;
  }

  const autofillBannerByForm = new WeakMap();
  const autofillDismissedForms = new WeakSet();

  function showAutofillBanner(form, plan) {
    if (autofillDismissedForms.has(form) || autofillBannerByForm.has(form)) return;

    const host = document.createElement("div");
    host.style.cssText = "all:initial;display:block;margin-bottom:10px;";
    const bannerShadow = host.attachShadow({ mode: "closed" });
    bannerShadow.innerHTML = `
      <style>
        :host { all: initial; }
${THEME_CSS}
        * { box-sizing: border-box; }
        .bar {
          display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
          font-family: ${FONT_STACK};
          font-size: 13px; color: var(--rs-text); padding: 10px 14px; border-radius: 12px;
          background: var(--rs-bg); box-shadow: var(--rs-tab-shadow), inset 0 0 0 1.5px var(--rs-tab-ring);
        }
        .msg { flex: 1; min-width: 160px; }
        button {
          all: unset; cursor: pointer; padding: 6px 12px; border-radius: 10px; font-size: 12px; font-weight: 600;
          font-family: inherit;
        }
        button:focus-visible { outline: 2px solid var(--rs-accent); outline-offset: 2px; }
        .fill { background: var(--rs-accent); color: var(--rs-on-accent); }
        .dismiss { color: var(--rs-text); box-shadow: inset 0 0 0 1px var(--rs-line); }
        .dismiss:hover { background: var(--rs-surface2); }
      </style>
      <div class="bar" role="dialog" aria-label="RaSh autofill">
        <span class="msg">RaSh can fill ${plan.length} field${plan.length === 1 ? "" : "s"} — Autofill?</span>
        <button class="fill">Fill</button>
        <button class="dismiss">Dismiss</button>
      </div>
    `;

    bannerShadow.querySelector(".fill").addEventListener("click", async (event) => {
      if (!event.isTrusted) return;
      if ((await privacySettings()).autofillEnabled !== true) return;
      if (!enabled || isPrivateHost(location.hostname) || isSensitiveUrl() || form.querySelector('input[type="password"]')) return;
      const current = plan.filter(item => {
        const fields = item.fillGroup || [item.field];
        return fields.every(f => f.form === form && !f.disabled && !f.readOnly && isVisible(f)
          && !isNeverAutofillField(autofillFieldSignal(f), f.type, f.getAttribute('autocomplete')));
      });
      const filled = applyAutofillPlan(current);
      bannerShadow.querySelector(".msg").textContent = filled > 0 ? `Filled ${filled} field${filled === 1 ? "" : "s"}.` : "Could not fill those fields.";
      bannerShadow.querySelector(".fill").remove();
      bannerShadow.querySelector(".dismiss").textContent = "Close";
      setTimeout(() => { host.remove(); autofillBannerByForm.delete(form); }, 2000);
    });
    bannerShadow.querySelector(".dismiss").addEventListener("click", () => {
      autofillDismissedForms.add(form);
      host.remove();
      autofillBannerByForm.delete(form);
    });

    try {
      form.parentNode.insertBefore(host, form);
      autofillBannerByForm.set(form, host);
    } catch (e) {}
  }

  function scanFormsForAutofill(profile) {
    if (!enabled || isPrivateHost(location.hostname) || isSensitiveUrl()) return;
    document.querySelectorAll("form").forEach((form) => {
      if (autofillDismissedForms.has(form) || autofillBannerByForm.has(form)) return;
      // A login/sign-up form (any password field) is never offered autofill either
      if (form.querySelector('input[type="password"]')) return;
      let plan;
      try { plan = planFormAutofill(form, profile); } catch (e) { return; }
      if (plan.length > 0) showAutofillBanner(form, plan);
    });
  }

  async function startAutofillWhenReady() {
    if ((await privacySettings()).autofillEnabled !== true) return;
    safeSend({ type: "RASH_AUTOFILL_PROFILE" }, (res) => {
      if (!res || !res.ok || !res.data) return;
      const profile = res.data;
      scanFormsForAutofill(profile);
      // Forms in a single-page app can appear well after the initial load
      let rescans = 0;
      const rescanTimer = setInterval(() => {
        if (!enabled || ++rescans > 20) { clearInterval(rescanTimer); return; }
        scanFormsForAutofill(profile);
      }, 3000);
    });
  }

  // enabled is still its initial false here (the real state arrives asynchronously via
  // RASH_GET_STATE below); the check that matters lives inside scanFormsForAutofill itself,
  // both on this first call and on every periodic rescan, so this works correctly whether RaSh
  // was already ON when the page loaded or gets turned on a few seconds later.
  setTimeout(startAutofillWhenReady, 1500);

  // ---------- Smart profile learning ----------
  // The mirror image of autofill: when the user fills a normal form and submits it, offer an
  // explicit choice before any value is stored. Password, payment, banking and private pages
  // are excluded before this function can run.
  const AUTOFILL_LOW_CONFIDENCE_VALUES = new Set(["test", "asdf", "xxxx", "123"]);
  const capturedFormsForLearning = new WeakSet();

  function showAutofillSaveConsent(learned) {
    closeConsent();
    const fields = learned.slice(0, 20).map((item) => ({ label: item.field, value: item.value }));
    consentEl = el("div", "consent");
    consentEl.setAttribute("role", "dialog");
    consentEl.setAttribute("aria-label", "Save autofill information");
    consentEl.appendChild(el("div", "ctext", "Save these details for future autofill?"));
    consentEl.appendChild(el("div", "fpath", fields.map((f) => f.label + ": " + f.value).join(" · ").slice(0, 260)));
    const row = el("div", "crow");
    const finish = (mode) => {
      const data = fields.slice();
      closeConsent();
      if (mode === "none") return;
      if (mode === "vault") {
        safeSend({ type: "RASH_SAVE_FORM", fields: data, is_sensitive: true }, (res) => {
          setStatus(res && res.ok ? "Saved to Vault" : "Could not save to Vault");
        });
        return;
      }
      let remaining = data.length;
      data.forEach((item) => safeSend({ type: "RASH_AUTOFILL_LEARN", field: item.label, value: item.value }, (res) => {
        if (--remaining === 0) setStatus("Saved for future autofill");
      }));
    };
    const add = (label, cls, mode) => { const b = el("button", cls, label); b.addEventListener("click", () => finish(mode)); return b; };
    row.appendChild(add("Save for autofill", "btn", "profile"));
    row.appendChild(add("Save to Vault", "btn ghost", "vault"));
    row.appendChild(add("Don’t save", "btn ghost", "none"));
    consentEl.appendChild(row);
    shadow.appendChild(consentEl);
  }

  function captureFormForLearning(form) {
    if (!enabled || isPrivateHost(location.hostname) || isSensitiveUrl()) return;
    if (capturedFormsForLearning.has(form)) return;
    if (form.querySelector('input[type="password"]')) return; // login/sign-up form - never read
    capturedFormsForLearning.add(form);

    let elements;
    try {
      elements = Array.from(form.elements || []).filter((f) => {
        const tag = (f.tagName || "").toLowerCase();
        return (tag === "input" || tag === "select" || tag === "textarea") && !f.disabled && isVisible(f);
      });
    } catch (e) { return; }

    const claimed = new Set(); // same one-field-per-category rule as autofill, in reverse
    const genderRadiosByName = new Map();
    elements.forEach((f) => {
      if ((f.type || "").toLowerCase() === "radio" && f.name) {
        if (!genderRadiosByName.has(f.name)) genderRadiosByName.set(f.name, []);
        genderRadiosByName.get(f.name).push(f);
      }
    });

    const learned = [];
    for (const f of elements) {
      const type = (f.type || "").toLowerCase();
      if (["hidden", "submit", "button", "reset", "image", "file", "checkbox"].includes(type)) continue;

      const signal = autofillFieldSignal(f);
      const autocomplete = f.getAttribute("autocomplete") || "";
      if (isNeverAutofillField(signal, type, autocomplete)) continue;

      if (type === "radio") {
        if (!/\bgender\b|\bsex\b/i.test(f.name + " " + signal) || claimed.has("gender")) continue;
        const group = genderRadiosByName.get(f.name) || [f];
        const checked = group.find((r) => r.checked);
        if (!checked) continue;
        const t = (checked.value + " " + autofillFieldSignal(checked)).toLowerCase();
        const value = /\bmale\b/.test(t) && !/female/.test(t) ? "male" : /\bfemale\b/.test(t) ? "female" : /\bother\b|non-binary/.test(t) ? "other" : "";
        if (!value) continue;
        claimed.add("gender");
        learned.push({ field: "gender", value });
        continue;
      }

      let category = classifyAutofillField(signal, type, autocomplete);
      if (!category && (f.tagName || "").toLowerCase() === "select") category = guessDobSelectFromOptions(f);
      if (!category || claimed.has(category)) continue;

      let value = (f.value || "").trim();
      if (scrubSensitive(value) !== value) continue;
      if (category === "gender" && (f.tagName || "").toLowerCase() === "select") {
        const t = value.toLowerCase();
        value = /\bmale\b/.test(t) && !/female/.test(t) ? "male" : /\bfemale\b/.test(t) ? "female" : /\bother\b|non-binary/.test(t) ? "other" : "";
      }
      if (value.length < 2 || AUTOFILL_LOW_CONFIDENCE_VALUES.has(value.toLowerCase())) continue;

      claimed.add(category);
      learned.push({ field: category, value });
    }

    if (learned.length > 0) showAutofillSaveConsent(learned);
  }

  document.addEventListener("submit", (e) => {
    if (e.target && e.target.tagName === "FORM") {
      // Autofill learning is disabled: it previously read values before consent.
    }
  }, true);

  // Do not inspect forms during navigation. Reading a form just because a tab is closing is
  // surprising and made the old silent-learning path possible.

  // ---------- Wiring ----------
  toggleBtn.addEventListener("click", () => {
    openWidget();
    scheduleClose(2500);
    setEnabledLocally(!enabled, () => {
      if (enabled) capture();
      else setStatus("RaSh is OFF");
    });
  });

  // Keep every tab's widget in sync when the switch or the shared conversation changes anywhere
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes.rashEnabled) {
        const at = (changes.rashEnabledAt && changes.rashEnabledAt.newValue) || 0;
        if (at >= lastEnabledChangeAt) {
          lastEnabledChangeAt = at;
          stateKnown = true;
          enabled = changes.rashEnabled.newValue === true;
          render();
        } // else: a delayed echo of an older change this tab has already moved past — ignore it
      }
      if (changes[TRACKING_RULES_KEY]) {
        trackingRuleCache.clear();
        oneTimeTrackingPage = '';
        if (pendingCapture) closeConsent();
      }
      if (changes[WIDGET_VISIBLE_KEY]) {
        host.style.display = changes[WIDGET_VISIBLE_KEY].newValue === false ? 'none' : '';
      }
      if (changes[CHAT_KEY]) {
        const list = changes[CHAT_KEY].newValue;
        if (!Array.isArray(list) || list.length === 0) resetConversationContext();
        renderHistory(list);
      }
      if (changes[CHARACTER_KEY]) applyCharacterAnimated(changes[CHARACTER_KEY].newValue);
      if (SpeechRecognitionCtor && changes[WAKE_ENABLED_KEY]) {
        const on = changes[WAKE_ENABLED_KEY].newValue === true;
        setWakeToggleUI(on);
        if (on) beginWakeListening();
        else stopWakeRecognizer();
      }
    });
  } catch (e) {}

  safeSend({ type: "RASH_GET_STATE" }, (res) => {
    stateKnown = true;
    enabled = !!(res && res.enabled);
    render();
    // If already ON, capture this page shortly after it loads
    if (enabled) capture();
  });

  // Single-page apps change the address without reloading: capture the new page too (only while ON)
  let lastHref = location.href;
  setInterval(() => {
    if (location.href === lastHref) return;
    lastHref = location.href;
    pageTopic = null;
    if (busy && panelOpen) closePanel();
    if (pendingCapture) closeConsent();
    pageEnteredAt = Date.now();
    captureInFlight = "";
    if (enabled) setTimeout(capture, 2500); // capture() checks the switch again before saving
  }, 1000);

  render();
  document.documentElement.appendChild(host);
  // Visibility does not affect capture permissions. Chrome options remains reachable if hidden.
  try {
    chrome.storage.local.get(WIDGET_VISIBLE_KEY, values => {
      host.style.display = values?.[WIDGET_VISIBLE_KEY] === false ? 'none' : '';
    });
  } catch (_) {}

  // Login pages and single-page apps often rebuild the DOM; put the widget back if it gets removed
  let reattachTimer = null;
  new MutationObserver(() => {
    if (host.isConnected) return;
    clearTimeout(reattachTimer);
    reattachTimer = setTimeout(() => {
      if (!host.isConnected && document.documentElement) document.documentElement.appendChild(host);
    }, 200);
  }).observe(document.documentElement, { childList: true });

  // Peek out briefly when the page loads so you know it's there
  openWidget();
  scheduleClose(2500);
})();
