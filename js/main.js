/* =========================================================
 * 介面、輸入與遊戲迴圈
 * ========================================================= */
(function () {
  'use strict';

  const cfg = TD_CONFIG;
  const game = new TDEngine.Game(cfg);
  const $ = id => document.getElementById(id);
  const canvas = $('game');

  /* ---------- 載入圖片 ---------- */
  function loadImages() {
    const list = { portal: cfg.SCENERY.portal, castle: cfg.SCENERY.castle };
    for (const k in cfg.TOWERS) list['tower_' + k] = cfg.TOWERS[k].img;
    for (const k in cfg.ENEMIES) list['enemy_' + k] = cfg.ENEMIES[k].img;
    const out = {};
    return Promise.all(Object.entries(list).map(([k, src]) => new Promise(res => {
      const im = new Image();
      im.onload = () => res();
      im.onerror = () => { console.warn('圖片載入失敗', src); res(); };
      im.src = src;
      out[k] = im;
    }))).then(() => out);
  }

  let renderer;
  let speed = 1, paused = false, autoTimer = -1;
  const STEP = 1 / 60;

  /* ---------- 商店 ---------- */
  function buildShop() {
    const shop = $('shop');
    shop.innerHTML = '';
    for (const [type, def] of Object.entries(cfg.TOWERS)) {
      const b = document.createElement('button');
      b.className = 'shop-item';
      b.dataset.type = type;
      b.title = def.desc;
      b.innerHTML = `<span class="key">${def.key}</span><img src="${def.img}" alt=""><span class="name">${def.name}</span><span class="cost">💰 ${def.cost}</span>`;
      b.addEventListener('click', () => selectPlacing(type));
      shop.appendChild(b);
    }
  }

  function selectPlacing(type) {
    renderer.placing = renderer.placing === type ? null : type;
    renderer.selected = null;
    infoKey = '';
  }

  /* ---------- 資訊面板 ---------- */
  let infoKey = '';
  const pct = v => Math.round(v * 100) + '%';

  function statRows(def, s, next) {
    const rows = [];
    const add = (label, cur, nxt, fmt = v => v) => {
      const up = next && nxt != null && nxt !== cur ? ` <span class="up">→ ${fmt(nxt)}</span>` : '';
      rows.push(`<dt>${label}</dt><dd>${fmt(cur)}${up}</dd>`);
    };
    add('傷害', s.dmg, next && next.dmg);
    add('射程', s.range, next && next.range);
    add('攻速', s.rate, next && next.rate, v => v + ' 秒');
    if (s.splash) add('範圍', s.splash, next && next.splash);
    if (s.slow) add('緩速', s.slow, next && next.slow, pct);
    const tags = [];
    if (def.groundOnly) tags.push('只打地面');
    if (def.ignoreArmor) tags.push('無視護甲');
    if (!def.groundOnly) tags.push('可打飛行');
    rows.push(`<dt>特性</dt><dd>${tags.join('、')}</dd>`);
    return rows.join('');
  }

  function renderInfo() {
    const t = renderer.selected, p = renderer.placing;
    const key = t ? `t${t.id}-${t.level}-${game.gold >= (game.upgradeCost(t) || Infinity)}-${t.kills}` :
                p ? 'p' + p : 'none';
    if (key === infoKey) return;
    infoKey = key;
    const el = $('info');

    if (t) {
      const def = t.def, s = t.stats, cost = game.upgradeCost(t);
      let next = cost != null ? def.levels[t.level + 1] : null;
      if (next && t.rune) next = Object.assign({}, next, { dmg: Math.round(next.dmg * 1.3), range: +(next.range + 0.5).toFixed(2) });
      el.innerHTML = `
        <div class="info-head"><img src="${def.img}" alt="">
          <div><div class="title">${def.name}</div><div class="lv">${'★'.repeat(t.level + 1)}${'☆'.repeat(t.maxLevel - t.level)}　Lv.${t.level + 1}</div></div></div>
        <dl class="statgrid">${statRows(def, s, next)}<dt>擊殺</dt><dd>${t.kills}</dd>${t.rune ? '<dt>地形</dt><dd class="up">✦ 符文地：傷害 +30%、射程 +0.5</dd>' : ''}</dl>
        <div class="info-actions">
          <button class="btn upgrade" id="btnUp" ${cost == null || game.gold < cost ? 'disabled' : ''}>
            ${cost == null ? '已滿級' : '⬆ 升級 💰' + cost}</button>
          <button class="btn sell" id="btnSell">賣出 +${game.sellValue(t)}</button>
        </div>`;
      $('btnUp').onclick = doUpgrade;
      $('btnSell').onclick = doSell;
    } else if (p) {
      const def = cfg.TOWERS[p];
      el.innerHTML = `
        <div class="info-head"><img src="${def.img}" alt="">
          <div><div class="title">${def.name}</div><div class="lv">💰 ${def.cost}</div></div></div>
        <p class="info-desc">${def.desc}</p>
        <dl class="statgrid">${statRows(def, def.levels[0], null)}</dl>
        <p class="hint">點擊草地放置，按住 Shift 可連續放置；右鍵或 Esc 取消。</p>`;
    } else {
      el.innerHTML = `<h2>資訊</h2><p class="hint">選一座塔來建造，或點擊地圖上的塔查看、升級。<br>擊殺怪物可以賺錢 💰，每過一波還有額外獎金！</p>`;
    }
  }

  function doUpgrade() {
    if (!renderer.selected) return;
    if (game.upgradeTower(renderer.selected)) infoKey = '';
    else sfx('error');
  }
  function doSell() {
    if (renderer.selected) { game.sellTower(renderer.selected); renderer.selected = null; infoKey = ''; }
  }

  /* ---------- 下一波預覽 ---------- */
  let waveKey = '';
  function renderNextWave() {
    const info = game.nextWaveInfo();
    const key = (info ? info.number : 'x') + '-' + game.waveActive;
    if (key === waveKey) return;
    waveKey = key;
    const el = $('nextWave');
    if (!info) {
      $('nextWaveNo').textContent = '';
      el.innerHTML = '<span class="hint">已是最後一波！</span>';
      return;
    }
    $('nextWaveNo').textContent = `（第 ${info.number} 波${info.boss ? '・BOSS' : ''}）`;
    el.innerHTML = Object.entries(info.counts).map(([type, n]) => {
      const d = cfg.ENEMIES[type];
      return `<span class="nw-item ${d.boss ? 'boss' : ''}" title="${d.name}"><img src="${d.img}" alt="">${d.boss ? d.name : '×' + n}</span>`;
    }).join('');
  }

  /* ---------- 狀態列 ---------- */
  const last = {};
  function setStat(id, v) {
    if (last[id] === v) return;
    const el = $(id);
    el.textContent = v;
    if (id === 'lives' && last[id] !== undefined) {
      el.parentElement.classList.remove('bump'); void el.offsetWidth; el.parentElement.classList.add('bump');
    }
    last[id] = v;
  }
  function renderHud() {
    setStat('lives', game.lives);
    setStat('gold', game.gold);
    setStat('kills', game.kills);
    setStat('wave', `${game.waveIndex} / ${game.totalWaves}`);
    for (const b of document.querySelectorAll('.shop-item')) {
      b.classList.toggle('poor', game.gold < cfg.TOWERS[b.dataset.type].cost);
      b.classList.toggle('active', renderer.placing === b.dataset.type);
    }
    const btn = $('btnWave');
    btn.disabled = game.waveActive || game.isOver || game.waveIndex >= game.totalWaves;
    btn.textContent = game.waveActive ? '戰鬥中…' :
      autoTimer > 0 ? `▶ 下一波（${Math.ceil(autoTimer)}）` : '▶ 開始下一波';
  }

  /* ---------- 橫幅 / 覆蓋層 ---------- */
  let bannerTimer;
  function banner(html, boss) {
    const el = $('banner');
    el.innerHTML = html;
    el.classList.toggle('boss', !!boss);
    el.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => el.classList.remove('show'), 2000);
  }

  /* buttons: [[文字, 動作, 是否主要按鈕], ...] */
  function showOverlay(title, text, buttons, withStats, levels) {
    $('ovTitle').textContent = title;
    $('ovText').innerHTML = text;
    $('ovLevels').innerHTML = '';
    if (levels) {
      cfg.LEVELS.forEach((lv, i) => {
        const b = document.createElement('button');
        b.className = 'level-card ' + lv.theme;
        b.innerHTML = `<div class="lv-no">第 ${i + 1} 關 ${cleared.includes(lv.id) ? '<span class="done">✔ 已通關</span>' : ''}</div>
          <div class="lv-name">${lv.name}</div><div class="lv-desc">${lv.desc}</div>
          <div class="lv-meta">${lv.PATHS.length} 條路線・${lv.WAVES.length} 波${lv.HAZARD ? '・隕石干擾' : ''}${lv.RUNES ? '・符文地' : ''}</div>`;
        b.addEventListener('click', () => startLevel(i));
        $('ovLevels').appendChild(b);
      });
    }
    $('ovButtons').innerHTML = '';
    for (const [label, fn, primary] of buttons || []) {
      const b = document.createElement('button');
      b.className = 'btn big' + (primary ? ' primary' : '');
      b.textContent = label;
      b.addEventListener('click', fn);
      $('ovButtons').appendChild(b);
    }
    $('ovStats').innerHTML = withStats ? `
      <div>擊殺數</div><b>${game.kills}</b>
      <div>撐過波數</div><b>${game.state === 'won' ? game.waveIndex : Math.max(0, game.waveIndex - 1)} / ${game.totalWaves}</b>
      <div>剩餘生命</div><b>${game.lives}</b>
      <div>總收入</div><b>${game.stats.goldEarned}</b>` : '';
    $('overlay').classList.remove('hidden');
  }

  const sfx = name => TDAudio.play(name);
  game.on(ev => {
    switch (ev.type) {
      case 'fire': sfx('shoot_' + ev.tower.type); break;
      case 'impact': sfx(ev.kind === 'ice' ? 'frost' : 'boom'); break;
      case 'kill': sfx(ev.enemy.def.boss ? 'bossKill' : 'kill'); break;
      case 'build': sfx('build'); break;
      case 'upgrade': sfx('upgrade'); break;
      case 'sell': sfx('coin'); break;
      case 'bossSpawn': sfx('bossSpawn'); break;
      case 'leak':
        if (ev.enemy.def.boss) {
          sfx('bossLeak');
          banner(`${ev.enemy.def.name} 突破防線！<small>生命 -${ev.cost}</small>`, true);
        } else sfx('leak');
        break;
      case 'waveStart':
        autoTimer = -1;
        sfx('waveStart');
        banner(ev.boss ? `⚠ BOSS 來襲 ⚠<small>第 ${ev.wave} 波・漏掉 Boss 扣 ${cfg.BOSS_LIVES_COST} 命</small>` : `第 ${ev.wave} 波<small>怪物來了！</small>`, ev.boss);
        break;
      case 'waveClear':
        if (game.state !== 'won') {
          sfx('waveClear');
          banner(`第 ${ev.wave} 波完成！<small>過關獎金 💰 +${ev.bonus}</small>`);
          if ($('autoWave').checked) autoTimer = cfg.AUTO_WAVE_DELAY;
        }
        break;
      case 'bossAbility':
        sfx({ summon: 'summon', shield: 'shield', silence: 'silence' }[ev.ability] || 'bossAbility');
        if (!ev.quiet) banner(ev.text, true);
        break;
      case 'hazardWarn':
        sfx('meteorWarn');
        banner(`☄ 隕石來襲！<small>${ev.count} 顆隕石即將砸向你的塔</small>`, true);
        break;
      case 'meteor':
        sfx('meteor');
        break;
      case 'gameOver':
        sfx('gameOver');
        showOverlay('王國淪陷…', `「${game.lv.name}」防守失敗。調整防禦配置再試一次吧！`,
          [['重新挑戰', () => startLevel(game.levelIndex), true], ['選擇關卡', showMenu]], true);
        break;
      case 'victory':
        sfx('victory');
        if (!cleared.includes(game.lv.id)) { cleared.push(game.lv.id); saveCleared(); }
        showOverlay('🎉 勝利！', `你守住了「${game.lv.name}」！` + (game.hasNextLevel ? '準備前往下一關吧。' : '所有關卡都通關了，王國得救了！'),
          game.hasNextLevel ? [['下一關 ▶', () => startLevel(game.levelIndex + 1), true], ['選擇關卡', showMenu]] : [['選擇關卡', showMenu, true]], true);
        break;
    }
  });

  /* ---------- 音效開關 ---------- */
  function refreshAudioButtons() {
    $('btnSfx').classList.toggle('off', !TDAudio.state.sfx);
    $('btnMusic').classList.toggle('off', !TDAudio.state.music);
  }
  $('btnSfx').addEventListener('click', () => { TDAudio.unlock(); TDAudio.toggleSfx(); refreshAudioButtons(); sfx('click'); });
  $('btnMusic').addEventListener('click', () => { TDAudio.unlock(); TDAudio.toggleMusic(); refreshAudioButtons(); });
  refreshAudioButtons();
  // 任何點擊 / 按鍵都嘗試啟用音訊（瀏覽器限制）
  ['pointerdown', 'keydown'].forEach(t => document.addEventListener(t, () => TDAudio.unlock(), { capture: true }));

  /* ---------- 關卡 ---------- */
  let cleared = [];
  try { cleared = JSON.parse(localStorage.getItem('td_cleared') || '[]'); } catch (e) { cleared = []; }
  function saveCleared() { try { localStorage.setItem('td_cleared', JSON.stringify(cleared)); } catch (e) { /* ignore */ } }

  function startLevel(i) {
    TDAudio.unlock();
    game.loadLevel(i);
    renderer.rebuild();
    infoKey = ''; waveKey = '';
    autoTimer = -1; paused = false; $('btnPause').textContent = '⏸ 暫停';
    $('levelName').textContent = `第 ${i + 1} 關 ${game.lv.name}`;
    $('overlay').classList.add('hidden');
    banner(`第 ${i + 1} 關<small>${game.lv.name}</small>`);
  }

  function showMenu() {
    showOverlay('王國守衛戰', '怪物大軍正朝王國城堡前進！選擇關卡，建造防禦塔守住 15 波攻勢。<br>漏掉小怪扣 1 命，漏掉 Boss 扣 5 命。', [], false, true);
  }

  /* ---------- 操作 ---------- */
  function startWave() {
    if (game.startWave()) autoTimer = -1;
  }
  $('btnWave').addEventListener('click', startWave);
  $('btnSpeed').addEventListener('click', () => {
    speed = speed === 1 ? 2 : speed === 2 ? 3 : 1;
    $('btnSpeed').textContent = `速度 ${speed}x`;
  });
  function togglePause() {
    paused = !paused;
    $('btnPause').textContent = paused ? '▶ 繼續' : '⏸ 暫停';
    if (paused) banner('暫停中');
  }
  $('btnPause').addEventListener('click', togglePause);
  $('autoWave').addEventListener('change', e => {
    if (e.target.checked && !game.waveActive && game.waveIndex > 0 && !game.isOver) autoTimer = cfg.AUTO_WAVE_DELAY;
    if (!e.target.checked) autoTimer = -1;
  });

  function cellFromEvent(e) {
    const rect = canvas.getBoundingClientRect();
    const x = (e.clientX - rect.left) * canvas.width / rect.width;
    const y = (e.clientY - rect.top) * canvas.height / rect.height;
    return { c: Math.floor(x / cfg.TILE), r: Math.floor(y / cfg.TILE) };
  }

  canvas.addEventListener('mousemove', e => { renderer.hover = cellFromEvent(e); });
  canvas.addEventListener('mouseleave', () => { renderer.hover = null; });
  canvas.addEventListener('contextmenu', e => {
    e.preventDefault();
    renderer.placing = null; renderer.selected = null; infoKey = '';
  });
  canvas.addEventListener('click', e => {
    const { c, r } = cellFromEvent(e);
    renderer.hover = { c, r };
    const existing = game.towerAt(c, r);
    if (renderer.placing && !existing) {
      const type = renderer.placing;
      if (game.placeTower(type, c, r)) {
        if (!e.shiftKey || game.gold < cfg.TOWERS[type].cost) renderer.placing = null;
      } else if (game.gold < cfg.TOWERS[type].cost) {
        banner('金錢不足！');
        sfx('error');
      } else {
        sfx('error');
      }
      infoKey = '';
      return;
    }
    renderer.placing = null;
    renderer.selected = existing;
    infoKey = '';
  });

  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    const type = Object.keys(cfg.TOWERS).find(t => cfg.TOWERS[t].key === k);
    if (type) selectPlacing(type);
    else if (k === 'escape') { renderer.placing = null; renderer.selected = null; infoKey = ''; }
    else if (k === ' ') { e.preventDefault(); startWave(); }
    else if (k === 'p') togglePause();
    else if (k === 'u') doUpgrade();
    else if (k === 's') doSell();
  });

  /* ---------- 主迴圈 ---------- */
  let prev = performance.now(), acc = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - prev) / 1000);
    prev = now;
    const overlayOpen = !$('overlay').classList.contains('hidden');
    if (!paused && !overlayOpen) {
      acc += dt * speed;
      let n = 0;
      while (acc >= STEP && n++ < 20) { game.update(STEP); acc -= STEP; }
      if (autoTimer > 0) {
        autoTimer -= dt * speed;
        if (autoTimer <= 0) { autoTimer = -1; startWave(); }
      }
    } else {
      acc = 0;
    }
    if (renderer.selected && !game.towers.includes(renderer.selected)) renderer.selected = null;
    TDAudio.setMusic(overlayOpen || paused || game.isOver ? null : game.bosses.length ? 'boss' : 'calm');
    renderer.draw();
    renderHud();
    renderInfo();
    renderNextWave();
    requestAnimationFrame(frame);
  }

  loadImages().then(images => {
    renderer = new TDRender.Renderer(canvas, game, images);
    buildShop();
    $('levelName').textContent = `第 1 關 ${game.lv.name}`;
    showMenu();
    // 方便除錯 / 測試
    window.TD = { game, renderer };
    requestAnimationFrame(frame);
  });
})();
