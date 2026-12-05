/* Sur-Sagar (Free Radio App) - app.js (Version 6)
   v6: name fully changed from "Raja Radio"; automatic update check (version.json) clears any old
       cached copy on the phone/PC so the old name cannot reappear. Saved favourites and volume are kept. */

const APP_NAME = "Sur-Sagar";
const APP_VERSION = "6";

let deferredInstallPrompt = null;
window.addEventListener("beforeinstallprompt", e => {
  e.preventDefault();
  deferredInstallPrompt = e;
  const b = document.getElementById("installBtn");
  if (b) { b.hidden = false; b.classList.add("pulse"); b.textContent = "＋ Install app"; }
});

const API_SERVERS = [
  "https://de1.api.radio-browser.info", "https://de2.api.radio-browser.info",
  "https://fi1.api.radio-browser.info", "https://nl1.api.radio-browser.info",
  "https://at1.api.radio-browser.info", "https://all.api.radio-browser.info"
];
const HLS_JS_URL = "https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js";
const FM_BRANDS = ["Big FM", "92.7", "Mirchi", "Fever", "Red FM", "Radio City", "Radio One", "Ishq",
  "Friends FM", "Vividh Bharati", "AIR FM Rainbow", "FM Gold", "Aamar FM", "Radio Nasha", "City 91"];

const $ = id => document.getElementById(id);
const audio = $("audio"), listEl = $("stationList"), listInfo = $("listInfo");
const titleEl = $("nowTitle"), subtitleEl = $("nowSubtitle"), stateEl = $("playState");
const messageEl = $("playerMessage"), playBtn = $("playBtn"), favCurrent = $("favCurrent");
const searchInput = $("searchInput"), installBtn = $("installBtn");

let language = "Popular", stations = [], searchResults = [], stationMap = new Map(), currentStation = null;
let sleepHandle = null, searchTimer = null, searchToken = 0, loadToken = 0, playToken = 0;
let hls = null, hlsLoader = null, connecting = false;

/* Storage keys intentionally unchanged so favourites and volume saved under the old name are kept */
let apiBase = localStorage.getItem("raja-radio-api") || null;
const favorites = new Set(JSON.parse(localStorage.getItem("raja-radio-favorites") || "[]"));
const cachedFavorites = JSON.parse(localStorage.getItem("raja-radio-favorite-stations") || "{}");

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clean = s => (s || "").trim() || "Unknown station";
const stationId = s => s.stationuuid || s.url_resolved || s.url;
const isFav = s => favorites.has(stationId(s));
function saveFavorites() {
  localStorage.setItem("raja-radio-favorites", JSON.stringify([...favorites]));
  localStorage.setItem("raja-radio-favorite-stations", JSON.stringify(cachedFavorites));
}
function setMsg(state, msg) { if (state) stateEl.textContent = state; if (msg !== undefined) messageEl.textContent = msg; }

/* ---------------- Station directory with mirror fallback ---------------- */
async function api(path, timeoutMs = 9000) {
  const others = API_SERVERS.filter(s => s !== apiBase).sort(() => Math.random() - 0.5);
  const order = apiBase ? [apiBase, ...others] : others;
  let lastErr = null;
  for (const base of order) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${base}/json${path}`, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      apiBase = base; localStorage.setItem("raja-radio-api", base);
      return data;
    } catch (e) { lastErr = e; } finally { clearTimeout(timer); }
  }
  throw new Error(lastErr && lastErr.name === "AbortError" ? "Directory timed out" : (lastErr?.message || "Directory unavailable"));
}
const q = obj => new URLSearchParams({ hidebroken: "true", order: "clickcount", reverse: "true", ...obj }).toString();
function dedupe(list) {
  const seen = new Set(), out = [];
  for (const s of list) {
    if (!s || !(s.url_resolved || s.url)) continue;
    const key = s.stationuuid || (s.url_resolved || s.url);
    if (seen.has(key)) continue; seen.add(key); out.push(s);
  }
  return out;
}
const byPopularity = (a, b) => (Number(b.clickcount) || 0) - (Number(a.clickcount) || 0) || (Number(b.votes) || 0) - (Number(a.votes) || 0);
async function multiSearch(paths) {
  const results = await Promise.allSettled(paths.map(p => api(p)));
  const ok = results.filter(r => r.status === "fulfilled").flatMap(r => r.value);
  if (!ok.length && results.every(r => r.status === "rejected")) throw results[0].reason;
  return dedupe(ok).sort(byPopularity);
}

async function loadStations() {
  const token = ++loadToken;
  searchResults = [];
  if (language === "Favourites") { renderStations(); return; }
  listEl.innerHTML = '<div class="loading"><span class="spinner"></span> Finding stations…</div>';
  listInfo.textContent = "";
  try {
    let data;
    if (language === "Popular") {
      data = await multiSearch(FM_BRANDS.map(n => `/stations/search?${q({ name: n, countrycode: "IN", limit: "30" })}`));
    } else if (language === "Kolkata") {
      data = await multiSearch([
        `/stations/search?${q({ state: "West Bengal", countrycode: "IN", limit: "100" })}`,
        `/stations/search?${q({ state: "Kolkata", countrycode: "IN", limit: "100" })}`,
        `/stations/search?${q({ name: "Kolkata", limit: "60" })}`,
        `/stations/search?${q({ tag: "kolkata", limit: "60" })}`
      ]);
    } else {
      data = await multiSearch([`/stations/search?${q({ language: language.toLowerCase(), limit: "150" })}`]);
    }
    if (token !== loadToken) return;
    stations = data; renderStations();
    if (searchInput.value.trim().length >= 2) runDirectorySearch();
  } catch (err) {
    if (token !== loadToken) return;
    stations = [];
    listEl.innerHTML = `<div class="empty">Could not load stations right now.<br>Check your internet connection and tap Refresh.<br><small>${esc(err.message)}</small></div>`;
  }
}

function scheduleDirectorySearch() {
  clearTimeout(searchTimer); renderStations();
  if (searchInput.value.trim().length >= 2) searchTimer = setTimeout(runDirectorySearch, 450);
  else { searchResults = []; renderStations(); }
}
async function runDirectorySearch() {
  const term = searchInput.value.trim();
  if (term.length < 2) return;
  const token = ++searchToken;
  listInfo.innerHTML = '<span class="spinner"></span> Searching all stations…';
  try {
    const paths = [`/stations/search?${q({ name: term, limit: "60" })}`];
    if (/^\d{2,3}([.,]\d)?$/.test(term)) paths.push(`/stations/search?${q({ name: term.replace(",", "."), countrycode: "IN", limit: "60" })}`);
    const data = await multiSearch(paths);
    if (token !== searchToken) return;
    searchResults = data.sort((a, b) => (b.countrycode === "IN") - (a.countrycode === "IN") || byPopularity(a, b));
  } catch (e) { if (token !== searchToken) return; searchResults = []; }
  renderStations();
}

/* ---------------- Rendering ---------------- */
const matches = (s, query) => `${s.name || ""} ${s.country || ""} ${s.state || ""} ${s.tags || ""} ${s.language || ""}`.toLowerCase().includes(query);
function renderStations() {
  const query = searchInput.value.toLowerCase().trim();
  const base = language === "Favourites" ? [...favorites].map(id => cachedFavorites[id]).filter(Boolean) : stations;
  let items = query ? base.filter(s => matches(s, query)) : base;
  if (query && language !== "Favourites") items = dedupe([...items, ...searchResults]);
  items = items.slice(0, 150);
  stationMap = new Map(items.map(s => [stationId(s), s]));
  if (currentStation) stationMap.set(stationId(currentStation), currentStation);

  if (language === "Favourites") listInfo.textContent = items.length ? `${items.length} saved station(s)` : "";
  else if (query) listInfo.textContent = items.length ? `${items.length} station(s) found for “${searchInput.value.trim()}”` : listInfo.textContent;
  else listInfo.textContent = items.length ? `${items.length} station(s) · tap ▶ to play` : "";

  if (!items.length) {
    listEl.innerHTML = `<div class="empty">${language === "Favourites" ? "No saved stations yet. Tap ♡ beside a station to save it." : (query ? "No stations found yet. Try another spelling, e.g. Mirchi, 98.3, Fever." : "No stations found. Tap Refresh.")}</div>`;
    return;
  }
  const curId = currentStation && stationId(currentStation);
  listEl.innerHTML = items.map(s => {
    const id = stationId(s), current = curId === id;
    const logo = s.favicon && /^https:\/\//i.test(s.favicon) ? `<img src="${esc(s.favicon)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : "";
    const meta = [s.state, s.country].filter(Boolean).join(" · ") || s.language || "Internet radio";
    const quality = [s.codec, s.bitrate ? `${s.bitrate} kbps` : ""].filter(Boolean).join(" ");
    const icon = current && !audio.paused ? "Ⅱ" : (current && connecting ? "…" : "▶");
    return `<article class="station-row ${current ? "is-current" : ""}" data-play="${esc(id)}" tabindex="0">
      <div class="station-logo"><span>♫</span>${logo}</div>
      <div class="station-info"><h3>${esc(clean(s.name))}</h3><p>${esc(meta)}${quality ? " · " + esc(quality) : ""}</p></div>
      <div class="station-actions">
        <button type="button" class="small-heart ${isFav(s) ? "saved" : ""}" data-fav="${esc(id)}" aria-label="Toggle favourite">${isFav(s) ? "♥" : "♡"}</button>
        <button type="button" class="station-play ${current ? "current" : ""}" data-play="${esc(id)}" aria-label="Play ${esc(clean(s.name))}">${icon}</button>
      </div></article>`;
  }).join("");
}
listEl.addEventListener("click", e => {
  const favBtn = e.target.closest("[data-fav]");
  if (favBtn) { e.stopPropagation(); const s = stationMap.get(favBtn.dataset.fav); if (s) toggleFavorite(s); return; }
  const row = e.target.closest("[data-play]"); if (!row) return;
  const s = stationMap.get(row.dataset.play); if (!s) return;
  if (currentStation && stationId(currentStation) === stationId(s) && !audio.paused) { audio.pause(); return; }
  playStation(s);
});
listEl.addEventListener("keydown", e => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches(".station-row")) { e.preventDefault(); e.target.click(); }
});
function toggleFavorite(s) {
  const id = stationId(s);
  if (favorites.has(id)) { favorites.delete(id); delete cachedFavorites[id]; } else { favorites.add(id); cachedFavorites[id] = s; }
  saveFavorites(); updateCurrentFavorite(); renderStations();
}
function updateCurrentFavorite() {
  const fav = currentStation && isFav(currentStation);
  favCurrent.textContent = fav ? "♥" : "♡"; favCurrent.style.color = fav ? "#ff8ca8" : "#b9a5ff";
}

/* ---------------- Playback (multi-URL + HLS) ---------------- */
function loadHls() {
  if (window.Hls) return Promise.resolve(window.Hls);
  if (!hlsLoader) hlsLoader = new Promise(resolve => {
    const sc = document.createElement("script"); sc.src = HLS_JS_URL; sc.async = true;
    sc.onload = () => resolve(window.Hls || null); sc.onerror = () => { hlsLoader = null; resolve(null); };
    document.head.appendChild(sc);
  });
  return hlsLoader;
}
function destroyHls() { if (hls) { try { hls.destroy(); } catch (e) {} hls = null; } }
function resetAudio() { destroyHls(); audio.pause(); audio.removeAttribute("src"); audio.load(); }
function candidateUrls(s) {
  const out = [];
  for (const u of [s.url_resolved, s.url].filter(Boolean).map(x => x.trim())) {
    if (location.protocol === "https:" && /^http:\/\//i.test(u)) out.push("https://" + u.slice(7));
    out.push(u);
  }
  return [...new Set(out)];
}
const isHlsUrl = (s, u) => /\.m3u8(\?|$)/i.test(u) || (String(s.hls) === "1" && !/\.(mp3|aac|ogg)(\?|$)/i.test(u));
function tryPlay(url, useHls) {
  return new Promise(async (resolve, reject) => {
    let done = false;
    const finish = (ok, err) => {
      if (done) return; done = true;
      audio.removeEventListener("playing", onOk); audio.removeEventListener("error", onErr);
      clearTimeout(timer); ok ? resolve() : reject(err || new Error("Stream failed"));
    };
    const onOk = () => finish(true), onErr = () => finish(false);
    const timer = setTimeout(() => finish(false, new Error("Timed out")), 15000);
    audio.addEventListener("playing", onOk); audio.addEventListener("error", onErr);
    try {
      destroyHls();
      if (useHls && !audio.canPlayType("application/vnd.apple.mpegurl")) {
        const Hls = await loadHls();
        if (!Hls || !Hls.isSupported()) return finish(false, new Error("HLS not supported"));
        hls = new Hls({ enableWorker: true });
        hls.on(Hls.Events.ERROR, (_, d) => { if (d.fatal) finish(false, new Error("HLS error")); });
        hls.loadSource(url); hls.attachMedia(audio);
      } else { audio.src = url; audio.load(); }
      await audio.play();
    } catch (e) { if (e && e.name !== "AbortError") finish(false, e); }
  });
}
async function playStation(s) {
  const token = ++playToken, urls = candidateUrls(s);
  currentStation = s;
  titleEl.textContent = clean(s.name);
  subtitleEl.textContent = [s.state, s.country, s.language].filter(Boolean).join(" · ") || "Live internet radio";
  $("stationArt").innerHTML = s.favicon && /^https:\/\//i.test(s.favicon) ? `<img src="${esc(s.favicon)}" alt="" referrerpolicy="no-referrer" onerror="this.parentElement.textContent='♫'">` : "♫";
  updateCurrentFavorite(); playBtn.textContent = "…";
  if (!urls.length) { setMsg("STREAM ERROR", "This station has no stream address. Please choose another."); playBtn.textContent = "▶"; return; }
  connecting = true; renderStations();
  for (let i = 0; i < urls.length; i++) {
    if (token !== playToken) return;
    setMsg("CONNECTING", urls.length > 1 ? `Connecting… (stream ${i + 1} of ${urls.length})` : "Connecting to station…");
    try {
      await tryPlay(urls[i], isHlsUrl(s, urls[i]));
      if (token !== playToken) return;
      connecting = false; setMsg("NOW PLAYING", "Playing live radio. Connect your headphones or Bluetooth device.");
      playBtn.textContent = "Ⅱ"; updateMediaSession(s); countClick(s); renderStations(); return;
    } catch (e) {
      if (token !== playToken) return;
      if (e && e.name === "NotAllowedError") {
        connecting = false; playBtn.textContent = "▶";
        setMsg("TAP PLAY", "Your browser blocked autoplay. Tap the ▶ Play button above."); renderStations(); return;
      }
    }
  }
  if (token !== playToken) return;
  connecting = false; resetAudio(); playBtn.textContent = "▶";
  setMsg("STREAM ERROR", "This stream is offline or blocked by the broadcaster. Try another entry with the same name, or another station.");
  renderStations();
}
function countClick(s) { if (s.stationuuid) api(`/url/${encodeURIComponent(s.stationuuid)}`, 5000).catch(() => {}); }
function updateMediaSession(s) {
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: clean(s.name), artist: `${APP_NAME} · Live`, album: [s.state, s.country].filter(Boolean).join(", "),
      artwork: [{ src: (s.favicon && /^https:/.test(s.favicon)) ? s.favicon : new URL("icon-512.png", location.href).href, sizes: "512x512", type: "image/png" }]
    });
  } catch (e) {}
}
playBtn.addEventListener("click", async () => {
  if (!currentStation) { setMsg(null, "Choose a station first."); return; }
  if (connecting) return;
  if (!audio.currentSrc && !hls) { playStation(currentStation); return; }
  if (audio.paused) { try { await audio.play(); } catch (e) { playStation(currentStation); } } else audio.pause();
});
$("stopBtn").addEventListener("click", () => {
  playToken++; connecting = false; resetAudio(); setMsg("STOPPED", "Playback stopped."); playBtn.textContent = "▶"; renderStations();
});
audio.addEventListener("playing", () => { if (!connecting) { setMsg("NOW PLAYING", "Playing live radio."); playBtn.textContent = "Ⅱ"; renderStations(); } });
audio.addEventListener("pause", () => { if (!connecting && audio.currentSrc) { setMsg("PAUSED", "Paused."); playBtn.textContent = "▶"; renderStations(); } });
audio.addEventListener("waiting", () => { if (!connecting) setMsg("BUFFERING", "Buffering stream…"); });
const volumeEl = $("volume");
volumeEl.value = localStorage.getItem("raja-radio-volume") || "0.8"; audio.volume = Number(volumeEl.value);
volumeEl.addEventListener("input", e => { audio.volume = Number(e.target.value); localStorage.setItem("raja-radio-volume", e.target.value); });
favCurrent.addEventListener("click", () => { if (currentStation) toggleFavorite(currentStation); else setMsg(null, "Start a station first to save it."); });

document.querySelectorAll(".tab").forEach(tab => tab.addEventListener("click", () => {
  language = tab.dataset.language;
  document.querySelectorAll(".tab").forEach(t => { const a = t === tab; t.classList.toggle("active", a); t.setAttribute("aria-selected", String(a)); });
  searchInput.value = ""; searchResults = []; loadStations();
}));
searchInput.addEventListener("input", scheduleDirectorySearch);
searchInput.addEventListener("keydown", e => { if (e.key === "Enter") { clearTimeout(searchTimer); runDirectorySearch(); searchInput.blur(); } });
$("quickChips").addEventListener("click", e => {
  const chip = e.target.closest("[data-q]"); if (!chip) return;
  searchInput.value = chip.dataset.q; clearTimeout(searchTimer); renderStations(); runDirectorySearch();
});
$("refreshBtn").addEventListener("click", loadStations);
$("sleepTimer").addEventListener("change", e => {
  if (sleepHandle) clearTimeout(sleepHandle);
  const mins = Number(e.target.value);
  if (!mins) { setMsg(null, "Sleep timer turned off."); return; }
  sleepHandle = setTimeout(() => { playToken++; connecting = false; resetAudio(); setMsg("SLEEP TIMER", "Sleep timer finished. Radio stopped."); playBtn.textContent = "▶"; renderStations(); }, mins * 60000);
  setMsg(null, `Sleep timer set for ${mins} minutes.`);
});
if ("mediaSession" in navigator) {
  try {
    navigator.mediaSession.setActionHandler("play", () => audio.play().catch(() => currentStation && playStation(currentStation)));
    navigator.mediaSession.setActionHandler("pause", () => audio.pause());
    navigator.mediaSession.setActionHandler("stop", () => $("stopBtn").click());
  } catch (e) {}
}

/* ====================== INSTALL (PWA) ====================== */
const ua = navigator.userAgent;
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isAndroid = /android/i.test(ua);
const inAppBrowser = /FBAN|FBAV|Instagram|WhatsApp|Line\/|; wv\)|GSA\/|Teams|Outlook/i.test(ua);
const isSamsung = /SamsungBrowser/i.test(ua);
const isFirefox = /Firefox|FxiOS/i.test(ua);
const insecure = location.protocol === "file:" || !window.isSecureContext;

function showBanner(html, ok = false) { const b = $("installBanner"); b.hidden = false; b.className = "install-banner" + (ok ? " ok" : ""); b.innerHTML = html; }

if (isStandalone()) { installBtn.hidden = true; }
else if (insecure) showBanner("⚠ Opened as a <b>local file</b> or non-HTTPS address - phones cannot install it this way. Upload the files to GitHub Pages / Netlify and open the <b>https://</b> link in Chrome. Tap <b>＋ Install app</b> for steps.");
else if (inAppBrowser) showBanner("⚠ You are inside an in-app browser (WhatsApp / Teams / Gmail etc.). Tap <b>⋮</b> → <b>Open in Chrome</b>, then install.");

installBtn.addEventListener("click", async () => {
  if (deferredInstallPrompt) {
    try {
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      if (choice && choice.outcome === "accepted") { installBtn.hidden = true; showBanner(`✅ ${APP_NAME} is being added to your home screen.`, true); }
      return;
    } catch (e) { deferredInstallPrompt = null; }
  }
  openInstallHelp();
});
$("checkBtn").addEventListener("click", openInstallHelp);

function stepsHtml() {
  if (isStandalone()) return `<p>✅ ${APP_NAME} is already installed and running as an app.</p>`;
  if (insecure) return `<p>This page is opened from <b>${esc(location.protocol === "file:" ? "a local file" : location.origin)}</b>. Android and iPhone install apps <b>only from an https:// website</b>.</p>
    <ol><li>Upload all files to GitHub Pages or Netlify.</li><li>Open the https:// link on your phone in <b>Chrome</b>.</li><li>Tap <b>＋ Install app</b>.</li></ol>`;
  if (inAppBrowser) return `<ol><li>Tap the <b>⋮</b> (or ↗) menu in this window.</li><li>Choose <b>Open in Chrome</b> / <b>Open in browser</b>.</li><li>Tap <b>＋ Install app</b> there.</li></ol>`;
  if (isIOS) return `<ol><li>Open this link in <b>Safari</b>.</li><li>Tap <b>Share</b> (square with ↑).</li><li>Tap <b>Add to Home Screen</b> → <b>Add</b>.</li></ol>`;
  if (isSamsung) return `<ol><li>Tap the <b>≡</b> menu at the bottom.</li><li>Tap <b>Add page to</b> → <b>Home screen</b> (or the ⬇ install icon in the address bar).</li></ol>`;
  if (isFirefox) return `<ol><li>Tap the <b>⋮</b> menu.</li><li>Tap <b>Install</b> / <b>Add to Home screen</b>.</li></ol>`;
  if (isAndroid) return `<ol><li>Tap Chrome's <b>⋮</b> menu (top-right).</li><li>Tap <b>Install app</b> - or <b>Add to Home screen</b> → <b>Install</b>.</li>
    <li>Confirm. The ${APP_NAME} icon appears on your home screen / app drawer.</li></ol>
    <p class="hint">If you only see "Create shortcut", wait 10 seconds, pull down to refresh once and open the menu again.</p>`;
  return `<ol><li>Click the <b>install icon</b> (⊕ / monitor with ↓) at the right end of the address bar,</li><li>or menu <b>⋮ / …</b> → <b>Apps</b> / <b>Save and share</b> → <b>Install ${APP_NAME}</b>.</li></ol>`;
}
function row(state, text) { return `<div class="check-row ${state}"><b>${state === "ok" ? "✓" : state === "bad" ? "✗" : "…"}</b><span>${text}</span></div>`; }
async function runInstallCheck() {
  const out = [];
  out.push(row("ok", `App version ${APP_VERSION} running (${esc(APP_NAME)})`));
  out.push(insecure ? row("bad", `Not a secure https:// address (${esc(location.protocol)})`) : row("ok", "Secure https:// address"));
  out.push(inAppBrowser ? row("bad", "Opened inside an in-app browser - open in Chrome/Safari") : row("ok", "Normal browser"));
  let manifest = null;
  const mHref = document.querySelector('link[rel="manifest"]').href;
  try {
    const r = await fetch(mHref, { cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    manifest = await r.json();
    out.push(row(/Sur-Sagar/.test(manifest.name) ? "ok" : "bad", `manifest.json found (app name: ${esc(manifest.name)})`));
  } catch (e) { out.push(row("bad", `manifest.json not loading (${esc(e.message)}) - upload ALL files to the same folder`)); }
  if (manifest) {
    for (const size of ["192x192", "512x512"]) {
      const ic = (manifest.icons || []).find(i => i.sizes === size && (i.purpose || "any").includes("any"));
      if (!ic) { out.push(row("bad", `No ${size} icon in manifest`)); continue; }
      const ok = await new Promise(res => { const im = new Image(); im.onload = () => res(im.naturalWidth > 0); im.onerror = () => res(false); im.src = new URL(ic.src, mHref).href + "?chk=" + Date.now(); });
      out.push(ok ? row("ok", `App icon ${size} loads (${esc(ic.src)})`) : row("bad", `App icon ${esc(ic.src)} missing - upload the icon PNG files`));
    }
  }
  if (!("serviceWorker" in navigator)) out.push(row("bad", "Browser does not support service workers"));
  else {
    const reg = await navigator.serviceWorker.getRegistration();
    out.push(!reg ? row(insecure ? "bad" : "wait", "Service worker not registered yet - refresh the page once")
      : navigator.serviceWorker.controller ? row("ok", "Service worker active") : row("wait", "Service worker installed - refresh the page once to activate"));
  }
  out.push(isStandalone() ? row("ok", "Already running as installed app")
    : deferredInstallPrompt ? row("ok", "Browser is ready - tap ＋ Install app")
    : row("wait", isIOS ? "iPhone: install via Safari → Share → Add to Home Screen" : "Automatic install prompt not offered yet (or app already installed) - use the browser menu steps above"));
  $("checkList").innerHTML = out.join("");
}
function openInstallHelp() {
  $("installSteps").innerHTML = stepsHtml();
  $("checkList").innerHTML = row("wait", "Checking installation requirements…");
  $("installModal").hidden = false;
  runInstallCheck();
}
$("closeModal").addEventListener("click", () => { $("installModal").hidden = true; });
$("installModal").addEventListener("click", e => { if (e.target.id === "installModal") e.currentTarget.hidden = true; });
window.addEventListener("appinstalled", () => { installBtn.hidden = true; deferredInstallPrompt = null; showBanner(`✅ ${APP_NAME} installed. Open it from your home screen.`, true); });

/* ====================== UPDATE GUARD ======================
   1. Deletes every cache that is not the current one (old "raja-radio-…" caches).
   2. Checks version.json directly on the website. If a newer version has been uploaded,
      it removes the service worker + caches and reloads once, so the new name/files show. */
async function clearOldCaches() {
  if (!("caches" in window)) return;
  try {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== "sur-sagar-v6").map(k => caches.delete(k)));
  } catch (e) {}
}
async function hardRefresh(reason) {
  if (sessionStorage.getItem("ss-hard-refresh") === reason) return;   // only once per version
  sessionStorage.setItem("ss-hard-refresh", reason);
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.unregister()));
    }
    if ("caches" in window) { const keys = await caches.keys(); await Promise.all(keys.map(k => caches.delete(k))); }
  } catch (e) {}
  const u = new URL(location.href); u.searchParams.set("v", reason); location.replace(u.href);
}
async function checkForUpdate() {
  if (insecure) return;
  try {
    const r = await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return;
    const info = await r.json();
    if (String(info.version) !== APP_VERSION) hardRefresh(String(info.version));
  } catch (e) {}
}
clearOldCaches();
checkForUpdate();
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkForUpdate(); });

/* Service worker: register; any older worker (v1/v4/v5) is replaced automatically */
if ("serviceWorker" in navigator && !insecure) {
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloaded || sessionStorage.getItem("ss-reloaded-v6")) return;
    reloaded = true; sessionStorage.setItem("ss-reloaded-v6", "1"); location.reload();
  });
  navigator.serviceWorker.register("./service-worker.js?v=6", { scope: "./", updateViaCache: "none" })
    .then(reg => { reg.update().catch(() => {}); if (reg.waiting) reg.waiting.postMessage("SKIP_WAITING"); })
    .catch(err => console.warn("Service worker registration failed", err));
}

loadStations();
