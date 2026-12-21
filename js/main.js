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

  const TYPE_LABEL = { phys: '<span class="dt phys">物理</span>', magic: '<span class="dt magic">魔法</span>' };

  function statRows(def, s, next, dmgType) {
    const rows = [];
    const add = (label, cur, nxt, fmt = v => v) => {
      const up = next && nxt != null && nxt !== cur ? ` <span class="up">→ ${fmt(nxt)}</span>` : '';
      rows.push(`<dt>${label}</dt><dd>${fmt(cur)}${up}</dd>`);
    };
    add('傷害', s.dmg, next && next.dmg);
    rows.push(`<dt>類型</dt><dd>${TYPE_LABEL[dmgType || def.dmgType || 'phys']}</dd>`);
    add('射程', s.range, next && next.range);
    add('攻速', s.rate, next && next.rate, v => v + ' 秒');
    if (s.splash) add('範圍', s.splash, next && next.splash);
    if (s.slow) add('緩速', s.slow, next && next.slow, pct);
    const tags = [];
    if (def.groundOnly) tags.push('只打地面'); else tags.push('可打飛行');
    if (s.crit) tags.push(`爆擊 ${pct(s.crit)}`);
    if (s.multishot) tags.push(`同時 ${s.multishot} 發`);
    if (s.chain) tags.push(`連鎖 ${s.chain} 次`);
    if (s.burn) tags.push(`燃燒 ${s.burn.dps}/秒`);
    if (s.shred) tags.push(`破甲 -${s.shred.armor} 護甲 / -${pct(s.shred.pres)} 物防`);
    if (s.vsSlowed) tags.push(`對緩速 ×${s.vsSlowed}`);
    if (s.stun) tags.push(`擊暈 ${pct(s.stun)}`);
    if (s.target === 'strongest') tags.push('優先打高血量');
    rows.push(`<dt>特性</dt><dd>${tags.join('、')}</dd>`);
    return rows.join('');
  }

  const fogRune = (t, b) => {
    if (!b) return b;
    if (t.rune) b = Object.assign({}, b, { dmg: Math.round(b.dmg * 1.3), range: +(b.range + 0.5).toFixed(2) });
    if (t.fog) b = Object.assign({}, b, { range: +(b.range * 0.75).toFixed(2) });
    return b;
  };

  function renderInfo() {
    const t = renderer.selected, p = renderer.placing;
    const afford = t ? [game.upgradeCost(t), ...(t.canPromote ? t.def.branches.map(b => b.cost) : [])].map(c => c != null && game.gold >= c).join('') : '';
    const key = t ? `t${t.id}-${t.level}-${t.branch}-${afford}-${t.kills}` : p ? 'p' + p : 'none';
    if (key === infoKey) return;
    infoKey = key;
    const el = $('info');

    if (t) {
      const def = t.def, s = t.stats, cost = game.upgradeCost(t);
      const next = fogRune(t, cost != null ? def.levels[t.level + 1] : null);
      const br = t.branchDef;
      const lvText = br ? `<span style="color:${br.color}">${br.glyph} 已轉職</span>` : `${'★'.repeat(t.level + 1)}${'☆'.repeat(t.maxLevel - t.level)}　Lv.${t.level + 1}`;
      let actions;
      if (t.canPromote) {
        actions = `<div class="promote-title">⭐ 轉職（二選一）</div><div class="promote">` + def.branches.map((b, i) => `
          <button class="btn promo" data-br="${i}" style="--c:${b.color}" ${game.gold < b.cost ? 'disabled' : ''}>
            <b>${b.glyph} ${b.name}</b> ${TYPE_LABEL[b.dmgType]}<small>${b.desc}</small>
            <span class="pcost">💰 ${b.cost}・傷害 ${fogRune(t, b).dmg}・射程 ${fogRune(t, b).range}</span></button>`).join('') +
          `</div><div class="info-actions"><button class="btn sell" id="btnSell">賣出 +${game.sellValue(t)}</button></div>`;
      } else {
        actions = `<div class="info-actions">
          <button class="btn upgrade" id="btnUp" ${cost == null || game.gold < cost ? 'disabled' : ''}>
            ${cost == null ? '已滿級' : '⬆ 升級 💰' + cost}</button>
          <button class="btn sell" id="btnSell">賣出 +${game.sellValue(t)}</button></div>`;
      }
      el.innerHTML = `
        <div class="info-head"><img src="${def.img}" alt="">
          <div><div class="title">${t.name}</div><div class="lv">${lvText}</div></div></div>
        ${br ? `<p class="info-desc">${br.desc}</p>` : ''}
        <dl class="statgrid">${statRows(def, s, next, t.dmgType)}<dt>擊殺</dt><dd>${t.kills}</dd>${t.rune ? '<dt>地形</dt><dd class="up">✦ 符文地：傷害 +30%、射程 +0.5</dd>' : ''}${t.fog ? '<dt>地形</dt><dd style="color:#ff8a80">☁ 迷霧：射程 -25%</dd>' : ''}</dl>
        ${actions}`;
      if ($('btnUp')) $('btnUp').onclick = doUpgrade;
      $('btnSell').onclick = doSell;
      el.querySelectorAll('.promo').forEach(b => b.onclick = () => doPromote(+b.dataset.br));
    } else if (p) {
      const def = cfg.TOWERS[p];
      el.innerHTML = `
        <div class="info-head"><img src="${def.img}" alt="">
          <div><div class="title">${def.name}</div><div class="lv">💰 ${def.cost}</div></div></div>
        <p class="info-desc">${def.desc}</p>
        <dl class="statgrid">${statRows(def, def.levels[0], null)}</dl>
        <p class="hint">升到 3 級後可轉職：${def.branches.map(b => b.glyph + b.name).join(' / ')}</p>
        <p class="hint">點擊草地放置，按住 Shift 可連續放置；右鍵或 Esc 取消。</p>`;
    } else {
      el.innerHTML = `<h2>資訊</h2><p class="hint">選一座塔來建造，或點擊地圖上的塔查看、升級。<br>塔升到 3 級後可以<b>轉職</b>成物理或魔法路線。<br>擊殺怪物可以賺錢 💰，每過一波還有額外獎金！</p>`;
    }
  }

  function doUpgrade() {
    if (!renderer.selected) return;
    if (game.upgradeTower(renderer.selected)) infoKey = '';
    else sfx('error');
  }
  function doPromote(i) {
    if (renderer.selected && game.promoteTower(renderer.selected, i)) infoKey = '';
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
    }).join('') + (game.lv.ROUTES ? `<div class="routes">🚪 開放路線：${routeNames(info.routes)}</div>` : '');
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
  let overlayMode = 'menu';   // menu | pause | end
  function showOverlay(title, text, buttons, withStats, levels, mode) {
    overlayMode = mode || (levels ? 'menu' : 'end');
    $('ovTitle').textContent = title;
    $('ovText').innerHTML = text;
    $('ovLevels').innerHTML = '';
    if (levels) {
      cfg.LEVELS.forEach((lv, i) => {
        const b = document.createElement('button');
        b.className = 'level-card ' + lv.theme;
        b.innerHTML = `<div class="lv-no">第 ${i + 1} 關 ${cleared.includes(lv.id) ? '<span class="done">✔ 已通關</span>' : ''}</div>
          <div class="lv-name">${lv.name}</div><div class="lv-desc">${lv.desc}</div>
          <div class="lv-meta">${lv.WAVES.length} 波・${(lv.TAGS || []).join('・')}</div>`;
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
  // 畫面震動（CSS 動畫）
  function shake(cls, ms) {
    const b = document.querySelector('.board');
    b.classList.remove('shake-big', 'shake-small'); void b.offsetWidth;
    b.classList.add(cls);
    clearTimeout(shake.t); shake.t = setTimeout(() => b.classList.remove(cls), ms);
  }
  // Boss 漏怪：整個頁面閃紅邊框、生命欄位大跳動
  function bigHit() {
    document.body.classList.remove('boss-hit'); void document.body.offsetWidth;
    document.body.classList.add('boss-hit');
    setTimeout(() => document.body.classList.remove('boss-hit'), 1800);
  }
  const routeNames = list => list.map(i => (game.lv.ROUTE_NAMES || [])[i] || ('路線' + (i + 1))).join('、');
  game.on(ev => {
    switch (ev.type) {
      case 'fire': sfx('shoot_' + ev.tower.type); break;
      case 'impact': sfx(ev.kind === 'ice' ? 'frost' : 'boom'); break;
      case 'kill': sfx(ev.enemy.def.boss ? 'bossKill' : 'kill'); break;
      case 'build': sfx('build'); break;
      case 'upgrade': sfx('upgrade'); break;
      case 'promote': sfx('promote'); banner(`${ev.tower.def.name} 轉職為 ${ev.branch.name}！`); break;
      case 'sell': sfx('coin'); break;
      case 'bossSpawn': sfx('bossSpawn'); break;
      case 'leak':
        renderer.leakFx(ev.enemy.def.boss, ev.enemy.def.name, ev.cost);
        if (ev.enemy.def.boss) {
          sfx('bossLeak');
          banner(`💥 ${ev.enemy.def.name} 突破防線！<small>生命 -${ev.cost}</small>`, true);
          shake('shake-big', 900);
          bigHit();
        } else {
          sfx('leak');
          shake('shake-small', 250);
        }
        break;
      case 'waveStart':
        autoTimer = -1;
        sfx('waveStart');
        banner(ev.boss ? `⚠ BOSS 來襲 ⚠<small>第 ${ev.wave} 波・漏掉 Boss 扣 ${cfg.BOSS_LIVES_COST} 命</small>`
          : `第 ${ev.wave} 波<small>${game.lv.ROUTES ? '閘門開啟：' + routeNames(ev.routes) : '怪物來了！'}</small>`, ev.boss);
        break;
      case 'waveClear':
        if (game.state !== 'won') {
          sfx('waveClear');
          banner(`第 ${ev.wave} 波完成！<small>過關獎金 💰 +${ev.bonus}</small>`);
          if ($('autoWave').checked) autoTimer = cfg.AUTO_WAVE_DELAY;
          saveGame();       // 每過一波自動存檔
        }
        break;
      case 'bossAbility':
        sfx({ summon: 'summon', shield: 'shield', silence: 'silence', nova: 'nova', phylactery: 'phylactery' }[ev.ability] || 'bossAbility');
        if (!ev.quiet) banner(ev.text, true);
        break;
      case 'hazardWarn':
        sfx('meteorWarn');
        banner(`☄ 隕石來襲！<small>${ev.count} 顆隕石即將砸向你的塔</small>`, true);
        break;
      case 'meteor':
        sfx('meteor');
        break;
      case 'bloodmoonWarn':
        sfx('bloodmoonWarn');
        banner('🌕 血月即將升起…<small>所有怪物即將狂奔！</small>', true);
        break;
      case 'bloodmoon':
        sfx('bloodmoon');
        break;
      case 'revive':
        sfx('revive');
        break;
      case 'gameOver':
        sfx('gameOver');
        clearSave(); inGame = false;
        showOverlay('王國淪陷…', `「${game.lv.name}」防守失敗。調整防禦配置再試一次吧！`,
          [['重新挑戰', () => startLevel(game.levelIndex), true], ['選擇關卡', showMenu]], true);
        break;
      case 'victory':
        sfx('victory');
        clearSave(); inGame = false;
        if (!cleared.includes(game.lv.id)) { cleared.push(game.lv.id); saveCleared(); }
        showOverlay('🎉 勝利！', `你守住了「${game.lv.name}」！` + (game.hasNextLevel ? '準備前往下一關吧。' : '所有關卡都通關了，王國得救了！'),
          game.hasNextLevel ? [['下一關 ▶', () => startLevel(game.levelIndex + 1), true], ['選擇關卡', showMenu]] : [['選擇關卡', showMenu, true]], true);
        break;
    }
  });

  /* ---------- 音效開關 ---------- */
  function refreshAudioButtons() {
    const st = TDAudio.state;
    const sv = st.sfx ? st.sfxVol : 0, mv = st.music ? st.musicVol : 0;
    $('btnSfx').classList.toggle('off', !st.sfx);
    $('btnMusic').classList.toggle('off', !st.music);
    $('volSfx').value = sv; $('volMusic').value = mv;
    $('volSfxVal').textContent = sv + '%'; $('volMusicVal').textContent = mv + '%';
    $('volSfx').style.setProperty('--p', sv + '%'); $('volMusic').style.setProperty('--p', mv + '%');
    const icon = !st.sfx && !st.music ? '🔇' : (st.sfx ? sv : mv) < 40 ? '🔉' : '🔊';
    $('btnVolume').textContent = icon;
    $('btnSfx').textContent = st.sfx ? (sv < 40 ? '🔉' : '🔊') : '🔇';
  }
  $('btnSfx').addEventListener('click', () => { TDAudio.unlock(); TDAudio.toggleSfx(); refreshAudioButtons(); sfx('click'); });
  $('btnMusic').addEventListener('click', () => { TDAudio.unlock(); TDAudio.toggleMusic(); refreshAudioButtons(); });
  $('volSfx').addEventListener('input', e => { TDAudio.unlock(); TDAudio.setSfxVolume(+e.target.value); refreshAudioButtons(); });
  $('volSfx').addEventListener('change', () => sfx('coin')); // 放開時試聽音效大小
  $('volMusic').addEventListener('input', e => { TDAudio.unlock(); TDAudio.setMusicVolume(+e.target.value); refreshAudioButtons(); });
  // 音量面板：點喇叭開關，點面板外面關閉
  function setVolPanel(open) {
    $('volPanel').classList.toggle('hidden', !open);
    $('btnVolume').setAttribute('aria-expanded', open);
    $('btnVolume').classList.toggle('active', open);
  }
  $('btnVolume').addEventListener('click', e => { e.stopPropagation(); TDAudio.unlock(); setVolPanel($('volPanel').classList.contains('hidden')); });
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.vol-wrap')) setVolPanel(false); });
  refreshAudioButtons();
  // 任何點擊 / 按鍵都嘗試啟用音訊（瀏覽器限制）
  ['pointerdown', 'keydown'].forEach(t => document.addEventListener(t, () => TDAudio.unlock(), { capture: true }));

  /* ---------- 關卡 ---------- */
  let cleared = [];
  try { cleared = JSON.parse(localStorage.getItem('td_cleared') || '[]'); } catch (e) { cleared = []; }
  function saveCleared() { try { localStorage.setItem('td_cleared', JSON.stringify(cleared)); } catch (e) { /* ignore */ } }

  /* ---------- 存檔（瀏覽器 localStorage，只保留一個存檔） ---------- */
  const SAVE_KEY = 'td_save';
  let inGame = false;          // 是否有一局正在進行（選關畫面時為 false）
  function readSave() {
    try {
      const d = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      return d && d.version === 1 && cfg.LEVELS[d.level] ? d : null;
    } catch (e) { return null; }
  }
  function saveGame() {
    if (!inGame || game.isOver) return false;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(game.serialize())); return true; }
    catch (e) { console.warn('存檔失敗', e); return false; }
  }
  function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ } }
  function saveSummary(d) {
    const lv = cfg.LEVELS[d.level], G = d.game;
    const wave = G.waveActive ? `第 ${G.waveIndex} 波戰鬥中` : `準備第 ${G.waveIndex + 1} 波`;
    const t = new Date(d.savedAt);
    const when = `${t.getMonth() + 1}/${t.getDate()} ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
    return `第 ${d.level + 1} 關 ${lv.name}・${wave}・❤ ${G.lives}・💰 ${G.gold}（${when} 存檔）`;
  }

  function enterLevelUI() {
    renderer.rebuild();
    infoKey = ''; waveKey = '';
    autoTimer = -1; paused = false;
    renderer.selected = null; renderer.placing = null;
    $('levelName').textContent = `第 ${game.levelIndex + 1} 關 ${game.lv.name}`;
    $('overlay').classList.add('hidden');
    inGame = true;
  }

  function startLevel(i) {
    TDAudio.unlock();
    game.loadLevel(i);
    enterLevelUI();
    banner(`第 ${i + 1} 關<small>${game.lv.name}</small>`);
  }

  function resumeSave() {
    const d = readSave();
    if (!d) { showMenu(); return; }
    TDAudio.unlock();
    try { game.restore(d); }
    catch (e) { console.warn(e); clearSave(); banner('存檔損毀，無法讀取'); showMenu(); return; }
    enterLevelUI();
    banner(`繼續遊戲<small>第 ${game.levelIndex + 1} 關・第 ${game.waveIndex} 波</small>`);
  }

  function showMenu() {
    inGame = false;
    const d = readSave();
    const intro = '怪物大軍正朝王國城堡前進！選擇關卡，建造防禦塔守住 15 波攻勢。<br>漏掉小怪扣 1 命，漏掉 Boss 扣 5 命。';
    if (d) {
      showOverlay('王國守衛戰', intro + `<div class="save-box">💾 有未完成的進度：<b>${saveSummary(d)}</b><br><small>選擇新關卡會覆蓋這個存檔</small></div>`,
        [['▶ 繼續遊戲', resumeSave, true], ['🗑 刪除存檔', () => { clearSave(); showMenu(); }]], false, true);
    } else {
      showOverlay('王國守衛戰', intro, [], false, true);
    }
  }

  /* ---------- 暫停選單 ---------- */
  function openPauseMenu() {
    if (!inGame || game.isOver || !$('overlay').classList.contains('hidden')) return;
    sfx('click');
    const wave = game.waveActive ? `第 ${game.waveIndex} 波戰鬥中` : `準備第 ${game.waveIndex + 1} 波`;
    showOverlay('⏸ 遊戲暫停', `第 ${game.levelIndex + 1} 關 ${game.lv.name}・${wave}<br>❤ ${game.lives}　💰 ${game.gold}　☠ ${game.kills}`, [
      ['▶ 繼續遊戲', closePauseMenu, true],
      ['💾 存檔並回到選單', () => {
        if (saveGame()) { showMenu(); banner('已存檔！下次可從選單「繼續遊戲」'); }
        else banner('存檔失敗（瀏覽器可能停用了儲存空間）');
      }],
      ['🔄 重新開始本關', () => { if (confirm('確定要重新開始這一關嗎？目前進度會消失。')) { clearSave(); startLevel(game.levelIndex); } }]
    ], false, false, 'pause');
  }
  function closePauseMenu() {
    if (overlayMode === 'pause') $('overlay').classList.add('hidden');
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
    if (overlayMode === 'pause' && !$('overlay').classList.contains('hidden')) closePauseMenu();
    else openPauseMenu();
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
    // 音量面板開著時：Esc 關閉面板；在滑桿上按方向鍵是調音量，不觸發遊戲快捷鍵
    if (!$('volPanel').classList.contains('hidden') && e.key === 'Escape') { setVolPanel(false); e.preventDefault(); return; }
    if (e.target && e.target.matches && e.target.matches('input, textarea')) return;
    if (e.target.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    // 選單 / 暫停畫面開著時，只接受 P 與 Esc
    if (!$('overlay').classList.contains('hidden') && k !== 'p' && k !== 'escape') return;
    const type = Object.keys(cfg.TOWERS).find(t => cfg.TOWERS[t].key === k);
    if (type) selectPlacing(type);
    else if (k === 'escape') {
      if (overlayMode === 'pause' && !$('overlay').classList.contains('hidden')) closePauseMenu();
      else if (!renderer.placing && !renderer.selected) openPauseMenu();
      renderer.placing = null; renderer.selected = null; infoKey = '';
    }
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

  // 關閉分頁 / 切到背景時自動存檔，每 15 秒也自動存一次
  window.addEventListener('pagehide', saveGame);
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveGame(); });
  setInterval(() => { if ($('overlay').classList.contains('hidden')) saveGame(); }, 15000);

  loadImages().then(images => {
    renderer = new TDRender.Renderer(canvas, game, images);
    buildShop();
    $('levelName').textContent = `第 1 關 ${game.lv.name}`;
    showMenu();
    // 方便除錯 / 測試
    window.TD = { game, renderer, saveGame, readSave, resumeSave, openPauseMenu };
    requestAnimationFrame(frame);
  });
})();
