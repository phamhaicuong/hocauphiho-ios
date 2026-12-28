const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

const src = fs.readFileSync(process.argv[2], "utf8");

// Minimal DOM + Browser mock faithful to hocauphiho.app
let nowMs = 1000;
const rafQueue = [];
const timeouts = [];
const intervals = [];
const dispatchedKeys = [];
const clicks = [];

class FakeEl {
  constructor(tag, attrs = {}) {
    this.tagName = tag.toUpperCase();
    this.id = attrs.id || "";
    this.className = attrs.className || "";
    this.dataset = { ...(attrs.dataset || {}) };
    this.disabled = !!attrs.disabled;
    this.hidden = !!attrs.hidden;
    this.textContent = attrs.textContent || "";
    this.title = attrs.title || "";
    this.style = {};
    this.children = [];
    this.listeners = {};
    this.checked = !!attrs.checked;
    this.value = attrs.value ?? "";
    this.onClick = attrs.onClick || null;
    this.classList = {
      add: (c) => {
        const s = new Set(this.className.split(/\s+/).filter(Boolean));
        s.add(c);
        this.className = [...s].join(" ");
      },
      remove: (c) => {
        this.className = this.className.split(/\s+/).filter((x) => x && x !== c).join(" ");
      },
      toggle: (c, force) => {
        const has = this.classList.contains(c);
        const next = force === undefined ? !has : !!force;
        if (next) this.classList.add(c);
        else this.classList.remove(c);
      },
      contains: (c) => this.className.split(/\s+/).filter(Boolean).includes(c),
    };
  }
  getAttribute(k) {
    if (k === "title") return this.title;
    return this[k] ?? null;
  }
  setAttribute(k, v) {
    this[k] = v;
  }
  addEventListener(ev, fn) {
    (this.listeners[ev] = this.listeners[ev] || []).push(fn);
  }
  appendChild(ch) {
    this.children.push(ch);
    return ch;
  }
  click() {
    if (this.disabled) return;
    clicks.push({ id: this.id, act: this.dataset.act, k: this.dataset.k, dId: this.dataset.id, txt: this.textContent });
    if (this.onClick) this.onClick(this);
    for (const fn of this.listeners.click || []) fn({ stopPropagation() {}, target: this });
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 100, height: 100 };
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => {
      for (const c of n.children) {
        if (matchesSel(c, sel)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
}

function matchesSel(el, sel) {
  // Handle comma-separated selectors
  if (sel.includes(",")) return sel.split(",").some((s) => matchesSel(el, s.trim()));
  // Only check the final compound selector (parent scoping handled by container or simple match)
  const parts = sel.trim().split(/\s+/);
  const last = parts[parts.length - 1];
  if (last.includes(":not([disabled])") && el.disabled) return false;
  if (last.includes(':not([data-act="kc-khoe"])') && el.dataset.act === "kc-khoe") return false;
  const cleaned = last.replace(/:not\([^)]+\)/g, "");
  const tagM = cleaned.match(/^([a-z0-9]+)/i);
  if (tagM && el.tagName.toLowerCase() !== tagM[1].toLowerCase()) return false;
  const clsMs = [...cleaned.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
  for (const m of clsMs) if (!el.classList.contains(m[1])) return false;
  const attrMs = [...cleaned.matchAll(/\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/g)];
  for (const m of attrMs) {
    const [, k, v] = m;
    const actual = k.startsWith("data-") ? el.dataset[k.slice(5)] : el[k];
    if (v !== undefined) {
      if (String(actual ?? "") !== v) return false;
    } else if (!actual) return false;
  }
  return true;
}

const byId = new Map();
const reg = (el) => {
  if (el.id) byId.set(el.id, el);
  return el;
};

const overlay = reg(new FakeEl("section", { id: "overlay", className: "hidden" }));
const panelBody = reg(new FakeEl("div", { id: "panel-body" }));
const panelClose = reg(new FakeEl("button", { id: "panel-close", onClick: () => { overlay.classList.add("hidden"); panelBody.children = []; } }));
const kcXem = reg(new FakeEl("div", { id: "kc-xem", className: "hidden" }));
const kcDong = reg(new FakeEl("button", { id: "kc-dong", onClick: () => kcXem.classList.add("hidden") }));
const ctHop = reg(new FakeEl("div", { id: "ct-hop", hidden: true }));
const statusEl = reg(new FakeEl("div", { id: "status" }));
const toastsEl = reg(new FakeEl("div", { id: "toasts" }));
const gMoiEl = reg(new FakeEl("div", { id: "g-moi" }));
const btnMix = reg(new FakeEl("button", { id: "btn-mix" }));
const btnXa = reg(new FakeEl("button", { id: "btn-xa" }));
const btnSound = reg(new FakeEl("button", { id: "btn-sound", textContent: "🔊" }));
const helperStatus = reg(new FakeEl("div", { id: "cc-helper-status" }));
const body = new FakeEl("body");
const head = new FakeEl("head");

const storage = new Map();
storage.set("cauca_helper_cfg_v1", JSON.stringify({
  biteSpeed: 3, autoHook: true, perfectHook: true, vipBoost: true,
  oneHit: true, noSnap: true, autoCast: true, autoXa: true, minimized: false
}));
storage.set("caudai_dai_v1", JSON.stringify({ pondId: "thuyquai" }));

const doc = {
  readyState: "complete",
  hidden: false,
  body,
  head,
  getElementById: (id) => byId.get(id) || null,
  createElement: (tag) => {
    const e = new FakeEl(tag);
    if (tag === "canvas") e.getContext = () => ({ fillRect() {}, strokeRect() {}, fillText() {} });
    return e;
  },
  querySelector: (sel) => {
    if (sel.startsWith("#panel-body ")) {
      if (sel.includes(".catch .btns") && !panelBody.hasCatch) return null;
      return panelBody.querySelector(sel.replace("#panel-body ", ""));
    }
    if (sel === 'button[data-panel="shop"]') return new FakeEl("button");
    if (sel === 'button[data-panel="pond"]') return new FakeEl("button");
    return null;
  },
  querySelectorAll: (sel) => {
    if (sel.startsWith("#panel-body ")) return panelBody.querySelectorAll(sel.replace("#panel-body ", ""));
    return [];
  },
};

const sandbox = {
  console,
  Math,
  Date,
  Object,
  Array,
  String,
  Number,
  Boolean,
  JSON,
  Set,
  Map,
  RegExp,
  Error,
  performance: { now: () => nowMs },
  localStorage: {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
  },
  KeyboardEvent: class { constructor(t, opts) { this.type = t; Object.assign(this, opts); } },
  document: doc,
  requestAnimationFrame: (fn) => rafQueue.push(fn),
  setTimeout: (fn, ms) => { timeouts.push({ at: nowMs + (ms || 0), fn }); return timeouts.length; },
  setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
  clearInterval: () => {},
  clearTimeout: () => {},
  addEventListener: () => {},
  dispatchEvent: (ev) => dispatchedKeys.push({ type: ev.type, code: ev.code, t: nowMs }),
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

function flushTime(ms) {
  const target = nowMs + ms;
  while (true) {
    let nextIdx = -1;
    let nextAt = Infinity;
    for (let i = 0; i < timeouts.length; i++) {
      if (timeouts[i].at <= target && timeouts[i].at < nextAt) {
        nextAt = timeouts[i].at;
        nextIdx = i;
      }
    }
    if (nextIdx === -1) break;
    nowMs = Math.max(nowMs, nextAt);
    const item = timeouts.splice(nextIdx, 1)[0];
    item.fn();
  }
  nowMs = target;
}

function stepTick(advanceMs = 100) {
  flushTime(advanceMs);
  const fns = rafQueue.splice(0);
  for (const fn of fns) fn();
}

// 1. Boot content.js before game objects exist
vm.runInNewContext(src, sandbox, { filename: "content.js" });

// 2. Simulate game creating CC_Pond, CC_Game, CC_G, CC_FightProto (should trigger trapProp!)
const pond = { suitor: null, wave: 0.6, food: 0.5, fish: 0.3, spook: 0, q: 1 };
pond.hookChance = () => ({ p: 0.5, early: true, late: false });
pond.update = () => ({ mouth: false });
pond.tick = () => {};

let netCalls = 0;
const game = { input: {}, holding: () => true, net: () => { netCalls++; } };
game.paceStep = () => {};

const G = { floatX: 4.9, spotX: 5.0, state: "hand", power: 0, xa: false, rig: { kind: "cau", baits: [0.02, 0.02], baitLeft: [1, 1] }, fly: { x1: 3.0 }, sol: { leadOnBottom: false }, fight: null, fightTime: 0 };
G.tooDeep = false;

class Fight {
  constructor() {
    this.w = 10; this.vip = false;
    this.stamina = 0.8; this.fx = 5; this.fy = -1; this.lat = 1.5; this.latV = 0.9;
    this.votTruot = 2; this.quayT = 1; this.landable = false;
    this.loi = { bao: 1, t: 2 }; this.kl = { khe: "da", nhayT: 1, sapNhay: 1, toiKhe: 1 };
  }
}
Fight.prototype.update = function () { return ["snap", "escape", "ok"]; };
Fight.prototype.tryNet = function () { return this.landable; };

// Setup window.PH mock matching hocauphiho.app
let xaState = { active: false, phase: "CAM_CAN", kep: false, throws: [] };
let keoDayTha = false;
const phUI = {
  current: null,
  open(name) {
    this.current = name;
    overlay.classList.remove("hidden");
    panelBody.children = [];
    panelBody.hasCatch = false;
    if (name === "pond") {
      panelBody.appendChild(new FakeEl("button", { dataset: { act: "buyticket", id: "rophi" } }));
      panelBody.appendChild(new FakeEl("button", {
        dataset: { act: "buyticket", id: "thuyquai" },
        onClick: () => { sandbox.PH.P.ca.active = true; phUI.open("map"); },
      }));
    } else if (name === "map") {
      panelBody.appendChild(new FakeEl("button", {
        dataset: { act: "pick", id: "12" },
        onClick: () => phUI.open("setup"),
      }));
    } else if (name === "setup") {
      panelBody.appendChild(new FakeEl("button", {
        dataset: { act: "setupdone" },
        onClick: () => phUI.open("mix"),
      }));
    } else if (name === "mix") {
      // Mix modal opened by setupdone
    }
  },
  onAction(act) {
    if (act === "buyleaders" && sandbox.PH.P.money >= 40) {
      sandbox.PH.P.money -= 40;
      sandbox.PH.P.leaders += 10;
    }
  },
};

sandbox.PH = {
  P: {
    pondId: "thuyquai",
    money: 500,
    leaders: 0,
    ca: { active: false, o: 12 },
    bowls: { cau: { portions: 10 }, xa: { portions: 0 } },
    kieuXa: "thia",
  },
  UI: phUI,
  KeoDay: { dangTha: () => keoDayTha },
  ThachDau: { chan: () => false },
  XaO: {
    dang: () => xaState.active,
    ten: () => xaState.phase,
    dungKep: () => xaState.kep,
    chonCach: (c) => { xaState.kep = c === "kep"; sandbox.PH.P.kieuXa = c; },
    khoa: () => (sandbox.PH.P.bowls.xa.portions > 0 ? "" : "het"),
    lay: () => {
      if (sandbox.PH.P.bowls.xa.portions <= 0) return false;
      xaState.active = true;
      xaState.phase = "LAY_CAY_XA";
      return true;
    },
    nem: (pwr) => {
      xaState.throws.push(pwr);
      pond.food += 2.2;
      xaState.phase = "THEO_MOI";
      return true;
    },
    huy: () => {
      xaState.active = false;
      xaState.phase = "CAM_CAN";
    },
  },
};

btnXa.onClick = () => { if (xaState.kep) G.xa = !G.xa; };
btnMix.onClick = () => {
  phUI.current = "mix";
  overlay.classList.remove("hidden");
  panelBody.children = [];
  let kind = "cau";
  let missingBought = false;
  const renderMix = () => {
    panelBody.children = [];
    panelBody.appendChild(new FakeEl("button", {
      dataset: { act: "mkind", k: "cau" },
      className: kind === "cau" ? "good" : "",
      onClick: () => { kind = "cau"; renderMix(); },
    }));
    panelBody.appendChild(new FakeEl("button", {
      dataset: { act: "mkind", k: "xa" },
      className: kind === "xa" ? "good" : "",
      onClick: () => { kind = "xa"; renderMix(); },
    }));
    panelBody.appendChild(new FakeEl("button", {
      dataset: { act: "mrecipe", i: "1" },
      className: "tm-gy",
      textContent: kind === "xa" ? "🌫 Bài xả chuẩn" : "Bài câu chuẩn",
      onClick: () => {
        if (!missingBought) {
          panelBody.appendChild(new FakeEl("button", {
            dataset: { act: "mmuathieu" },
            className: "good",
            onClick: () => { missingBought = true; renderMix(); },
          }));
        }
        panelBody.appendChild(new FakeEl("button", {
          dataset: { act: "mdo" },
          className: missingBought ? "good" : "",
          onClick: () => { sandbox.PH.P.bowls[kind] = { portions: 20 }; },
        }));
      },
    }));
    if (missingBought) {
      panelBody.appendChild(new FakeEl("button", {
        dataset: { act: "mdo" },
        className: "good",
        onClick: () => { sandbox.PH.P.bowls[kind] = { portions: 20 }; },
      }));
    }
  };
  renderMix();
};

// Trigger initTimer so loop starts
for (const iv of intervals) iv.fn();
assert(rafQueue.length > 0, "startLoop did not start");

// TEST 1: Fish >= 5 kg catch screen (kc-khoe is FIRST .good button!)
G.state = "landed";
phUI.current = "catch";
overlay.classList.remove("hidden");
panelBody.hasCatch = true;
panelBody.children = [
  new FakeEl("button", { dataset: { act: "kc-khoe" }, className: "good kc-to", textContent: "Lưu kỷ niệm" }),
  new FakeEl("button", { dataset: { act: "c-release" }, textContent: "Thả" }),
  new FakeEl("button", { dataset: { act: "c-keep" }, className: "good", textContent: "Bỏ vào rọng", onClick: () => { overlay.classList.add("hidden"); G.state = "hand"; phUI.current = null; } }),
];
clicks.length = 0;
stepTick(100);
assert.strictEqual(clicks[0].act, "c-keep", "Should click c-keep, NOT kc-khoe!");
assert.strictEqual(G.state, "hand");

// TEST 2: #kc-xem open -> auto-closes via #kc-dong
kcXem.classList.remove("hidden");
clicks.length = 0;
stepTick(500);
assert.strictEqual(clicks[0].id, "kc-dong", "Should click #kc-dong to close #kc-xem");
assert(kcXem.classList.contains("hidden"));

// TEST 3: #ct-hop open -> PAUSES without clicking or firing Space
ctHop.hidden = false;
dispatchedKeys.length = 0;
clicks.length = 0;
stepTick(1000);
assert.strictEqual(clicks.length, 0, "Must not click anything while #ct-hop is open");
assert.strictEqual(dispatchedKeys.length, 0, "Must not press Space while #ct-hop is open");
ctHop.hidden = true;

// TEST 4: Inactive session -> opens pond -> buys thuyquai ticket -> picks seat -> setupdone -> closes auto-opened mix
stepTick(1000);
assert.strictEqual(phUI.current, "pond", "Should open pond panel when ca.active is false");
stepTick(1000); // clicks buyticket[data-id="thuyquai"]
assert.strictEqual(phUI.current, "map", "Should click thuyquai ticket and open map");
stepTick(1000); // clicks pick
assert.strictEqual(phUI.current, "setup", "pick opens setup modal");
stepTick(1000); // clicks setupdone -> opens mix
assert.strictEqual(phUI.current, "mix", "setupdone opens mix");
stepTick(1000); // closes stray mix modal
assert(overlay.classList.contains("hidden"), "Should close auto-opened mix modal so Stage 4 runs");

// TEST 5: Auto buy leaders when leaders === 0
stepTick(500);
assert.strictEqual(sandbox.PH.P.leaders, 10, "Should buy 10 leaders via PH.UI.onAction");
assert.strictEqual(sandbox.PH.P.money, 460);

// TEST 6: Auto mix xa bowl using mmuathieu -> mdo
assert.strictEqual(sandbox.PH.P.bowls.xa.portions, 0);
stepTick(500); // triggers autoMixBait("xa")
flushTime(1200); // completes async mix timers
console.log("TEST 6 clicks:", clicks.slice(-10), "status:", helperStatus.textContent);
assert.strictEqual(sandbox.PH.P.bowls.xa.portions, 20, "Should buy missing ingredients (mmuathieu) and mix xa bowl");
assert(overlay.classList.contains("hidden"), "Mix panel should be closed after mixing");

// TEST 7: Auto Cây xả (PH.XaO.lay -> SAN_SANG -> nem(0.78) -> SAN_SANG -> huy)
stepTick(500);
assert.strictEqual(xaState.active, true, "Should take Cây xả (lay)");
xaState.phase = "SAN_SANG";
stepTick(500);
assert(xaState.throws.length === 1 && xaState.throws[0] >= 0.72 && xaState.throws[0] <= 0.84, "Should throw Cây xả within green zone 0.72-0.84, got " + xaState.throws[0]);
assert(pond.food >= 2.0, "Food should jump >= 2.0 after 1 Cây xả throw");
xaState.phase = "SAN_SANG";
stepTick(500);
assert.strictEqual(xaState.active, false, "Should put Cây xả away once food >= 2.0");

// TEST 8: Auto cast precision (hand -> charging -> flying -> sinking)
dispatchedKeys.length = 0;
stepTick(1000);
assert.strictEqual(dispatchedKeys[0].type, "keydown", "Should press Space to start cast");
G.state = "charging";
G.power = 0.85;
stepTick(100);
assert.strictEqual(dispatchedKeys[1].type, "keyup", "Should release Space once power reaches green-zone target (0.71-0.84)");
G.state = "flying";
G.fly.x1 = 2.0;
stepTick(50);
assert(Math.abs(G.fly.x1 - 5.0) <= 0.02, "Should snap fly.x1 within +-0.02 of spotX, got " + G.fly.x1);

// TEST 9: Rod-aware timed-netting (weak 2H rod vs strong 90H Chí Tôn on normal, VIP & Hồ Thủy Quái)
G.state = "fighting";
let activeRod = { id: "d72", k: 4.2, power: 14, brk: 1.3, dieu: 28 };
let activeLine = { leader: 14 };
sandbox.PH.rod = () => activeRod;
sandbox.PH.line = () => activeLine;

const fSmall = new Fight();
fSmall.w = 0.5; fSmall.sp = { id: "rophi" }; fSmall.kl = null; fSmall.loi = null;
G.fight = fSmall; G.fightTime = 1.0;
stepTick(100);
assert(fSmall.__targetFightSec >= 2.1 && fSmall.__targetFightSec <= 3.6, "0.5kg rophi on 12H should be ~2.4-3.3s, got " + fSmall.__targetFightSec);

// Same 6kg fish on weak 2H rod vs strong 90H rod -> strong rod must be dramatically faster!
activeRod = { id: "d36", k: 1.0, power: 2.4, brk: 1.3, dieu: 28 };
activeLine = { leader: 2.0 };
const f6Weak = new Fight();
f6Weak.w = 6.0; f6Weak.kl = null; f6Weak.loi = null;
G.fight = f6Weak; G.fightTime = 1.0;
stepTick(100);

activeRod = { id: "kl-chiton", k: 9.6, power: 90, brk: 1.5, dieu: 19 };
activeLine = { leader: 84 };
const f6Strong = new Fight();
f6Strong.w = 6.0; f6Strong.kl = null; f6Strong.loi = null;
G.fight = f6Strong; G.fightTime = 1.0;
stepTick(100);
assert(f6Weak.__targetFightSec > f6Strong.__targetFightSec * 2.5, `2H rod (${f6Weak.__targetFightSec}s) must be much slower than 90H (${f6Strong.__targetFightSec}s) on 6kg fish`);
assert(f6Strong.__targetFightSec >= 4.5 && f6Strong.__targetFightSec <= 7.0, "6kg fish on 90H should be ~4.7-6.5s, got " + f6Strong.__targetFightSec);

// Standard 2kg fight & guaranteed net check on 12H rod
activeRod = { id: "d72", k: 4.2, power: 14, brk: 1.3, dieu: 28 };
activeLine = { leader: 14 };
const f = new Fight();
f.w = 2.0; f.kl = null; f.loi = null;
G.fight = f;
G.fightTime = 2.0;
keoDayTha = false;
netCalls = 0;
const evs = f.update(0.016);
assert.deepStrictEqual(evs, ["ok"], "hookFightProto must filter snap/escape");
assert(Math.abs(f.lat) <= 0.9, "must clamp fish lat within +-0.9, got " + f.lat);
assert.strictEqual(f.fy, -1, "must NOT force fy = -0.25 (avoids bolt trigger)");
assert.strictEqual(f.votTruot, 0, "must clear votTruot");
stepTick(100);
assert.strictEqual(game.input.holdKey, true, "Must hold rod via CC_Game.input.holdKey=true during fighting");
assert(f.__targetFightSec >= 4.5 && f.__targetFightSec <= 7.2, "2kg fish on 12H should be ~5.0-6.8s, got " + f.__targetFightSec);
assert.strictEqual(netCalls, 0, "Must NOT net 2kg fish early at 2.0s");
G.fightTime = f.__targetFightSec + 0.1;
keoDayTha = true;
stepTick(100);
assert.strictEqual(netCalls, 0, "Must NOT call net while KeoDay.dangTha() is true");
keoDayTha = false;
stepTick(300);
assert.strictEqual(f.landable, true, "Must force f.landable=true once targetSec reached");
assert.strictEqual(f.fx, 1.2, "Must pull f.fx=1.2 for guaranteed net");
assert.strictEqual(f.lat, 0, "Must center f.lat=0 for guaranteed net");
assert.strictEqual(netCalls, 1, "Must call net 100% reliably once targetSec reached");

// Check 40kg VIP on 90H vs 28H rod
activeRod = { id: "bk72", k: 6.0, power: 28, brk: 1.45, dieu: 28 };
activeLine = { leader: 26 };
const fVip28 = new Fight();
fVip28.w = 40; fVip28.vip = true; fVip28.kl = null; fVip28.loi = {};
G.fight = fVip28; G.fightTime = 5;
stepTick(100);

activeRod = { id: "kl-chiton", k: 9.6, power: 90, brk: 1.5, dieu: 19 };
activeLine = { leader: 84 };
const fVip90 = new Fight();
fVip90.w = 40; fVip90.vip = true; fVip90.kl = null; fVip90.loi = {};
G.fight = fVip90; G.fightTime = 5;
stepTick(100);
assert(fVip28.__targetFightSec > fVip90.__targetFightSec, `28H (${fVip28.__targetFightSec}s) must be slower than 90H (${fVip90.__targetFightSec}s) on 40kg VIP`);

// Check Hồ Thủy Quái: non-KL 28H vs KL 90H Chí Tôn
activeRod = { id: "bk72", k: 6.0, power: 28, brk: 1.45, dieu: 28 };
const fTq40Weak = new Fight();
fTq40Weak.w = 40; fTq40Weak.vip = false; fTq40Weak.kl = { giayDanh: 330, khe: null, nhayT: 0, sapNhay: 0 };
G.fight = fTq40Weak; G.fightTime = 40;
stepTick(100);

activeRod = { id: "kl-chiton", k: 9.6, power: 90, brk: 1.5, dieu: 19 };
const fTq40 = new Fight();
fTq40.w = 40; fTq40.vip = false; fTq40.kl = { giayDanh: 330, khe: null, nhayT: 0, sapNhay: 0 };
G.fight = fTq40; G.fightTime = 40;
netCalls = 0;
stepTick(100);
assert(fTq40Weak.__targetFightSec > fTq40.__targetFightSec + 15, `28H (${fTq40Weak.__targetFightSec}s) must be slower than 90H KL (${fTq40.__targetFightSec}s) on 40kg TQ`);
assert(fTq40.__targetFightSec >= 66 && fTq40.__targetFightSec <= 76, "40kg thuyquai on 90H KL should be ~68-74s, got " + fTq40.__targetFightSec);

const fTq = new Fight();
fTq.w = 79.5; fTq.vip = false; fTq.kl = { giayDanh: 466, khe: null, nhayT: 0, sapNhay: 0 };
G.fight = fTq; G.fightTime = 71;
netCalls = 0;
stepTick(100);
assert(fTq.__targetFightSec >= 94 && fTq.__targetFightSec <= 106, "79.5kg thuyquai on 90H KL should be ~96-104s (~100s), got " + fTq.__targetFightSec);
assert.strictEqual(netCalls, 0, "Must NOT net 79.5kg thuyquai at 71s");
// Verify holdKey cleanly releases when leaving fighting state
G.state = "hand";
G.fight = null;
stepTick(100);
assert.strictEqual(game.input.holdKey, false, "Must release CC_Game.input.holdKey=false after fighting ends");

// TEST 10: Fallback to Kẹp xả on pond thidau (banned hand-chumming)
G.state = "hand";
G.fight = null;
sandbox.PH.P.pondId = "thidau";
pond.food = 0.2;
nowMs += 60000; // expire xaCooldownUntil
stepTick(100);
assert.strictEqual(xaState.kep, true, "On thidau, must auto-switch to Kẹp xả (kep)");
assert.strictEqual(G.xa, true, "On thidau, must enable G.xa");

// TEST 11: fastOneHit: true (original unpatched 1.6s instant catch, independent of timed oneHit & giayDanh)
{
  const s2 = Object.assign({}, sandbox, {
    __CAUCA_HELPER_LOADED__: false,
    localStorage: {
      getItem: (k) =>
        k === "cauca_helper_cfg_v1"
          ? JSON.stringify({
              biteSpeed: 3, autoHook: true, perfectHook: true, vipBoost: true,
              oneHit: false, fastOneHit: true, noSnap: true, autoCast: true, autoXa: false, minimized: false,
            })
          : storage.get(k) ?? null,
      setItem: () => {},
    },
  });
  const raf2 = [], iv2 = [];
  let now2 = 2000;
  s2.performance = { now: () => now2 };
  s2.requestAnimationFrame = (fn) => raf2.push(fn);
  s2.setInterval = (fn) => iv2.push(fn);
  s2.setTimeout = () => 0;
  s2.window = s2;
  s2.globalThis = s2;
  vm.runInNewContext(src, s2, { filename: "content-fast.js" });
  const p2 = { suitor: null, wave: 1, food: 3, fish: 2, spook: 0, q: 1 };
  p2.hookChance = () => ({ p: 0.5 });
  p2.update = () => ({ mouth: false });
  let fastNetCalls = 0;
  const gm2 = { input: {}, holding: () => true, net: () => { fastNetCalls++; } };
  gm2.paceStep = () => {};
  const g2 = { floatX: 5, spotX: 5, state: "fighting", power: 0, xa: false, fight: null, fightTime: 1.0 };
  g2.tooDeep = false;
  class F2 { constructor() { this.w = 79.5; this.stamina = 0.9; this.fx = 6; this.fy = -1; this.lat = 1.4; this.latV = 0.5; this.votTruot = 2; this.landable = false; this.kl = { giayDanh: 466, khe: "da", nhayT: 1, sapNhay: 1 }; } }
  F2.prototype.update = () => ["snap", "escape", "ok"];
  F2.prototype.tryNet = () => true;
  const fFast = new F2();
  g2.fight = fFast;
  for (const fn of iv2) fn();
  assert(raf2.length > 0, "fastOneHit loop must start");
  // Tick at 1.0s (< 1.6s) -> drains stamina by 0.03, does not net yet
  raf2.splice(0).forEach((fn) => fn());
  assert.strictEqual(fastNetCalls, 0, "fastOneHit must not net before 1.6s");
  assert(fFast.stamina <= 0.875 && fFast.stamina >= 0.865, "fastOneHit must drain stamina by ~0.03 (+-15%) per tick before 1.6s");
  // Tick at 1.6s with #ct-hop open -> must NOT net while human check open
  g2.fightTime = 1.65;
  ctHop.hidden = false;
  now2 += 400;
  raf2.splice(0).forEach((fn) => fn());
  assert.strictEqual(fastNetCalls, 0, "fastOneHit must NEVER call net while #ct-hop is open");
  // Close #ct-hop -> immediately nets at 1.65s even though f.kl.giayDanh is 466s!
  ctHop.hidden = true;
  now2 += 400;
  raf2.splice(0).forEach((fn) => fn());
  assert.strictEqual(fFast.landable, true, "fastOneHit must set landable=true at 1.6s");
  assert.strictEqual(fFast.stamina, 0, "fastOneHit must zero stamina at 1.6s");
  assert.strictEqual(fFast.fx, 1.2, "fastOneHit must set fx=1.2 at 1.6s");
  assert.strictEqual(fFast.fy, 0, "fastOneHit must set fy=0 at 1.6s");
  assert.strictEqual(fastNetCalls, 1, "fastOneHit must call net immediately at 1.6s");
}

// TEST 12: noSnap-only mode (fastOneHit=false, oneHit=false, noSnap=true) drains stamina while holding
{
  const s3 = Object.assign({}, sandbox, {
    __CAUCA_HELPER_LOADED__: false,
    localStorage: {
      getItem: (k) =>
        k === "cauca_helper_cfg_v1"
          ? JSON.stringify({
              biteSpeed: 3, autoHook: false, perfectHook: false, vipBoost: false,
              oneHit: false, fastOneHit: false, noSnap: true, autoCast: false, autoXa: false, minimized: false,
            })
          : null,
      setItem: () => {},
    },
  });
  const raf3 = [], iv3 = [];
  s3.requestAnimationFrame = (fn) => raf3.push(fn);
  s3.setInterval = (fn) => iv3.push(fn);
  s3.setTimeout = () => 0;
  s3.window = s3;
  s3.globalThis = s3;
  vm.runInNewContext(src, s3, { filename: "content-nosnap.js" });
  const gm3 = { input: { holdKey: false }, holding: () => true, net: () => {} };
  gm3.paceStep = () => {};
  const g3 = { floatX: 5, spotX: 5, state: "fighting", power: 0, xa: false, fight: { w: 5, stamina: 0.5, lat: 1.5, votTruot: 1 }, fightTime: 2.5 };
  g3.tooDeep = false;
  for (const fn of iv3) fn();
  raf3.splice(0).forEach((fn) => fn());
  assert(g3.fight.stamina <= 0.488 && g3.fight.stamina >= 0.482, "noSnap-only must drain stamina by ~0.015 (+-15%) when holding");
  assert.strictEqual(gm3.input.holdKey, false, "noSnap-only must not hijack holdKey");
}

// TEST 13: Hostname & #khung-xoay outer-frame guard
{
  const checkGuard = (location, isTop, xoayVal) => {
    const sb = {
      console, Object, Math, Date, JSON,
      location,
      sessionStorage: { getItem: (k) => (k === "phiho_xoay" ? xoayVal : null) },
      localStorage: { getItem: () => null, setItem: () => {} },
      document: { readyState: "loading" },
      setInterval: () => 1,
    };
    sb.window = sb;
    sb.top = isTop ? sb : {};
    sb.globalThis = sb;
    vm.runInNewContext(src, sb, { filename: "content-guard.js" });
    return !!sb.__CAUCA_HELPER_LOADED__;
  };
  assert.strictEqual(checkGuard({ protocol: "https:", hostname: "accounts.google.com" }, true, null), false, "Must bail on accounts.google.com");
  assert.strictEqual(checkGuard({ protocol: "about:", hostname: "" }, true, null), false, "Must bail on about:blank");
  assert.strictEqual(checkGuard({ protocol: "https:", hostname: "hocauphiho.app" }, true, "1"), false, "Must bail on outer #khung-xoay wrapper frame");
  assert.strictEqual(checkGuard({ protocol: "https:", hostname: "hocauphiho.app" }, false, "1"), true, "Must load inside inner #khung-xoay iframe");
  assert.strictEqual(checkGuard({ protocol: "https:", hostname: "hocauphiho.app" }, true, null), true, "Must load on normal hocauphiho.app top frame");
}

// TEST 14: Mồi Khủng Hồ Thủy Quái (mk-rong) auto-buy, equip, refill over restored klChau, and insufficient-money guard
{
  const actionsLog = [];
  const s4 = Object.assign({}, sandbox, {
    __CAUCA_HELPER_LOADED__: false,
    localStorage: {
      getItem: (k) =>
        k === "cauca_helper_cfg_v1"
          ? JSON.stringify({
              biteSpeed: 3, autoHook: true, perfectHook: true, vipBoost: true,
              oneHit: true, fastOneHit: false, noSnap: true, autoCast: true, autoXa: false,
              autoBait: "mk-rong", minimized: false,
            })
          : null,
      setItem: () => {},
    },
  });
  const raf4 = [], iv4 = [];
  let now4 = 5000;
  s4.performance = { now: () => now4 };
  s4.requestAnimationFrame = (fn) => raf4.push(fn);
  s4.setInterval = (fn) => iv4.push(fn);
  s4.setTimeout = () => 0;
  s4.window = s4;
  s4.globalThis = s4;
  s4.PH = {
    MOI_KHUNG: [
      { id: "mk-oc", ten: "Chùm ốc", gia: 500, goi: 5 },
      { id: "mk-loc", ten: "Cá lóc sống", gia: 800, goi: 5 },
      { id: "mk-cam", ten: "Nắm cám to", gia: 1200, goi: 5 },
      { id: "mk-rong", ten: "Mồi Long Châu", gia: 6000, goi: 5 },
    ],
    P: {
      pondId: "thuyquai",
      money: 12500,
      leaders: 10,
      ca: { active: true, o: 5 },
      mk: {},
      bowls: { cau: { parts: { nen: 4 }, portions: 12 }, xa: { portions: 5 } },
    },
    UI: {
      current: null,
      onAction(act, el) {
        actionsLog.push({ act, id: el && el.dataset && el.dataset.id });
        const id = el && el.dataset && el.dataset.id;
        if (act === "kl-moi-mua" && id === "mk-rong" && s4.PH.P.money >= 6000) {
          s4.PH.P.money -= 6000;
          s4.PH.P.mk[id] = (s4.PH.P.mk[id] || 0) + 5;
        } else if (act === "kl-moi" && id === "mk-rong" && (s4.PH.P.mk[id] || 0) > 0) {
          s4.PH.P.bowls.cau = { mk: id, portions: s4.PH.P.mk[id] };
        } else if (act === "kl-moi-cat") {
          s4.PH.P.bowls.cau = null;
        }
      },
    },
    ThuyQuai: { laHo: () => s4.PH.P.pondId === "thuyquai" },
  };
  vm.runInNewContext(src, s4, { filename: "content-mk.js" });
  const g4 = { floatX: 5, spotX: 5, state: "hand", power: 0, xa: false, fight: null, fightTime: 0 };
  g4.tooDeep = false;
  for (const fn of iv4) fn();
  raf4.splice(0).forEach((fn) => fn());
  assert.strictEqual(s4.PH.P.bowls.cau.mk, "mk-rong", "Must auto-buy and equip mk-rong even when powder bowl had portions");
  assert.strictEqual(s4.PH.P.bowls.cau.portions, 5);
  assert.strictEqual(s4.PH.P.money, 6500);
  // Simulate mk-rong running out -> game restores old powder bowl (portions=12, no mk)
  s4.PH.P.mk["mk-rong"] = 0;
  s4.PH.P.bowls.cau = { parts: { nen: 4 }, portions: 12 };
  now4 += 1500;
  raf4.splice(0).forEach((fn) => fn());
  assert.strictEqual(s4.PH.P.bowls.cau.mk, "mk-rong", "Must auto-refill mk-rong when restored powder bowl replaces empty mk");
  assert.strictEqual(s4.PH.P.money, 500);
  // Now money = 500 (< 6000), mk-rong runs out again -> must NOT buy/loop, sets cooldown
  s4.PH.P.mk["mk-rong"] = 0;
  s4.PH.P.bowls.cau = null;
  const countBefore = actionsLog.length;
  now4 += 1500;
  raf4.splice(0).forEach((fn) => fn());
  assert.strictEqual(actionsLog.length, countBefore, "Must not call kl-moi-mua when money < 6000");

  // TEST 15: Conflict guard — autoBait = "mk-rong" on NON-thuyquai pond (vip) must NEVER call kl-moi-mua
  s4.PH.P.pondId = "vip";
  s4.PH.P.money = 50000;
  s4.PH.P.bowls.cau = null;
  now4 += 25000;
  raf4.splice(0).forEach((fn) => fn());
  assert.strictEqual(
    actionsLog.filter((a) => a.act === "kl-moi-mua").length,
    2,
    "Must NEVER attempt kl-moi-mua on non-thuyquai pond (vip)"
  );
}

// TEST 16: Specific recipe "r:8" (via PH.UI.onAction mrecipe) unmounts active mk cleanly via kl-moi-cat
{
  const acts6 = [];
  const s6 = Object.assign({}, sandbox, {
    __CAUCA_HELPER_LOADED__: false,
    localStorage: {
      getItem: (k) =>
        k === "cauca_helper_cfg_v1"
          ? JSON.stringify({
              biteSpeed: 3, autoHook: true, perfectHook: true, vipBoost: true,
              oneHit: true, fastOneHit: false, noSnap: true, autoCast: true, autoXa: false,
              autoBait: "r:8", minimized: false,
            })
          : null,
      setItem: () => {},
    },
  });
  const raf6 = [], iv6 = [], to6 = [];
  let now6 = 10000;
  s6.performance = { now: () => now6 };
  s6.requestAnimationFrame = (fn) => raf6.push(fn);
  s6.setInterval = (fn) => iv6.push(fn);
  s6.setTimeout = (fn, ms) => { to6.push({ at: now6 + (ms || 0), fn }); return to6.length; };
  s6.window = s6;
  s6.globalThis = s6;
  s6.PH = {
    P: { pondId: "tram", money: 5000, leaders: 10, ca: { active: true }, bowls: { cau: { mk: "mk-oc", portions: 0 }, xa: { portions: 5 } } },
    UI: {
      current: "mix",
      onAction(act, el) {
        acts6.push({ act, i: el && el.dataset && el.dataset.i });
        if (act === "mrecipe" && el && el.dataset && el.dataset.i === "8") {
          panelBody.children = [
            new FakeEl("button", { dataset: { act: "mkind", k: "cau" }, className: "good" }),
            new FakeEl("button", { dataset: { act: "mdo" }, className: "good", onClick: () => { s6.PH.P.bowls.cau = { parts: { oc: 5 }, portions: 24 }; } }),
          ];
        }
      },
    },
  };
  overlay.classList.remove("hidden");
  panelBody.children = [new FakeEl("button", { dataset: { act: "mkind", k: "cau" }, className: "good" })];
  vm.runInNewContext(src, s6, { filename: "content-r8.js" });
  const g6 = { floatX: 5, spotX: 5, state: "hand", power: 0, xa: false, fight: null, fightTime: 0 };
  g6.tooDeep = false;
  for (const fn of iv6) fn();
  // Close overlay so Stage 4 triggers autoMixBait("cau") for r:8
  overlay.classList.add("hidden");
  s6.PH.UI.current = null;
  raf6.splice(0).forEach((fn) => fn());
  // Drain timers
  while (to6.length) {
    to6.sort((a, b) => a.at - b.at);
    const it = to6.shift();
    now6 = Math.max(now6, it.at);
    it.fn();
  }
  assert(acts6.some((a) => a.act === "kl-moi-cat"), "Must cleanly unmount leftover mk via kl-moi-cat before mixing powder bait");
  assert(acts6.some((a) => a.act === "mrecipe" && a.i === "8"), "Must select exact preset recipe data-i=8 via autoBait r:8");
  assert.strictEqual(s6.PH.P.bowls.cau.portions, 24, "Must complete mixing recipe r:8");
}

// TEST 17: Stealth Hide (👁) hides box+logo completely and unhides via triple-tap top-right, 3-finger touch, and key H
{
  const winListeners = {};
  const createdById = new Map();
  let removedHint = false;
  const fakeBox = new FakeEl("div", { id: "cc-helper-box" });
  const fakeHideBtn = new FakeEl("button", { id: "cc-helper-hide" });
  const fakeMinBtn = new FakeEl("button", { id: "cc-helper-min" });
  const fakeHead = new FakeEl("div", { id: "cc-helper-head" });
  const fakeSpd = new FakeEl("input", { id: "cc-h-spd", value: "3" });
  const fakeSpdVal = new FakeEl("b", { id: "cc-h-spd-val" });
  const fakeBody = new FakeEl("body");
  fakeBody.appendChild = (ch) => {
    if (ch.id) createdById.set(ch.id, ch);
    ch.remove = () => { if (ch.id === "cc-helper-hint") removedHint = true; createdById.delete(ch.id); };
    return ch;
  };
  let boxCreated = false;
  const s7 = {
    console, Math, Date, Object, Array, String, Number, Boolean, JSON, Set, Map, RegExp, Error,
    innerWidth: 800,
    innerHeight: 390,
    performance: { now: () => now7 },
    localStorage: { getItem: () => null, setItem: () => {} },
    requestAnimationFrame: () => {},
    setTimeout: (fn, ms) => { to7.push({ at: now7 + (ms || 0), fn }); return to7.length; },
    clearTimeout: () => {},
    setInterval: (fn) => { iv7.push(fn); return iv7.length; },
    clearInterval: () => {},
    addEventListener: (ev, fn) => { (winListeners[ev] = winListeners[ev] || []).push(fn); },
    document: {
      readyState: "complete",
      activeElement: null,
      body: fakeBody,
      head: new FakeEl("head"),
      createElement: (tag) => {
        if (tag === "div" && !boxCreated) { boxCreated = true; return fakeBox; }
        const e = new FakeEl(tag);
        if (tag === "canvas") e.getContext = () => ({ fillRect() {}, strokeRect() {}, fillText() {} });
        return e;
      },
      getElementById: (id) => {
        if (id === "cc-helper-box") return createdById.get("cc-helper-box") || null;
        if (id === "cc-helper-hide") return fakeHideBtn;
        if (id === "cc-helper-min") return fakeMinBtn;
        if (id === "cc-helper-head") return fakeHead;
        if (id === "cc-h-spd") return fakeSpd;
        if (id === "cc-h-spd-val") return fakeSpdVal;
        if (id === "cc-helper-hint") return createdById.get("cc-helper-hint") || null;
        return null;
      },
    },
  };
  let now7 = 1000;
  const iv7 = [], to7 = [];
  s7.window = s7;
  s7.globalThis = s7;
  vm.runInNewContext(src, s7, { filename: "content-stealth.js" });
  iv7[0](); // creates UI & binds hide/unhide listeners
  assert.strictEqual(fakeBox.classList.contains("stealth"), false);
  // Click hide button -> box gets .stealth (display:none) + temporary hint created
  fakeHideBtn.click();
  assert.strictEqual(fakeBox.classList.contains("stealth"), true, "Hide button must add .stealth class");
  assert(createdById.has("cc-helper-hint"), "Must show brief unhide hint");
  // Expire 2.8s hint timer -> hint removes itself cleanly (0 trace)
  while (to7.length) to7.shift().fn();
  assert.strictEqual(removedHint, true, "Hint pill must auto-remove after 2.8s");
  // Unhide #1: triple-tap top-right corner (x=760, y=30)
  for (let i = 0; i < 3; i++) {
    now7 += 200;
    for (const fn of winListeners.pointerdown || []) fn({ clientX: 760, clientY: 30 });
  }
  assert.strictEqual(fakeBox.classList.contains("stealth"), false, "Triple-tap top-right must unhide menu");
  // Hide again, then unhide #2: 3-finger touchstart
  fakeHideBtn.click();
  assert.strictEqual(fakeBox.classList.contains("stealth"), true);
  for (const fn of winListeners.touchstart || []) fn({ touches: [{}, {}, {}] });
  assert.strictEqual(fakeBox.classList.contains("stealth"), false, "3-finger touchstart must unhide menu");
  // Key H ignored while typing in INPUT, toggles when not typing
  s7.document.activeElement = { tagName: "INPUT" };
  for (const fn of winListeners.keydown || []) fn({ key: "h" });
  assert.strictEqual(fakeBox.classList.contains("stealth"), false, "Key H must be ignored inside INPUT");
  s7.document.activeElement = null;
  for (const fn of winListeners.keydown || []) fn({ key: "h" });
  assert.strictEqual(fakeBox.classList.contains("stealth"), true, "Key H must hide menu");
  for (const fn of winListeners.keydown || []) fn({ key: "H" });
  assert.strictEqual(fakeBox.classList.contains("stealth"), false, "Key H must unhide menu");
}

console.log("ALL 17 STATE-MACHINE, BAIT, MOI-KHUNG & STEALTH TESTS PASSED!");
