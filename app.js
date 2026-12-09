"use strict";

const DRINK_ML = 250;
const ALERT_AFTER_MS = 4000;
const BASE_ELAPSED = 43 * 60 + 50;
const BASE_DISTANCE = 8.4;
const BASE_FLUID = 0.8;
const BASE_SODIUM = 710;
const PACE_BASE = 312;
/* Totals climb a little faster than wall-clock so a short demo still moves. */
const PHYS = 8;

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

let current = "home";
let connected = false;
let run = null;
let savedRuns = [];
let pairTimer = 0;
let toastTimer = 0;
let rafId = 0;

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

function nextStation(km) {
  return Math.floor(km / 5) * 5 + 5;
}

function stationLine(km) {
  return `at the next station (km ${nextStation(km)})`;
}

function haptic(pattern) {
  try {
    if (typeof navigator.vibrate === "function") navigator.vibrate(pattern);
  } catch (err) {
    /* iOS Safari has no vibrate. The on-screen shake covers it. */
  }
}

function compute(now) {
  const dt = Math.max(0, (now - run.t0) / 1000);
  const pace = PACE_BASE + Math.sin(dt / 2.8) * 6 + Math.sin(dt * 0.85) * 2;
  const distance = BASE_DISTANCE + dt / PACE_BASE;
  const sweat = 1.1 + Math.min(0.2, dt / 90) + Math.sin(dt / 3.1) * 0.07;
  const sodiumRate = 820 + Math.min(50, dt * 0.7) + Math.sin(dt / 2.5) * 24;
  const fluid = BASE_FLUID + (1.1 * dt * PHYS) / 3600;
  const sodium = BASE_SODIUM + (820 * dt * PHYS) / 3600;
  const elapsed = BASE_ELAPSED + dt;
  return {
    dt,
    elapsed,
    distance,
    pace,
    sweat,
    sodiumRate,
    fluid,
    sodium,
    intake: run.intakeMl
  };
}

function hydroPos(snap, wobble) {
  const extra = Math.max(0, snap.fluid - BASE_FLUID);
  const drank = snap.intake > 0 ? 0.07 : 0;
  const wave = wobble ? Math.sin(snap.dt / 4.5) * 0.032 : 0;
  return Math.min(0.9, Math.max(0.22, 0.6 + extra * 0.85 - drank + wave));
}

function hydroMeta(pos) {
  if (pos < 0.46) return { text: "Low", cls: "is-low" };
  if (pos > 0.76) return { text: "Drink soon", cls: "is-soon" };
  return { text: "Optimal", cls: "is-opt" };
}

function scoreOf(pos) {
  return Math.min(94, Math.max(62, Math.round(104 - pos * 36)));
}

function tipFor(snap) {
  if (snap.intake > 0) return "Next time: drink 200 ml earlier";
  return "Next time: drink 250 ml earlier";
}

function setKnob(id, pos) {
  const knob = $(id);
  if (knob) knob.style.left = `${(pos * 100).toFixed(2)}%`;
}

function paintLive(snap) {
  text($("#live-distance"), snap.distance.toFixed(1));
  text($("#live-pace"), formatPace(snap.pace));
  text($("#live-time"), formatClock(snap.elapsed));
  text($("#live-sweat"), `${snap.sweat.toFixed(1)} L/h`);
  text($("#live-sodium"), `${Math.round(snap.sodiumRate)} mg/h`);
  text($("#live-fluid"), `${snap.fluid.toFixed(2)} L`);
  text($("#live-station"), stationLine(snap.distance));

  const pos = hydroPos(snap, true);
  const meta = hydroMeta(pos);
  const label = $("#live-hydro-label");
  text(label, meta.text);
  label.classList.remove("is-opt", "is-soon", "is-low");
  label.classList.add(meta.cls);
  setKnob("#live-hydro-knob", pos);

  const pct = Math.min(94, (snap.distance / 16) * 100);
  const done = $("#route-done");
  const pin = $("#route-pin");
  if (done) done.style.width = `${pct}%`;
  if (pin) pin.style.left = `${pct}%`;

  const logged = snap.intake > 0;
  const drink = $("#live-drink");
  drink.classList.toggle("is-logged", logged);
  text($("#live-drink-kicker"), logged ? "Logged" : "Drink now:");
  text($("#live-drink-main"), logged ? `${DRINK_ML} ml with electrolytes` : `${DRINK_ML} ml with electrolytes`);
  text($("#live-station"), logged ? "Hydration updated" : stationLine(snap.distance));
  const chev = drink.querySelector(".chev");
  if (chev) chev.style.visibility = logged ? "hidden" : "visible";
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
  text($("#sum-distance"), snap.distance.toFixed(1));
  text($("#sum-pace"), formatPace(snap.pace));
  text($("#sum-time"), formatClock(snap.elapsed));
  text($("#sum-fluid"), `${snap.fluid.toFixed(1)} L`);
  text($("#sum-sodium"), `${Math.round(snap.sodium)} mg`);
  text($("#sum-intake"), `${snap.intake} ml`);
  text($("#sum-score"), String(scoreOf(pos)));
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
    const pos = hydroPos(snap, false);
    const card = document.createElement("article");
    card.className = "card run-card";
    const top = document.createElement("div");
    top.className = "run-top";
    const kicker = document.createElement("div");
    kicker.className = "run-kicker";
    kicker.textContent = "Today";
    const score = document.createElement("div");
    score.className = "run-score";
    score.textContent = `${scoreOf(pos)} / 100`;
    top.append(kicker, score);
    const main = document.createElement("div");
    main.className = "run-main";
    main.textContent = `${snap.distance.toFixed(1)} km · ${formatPace(snap.pace)} /km · ${formatClock(snap.elapsed)}`;
    const meta = document.createElement("div");
    meta.className = "run-meta";
    meta.textContent = `Fluid loss ${snap.fluid.toFixed(1)} L · Sodium ${Math.round(snap.sodium)} mg`;
    card.append(top, main, meta);
    list.appendChild(card);
  });
}

function renderChrome() {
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
}

function navigate(next, dir) {
  if (next === current) {
    renderChrome();
    return;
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

  if (next === "pair") resetPair();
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

function resetPair() {
  window.clearTimeout(pairTimer);
  const btn = $("#pair-go");
  btn.disabled = false;
  btn.textContent = "Pair";
  $("#radar").classList.remove("is-locking");
}

function beginPair() {
  const btn = $("#pair-go");
  if (btn.disabled) return;
  btn.disabled = true;
  btn.textContent = "Pairing…";
  $("#radar").classList.add("is-locking");
  pairTimer = window.setTimeout(() => {
    connected = true;
    resetPair();
    haptic([12, 40, 16]);
    navigate("paired", 1);
  }, 900);
}

function startRun() {
  run = {
    t0: performance.now(),
    intakeMl: 0,
    alerted: false,
    finishedSnap: null
  };
}

function finishRun() {
  if (!run || run.finishedSnap) {
    navigate("summary", 1);
    return;
  }
  run.finishedSnap = compute(performance.now());
  run.alerted = true;
  closeAlert(true);
  navigate("summary", 1);
}

function saveRun() {
  if (run && run.finishedSnap) {
    savedRuns.unshift(Object.assign({}, run.finishedSnap));
  }
  run = null;
  connected = false;
  closeAlert(true);
  navigate("home", 0);
  toast("Run saved");
}

function fullReset() {
  connected = false;
  run = null;
  savedRuns = [];
  closeAlert(true);
  closeMenu();
  resetPair();
  paintActivity();
  if (current !== "home") navigate("home", -1);
  else renderChrome();
  toast("Demo restarted");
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
  const snap = compute(performance.now());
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

function openAdvice() {
  if (run) run.alerted = true;
  closeAlert(false);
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

function frame(now) {
  rafId = requestAnimationFrame(frame);
  if (!run || run.finishedSnap) return;
  if (current === "live") paintLive(compute(now));
  if (!run.alerted && connected && now - run.t0 >= ALERT_AFTER_MS && current === "live") {
    run.alerted = true;
    openAlert();
  }
}

function bind() {
  $("#home-logo").addEventListener("click", fullReset);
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

  $("#pair-back").addEventListener("click", () => {
    resetPair();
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
  $("#live-drink").addEventListener("click", () => {
    if (!run || run.intakeMl > 0) {
      openAdvice();
      return;
    }
    openAdvice();
  });

  $("#advice-back").addEventListener("click", () => navigate("live", -1));
  $("#advice-gotit").addEventListener("click", () => {
    if (run && run.intakeMl === 0 && !run.finishedSnap) run.intakeMl = DRINK_ML;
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

  $("#menu-restart").addEventListener("click", fullReset);
  $("#menu-close").addEventListener("click", closeMenu);
  $("#menu-backdrop").addEventListener("click", closeMenu);
}

function registerWorker() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).catch(() => {
    /* Offline support is optional if registration is blocked. */
  });
}

bind();
renderChrome();
rafId = requestAnimationFrame(frame);
registerWorker();
