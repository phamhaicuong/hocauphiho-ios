(() => {
  try {
    if (typeof location !== "undefined") {
      if (location.protocol === "about:") return;
      const host = location.hostname || "";
      if (
        host &&
        host !== "hocauphiho.app" &&
        !host.endsWith(".hocauphiho.app") &&
        host !== "localhost" &&
        host !== "127.0.0.1"
      ) {
        return;
      }
    }
    if (
      typeof window !== "undefined" &&
      window === window.top &&
      typeof sessionStorage !== "undefined" &&
      sessionStorage.getItem("phiho_xoay") === "1"
    ) {
      return;
    }
  } catch {}
  if (window.__CAUCA_HELPER_LOADED__) return;
  window.__CAUCA_HELPER_LOADED__ = true;

  const STORAGE_KEY = "cauca_helper_cfg_v1";
  const defaultCfg = {
    biteSpeed: 3,
    autoHook: true,
    perfectHook: true,
    vipBoost: true,
    oneHit: true,
    fastOneHit: false,
    noSnap: true,
    autoCast: false,
    autoXa: true,
    autoPond: "auto",
    autoBait: "auto",
    minimized: false,
  };

  let cfg = { ...defaultCfg };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (saved && typeof saved === "object") cfg = { ...defaultCfg, ...saved };
    if (cfg.fastOneHit && cfg.oneHit) cfg.oneHit = false;
  } catch {}

  const saveCfg = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    } catch {}
  };

  const rj  = (b, p = 0.10) => b * (1 + (Math.random() * 2 - 1) * p);
  const rjI = (b, p = 0.10) => Math.max(1, Math.round(rj(b, p)));

  // Capture internal IIFE objects (CC is not exposed on window)
  let CC_Pond = null;
  let CC_Game = null;
  let CC_G = null;
  let CC_FightProto = null;

  function trapProp(prop, matchFn, onFound) {
    try {
      Object.defineProperty(Object.prototype, prop, {
        configurable: true,
        enumerable: false,
        set(val) {
          Object.defineProperty(this, prop, {
            value: val,
            writable: true,
            enumerable: true,
            configurable: true,
          });
          try {
            if (matchFn(this, val)) {
              delete Object.prototype[prop];
              onFound(this, val);
            }
          } catch {}
        },
      });
    } catch {}
  }

  trapProp(
    "hookChance",
    (obj, val) => obj && typeof val === "function" && "suitor" in obj,
    (obj) => {
      CC_Pond = obj;
    }
  );

  trapProp(
    "clock",
    (obj, val) => obj && typeof val === "number" && "suitor" in obj && "wave" in obj,
    (obj) => {
      if (!CC_Pond) CC_Pond = obj;
    }
  );

  trapProp(
    "paceStep",
    (obj, val) => obj && typeof val === "function" && obj.input && typeof obj.input === "object",
    (obj) => {
      CC_Game = obj;
    }
  );

  trapProp(
    "tooDeep",
    (obj, val) => obj && typeof val === "boolean" && "floatX" in obj && "spotX" in obj && "state" in obj,
    (obj) => {
      CC_G = obj;
    }
  );

  trapProp(
    "qT",
    (obj, val) => obj && typeof val === "number" && "floatX" in obj && "spotX" in obj && "state" in obj,
    (obj) => {
      if (!CC_G) CC_G = obj;
    }
  );

  trapProp(
    "tryNet",
    (_obj, val) => typeof val === "function",
    (obj) => {
      CC_FightProto = obj;
    }
  );

  const isOverlayOpen = () => {
    const el = document.getElementById("overlay");
    return el && !el.classList.contains("hidden");
  };

  const isHumanCheckOpen = () => {
    const el = document.getElementById("ct-hop");
    return !!(el && !el.hidden);
  };

  const fireSpace = (down) => {
    window.dispatchEvent(
      new KeyboardEvent(down ? "keydown" : "keyup", {
        key: " ",
        code: "Space",
        keyCode: 32,
        which: 32,
        bubbles: true,
        cancelable: true,
      })
    );
  };

  let pondHooked = false;
  let fightProtoHooked = false;
  let loopStarted = false;
  let hookCooldown = 0;
  let fightEnterAt = 0;
  let lastState = "";
  let casting = false;
  let castCooldown = 0;
  let lastAutoCastAt = 0;
  let waitingSince = 0;
  let chargingSince = 0;
  let castTargetPower = 0;
  let chargeTimeout = 1600;
  let waitCheckDelay = 1500;
  let offSpotThresh = 0.65;
  let postCatchDelay = 2400;
  let xaFoodLow = 1.05 + Math.random() * 0.30;
  let xaFoodHigh = 4.30 + Math.random() * 0.40;
  let castQj = 0, castLineVis = 0, castHookTake = 0;
  let releaseCooldown = 0;
  let netCooldown = 0;
  let xaHoldSince = 0;
  let xaThiaThrows = 0;
  let lastCatchClosedAt = 0;
  let botHoldingFight = false;

  function getEquippedGear() {
    let rod = null;
    let line = null;
    try {
      if (window.PH) {
        if (typeof window.PH.rod === "function") rod = window.PH.rod();
        if (typeof window.PH.line === "function") line = window.PH.line();
      }
    } catch {}
    return { rod, line };
  }

  function getEffectiveNhanh(f, rod, isTQ) {
    if (f && typeof f.nhanh === "number" && f.nhanh > 0) return f.nhanh;
    const power = rod && typeof rod.power === "number" && rod.power > 0 ? rod.power : 12;
    const u = 1.3 * Math.pow(Math.max(1, power / 3), 0.22);
    if (isTQ) return Math.pow(u, 0.7);
    const w = Math.max(0.1, Number(f && f.w) || 0.5);
    return Math.min(u, 1.5 + 0.25 * w);
  }

  function getTargetFightSec(f) {
    if (!f) return 3.0;
    if (typeof f.__targetFightSec === "number") return f.__targetFightSec;
    const { rod, line } = getEquippedGear();
    const clampVal = (v, a, b) => Math.max(a, Math.min(b, v));

    if (f.kl && typeof f.kl.giayDanh === "number" && f.kl.giayDanh > 0) {
      const nhanh = getEffectiveNhanh(f, rod, true);
      const isKL = !!(rod && (/^kl-/.test(String(rod.id || "")) || rod.tamQuoc));
      const eff = Math.max(1.2, nhanh) * (isKL ? 2.30 : 1.95);
      const base = f.kl.giayDanh / eff;
      const sec = Math.max(35, base * (0.95 + Math.random() * 0.10));
      f.__targetFightSec = Math.round(sec * 10) / 10;
      return f.__targetFightSec;
    }

    const w = Math.max(0.1, Number(f.w) || 0.5);
    const isBoss = !!f.vip;
    const power = rod && typeof rod.power === "number" && rod.power > 0 ? rod.power : 14;
    const rodK = rod && typeof rod.k === "number" && rod.k > 0 ? rod.k : 4.2;
    const rodBrk = rod && typeof rod.brk === "number" && rod.brk > 0 ? rod.brk : 1.3;
    const rodDieu = rod && typeof rod.dieu === "number" ? rod.dieu : 28;
    const leader = line && typeof line.leader === "number" && line.leader > 0 ? line.leader : power;

    const nhanh = getEffectiveNhanh(f, rod, false);
    const tn = Math.min(leader, power * rodBrk * 0.85);
    const soft = 1 - clampVal(Math.log(Math.max(1, rodK)) / Math.log(4.2), 0, 1);
    const stiffMult = 1 - 0.3 * soft;
    const dieuMult = rodDieu === 19 ? 1.04 : rodDieu === 37 ? 0.96 : 1.0;
    const liftMult = clampVal(Math.pow(power / 16, 0.3), 1, 1.6);

    const cap =
      typeof f.cap === "number" && f.cap > 0
        ? f.cap
        : (1.25 * (1 + 0.45 * Math.log(1 + w)) * (1 + 0.08 * Math.log(1 + w)) * Math.pow(Math.max(1, Math.min(w, 6) / 1.5), 0.2)) * (isBoss ? 1.25 : 1);
    const pullBase =
      typeof f.pullBase === "number" && f.pullBase > 0
        ? f.pullBase
        : (1.5 * 0.718 * Math.pow(w, 0.55) + 0.04) * (isBoss ? 1.2 : 1);

    const maxDragX = 1.05 * Math.sqrt(liftMult);
    const xRatio = clampVal(Math.min((tn * 0.78) / Math.max(0.15, pullBase), maxDragX), 0.45, maxDragX);
    const drainPerSec =
      (0.68 *
        (0.008 + 0.036 * xRatio * 1.15) *
        1.15 *
        (1 + 1.4 * 0.45 * Math.min(1, xRatio)) /
        Math.max(0.4, cap)) *
      nhanh *
      stiffMult *
      dieuMult;

    const spId = f.sp && f.sp.id ? f.sp.id : "";
    const isSurfaceTiny = w <= 1.0 && (spId === "rophi" || spId === "dieuhong" || spId === "diec");
    const isBig = !!(f.loi || w >= 10);
    const need = (isBig ? 0.38 : 0.25) * (isBoss ? 1.15 : 1.0) * (isSurfaceTiny ? 0.65 : 1.0);
    const travel = 0.7 + Math.min(1.8, Math.sqrt(w) * 0.32) / Math.sqrt(liftMult);
    const raw = travel + need / Math.max(0.005, drainPerSec);
    const floor = Math.max(1.9, 0.6 + Math.pow(w, 0.56) * 1.45);
    const jitter = Math.random() * Math.min(1.6, 0.30 + Math.sqrt(w) * 0.13);
    const sec = clampVal(Math.max(raw, floor) + jitter, 1.9, 60);
    f.__targetFightSec = Math.round(sec * 10) / 10;
    return f.__targetFightSec;
  }

  function hookFightProto(proto) {
    if (fightProtoHooked || !proto || typeof proto.update !== "function") return false;
    if (proto.__helperHooked) {
      fightProtoHooked = true;
      return true;
    }
    proto.__helperHooked = true;
    fightProtoHooked = true;
    const origFightUpdate = proto.update;
    proto.update = function (...args) {
      const guard = cfg.fastOneHit || cfg.oneHit || cfg.noSnap;
      if (guard) {
        this.overAcc = 0;
        this.breakAcc = 0;
        this.pullAcc = 0;
        this.cocAcc = 0;
        this.laneAcc = 0;
        this.sideAcc = 0;
        this.crack = 0;
        this.fray = 0;
        this.rodStress = 0;
        this.strainT = 0;
        this.rsPeak = 0;
        this.slackT = 0;
        this.airT = 0;
        this.buongMat = false;
        this.pumped = false;
        this.votTruot = 0;
        this.quayT = 0;
        this.quayAn = 0;
        this.surgeIn = 0;
        if (this.loi) {
          this.loi.bao = 0;
          this.loi.t = 0;
        }
        if (this.kl) {
          this.kl.khe = null;
          this.kl.nhayT = 0;
          this.kl.sapNhay = 0;
          this.kl.toiKhe = null;
        }
      }
      const res = origFightUpdate.apply(this, args);
      if (guard) {
        this.overload = false;
        this.overAcc = 0;
        this.breakAcc = 0;
        this.pullAcc = 0;
        this.cocAcc = 0;
        this.laneAcc = 0;
        this.sideAcc = 0;
        this.crack = 0;
        this.fray = 0;
        this.rodStress = 0;
        this.strainT = 0;
        this.rsPeak = 0;
        this.rodWarn = false;
        this.chafing = false;
        this.slackT = 0;
        this.airT = 0;
        this.buongMat = false;
        this.pumped = false;
        this.breakPart = null;
        this.cocCat = null;
        this.votTruot = 0;
        this.quayT = 0;
        this.quayAn = 0;
        this.surgeIn = 0;
        this.laneWarn = 0;
        if (this.loi) {
          this.loi.bao = 0;
          this.loi.t = 0;
        }
        if (this.kl) {
          this.kl.khe = null;
          this.kl.nhayT = 0;
          this.kl.sapNhay = 0;
          this.kl.toiKhe = null;
        }
        const latCap = this.__latCap || (this.__latCap = 0.84 + Math.random() * 0.06);
        if (typeof this.lat === "number" && Math.abs(this.lat) > latCap) {
          this.lat = Math.sign(this.lat) * latCap;
        }
        const armFloor = this.__armFloor || (this.__armFloor = 0.78 + Math.random() * 0.06);
        if (typeof this.arm === "number" && this.arm < armFloor) {
          this.arm = armFloor;
        }
        if (Array.isArray(res) && res.length) {
          return res.filter(
            (ev) =>
              ev !== "snap" &&
              ev !== "tangle" &&
              ev !== "loinguoi" &&
              ev !== "rodpulled" &&
              ev !== "break" &&
              ev !== "rodbreak" &&
              ev !== "rodcreak" &&
              ev !== "chafe" &&
              ev !== "thrown" &&
              ev !== "spit" &&
              ev !== "unhook" &&
              ev !== "escape"
          );
        }
      }
      return res;
    };
    return true;
  }

  function tryAutoHook() {
    const now = performance.now();
    if (!cfg.autoHook || !CC_Pond || !CC_G || now <= hookCooldown || isOverlayOpen() || isHumanCheckOpen()) return;
    if (CC_G.state !== "waiting" && CC_G.state !== "sinking") return;
    if (CC_G.rig && CC_G.rig.kind === "xa") return;
    const s = CC_Pond.suitor;
    const act = s && s.acts && s.acts[s.i];
    const hookT = s ? (s.__hookT || (s.__hookT = 0.06 + Math.random() * 0.04)) : 0.07;
    if (s && !s.lineOnly && act && act.mouth && (s.t >= hookT || act.dur <= 0.12)) {
      hookCooldown = now + rj(450, 0.10);
      fireSpace(true);
      setTimeout(() => fireSpace(false), rjI(25, 0.15));
    }
  }

  function hookPond() {
    if (pondHooked || !CC_Pond || !CC_G) return false;
    pondHooked = true;

    if (typeof CC_Pond.caToi === "function") {
      const origCaToi = CC_Pond.caToi.bind(CC_Pond);
      CC_Pond.caToi = function (dt, ctx, l, c) {
        if (cfg.vipBoost) {
          CC_Pond.spook = 0;
          CC_Pond.q = castQj || 2.2;
          if (CC_G) CC_G.q = castQj || 2.2;
          if (!(cfg.autoCast && cfg.autoXa) && (CC_Pond.food || 0) < 5) CC_Pond.food = 4.9 + Math.random() * 0.2;
          if ((CC_Pond.wave || 0) < 2) CC_Pond.wave = 1.95 + Math.random() * 0.15;
          if ((CC_Pond.fish || 0) < 3) CC_Pond.fish = 2.9 + Math.random() * 0.2;
          if (ctx && typeof ctx === "object") {
            ctx.lineVis = castLineVis || 0.05;
            ctx.hookTake = castHookTake || 1.5;
            ctx.q = castQj || 2.2;
          }
        }
        if (cfg.biteSpeed > 1) {
          CC_Pond.spook = 0;
          if (!(cfg.autoCast && cfg.autoXa) && (CC_Pond.food || 0) < 2.5) CC_Pond.food = 2.45 + Math.random() * 0.1;
          if ((CC_Pond.wave || 0) < 1.8) CC_Pond.wave = 1.75 + Math.random() * 0.1;
          if ((CC_Pond.fish || 0) < 2.5) CC_Pond.fish = 2.45 + Math.random() * 0.1;
          return origCaToi(Math.min(15, dt * cfg.biteSpeed * rj(6, 0.05)), ctx, l, c);
        }
        return origCaToi(dt, ctx, l, c);
      };
    }

    if (typeof CC_Pond.update === "function") {
      const origUpdate = CC_Pond.update.bind(CC_Pond);
      CC_Pond.update = function (dt, ctx) {
        if (cfg.vipBoost && ctx && typeof ctx === "object") {
          ctx.lineVis = castLineVis || 0.05;
          ctx.hookTake = castHookTake || 1.5;
          ctx.q = castQj || 2.2;
          CC_Pond.q = castQj || 2.2;
          if (CC_G) CC_G.q = castQj || 2.2;
        }
        let scaledDt = dt;
        const s = CC_Pond.suitor;
        const act = s && s.acts && s.acts[s.i];
        const inMouth = !!(s && !s.lineOnly && act && act.mouth);
        if (
          cfg.biteSpeed > 1 &&
          !inMouth &&
          CC_G &&
          (CC_G.state === "waiting" || CC_G.state === "sinking")
        ) {
          const waitingAsync = !!(act && act.nmCho);
          if (!waitingAsync) {
            scaledDt = Math.min(0.4, dt * cfg.biteSpeed * rj(1, 0.05));
          }
        }
        const res = origUpdate(scaledDt, ctx);
        if (res && res.mouth && !res.lineOnly) {
          tryAutoHook();
        }
        return res;
      };
    }

    if (typeof CC_Pond.hookChance === "function") {
      const origHookChance = CC_Pond.hookChance.bind(CC_Pond);
      CC_Pond.hookChance = function (sp, w, act, t, isXa) {
        const res = origHookChance(sp, w, act, t, isXa);
        if (cfg.perfectHook && act && act.mouth && !isXa && res) {
          res.p = 1;
          res.early = false;
          res.late = false;
        }
        return res;
      };
    }

    if (typeof CC_Pond.tick === "function") {
      const origTick = CC_Pond.tick.bind(CC_Pond);
      CC_Pond.tick = function (dt, q) {
        return origTick(dt, q);
      };
    }

    return true;
  }

  function callNet() {
    if (isHumanCheckOpen()) return;
    const now = performance.now();
    if (now < netCooldown) return;
    if (window.PH && window.PH.KeoDay && typeof window.PH.KeoDay.dangTha === "function" && window.PH.KeoDay.dangTha()) {
      return;
    }
    netCooldown = now + rj(260, 0.10);
    if (CC_Game && typeof CC_Game.net === "function") {
      CC_Game.net();
      return;
    }
    const btn = document.getElementById("a-net");
    if (btn) btn.click();
  }

  let pipState = { active: false, video: null, canvas: null, ctx: null, timer: 0, mutedGame: false };

  function syncGameMuteForPip(on) {
    const snd = document.getElementById("btn-sound");
    if (!snd) return;
    const txt = (snd.textContent || "").trim();
    if (on) {
      if (txt === "🔊") {
        snd.click();
        pipState.mutedGame = true;
      }
    } else if (pipState.mutedGame) {
      pipState.mutedGame = false;
      if (txt === "🔈") snd.click();
    }
  }

  function drawPipFrame(text1, text2) {
    if (!pipState.ctx || !pipState.canvas) return;
    const c = pipState.ctx;
    c.fillStyle = "#0d1418";
    c.fillRect(0, 0, 240, 135);
    c.strokeStyle = "#5fc46a";
    c.lineWidth = 3;
    c.strokeRect(4, 4, 232, 127);
    c.fillStyle = "#5fc46a";
    c.font = "bold 16px system-ui, sans-serif";
    c.fillText("Cau Dai AFK", 16, 36);
    c.fillStyle = "#e8efe9";
    c.font = "14px system-ui, sans-serif";
    c.fillText(String(text1 || "").slice(0, 26), 16, 72);
    c.fillStyle = "#93a79c";
    c.font = "12px system-ui, sans-serif";
    c.fillText(String(text2 || "").slice(0, 30), 16, 102);
  }

  function initPipVideo() {
    if (pipState.video) return pipState.video;
    if (!document.body) return null;
    try {
      const cv = document.createElement("canvas");
      cv.width = 240;
      cv.height = 135;
      pipState.canvas = cv;
      pipState.ctx = cv.getContext("2d");
      drawPipFrame("Cau Dai AFK", "San sang PiP");
      const v = document.createElement("video");
      v.muted = true;
      v.defaultMuted = true;
      v.volume = 0;
      v.autoplay = true;
      v.playsInline = true;
      v.setAttribute("playsinline", "");
      v.setAttribute("webkit-playsinline", "");
      v.setAttribute("muted", "");
      v.style.cssText = "position:fixed;width:2px;height:2px;opacity:0.01;pointer-events:none;bottom:0;right:0;";
      document.body.appendChild(v);
      const stream = cv.captureStream ? cv.captureStream(2) : null;
      if (stream) {
        if (stream.getAudioTracks) {
          stream.getAudioTracks().forEach((tr) => stream.removeTrack(tr));
        }
        v.srcObject = stream;
        const p = v.play();
        if (p && p.catch) p.catch(() => {});
      }
      v.addEventListener("leavepictureinpicture", () => {
        if (pipState.active) {
          pipState.active = false;
          syncGameMuteForPip(false);
          if (pipState.timer) { clearInterval(pipState.timer); pipState.timer = 0; }
          const b = document.getElementById("cc-h-pip");
          if (b) b.textContent = "📺 Chạy nền PiP";
        }
      });
      pipState.video = v;
      return v;
    } catch {
      return null;
    }
  }

  function togglePiP() {
    const btn = document.getElementById("cc-h-pip");
    const st = document.getElementById("cc-helper-status");
    if (pipState.active) {
      pipState.active = false;
      syncGameMuteForPip(false);
      if (pipState.timer) {
        clearInterval(pipState.timer);
        pipState.timer = 0;
      }
      try {
        if (document.pictureInPictureElement) document.exitPictureInPicture();
        else if (pipState.video && pipState.video.webkitSetPresentationMode) {
          pipState.video.webkitSetPresentationMode("inline");
        }
      } catch {}
      if (pipState.video) {
        try { pipState.video.pause(); } catch {}
      }
      if (btn) btn.textContent = "📺 Chạy nền PiP";
      return;
    }

    const v = initPipVideo();
    if (!v || !v.srcObject) {
      if (st) st.textContent = "Trình duyệt không hỗ trợ captureStream PiP";
      return;
    }

    try {
      drawPipFrame(
        CC_G ? `Trang thai: ${CC_G.state}` : "Dang cho...",
        cfg.autoCast ? "AFK dang bat" : "AFK dang tat"
      );
      const p = v.play();
      if (p && p.catch) p.catch(() => {});

      const setPipActive = (on) => {
        pipState.active = on;
        syncGameMuteForPip(on);
        if (pipState.video) {
          pipState.video.muted = true;
          pipState.video.volume = 0;
        }
        if (btn) btn.textContent = on ? "⏹️ Tắt PiP" : "📺 Chạy nền PiP";
        if (pipState.timer) {
          clearInterval(pipState.timer);
          pipState.timer = 0;
        }
        if (on) {
          pipState.timer = setInterval(() => {
            drawPipFrame(
              CC_G ? `Trang thai: ${CC_G.state}` : "Dang cho...",
              cfg.autoCast ? "AFK dang bat" : "AFK dang tat"
            );
          }, 500);
        }
      };

      const enter = () => {
        try {
          if (v.requestPictureInPicture) {
            const req = v.requestPictureInPicture();
            setPipActive(true);
            if (req && req.catch) {
              req.catch((e) => {
                setPipActive(false);
                if (st) st.textContent = `Lỗi PiP: ${e.name || e.message || e}`;
              });
            }
          } else if (v.webkitSetPresentationMode) {
            v.webkitSetPresentationMode("picture-in-picture");
            setPipActive(true);
          } else {
            if (st) st.textContent = "Thiết bị không hỗ trợ API PiP";
            return false;
          }
          return true;
        } catch (e) {
          setPipActive(false);
          if (st) st.textContent = `Lỗi PiP: ${e.name || e.message || e}`;
          return false;
        }
      };

      if (v.readyState >= 1) {
        enter();
      } else {
        v.addEventListener("loadedmetadata", enter, { once: true });
        if (st) st.textContent = "Đang nạp video PiP — bấm lại nếu chưa lên";
      }
    } catch (err) {
      if (st) st.textContent = `Lỗi PiP: ${err.name || err.message || err}`;
    }
  }

  let mixingNow = false;
  let needXa = false;
  let xaCastCount = 0;
  let xaCooldownUntil = 0;
  let needMixKind = null;
  let needLeaders = false;
  let buyingNow = false;
  let botBusySince = 0;
  let botLabel = "";
  let mixCooldownUntil = 0;
  let leaderCooldownUntil = 0;
  let lastStatusSeen = "";
  let lastActiveMk = "";
  let menuHidden = false;

  const MK_FALLBACK_PRICE = { "mk-oc": 500, "mk-loc": 800, "mk-cam": 1200, "mk-rong": 6000 };
  const MK_FALLBACK_NAME = {
    "mk-oc": "Chùm ốc",
    "mk-loc": "Cá lóc sống",
    "mk-cam": "Nắm cám to",
    "mk-rong": "Mồi Long Châu",
  };

  function isThuyQuaiPond() {
    try {
      if (window.PH && window.PH.ThuyQuai && typeof window.PH.ThuyQuai.laHo === "function") {
        return !!window.PH.ThuyQuai.laHo();
      }
      return !!(window.PH && window.PH.P && window.PH.P.pondId === "thuyquai");
    } catch {
      return false;
    }
  }

  function getTargetMoiKhung() {
    if (!isThuyQuaiPond()) return "";
    const choice = typeof cfg.autoBait === "string" ? cfg.autoBait : "auto";
    if (choice.startsWith("mk-")) return choice;
    if ((choice === "auto" || choice === "same") && lastActiveMk) return lastActiveMk;
    return "";
  }

  function ensureMoiKhung(mkId) {
    if (!mkId || !isThuyQuaiPond() || mixingNow || buyingNow) return false;
    if (CC_G && CC_G.state === "fighting") return false;
    const ph = window.PH;
    const st = document.getElementById("cc-helper-status");
    if (!ph || !ph.P || !ph.UI || typeof ph.UI.onAction !== "function") return false;
    if (ph.P.ca && !ph.P.ca.active) return false;

    const list = Array.isArray(ph.MOI_KHUNG) ? ph.MOI_KHUNG : [];
    const meta = list.find((it) => it && it.id === mkId) || null;
    const price = meta && typeof meta.gia === "number" ? meta.gia : MK_FALLBACK_PRICE[mkId] || 1000;
    const label = (meta && meta.ten) || MK_FALLBACK_NAME[mkId] || mkId;

    const getStock = () => Math.max(0, Math.floor(+(ph.P.mk && ph.P.mk[mkId]) || 0));
    const curCau = ph.P.bowls && ph.P.bowls.cau;
    if (curCau && curCau.mk === mkId && curCau.portions > 0) {
      lastActiveMk = mkId;
      return true;
    }

    if (getStock() <= 0) {
      if ((ph.P.money || 0) < price) {
        mixCooldownUntil = performance.now() + rj(20000, 0.10);
        if (st) st.textContent = `⚠️ Thiếu tiền mua ${label} (${price}k)`;
        return false;
      }
      try {
        ph.UI.onAction("kl-moi-mua", { dataset: { id: mkId } });
      } catch {}
    }

    if (getStock() > 0) {
      try {
        ph.UI.onAction("kl-moi", { dataset: { id: mkId } });
      } catch {}
      const afterCau = ph.P.bowls && ph.P.bowls.cau;
      if (afterCau && afterCau.mk === mkId && afterCau.portions > 0) {
        lastActiveMk = mkId;
        if (st) st.textContent = `✅ Đã nạp ${label} (${afterCau.portions} phần)`;
        return true;
      }
    }

    mixCooldownUntil = performance.now() + rj(15000, 0.10);
    if (st) st.textContent = `⚠️ Không nạp được ${label}`;
    return false;
  }

  function setBotBusy(kind, on) {
    if (kind === "mix") mixingNow = on;
    if (kind === "buy") buyingNow = on;
    botBusySince = mixingNow || buyingNow ? performance.now() : 0;
  }

  function checkBotWatchdog(now) {
    if ((mixingNow || buyingNow) && botBusySince > 0 && now - botBusySince > 5000) {
      mixingNow = false;
      buyingNow = false;
      botBusySince = 0;
      const closeBtn = document.getElementById("panel-close");
      if (closeBtn && isOverlayOpen()) closeBtn.click();
    }
  }

  function getSavedPondId() {
    try {
      if (window.PH && window.PH.P && window.PH.P.pondId) return window.PH.P.pondId;
      const raw = localStorage.getItem("caudai_dai_v1") || localStorage.getItem("cauca_dai_v1");
      if (raw) {
        const d = JSON.parse(raw);
        if (d && d.pondId) return d.pondId;
      }
    } catch {}
    return "rophi";
  }

  function autoBuyLeaders() {
    if (buyingNow || mixingNow) return;
    setBotBusy("buy", true);
    botLabel = "🤖 Mua thêm thẻo…";
    const st = document.getElementById("cc-helper-status");
    try {
      const ph = window.PH;
      if (ph && ph.P && ph.UI && typeof ph.UI.onAction === "function") {
        if ((ph.P.money || 0) >= 40) {
          const before = ph.P.leaders || 0;
          ph.UI.onAction("buyleaders");
          if ((ph.P.leaders || 0) > before) {
            if (st) st.textContent = "✅ Đã mua thêm 10 thẻo";
            setBotBusy("buy", false);
            botLabel = "";
            return;
          }
        } else {
          leaderCooldownUntil = performance.now() + rj(20000, 0.10);
          if (st) st.textContent = "⚠️ Không đủ tiền mua thẻo";
          setBotBusy("buy", false);
          botLabel = "";
          return;
        }
      }
    } catch {}
    const shopBtn = document.querySelector('button[data-panel="shop"]');
    if (!shopBtn) {
      setBotBusy("buy", false);
      return;
    }
    shopBtn.click();
    setTimeout(() => {
      const buyBtn = document.querySelector('#panel-body button[data-act="buyleaders"]');
      if (buyBtn && !buyBtn.disabled) {
        buyBtn.click();
        if (st) st.textContent = "✅ Đã mua thêm 10 thẻo";
      } else {
        leaderCooldownUntil = performance.now() + rj(20000, 0.10);
        if (st) st.textContent = "⚠️ Không đủ tiền mua thẻo";
      }
      setTimeout(() => {
        const closeBtn = document.getElementById("panel-close");
        if (closeBtn) closeBtn.click();
        setBotBusy("buy", false);
        botLabel = "";
      }, rjI(150, 0.10));
    }, rjI(150, 0.10));
  }

  function hasEmptyBowl(kind) {
    try {
      const bowls = window.PH && window.PH.P && window.PH.P.bowls;
      if (bowls) {
        const b = bowls[kind === "xa" ? "xa" : "cau"];
        return !b || !(b.portions > 0);
      }
    } catch {}
    const gMoi = document.getElementById("g-moi");
    const moiTitle = (gMoi?.getAttribute("title") || gMoi?.textContent || "").toLowerCase();
    if (!moiTitle) return false;
    if (kind === "xa") {
      if (moiTitle.includes("chậu xả còn") || moiTitle.includes("xả còn")) return false;
      return (
        moiTitle.includes("chưa có chậu xả") ||
        moiTitle.includes("xả chưa trộn") ||
        moiTitle.includes("hết chậu xả") ||
        moiTitle.includes("hết chậu mồi xả")
      );
    }
    if (moiTitle.includes("chậu câu còn") || moiTitle.includes("câu còn")) return false;
    return (
      moiTitle.includes("chưa có chậu câu") ||
      moiTitle.includes("câu chưa trộn") ||
      moiTitle.includes("hết chậu câu") ||
      moiTitle.includes("hết chậu mồi câu")
    );
  }

  function autoMixBait(kind, onDone) {
    if (mixingNow || buyingNow) return;
    const targetKind = kind === "xa" ? "xa" : "cau";
    const st = document.getElementById("cc-helper-status");

    // If mixing cau and a Mồi Khủng is targeted on Hồ Thủy Quái, use direct kl-moi flow
    if (targetKind === "cau") {
      const wantMk = getTargetMoiKhung();
      if (wantMk) {
        const ok = ensureMoiKhung(wantMk);
        if (onDone) onDone(ok);
        return;
      }
      // Unmount active Mồi Khủng safely before mixing powder bait so remaining portions return to inventory
      try {
        if (
          window.PH &&
          window.PH.P &&
          window.PH.P.bowls &&
          window.PH.P.bowls.cau &&
          window.PH.P.bowls.cau.mk &&
          window.PH.UI &&
          typeof window.PH.UI.onAction === "function"
        ) {
          window.PH.UI.onAction("kl-moi-cat");
        }
      } catch {}
    }

    setBotBusy("mix", true);
    botLabel = targetKind === "xa" ? "🤖 Trộn mồi xả…" : "🤖 Trộn mồi câu…";
    const finish = (ok, msg) => {
      if (msg && st) st.textContent = msg;
      if (!ok && targetKind === "xa") {
        needXa = false;
        xaCastCount = 0;
        xaCooldownUntil = performance.now() + rj(30000, 0.10);
      }
      setBotBusy("mix", false);
      botLabel = "";
      if (onDone) onDone(ok);
    };
    const mixBtn = document.getElementById("btn-mix");
    const mixAlreadyOpen = !!(window.PH && window.PH.UI && window.PH.UI.current === "mix" && isOverlayOpen());
    if (!mixAlreadyOpen) {
      if (!mixBtn) {
        finish(false);
        return;
      }
      mixBtn.click();
    }
    const baitChoice = targetKind === "cau" && typeof cfg.autoBait === "string" ? cfg.autoBait : "auto";

    const runBuyAndDo = () => {
      const activeTab = document.querySelector('#panel-body button[data-act="mkind"].good');
      if (activeTab && activeTab.dataset && activeTab.dataset.k !== targetKind) {
        mixCooldownUntil = performance.now() + rj(20000, 0.10);
        const closeBtn = document.getElementById("panel-close");
        if (closeBtn) closeBtn.click();
        finish(false);
        return;
      }
      const buyStep = (left) => {
        const buyMissing = document.querySelector(
          '#panel-body button[data-act="mmuathieu"]:not([disabled])'
        );
        if (buyMissing && left > 0) {
          buyMissing.click();
          setTimeout(() => buyStep(left - 1), rjI(130, 0.10));
          return;
        }
        const nextBuy = document.querySelector(
          '#panel-body button[data-act="buying"]:not([disabled])'
        );
        if (nextBuy && left > 0) {
          nextBuy.click();
          setTimeout(() => buyStep(left - 1), rjI(80, 0.10));
          return;
        }
        setTimeout(() => {
          const doBtn =
            document.querySelector('#panel-body button.good[data-act="mdo"]:not([disabled])') ||
            document.querySelector('#panel-body button[data-act="mdo"]:not([disabled])');
          if (doBtn && !doBtn.disabled) {
            doBtn.click();
            setTimeout(() => {
              const closeBtn = document.getElementById("panel-close");
              if (closeBtn) closeBtn.click();
              finish(
                true,
                targetKind === "xa"
                  ? "✅ Đã tự mua & trộn mồi xả"
                  : "✅ Đã tự mua & trộn mồi câu"
              );
            }, rjI(140, 0.10));
          } else {
            mixCooldownUntil = performance.now() + rj(20000, 0.10);
            const closeBtn = document.getElementById("panel-close");
            if (closeBtn) closeBtn.click();
            finish(false, "⚠️ Thiếu tiền hoặc nguyên liệu");
          }
        }, rjI(80, 0.10));
      };
      buyStep(6);
    };

    const pickPresetRecipe = () => {
      const baiTab = document.querySelector('#panel-body button[data-act="mtab"][data-v="bai"]');
      if (baiTab && !baiTab.classList.contains("on")) baiTab.click();
      setTimeout(() => {
        const specificIdx = baitChoice.startsWith("r:") ? baitChoice.slice(2) : "";
        if (specificIdx) {
          const exactBtn = document.querySelector(`#panel-body button[data-act="mrecipe"][data-i="${specificIdx}"]`);
          if (exactBtn) {
            exactBtn.click();
            setTimeout(runBuyAndDo, rjI(100, 0.10));
            return;
          }
          if (window.PH && window.PH.UI && typeof window.PH.UI.onAction === "function") {
            try {
              window.PH.UI.onAction("mrecipe", { dataset: { i: specificIdx } });
              setTimeout(runBuyAndDo, rjI(100, 0.10));
              return;
            } catch {}
          }
          const moreBtn = document.querySelector('#panel-body button[data-act="mxemthem"]');
          if (moreBtn) moreBtn.click();
          const allBtn = document.querySelector('#panel-body button[data-act="mtatca"]');
          if (allBtn) allBtn.click();
          setTimeout(() => {
            const btn2 = document.querySelector(`#panel-body button[data-act="mrecipe"][data-i="${specificIdx}"]`);
            if (btn2) {
              btn2.click();
              setTimeout(runBuyAndDo, rjI(100, 0.10));
              return;
            }
            const fallback = document.querySelector('#panel-body button[data-act="mrecipe"]');
            if (fallback) {
              fallback.click();
              setTimeout(runBuyAndDo, rjI(100, 0.10));
              return;
            }
            mixCooldownUntil = performance.now() + rj(20000, 0.10);
            const closeBtn = document.getElementById("panel-close");
            if (closeBtn) closeBtn.click();
            finish(false, "Không thấy bài mồi đã chọn");
          }, rjI(90, 0.10));
          return;
        }

        const allTab = document.querySelector('#panel-body button[data-act="mca"][data-v=""]');
        const pickRecipe = () => {
          const list = Array.from(document.querySelectorAll('#panel-body button[data-act="mrecipe"]'));
          const matchKind = (btn) => {
            const name = (btn.querySelector(".tm-bai-ten, b")?.textContent || btn.textContent || "").trim();
            const isXaRecipe = name.startsWith("🌫");
            return targetKind === "xa" ? isXaRecipe : !isXaRecipe;
          };
          return list.find((btn) => btn.classList.contains("tm-gy") && matchKind(btn)) || list.find(matchKind);
        };
        let recipe = pickRecipe();
        if (!recipe && allTab && !allTab.classList.contains("good")) {
          allTab.click();
        }
        setTimeout(() => {
          recipe = pickRecipe();
          if (!recipe) {
            mixCooldownUntil = performance.now() + rj(20000, 0.10);
            const closeBtn = document.getElementById("panel-close");
            if (closeBtn) closeBtn.click();
            finish(false, `Không thấy bài ${targetKind === "xa" ? "xả" : "câu"}`);
            return;
          }
          recipe.click();
          setTimeout(runBuyAndDo, rjI(100, 0.10));
        }, !recipe && allTab ? rjI(70, 0.10) : 0);
      }, baiTab && !baiTab.classList.contains("on") ? rjI(70, 0.10) : 0);
    };

    setTimeout(() => {
      const tab = document.querySelector(
        `#panel-body button[data-act="mkind"][data-k="${targetKind}"]`
      );
      if (tab && !tab.classList.contains("good")) tab.click();
      setTimeout(() => {
        if (targetKind === "cau" && baitChoice === "same") {
          const curBowl = window.PH && window.PH.P && window.PH.P.bowls && window.PH.P.bowls.cau;
          if (curBowl && curBowl.parts && Object.keys(curBowl.parts).length > 0) {
            const repeatBtn = document.querySelector('#panel-body button[data-act="mlai"]');
            if (repeatBtn) {
              repeatBtn.click();
              setTimeout(runBuyAndDo, rjI(100, 0.10));
              return;
            }
            if (window.PH && window.PH.UI && typeof window.PH.UI.onAction === "function") {
              try {
                window.PH.UI.onAction("mlai");
                setTimeout(runBuyAndDo, rjI(100, 0.10));
                return;
              } catch {}
            }
          }
        }
        if (targetKind === "cau" && baitChoice === "saved") {
          const luuTab = document.querySelector('#panel-body button[data-act="mtab"][data-v="luu"]');
          if (luuTab) {
            if (!luuTab.classList.contains("on")) luuTab.click();
            setTimeout(() => {
              const savedBtn = document.querySelector('#panel-body button[data-act="mluu-dung"]');
              if (savedBtn) {
                savedBtn.click();
                setTimeout(runBuyAndDo, rjI(100, 0.10));
                return;
              }
              pickPresetRecipe();
            }, rjI(80, 0.10));
            return;
          }
        }
        pickPresetRecipe();
      }, rjI(80, 0.10));
    }, rjI(100, 0.10));
  }

  function hasMissingXaBowl() {
    return hasEmptyBowl("xa");
  }

  function isChumSignal(text) {
    return (
      text.includes("kẹp xả lại") ||
      text.includes("ổ tan") ||
      text.includes("ổ đã tan") ||
      text.includes("ổ nguội") ||
      text.includes("xả lại ổ") ||
      text.includes("ổ đã trôi") ||
      text.includes("ổ chưa lên")
    );
  }

  function scanGameSignals() {
    const now = performance.now();
    const statusText = (document.getElementById("status")?.textContent || "").toLowerCase();
    if (statusText && statusText !== lastStatusSeen) {
      lastStatusSeen = statusText;
      if (now > xaCooldownUntil && isChumSignal(statusText)) {
        needXa = true;
        xaCastCount = 0;
      }
    }

    const toastBox = document.getElementById("toasts");
    if (toastBox) {
      const children = toastBox.children;
      for (let i = 0; i < children.length; i++) {
        const el = children[i];
        if (el.dataset && el.dataset.ccSeen) continue;
        if (el.dataset) el.dataset.ccSeen = "1";
        const t = (el.textContent || "").toLowerCase();
        if (now > xaCooldownUntil && isChumSignal(t)) {
          needXa = true;
          xaCastCount = 0;
        }
        if (t.includes("ổ đã đủ mồi")) {
          needXa = false;
          xaCastCount = 0;
          xaCooldownUntil = now + rj(60000, 0.10);
        }
        if (t.includes("hết thẻo buộc sẵn")) {
          needLeaders = true;
        }
        if (t.includes("hết chậu mồi xả") || t.includes("chưa có chậu mồi xả")) {
          needMixKind = "xa";
        } else if (t.includes("hết chậu mồi câu") || t.includes("chưa có chậu mồi câu")) {
          needMixKind = "cau";
        }
      }
    }

    return { statusText };
  }

  function runBotStep(g, now, stEl) {
    checkBotWatchdog(now);
    scanGameSignals();
    if (!cfg.autoCast) return;
    if (isHumanCheckOpen()) {
      if (stEl) stEl.textContent = "⏸ Tạm dừng: chờ bạn xác nhận";
      return;
    }
    if (g.state === "fighting") {
      casting = false;
      return;
    }

    // Stage 1: Active cast precision (bullseye spotX + anti-stuck release even after window blur)
    if (casting && g.state !== "charging" && g.state !== "hand") {
      casting = false;
    }
    if (g.state === "charging") {
      if (!chargingSince) {
        chargingSince = now;
        castTargetPower = 0.71 + Math.random() * 0.13;
        chargeTimeout = rj(1600, 0.10);
      }
      if ((g.power >= (castTargetPower || 0.76) || now - chargingSince > chargeTimeout) && now > releaseCooldown) {
        casting = false;
        chargingSince = 0;
        castTargetPower = 0;
        lastAutoCastAt = now;
        releaseCooldown = now + rj(350, 0.10);
        if (CC_Game && CC_Game.input) CC_Game.input.down = true;
        fireSpace(false);
      }
      return;
    }
    chargingSince = 0;
    castTargetPower = 0;
    if (g.state === "flying" && g.fly && typeof g.spotX === "number") {
      g.fly.x1 = g.spotX + (Math.random() * 2 - 1) * 0.02;
      return;
    }
    if (g.state === "sinking" && now - lastAutoCastAt < 4000 && typeof g.spotX === "number") {
      g.floatX = g.spotX + (Math.random() * 2 - 1) * 0.02;
      return;
    }

    // Wait while bot owns an async shop/mix flow
    if (mixingNow || buyingNow) {
      if (stEl && botLabel) stEl.textContent = botLabel;
      return;
    }

    // Stage 2: Modal pipeline (kc-xem -> resume -> catch -> cautiep -> 2D/3D -> payout -> ticket -> seat)
    const kcXem = document.getElementById("kc-xem");
    if (kcXem && !kcXem.classList.contains("hidden")) {
      if (now <= castCooldown) return;
      const kcDong = document.getElementById("kc-dong");
      castCooldown = now + rj(350, 0.10);
      if (kcDong) kcDong.click();
      else kcXem.classList.add("hidden");
      return;
    }

    if (isOverlayOpen()) {
      if (now <= castCooldown) return;
      const resumeBtn = document.querySelector('#panel-body button[data-act="dao-nghi-thoi"]');
      if (resumeBtn) {
        castCooldown = now + rj(700, 0.10);
        resumeBtn.click();
        return;
      }
      const ngamBtn = document.querySelector('#panel-body button[data-act="sk-ngamdong"]');
      if (ngamBtn) {
        castCooldown = now + rj(500, 0.10);
        ngamBtn.click();
        return;
      }
      if (g.state === "landed" || (window.PH && window.PH.UI && window.PH.UI.current === "catch")) {
        const btn =
          document.querySelector('#panel-body .catch .btns button[data-act="c-keep"]:not([disabled])') ||
          document.querySelector('#panel-body .catch .btns button[data-act="c-latvot"]:not([disabled])') ||
          document.querySelector('#panel-body .catch .btns button[data-act="c-release"]:not([disabled])') ||
          document.querySelector('#panel-body .catch .btns button.good:not([data-act="kc-khoe"]):not([disabled])') ||
          document.querySelector('#panel-body .catch .btns button:not([data-act="kc-khoe"]):not([disabled])') ||
          document.getElementById("panel-close");
        if (btn) {
          castCooldown = now + rj(350, 0.10);
          lastCatchClosedAt = now;
          postCatchDelay = rj(2400, 0.15);
          btn.click();
        }
        return;
      }
      const ctTiepBtn = document.querySelector('#panel-body button[data-act="ct-tiep"]:not([disabled])');
      if (ctTiepBtn) {
        castCooldown = now + rj(900, 0.10);
        needXa = false;
        xaCastCount = 0;
        needMixKind = null;
        ctTiepBtn.click();
        return;
      }
      const ctThoiBtn = document.querySelector('#panel-body button[data-act="ct-thoi"]');
      if (ctThoiBtn) {
        castCooldown = now + rj(900, 0.10);
        ctThoiBtn.click();
        return;
      }
      if (g.state === "hand") {
        const viewBtn =
          document.querySelector('#panel-body [data-act="gn-chon"][data-v="2d"]') ||
          document.querySelector('#panel-body [data-act="gn-chon"]');
        if (viewBtn) {
          castCooldown = now + rj(700, 0.10);
          viewBtn.click();
          return;
        }
        const payoutBtn = document.querySelector('#panel-body button[data-act="payout"]');
        if (payoutBtn) {
          castCooldown = now + rj(900, 0.10);
          payoutBtn.click();
          return;
        }
        const fixedPond = cfg.autoPond && cfg.autoPond !== "auto" ? cfg.autoPond : "";
        const pid = fixedPond || getSavedPondId();
        const exactTicketBtn = document.querySelector(
          `#panel-body button[data-act="buyticket"][data-id="${pid}"]:not([disabled])`
        );
        const ticketBtn =
          exactTicketBtn ||
          (!fixedPond ? document.querySelector('#panel-body button[data-act="buyticket"]:not([disabled])') : null);
        if (ticketBtn) {
          castCooldown = now + rj(900, 0.10);
          needXa = false;
          xaCastCount = 0;
          xaCooldownUntil = 0;
          needMixKind = null;
          ticketBtn.click();
          return;
        } else if (fixedPond && document.querySelector(`#panel-body button[data-act="buyticket"][data-id="${pid}"]`)) {
          if (stEl) stEl.textContent = `⚠️ Chưa đủ tiền mua vé (${pid})`;
          return;
        }
        const picks = document.querySelectorAll('#panel-body button[data-act="pick"]:not([disabled])');
        const pickBtn = picks.length ? picks[Math.floor(Math.random() * picks.length)] : null;
        if (pickBtn) {
          castCooldown = now + rj(700, 0.10);
          pickBtn.click();
          return;
        }
        const setupDoneBtn = document.querySelector('#panel-body button[data-act="setupdone"]');
        if (setupDoneBtn) {
          castCooldown = now + rj(500, 0.10);
          setupDoneBtn.click();
          return;
        }
        const curPanel = window.PH && window.PH.UI && window.PH.UI.current;
        if (curPanel === "setup" || curPanel === "mix") {
          const closeBtn = document.getElementById("panel-close");
          if (closeBtn) {
            castCooldown = now + rj(500, 0.10);
            closeBtn.click();
          }
        }
      }
      return;
    }

    // Stage 3: Waiting pipeline (xa 1-cast dump vs cau bait/drift guard)
    if (g.state === "waiting") {
      if (now <= castCooldown) return;
      if (g.rig && g.rig.kind === "xa") {
        if (now - waitingSince >= waitCheckDelay) {
          xaCastCount++;
          needXa = false;
          xaCooldownUntil = now + rj(30000, 0.10);
          if (stEl) stEl.textContent = "🤖 Giật xả (1/1) → về mồi câu";
          castCooldown = now + rj(900, 0.10);
          fireSpace(true);
          setTimeout(() => fireSpace(false), rjI(25, 0.15));
        }
        return;
      }
      if (!(CC_Pond && CC_Pond.suitor) && now - waitingSince >= waitCheckDelay) {
        const rig = g.rig;
        const flungOff = !!(rig && rig.baitLeft && rig.baitLeft[0] <= 0 && rig.baitLeft[1] <= 0);
        const dissolved = !!(rig && rig.baits && rig.baits[0] + rig.baits[1] <= 0.0039);
        const offSpot = Math.abs((g.floatX || 0) - (g.spotX || 0)) > offSpotThresh;
        if (g.sol && g.sol.leadOnBottom && stEl) {
          stEl.textContent = "⚠️ Chì nằm đáy — bấm C giảm độ sâu phao";
        }
        if (flungOff || dissolved || offSpot) {
          if (stEl) {
            stEl.textContent = flungOff || dissolved ? "🤖 Nhấc cần: hết mồi" : "🤖 Nhấc cần: lệch ổ";
          }
          castCooldown = now + rj(900, 0.10);
          fireSpace(true);
          setTimeout(() => fireSpace(false), rjI(25, 0.15));
        }
      }
      return;
    }

    // Stage 4: Hand supplies & mode selection pipeline (xa scoop -> leaders -> xa/cau mode -> mix -> cast)
    const xaApi = window.PH && window.PH.XaO;
    if (xaApi && typeof xaApi.dang === "function" && xaApi.dang()) {
      if (!xaHoldSince) xaHoldSince = now;
      const phase = typeof xaApi.ten === "function" ? xaApi.ten() : "";
      if (now - xaHoldSince > 10000) {
        xaHoldSince = 0;
        xaThiaThrows = 0;
        needXa = false;
        xaCooldownUntil = now + rj(30000, 0.10);
        try { xaApi.huy("nut"); } catch {}
        return;
      }
      if (phase === "SAN_SANG" || phase === "LAY_LUC") {
        const foodNow = CC_Pond ? CC_Pond.food || 0 : 0;
        if (!cfg.autoXa || !needXa || xaThiaThrows >= 2 || (xaThiaThrows >= 1 && foodNow >= rj(2.0, 0.10))) {
          xaHoldSince = 0;
          xaThiaThrows = 0;
          needXa = false;
          xaCooldownUntil = now + rj(45000, 0.10);
          try { xaApi.huy("nut"); } catch {}
          if (stEl) stEl.textContent = "🤖 Cất cây xả → về câu";
        } else {
          xaThiaThrows++;
          xaHoldSince = now;
          if (stEl) stEl.textContent = `🤖 Xả ổ chuẩn tâm (${xaThiaThrows})…`;
          try { xaApi.nem(Math.round((0.72 + Math.random() * 0.12) * 100) / 100); } catch {}
        }
      }
      return;
    }
    xaHoldSince = 0;

    if (g.state !== "hand") return;

    if (isThuyQuaiPond()) {
      const curMk = window.PH && window.PH.P && window.PH.P.bowls && window.PH.P.bowls.cau && window.PH.P.bowls.cau.mk;
      if (curMk) lastActiveMk = curMk;
    } else {
      lastActiveMk = "";
    }

    if (window.PH && window.PH.P && window.PH.P.ca && !window.PH.P.ca.active) {
      if (now > castCooldown) {
        castCooldown = now + rj(900, 0.10);
        if (window.PH.UI && typeof window.PH.UI.open === "function") {
          window.PH.UI.open("pond");
        } else {
          const pondBtn = document.querySelector('button[data-panel="pond"]');
          if (pondBtn) pondBtn.click();
        }
      }
      return;
    }

    if (cfg.autoXa && !needXa && now > xaCooldownUntil && CC_Pond) {
      if ((CC_Pond.food || 0) < xaFoodLow) {
        needXa = true;
        xaCastCount = 0;
        xaThiaThrows = 0;
        xaFoodLow = 1.05 + Math.random() * 0.30;
      }
    }
    if (needXa && CC_Pond && (CC_Pond.food || 0) >= xaFoodHigh) {
      needXa = false;
      xaCastCount = 0;
      xaThiaThrows = 0;
      xaFoodHigh = 4.30 + Math.random() * 0.40;
    }

    if (!needLeaders && window.PH && window.PH.P && typeof window.PH.P.leaders === "number" && window.PH.P.leaders <= 0) {
      needLeaders = true;
    }

    if (needLeaders && now > leaderCooldownUntil) {
      needLeaders = false;
      autoBuyLeaders();
      return;
    }

    if (needMixKind && now > mixCooldownUntil) {
      const k = needMixKind;
      needMixKind = null;
      if (k === "cau" && getTargetMoiKhung()) {
        if (ensureMoiKhung(getTargetMoiKhung())) return;
      } else if (hasEmptyBowl(k) || !document.getElementById("g-moi")?.textContent) {
        autoMixBait(k);
        return;
      }
    }

    const xaBtn = document.getElementById("btn-xa");
    if (cfg.autoXa && needXa) {
      if (hasMissingXaBowl() && now > mixCooldownUntil) {
        autoMixBait("xa");
        return;
      }
      if (!hasMissingXaBowl()) {
        const canThia =
          xaApi &&
          typeof xaApi.lay === "function" &&
          typeof xaApi.nem === "function" &&
          !(window.PH && window.PH.ThachDau && window.PH.ThachDau.chan && window.PH.ThachDau.chan()) &&
          !(window.PH && window.PH.P && window.PH.P.pondId === "thidau");
        if (canThia) {
          if (xaApi.dungKep && xaApi.dungKep()) {
            if (g.xa && xaBtn) xaBtn.click();
            try { xaApi.chonCach("thia"); } catch {}
          }
          if (xaApi.khoa && xaApi.khoa() === "") {
            xaThiaThrows = 0;
            if (xaApi.lay()) {
              xaHoldSince = now;
              if (stEl) stEl.textContent = "🤖 Lấy cây xả…";
              return;
            }
          }
        }
        // Fallback: Kẹp xả (hồ cấm ném tay / bản cũ)
        if (xaCastCount >= 1) {
          needXa = false;
          xaCastCount = 0;
          xaCooldownUntil = now + rj(30000, 0.10);
          if (g.xa && xaBtn) xaBtn.click();
        } else {
          if (xaApi && xaApi.dungKep && !xaApi.dungKep() && typeof xaApi.chonCach === "function") {
            try { xaApi.chonCach("kep"); } catch {}
          }
          if (!g.xa && xaBtn) xaBtn.click();
        }
      }
    } else if (g.xa && xaBtn) {
      if (xaApi && xaApi.dungKep && !xaApi.dungKep() && typeof xaApi.chonCach === "function") {
        try { xaApi.chonCach("kep"); } catch {}
      }
      xaBtn.click();
    }

    if (!g.xa && now > mixCooldownUntil) {
      const wantMk = getTargetMoiKhung();
      if (wantMk) {
        const curCau = window.PH && window.PH.P && window.PH.P.bowls && window.PH.P.bowls.cau;
        if (!curCau || curCau.mk !== wantMk || !(curCau.portions > 0)) {
          ensureMoiKhung(wantMk);
          return;
        }
      } else if (hasEmptyBowl("cau")) {
        autoMixBait("cau");
        return;
      }
    }

    // Stage 5: Cast
    if (now > castCooldown && !casting) {
      if (!g.xa && hasEmptyBowl("cau")) {
        return;
      }
      if (!cfg.fastOneHit && lastCatchClosedAt && now - lastCatchClosedAt < postCatchDelay) {
        return;
      }
      if (g.tooDeep) {
        if (stEl) stEl.textContent = "⚠️ Phao quá sâu — mở Cân phao (C)";
        return;
      }
      casting = true;
      castCooldown = now + rj(900, 0.10);
      castQj = 2.15 + Math.random() * 0.15;
      castLineVis = 0.045 + Math.random() * 0.012;
      castHookTake = 1.45 + Math.random() * 0.10;
      fireSpace(true);
      setTimeout(() => {
        if (casting || (CC_G && CC_G.state === "charging")) {
          casting = false;
          lastAutoCastAt = performance.now();
          if (CC_Game && CC_Game.input) CC_Game.input.down = true;
          fireSpace(false);
        }
      }, rjI(1100, 0.10));
    }
  }

  function startLoop() {
    if (loopStarted) return;
    loopStarted = true;

    const tick = () => {
      if (!CC_G) return;

      if (!pondHooked && CC_Pond && document.readyState !== "loading") {
        hookPond();
      }

      const now = performance.now();
      const g = CC_G;

      if (g.state !== lastState) {
        if (g.state === "fighting") fightEnterAt = now;
        if (g.state === "waiting") {
          waitingSince = now;
          waitCheckDelay = rj(1500, 0.15);
          offSpotThresh = 0.60 + Math.random() * 0.12;
        }
        lastState = g.state;
      }

      const stEl = document.getElementById("cc-helper-status");
      if (stEl) {
        if (g.state === "waiting" || g.state === "sinking") {
          const s = CC_Pond && CC_Pond.suitor;
          const act = s && s.acts && s.acts[s.i];
          stEl.textContent = act && act.mouth
            ? "🐟 Cá đang ngậm mồi!"
            : s
            ? `🐟 Cá đang vào ổ (${cfg.biteSpeed}x)`
            : `⏳ Đang chờ cá (${cfg.biteSpeed}x)`;
        } else if (g.state === "fighting") {
          if (cfg.fastOneHit && g.fight) {
            const ft = g.fightTime || 0;
            const wTxt = typeof g.fight.w === "number" ? ` · ${g.fight.w.toFixed(1)}kg` : "";
            stEl.textContent = ft >= 1.6
              ? `⚡ Đang vợt 1 phát${wTxt}…`
              : `⚡ Kéo nhanh ${ft.toFixed(1)}/1.6s${wTxt}`;
          } else if (cfg.oneHit && g.fight) {
            const targetSec = getTargetFightSec(g.fight);
            const curSec = Math.min(targetSec, g.fightTime || 0);
            const wTxt = typeof g.fight.w === "number" ? ` · ${g.fight.w.toFixed(1)}kg` : "";
            stEl.textContent = curSec >= targetSec
              ? `🥅 Đang vợt (${targetSec.toFixed(1)}s${wTxt})…`
              : `⚡ Dắt chuẩn ${curSec.toFixed(1)}/${targetSec.toFixed(1)}s${wTxt}`;
          } else {
            stEl.textContent = "🎣 Đang kéo cá";
          }
        } else {
          stEl.textContent = `✅ Đã kết nối (${g.state})`;
        }
      }

      tryAutoHook();

      if (g.state === "fighting" && g.fight) {
        const f = g.fight;
        if (!fightProtoHooked) {
          hookFightProto(CC_FightProto || Object.getPrototypeOf(f));
        }
        if (cfg.fastOneHit || cfg.oneHit || cfg.noSnap) {
          f.overload = false;
          f.overAcc = 0;
          f.breakAcc = 0;
          f.crack = 0;
          f.votTruot = 0;
          f.quayT = 0;
          const armFloor = f.__armFloor || (f.__armFloor = 0.78 + Math.random() * 0.06);
          if (typeof f.arm === "number" && f.arm < armFloor) f.arm = armFloor;
          if (f.loi) {
            f.loi.bao = 0;
            f.loi.t = 0;
          }
          if (f.kl) {
            f.kl.khe = null;
            f.kl.nhayT = 0;
            f.kl.sapNhay = 0;
          }
          const latCap = f.__latCap || (f.__latCap = 0.84 + Math.random() * 0.06);
          if (typeof f.lat === "number" && Math.abs(f.lat) > latCap) {
            f.lat = Math.sign(f.lat) * latCap;
          }
        }
        if (cfg.fastOneHit) {
          if (CC_Game && CC_Game.input) {
            const isAim = !!(window.PH && window.PH.P && window.PH.P.fightCtl === "aim");
            if (isAim) {
              const aimDeg = f.__aimDeg || (f.__aimDeg = 68 + Math.random() * 8);
              CC_Game.input.aim = (aimDeg * Math.PI) / 180;
            } else {
              CC_Game.input.holdKey = true;
              CC_Game.input.carryUntil = 0;
            }
            botHoldingFight = true;
          }
          const fastSec = f.__fastNetSec || (f.__fastNetSec = 1.45 + Math.random() * 0.18);
          if ((g.fightTime || 0) >= fastSec) {
            f.landable = true;
            f.stamina = 0;
            f.fx = 1.2;
            f.fy = 0;
            f.lat = 0;
            f.latV = 0;
            f.votTruot = 0;
            callNet();
          } else if (typeof f.stamina === "number") {
            f.stamina = Math.max(0, f.stamina - rj(0.03, 0.15));
          }
        } else if (cfg.oneHit) {
          if (CC_Game && CC_Game.input) {
            const isAim = !!(window.PH && window.PH.P && window.PH.P.fightCtl === "aim");
            if (isAim) {
              const aimDeg = f.__aimDeg || (f.__aimDeg = 68 + Math.random() * 8);
              CC_Game.input.aim = (aimDeg * Math.PI) / 180;
            } else {
              CC_Game.input.holdKey = true;
              CC_Game.input.carryUntil = 0;
            }
            botHoldingFight = true;
          }
          const targetSec = getTargetFightSec(f);
          const ft = g.fightTime || 0;
          if (ft >= targetSec) {
            f.landable = true;
            f.stamina = 0;
            f.fx = 1.2;
            f.fy = 0;
            f.lat = 0;
            f.latV = 0;
            callNet();
          } else {
            const targetStam = Math.max(rj(0.08, 0.20), 1 - ft / targetSec);
            if (typeof f.stamina === "number" && f.stamina > targetStam) {
              f.stamina = Math.max(targetStam, f.stamina - rj(0.012, 0.15));
            }
          }
        } else {
          if (botHoldingFight) {
            botHoldingFight = false;
            if (CC_Game && CC_Game.input) {
              CC_Game.input.holdKey = false;
              CC_Game.input.aim = null;
            }
          }
          if (cfg.noSnap && (!CC_Game || (CC_Game.holding && CC_Game.holding()))) {
            if (typeof f.stamina === "number") {
              f.stamina = Math.max(0, f.stamina - rj(0.015, 0.15));
            }
          }
        }
      } else if (botHoldingFight) {
        botHoldingFight = false;
        if (CC_Game && CC_Game.input) {
          CC_Game.input.holdKey = false;
          CC_Game.input.aim = null;
        }
      }

      runBotStep(g, now, stEl);
    };
    const loop = () => {
      requestAnimationFrame(loop);
      tick();
    };
    requestAnimationFrame(loop);
    setInterval(() => {
      if (document.hidden || pipState.active) tick();
    }, 220);
  }

  function createUI() {
    if (!document.body || !document.head || document.getElementById("cc-helper-box")) return;
    const style = document.createElement("style");
    style.textContent = `
      #cc-helper-box {
        position: fixed;
        top: max(6px, env(safe-area-inset-top));
        right: max(6px, env(safe-area-inset-right));
        z-index: 99999;
        width: 356px;
        max-width: calc(100vw - 12px);
        max-height: calc(100vh - 12px);
        display: flex;
        flex-direction: column;
        background: rgba(11, 20, 25, 0.94);
        color: #e8efe9;
        border: 1px solid rgba(95, 196, 106, 0.52);
        border-radius: 12px;
        font: 12px/1.25 system-ui, -apple-system, sans-serif;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55);
        user-select: none;
        -webkit-user-select: none;
        -webkit-backdrop-filter: blur(8px);
        backdrop-filter: blur(8px);
        box-sizing: border-box;
      }
      #cc-helper-box * {
        box-sizing: border-box;
      }
      #cc-helper-box.min {
        width: auto;
        border-radius: 999px;
      }
      #cc-helper-box.stealth {
        display: none !important;
      }
      #cc-helper-hint {
        position: fixed;
        top: max(10px, env(safe-area-inset-top));
        left: 50%;
        transform: translateX(-50%);
        z-index: 99999;
        padding: 6px 12px;
        border-radius: 999px;
        background: rgba(11, 20, 25, 0.92);
        color: #e8efe9;
        border: 1px solid rgba(95, 196, 106, 0.55);
        font: 600 11.5px/1.3 system-ui, -apple-system, sans-serif;
        pointer-events: none;
        white-space: nowrap;
        max-width: calc(100vw - 16px);
        overflow: hidden;
        text-overflow: ellipsis;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
      }
      #cc-helper-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 6px 10px;
        background: rgba(95, 196, 106, 0.16);
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 11px 11px 0 0;
        cursor: move;
        touch-action: none;
        font-weight: 700;
        font-size: 12.5px;
        flex-shrink: 0;
      }
      #cc-helper-box.min #cc-helper-head {
        border-bottom: 0;
        border-radius: 999px;
        padding: 5px 10px;
      }
      #cc-helper-box.min #cc-helper-title {
        display: none;
      }
      .cc-h-hbtns {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      #cc-helper-min, #cc-helper-hide {
        background: rgba(255, 255, 255, 0.09);
        border: 1px solid rgba(255, 255, 255, 0.14);
        border-radius: 7px;
        color: #e8efe9;
        cursor: pointer;
        font-size: 13px;
        font-weight: 700;
        line-height: 1;
        min-width: 28px;
        height: 24px;
        padding: 0 6px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      #cc-helper-body {
        padding: 7px 8px;
        display: flex;
        flex-direction: column;
        gap: 6px;
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
      }
      #cc-helper-box.min #cc-helper-body {
        display: none;
      }
      .cc-h-top {
        display: grid;
        grid-template-columns: 1fr 1.15fr;
        gap: 6px;
        align-items: end;
      }
      .cc-h-card {
        display: flex;
        flex-direction: column;
        gap: 3px;
        padding: 5px 7px;
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.045);
        border: 1px solid rgba(255, 255, 255, 0.08);
      }
      .cc-h-label-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        font-size: 11px;
        color: #b7c8be;
      }
      .cc-h-label-row b {
        color: #7ee388;
        font-size: 12px;
      }
      .cc-h-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 5px;
      }
      .cc-h-tile {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        min-height: 31px;
        padding: 5px 7px;
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.1);
        cursor: pointer;
        transition: background 0.12s, border-color 0.12s;
      }
      .cc-h-tile span {
        font-size: 11.5px;
        line-height: 1.2;
        color: #dce8e0;
      }
      .cc-h-tile.on {
        background: rgba(95, 196, 106, 0.18);
        border-color: rgba(95, 196, 106, 0.58);
      }
      .cc-h-tile.fast.on {
        background: rgba(245, 179, 53, 0.2);
        border-color: rgba(245, 179, 53, 0.72);
      }
      .cc-h-tile.fast.on span {
        color: #ffe3a3;
        font-weight: 600;
      }
      #cc-helper-body input[type="range"] {
        width: 100%;
        height: 20px;
        margin: 0;
        accent-color: #5fc46a;
      }
      #cc-helper-body input[type="checkbox"] {
        accent-color: #5fc46a;
        width: 17px;
        height: 17px;
        margin: 0;
        flex-shrink: 0;
      }
      .cc-h-tile.fast input[type="checkbox"] {
        accent-color: #f5b335;
      }
      #cc-h-pond, #cc-h-bait {
        width: 100%;
        height: 24px;
        padding: 2px 5px;
        border: 1px solid rgba(255, 255, 255, 0.18);
        border-radius: 6px;
        background: #142229;
        color: #e8efe9;
        font-size: 11.5px;
      }
      .cc-h-bait-row {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 4px 7px;
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.045);
        border: 1px solid rgba(255, 255, 255, 0.08);
      }
      .cc-h-bait-row span {
        font-size: 11px;
        color: #b7c8be;
        white-space: nowrap;
      }
      .cc-h-acts {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 5px;
      }
      #cc-h-clearbait, #cc-h-pip {
        width: 100%;
        min-height: 30px;
        padding: 5px 6px;
        border: 1px solid rgba(255, 255, 255, 0.16);
        border-radius: 8px;
        background: rgba(255, 255, 255, 0.08);
        color: #e8efe9;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      #cc-h-clearbait:active, #cc-h-pip:active {
        background: rgba(255, 255, 255, 0.2);
      }
      #cc-helper-status {
        font-size: 11px;
        color: #9bb3a6;
        border-top: 1px solid rgba(255, 255, 255, 0.08);
        padding-top: 4px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
    `;
    document.head.appendChild(style);

    const box = document.createElement("div");
    box.id = "cc-helper-box";
    if (cfg.minimized) box.classList.add("min");
    const optBait = (val, label) =>
      `<option value="${val}" ${cfg.autoBait === val ? "selected" : ""}>${label}</option>`;
    box.innerHTML = `
      <div id="cc-helper-head">
        <span>🎣<span id="cc-helper-title"> Câu Đài Helper</span></span>
        <span class="cc-h-hbtns">
          <button id="cc-helper-hide" type="button" title="Ẩn toàn bộ menu &amp; logo (mở lại: chạm 3 ngón / 3 lần góc trên-phải / phím H)">👁</button>
          <button id="cc-helper-min" type="button" title="Thu gọn / Mở rộng">${cfg.minimized ? "＋" : "－"}</button>
        </span>
      </div>
      <div id="cc-helper-body">
        <div class="cc-h-top">
          <div class="cc-h-card">
            <div class="cc-h-label-row">
              <span>Tốc độ cá ăn</span>
              <b id="cc-h-spd-val">${cfg.biteSpeed}x</b>
            </div>
            <input id="cc-h-spd" type="range" min="1" max="10" step="1" value="${cfg.biteSpeed}">
          </div>
          <div class="cc-h-card">
            <div class="cc-h-label-row"><span>Hồ tự vào (AFK)</span></div>
            <select id="cc-h-pond">
              <option value="auto" ${cfg.autoPond === "auto" ? "selected" : ""}>Theo hồ đang câu</option>
              <option value="vip" ${cfg.autoPond === "vip" ? "selected" : ""}>⭐ VIP Long Vượng</option>
              <option value="nguba" ${cfg.autoPond === "nguba" ? "selected" : ""}>👑 Ngư Bá Vương</option>
              <option value="thuyquai" ${cfg.autoPond === "thuyquai" ? "selected" : ""}>🐉 Thủy Quái</option>
              <option value="cathe" ${cfg.autoPond === "cathe" ? "selected" : ""}>🎫 Hồ Cá Thẻ</option>
              <option value="rophi" ${cfg.autoPond === "rophi" ? "selected" : ""}>Rô Phi (200k)</option>
              <option value="diec" ${cfg.autoPond === "diec" ? "selected" : ""}>Diếc (250k)</option>
              <option value="tram" ${cfg.autoPond === "tram" ? "selected" : ""}>Trắm Đen (600k)</option>
              <option value="rophicu" ${cfg.autoPond === "rophicu" ? "selected" : ""}>Rô Phi Cụ (650k)</option>
              <option value="chepkhung" ${cfg.autoPond === "chepkhung" ? "selected" : ""}>Chép Khủng (700k)</option>
              <option value="songque" ${cfg.autoPond === "songque" ? "selected" : ""}>Sông Quê (50k)</option>
              <option value="tunhien" ${cfg.autoPond === "tunhien" ? "selected" : ""}>Na Hang (200k)</option>
            </select>
          </div>
        </div>
        <div class="cc-h-bait-row">
          <span>Mồi câu</span>
          <select id="cc-h-bait">
            ${optBait("auto", "Tự động theo hồ (giữ mồi khủng)")}
            ${optBait("saved", "⭐ Bài đã lưu (tự pha)")}
            ${optBait("same", "♻️ Trộn lại chậu đang dùng")}
            <optgroup label="🐉 Mồi khủng Hồ Thủy Quái">
              ${optBait("mk-oc", "🐚 Chùm ốc (500k · Trắm cụ)")}
              ${optBait("mk-loc", "🐟 Cá lóc sống (800k · Lăng/Hải tượng)")}
              ${optBait("mk-cam", "🍙 Nắm cám to (1.200k · Cá hô/Tra dầu)")}
              ${optBait("mk-rong", "🔮 Mồi Long Châu (6.000k · Cá vương)")}
            </optgroup>
            <optgroup label="🎣 Bài mồi câu sẵn">
              ${optBait("r:0", "Rô phi trời nóng")}
              ${optBait("r:1", "Rô phi trời mát (vê)")}
              ${optBait("r:2", "Rô phi to (nền gan)")}
              ${optBait("r:17", "Rô phi cụ (đông lạnh gan)")}
              ${optBait("r:18", "Rô phi cụ nóng (đông lạnh tanh)")}
              ${optBait("r:3", "Chép cũ (nền ốc)")}
              ${optBait("r:4", "Chép mới thả (ngũ cốc)")}
              ${optBait("r:20", "Chép cụ (ngô hạt bọc bột)")}
              ${optBait("r:21", "Chép cụ vê ốc")}
              ${optBait("r:5", "Diếc mùa nóng (nhạt)")}
              ${optBait("r:6", "Diếc nước lạnh (tanh)")}
              ${optBait("r:7", "Diếc vê chống thè be")}
              ${optBait("r:8", "Trắm đen (nền ốc, vê)")}
              ${optBait("r:9", "Mè hoa (chua bông)")}
              ${optBait("r:10", "Trắm cỏ (ngô chua)")}
              ${optBait("r:11", "Trôi (chua mềm)")}
            </optgroup>
          </select>
        </div>
        <div class="cc-h-grid">
          <label class="cc-h-tile${cfg.autoHook ? " on" : ""}">
            <span>Tự giật khi đớp</span>
            <input id="cc-h-autohook" type="checkbox" ${cfg.autoHook ? "checked" : ""}>
          </label>
          <label class="cc-h-tile${cfg.perfectHook ? " on" : ""}">
            <span>100% dính cá</span>
            <input id="cc-h-perfect" type="checkbox" ${cfg.perfectHook ? "checked" : ""}>
          </label>
          <label class="cc-h-tile${cfg.vipBoost ? " on" : ""}">
            <span>Tối ưu hồ VIP</span>
            <input id="cc-h-vipboost" type="checkbox" ${cfg.vipBoost ? "checked" : ""}>
          </label>
          <label class="cc-h-tile${cfg.noSnap ? " on" : ""}">
            <span>Chống đứt thẻo</span>
            <input id="cc-h-nosnap" type="checkbox" ${cfg.noSnap ? "checked" : ""}>
          </label>
          <label class="cc-h-tile${cfg.oneHit ? " on" : ""}">
            <span>Dắt đủ giờ &amp; vợt</span>
            <input id="cc-h-onehit" type="checkbox" ${cfg.oneHit ? "checked" : ""}>
          </label>
          <label class="cc-h-tile fast${cfg.fastOneHit ? " on" : ""}">
            <span>⚡ 1 phát nhanh</span>
            <input id="cc-h-fastonehit" type="checkbox" ${cfg.fastOneHit ? "checked" : ""}>
          </label>
          <label class="cc-h-tile${cfg.autoCast ? " on" : ""}">
            <span>Tự quăng &amp; giữ</span>
            <input id="cc-h-autocast" type="checkbox" ${cfg.autoCast ? "checked" : ""}>
          </label>
          <label class="cc-h-tile${cfg.autoXa ? " on" : ""}">
            <span>Tự trộn &amp; xả ổ</span>
            <input id="cc-h-autoxa" type="checkbox" ${cfg.autoXa ? "checked" : ""}>
          </label>
        </div>
        <div class="cc-h-acts">
          <button id="cc-h-clearbait" type="button">🥣 Trộn mồi chuẩn</button>
          <button id="cc-h-pip" type="button">📺 Chạy nền PiP</button>
        </div>
        <div id="cc-helper-status">Đang kết nối…</div>
      </div>
    `;
    document.body.appendChild(box);

    for (const evName of ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend", "click"]) {
      box.addEventListener(evName, (e) => e.stopPropagation());
    }

    const clampPos = () => {
      if (box.style.left && box.style.left !== "auto") {
        const l = parseFloat(box.style.left) || 0;
        const t = parseFloat(box.style.top) || 0;
        box.style.left = `${Math.max(4, Math.min(Math.max(4, window.innerWidth - box.offsetWidth - 4), l))}px`;
        box.style.top = `${Math.max(4, Math.min(Math.max(4, window.innerHeight - box.offsetHeight - 4), t))}px`;
      }
    };

    const minBtn = document.getElementById("cc-helper-min");
    minBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      cfg.minimized = !cfg.minimized;
      box.classList.toggle("min", cfg.minimized);
      minBtn.textContent = cfg.minimized ? "＋" : "－";
      saveCfg();
      clampPos();
    });

    let hintTimer = 0;
    const setMenuHidden = (hide) => {
      menuHidden = !!hide;
      box.classList.toggle("stealth", menuHidden);
      const oldHint = document.getElementById("cc-helper-hint");
      if (oldHint) oldHint.remove();
      if (hintTimer) {
        if (typeof clearTimeout === "function") clearTimeout(hintTimer);
        hintTimer = 0;
      }
      if (menuHidden) {
        const hint = document.createElement("div");
        hint.id = "cc-helper-hint";
        hint.textContent = "👁 Đã ẩn menu · Mở lại: chạm 3 ngón / 3 lần góc trên-phải / phím H";
        document.body.appendChild(hint);
        hintTimer = setTimeout(() => {
          const el = document.getElementById("cc-helper-hint");
          if (el) el.remove();
          hintTimer = 0;
        }, rjI(2800, 0.10));
      } else {
        clampPos();
      }
    };

    const hideBtn = document.getElementById("cc-helper-hide");
    if (hideBtn) {
      hideBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        setMenuHidden(true);
      });
    }

    // Unhide triggers when menu + logo are stealth-hidden
    let cornerTapCount = 0;
    let cornerTapAt = 0;
    window.addEventListener(
      "pointerdown",
      (e) => {
        if (!menuHidden) return;
        const w = window.innerWidth || 0;
        if (e.clientX >= w - 96 && e.clientY <= 96) {
          const t = performance.now();
          if (t - cornerTapAt <= 1100) cornerTapCount++;
          else cornerTapCount = 1;
          cornerTapAt = t;
          if (cornerTapCount >= 3) {
            cornerTapCount = 0;
            setMenuHidden(false);
          }
        } else {
          cornerTapCount = 0;
        }
      },
      { capture: true, passive: true }
    );
    window.addEventListener(
      "touchstart",
      (e) => {
        if (menuHidden && e.touches && e.touches.length === 3) {
          setMenuHidden(false);
        }
      },
      { capture: true, passive: true }
    );
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
        const ae = document.activeElement;
        if (
          ae &&
          (ae.tagName === "INPUT" ||
            ae.tagName === "TEXTAREA" ||
            ae.tagName === "SELECT" ||
            ae.isContentEditable)
        ) {
          return;
        }
        if (String(e.key || "").toLowerCase() === "h") {
          setMenuHidden(!menuHidden);
        }
      },
      true
    );

    const spd = document.getElementById("cc-h-spd");
    const spdVal = document.getElementById("cc-h-spd-val");
    spd.addEventListener("input", () => {
      cfg.biteSpeed = Number(spd.value) || 1;
      spdVal.textContent = `${cfg.biteSpeed}x`;
      saveCfg();
    });

    const syncTile = (el) => {
      const tile = el && el.closest ? el.closest(".cc-h-tile") : null;
      if (tile) tile.classList.toggle("on", !!el.checked);
    };

    const bindCheck = (id, key, onToggle) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener("change", () => {
        cfg[key] = el.checked;
        syncTile(el);
        if (onToggle) onToggle(el.checked);
        saveCfg();
      });
    };
    bindCheck("cc-h-autohook", "autoHook");
    bindCheck("cc-h-perfect", "perfectHook");
    bindCheck("cc-h-vipboost", "vipBoost");
    bindCheck("cc-h-nosnap", "noSnap");
    bindCheck("cc-h-onehit", "oneHit", (on) => {
      if (on && cfg.fastOneHit) {
        cfg.fastOneHit = false;
        const other = document.getElementById("cc-h-fastonehit");
        if (other) {
          other.checked = false;
          syncTile(other);
        }
      }
    });
    bindCheck("cc-h-fastonehit", "fastOneHit", (on) => {
      if (on && cfg.oneHit) {
        cfg.oneHit = false;
        const other = document.getElementById("cc-h-onehit");
        if (other) {
          other.checked = false;
          syncTile(other);
        }
      }
    });
    bindCheck("cc-h-autocast", "autoCast");
    bindCheck("cc-h-autoxa", "autoXa");

    const pondSel = document.getElementById("cc-h-pond");
    if (pondSel) {
      pondSel.addEventListener("change", () => {
        cfg.autoPond = pondSel.value || "auto";
        saveCfg();
      });
    }

    const baitSel = document.getElementById("cc-h-bait");
    if (baitSel) {
      baitSel.addEventListener("change", () => {
        cfg.autoBait = baitSel.value || "auto";
        saveCfg();
        if (!cfg.autoBait.startsWith("mk-") && cfg.autoBait !== "auto" && cfg.autoBait !== "same") {
          lastActiveMk = "";
        }
        if (cfg.autoBait.startsWith("mk-")) {
          if (isThuyQuaiPond() && CC_G && CC_G.state === "hand") {
            ensureMoiKhung(cfg.autoBait);
          } else if (!isThuyQuaiPond()) {
            const st = document.getElementById("cc-helper-status");
            if (st) st.textContent = "ℹ️ Mồi khủng chỉ dùng ở Hồ Thủy Quái (hồ khác tự dùng mồi bột)";
          }
        }
      });
    }

    const clearBtn = document.getElementById("cc-h-clearbait");
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        if (window.PH && window.PH.XaO && window.PH.XaO.dang && window.PH.XaO.dang()) {
          try { window.PH.XaO.huy("nut"); } catch {}
        }
        if (CC_G && CC_G.xa) {
          const xaBtn = document.getElementById("btn-xa");
          if (xaBtn) xaBtn.click();
        }
        const wantMk = getTargetMoiKhung();
        if (wantMk) {
          ensureMoiKhung(wantMk);
        } else {
          lastActiveMk = "";
          autoMixBait("cau");
        }
      });
    }
    const pipBtn = document.getElementById("cc-h-pip");
    if (pipBtn) {
      pipBtn.addEventListener("click", togglePiP);
    }
    initPipVideo();

    const head = document.getElementById("cc-helper-head");
    let drag = null;
    head.addEventListener("pointerdown", (e) => {
      if (e.target && e.target.closest && e.target.closest("#cc-helper-min, #cc-helper-hide")) return;
      if (e.target === minBtn || e.target === hideBtn) return;
      const r = box.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      box.style.right = "auto";
      box.style.left = `${r.left}px`;
      box.style.top = `${r.top}px`;
      if (head.setPointerCapture) head.setPointerCapture(e.pointerId);
    });
    head.addEventListener("pointermove", (e) => {
      if (!drag) return;
      box.style.left = `${Math.max(4, Math.min(Math.max(4, window.innerWidth - box.offsetWidth - 4), e.clientX - drag.dx))}px`;
      box.style.top = `${Math.max(4, Math.min(Math.max(4, window.innerHeight - box.offsetHeight - 4), e.clientY - drag.dy))}px`;
    });
    head.addEventListener("pointerup", () => {
      drag = null;
    });
    head.addEventListener("pointercancel", () => {
      drag = null;
    });
    window.addEventListener("resize", clampPos);
    window.addEventListener("orientationchange", () => setTimeout(clampPos, rjI(150, 0.10)));
  }

  const initTimer = setInterval(() => {
    try { createUI(); } catch {}
    const stEl = document.getElementById("cc-helper-status");
    if (CC_G && document.readyState !== "loading") {
      if (CC_Pond) hookPond();
      if (CC_FightProto) hookFightProto(CC_FightProto);
      startLoop();
      clearInterval(initTimer);
    } else if (stEl) {
      stEl.textContent = `Đang kết nối… (P:${CC_Pond ? 1 : 0} G:${CC_Game ? 1 : 0} S:${CC_G ? 1 : 0})`;
    }
  }, 200);
})();
