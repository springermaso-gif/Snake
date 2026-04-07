(() => {
  const STORAGE_KEYS = {
    settings: 'snake.settings.v1',
    records: 'snake.records.v1',
    stats: 'snake.stats.v1',
    unlocked: 'snake.unlocked.v1',
    achievements: 'snake.achievements.v1'
  };

  const DEFAULT_SETTINGS = { speed: 10, boardSize: 22, theme: 'neon', reducedMotion: false, sound: true };
  const DIR = { up: {x:0,y:-1}, down:{x:0,y:1}, left:{x:-1,y:0}, right:{x:1,y:0} };
  const OPP = { up:'down', down:'up', left:'right', right:'left' };

  const MODES = {
    classic: { name:'Classic', desc:'Pure nostalgia. Walls are lethal.', unlock:0, accent:'#42f5cf' },
    endless: { name:'Endless Wrap', desc:'Wrap around edges. Beginner friendly.', unlock:0, wrap:true, accent:'#9bb0ff' },
    wall: { name:'Wall Mode', desc:'Barriers grow as you score.', unlock:80, walls:true, accent:'#f1a4ff' },
    poison: { name:'Poison Mode', desc:'Risky poison food shrinks snake and score.', unlock:120, poison:true, accent:'#ff7a93' },
    portal: { name:'Portal Mode', desc:'Teleport through shifting portals.', unlock:180, portal:true, accent:'#87e6ff' },
    speedrun: { name:'Speed Run', desc:'Speed ramps constantly. Survive the pressure.', unlock:220, speedRun:true, accent:'#ffc86b' },
    challenge: { name:'Challenge', desc:'Handcrafted stages and objectives.', unlock:260, challenge:true, accent:'#9bf89f' },
    mirror: { name:'Mirror Controls', desc:'Controls are inverted. Stay calm.', unlock:140, mirror:true, accent:'#ffd0f1' },
    multifood: { name:'Multi-Food', desc:'Multiple food types and combo focus.', unlock:200, multiFood:true, accent:'#6ee5ff' },
    hazard: { name:'Boss Hazard', desc:'Moving hazards sweep the arena.', unlock:300, hazard:true, accent:'#ffb2a1' }
  };

  const CHALLENGE_LEVELS = [
    { name: 'Maze Warmup', objective: 8, walls: [{x:7,y:6,w:1,h:10},{x:14,y:6,w:1,h:10}] },
    { name: 'Gate Run', objective: 10, walls: [{x:4,y:10,w:14,h:1},{x:4,y:3,w:1,h:6},{x:17,y:12,w:1,h:6}] },
    { name: 'Tight Spiral', objective: 12, walls: [{x:3,y:3,w:16,h:1},{x:3,y:3,w:1,h:16},{x:3,y:18,w:14,h:1},{x:16,y:6,w:1,h:13}] }
  ];

  const el = {
    canvas: document.getElementById('gameCanvas'),
    hud: document.getElementById('hud'),
    hudMode: document.getElementById('hudMode'),
    hudScore: document.getElementById('hudScore'),
    hudBest: document.getElementById('hudBest'),
    hudTime: document.getElementById('hudTime'),
    hudCombo: document.getElementById('hudCombo'),
    hudLevel: document.getElementById('hudLevel'),
    modeList: document.getElementById('modeList'),
    statsContent: document.getElementById('statsContent'),
    btnMute: document.getElementById('btnMute'),
    btnPause: document.getElementById('btnPause'),
    goSummary: document.getElementById('goSummary')
  };

  const overlays = ['mainMenu','modeMenu','settingsMenu','pauseMenu','gameOverMenu','helpMenu','creditsMenu','statsMenu']
    .reduce((acc,id)=>(acc[id]=document.getElementById(id),acc),{});

  const ctx = el.canvas.getContext('2d');
  let settings = load(STORAGE_KEYS.settings, DEFAULT_SETTINGS);
  let records = load(STORAGE_KEYS.records, {});
  let stats = load(STORAGE_KEYS.stats, { games:0, totalFood:0, totalTime:0, longest:3, bestByMode:{} });
  let achievements = load(STORAGE_KEYS.achievements, {});
  let unlocked = load(STORAGE_KEYS.unlocked, { classic:true, endless:true });

  let state = newGameState('classic');
  let last = 0, acc = 0;

  function newGameState(modeId) {
    const size = settings.boardSize;
    const center = Math.floor(size / 2);
    return {
      running: false, paused: false, over: false,
      modeId, snake:[{x:center,y:center},{x:center-1,y:center},{x:center-2,y:center}], dir:'right', queuedDir:null,
      foods:[], poisonFoods:[], portals:[], walls:[], hazards:[],
      levelIndex:0, levelFood:0,
      score:0, combo:1, streakAt:0, speed:settings.speed,
      elapsed:0, stepTimer:0, inputLock:false,
      particles:[]
    };
  }

  function resetForMode(modeId) {
    state = newGameState(modeId);
    buildModeBoard();
    spawnFood(1);
    if (MODES[modeId].multiFood) spawnFood(2);
    if (MODES[modeId].poison) spawnPoison();
    if (MODES[modeId].portal) randomizePortals();
    if (MODES[modeId].hazard) spawnHazards();
    state.running = true;
    state.paused = false;
    state.over = false;
    hideAllOverlays();
    el.hud.classList.remove('hidden');
    updateHud();
    beep(240, .05, 'square');
  }

  function buildModeBoard() {
    const m = MODES[state.modeId];
    state.walls = [];
    if (m.walls) addWallBlock(5,5,1,10), addWallBlock(12,3,1,8);
    if (m.challenge) loadChallengeLevel();
  }

  function loadChallengeLevel() {
    const lvl = CHALLENGE_LEVELS[state.levelIndex % CHALLENGE_LEVELS.length];
    state.walls = [];
    lvl.walls.forEach(w => addWallBlock(w.x,w.y,w.w,w.h));
  }

  function addWallBlock(x,y,w,h){ for(let dx=0; dx<w; dx++) for(let dy=0; dy<h; dy++) state.walls.push({x:x+dx,y:y+dy}); }

  function gameLoop(ts) {
    const dt = (ts - last) / 1000 || 0;
    last = ts;
    if (state.running && !state.paused && !state.over) {
      state.elapsed += dt;
      acc += dt;
      const interval = 1 / getEffectiveSpeed();
      while (acc >= interval) {
        step();
        acc -= interval;
      }
      if (MODES[state.modeId].portal && state.elapsed % 6 < dt) randomizePortals();
      if (MODES[state.modeId].hazard) tickHazards(dt);
      tickParticles(dt);
    }
    draw();
    requestAnimationFrame(gameLoop);
  }

  function getEffectiveSpeed() {
    if (MODES[state.modeId].speedRun) return state.speed + Math.floor(state.elapsed / 10) + Math.floor(state.score / 80);
    return state.speed;
  }

  function step() {
    if (state.inputLock) return;
    state.inputLock = true;
    if (state.queuedDir && OPP[state.dir] !== state.queuedDir) state.dir = state.queuedDir;
    state.queuedDir = null;

    let moveDir = state.dir;
    if (MODES[state.modeId].mirror) {
      moveDir = (state.dir === 'left') ? 'right' : (state.dir === 'right') ? 'left' : (state.dir === 'up') ? 'down' : 'up';
    }

    const next = { x: state.snake[0].x + DIR[moveDir].x, y: state.snake[0].y + DIR[moveDir].y };
    const size = settings.boardSize;

    if (MODES[state.modeId].wrap) {
      next.x = (next.x + size) % size;
      next.y = (next.y + size) % size;
    }

    if (!MODES[state.modeId].wrap && (next.x < 0 || next.y < 0 || next.x >= size || next.y >= size)) return gameOver('Crashed into a wall');
    if (isIn(next, state.snake) || isIn(next, state.walls) || isIn(next, state.hazards)) return gameOver('Collision');

    const portalIdx = state.portals.findIndex(p => p.x === next.x && p.y === next.y);
    if (portalIdx >= 0 && state.portals.length === 2) {
      const other = state.portals[portalIdx === 0 ? 1 : 0];
      next.x = other.x;
      next.y = other.y;
      beep(600,.04,'triangle');
    }

    state.snake.unshift(next);

    const foodIndex = state.foods.findIndex(f => f.x === next.x && f.y === next.y);
    const poisonIndex = state.poisonFoods.findIndex(f => f.x === next.x && f.y === next.y);

    if (foodIndex >= 0) {
      const food = state.foods.splice(foodIndex,1)[0];
      eatFood(food.value || 10);
      spawnFood(MODES[state.modeId].multiFood ? 1 : 1);
      if (MODES[state.modeId].poison && Math.random() < 0.55) spawnPoison();
      if (MODES[state.modeId].portal) randomizePortals();
      if (MODES[state.modeId].challenge) {
        state.levelFood++;
        const lvl = CHALLENGE_LEVELS[state.levelIndex % CHALLENGE_LEVELS.length];
        if (state.levelFood >= lvl.objective) {
          state.levelIndex++;
          state.levelFood = 0;
          addScore(75);
          buildModeBoard();
          beep(760,.08,'sine');
        }
      }
    } else if (poisonIndex >= 0) {
      state.poisonFoods.splice(poisonIndex,1);
      state.score = Math.max(0, state.score - 20);
      if (state.snake.length > 4) state.snake.pop();
      if (state.snake.length > 4) state.snake.pop();
      state.combo = 1;
      makeParticles(next.x,next.y,'#ff4d6d',7);
      beep(140,.08,'sawtooth');
    } else {
      state.snake.pop();
    }

    maybeGrowWalls();
    state.inputLock = false;
    updateHud();
    updateAchievements();
  }

  function eatFood(value) {
    const rapid = (state.elapsed - state.streakAt) < 2.1;
    state.combo = rapid ? Math.min(8, state.combo + 1) : 1;
    state.streakAt = state.elapsed;
    const gain = value + (state.combo * 2) + Math.floor(state.elapsed / 20);
    addScore(gain);
    stats.totalFood++;
    stats.longest = Math.max(stats.longest, state.snake.length);
    makeParticles(state.snake[0].x,state.snake[0].y,'#ffd166',10);
    beep(430 + state.combo * 30,.05,'square');
  }

  function addScore(points) { state.score += points; }

  function maybeGrowWalls() {
    if (!MODES[state.modeId].walls) return;
    if (state.score > 0 && state.score % 70 === 0 && state.walls.length < 90) {
      const pos = randomEmptyCell();
      state.walls.push(pos);
      beep(180,.02,'triangle');
    }
  }

  function spawnFood(count=1) {
    for (let i=0; i<count; i++) {
      const c = randomEmptyCell();
      const value = MODES[state.modeId].multiFood ? (Math.random()<0.25 ? 25 : 10) : 10;
      state.foods.push({...c, value});
    }
  }

  function spawnPoison() {
    if (state.poisonFoods.length >= 3) return;
    state.poisonFoods.push(randomEmptyCell());
  }

  function randomizePortals() {
    state.portals = [randomEmptyCell(), randomEmptyCell()];
  }

  function spawnHazards() {
    const size = settings.boardSize;
    state.hazards = [{x:2,y:2,vx:1,vy:0},{x:size-3,y:size-3,vx:-1,vy:0}];
  }

  function tickHazards(dt) {
    const size = settings.boardSize;
    if ((state.elapsed % 0.32) > dt) return;
    state.hazards.forEach(h => {
      h.x += h.vx; h.y += h.vy;
      if (h.x <= 0 || h.x >= size-1) h.vx *= -1;
      if (Math.random() < 0.12) { const t=h.vx; h.vx=h.vy; h.vy=t || (Math.random()<0.5?1:-1); }
      h.x = Math.max(0, Math.min(size-1,h.x));
      h.y = Math.max(0, Math.min(size-1,h.y));
    });
  }

  function randomEmptyCell() {
    const size = settings.boardSize;
    for (let i=0; i<600; i++) {
      const c = { x: Math.floor(Math.random()*size), y: Math.floor(Math.random()*size) };
      if ([...state.snake,...state.walls,...state.foods,...state.poisonFoods,...state.portals,...state.hazards].some(p => p.x===c.x && p.y===c.y)) continue;
      return c;
    }
    return {x:0,y:0};
  }

  function isIn(c, arr) { return arr.some(p => p.x===c.x && p.y===c.y); }

  function gameOver(reason) {
    if (state.over) return;
    state.over = true;
    state.running = false;
    stats.games++;
    stats.totalTime += state.elapsed;
    const prevBest = records[state.modeId] || 0;
    if (state.score > prevBest) records[state.modeId] = state.score;
    stats.bestByMode[state.modeId] = Math.max(stats.bestByMode[state.modeId] || 0, state.score);
    unlockFromProgress();
    persistAll();
    beep(90,.18,'sawtooth');

    el.goSummary.textContent = `${reason}. Score ${state.score} | Best ${records[state.modeId] || state.score} | Time ${state.elapsed.toFixed(1)}s`;
    showOverlay('gameOverMenu');
  }

  function unlockFromProgress() {
    Object.entries(MODES).forEach(([id,m]) => {
      if (unlocked[id]) return;
      if ((records[state.modeId] || 0) >= m.unlock || state.score >= m.unlock) unlocked[id] = true;
    });
  }

  function updateAchievements() {
    const checks = {
      first10: {label:'Eat 10 food', ok:stats.totalFood >= 10},
      survive60: {label:'Survive 60 seconds', ok:state.elapsed >= 60},
      length20: {label:'Reach length 20', ok:state.snake.length >= 20},
      finishMode: {label:'Finish a mode run', ok:state.over && state.score > 0},
      cleanChallenge: {label:'Clear challenge level', ok:MODES[state.modeId].challenge && state.levelIndex > 0}
    };
    Object.entries(checks).forEach(([k,v]) => { if (v.ok) achievements[k] = true; });
  }

  function draw() {
    resizeCanvas();
    const size = settings.boardSize;
    const cell = el.canvas.width / size;
    ctx.clearRect(0,0,el.canvas.width,el.canvas.height);

    ctx.fillStyle = '#0a1327';
    ctx.fillRect(0,0,el.canvas.width,el.canvas.height);

    drawGrid(cell,size);

    state.walls.forEach(w=>drawRect(w,'#2f3f66',cell));
    state.portals.forEach((p,i)=>drawPortal(p, cell, i===0?'#7ce3ff':'#bf8cff'));
    state.hazards.forEach(h=>drawRect(h,'#ff8f70',cell,0.15));

    state.foods.forEach(f=>drawFood(f,cell));
    state.poisonFoods.forEach(f=>drawFood(f,cell,true));

    state.snake.forEach((s,i)=>drawRect(s, i===0?'#68ffe4':'#31c7a8', cell, 0.12));
    drawParticles(cell);

    if (state.paused) {
      ctx.fillStyle = 'rgba(0,0,0,.45)';
      ctx.fillRect(0,0,el.canvas.width,el.canvas.height);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 36px sans-serif';
      ctx.fillText('PAUSED', el.canvas.width/2 - 70, el.canvas.height/2);
    }
  }

  function drawGrid(cell,size){
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    for (let i=0; i<=size; i++) {
      ctx.beginPath(); ctx.moveTo(i*cell,0); ctx.lineTo(i*cell,cell*size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0,i*cell); ctx.lineTo(cell*size,i*cell); ctx.stroke();
    }
  }

  function drawRect(c,color,cell,pad=.1){
    const p = cell*pad;
    ctx.fillStyle = color;
    ctx.fillRect(c.x*cell+p, c.y*cell+p, cell-2*p, cell-2*p);
  }

  function drawFood(f, cell, poison=false) {
    ctx.fillStyle = poison ? '#ff4d6d' : (f.value > 10 ? '#ffe69a' : '#ffd166');
    const cx = f.x * cell + cell/2, cy = f.y * cell + cell/2;
    const r = poison ? cell*0.23 : cell*0.28;
    ctx.beginPath(); ctx.arc(cx,cy,r,0,Math.PI*2); ctx.fill();
  }

  function drawPortal(p, cell, color) {
    const cx = p.x*cell + cell/2, cy = p.y*cell + cell/2;
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(2,cell*0.08);
    ctx.beginPath(); ctx.arc(cx,cy,cell*0.32,0,Math.PI*2); ctx.stroke();
  }

  function makeParticles(x,y,color,count=8){
    if (settings.reducedMotion) return;
    for(let i=0;i<count;i++) state.particles.push({x:x+.5,y:y+.5,vx:(Math.random()-0.5)*3,vy:(Math.random()-0.5)*3,life:.4+Math.random()*.35,color});
  }
  function tickParticles(dt){ state.particles.forEach(p=>{p.x+=p.vx*dt;p.y+=p.vy*dt;p.life-=dt;}); state.particles=state.particles.filter(p=>p.life>0); }
  function drawParticles(cell){ state.particles.forEach(p=>{ctx.fillStyle=p.color; ctx.globalAlpha=Math.max(0,p.life); ctx.fillRect(p.x*cell,p.y*cell,cell*0.08,cell*0.08);}); ctx.globalAlpha=1; }

  function updateHud() {
    el.hudMode.textContent = MODES[state.modeId].name;
    el.hudScore.textContent = state.score;
    el.hudBest.textContent = records[state.modeId] || 0;
    el.hudTime.textContent = `${state.elapsed.toFixed(1)}s`;
    el.hudCombo.textContent = `x${state.combo}`;
    el.hudLevel.textContent = MODES[state.modeId].challenge ? `${state.levelIndex+1}` : '-';
  }

  function renderModeList() {
    el.modeList.innerHTML = '';
    Object.entries(MODES).forEach(([id,m]) => {
      const card = document.createElement('div');
      card.className = `mode-card ${unlocked[id] ? '' : 'locked'}`;
      card.innerHTML = `<div class="mode-tag" style="color:${m.accent}">Unlock ${m.unlock}</div><h3>${m.name}</h3><p>${m.desc}</p>`;
      const b = document.createElement('button');
      b.className = 'btn';
      b.textContent = unlocked[id] ? 'Play' : `Need ${m.unlock} score`;
      b.disabled = !unlocked[id];
      b.onclick = () => { resetForMode(id); };
      card.appendChild(b);
      el.modeList.appendChild(card);
    });
  }

  function renderStats() {
    const ach = Object.keys(achievements).length;
    el.statsContent.innerHTML = `
      <div>Total games: <strong>${stats.games}</strong></div>
      <div>Total food eaten: <strong>${stats.totalFood}</strong></div>
      <div>Total time played: <strong>${Math.floor(stats.totalTime)}s</strong></div>
      <div>Longest snake: <strong>${stats.longest}</strong></div>
      <div>Achievements unlocked: <strong>${ach}</strong>/5</div>
      <div>Best by mode:</div>
      <ul>${Object.entries(stats.bestByMode).map(([m,v]) => `<li>${MODES[m]?.name || m}: ${v}</li>`).join('')}</ul>
    `;
  }

  function showOverlay(id) { hideAllOverlays(); overlays[id].classList.remove('hidden'); overlays[id].classList.add('active'); }
  function hideAllOverlays() { Object.values(overlays).forEach(o=>{o.classList.add('hidden'); o.classList.remove('active');}); }

  function bind() {
    document.getElementById('btnPlay').onclick = () => resetForMode(state.modeId || 'classic');
    document.getElementById('btnModes').onclick = () => { renderModeList(); showOverlay('modeMenu'); };
    document.getElementById('btnSettings').onclick = () => { syncSettingsUI(); showOverlay('settingsMenu'); };
    document.getElementById('btnControls').onclick = () => showOverlay('helpMenu');
    document.getElementById('btnCredits').onclick = () => showOverlay('creditsMenu');
    document.getElementById('btnStats').onclick = () => { renderStats(); showOverlay('statsMenu'); };
    document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => showOverlay('mainMenu'));

    document.getElementById('btnResume').onclick = togglePause;
    document.getElementById('btnRestart').onclick = () => resetForMode(state.modeId);
    document.getElementById('btnToMenu').onclick = () => showOverlay('mainMenu');
    document.getElementById('btnAgain').onclick = () => resetForMode(state.modeId);
    document.getElementById('btnModePick').onclick = () => { renderModeList(); showOverlay('modeMenu'); };
    document.getElementById('btnGoMenu').onclick = () => showOverlay('mainMenu');

    el.btnPause.onclick = togglePause;
    el.btnMute.onclick = () => { settings.sound = !settings.sound; persistAll(); syncMuteBtn(); };

    document.getElementById('btnSaveSettings').onclick = saveSettings;

    window.addEventListener('keydown', onKey);
    bindSwipe();
    document.getElementById('touchPad').addEventListener('click', e => {
      const dir = e.target.dataset.dir;
      if (dir) queueDir(dir);
    });
  }

  function onKey(e) {
    const k = e.key.toLowerCase();
    if (k === 'p') return togglePause();
    const map = { arrowup:'up', w:'up', arrowdown:'down', s:'down', arrowleft:'left', a:'left', arrowright:'right', d:'right' };
    if (map[k]) queueDir(map[k]);
  }

  function queueDir(d) {
    if (OPP[state.dir] === d) return;
    state.queuedDir = d;
  }

  function bindSwipe() {
    let sx=0, sy=0;
    el.canvas.addEventListener('touchstart', e => { const t=e.touches[0]; sx=t.clientX; sy=t.clientY; }, {passive:true});
    el.canvas.addEventListener('touchend', e => {
      const t=e.changedTouches[0];
      const dx=t.clientX-sx, dy=t.clientY-sy;
      if (Math.abs(dx) > Math.abs(dy)) queueDir(dx>0?'right':'left'); else queueDir(dy>0?'down':'up');
    }, {passive:true});
  }

  function togglePause() {
    if (!state.running || state.over) return;
    state.paused = !state.paused;
    if (state.paused) showOverlay('pauseMenu');
    else hideAllOverlays();
    beep(state.paused ? 280 : 460, .03, 'triangle');
  }

  function saveSettings() {
    settings.speed = +document.getElementById('setSpeed').value;
    settings.boardSize = +document.getElementById('setBoard').value;
    settings.theme = document.getElementById('setTheme').value;
    settings.reducedMotion = document.getElementById('setMotion').checked;
    settings.sound = document.getElementById('setSound').checked;
    applyTheme();
    persistAll();
    syncMuteBtn();
    showOverlay('mainMenu');
  }

  function syncSettingsUI() {
    document.getElementById('setSpeed').value = settings.speed;
    document.getElementById('setBoard').value = String(settings.boardSize);
    document.getElementById('setTheme').value = settings.theme;
    document.getElementById('setMotion').checked = settings.reducedMotion;
    document.getElementById('setSound').checked = settings.sound;
  }

  function applyTheme() {
    document.body.classList.remove('theme-midnight','theme-mint');
    if (settings.theme !== 'neon') document.body.classList.add(`theme-${settings.theme}`);
  }

  function resizeCanvas() {
    const rect = el.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.floor(rect.width * dpr);
    if (el.canvas.width !== w || el.canvas.height !== w) { el.canvas.width = w; el.canvas.height = w; }
  }

  function persistAll() {
    save(STORAGE_KEYS.settings, settings);
    save(STORAGE_KEYS.records, records);
    save(STORAGE_KEYS.stats, stats);
    save(STORAGE_KEYS.unlocked, unlocked);
    save(STORAGE_KEYS.achievements, achievements);
  }

  function syncMuteBtn() {
    el.btnMute.textContent = settings.sound ? '🔊 Sound' : '🔇 Muted';
    el.btnMute.setAttribute('aria-pressed', String(!settings.sound));
  }

  let audioCtx;
  function beep(freq=440, dur=.06, type='sine') {
    if (!settings.sound) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = type; o.frequency.value = freq; g.gain.value = 0.02;
      o.connect(g); g.connect(audioCtx.destination);
      o.start();
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
      o.stop(audioCtx.currentTime + dur);
    } catch (err) {}
  }

  function load(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
  function save(key, value) { localStorage.setItem(key, JSON.stringify(value)); }

  bind();
  applyTheme();
  syncMuteBtn();
  renderModeList();
  syncSettingsUI();
  showOverlay('mainMenu');
  requestAnimationFrame(gameLoop);
})();
