"use strict";

const DRINK_ML = 250;
/* Real time: about 5:12 per kilometre. Hot day raises sweat and sodium. */
const DEMO_KM = 15;
const DEMO_PACE = 312;
const RUN_KEY = "smart-plaster-active-run";
const BUILD = "7";

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

let current = "home";
let connected = false;
let run = null;
let savedRuns = [];
let wearerName = "";
let hotDay = false;
let pairTimer = 0;
let foundTimer = 0;
let pairLinkTimer = 0;
let pairLinkAuto = false;
let startLiveAfterPair = false;
let alertLinkTimer = 0;
let finishHoldTimer = 0;
let toastTimer = 0;
let rafId = 0;
let lastBalance = null;
let audioCtx = null;
let suppressLogoClick = false;

function text(el, value) {
  if (el && el.textContent !== value) el.textContent = value;
}

function formatClock(total) {
  const s = Math.max(0, Math.floor(total));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const ss = String(sec).padStart(2, "0");
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${ss}`;
  return `${m}:${ss}`;
}

function formatPace(secPerKm) {
  let s = Math.round(secPerKm);
  let m = Math.floor(s / 60);
  s = s % 60;
  if (s === 60) {
    m += 1;
    s = 0;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatBalance(liters) {
  const abs = Math.abs(liters);
  const body = `${abs.toFixed(2)} L`;
  if (liters > 0.004) return `+${body}`;
  if (liters < -0.004) return `−${body}`;
  return body;
}

function nextStation(km) {
  return Math.floor(km / 5) * 5 + 5;
}

function stationLine(km) {
  const next = nextStation(km);
  if (next > DEMO_KM || km >= DEMO_KM - 0.05) return "at the finish";
  return `at the next station (km ${next})`;
}

function cleanName(value) {
  return String(value || "").replace(/[\u0000-\u001F]/g, "").trim().slice(0, 32);
}

function haptic(pattern) {
  try {
    if (navigator.userActivation && navigator.userActivation.hasBeenActive === false) return;
    if (typeof navigator.vibrate === "function") navigator.vibrate(pattern);
  } catch (err) {
    /* iOS Safari has no vibrate. The on-screen shake covers it. */
  }
}

function audioContext() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!audioCtx) audioCtx = new AC();
  return audioCtx;
}

function beep(freq) {
  try {
    const ctx = audioContext();
    if (!ctx) return;
    const play = () => {
      const t = ctx.currentTime;
      const tone = (frequency, when, dur) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(frequency, t + when);
        gain.gain.setValueAtTime(0.0001, t + when);
        gain.gain.exponentialRampToValueAtTime(0.2, t + when + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + when + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t + when);
        osc.stop(t + when + dur + 0.02);
      };
      tone(freq || 880, 0, 0.16);
      tone((freq || 880) * 1.33, 0.18, 0.18);
    };
    if (ctx.state === "suspended") ctx.resume().then(play).catch(() => {});
    else play();
  } catch (err) {
    /* Autoplay can block audio. The alert still shows. */
  }
}

function compute() {
  const real = Math.max(0, (Date.now() - run.startedAt) / 1000);
  const paceBase = hotDay ? 300 : DEMO_PACE;
  const pace = paceBase + Math.sin(real / 7) * 6;
  const distance = real / paceBase;
  const sweatBase = hotDay ? 1.55 : 1.15;
  const sodiumBase = hotDay ? 980 : 820;
  const sweat = sweatBase + 0.12 * Math.min(1, real / 600) + Math.sin(real / 11) * 0.05;
  const sodiumRate = sodiumBase + 40 * Math.min(1, real / 600) + Math.sin(real / 9) * 18;
  const hours = real / 3600;
  const fluid = sweatBase * hours + 0.06 * hours * Math.min(1, real / 600);
  const sodium = sodiumBase * hours + 20 * hours * Math.min(1, real / 600);
  const intake = run.intakeMl;
  return {
    dt: real,
    progress: Math.min(1, distance / DEMO_KM),
    elapsed: real,
    distance,
    pace,
    sweat,
    sodiumRate,
    fluid,
    sodium,
    intake,
    balance: intake / 1000 - fluid
  };
}

function persistActive() {
  if (!run || run.finishedSnap || typeof run.startedAt !== "number") {
    clearStored();
    return;
  }
  try {
    localStorage.setItem(RUN_KEY, JSON.stringify({
      startedAt: run.startedAt,
      name: wearerName,
      hot: hotDay,
      intakeMl: run.intakeMl || 0
    }));
  } catch (err) {
    /* Storage can be blocked. The run still works in this tab. */
  }
}

function clearStored() {
  try {
    localStorage.removeItem(RUN_KEY);
  } catch (err) { /* ignore */ }
}

function readStored() {
  try {
    const raw = localStorage.getItem(RUN_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || typeof data.startedAt !== "number" || !isFinite(data.startedAt)) return null;
    if (data.startedAt > Date.now() + 2000) return null;
    return data;
  } catch (err) {
    return null;
  }
}

function hydroPos(snap, wobble) {
  const deficit = Math.max(0, snap.fluid - snap.intake / 1000);
  const wave = wobble ? Math.sin((snap.dt || 0) / 3) * 0.012 : 0;
  return Math.min(0.9, Math.max(0.22, 0.58 + deficit * 0.22 + wave));
}

function hydroMeta(pos) {
  if (pos < 0.46) return { text: "Low", cls: "is-low" };
  if (pos > 0.76) return { text: "Drink soon", cls: "is-soon" };
  return { text: "Optimal", cls: "is-opt" };
}

function scoreOf(snap) {
  const deficit = Math.max(0, snap.fluid - snap.intake / 1000);
  const s = 88 - deficit * 5 + (snap.intake > 0 ? 5 : 0);
  return Math.round(Math.min(96, Math.max(64, s)));
}

function tipFor(snap) {
  if (snap.intake > 0) return "Next time: drink 200 ml earlier";
  return "Next time: drink 250 ml earlier";
}

function setKnob(id, pos) {
  const knob = $(id);
  if (knob) knob.style.left = `${(pos * 100).toFixed(2)}%`;
}

function curvePoint(t, sweatBase) {
  const sweat = sweatBase + 0.45 * t + Math.sin(t * 18) * 0.1;
  const x = t * 300;
  const y = 56 - ((sweat - 0.95) / 1.15) * 46;
  return `${x.toFixed(1)} ${Math.max(6, Math.min(58, y)).toFixed(1)}`;
}

function drawCurve(snap) {
  const path = $("#sweat-curve-path");
  const rest = $("#sweat-curve-rest");
  if (!path || !rest) return;
  const sweatBase = hotDay ? 1.55 : 1.15;
  const steps = 48;
  let full = "";
  let done = "";
  const end = Math.max(snap.progress, 0.02);
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    full += `${i === 0 ? "M" : "L"}${curvePoint(t, sweatBase)}`;
    if (t <= end + 0.0001) done += `${done ? "L" : "M"}${curvePoint(t, sweatBase)}`;
  }
  rest.setAttribute("d", full);
  path.setAttribute("d", done);
}

function paintWearer() {
  const live = $("#live-wearer");
  const paired = $("#paired-wearer");
  const found = $("#pair-wearer");
  [live, paired, found].forEach((el) => {
    if (!el) return;
    el.hidden = !wearerName;
    text(el, wearerName);
  });
}

function setWearer(value) {
  wearerName = cleanName(value);
  const input = $("#wearer-name");
  if (input && document.activeElement !== input && input.value !== wearerName) input.value = wearerName;
  paintWearer();
  if (run && !run.finishedSnap) persistActive();
}

function setHot(on) {
  const next = Boolean(on);
  if (next === hotDay) {
    document.documentElement.dataset.hot = hotDay ? "1" : "0";
    return;
  }
  hotDay = next;
  document.documentElement.dataset.hot = hotDay ? "1" : "0";
  if (run && !run.finishedSnap) persistActive();
  if (current === "live" && run && !run.finishedSnap) paintLive(compute());
}

function paintLive(snap) {
  text($("#live-distance"), snap.distance.toFixed(1));
  text($("#live-pace"), formatPace(snap.pace));
  text($("#live-time"), formatClock(snap.elapsed));
  text($("#live-sweat"), `${snap.sweat.toFixed(1)} L/h`);
  text($("#live-sodium"), `${Math.round(snap.sodiumRate)} mg/h`);
  text($("#live-fluid"), `${snap.fluid.toFixed(2)} L`);

  const balanceEl = $("#live-balance");
  if (balanceEl) {
    text(balanceEl, formatBalance(snap.balance));
    if (lastBalance !== null && snap.balance > lastBalance + 0.02) {
      balanceEl.classList.remove("is-up");
      void balanceEl.offsetWidth;
      balanceEl.classList.add("is-up");
    }
    lastBalance = snap.balance;
  }

  const pos = hydroPos(snap, true);
  const meta = hydroMeta(pos);
  const label = $("#live-hydro-label");
  text(label, meta.text);
  label.classList.remove("is-opt", "is-soon", "is-low");
  label.classList.add(meta.cls);
  setKnob("#live-hydro-knob", pos);

  const pct = Math.min(96, Math.max(2, (snap.distance / DEMO_KM) * 100));
  const done = $("#route-done");
  const pin = $("#route-pin");
  if (done) done.style.width = `${pct}%`;
  if (pin) pin.style.left = `${pct}%`;

  const logged = snap.intake > 0;
  const drink = $("#live-drink");
  drink.classList.toggle("is-logged", logged);
  text($("#live-drink-kicker"), logged ? "Logged" : "Drink now:");
  text($("#live-drink-main"), `${DRINK_ML} ml with electrolytes`);
  text($("#live-station"), logged ? "Hydration updated" : stationLine(snap.distance));
  const chev = drink.querySelector(".chev");
  if (chev) chev.style.visibility = logged ? "hidden" : "visible";
  drawCurve(snap);
  paintWearer();
}

function paintAdvice() {
  if (!run) return;
  const snap = run.finishedSnap || compute(performance.now());
  text($("#advice-km"), `Live Run · km ${snap.distance.toFixed(1)}`);
  text($("#advice-station"), stationLine(snap.distance));
  text($("#advice-sweat"), `${snap.sweat.toFixed(1)} L/h`);
  text($("#advice-sodium"), `${Math.round(snap.sodiumRate)} mg/h`);
}

function paintSummary() {
  if (!run || !run.finishedSnap) return;
  const snap = run.finishedSnap;
  const pos = hydroPos(snap, false);
  const loss = `${snap.fluid.toFixed(1)} L`;
  text($("#sum-distance"), snap.distance.toFixed(1));
  text($("#sum-pace"), formatPace(snap.pace));
  text($("#sum-time"), formatClock(snap.elapsed));
  text($("#sum-sweat"), loss);
  text($("#sum-fluid"), loss);
  text($("#sum-sodium"), `${Math.round(snap.sodium)} mg`);
  text($("#sum-intake"), `${snap.intake} ml`);
  text($("#sum-score"), String(scoreOf(snap)));
  setKnob("#sum-knob", pos);
  const tip = $("#sum-tip span");
  if (tip) tip.textContent = tipFor(snap);
}

function paintActivity() {
  const list = $("#activity-list");
  const empty = $("#activity-empty");
  list.replaceChildren();
  if (!savedRuns.length) {
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  savedRuns.forEach((snap) => {
    const card = document.createElement("article");
    card.className = "card run-card";
    const top = document.createElement("div");
    top.className = "run-top";
    const kicker = document.createElement("div");
    kicker.className = "run-kicker";
    kicker.textContent = "Today";
    const score = document.createElement("div");
    score.className = "run-score";
    score.textContent = `${scoreOf(snap)} / 100`;
    top.append(kicker, score);
    const main = document.createElement("div");
    main.className = "run-main";
    main.textContent = `${snap.distance.toFixed(1)} km · ${formatPace(snap.pace)} /km · ${formatClock(snap.elapsed)}`;
    const meta = document.createElement("div");
    meta.className = "run-meta";
    meta.textContent = `Sweat ${snap.fluid.toFixed(1)} L · Sodium ${Math.round(snap.sodium)} mg · Drunk ${snap.intake} ml`;
    card.append(top, main, meta);
    list.appendChild(card);
  });
}

function renderChrome() {
  document.documentElement.dataset.screen = current;
  document.documentElement.dataset.hot = hotDay ? "1" : "0";
  const showTabs = ["home", "live", "summary", "activity", "plan", "profile"].includes(current);
  $("#tabbar").hidden = !showTabs;

  let tab = "home";
  if (current === "summary" || current === "activity") tab = "activity";
  else if (current === "plan") tab = "plan";
  else if (current === "profile") tab = "profile";
  $$(".tab").forEach((btn) => btn.classList.toggle("is-active", btn.dataset.tab === tab));

  const conn = $("#home-conn");
  const status = $("#home-status");
  const blurb = $("#home-blurb");
  const connectBtn = $("#home-connect");
  const startBtn = $("#home-start");
  if (connected) {
    conn.classList.add("is-on");
    text(status, "Connected");
    text(blurb, "Your patch is ready. You’ll get live drink advice during the run.");
    connectBtn.hidden = true;
  } else {
    conn.classList.remove("is-on");
    text(status, "Not connected");
    text(blurb, "Connect your patch to get live drink advice during your run.");
    connectBtn.hidden = false;
  }
  const inProgress = Boolean(run && !run.finishedSnap);
  text(startBtn, inProgress ? "Resume run" : "Start Run");

  const profile = $("#profile-conn");
  const profileStatus = $("#profile-status");
  profile.classList.toggle("is-on", connected);
  text(profileStatus, connected ? "Connected" : "Not connected");

  $$("[data-resume]").forEach((el) => {
    el.hidden = !inProgress;
  });
  paintWearer();
}

function navigate(next, dir) {
  if (next === current) {
    renderChrome();
    return;
  }
  if (current === "pair") {
    window.clearTimeout(foundTimer);
    window.clearTimeout(pairTimer);
  }
  const app = $("#app");
  app.classList.toggle("is-back", dir < 0);
  app.classList.toggle("is-fade", dir === 0);
  $$(".screen.is-leave").forEach((el) => el.classList.remove("is-leave"));

  const prevEl = $(`#screen-${current}`);
  const nextEl = $(`#screen-${next}`);
  nextEl.classList.remove("is-on", "is-leave");
  void nextEl.offsetWidth;
  prevEl.classList.remove("is-on");
  prevEl.classList.add("is-leave");
  prevEl.inert = true;
  prevEl.setAttribute("aria-hidden", "true");
  nextEl.inert = false;
  nextEl.removeAttribute("aria-hidden");
  nextEl.classList.add("is-on");
  current = next;

  const scroller = nextEl.querySelector(".scroll");
  if (scroller) scroller.scrollTop = 0;

  if (next === "pair") armPairShow();
  if (next === "paired") replayPaired();
  if (next === "live" && run && !run.finishedSnap) paintLive(compute(performance.now()));
  if (next === "advice") paintAdvice();
  if (next === "summary") paintSummary();
  if (next === "activity") paintActivity();
  if (next !== "live") closeMenu();
  renderChrome();
}

function replayPaired() {
  const el = $("#screen-paired");
  el.classList.remove("play");
  void el.offsetWidth;
  el.classList.add("play");
}

function clearPairLink() {
  window.clearTimeout(pairLinkTimer);
  pairLinkTimer = 0;
  pairLinkAuto = false;
  startLiveAfterPair = false;
}

function armPairShow() {
  window.clearTimeout(pairTimer);
  window.clearTimeout(foundTimer);
  const btn = $("#pair-go");
  btn.disabled = false;
  btn.textContent = "Pair";
  const radar = $("#radar");
  radar.classList.remove("is-locking", "is-found");
  const status = $("#pair-status");
  status.classList.remove("is-found");
  text($("#pair-status-text"), "Searching…");
  foundTimer = window.setTimeout(() => {
    if (current !== "pair") return;
    radar.classList.add("is-found");
    status.classList.add("is-found");
    text($("#pair-status-text"), "Smart Plaster found");
    haptic([12, 40, 16]);
  }, 2200);
}

function beginPair() {
  const btn = $("#pair-go");
  if (btn.disabled) return;
  const goLive = pairLinkAuto;
  pairLinkAuto = false;
  startLiveAfterPair = false;
  btn.disabled = true;
  btn.textContent = "Pairing…";
  $("#radar").classList.add("is-locking");
  const typed = $("#wearer-name");
  if (typed) setWearer(typed.value);
  pairTimer = window.setTimeout(() => {
    connected = true;
    btn.disabled = false;
    btn.textContent = "Pair";
    $("#radar").classList.remove("is-locking");
    window.clearTimeout(foundTimer);
    haptic([12, 40, 16]);
    if (goLive) {
      startRun();
      navigate("live", 1);
      return;
    }
    navigate("paired", 1);
  }, 900);
}

function startRun() {
  clearFinishHold();
  const typed = $("#wearer-name");
  if (typed && document.activeElement === typed) setWearer(typed.value);
  run = {
    startedAt: Date.now(),
    intakeMl: 0,
    alerted: false,
    finishedSnap: null
  };
  lastBalance = null;
  persistActive();
}

function clearFinishHold() {
  window.clearTimeout(finishHoldTimer);
  finishHoldTimer = 0;
}

function finishRun() {
  clearFinishHold();
  if (!run || run.finishedSnap) {
    navigate("summary", 1);
    return;
  }
  run.finishedSnap = compute();
  run.alerted = true;
  clearStored();
  closeAlert(true);
  closeShowAlert();
  navigate("summary", 1);
}

function armFinishHold() {
  if (finishHoldTimer || !run || run.finishedSnap) return;
  if (current !== "live") return;
  if (compute().distance < DEMO_KM) return;
  finishHoldTimer = window.setTimeout(() => {
    finishHoldTimer = 0;
    if (!run || run.finishedSnap) return;
    if (current !== "live") return;
    if (compute().distance < DEMO_KM) return;
    finishRun();
  }, 2000);
}

function saveRun() {
  if (run && run.finishedSnap) savedRuns.unshift(Object.assign({}, run.finishedSnap));
  run = null;
  clearStored();
  connected = false;
  closeAlert(true);
  closeShowAlert();
  navigate("home", 0);
  toast("Run saved");
}

function fullReset() {
  window.clearTimeout(alertLinkTimer);
  clearFinishHold();
  clearPairLink();
  clearStored();
  connected = false;
  run = null;
  savedRuns = [];
  hotDay = false;
  lastBalance = null;
  closeAlert(true);
  closeShowAlert();
  closeMenu();
  window.clearTimeout(pairTimer);
  window.clearTimeout(foundTimer);
  const btn = $("#pair-go");
  if (btn) {
    btn.disabled = false;
    btn.textContent = "Pair";
  }
  $("#radar").classList.remove("is-locking", "is-found");
  paintActivity();
  if (current !== "home") navigate("home", -1);
  else renderChrome();
  toast("Demo restarted");
}

function restartLap() {
  window.clearTimeout(alertLinkTimer);
  clearFinishHold();
  closeShowAlert();
  closeAlert(true);
  connected = true;
  if (!run || run.finishedSnap) startRun();
  else {
    run.startedAt = Date.now();
    run.intakeMl = 0;
    run.alerted = false;
    run.finishedSnap = null;
    lastBalance = null;
    persistActive();
  }
  if (current !== "live") navigate("live", 0);
  else {
    paintLive(compute(performance.now()));
    renderChrome();
  }
}

function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.classList.add("is-on");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove("is-on"), 1600);
}

function openAlert() {
  if (!run || run.finishedSnap) return;
  const snap = compute();
  text($("#alert-station"), stationLine(snap.distance));
  const backdrop = $("#alert-backdrop");
  const sheet = $("#alert");
  backdrop.classList.add("is-on");
  sheet.classList.add("is-on");
  sheet.classList.remove("is-buzz");
  void sheet.offsetWidth;
  sheet.classList.add("is-buzz");
  haptic([18, 36, 18, 36, 28]);
}

function closeAlert(immediate) {
  $("#alert-backdrop").classList.remove("is-on");
  const sheet = $("#alert");
  sheet.classList.remove("is-on");
  if (immediate) sheet.classList.remove("is-buzz");
}

function openShowAlert() {
  const el = $("#show-alert");
  const card = $("#show-alert-card");
  const sub = $("#show-alert-sub");
  text(sub, wearerName ? `${wearerName} · 250 ml with electrolytes` : "250 ml with electrolytes");
  el.classList.add("is-on");
  card.classList.remove("is-buzz");
  void card.offsetWidth;
  card.classList.add("is-buzz");
  haptic([20, 40, 20, 50, 30]);
  beep(880);
}

function closeShowAlert() {
  $("#show-alert").classList.remove("is-on");
  $("#show-alert-card").classList.remove("is-buzz");
}

function fireShowAlert() {
  if (!run || run.finishedSnap) {
    connected = true;
    startRun();
    if (current !== "live") navigate("live", 1);
  }
  run.alerted = true;
  openShowAlert();
}

function confirmDrink() {
  if (run && !run.finishedSnap) {
    run.intakeMl += DRINK_ML;
    run.alerted = true;
  }
  closeShowAlert();
  if (current === "live" && run && !run.finishedSnap) paintLive(compute());
  beep(660);
}

function openAdvice() {
  if (run) run.alerted = true;
  closeAlert(false);
  closeShowAlert();
  navigate("advice", 1);
}

function openMenu() {
  $("#menu-backdrop").classList.add("is-on");
  $("#menu").classList.add("is-on");
}

function closeMenu() {
  $("#menu-backdrop").classList.remove("is-on");
  $("#menu").classList.remove("is-on");
}

function bindPress(el, { onLong, onDouble, longMs }) {
  if (!el) return;
  let timer = 0;
  let longFired = false;
  let lastUp = 0;
  el.addEventListener("pointerdown", (event) => {
    if (event.button && event.button !== 0) return;
    longFired = false;
    try { el.setPointerCapture(event.pointerId); } catch (err) { /* ignore */ }
    timer = window.setTimeout(() => {
      longFired = true;
      if (onLong) onLong();
    }, longMs || 550);
  });
  el.addEventListener("pointerup", () => {
    window.clearTimeout(timer);
    if (longFired) return;
    const now = performance.now();
    if (onDouble && now - lastUp < 340) {
      lastUp = 0;
      onDouble();
    } else lastUp = now;
  });
  el.addEventListener("pointercancel", () => window.clearTimeout(timer));
  el.addEventListener("contextmenu", (event) => event.preventDefault());
}

function bindTripleTap(el, fn) {
  if (!el) return;
  let taps = [];
  el.addEventListener("pointerup", () => {
    const now = performance.now();
    taps = taps.filter((stamp) => now - stamp < 520);
    taps.push(now);
    if (taps.length >= 3) {
      taps = [];
      fn();
    }
  });
}

function frame() {
  rafId = requestAnimationFrame(frame);
  if (!run || run.finishedSnap) return;
  const snap = compute();
  if (current === "live") paintLive(snap);
  if (snap.distance >= DEMO_KM && current === "live") armFinishHold();
}

function hashQuery() {
  const raw = (location.hash || "").replace(/^#/, "").replace(/^\//, "");
  return new URLSearchParams(raw);
}

function readLinkFlag(name) {
  if (new URLSearchParams(location.search).has(name)) return true;
  const raw = (location.hash || "").replace(/^#/, "").replace(/^\//, "");
  if (!raw) return false;
  const head = raw.split(/[?&]/)[0];
  if (head === name) return true;
  return hashQuery().has(name);
}

function linkName() {
  const fromSearch = new URLSearchParams(location.search).get("name");
  if (fromSearch) return fromSearch;
  return hashQuery().get("name");
}

function syncProjector() {
  const params = new URLSearchParams(location.search);
  const hash = (location.hash || "").replace(/^#/, "");
  const asked = params.has("projector") || hash === "projector";
  const wide = window.matchMedia("(min-width: 900px)").matches;
  const landscape = window.matchMedia("(orientation: landscape) and (min-width: 700px)").matches;
  document.documentElement.classList.toggle("is-projector", Boolean(asked || wide || landscape));
}

function showAlertSoon() {
  window.clearTimeout(alertLinkTimer);
  alertLinkTimer = window.setTimeout(() => {
    if (run && !run.finishedSnap) {
      run.alerted = true;
      openShowAlert();
    }
  }, 400);
}

function resumeStored(data, givenName) {
  run = {
    startedAt: data.startedAt,
    intakeMl: data.intakeMl || 0,
    alerted: false,
    finishedSnap: null
  };
  wearerName = givenName ? cleanName(givenName) : cleanName(data.name || "");
  hotDay = readLinkFlag("hot") || Boolean(data.hot);
  connected = true;
  lastBalance = null;
  const input = $("#wearer-name");
  if (input) input.value = wearerName;
  persistActive();
}

function applyDeepLink() {
  const givenName = linkName();
  syncProjector();
  const alert = readLinkFlag("alert");
  const demo = readLinkFlag("demo");
  const pair = readLinkFlag("pair");
  /* ?pair / #pair always wins, even with a stored run or other flags. */
  if (pair) {
    clearStored();
    run = null;
    connected = false;
    wearerName = "";
    if (givenName) setWearer(givenName);
    if (readLinkFlag("hot")) hotDay = true;
    pairLinkAuto = true;
    navigate("pair", 1);
    return;
  }
  const stored = readStored();
  if (stored) {
    resumeStored(stored, givenName);
    navigate("live", 1);
    if (alert) showAlertSoon();
    return;
  }
  if (givenName) setWearer(givenName);
  if (readLinkFlag("hot")) hotDay = true;
  if (alert || demo) {
    connected = true;
    startRun();
    navigate("live", 1);
    if (alert) showAlertSoon();
  }
}

function bind() {
  $("#home-logo").addEventListener("click", () => {
    if (suppressLogoClick) {
      suppressLogoClick = false;
      return;
    }
    fullReset();
  });
  bindPress($("#home-logo"), {
    onLong: () => {
      suppressLogoClick = true;
      fireShowAlert();
    }
  });
  bindPress($("#live-logo"), {
    onLong: () => fireShowAlert(),
    onDouble: () => fireShowAlert()
  });
  bindTripleTap($("#live-title"), () => setHot(!hotDay));
  bindPress($("#live-distance-stat"), {
    longMs: 600,
    onLong: () => restartLap()
  });

  $("#home-connect").addEventListener("click", () => navigate("pair", 1));
  $("#home-start").addEventListener("click", () => {
    if (run && !run.finishedSnap) {
      navigate("live", 1);
      return;
    }
    if (!connected) {
      navigate("pair", 1);
      return;
    }
    startRun();
    navigate("live", 1);
  });

  const nameInput = $("#wearer-name");
  nameInput.addEventListener("input", () => {
    wearerName = String(nameInput.value || "").replace(/[\u0000-\u001F]/g, "").slice(0, 32);
    paintWearer();
  });
  nameInput.addEventListener("change", () => setWearer(nameInput.value));
  nameInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") nameInput.blur();
  });

  $("#pair-back").addEventListener("click", () => {
    clearPairLink();
    navigate("home", -1);
  });
  $("#pair-go").addEventListener("click", beginPair);
  $("#paired-start").addEventListener("click", () => {
    if (!(run && !run.finishedSnap)) startRun();
    navigate("live", 1);
  });

  $("#live-finish").addEventListener("click", finishRun);
  $("#live-menu").addEventListener("click", () => {
    if ($("#menu").classList.contains("is-on")) closeMenu();
    else openMenu();
  });
  $("#live-drink").addEventListener("click", () => openAdvice());

  $("#advice-back").addEventListener("click", () => navigate("live", -1));
  $("#advice-gotit").addEventListener("click", () => {
    if (run && !run.finishedSnap && run.intakeMl === 0) {
      run.intakeMl = DRINK_ML;
      persistActive();
    }
    navigate("live", -1);
  });

  $("#summary-save").addEventListener("click", saveRun);

  $$(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const name = btn.dataset.tab;
      if (name === "activity" && run && run.finishedSnap) {
        if (current !== "summary") navigate("summary", 0);
        return;
      }
      if (name === current) return;
      navigate(name, 0);
    });
  });

  $$("[data-resume]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (run && !run.finishedSnap) navigate("live", 1);
    });
  });

  $("#alert-open").addEventListener("click", openAdvice);
  $("#alert-later").addEventListener("click", () => closeAlert(false));
  $("#alert-backdrop").addEventListener("click", () => closeAlert(false));
  $("#alert-card").addEventListener("click", (event) => {
    if (event.target.closest("#alert-later")) return;
    if (event.target.closest("#alert-open")) return;
    openAdvice();
  });
  $("#show-alert-confirm").addEventListener("click", confirmDrink);

  $("#menu-restart").addEventListener("click", fullReset);
  $("#menu-close").addEventListener("click", closeMenu);
  $("#menu-backdrop").addEventListener("click", closeMenu);

  document.addEventListener("pointerdown", () => {
    try {
      const ctx = audioContext();
      if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
    } catch (err) { /* ignore */ }
  }, { once: true });
}

document.documentElement.dataset.build = BUILD;

bind();
renderChrome();
applyDeepLink();
rafId = requestAnimationFrame(frame);
syncProjector();
window.addEventListener("resize", syncProjector);

if ("serviceWorker" in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let ignoreOneChange = sessionStorage.getItem("sp-sw-reload") === "1";
  if (ignoreOneChange) sessionStorage.removeItem("sp-sw-reload");
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) return;
    if (ignoreOneChange) {
      ignoreOneChange = false;
      return;
    }
    if (sessionStorage.getItem("sp-sw-reload") === "1") return;
    sessionStorage.setItem("sp-sw-reload", "1");
    window.location.reload();
  });
  navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).catch(() => {
    /* Offline support is optional if registration is blocked. */
  });
}
