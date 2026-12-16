"use strict";
(() => {
  const $ = id => document.getElementById(id);
  const canvas = $("gameCanvas"), ctx = canvas.getContext("2d");
  const overlay = $("overlay"), title = $("overlayTitle"), message = $("overlayMessage");
  const startButton = $("startButton"), pauseButton = $("pauseButton");
  const restartButton = $("restartButton"), muteButton = $("muteButton");
  const statusEl = $("status"), comboEl = $("comboNotice");
  const TYPES = [
    { color: "#fa4f5e", flesh: "#ffe1d6" },
    { color: "#ffad3d", flesh: "#fff0ba" },
    { color: "#8bdf61", flesh: "#e8ffc1" },
    { color: "#bb78e8", flesh: "#f2d6ff" },
    { color: "#f36f9c", flesh: "#ffd0df" }
  ];
  let w = 1, h = 1, objects = [], particles = [], halves = [], slashes = [], trail = [];
  let state = "ready", score = 0, misses = 0, remaining = 60, spawnTimer = 0;
  let lastFrame = 0, down = false, pointerId = null, lastPoint = null, swipeCount = 0;
  let muted = false, audio = null, comboTimer = 0;
  const random = (a, b) => a + Math.random() * (b - a);

  function resize() {
    const box = canvas.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    w = Math.max(1, box.width); h = Math.max(1, box.height);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function hud() {
    $("score").textContent = score;
    $("misses").textContent = `${misses} / 5`;
    $("time").textContent = `${Math.ceil(remaining)}s`;
  }
  function setStatus(text) { statusEl.textContent = text; }
  function clearSwipe() { down = false; pointerId = null; lastPoint = null; swipeCount = 0; trail = []; }
  function sound(kind) {
    if (muted) return;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      if (!audio) audio = new AudioContext();
      if (audio.state === "suspended") { audio.resume().catch(() => {}); return; }
      const now = audio.currentTime, osc = audio.createOscillator(), gain = audio.createGain();
      osc.type = kind === "bomb" ? "sawtooth" : "triangle";
      osc.frequency.setValueAtTime(kind === "bomb" ? 180 : 850, now);
      osc.frequency.exponentialRampToValueAtTime(kind === "bomb" ? 38 : 340, now + (kind === "bomb" ? .38 : .12));
      gain.gain.setValueAtTime(.0001, now);
      gain.gain.exponentialRampToValueAtTime(kind === "bomb" ? .16 : .08, now + .012);
      gain.gain.exponentialRampToValueAtTime(.0001, now + (kind === "bomb" ? .4 : .15));
      osc.connect(gain); gain.connect(audio.destination); osc.start(now); osc.stop(now + (kind === "bomb" ? .42 : .17));
    } catch (_) { /* Audio is optional if the browser denies playback. */ }
  }
  function unlockAudio() {
    if (muted) return;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) { if (!audio) audio = new AudioContext(); if (audio.state === "suspended") audio.resume().catch(() => {}); }
    } catch (_) { /* Game continues without audio. */ }
  }
  function start() {
    unlockAudio(); objects = []; particles = []; halves = []; slashes = []; trail = [];
    score = 0; misses = 0; remaining = 60; spawnTimer = .45; comboTimer = 0;
    comboEl.classList.remove("show"); clearSwipe(); state = "playing";
    overlay.classList.add("hidden"); pauseButton.disabled = false; restartButton.disabled = false;
    pauseButton.textContent = "Pause"; setStatus("Playing • Avoid bombs"); hud();
  }
  function finish(reason) {
    if (state === "over") return;
    state = "over"; clearSwipe(); pauseButton.disabled = true;
    title.textContent = reason === "bomb" ? "💥 Bomb hit!" : "Game over!";
    message.textContent = `Final score: ${score} points. ${reason === "bomb" ? "You sliced a bomb." : reason === "miss" ? "Five fruits got away." : "Time is up."} Try again!`;
    startButton.textContent = "Play Again"; overlay.classList.remove("hidden");
    setStatus(reason === "bomb" ? "Game Over • Bomb hit" : "Game Over • " + (reason === "miss" ? "5 misses" : "Time up"));
  }
  function togglePause() {
    if (state === "playing") {
      state = "paused"; clearSwipe(); title.textContent = "Paused";
      message.textContent = "Take a break. Your timer and fruit are frozen.";
      startButton.textContent = "Resume Game"; overlay.classList.remove("hidden");
      pauseButton.textContent = "Resume"; setStatus("Paused");
    } else if (state === "paused") {
      state = "playing"; clearSwipe(); overlay.classList.add("hidden");
      pauseButton.textContent = "Pause"; setStatus("Playing • Avoid bombs");
    }
  }
  function spawn() {
    const progress = 1 - remaining / 60;
    const radius = Math.max(18, Math.min(29, w * .028));
    const bomb = Math.random() < .10 + .08 * progress;
    const recent = objects.filter(o => o.y > h * .48 && !o.removed);
    let x = w / 2;
    for (let tries = 0; tries < 15; tries++) {
      const candidate = random(radius + 12, Math.max(radius + 13, w - radius - 12));
      x = candidate;
      if (recent.every(o => Math.abs(o.x - x) > radius * 3.5)) break;
    }
    const type = TYPES[Math.floor(Math.random() * TYPES.length)];
    objects.push({ x, y: h + radius, prevX: x, prevY: h + radius,
      vx: (w / 2 - x) * random(.12, .30), vy: -h * random(1.35, 1.65),
      radius, bomb, type, angle: random(0, 6.28), spin: random(-2.2, 2.2), removed: false });
  }
  function emit(x, y, color, count, explosive = false) {
    for (let i = 0; i < count; i++) {
      const a = random(0, Math.PI * 2), speed = random(45, explosive ? 360 : 190);
      particles.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
        color, life: random(.35, .85), max: .85, r: random(2, explosive ? 7 : 5) });
    }
  }
  function showCombo() {
    if (swipeCount < 2) return;
    const bonus = (swipeCount - 1) * 5;
    score += 5; // Each fruit after the first adds 5 combo points.
    comboEl.textContent = `${swipeCount}× COMBO! +${bonus}`;
    comboEl.classList.add("show"); comboTimer = .75;
  }
  function cut(obj) {
    obj.removed = true;
    if (obj.bomb) {
      emit(obj.x, obj.y, "#ffb74a", 40, true);
      emit(obj.x, obj.y, "#f64d4d", 25, true);
      sound("bomb"); finish("bomb"); return;
    }
    swipeCount++; score += 10; if (swipeCount >= 2) showCombo();
    emit(obj.x, obj.y, obj.type.color, 17);
    emit(obj.x, obj.y, obj.type.flesh, 8);
    for (const side of [-1, 1]) halves.push({ x: obj.x, y: obj.y, vx: side * random(65, 120),
      vy: random(-125, -60), angle: obj.angle, spin: side * random(3, 6),
      side, r: obj.radius, type: obj.type, life: 1.1 });
    slashes.push({ x: obj.x, y: obj.y, r: obj.radius, life: .22 });
    sound("slice"); hud();
  }
  function distance(ax, ay, bx, by, px, py) {
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }
  function point(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top, age: 0 };
  }
  function sweep(a, b) {
    if (state !== "playing") return;
    // Continuous segment-to-circle detection, including between pointer samples.
    const hits = objects.filter(o => !o.removed && distance(a.x, a.y, b.x, b.y, o.x, o.y) <= o.radius + 5);
    // Bombs take priority if a single segment intersects both a fruit and a bomb.
    hits.sort((x, y) => Number(y.bomb) - Number(x.bomb));
    for (const obj of hits) { if (state !== "playing") break; cut(obj); }
  }
  canvas.addEventListener("pointerdown", event => {
    if (state !== "playing" || (event.pointerType === "mouse" && event.button !== 0) || down) return;
    unlockAudio(); down = true; pointerId = event.pointerId; swipeCount = 0;
    lastPoint = point(event); trail = [lastPoint]; canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    if (state !== "playing" || !down || event.pointerId !== pointerId) return;
    // A mouse button released outside the canvas must not leave slicing active.
    if (event.pointerType === "mouse" && (event.buttons & 1) === 0) { clearSwipe(); return; }
    const next = point(event);
    sweep(lastPoint, next); trail.push(next); if (trail.length > 22) trail.shift(); lastPoint = next;
  });
  function release(event) { if (event.pointerId === pointerId) clearSwipe(); }
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("lostpointercapture", release);
  window.addEventListener("blur", () => { if (state === "playing") togglePause(); });
  startButton.addEventListener("click", () => state === "paused" ? togglePause() : start());
  pauseButton.addEventListener("click", togglePause);
  restartButton.addEventListener("click", start);
  muteButton.addEventListener("click", () => {
    muted = !muted; muteButton.textContent = muted ? "🔇 Muted" : "🔊 Sound On";
    muteButton.setAttribute("aria-pressed", String(muted)); if (!muted) unlockAudio();
  });
  window.addEventListener("keydown", event => {
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) event.preventDefault();
    if (event.repeat) return;
    if (event.code === "Space") { if (state === "ready" || state === "over") start(); else togglePause(); }
    if (event.code === "KeyR" && state !== "ready") start();
    if (event.code === "KeyM") muteButton.click();
  });
  window.addEventListener("resize", resize);

  function drawObject(o) {
    ctx.save(); ctx.translate(o.x, o.y); ctx.rotate(o.angle);
    ctx.shadowColor = "#0009"; ctx.shadowBlur = 12; ctx.shadowOffsetY = 5;
    ctx.fillStyle = o.bomb ? "#202432" : o.type.color;
    ctx.beginPath(); ctx.arc(0, 0, o.radius, 0, Math.PI * 2); ctx.fill();
    ctx.shadowColor = "transparent";
    if (o.bomb) {
      ctx.strokeStyle = "#f6bf4e"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, o.radius - 5, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "#e5e7eb"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-9, -9); ctx.lineTo(9, 9); ctx.moveTo(9, -9); ctx.lineTo(-9, 9); ctx.stroke();
      ctx.strokeStyle = "#d8b077"; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(0, -o.radius); ctx.quadraticCurveTo(5, -o.radius - 16, 13, -o.radius - 12); ctx.stroke();
      ctx.fillStyle = "#ffde64"; ctx.beginPath(); ctx.arc(13, -o.radius - 12, 5, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = "#ffffff66"; ctx.beginPath();
      ctx.ellipse(-o.radius * .32, -o.radius * .35, o.radius * .2, o.radius * .33, -.7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#59412a"; ctx.lineWidth = 3; ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(0, -o.radius + 3); ctx.lineTo(2, -o.radius - 9); ctx.stroke();
      ctx.fillStyle = "#64c77a"; ctx.beginPath(); ctx.ellipse(9, -o.radius - 6, 10, 5, -.4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  function drawHalf(p) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle);
    ctx.beginPath(); ctx.arc(0, 0, p.r, p.side === -1 ? Math.PI / 2 : -Math.PI / 2,
      p.side === -1 ? Math.PI * 1.5 : Math.PI / 2, p.side === 1);
    ctx.closePath(); ctx.fillStyle = p.type.color; ctx.fill();
    ctx.strokeStyle = p.type.flesh; ctx.lineWidth = 5; ctx.stroke(); ctx.restore();
  }
  function draw() {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#ffffff09";
    for (let i = 0; i < 22; i++) {
      ctx.beginPath(); ctx.arc(((i * 137 + 29) % 997) / 997 * w, ((i * 193 + 77) % 991) / 991 * h, i % 3 + 1, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = "#b8e0ff22"; ctx.fillRect(0, h - 5, w, 5);
    for (const o of objects) if (!o.removed) drawObject(o);
    for (const p of halves) drawHalf(p);
    for (const p of particles) {
      ctx.globalAlpha = Math.min(1, p.life / .3); ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const s of slashes) {
      ctx.strokeStyle = `rgba(255,255,200,${Math.max(0, s.life / .22)})`; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(s.x - s.r * 1.5, s.y + s.r); ctx.lineTo(s.x + s.r * 1.5, s.y - s.r); ctx.stroke();
    }
    ctx.lineCap = "round";
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1], b = trail[i], alpha = Math.max(0, 1 - b.age / .20);
      ctx.strokeStyle = `rgba(255,245,182,${alpha * .9})`; ctx.lineWidth = 2 + 7 * alpha;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
  }
  function frame(timestamp) {
    const dt = Math.min((timestamp - (lastFrame || timestamp)) / 1000, .04);
    lastFrame = timestamp;
    if (state === "playing") {
      remaining = Math.max(0, remaining - dt);
      const progress = 1 - remaining / 60;
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawn(); spawnTimer = random(.80, 1.05) * (1 - .42 * progress);
      }
      for (const o of objects) {
        if (o.removed) continue;
        o.prevX = o.x; o.prevY = o.y;
        o.vy += h * 2.5 * dt; o.x += o.vx * dt; o.y += o.vy * dt; o.angle += o.spin * dt;
        // Misses apply to fruit only, never bombs.
        if (o.vy > 0 && o.y - o.radius > h) { o.removed = true; if (!o.bomb) misses++; }
      }
      objects = objects.filter(o => !o.removed);
      for (const p of particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += h * 1.1 * dt; p.life -= dt; }
      particles = particles.filter(p => p.life > 0);
      for (const p of halves) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += h * 2.5 * dt; p.angle += p.spin * dt; p.life -= dt; }
      halves = halves.filter(p => p.life > 0);
      for (const s of slashes) s.life -= dt;
      slashes = slashes.filter(s => s.life > 0);
      for (const p of trail) p.age += dt;
      trail = trail.filter(p => p.age < .20);
      if (comboTimer > 0) { comboTimer -= dt; if (comboTimer <= 0) comboEl.classList.remove("show"); }
      if (misses >= 5) finish("miss"); else if (remaining <= 0) finish("time");
      hud();
    }
    draw(); requestAnimationFrame(frame);
  }
  resize(); hud(); requestAnimationFrame(frame);
})();
