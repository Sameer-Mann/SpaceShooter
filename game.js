(() => {
  "use strict";

  const WIDTH = 1440;
  const HEIGHT = 900;
  const MAX_LEVELS = 10;
  const INITIAL_LIVES = 5;
  const LEVEL_BANNER_SECONDS = 2.0;
  const SHIP_COOLDOWN_FRAMES = 5;
  const STORAGE_KEY = "spaceshooter_scores_v1";
  const LAST_USER_KEY = "spaceshooter_last_user";
  const BG_KEY = "spaceshooter_bg_v1";
  const PLAYER_INVULN_FRAMES = 90; // 1.5s grace period after taking a hit

  const BACKGROUNDS = [
    { id: "nebula-blue", label: "Nebula Blue", src: "assets/backgrounds/nebula-blue.jpg" },
    { id: "cosmic-violet", label: "Cosmic Violet", src: "assets/backgrounds/cosmic-violet.jpg" },
    { id: "starfield", label: "Starfield", src: "assets/backgrounds/starfield.jpg" },
    { id: "classic", label: "Classic", src: "assets/background.png" },
  ];

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const screenUsername = document.getElementById("screenUsername");
  const screenReady = document.getElementById("screenReady");
  const screenGameOver = document.getElementById("screenGameOver");
  const screenScores = document.getElementById("screenScores");

  const usernameForm = document.getElementById("usernameForm");
  const usernameInput = document.getElementById("usernameInput");
  const pilotNameDisplay = document.getElementById("pilotNameDisplay");
  const viewScoresFromMenuBtn = document.getElementById("viewScoresFromMenuBtn");
  const startBtn = document.getElementById("startBtn");
  const changeNameBtn = document.getElementById("changeNameBtn");
  const restartBtn = document.getElementById("restartBtn");
  const showScoresBtn = document.getElementById("showScoresBtn");
  const scoresRestartBtn = document.getElementById("scoresRestartBtn");
  const scoresMenuBtn = document.getElementById("scoresMenuBtn");
  const endTitle = document.getElementById("endTitle");
  const finalScoreEl = document.getElementById("finalScore");
  const finalLevelEl = document.getElementById("finalLevel");
  const scoresBody = document.getElementById("scoresBody");

  const muteBtn = document.getElementById("muteBtn");
  const muteIcon = document.getElementById("muteIcon");
  const muteLabel = document.getElementById("muteLabel");
  const bgOptionsEl = document.getElementById("bgOptions");

  // --- Audio Manager ---
  const bgMusic = new Audio("assets/background.mp3");
  bgMusic.loop = true;
  bgMusic.volume = 0.45;
  bgMusic.preload = "auto";

  const laserSrc = "assets/laser.wav";
  const explosionSrc = "assets/explosion.wav";

  // Preload SFX buffers via HTML Audio clones for overlapping playback
  const sfxTemplates = {
    laser: new Audio(laserSrc),
    explosion: new Audio(explosionSrc),
  };
  sfxTemplates.laser.volume = 0.35;
  sfxTemplates.explosion.volume = 0.55;

  let isMuted = false;
  let audioUnlocked = false;

  function unlockAudio() {
    if (audioUnlocked) return;
    audioUnlocked = true;
    bgMusic.load();
  }

  function updateMuteUI() {
    muteIcon.innerHTML = isMuted ? "&#128263;" : "&#128266;";
    muteLabel.textContent = isMuted ? "Muted" : "Sound";
    muteBtn.setAttribute("aria-pressed", String(isMuted));
  }

  function setMuted(nextMuted) {
    isMuted = nextMuted;
    bgMusic.muted = isMuted;
    if (isMuted) {
      bgMusic.pause();
    } else if (gameState === "playing") {
      bgMusic.play().catch(() => {});
    }
    updateMuteUI();
  }

  function toggleMute() {
    setMuted(!isMuted);
  }

  function playSfx(name) {
    if (isMuted) return;
    const template = sfxTemplates[name];
    if (!template) return;
    const sound = template.cloneNode();
    sound.volume = template.volume;
    sound.play().catch(() => {});
  }

  function startMusic() {
    if (isMuted) return;
    bgMusic.currentTime = 0;
    bgMusic.play().catch(() => {});
  }

  function stopMusic() {
    bgMusic.pause();
    bgMusic.currentTime = 0;
  }

  // --- Asset Loading & Pixel Masks ---
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to load ${src}`));
      img.src = src;
    });
  }

  function createSpriteCanvas(img, width, height, rotate180 = false) {
    const off = document.createElement("canvas");
    off.width = width;
    off.height = height;
    const octx = off.getContext("2d");
    if (rotate180) {
      octx.translate(width, height);
      octx.rotate(Math.PI);
    }
    octx.drawImage(img, 0, 0, width, height);
    const { data } = octx.getImageData(0, 0, width, height);
    const mask = new Uint8Array(width * height);
    for (let i = 0; i < width * height; i++) {
      mask[i] = data[i * 4 + 3] > 24 ? 1 : 0;
    }
    return { canvas: off, width, height, mask };
  }

  function masksOverlap(a, b) {
    const ax = Math.floor(a.x);
    const ay = Math.floor(a.y);
    const bx = Math.floor(b.x);
    const by = Math.floor(b.y);

    const left = Math.max(ax, bx);
    const top = Math.max(ay, by);
    const right = Math.min(ax + a.sprite.width, bx + b.sprite.width);
    const bottom = Math.min(ay + a.sprite.height, by + b.sprite.height);

    if (left >= right || top >= bottom) return false;

    const aMask = a.sprite.mask;
    const bMask = b.sprite.mask;
    const aw = a.sprite.width;
    const bw = b.sprite.width;

    for (let y = top; y < bottom; y++) {
      const aRow = (y - ay) * aw;
      const bRow = (y - by) * bw;
      for (let x = left; x < right; x++) {
        if (aMask[aRow + (x - ax)] && bMask[bRow + (x - bx)]) {
          return true;
        }
      }
    }
    return false;
  }

  const sprites = {
    bg: null,
    bgMirrored: null,
    player: null,
    playerLaser: null,
    enemy: null,
    enemyLaser: null,
  };

  const bgCache = new Map();
  let selectedBgId = BACKGROUNDS[0].id;
  let assetsReady = false;

  function buildBgPair(img) {
    const normal = document.createElement("canvas");
    normal.width = WIDTH;
    normal.height = HEIGHT;
    normal.getContext("2d").drawImage(img, 0, 0, WIDTH, HEIGHT);

    const mirrored = document.createElement("canvas");
    mirrored.width = WIDTH;
    mirrored.height = HEIGHT;
    const mctx = mirrored.getContext("2d");
    mctx.translate(0, HEIGHT);
    mctx.scale(1, -1);
    mctx.drawImage(normal, 0, 0);

    return { normal, mirrored };
  }

  async function selectBackground(id) {
    const entry = BACKGROUNDS.find((b) => b.id === id) || BACKGROUNDS[0];
    selectedBgId = entry.id;
    try {
      localStorage.setItem(BG_KEY, selectedBgId);
    } catch {
      // Ignore storage errors
    }
    renderBackgroundPicker();

    if (bgCache.has(entry.id)) {
      const pair = bgCache.get(entry.id);
      sprites.bg = pair.normal;
      sprites.bgMirrored = pair.mirrored;
      return;
    }

    const img = await loadImage(entry.src);
    const pair = buildBgPair(img);
    bgCache.set(entry.id, pair);
    if (selectedBgId === entry.id) {
      sprites.bg = pair.normal;
      sprites.bgMirrored = pair.mirrored;
    }
  }

  function renderBackgroundPicker() {
    if (!bgOptionsEl) return;
    bgOptionsEl.innerHTML = "";
    BACKGROUNDS.forEach((bg) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "bg-chip" + (bg.id === selectedBgId ? " active" : "");
      btn.textContent = bg.label;
      btn.setAttribute("aria-pressed", String(bg.id === selectedBgId));
      btn.addEventListener("click", () => {
        selectBackground(bg.id).catch(() => {});
      });
      bgOptionsEl.appendChild(btn);
    });
  }

  async function loadAllAssets() {
    try {
      const saved = localStorage.getItem(BG_KEY);
      if (saved && BACKGROUNDS.some((b) => b.id === saved)) {
        selectedBgId = saved;
      }
    } catch {
      // Ignore storage errors
    }
    renderBackgroundPicker();

    const selectedEntry = BACKGROUNDS.find((b) => b.id === selectedBgId) || BACKGROUNDS[0];
    const [bgImg, shipImg, bulletImg, enemyImg, enemyBulletImg] = await Promise.all([
      loadImage(selectedEntry.src),
      loadImage("assets/Blue/ship.png"),
      loadImage("assets/Blue/bullet.png"),
      loadImage("assets/Red/spaceship_enemy_red.png"),
      loadImage("assets/Red/bullet_red.png"),
    ]);

    const pair = buildBgPair(bgImg);
    bgCache.set(selectedEntry.id, pair);
    sprites.bg = pair.normal;
    sprites.bgMirrored = pair.mirrored;

    sprites.player = createSpriteCanvas(shipImg, 128, 128);
    sprites.playerLaser = createSpriteCanvas(bulletImg, 64, 64);
    sprites.enemy = createSpriteCanvas(enemyImg, 64, 64);
    sprites.enemyLaser = createSpriteCanvas(enemyBulletImg, 64, 64, true);

    assetsReady = true;
  }

  // --- High Score Persistence (scores.json seed + localStorage) ---
  let scoresMap = {};

  function loadLocalScores() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") return parsed;
      }
    } catch {
      // Ignore storage errors (private mode, etc.)
    }
    return {};
  }

  function saveLocalScores() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(scoresMap));
    } catch {
      // Ignore storage errors
    }
  }

  async function initScores() {
    let seed = {};
    try {
      const res = await fetch("scores.json");
      if (res.ok) seed = await res.json();
    } catch {
      // Fallback if running without HTTP server
    }
    const local = loadLocalScores();
    const merged = { ...seed };
    for (const [name, score] of Object.entries(local)) {
      const numeric = Number(score) || 0;
      merged[name] = Math.max(merged[name] || 0, numeric);
    }
    scoresMap = merged;
  }

  function recordScore(name, score) {
    const clean = (name || "pilot").trim() || "pilot";
    scoresMap[clean] = Math.max(Number(scoresMap[clean]) || 0, score);
    saveLocalScores();
  }

  function renderLeaderboard() {
    const sorted = Object.entries(scoresMap)
      .map(([name, score]) => [name, Number(score) || 0])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 10);

    scoresBody.innerHTML = "";
    sorted.forEach(([name, score], index) => {
      const tr = document.createElement("tr");
      if (index === 0) tr.classList.add("top-1");
      if (username && name === username) tr.classList.add("highlight");

      const rankTd = document.createElement("td");
      rankTd.textContent = String(index + 1);

      const nameTd = document.createElement("td");
      nameTd.textContent = name;

      const scoreTd = document.createElement("td");
      scoreTd.textContent = String(score);

      tr.append(rankTd, nameTd, scoreTd);
      scoresBody.appendChild(tr);
    });
  }

  // --- Game State ---
  // States: "username" | "ready" | "playing" | "gameover" | "scores"
  let gameState = "username";
  let username = "";
  let keysPressed = new Set();

  let bgY1 = 0;
  let bgY2 = -HEIGHT;

  let player = null;
  let enemies = [];
  let enemyLasers = [];
  let lives = INITIAL_LIVES;
  let level = 0;
  let waveLength = 5;
  let enemyVel = 1;
  let playerLaserVel = -8;
  let enemyLaserVel = 5;
  let levelBannerTimer = 0;
  let lastEndVictory = false;
  let animAccumulator = 0;
  let lastTimestamp = 0;

  function setScreen(state) {
    gameState = state;
    document.body.className = `state-${state}`;

    screenUsername.classList.toggle("active", state === "username");
    screenReady.classList.toggle("active", state === "ready");
    screenGameOver.classList.toggle("active", state === "gameover");
    screenScores.classList.toggle("active", state === "scores");

    if (state === "username") {
      usernameInput.focus();
    } else if (state === "ready") {
      pilotNameDisplay.textContent = username;
    } else if (state === "scores") {
      renderLeaderboard();
    }
  }

  function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  let touchActive = false;
  let touchTargetX = null;
  let touchTargetY = null;
  let playerInvuln = 0;

  // --- Cosmic Journey: 10 Space Sectors, Procedural Planets & Parallax Warp ---
  const SECTORS = [
    {
      name: "Earth Orbit",
      tint: "rgba(37, 99, 235, 0.14)",
      glow: "rgba(56, 189, 248, 0.18)",
      glowX: 0.78,
      glowY: 0.25,
      landmarks: [
        { type: "planet", x: 0.80, y: 0.24, r: 155, c1: "#3b82f6", c2: "#0f294d", rim: "#7dd3fc", bands: false, craters: false, speed: 0.16, alpha: 0.72 },
        { type: "planet", x: 0.18, y: -0.18, r: 44, c1: "#cbd5e1", c2: "#334155", rim: "#94a3b8", bands: false, craters: true, speed: 0.34, alpha: 0.68 },
      ],
    },
    {
      name: "Lunar Frontier",
      tint: "rgba(100, 116, 139, 0.13)",
      glow: "rgba(226, 232, 240, 0.12)",
      glowX: 0.22,
      glowY: 0.3,
      landmarks: [
        { type: "planet", x: 0.20, y: 0.12, r: 118, c1: "#cbd5e1", c2: "#263140", rim: "#e2e8f0", bands: false, craters: true, speed: 0.20, alpha: 0.70 },
        { type: "planet", x: 0.83, y: -0.25, r: 62, c1: "#60a5fa", c2: "#172554", rim: "#93c5fd", bands: false, craters: false, speed: 0.14, alpha: 0.56 },
      ],
    },
    {
      name: "Asteroid Belt",
      tint: "rgba(120, 82, 50, 0.13)",
      glow: "rgba(245, 158, 11, 0.11)",
      glowX: 0.5,
      glowY: 0.3,
      landmarks: [
        { type: "asteroid", x: 0.15, y: 0.18, r: 46, c1: "#78716c", c2: "#1c1917", speed: 0.55, rot: 0.0025, alpha: 0.66 },
        { type: "asteroid", x: 0.86, y: 0.52, r: 36, c1: "#a8a29e", c2: "#292524", speed: 0.68, rot: -0.003, alpha: 0.62 },
        { type: "asteroid", x: 0.42, y: -0.20, r: 58, c1: "#857a6f", c2: "#1f1b18", speed: 0.42, rot: 0.0018, alpha: 0.56 },
        { type: "asteroid", x: 0.72, y: -0.45, r: 28, c1: "#a1988e", c2: "#262220", speed: 0.82, rot: 0.004, alpha: 0.65 },
      ],
    },
    {
      name: "Crimson Expanse",
      tint: "rgba(154, 52, 18, 0.16)",
      glow: "rgba(251, 146, 60, 0.14)",
      glowX: 0.74,
      glowY: 0.28,
      landmarks: [
        { type: "planet", x: 0.76, y: 0.16, r: 145, c1: "#ea580c", c2: "#3b1108", rim: "#fdba74", bands: true, craters: true, speed: 0.18, alpha: 0.70 },
        { type: "planet", x: 0.16, y: -0.15, r: 34, c1: "#fda4af", c2: "#4c1d24", rim: "#fecdd3", bands: false, craters: true, speed: 0.36, alpha: 0.58 },
      ],
    },
    {
      name: "Gas Giant Rings",
      tint: "rgba(67, 56, 202, 0.14)",
      glow: "rgba(250, 204, 21, 0.12)",
      glowX: 0.28,
      glowY: 0.25,
      landmarks: [
        { type: "ringed", x: 0.28, y: 0.18, r: 122, c1: "#eab308", c2: "#422006", rim: "#fde68a", ringColor: "rgba(254, 240, 138, 0.48)", tilt: -0.32, speed: 0.15, alpha: 0.72 },
        { type: "planet", x: 0.84, y: -0.12, r: 38, c1: "#e0f2fe", c2: "#1e3a5f", rim: "#bae6fd", bands: false, craters: true, speed: 0.32, alpha: 0.60 },
      ],
    },
    {
      name: "Cobalt Nebula",
      tint: "rgba(8, 145, 178, 0.18)",
      glow: "rgba(34, 211, 238, 0.16)",
      glowX: 0.65,
      glowY: 0.35,
      landmarks: [
        { type: "planet", x: 0.72, y: 0.20, r: 132, c1: "#06b6d4", c2: "#083344", rim: "#67e8f9", bands: true, craters: false, speed: 0.18, alpha: 0.68 },
        { type: "asteroid", x: 0.22, y: -0.10, r: 32, c1: "#64748b", c2: "#0f172a", speed: 0.50, rot: 0.0022, alpha: 0.55 },
      ],
    },
    {
      name: "Solar Corona",
      tint: "rgba(180, 83, 9, 0.17)",
      glow: "rgba(251, 191, 36, 0.22)",
      glowX: 0.82,
      glowY: 0.2,
      landmarks: [
        { type: "sun", x: 0.85, y: 0.16, r: 120, core: "#fef9c3", mid: "#f59e0b", outer: "rgba(234, 88, 12, 0)", speed: 0.10, alpha: 0.78 },
        { type: "asteroid", x: 0.26, y: 0.40, r: 44, c1: "#57534e", c2: "#0c0a09", speed: 0.56, rot: -0.002, alpha: 0.72 },
      ],
    },
    {
      name: "Violet Rift",
      tint: "rgba(126, 34, 206, 0.18)",
      glow: "rgba(192, 132, 252, 0.16)",
      glowX: 0.35,
      glowY: 0.28,
      landmarks: [
        { type: "ringed", x: 0.70, y: 0.16, r: 108, c1: "#a855f7", c2: "#2e1065", rim: "#e9d5ff", ringColor: "rgba(216, 180, 254, 0.46)", tilt: 0.28, speed: 0.17, alpha: 0.68 },
        { type: "planet", x: 0.18, y: -0.25, r: 52, c1: "#ec4899", c2: "#3b0764", rim: "#f9a8d4", bands: false, craters: false, speed: 0.30, alpha: 0.56 },
      ],
    },
    {
      name: "Binary System",
      tint: "rgba(30, 58, 138, 0.16)",
      glow: "rgba(56, 189, 248, 0.18)",
      glowX: 0.22,
      glowY: 0.18,
      landmarks: [
        { type: "sun", x: 0.20, y: 0.14, r: 78, core: "#e0f2fe", mid: "#38bdf8", outer: "rgba(14, 165, 233, 0)", speed: 0.10, alpha: 0.72 },
        { type: "sun", x: 0.34, y: 0.26, r: 56, core: "#fef3c7", mid: "#f97316", outer: "rgba(249, 115, 22, 0)", speed: 0.12, alpha: 0.68 },
        { type: "ringed", x: 0.80, y: -0.18, r: 96, c1: "#64748b", c2: "#0f172a", rim: "#94a3b8", ringColor: "rgba(148, 163, 184, 0.38)", tilt: -0.2, speed: 0.20, alpha: 0.62 },
      ],
    },
    {
      name: "Galactic Core",
      tint: "rgba(88, 28, 135, 0.15)",
      glow: "rgba(253, 224, 71, 0.17)",
      glowX: 0.5,
      glowY: 0.36,
      landmarks: [
        { type: "galaxy", x: 0.50, y: 0.26, r: 230, speed: 0.08, rot: 0.0014, alpha: 0.66 },
        { type: "planet", x: 0.16, y: -0.12, r: 42, c1: "#fde68a", c2: "#451a03", rim: "#fef9c3", bands: false, craters: true, speed: 0.28, alpha: 0.58 },
      ],
    },
  ];

  function createPlanetSprite(opts) {
    const pad = Math.ceil(opts.r * 0.35);
    const size = (opts.r + pad) * 2;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const cx = size / 2;
    const cy = size / 2;
    const r = opts.r;
    const g = c.getContext("2d");

    // Soft atmospheric rim glow
    const halo = g.createRadialGradient(cx, cy, r * 0.86, cx, cy, r * 1.24);
    halo.addColorStop(0, opts.rim || opts.c1);
    halo.addColorStop(1, "rgba(0,0,0,0)");
    g.save();
    g.globalAlpha = 0.28;
    g.fillStyle = halo;
    g.beginPath();
    g.arc(cx, cy, r * 1.24, 0, Math.PI * 2);
    g.fill();
    g.restore();

    // Clipped sphere surface
    g.save();
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.clip();

    const bodyGrad = g.createRadialGradient(cx - r * 0.36, cy - r * 0.34, r * 0.1, cx, cy, r * 1.08);
    bodyGrad.addColorStop(0, opts.c1);
    bodyGrad.addColorStop(0.68, opts.c2);
    bodyGrad.addColorStop(1, "#02040a");
    g.fillStyle = bodyGrad;
    g.fillRect(cx - r, cy - r, r * 2, r * 2);

    if (opts.bands) {
      g.globalAlpha = 0.2;
      for (let i = -3; i <= 3; i++) {
        g.fillStyle = i % 2 === 0 ? opts.rim || "#ffffff" : "#000000";
        g.fillRect(cx - r, cy + i * r * 0.24 - r * 0.06, r * 2, r * 0.12);
      }
      g.globalAlpha = 1;
    }

    if (opts.craters) {
      const craterCount = Math.max(4, Math.floor(r / 12));
      for (let i = 0; i < craterCount; i++) {
        const ang = (i * 2.39996) % (Math.PI * 2);
        const dist = ((i * 37) % 72) * 0.01 * r;
        const cr = Math.max(3, r * (0.07 + ((i * 19) % 10) * 0.01));
        const px = cx + Math.cos(ang) * dist;
        const py = cy + Math.sin(ang) * dist;
        g.fillStyle = "rgba(0,0,0,0.28)";
        g.beginPath();
        g.arc(px, py, cr, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = "rgba(255,255,255,0.12)";
        g.lineWidth = 1.2;
        g.stroke();
      }
    }

    // Crescent terminator shadow for strong 3D depth
    const shadow = g.createRadialGradient(cx + r * 0.52, cy + r * 0.36, r * 0.15, cx + r * 0.35, cy + r * 0.25, r * 1.15);
    shadow.addColorStop(0, "rgba(2, 4, 10, 0.92)");
    shadow.addColorStop(0.55, "rgba(2, 4, 10, 0.52)");
    shadow.addColorStop(1, "rgba(2, 4, 10, 0)");
    g.fillStyle = shadow;
    g.fillRect(cx - r, cy - r, r * 2, r * 2);
    g.restore();

    return c;
  }

  function createRingedPlanetSprite(opts) {
    const r = opts.r;
    const width = Math.ceil(r * 5.2);
    const height = Math.ceil(r * 3.4);
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const cx = width / 2;
    const cy = height / 2;
    const g = c.getContext("2d");

    const drawRingHalf = (front) => {
      g.save();
      g.translate(cx, cy);
      g.rotate(opts.tilt || -0.3);
      g.beginPath();
      g.ellipse(0, 0, r * 2.05, r * 0.5, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2);
      g.lineWidth = r * 0.26;
      g.strokeStyle = opts.ringColor || "rgba(255,255,255,0.4)";
      g.stroke();

      g.beginPath();
      g.ellipse(0, 0, r * 1.68, r * 0.4, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2);
      g.lineWidth = r * 0.08;
      g.strokeStyle = "rgba(255,255,255,0.22)";
      g.stroke();
      g.restore();
    };

    drawRingHalf(false);
    const planetCanvas = createPlanetSprite({
      r,
      c1: opts.c1,
      c2: opts.c2,
      rim: opts.rim,
      bands: true,
      craters: false,
    });
    g.drawImage(planetCanvas, cx - planetCanvas.width / 2, cy - planetCanvas.height / 2);
    drawRingHalf(true);

    return c;
  }

  function createSunSprite(opts) {
    const r = opts.r;
    const size = Math.ceil(r * 4.4);
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const cx = size / 2;
    const cy = size / 2;
    const g = c.getContext("2d");

    const corona = g.createRadialGradient(cx, cy, r * 0.25, cx, cy, r * 2.1);
    corona.addColorStop(0, opts.core);
    corona.addColorStop(0.28, opts.mid);
    corona.addColorStop(1, opts.outer || "rgba(0,0,0,0)");
    g.save();
    g.globalAlpha = 0.82;
    g.fillStyle = corona;
    g.beginPath();
    g.arc(cx, cy, r * 2.1, 0, Math.PI * 2);
    g.fill();
    g.restore();

    g.fillStyle = opts.core;
    g.beginPath();
    g.arc(cx, cy, r * 0.52, 0, Math.PI * 2);
    g.fill();

    return c;
  }

  function createAsteroidSprite(opts) {
    const r = opts.r;
    const size = Math.ceil(r * 2.8);
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const cx = size / 2;
    const cy = size / 2;
    const g = c.getContext("2d");

    g.save();
    g.beginPath();
    const pts = 11;
    for (let i = 0; i < pts; i++) {
      const ang = (i / pts) * Math.PI * 2;
      const jitter = 0.72 + ((Math.sin(i * 4.7 + r) + 1) * 0.2);
      const px = cx + Math.cos(ang) * r * jitter;
      const py = cy + Math.sin(ang) * r * jitter;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();

    const grad = g.createRadialGradient(cx - r * 0.35, cy - r * 0.3, r * 0.1, cx, cy, r * 1.2);
    grad.addColorStop(0, opts.c1);
    grad.addColorStop(1, opts.c2);
    g.fillStyle = grad;
    g.fill();
    g.clip();

    for (let i = 0; i < 4; i++) {
      const ang = i * 1.6 + 0.5;
      g.fillStyle = "rgba(0,0,0,0.34)";
      g.beginPath();
      g.arc(cx + Math.cos(ang) * r * 0.35, cy + Math.sin(ang) * r * 0.32, r * 0.18, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();

    return c;
  }

  function createGalaxySprite(opts) {
    const r = opts.r;
    const size = Math.ceil(r * 2.4);
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const cx = size / 2;
    const cy = size / 2;
    const g = c.getContext("2d");

    const core = g.createRadialGradient(cx, cy, 4, cx, cy, r * 0.9);
    core.addColorStop(0, "rgba(255, 251, 235, 0.85)");
    core.addColorStop(0.22, "rgba(196, 181, 253, 0.45)");
    core.addColorStop(0.55, "rgba(56, 189, 248, 0.16)");
    core.addColorStop(1, "rgba(0, 0, 0, 0)");
    g.fillStyle = core;
    g.beginPath();
    g.arc(cx, cy, r * 0.9, 0, Math.PI * 2);
    g.fill();

    for (let arm = 0; arm < 3; arm++) {
      const baseAngle = (arm * Math.PI * 2) / 3;
      for (let i = 0; i < 85; i++) {
        const t = i / 85;
        const angle = baseAngle + t * 4.2 + Math.sin(i * 1.9) * 0.16;
        const dist = t * r * 0.92;
        const sx = cx + Math.cos(angle) * dist;
        const sy = cy + Math.sin(angle) * dist;
        const sr = 1 + (1 - t) * 2.6;
        g.fillStyle = arm === 0 ? `rgba(253, 230, 138, ${0.42 * (1 - t)})` : `rgba(186, 230, 253, ${0.38 * (1 - t)})`;
        g.beginPath();
        g.arc(sx, sy, sr, 0, Math.PI * 2);
        g.fill();
      }
    }
    return c;
  }

  function buildLandmarkSprite(def) {
    if (def.type === "ringed") return createRingedPlanetSprite(def);
    if (def.type === "sun") return createSunSprite(def);
    if (def.type === "asteroid") return createAsteroidSprite(def);
    if (def.type === "galaxy") return createGalaxySprite(def);
    return createPlanetSprite(def);
  }

  // 3-tier parallax starfield
  const stars = [];
  (function initStarfield() {
    const tiers = [
      { count: 72, size: 1.3, speed: 0.75, alpha: 0.42 },
      { count: 40, size: 2.0, speed: 1.75, alpha: 0.68 },
      { count: 22, size: 2.8, speed: 3.2, alpha: 0.92 },
    ];
    for (const tier of tiers) {
      for (let i = 0; i < tier.count; i++) {
        stars.push({
          x: Math.random() * WIDTH,
          y: Math.random() * HEIGHT,
          size: tier.size * (0.8 + Math.random() * 0.45),
          speed: tier.speed * (0.85 + Math.random() * 0.3),
          baseAlpha: tier.alpha * (0.7 + Math.random() * 0.3),
          phase: Math.random() * Math.PI * 2,
          color: Math.random() > 0.72 ? "#bae6fd" : Math.random() > 0.85 ? "#fde68a" : "#ffffff",
        });
      }
    }
  })();

  let currentSectorIdx = 0;
  let prevSectorIdx = 0;
  let sectorFade = 1;
  let sectorBodies = [];
  let warpFactor = 1;

  function loadSector(index) {
    const clamped = Math.max(0, Math.min(SECTORS.length - 1, index));
    if (clamped !== currentSectorIdx) {
      prevSectorIdx = currentSectorIdx;
      currentSectorIdx = clamped;
      sectorFade = 0;
    }
    const sector = SECTORS[currentSectorIdx];
    sectorBodies = sector.landmarks.map((def) => ({
      sprite: buildLandmarkSprite(def),
      x: def.x * WIDTH,
      y: def.y * HEIGHT,
      speed: def.speed,
      rot: def.rot || 0,
      angle: Math.random() * Math.PI * 2,
      alpha: def.alpha ?? 0.65,
    }));
  }

  // Seed initial menu backdrop with Earth Orbit landmarks
  loadSector(0);

  function enemyFireCooldownForLevel(lvl) {
    return Math.max(45, 95 - lvl * 5); // 0.75s to 1.5s minimum gap per enemy
  }

  function enemyFireChanceForLevel(lvl) {
    return Math.max(115, 250 - lvl * 13); // calm early waves, livelier late waves
  }

  function maxEnemyLasersForLevel(lvl) {
    return Math.min(9, 3 + Math.floor(lvl * 0.6)); // prevents unfair bullet walls
  }

  function damagePlayer() {
    if (playerInvuln > 0) return false;
    playSfx("explosion");
    lives -= 1;
    playerInvuln = PLAYER_INVULN_FRAMES;
    return true;
  }

  function spawnWave(count) {
    const spawned = [];
    for (let i = 0; i < count; i++) {
      let enemy = {
        x: randomInt(60, WIDTH - 120),
        y: randomInt(-220, -20),
        sprite: sprites.enemy,
        // Stagger initial shot cooldown so enemies don't volley immediately on spawn
        cooldown: randomInt(30, 80),
      };
      // Prevent enemies from overlapping each other (no explosion sound during spawn!)
      let attempts = 0;
      while (attempts < 40 && spawned.some((other) => masksOverlap(other, enemy))) {
        enemy.x = randomInt(60, WIDTH - 120);
        enemy.y = randomInt(-220, -20);
        attempts++;
      }
      spawned.push(enemy);
    }
    return spawned;
  }

  function startGame() {
    if (!assetsReady) return;
    unlockAudio();
    keysPressed.clear();
    touchActive = false;
    touchTargetX = null;
    touchTargetY = null;

    player = {
      x: WIDTH / 2 - sprites.player.width / 2,
      y: HEIGHT - sprites.player.height - 60,
      v: 8,
      score: 0,
      cooldown: 0,
      sprite: sprites.player,
      lasers: [],
    };
    enemies = [];
    enemyLasers = [];
    lives = INITIAL_LIVES;
    level = 0;
    waveLength = 3; // Level 1 starts with 4 ships and scales gently up to 11
    enemyVel = 0.9;
    playerLaserVel = -10;
    enemyLaserVel = 3.4;
    playerInvuln = 0;
    levelBannerTimer = 0;
    bgY1 = 0;
    bgY2 = -HEIGHT;
    lastEndVictory = false;
    prevSectorIdx = 0;
    currentSectorIdx = 0;
    sectorFade = 1;
    warpFactor = 1;
    loadSector(0);

    setScreen("playing");
    startMusic();
  }

  function finishGame(victory) {
    stopMusic();
    lastEndVictory = victory;
    touchActive = false;
    touchTargetX = null;
    touchTargetY = null;
    recordScore(username, player.score);
    endTitle.textContent = victory ? "Victory! You Cleared All 10 Levels!" : "Game Over…";
    finalScoreEl.textContent = String(player.score);
    finalLevelEl.textContent = String(Math.min(level, MAX_LEVELS));
    keysPressed.clear();
    setScreen("gameover");
  }

  // Fixed-timestep update at 60 FPS
  function stepGame() {
    // Smooth hyperspace warp ramp during level jumps
    const targetWarp = gameState === "playing" && levelBannerTimer > 0.35 ? 8.5 : 1;
    warpFactor += (targetWarp - warpFactor) * 0.08;

    // Smooth sector tint cross-fade
    if (sectorFade < 1) {
      sectorFade = Math.min(1, sectorFade + 1 / 120);
    }

    // Slow base backdrop scroll
    bgY1 += 0.7 * (0.65 + warpFactor * 0.35);
    bgY2 += 0.7 * (0.65 + warpFactor * 0.35);
    if (bgY1 >= HEIGHT) bgY1 = bgY2 - HEIGHT;
    if (bgY2 >= HEIGHT) bgY2 = bgY1 - HEIGHT;

    // Parallax starfield drift
    for (const s of stars) {
      s.y += s.speed * warpFactor;
      s.phase += 0.03;
      if (s.y > HEIGHT + 40) {
        s.y = -20 - Math.random() * 40;
        s.x = Math.random() * WIDTH;
      }
    }

    // Drifting planets, moons, ringed giants, asteroids & galaxy
    for (const body of sectorBodies) {
      body.y += body.speed * (0.75 + warpFactor * 0.25);
      body.angle += body.rot;
      const halfH = body.sprite.height / 2;
      if (body.y - halfH > HEIGHT + 80) {
        body.y = -halfH - 60 - Math.random() * 140;
        body.x = (0.12 + Math.random() * 0.76) * WIDTH;
      }
    }

    if (gameState !== "playing") return;

    if (playerInvuln > 0) playerInvuln -= 1;

    // Wait while showing level transition banner
    if (levelBannerTimer > 0) {
      levelBannerTimer -= 1 / 60;
      if (levelBannerTimer < 0) levelBannerTimer = 0;
      return;
    }

    // Spawn next wave when all enemies are cleared
    if (enemies.length === 0) {
      if (level >= MAX_LEVELS) {
        finishGame(true);
        return;
      }
      level += 1;
      loadSector(level - 1);
      waveLength = Math.min(11, 3 + level);
      enemies = spawnWave(waveLength);
      enemyVel = 0.9 + (level - 1) * 0.14; // smooth speed curve (no Level 4 spike)
      enemyLaserVel = 3.4 + level * 0.2;
      player.v = 8 + Math.floor((level - 1) / 3);
      playerLaserVel = -10 - Math.floor((level - 1) / 4);
      enemyLasers = [];
      levelBannerTimer = LEVEL_BANNER_SECONDS;
      return;
    }

    // Player movement (keyboard)
    const moveLeft = keysPressed.has("ArrowLeft") || keysPressed.has("KeyA");
    const moveRight = keysPressed.has("ArrowRight") || keysPressed.has("KeyD");
    const moveUp = keysPressed.has("ArrowUp") || keysPressed.has("KeyW");
    const moveDown = keysPressed.has("ArrowDown") || keysPressed.has("KeyS");

    if (moveLeft && player.x - player.v > 0) player.x -= player.v;
    if (moveRight && player.x + player.v + player.sprite.width < WIDTH) player.x += player.v;
    if (moveUp && player.y - player.v > 0) player.y -= player.v;
    if (moveDown && player.y + player.v + player.sprite.height < HEIGHT) player.y += player.v;

    // Player movement (smooth direct touch-drag glide)
    if (touchActive && touchTargetX !== null && touchTargetY !== null) {
      const targetX = Math.max(
        0,
        Math.min(WIDTH - player.sprite.width, touchTargetX - player.sprite.width / 2)
      );
      const targetY = Math.max(
        0,
        Math.min(HEIGHT - player.sprite.height, touchTargetY - player.sprite.height / 2)
      );
      player.x += (targetX - player.x) * 0.28;
      player.y += (targetY - player.y) * 0.28;
    }

    // Player cooldown & shooting (auto-fire while dragging on touch)
    if (player.cooldown >= SHIP_COOLDOWN_FRAMES) {
      player.cooldown = 0;
    } else if (player.cooldown > 0) {
      player.cooldown += 1;
    }

    if ((keysPressed.has("Space") || touchActive) && player.cooldown === 0) {
      player.lasers.push({
        x: player.x + 28,
        y: player.y,
        sprite: sprites.playerLaser,
      });
      player.cooldown = 1;
      playSfx("laser");
    }

    // Update enemies with balanced fire rate & screen laser cap
    const maxEnemyLasers = maxEnemyLasersForLevel(level);
    const fireCooldown = enemyFireCooldownForLevel(level);
    const fireChance = enemyFireChanceForLevel(level);
    const remainingEnemies = [];

    for (const enemy of enemies) {
      enemy.y += enemyVel;

      if (enemy.cooldown > 0) {
        enemy.cooldown -= 1;
      }

      if (
        enemy.y > 0 &&
        enemy.y < HEIGHT * 0.72 &&
        enemy.cooldown <= 0 &&
        enemyLasers.length < maxEnemyLasers &&
        randomInt(0, fireChance) === 1
      ) {
        enemyLasers.push({
          x: enemy.x + 10,
          y: enemy.y + 18,
          sprite: sprites.enemyLaser,
        });
        enemy.cooldown = fireCooldown + randomInt(0, 35);
      }

      if (masksOverlap(enemy, player)) {
        damagePlayer();
        continue;
      }
      if (enemy.y + enemy.sprite.height > HEIGHT) {
        player.score = Math.max(0, player.score - 1);
        continue;
      }
      remainingEnemies.push(enemy);
    }
    enemies = remainingEnemies;

    // Update enemy lasers
    const livesBefore = lives;
    const nextEnemyLasers = [];
    for (const laser of enemyLasers) {
      laser.y += enemyLaserVel;
      if (laser.y < 0 || laser.y > HEIGHT) continue;
      if (masksOverlap(laser, player)) {
        if (damagePlayer()) {
          break;
        }
        continue;
      }
      nextEnemyLasers.push(laser);
    }
    // Clear active enemy lasers when a hit actually deals damage
    enemyLasers = lives < livesBefore ? [] : nextEnemyLasers;

    if (lives <= 0) {
      finishGame(false);
      return;
    }

    // Update player lasers & check enemy collisions safely
    const nextPlayerLasers = [];
    for (const laser of player.lasers) {
      laser.y += playerLaserVel;
      if (laser.y < 0 || laser.y > HEIGHT) continue;

      let hitIndex = -1;
      for (let i = 0; i < enemies.length; i++) {
        if (masksOverlap(laser, enemies[i])) {
          hitIndex = i;
          break;
        }
      }
      if (hitIndex !== -1) {
        playSfx("explosion");
        enemies.splice(hitIndex, 1);
        player.score += 1;
      } else {
        nextPlayerLasers.push(laser);
      }
    }
    player.lasers = nextPlayerLasers;
  }

  function drawSectorBackdrop(sector, alpha) {
    if (!sector || alpha <= 0.001) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = sector.tint;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const gx = sector.glowX * WIDTH;
    const gy = sector.glowY * HEIGHT;
    const glow = ctx.createRadialGradient(gx, gy, 30, gx, gy, WIDTH * 0.58);
    glow.addColorStop(0, sector.glow);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.restore();
  }

  function render() {
    if (!assetsReady) {
      ctx.fillStyle = "#050811";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "600 36px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("Loading assets…", WIDTH / 2, HEIGHT / 2);
      return;
    }

    // Layer 0: Seamless mirrored base backdrop
    ctx.drawImage(sprites.bg, 0, Math.floor(bgY1));
    ctx.drawImage(sprites.bgMirrored || sprites.bg, 0, Math.floor(bgY2));

    // Layer 1: Smooth cross-fading sector tint & nebula glow
    const activeSector = SECTORS[currentSectorIdx] || SECTORS[0];
    if (sectorFade < 1) {
      drawSectorBackdrop(SECTORS[prevSectorIdx], 1 - sectorFade);
      drawSectorBackdrop(activeSector, sectorFade);
    } else {
      drawSectorBackdrop(activeSector, 1);
    }

    // Layer 2: Distant twinkling stars (warp-stretched during level jumps)
    const stretch = Math.max(0, (warpFactor - 1.35) * 7.5);
    for (const s of stars) {
      const twinkle = 0.78 + Math.sin(s.phase) * 0.22;
      ctx.save();
      ctx.globalAlpha = s.baseAlpha * twinkle;
      ctx.fillStyle = s.color;
      if (stretch > 2) {
        const len = Math.max(s.size, stretch * (0.4 + s.speed * 0.35));
        ctx.fillRect(s.x - s.size * 0.4, s.y - len, s.size * 0.8, len);
      } else {
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Layer 3: Drifting planets, moons, ringed giants, suns, asteroids & galaxy
    for (const body of sectorBodies) {
      ctx.save();
      ctx.globalAlpha = body.alpha;
      ctx.translate(body.x, body.y);
      if (body.rot !== 0) ctx.rotate(body.angle);
      ctx.drawImage(body.sprite, -body.sprite.width / 2, -body.sprite.height / 2);
      ctx.restore();
    }

    if (gameState !== "playing" && gameState !== "gameover") {
      return;
    }

    if (player) {
      for (const enemy of enemies) {
        ctx.drawImage(enemy.sprite.canvas, enemy.x, enemy.y);
      }
      for (const laser of enemyLasers) {
        ctx.drawImage(laser.sprite.canvas, laser.x, laser.y);
      }
      for (const laser of player.lasers) {
        ctx.drawImage(laser.sprite.canvas, laser.x, laser.y);
      }
      // Blink ship smoothly during post-hit invulnerability
      if (playerInvuln === 0 || Math.floor(playerInvuln / 6) % 2 === 0) {
        ctx.drawImage(player.sprite.canvas, player.x, player.y);
      }

      // HUD
      ctx.font = "700 40px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "left";
      ctx.shadowColor = "rgba(0,0,0,0.85)";
      ctx.shadowBlur = 8;
      ctx.fillText(`Lives: ${lives}`, 24, 52);

      ctx.textAlign = "center";
      ctx.fillStyle = "#bae6fd";
      ctx.font = "600 28px system-ui, -apple-system, sans-serif";
      ctx.fillText(`Level ${Math.min(level, MAX_LEVELS)} / ${MAX_LEVELS}`, WIDTH / 2, 42);

      ctx.fillStyle = "rgba(226, 232, 240, 0.78)";
      ctx.font = "500 18px system-ui, -apple-system, sans-serif";
      ctx.fillText(activeSector.name, WIDTH / 2, 66);

      ctx.textAlign = "right";
      ctx.fillStyle = "#ffffff";
      ctx.font = "700 40px system-ui, -apple-system, sans-serif";
      ctx.fillText(`Score: ${player.score}`, WIDTH - 205, 52);

      if (levelBannerTimer > 0) {
        const alpha = Math.min(1, levelBannerTimer / 0.5);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 68px system-ui, -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(`Level ${level}…`, WIDTH / 2, HEIGHT / 2 - 12);

        ctx.fillStyle = "#7dd3fc";
        ctx.font = "600 30px system-ui, -apple-system, sans-serif";
        ctx.fillText(`Entering ${activeSector.name}`, WIDTH / 2, HEIGHT / 2 + 36);
        ctx.restore();
      }
      ctx.shadowBlur = 0;
    }
  }

  function loop(timestamp) {
    if (!lastTimestamp) lastTimestamp = timestamp;
    const delta = Math.min(0.1, (timestamp - lastTimestamp) / 1000);
    lastTimestamp = timestamp;

    animAccumulator += delta;
    const step = 1 / 60;
    while (animAccumulator >= step) {
      stepGame();
      animAccumulator -= step;
    }

    render();
    requestAnimationFrame(loop);
  }

  // --- Event Listeners ---
  usernameForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const cleaned = usernameInput.value.trim();
    if (!cleaned) return;
    username = cleaned;
    try {
      localStorage.setItem(LAST_USER_KEY, username);
    } catch {
      // Ignore storage errors
    }
    unlockAudio();
    setScreen("ready");
  });

  viewScoresFromMenuBtn.addEventListener("click", () => {
    unlockAudio();
    setScreen("scores");
  });

  startBtn.addEventListener("click", () => startGame());
  changeNameBtn.addEventListener("click", () => setScreen("username"));
  restartBtn.addEventListener("click", () => startGame());
  showScoresBtn.addEventListener("click", () => setScreen("scores"));
  scoresRestartBtn.addEventListener("click", () => {
    if (!username) {
      setScreen("username");
    } else {
      startGame();
    }
  });
  scoresMenuBtn.addEventListener("click", () => setScreen("username"));
  muteBtn.addEventListener("click", () => {
    unlockAudio();
    toggleMute();
  });

  window.addEventListener("keydown", (e) => {
    const typingInInput = document.activeElement === usernameInput;

    if (
      ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code) &&
      !typingInInput
    ) {
      e.preventDefault();
    }

    if (e.code === "KeyM" && !e.repeat && !typingInInput) {
      unlockAudio();
      toggleMute();
      return;
    }

    if (gameState === "ready" && e.code === "Space" && !e.repeat) {
      startGame();
      return;
    }

    if (gameState === "gameover" && !e.repeat) {
      if (e.code === "Space") {
        startGame();
        return;
      }
      if (e.code === "Escape") {
        setScreen("scores");
        return;
      }
    }

    if (gameState === "scores" && e.code === "Space" && !e.repeat) {
      if (username) startGame();
      else setScreen("username");
      return;
    }

    if (!typingInInput) {
      keysPressed.add(e.code);
    }
  });

  window.addEventListener("keyup", (e) => {
    keysPressed.delete(e.code);
  });

  window.addEventListener("blur", () => {
    keysPressed.clear();
    touchActive = false;
    touchTargetX = null;
    touchTargetY = null;
  });

  // Direct canvas touch/pointer drag-to-move + auto-fire
  function updateTouchTarget(e) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const scaleX = WIDTH / rect.width;
    const scaleY = HEIGHT / rect.height;
    touchTargetX = (e.clientX - rect.left) * scaleX;
    // Slight upward offset on touch so a finger/thumb never covers the ship
    const offsetY = e.pointerType === "touch" ? 70 : 0;
    touchTargetY = (e.clientY - rect.top) * scaleY - offsetY;
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (gameState !== "playing") return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    unlockAudio();
    touchActive = true;
    updateTouchTarget(e);
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture unsupported
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!touchActive || gameState !== "playing") return;
    e.preventDefault();
    updateTouchTarget(e);
  });

  const endTouchDrag = (e) => {
    if (!touchActive) return;
    touchActive = false;
    touchTargetX = null;
    touchTargetY = null;
    if (e && canvas.hasPointerCapture && canvas.hasPointerCapture(e.pointerId)) {
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors
      }
    }
  };
  canvas.addEventListener("pointerup", endTouchDrag);
  canvas.addEventListener("pointercancel", endTouchDrag);

  // Touch buttons (optional on-screen controls)
  document.querySelectorAll(".touch-btn").forEach((btn) => {
    const code = btn.dataset.key;
    const press = (e) => {
      e.preventDefault();
      unlockAudio();
      keysPressed.add(code);
      btn.classList.add("pressed");
    };
    const release = (e) => {
      e.preventDefault();
      keysPressed.delete(code);
      btn.classList.remove("pressed");
    };
    btn.addEventListener("pointerdown", press);
    btn.addEventListener("pointerup", release);
    btn.addEventListener("pointercancel", release);
    btn.addEventListener("pointerleave", release);
  });

  // --- Boot ---
  async function boot() {
    updateMuteUI();
    try {
      const savedUser = localStorage.getItem(LAST_USER_KEY);
      if (savedUser) usernameInput.value = savedUser;
    } catch {
      // Ignore storage errors
    }
    setScreen("username");
    requestAnimationFrame(loop);

    await Promise.all([loadAllAssets(), initScores()]);
  }

  boot().catch((err) => {
    console.error("Failed to initialize SpaceShooter:", err);
  });
})();
