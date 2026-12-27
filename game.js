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
    // Scroll background
    bgY1 += 1.4;
    bgY2 += 1.4;
    if (bgY1 >= HEIGHT) bgY1 = bgY2 - HEIGHT;
    if (bgY2 >= HEIGHT) bgY2 = bgY1 - HEIGHT;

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

    // Seamless mirrored vertical scroll (prevents visible seams on big screens)
    ctx.drawImage(sprites.bg, 0, Math.floor(bgY1));
    ctx.drawImage(sprites.bgMirrored || sprites.bg, 0, Math.floor(bgY2));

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
      ctx.shadowColor = "rgba(0,0,0,0.8)";
      ctx.shadowBlur = 8;
      ctx.fillText(`Lives: ${lives}`, 24, 52);

      ctx.textAlign = "center";
      ctx.fillStyle = "#bae6fd";
      ctx.font = "600 28px system-ui, -apple-system, sans-serif";
      ctx.fillText(`Level ${Math.min(level, MAX_LEVELS)} / ${MAX_LEVELS}`, WIDTH / 2, 46);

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
        ctx.fillText(`Level ${level}…`, WIDTH / 2, HEIGHT / 2);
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
