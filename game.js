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
    player: null,
    playerLaser: null,
    enemy: null,
    enemyLaser: null,
  };

  let assetsReady = false;

  async function loadAllAssets() {
    const [bgImg, shipImg, bulletImg, enemyImg, enemyBulletImg] = await Promise.all([
      loadImage("assets/background.png"),
      loadImage("assets/Blue/ship.png"),
      loadImage("assets/Blue/bullet.png"),
      loadImage("assets/Red/spaceship_enemy_red.png"),
      loadImage("assets/Red/bullet_red.png"),
    ]);

    const bgCanvas = document.createElement("canvas");
    bgCanvas.width = WIDTH;
    bgCanvas.height = HEIGHT;
    bgCanvas.getContext("2d").drawImage(bgImg, 0, 0, WIDTH, HEIGHT);
    sprites.bg = bgCanvas;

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

  function spawnWave(count) {
    const spawned = [];
    for (let i = 0; i < count; i++) {
      let enemy = {
        x: randomInt(60, WIDTH - 120),
        y: randomInt(-200, 0),
        sprite: sprites.enemy,
        cooldown: 0,
      };
      // Prevent enemies from overlapping each other (no explosion sound during spawn!)
      let attempts = 0;
      while (attempts < 40 && spawned.some((other) => masksOverlap(other, enemy))) {
        enemy.x = randomInt(60, WIDTH - 120);
        enemy.y = randomInt(-200, 0);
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

    player = {
      x: 300,
      y: 650,
      v: 7,
      score: 0,
      cooldown: 0,
      sprite: sprites.player,
      lasers: [],
    };
    enemies = [];
    enemyLasers = [];
    lives = INITIAL_LIVES;
    level = 0;
    waveLength = 5;
    enemyVel = 1;
    playerLaserVel = -8;
    enemyLaserVel = 5;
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
    recordScore(username, player.score);
    endTitle.textContent = victory ? "Victory! You Cleared All 10 Levels!" : "Game Over…";
    finalScoreEl.textContent = String(player.score);
    finalLevelEl.textContent = String(Math.min(level, MAX_LEVELS));
    keysPressed.clear();
    setScreen("gameover");
  }

  // Fixed-timestep update at 60 FPS for exact parity with Pygame version
  function stepGame() {
    // Scroll background
    bgY1 += 1.4;
    bgY2 += 1.4;
    if (bgY1 > HEIGHT) bgY1 = -HEIGHT;
    if (bgY2 > HEIGHT) bgY2 = -HEIGHT;

    if (gameState !== "playing") return;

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
      waveLength += 1;
      enemies = spawnWave(waveLength);
      level += 1;
      if (level % 4 === 0) {
        enemyVel += 1;
        player.v += 1;
        playerLaserVel -= 1;
      }
      levelBannerTimer = LEVEL_BANNER_SECONDS;
      return;
    }

    // Player movement
    const moveLeft = keysPressed.has("ArrowLeft") || keysPressed.has("KeyA");
    const moveRight = keysPressed.has("ArrowRight") || keysPressed.has("KeyD");
    const moveUp = keysPressed.has("ArrowUp") || keysPressed.has("KeyW");
    const moveDown = keysPressed.has("ArrowDown") || keysPressed.has("KeyS");

    if (moveLeft && player.x - player.v > 0) player.x -= player.v;
    if (moveRight && player.x + player.v + player.sprite.width < WIDTH) player.x += player.v;
    if (moveUp && player.y - player.v > 0) player.y -= player.v;
    if (moveDown && player.y + player.v + player.sprite.height < HEIGHT) player.y += player.v;

    // Player cooldown & shooting
    if (player.cooldown >= SHIP_COOLDOWN_FRAMES) {
      player.cooldown = 0;
    } else if (player.cooldown > 0) {
      player.cooldown += 1;
    }

    if (keysPressed.has("Space") && player.cooldown === 0) {
      player.lasers.push({
        x: player.x + 28,
        y: player.y,
        sprite: sprites.playerLaser,
      });
      player.cooldown = 1;
      playSfx("laser");
    }

    // Update enemies
    const remainingEnemies = [];
    for (const enemy of enemies) {
      enemy.y += enemyVel;

      if (enemy.cooldown >= SHIP_COOLDOWN_FRAMES) {
        enemy.cooldown = 0;
      } else if (enemy.cooldown > 0) {
        enemy.cooldown += 1;
      }

      if (enemy.y > 0 && enemy.cooldown === 0 && randomInt(0, 60) === 1) {
        enemyLasers.push({
          x: enemy.x + 10,
          y: enemy.y,
          sprite: sprites.enemyLaser,
        });
        enemy.cooldown = 1;
      }

      if (masksOverlap(enemy, player)) {
        playSfx("explosion");
        lives -= 1;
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
        playSfx("explosion");
        lives -= 1;
        break;
      }
      nextEnemyLasers.push(laser);
    }
    // Clear all active enemy lasers on hit (matches original game feel)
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

    ctx.drawImage(sprites.bg, 0, Math.floor(bgY1));
    ctx.drawImage(sprites.bg, 0, Math.floor(bgY2));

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
      ctx.drawImage(player.sprite.canvas, player.x, player.y);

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
  });

  // Touch buttons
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
