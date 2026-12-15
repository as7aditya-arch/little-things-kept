/* little things, kept. — everything in vault/ is AES-GCM encrypted; the password derives the key. */
(() => {
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fine = matchMedia("(pointer: fine)").matches;
const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64e = u8 => btoa(String.fromCharCode(...new Uint8Array(u8)));

/* ================= crypto ================= */
let KEY = null, CFG = null;
async function config() {
  if (!CFG) CFG = await (await fetch("vault/config.json", { cache: "no-cache" })).json();
  return CFG;
}
async function deriveKey(pw) {
  const c = await config();
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: b64d(c.salt), iterations: c.iter, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, true, ["decrypt"]);
}
async function decrypt(buf, key = KEY) {
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.slice(0, 12) }, key, buf.slice(12));
}
async function fetchVault(name) {
  const r = await fetch("vault/" + name, name === "manifest.bin" ? { cache: "no-cache" } : {});
  if (!r.ok) throw new Error("missing " + name);
  return r.arrayBuffer();
}
async function openManifest(key) {
  const plain = await decrypt(await fetchVault("manifest.bin"), key);
  return JSON.parse(new TextDecoder().decode(plain));
}
// decrypt -> blob URL, cached, with a small concurrency limit
const urlCache = new Map();
let active = 0; const waiting = [];
async function slot() { if (active >= 6) await new Promise(r => waiting.push(r)); active++; }
function release() { active--; const n = waiting.shift(); if (n) n(); }
function mediaURL(name, type) {
  if (!urlCache.has(name)) {
    urlCache.set(name, (async () => {
      await slot();
      try { return URL.createObjectURL(new Blob([await decrypt(await fetchVault(name))], { type })); }
      finally { release(); }
    })());
  }
  return urlCache.get(name);
}

/* ================= cursor ================= */
const cur = $("#cursor"), ring = $(".ring", cur), dot = $(".dot", cur), label = $(".label", cur);
let mx = innerWidth / 2, my = innerHeight / 2, rx = mx, ry = my;
if (fine) {
  document.body.classList.add("has-cursor");
  addEventListener("mousemove", e => { mx = e.clientX; my = e.clientY; cur.classList.remove("hidden"); }, { passive: true });
  document.addEventListener("mouseleave", () => cur.classList.add("hidden"));
  (function loop() {
    rx += (mx - rx) * .18; ry += (my - ry) * .18;
    dot.style.transform = `translate3d(${mx}px,${my}px,0)`;
    ring.style.transform = `translate3d(${rx}px,${ry}px,0)`;
    requestAnimationFrame(loop);
  })();
  document.addEventListener("mouseover", e => {
    const t = e.target.closest("[data-cursor]");
    const kind = t ? t.dataset.cursor : "";
    cur.classList.toggle("open", kind === "open");
    cur.classList.toggle("play", kind === "play");
    cur.classList.toggle("link", kind === "link");
    label.textContent = kind === "open" ? "view" : kind === "play" ? "♪ play" : "";
  });
  addEventListener("mousedown", e => {
    const r = document.createElement("div");
    r.className = "ripple" + (cur.classList.contains("dark") ? " light" : "");
    r.style.left = e.clientX + "px"; r.style.top = e.clientY + "px";
    document.body.appendChild(r); setTimeout(() => r.remove(), 750);
  });
}

/* ================= gate ================= */
const gate = $("#gate"), gateForm = $("#gateForm"), pw = $("#pw"), gateMsg = $("#gateMsg");
async function typeLine(el, text, speed = 55) {
  el.innerHTML = '<span class="t"></span><span class="caret"></span>';
  const t = $(".t", el);
  for (const ch of text) { t.textContent += ch; await sleep(ch === "," || ch === "." ? speed * 5 : speed + Math.random() * 40); }
}
async function unlock(manifest) {
  DATA = manifest;
  gate.classList.add("leaving");
  setTimeout(() => gate.hidden = true, 1000);
  build();
  $("#bar").hidden = false;
  requestAnimationFrame(() => $("#bar").classList.add("show"));
  showView(location.hash === "#b-sides" ? "bsides" : "memories");
  if (relocked) console.info("songs locked again");
}
gateForm.addEventListener("submit", async e => {
  e.preventDefault();
  const val = pw.value.trim().toLowerCase().replace(/\s+/g, "");
  if (!val) return;
  gateMsg.textContent = "checking…";
  try {
    const key = await deriveKey(val);
    const m = await openManifest(key);
    KEY = key;
    try { sessionStorage.setItem("k", b64e(await crypto.subtle.exportKey("raw", key))); } catch {}
    gateMsg.textContent = "";
    await typeLine($("#gateLine"), "there you are.", 45);
    await sleep(500);
    unlock(m);
  } catch (err) {
    gateMsg.textContent = ["that's not it.", "nope, try again?", "think back to that night…"][Math.min(tries++, 2)];
    gateForm.classList.remove("shake"); void gateForm.offsetWidth; gateForm.classList.add("shake");
    pw.select();
  }
});
let tries = 0;
async function startGate() {
  try {
    const raw = sessionStorage.getItem("k");
    if (raw) {
      const key = await crypto.subtle.importKey("raw", b64d(raw), "AES-GCM", true, ["decrypt"]);
      const m = await openManifest(key);
      KEY = key; unlock(m); return;
    }
  } catch { sessionStorage.removeItem("k"); }
  await sleep(500);
  await typeLine($("#gateLine"), "this one's just for you.");
  gateForm.classList.add("show");
  if (fine) pw.focus();
}

/* ================= data + layout ================= */
let DATA = null;
const rng = (seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; });
const stamp = iso => { const d = new Date(iso); return `'${String(d.getFullYear()).slice(2)} ${d.getMonth() + 1} ${d.getDate()}`; };
const longDate = iso => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }).toLowerCase();

let wallItems = [];   // {type:'memory'|'song', data, el}
function build() {
  const mem = DATA.memories, songs = DATA.songs;
  const nP = mem.filter(m => m.kind === "photo").length, nV = mem.length - nP;
  $("#count").textContent = `${nP} photos · ${nV} videos · ${songs.length} song${songs.length === 1 ? "" : "s"}`;

  // memories, with each song hidden in twice: early, and again further down
  wallItems = mem.map((m, i) => ({ type: "memory", data: m, idx: i }));
  songs.forEach((s, k) => {
    for (const at of [7 + k * 11, Math.floor(wallItems.length * .62) + k * 7]) {
      if (at < wallItems.length) wallItems.splice(at, 0, { type: "song", data: s });
    }
  });

  const wall = $("#wall");
  wall.innerHTML = "";
  for (const it of wallItems) {
    const el = document.createElement("div");
    el.className = "tile" + (it.type === "song" ? " bside" : "");
    if (it.type === "memory") {
      const m = it.data;
      el.dataset.cursor = "open";
      el.innerHTML = `<div class="float"><div class="frame" style="--c:${m.color}">
        ${m.kind === "video" ? '<video muted loop playsinline preload="none"></video><span class="vtag">▶︎ video</span>' : '<img alt="" decoding="async">'}
        ${m.nodate ? "" : `<span class="stamp">${stamp(m.date)}</span>`}</div></div>`;
      el.addEventListener("click", () => openLightbox(it.idx, el));
    } else {
      const s = it.data;
      el.dataset.cursor = "play";
      el.innerHTML = `<div class="float"><div class="frame"><div class="sleeve">
        <div class="lbl"><span>♪ a b-side</span><span class="vinyl"></span></div>
        <div class="media"><video muted loop playsinline preload="none" style="object-position:${s.focus || "50% 50%"}"></video></div>
        <div class="ttl">${s.title}</div><div class="sub">${s.artist.toLowerCase()} · tap to unlock</div>
        <span class="psst">psst. press me</span></div></div></div>`;
      el.addEventListener("click", () => openSong(s));
    }
    // gentle drift, unique per tile
    const r = rng(hashStr(it.type + (it.data.id || "")));
    const f = el.firstElementChild;
    f.style.setProperty("--fx0", `${(r() - .5) * 10}px`); f.style.setProperty("--fy0", `${(r() - .5) * 14}px`);
    f.style.setProperty("--fx1", `${(r() - .5) * 10}px`); f.style.setProperty("--fy1", `${(r() - .5) * 14}px`);
    f.style.setProperty("--r0", `${(r() - .5) * 2.2}deg`); f.style.setProperty("--r1", `${(r() - .5) * 2.2}deg`);
    f.style.setProperty("--dur", `${7 + r() * 7}s`); f.style.setProperty("--delay", `${-r() * 10}s`);
    it.speed = (r() - .4) * .16;
    it.el = el;
    wall.appendChild(el);
  }
  layout();
  observe();
  buildRecords();
}
function hashStr(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h; }

function layout() {
  const wall = $("#wall"), W = wall.clientWidth;
  const cols = W >= 1100 ? 4 : W >= 720 ? 3 : 2, colW = W / cols, mobile = W < 720;
  const heights = new Array(cols).fill(0);
  const r = rng(7);
  for (const it of wallItems) {
    const order = heights.map((h, i) => [h, i]).sort((a, b) => a[0] - b[0]);
    const col = r() < .7 ? order[0][1] : order[Math.min(1, cols - 1)][1];
    let w, h;
    if (it.type === "song") { w = Math.max(colW * (mobile ? .96 : .82), Math.min(250, colW)); h = w * 1.25 + 86; }
    else {
      const ar = it.data.h / it.data.w;
      w = colW * (mobile ? .8 + r() * .18 : .5 + r() * .42);
      if (ar < .9) w = Math.min(colW * .98, w * 1.25);   // landscapes a touch wider
      h = w * ar;
    }
    const x = col * colW + r() * (colW - w);
    const y = heights[col] + (mobile ? 24 + r() * 60 : 40 + r() * 140);
    Object.assign(it.el.style, { left: x + "px", top: y + "px", width: w + "px" });
    if (it.type === "memory") $(".frame", it.el).style.height = h + "px";
    heights[col] = y + h;
    it.baseY = y + h / 2;
  }
  wall.style.height = Math.max(...heights) + 60 + "px";
}
let lastW = innerWidth;
addEventListener("resize", () => { if (DATA && Math.abs(innerWidth - lastW) > 40) { lastW = innerWidth; layout(); } });

// parallax: tiles slide at slightly different speeds as you scroll
let ticking = false;
addEventListener("scroll", () => {
  if (ticking) return; ticking = true;
  requestAnimationFrame(() => {
    ticking = false;
    const mid = scrollY + innerHeight / 2, wallTop = $("#wall").offsetTop;
    for (const it of wallItems) {
      if (!it.visible) continue;
      it.el.style.transform = `translate3d(0,${(wallTop + it.baseY - mid) * it.speed}px,0)`;
    }
  });
}, { passive: true });

function observe() {
  const loader = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) { loader.unobserve(e.target); loadTile(e.target); }
  }, { rootMargin: "1200px 0px" });
  const seen = new IntersectionObserver(entries => {
    for (const e of entries) {
      const it = e.target._it; it.visible = e.isIntersecting;
      const v = $("video", e.target);
      if (v && v.src) e.isIntersecting ? v.play().catch(() => {}) : v.pause();
    }
  }, { rootMargin: "200px 0px" });
  const popper = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (e.isIntersecting) { e.target.classList.remove("popped"); void e.target.offsetWidth; e.target.classList.add("popped"); }
      else e.target.classList.remove("popped");
    }
  }, { threshold: .55 });
  for (const it of wallItems) {
    it.el._it = it;
    loader.observe(it.el); seen.observe(it.el);
    if (it.type === "song") popper.observe(it.el);
  }
}
async function loadTile(el) {
  const it = el._it, d = it.data;
  try {
    if (it.type === "song") {
      const v = $("video", el);
      v.poster = await mediaURL(d.poster, "image/jpeg");
      v.src = await mediaURL(d.loop, "video/mp4");
      if (it.visible) v.play().catch(() => {});
      el.classList.add("ready");
    } else if (d.kind === "photo") {
      const img = $("img", el);
      img.onload = () => el.classList.add("ready");
      img.src = await mediaURL(d.thumb, "image/jpeg");
    } else {
      const v = $("video", el);
      v.poster = await mediaURL(d.poster, "image/jpeg");
      el.classList.add("ready");
      v.src = await mediaURL(d.loop, "video/mp4");
      if (it.visible) v.play().catch(() => {});
    }
  } catch (err) { console.warn(err); el.classList.add("ready"); }
}

/* ================= views / toolbar ================= */
function showView(name) {
  for (const b of $$("#bar .tabs button")) b.classList.toggle("on", b.dataset.view === name);
  for (const v of $$(".view")) {
    const on = v.id === name;
    if (on) { v.hidden = false; requestAnimationFrame(() => v.classList.add("show")); }
    else { v.classList.remove("show"); v.hidden = true; }
  }
  history.replaceState(null, "", name === "bsides" ? "#b-sides" : "#");
  scrollTo(0, 0);
  if (name === "memories" && DATA) requestAnimationFrame(layout);
  if (name === "bsides" && DATA) buildRecords();
}
$$("#bar .tabs button").forEach(b => b.addEventListener("click", () => showView(b.dataset.view)));

function buildRecords() {
  const box = $("#records"); box.innerHTML = "";
  for (const s of DATA.songs) {
    const item = document.createElement("div"); item.className = "record-item";
    const b = document.createElement("button");
    b.className = "record"; b.dataset.cursor = "play";
    b.innerHTML = `<div class="sleeve"><div class="media"><video muted loop playsinline autoplay style="object-position:${s.focus || "50% 50%"}"></video>
      <span class="lock">${solved(s) ? "♪ unlocked" : "🔒 one question first"}</span></div></div>
      <div class="ttl">${s.title}</div><div class="sub">${credit(s.artist.toLowerCase(), s.note)}</div>`;
    b.addEventListener("click", () => openSong(s));
    item.appendChild(b);
    if (solved(s)) {
      const l = document.createElement("button");
      l.className = "relock"; l.dataset.cursor = "link"; l.textContent = "🔒 lock it again";
      l.addEventListener("click", () => { lockSong(s); buildRecords(); });
      item.appendChild(l);
    }
    box.appendChild(item);
    (async () => {
      const v = $("video", b);
      v.poster = await mediaURL(s.poster, "image/jpeg");
      v.src = await mediaURL(s.loop, "video/mp4");
      v.play().catch(() => {});
    })();
  }
  const ph = document.createElement("div");
  ph.className = "record placeholder";
  ph.innerHTML = `<div class="sleeve">more songs soon…</div>`;
  box.appendChild(ph);
}

/* ================= lightbox ================= */
const lb = $("#lightbox"), lbMedia = $(".media", lb);
let lbIndex = -1;
async function openLightbox(i, fromEl) {
  lbIndex = i;
  const m = DATA.memories[i];
  lb.hidden = false; requestAnimationFrame(() => lb.classList.add("show"));
  $(".d", lb).textContent = m.nodate ? "" : stamp(m.date);
  $(".i", lb).textContent = credit(m.nodate ? "" : longDate(m.date), `${i + 1} / ${DATA.memories.length}`);
  lbMedia.innerHTML = "";
  let el;
  if (m.kind === "photo") {
    el = new Image(); el.alt = "";
    el.src = await mediaURL(m.thumb, "image/jpeg");      // instant, then sharpen
    lbMedia.appendChild(el);
    mediaURL(m.full, "image/jpeg").then(u => { if (lbIndex === i) el.src = u; });
  } else {
    el = document.createElement("video");
    Object.assign(el, { muted: true, loop: true, playsInline: true, autoplay: true });
    el.poster = await mediaURL(m.poster, "image/jpeg");
    lbMedia.appendChild(el);
    mediaURL(m.full, "video/mp4").then(u => { if (lbIndex === i) { el.src = u; el.play().catch(() => {}); } });
  }
  if (fromEl) {   // grow out of the tile it came from
    const a = fromEl.getBoundingClientRect();
    await new Promise(r => requestAnimationFrame(r));
    const b = el.getBoundingClientRect();
    if (b.width) el.animate([
      { transform: `translate(${a.left + a.width / 2 - (b.left + b.width / 2)}px,${a.top + a.height / 2 - (b.top + b.height / 2)}px) scale(${a.width / b.width})` },
      { transform: "none" }], { duration: 650, easing: "cubic-bezier(.2,.7,.1,1)" });
  }
}
function closeLightbox() {
  lb.classList.remove("show"); lbIndex = -1;
  setTimeout(() => { if (lbIndex < 0) { lb.hidden = true; lbMedia.innerHTML = ""; } }, 450);
}
function stepLightbox(d) {
  const n = DATA.memories.length;
  openLightbox((lbIndex + d + n) % n);
}
$(".x", lb).addEventListener("click", closeLightbox);
$(".prev", lb).addEventListener("click", e => { e.stopPropagation(); stepLightbox(-1); });
$(".next", lb).addEventListener("click", e => { e.stopPropagation(); stepLightbox(1); });
lb.addEventListener("click", e => { if (e.target === lb || e.target.classList.contains("holder")) closeLightbox(); });
let tx = null;
lb.addEventListener("touchstart", e => tx = e.touches[0].clientX, { passive: true });
lb.addEventListener("touchend", e => {
  if (tx == null) return; const dx = e.changedTouches[0].clientX - tx; tx = null;
  if (Math.abs(dx) > 50) stepLightbox(dx < 0 ? 1 : -1);
});

/* ================= song stage ================= */
const stage = $("#stage"), aura = $("#aura"), sv = $(".player video", stage);
let SONG = null, audio = null, analyser = null, freq = null, auraOn = false, mode = "light";
const solved = s => localStorage.getItem("solved:" + s.id) === "1";
const lockSong = s => { localStorage.removeItem("solved:" + s.id); localStorage.removeItem("step:" + s.id); };
const credit = (...parts) => parts.filter(Boolean).join(" · ");
function scene(name) { for (const s of $$(".scene", stage)) s.classList.toggle("on", s.classList.contains(name)); }

function openSong(s) {
  SONG = s;
  stage.hidden = false; stage.className = "";
  requestAnimationFrame(() => stage.classList.add("show"));
  cur.classList.remove("dark");
  s._url = s._url || mediaURL(s.video, "video/mp4");   // start unwrapping right away
  LYR = []; lyrShown = -2; $(".player .lyr", stage).innerHTML = "";
  $(".player .lyr", stage).classList.remove("has"); $(".lt", stage).hidden = true;
  if (s.lyrics) {
    s._lyr = s._lyr || mediaURL(s.lyrics, "application/json").then(u => fetch(u)).then(r => r.json());
    s._lyr.then(j => { if (SONG === s) { LYR = j.lines || []; $(".lt", stage).hidden = !LYR.length; paintLyricToggle(); } }).catch(() => {});
  }
  startAura("light");
  solved(s) ? showSelected() : showRiddle();
}
function closeStage() {
  qRun++;
  sv.pause();
  stage.classList.remove("show");
  cur.classList.remove("dark");
  setTimeout(() => { stage.hidden = true; auraOn = false; scene("none"); }, 700);
  buildRecords();
}
$(".x", stage).addEventListener("click", closeStage);

// --- riddle
const norm = s => " " + s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim() + " ";
// a riddle is either one question, or a telegram whose slang words get decoded one at a time
let Q = null, qStep = 0, qRun = 0;      // current question, its position, and a token that cancels stale waits
function showRiddle() {
  const R = SONG.riddle, rs = $(".riddle", stage), tele = $(".tele", rs);
  tele.hidden = !R.telegram; tele.innerHTML = "";
  rs.classList.toggle("wired", !!R.telegram); rs.classList.remove("done");
  qStep = R.telegram ? Math.min(+localStorage.getItem("step:" + SONG.id) || 0, R.steps.length - 1) : 0;
  if (R.telegram) buildTelegram(R, tele);
  askStep();
  scene("riddle");
}
function buildTelegram(R, tele) {
  tele.innerHTML = '<div class="th"><span>telegram</span><span>for: you</span></div><p class="tb"></p>';
  const p = $(".tb", tele);
  let glue = null;                       // keeps a full stop on the same line as its word
  for (const part of R.telegram) {
    const el = document.createElement("span");
    if (typeof part === "string") {
      const stop = glue && /^[.,!?]/.test(part) ? part[0] : "";
      if (stop) glue.append(stop);
      el.textContent = part.slice(stop.length); glue = null;
    } else {
      const done = part < qStep;
      el.className = done ? "w plain" : "w"; el.dataset.i = part;
      el.textContent = done ? R.steps[part].plain : R.steps[part].word;
      glue = document.createElement("span"); glue.style.whiteSpace = "nowrap"; glue.appendChild(el); p.appendChild(glue);
      continue;
    }
    p.appendChild(el);
  }
}
function askStep() {
  const R = SONG.riddle, rs = $(".riddle", stage);
  Q = R.telegram ? R.steps[qStep] : R;
  qRun++; rs._busy = false; rs._wrong = 0; rs._hint = 0;
  $(".theme", rs).textContent = R.telegram ? `${R.theme} · ${qStep + 1} of ${R.steps.length}` : R.theme;
  $(".q", rs).textContent = Q.question;
  $(".msg", rs).textContent = ""; $(".msg", rs).className = "msg";
  $("input", rs).value = "";
  $("ol", rs).innerHTML = ""; $(".more", rs).hidden = true; $(".more", rs).textContent = "need a hint?";
  for (const w of $$(".tele .w", rs)) w.classList.toggle("now", +w.dataset.i === qStep);
  if (fine) setTimeout(() => $("input", rs).focus(), 600);
}
function flipWord(i) {
  const w = $(`.tele .w[data-i="${i}"]`, stage), plain = SONG.riddle.steps[i].plain;
  if (!w) return;
  w.classList.remove("now");
  w.animate([{ transform: "rotateX(0)" }, { transform: "rotateX(90deg)" }], { duration: 260, easing: "ease-in" });
  setTimeout(() => {
    w.textContent = plain; w.classList.add("plain");
    w.animate([{ transform: "rotateX(-90deg)" }, { transform: "rotateX(0)" }], { duration: 420, easing: "cubic-bezier(.2,.7,.1,1)" });
  }, 260);
}
$(".riddle form", stage).addEventListener("submit", async e => {
  e.preventDefault();
  const rs = $(".riddle", stage), R = SONG.riddle, val = norm($("input", rs).value);
  if (val.trim() === "" || rs._busy) return;
  const has = list => list.some(a => val.includes(norm(a)));
  if (has(Q.answers)) {
    const run = qRun, last = !R.telegram || qStep === R.steps.length - 1;
    rs._busy = true;
    if (last) localStorage.setItem("solved:" + SONG.id, "1");
    else localStorage.setItem("step:" + SONG.id, qStep + 1);
    const m = $(".msg", rs); m.className = "msg solved"; m.textContent = Q.solved_line;
    $(".more", rs).hidden = true;
    if (R.telegram) { flipWord(qStep); if (last) rs.classList.add("done"); }
    chime();
    await sleep(R.telegram && last ? 4200 : 2200);
    if (run !== qRun) return;            // closed, or another song opened, meanwhile
    if (last) showSelected(); else { qStep++; askStep(); }
  } else {
    const msgs = R.telegram ? ["nope. ask the 1920s.", "hmm, no. the internet knows this one.", "close? maybe. one more try."]
      : ["not quite.", "hmm, no. go listen again.", "close? maybe. one more try.", "the answer is in the song, promise."];
    const trap = (Q.traps || []).find(([words]) => has(words));
    $(".msg", rs).textContent = trap ? trap[1] : msgs[Math.min(rs._wrong, msgs.length - 1)];
    rs._wrong++;
    const f = $("form", rs); f.classList.remove("shake"); void f.offsetWidth; f.classList.add("shake");
    if (rs._wrong >= 2 && rs._hint < Q.hints.length && $(".more", rs).hidden) {
      const m = $(".more", rs); m.hidden = false; m.textContent = "need a hint? (no shame)";
      m.animate([{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 600, easing: "ease-out" });
    }
  }
});
$(".riddle .more", stage).addEventListener("click", () => {
  const rs = $(".riddle", stage), H = Q.hints;
  if (rs._hint < H.length) {
    const li = document.createElement("li"); li.textContent = H[rs._hint++]; $("ol", rs).appendChild(li);
  }
  if (rs._hint >= H.length) $(".more", rs).hidden = true; else $(".more", rs).textContent = "another hint";
});

// --- selected
async function showSelected() {
  $(".fin .relock", stage).textContent = "🔒 lock it again";
  const ss = $(".selected", stage);
  $(".big", ss).innerHTML = SONG.title.split(" ").reduce((o, word) => {   // letters fade in one by one; words never break in half
    o.html.push(`<b>${[...word].map(c => `<span style="transition-delay:${(.15 + o.i++ * .06).toFixed(2)}s">${c}</span>`).join("")}</b>`); return o;
  }, { i: 0, html: [] }).html.join(" ");
  $(".by", ss).textContent = credit(SONG.artist.toLowerCase(), SONG.note);
  const go = $(".go", ss); go.disabled = true; go.textContent = "unwrapping…";
  stage.classList.add("glow");
  scene("selected");
  const url = await SONG._url;
  if (sv.src !== url) { sv.src = url; sv.load(); }
  go.disabled = false; go.textContent = "i'm ready";
}
$(".selected .go", stage).addEventListener("click", async () => {
  // unlock audio inside this tap (mobile browsers need a gesture), then count in
  ensureAudio();
  try { await audio.resume(); } catch {}
  sv.muted = false;
  try { await sv.play(); sv.pause(); } catch {}
  sv.currentTime = 0;
  countdown();
});

// --- countdown
async function countdown() {
  stage.classList.add("deep"); cur.classList.add("dark");
  mode = "deep";
  scene("countdown");
  const n = $(".countdown .n", stage);
  await sleep(700);
  for (const k of [3, 2, 1]) {
    n.textContent = k; n.classList.remove("tick"); void n.offsetWidth; n.classList.add("tick");
    tick(k === 1 ? 660 : 880);
    await sleep(1000);
  }
  n.textContent = "";
  scene("player");
  const t = $(".player .title", stage);
  t.innerHTML = `${SONG.title}<small>${SONG.artist.toLowerCase()} · sung by me</small>`;
  sv.currentTime = 0;
  sv.play().catch(() => { $(".pp", stage).textContent = "play"; });
}

// --- lyrics (timed lines, shown over the bottom of the video)
let LYR = [], lyrShown = -2;
const lyrOn = () => localStorage.getItem("lyrics") !== "off";
function paintLyricToggle() {
  $(".lt", stage).textContent = lyrOn() ? "lyrics on" : "lyrics off";
  $(".player .lyr", stage).classList.toggle("off", !lyrOn());
}
$(".lt", stage).addEventListener("click", () => { localStorage.setItem("lyrics", lyrOn() ? "off" : "on"); paintLyricToggle(); });
function lyricIndex(t) {
  let idx = -1;
  for (let i = 0; i < LYR.length; i++) if (LYR[i].t <= t) idx = i;
  if (idx < 0) return -1;
  const L = LYR[idx], nxt = LYR[idx + 1];
  const end = L.e != null ? L.e : Math.min(nxt ? nxt.t : Infinity, L.t + 9);
  return t < end ? idx : -1;
}
(function lyricLoop() {
  if (LYR.length && !stage.hidden) {
    const i = lyricIndex(sv.currentTime), box = $(".player .lyr", stage);
    if (i !== lyrShown) {
      for (const el of [...box.children]) { el.classList.add("out"); setTimeout(() => el.remove(), 900); }
      if (i >= 0) {
        const el = document.createElement("div"); el.className = "line pre"; el.textContent = LYR[i].text;
        box.appendChild(el); requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove("pre")));
      }
      box.classList.toggle("has", i >= 0);
      lyrShown = i;
    }
  }
  requestAnimationFrame(lyricLoop);
})();

// --- player
const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
sv.addEventListener("timeupdate", () => {
  $(".player .bar i", stage).style.width = (sv.currentTime / (sv.duration || 1)) * 100 + "%";
  $(".player .t", stage).textContent = fmt(sv.currentTime);
});
sv.addEventListener("play", () => $(".pp", stage).textContent = "pause");
sv.addEventListener("pause", () => $(".pp", stage).textContent = "play");
sv.addEventListener("ended", () => scene("fin"));
const toggle = () => sv.paused ? sv.play() : sv.pause();
$(".pp", stage).addEventListener("click", toggle);
sv.addEventListener("click", toggle);
$(".player .bar", stage).addEventListener("click", e => {
  const r = e.currentTarget.getBoundingClientRect();
  sv.currentTime = ((e.clientX - r.left) / r.width) * (sv.duration || 0);
});
$(".fin .again", stage).addEventListener("click", () => { sv.currentTime = 0; scene("player"); sv.play(); });
$(".fin .back", stage).addEventListener("click", () => { closeStage(); showView("bsides"); });
$(".fin .relock", stage).addEventListener("click", e => {
  lockSong(SONG); e.currentTarget.textContent = "locked ✓";
  setTimeout(() => { closeStage(); showView("bsides"); }, 900);
});
addEventListener("keydown", e => {
  if (!lb.hidden) {
    if (e.key === "Escape") closeLightbox();
    if (e.key === "ArrowRight") stepLightbox(1);
    if (e.key === "ArrowLeft") stepLightbox(-1);
  } else if (!stage.hidden) {
    if (e.key === "Escape") closeStage();
    if (e.code === "Space" && $(".player", stage).classList.contains("on")) { e.preventDefault(); toggle(); }
  }
});

// --- sound bits
function ensureAudio() {
  if (audio) return;
  audio = new (window.AudioContext || window.webkitAudioContext)();
  try {
    const src = audio.createMediaElementSource(sv);
    analyser = audio.createAnalyser(); analyser.fftSize = 256; analyser.smoothingTimeConstant = .85;
    freq = new Uint8Array(analyser.frequencyBinCount);
    src.connect(analyser); analyser.connect(audio.destination);
  } catch (err) { console.warn(err); }
}
function tick(hz) {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
  o.type = "sine"; o.frequency.setValueAtTime(hz, t); o.frequency.exponentialRampToValueAtTime(hz / 2, t + .12);
  g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.18, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + .25);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .3);
}
function chime() {
  ensureAudio(); audio.resume?.();
  [523.25, 659.25, 783.99].forEach((hz, i) => setTimeout(() => tick(hz * 2), i * 110));
}

// --- the atmosphere: soft blobs of the song's colours, breathing with the music
function startAura(m) {
  mode = m;
  if (auraOn) return; auraOn = true;
  const ctx = aura.getContext("2d");
  const blobs = [1, 2, 3, 1, 2, 3].map((ci, i) => ({ ci, a: i * 1.7, s: .00012 + i * .00004, r: .32 + (i % 3) * .08 }));
  let level = 0;
  (function frame(t) {
    if (!auraOn) return;
    const W = aura.width = Math.ceil(innerWidth / 8), H = aura.height = Math.ceil(innerHeight / 8);
    const P = SONG.palette;
    if (analyser && !sv.paused) {
      analyser.getByteFrequencyData(freq);
      let sum = 0; for (let i = 2; i < 40; i++) sum += freq[i];
      level += ((sum / 38 / 255) - level) * .15;
    } else level *= .95;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = mode === "deep" ? P[4] : P[0];
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = mode === "deep" ? "screen" : "multiply";
    for (const b of blobs) {
      const ang = b.a + t * b.s;
      const x = W / 2 + Math.cos(ang) * W * .3, y = H / 2 + Math.sin(ang * 1.3) * H * .28;
      const rad = Math.min(W, H) * b.r * (1 + level * 1.4);
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      const col = P[mode === "deep" ? b.ci : (b.ci % 3) + 1];
      g.addColorStop(0, col + (mode === "deep" ? "cc" : "55"));
      g.addColorStop(1, col + "00");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    requestAnimationFrame(frame);
  })(performance.now());
}

/* ================= relock: open the site with #relock to make every song ask its question again ================= */
function relock() {
  if (location.hash !== "#relock") return false;
  Object.keys(localStorage).filter(k => /^(solved|step):/.test(k)).forEach(k => localStorage.removeItem(k));
  history.replaceState(null, "", location.pathname);
  return true;
}
const relocked = relock();
addEventListener("hashchange", () => { if (relock() && DATA) { buildRecords(); showView("memories"); } });

/* ================= go ================= */
if (!window.crypto?.subtle) {
  $("#gateLine").textContent = "open this link over https, please.";
} else startGate();
})();
