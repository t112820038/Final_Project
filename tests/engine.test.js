/* 遊戲核心自動測試：在瀏覽器開啟 tests/test.html 即可執行 */
(function () {
  'use strict';
  const { Game } = TDEngine;
  const clone = o => JSON.parse(JSON.stringify(o));
  const results = [];

  function test(name, fn) {
    try { fn(); results.push({ name, ok: true }); }
    catch (e) { results.push({ name, ok: false, err: e.message }); console.error(name, e); }
  }
  function assert(cond, msg) { if (!cond) throw new Error(msg || 'assert failed'); }
  function eq(a, b, msg) { if (a !== b) throw new Error((msg || '') + ` 期望 ${b}，實際 ${a}`); }

  // 跑到這一波結束（或遊戲結束）
  function runWave(g, maxSec = 400) {
    g.startWave();
    let t = 0;
    while (g.waveActive && !g.isOver && t < maxSec) { g.update(1 / 60); t += 1 / 60; }
    return t;
  }
  // 找一塊可建造、而且靠近路徑的格子
  function buildableNearPath(g, skip = 0) {
    const spots = [];
    for (let r = 0; r < g.cfg.ROWS; r++) for (let c = 0; c < g.cfg.COLS; c++) {
      if (!g.canPlace(c, r)) continue;
      let n = 0;
      for (const path of g.paths) {
        for (let d = 0; d < path.length; d += 10) {
          const p = path.pos(d);
          if (Math.hypot(p.x - (c + 0.5) * g.T, p.y - (r + 0.5) * g.T) <= 2.8 * g.T) n++;
        }
      }
      spots.push({ c, r, n });
    }
    spots.sort((a, b) => b.n - a.n);
    return spots[skip];
  }

  /* ---------------- 單元測試 ---------------- */
  test('初始狀態：10 條命、起始金錢、0 擊殺', () => {
    const g = new Game(TD_CONFIG);
    eq(g.lives, 10, '生命'); eq(g.gold, TD_CONFIG.START_GOLD, '金錢'); eq(g.kills, 0, '擊殺');
    eq(g.waveIndex, 0, '波次'); eq(g.state, 'ready');
  });

  test('路徑格不能蓋塔、草地可以、同格不能重複蓋', () => {
    const g = new Game(TD_CONFIG);
    assert(!g.canPlace(0, 2), '(0,2) 是路徑');
    assert(!g.canPlace(22, 1), '城堡旁不可蓋');
    assert(g.canPlace(0, 0), '(0,0) 是草地');
    assert(g.placeTower('arrow', 0, 0), '應該蓋成功');
    assert(!g.placeTower('arrow', 0, 0), '同一格不能再蓋');
    assert(!g.placeTower('arrow', -1, 0), '地圖外不能蓋');
  });

  test('蓋塔會扣錢；錢不夠不能蓋', () => {
    const g = new Game(TD_CONFIG);
    g.gold = 100;
    g.placeTower('arrow', 0, 0);
    eq(g.gold, 50);
    assert(!g.placeTower('magic', 1, 0), '錢不夠還蓋成功');
    eq(g.gold, 50, '失敗不應扣錢');
  });

  test('升級：扣錢、等級提升、數值變強、滿級不能再升', () => {
    const g = new Game(TD_CONFIG);
    g.gold = 10000;
    const t = g.placeTower('cannon', 0, 0);
    const before = t.stats.dmg, cost = g.upgradeCost(t), gold = g.gold;
    assert(g.upgradeTower(t));
    eq(t.level, 1); eq(g.gold, gold - cost);
    assert(t.stats.dmg > before, '傷害應提升');
    assert(g.upgradeTower(t));
    eq(t.level, 2);
    assert(!g.upgradeTower(t), '滿級不該能升級');
    eq(g.upgradeCost(t), null);
  });

  test('升級時錢不夠會失敗', () => {
    const g = new Game(TD_CONFIG);
    const t = g.placeTower('arrow', 0, 0);
    g.gold = 0;
    assert(!g.upgradeTower(t)); eq(t.level, 0);
  });

  test('賣塔退回 70% 總花費', () => {
    const g = new Game(TD_CONFIG);
    g.gold = 1000;
    const t = g.placeTower('arrow', 0, 0);
    g.upgradeTower(t);
    const spent = 50 + 45;
    const before = g.gold;
    eq(g.sellTower(t), Math.floor(spent * 0.7));
    eq(g.gold, before + Math.floor(spent * 0.7));
    eq(g.towers.length, 0);
  });

  test('沒有塔時：漏一隻扣一條命，10 隻全漏 → 遊戲結束', () => {
    const g = new Game(TD_CONFIG);
    let leaks = 0, over = 0;
    g.on(ev => { if (ev.type === 'leak') leaks++; if (ev.type === 'gameOver') over++; });
    runWave(g);
    eq(leaks, 10, '漏怪數'); eq(g.lives, 0, '生命'); eq(g.state, 'lost'); eq(over, 1, 'gameOver 事件');
  });

  test('漏 3 隻只扣 3 條命', () => {
    const cfg = clone(TD_CONFIG);
    cfg.LEVELS[0].WAVES = [{ groups: [{ type: 'slime', count: 3, interval: 1 }] }, cfg.LEVELS[0].WAVES[1]];
    const g = new Game(cfg);
    runWave(g);
    eq(g.lives, 7); eq(g.leaked, 3); eq(g.state, 'playing'); assert(!g.waveActive);
  });

  test('擊殺給錢、統計擊殺數、過關有獎金', () => {
    const g = new Game(TD_CONFIG);
    g.gold = 10000;
    for (let i = 0; i < 4; i++) { const s = buildableNearPath(g); g.placeTower('magic', s.c, s.r); }
    const gold0 = g.gold;
    let killGold = 0;
    g.on(ev => { if (ev.type === 'kill') killGold += ev.enemy.reward; });
    runWave(g);
    eq(g.kills, 10, '第一波 10 隻都該被打死');
    eq(g.lives, 10);
    eq(killGold, 10 * TD_CONFIG.ENEMIES.slime.reward);
    const bonus = TD_CONFIG.WAVE_BONUS_BASE + TD_CONFIG.WAVE_BONUS_PER;
    eq(g.gold, gold0 + killGold + bonus, '金錢 = 擊殺獎勵 + 過關獎金');
  });

  test('護甲減傷；法師塔無視護甲', () => {
    const g = new Game(TD_CONFIG);
    const golem = g.spawnEnemy('golem');
    const hp = golem.hp;
    g.damage(golem, 14, false);
    eq(hp - golem.hp, 14 - 6, '一般傷害扣護甲');
    const hp2 = golem.hp;
    g.damage(golem, 2, false);
    eq(+(hp2 - golem.hp).toFixed(2), 0.6, '最低保留 30% 傷害');
    const hp3 = golem.hp;
    g.damage(golem, 55, true);
    eq(hp3 - golem.hp, 55, '無視護甲');
  });

  test('砲塔不會攻擊飛行怪', () => {
    const g = new Game(TD_CONFIG);
    g.gold = 1000;
    const s = buildableNearPath(g);
    const t = g.placeTower('cannon', s.c, s.r);
    const bat = g.spawnEnemy('bat');
    // 把蝙蝠放到砲塔旁
    let best = 0, bd = 1e9;
    for (let d = 0; d < g.path.length; d += 5) {
      const p = g.path.pos(d), dd = Math.hypot(p.x - t.x, p.y - t.y);
      if (dd < bd) { bd = dd; best = d; }
    }
    bat.d = best; g.placeEnemy(bat);
    eq(g.findTarget(t), null, '砲塔鎖定了飛行怪');
    const arrow = g.placeTower('arrow', buildableNearPath(g).c, buildableNearPath(g).r);
    assert(arrow, 'arrow placed');
  });

  test('冰霜塔會讓怪物緩速', () => {
    const g = new Game(TD_CONFIG);
    const e = g.spawnEnemy('slime');
    g.impact({ x: e.x, y: e.y, splash: 30, dmg: 1, slow: 0.4, slowDur: 2, target: e, groundOnly: false, ignoreArmor: false, kind: 'ice' });
    eq(e.slowF, 0.4);
    const d0 = e.d; g.updateEnemy(e, 1);
    const moved = e.d - d0;
    assert(Math.abs(moved - 1.5 * 0.6 * g.T) < 0.01, '緩速後移動距離錯誤：' + moved);
  });

  test('Boss：巨魔半血狂暴、巨龍回血、魔王召喚', () => {
    const g = new Game(TD_CONFIG);
    const ogre = g.spawnEnemy('ogre');
    ogre.hp = ogre.maxHp * 0.4;
    g.updateEnemy(ogre, 0.01);
    assert(ogre.enraged, '巨魔應狂暴');

    const dragon = g.spawnEnemy('dragon');
    dragon.hp = 1000; g.updateEnemy(dragon, 1);
    assert(dragon.hp > 1000, '巨龍應回血');

    const demon = g.spawnEnemy('demon');
    demon.d = 300;
    const n = g.enemies.length;
    for (let i = 0; i < 6 * 60; i++) g.updateEnemy(demon, 1 / 60);
    eq(g.enemies.length, n + 3, '魔王 5 秒後應召喚 3 隻小惡魔');
    assert(g.enemies.slice(-3).every(e => e.type === 'imp'));
  });

  test('Boss 走到終點扣 5 條命，小怪只扣 1 條', () => {
    const g = new Game(TD_CONFIG);
    const boss = g.spawnEnemy('ogre');
    boss.d = g.path.length - 1;
    g.updateEnemy(boss, 0.1);
    eq(g.lives, 5, 'Boss 漏掉');
    const s = g.spawnEnemy('slime');
    s.d = g.path.length - 1;
    g.updateEnemy(s, 0.1);
    eq(g.lives, 4, '小怪漏掉');
  });

  test('兩隻 Boss 都漏掉 → 遊戲結束', () => {
    const g = new Game(TD_CONFIG);
    for (const type of ['ogre', 'dragon']) { const b = g.spawnEnemy(type); b.d = g.path.length - 1; g.updateEnemy(b, 0.1); }
    eq(g.lives, 0); eq(g.state, 'lost');
  });

  test('最終魔王：暗影護盾減傷 85%', () => {
    const g = new Game(TD_CONFIG);
    const demon = g.spawnEnemy('demon');
    demon.d = 300;
    for (let i = 0; i < 8.1 * 60; i++) g.updateEnemy(demon, 1 / 60);
    assert(demon.shieldT > 0, '8 秒後應開護盾');
    const hp = demon.hp;
    g.damage(demon, 100, true);
    eq(+(hp - demon.hp).toFixed(2), 15, '護盾期間只受 15% 傷害');
  });

  test('最終魔王：半血進入第二型態，加速並封印附近的塔', () => {
    const g = new Game(TD_CONFIG);
    g.gold = 10000;
    const demon = g.spawnEnemy('demon');
    demon.d = 600; g.placeEnemy(demon);
    // 在魔王旁邊與遠處各蓋一座塔
    const tiles = [];
    for (let r = 0; r < g.cfg.ROWS; r++) for (let c = 0; c < g.cfg.COLS; c++) if (g.canPlace(c, r)) tiles.push({ c, r, d: Math.hypot((c + .5) * g.T - demon.x, (r + .5) * g.T - demon.y) });
    tiles.sort((a, b) => a.d - b.d);
    const near = g.placeTower('arrow', tiles[0].c, tiles[0].r);
    const far = g.placeTower('arrow', tiles.at(-1).c, tiles.at(-1).r);
    demon.hp = demon.maxHp * 0.49;
    const d0 = demon.d;
    g.updateEnemy(demon, 0.1);
    assert(demon.phase2, '應進入第二型態');
    assert(demon.d - d0 > demon.def.speed * g.T * 0.1 * 1.4, '第二型態應加速');
    for (let i = 0; i < 2 * 60; i++) g.updateEnemy(demon, 1 / 60);
    assert(near.stunT > 0, '附近的塔應被封印');
    eq(far.stunT, 0, '遠處的塔不應被封印');
    const cd = near.cd; g.updateTower(near, 0.1);
    eq(g.projectiles.length, 0, '被封印的塔不能攻擊');
  });

  test('每一關都是 15 波，Boss 出現在第 5、10、15 波', () => {
    TD_CONFIG.LEVELS.forEach(lv => {
      eq(lv.WAVES.length, 15, lv.name + ' 波數');
      const bossWaves = [];
      lv.WAVES.forEach((w, i) => { if (w.groups.some(x => TD_CONFIG.ENEMIES[x.type].boss)) bossWaves.push(i + 1); });
      assert([5, 10, 15].every(n => bossWaves.includes(n)), lv.name + ' boss 波次：' + bossWaves);
    });
  });

  test('最終魔王血量 15000', () => { eq(TD_CONFIG.ENEMIES.demon.hp, 15000); });

  test('波次進行中不能再開下一波；全部打完 → 勝利', () => {
    const cfg = clone(TD_CONFIG);
    cfg.LEVELS[0].WAVES = [{ groups: [{ type: 'slime', count: 1, interval: 1 }] }];
    const g = new Game(cfg);
    g.gold = 1000;
    const s = buildableNearPath(g); g.placeTower('magic', s.c, s.r);
    assert(g.startWave()); assert(!g.startWave(), '進行中不應能開新波');
    while (g.waveActive) g.update(1 / 60);
    eq(g.state, 'won');
    assert(!g.startWave(), '結束後不能再開');
  });

  test('重新開始會重置所有數值', () => {
    const g = new Game(TD_CONFIG);
    runWave(g);
    g.reset();
    eq(g.lives, 10); eq(g.kills, 0); eq(g.waveIndex, 0); eq(g.towers.length, 0); eq(g.enemies.length, 0);
  });

  /* ---------------- 第二關 ---------------- */
  const L2 = 1;
  test('第二關：地形設定正確（符文、加速、障礙都不在不該在的地方）', () => {
    const g = new Game(TD_CONFIG, L2);
    eq(g.paths.length, 2, '路線數');
    for (const k of g.runes) assert(g.isBuildable(...k.split(',').map(Number)), '符文地應可建造：' + k);
    for (const k of g.haste) assert(g.pathTiles.has(k), '加速格應在路上：' + k);
    for (const k of g.blocked) assert(!g.pathTiles.has(k), '障礙不應擋路：' + k);
    // 兩條路的終點相同（城堡）
    const e0 = g.paths[0].pts.at(-1), e1 = g.paths[1].pts.at(-1);
    assert(e0.x === e1.x && e0.y === e1.y, '終點不同');
    eq(g.gold, TD_CONFIG.LEVELS[L2].START_GOLD, '起始金錢');
  });

  test('第二關：沒指定路線的怪物會輪流走兩條路', () => {
    const g = new Game(TD_CONFIG, L2);
    g.startWave();
    for (let i = 0; i < 60 * 3; i++) g.update(1 / 60);
    const used = new Set(g.enemies.map(e => e.pathIdx));
    assert(used.has(0) && used.has(1), '只用了路線 ' + [...used]);
  });

  test('第二關：指定路線的 Boss 走指定的路', () => {
    const g = new Game(TD_CONFIG, L2);
    const b = g.spawnEnemy('demon', 0, 1, 1);
    eq(b.pathIdx, 1); assert(b.path === g.paths[1]);
    eq(b.maxHp, Math.round(15000 * TD_CONFIG.LEVELS[L2].BOSS_HP_MULT), 'Boss 血量倍率');
  });

  test('第二關：熔岩路段讓怪物加速 60%', () => {
    const g = new Game(TD_CONFIG, L2);
    const e = g.spawnEnemy('slime', 0, 1, 0);
    // 找到路線 0 上的加速格
    let d = 0;
    while (!g.haste.has(Math.floor(g.paths[0].pos(d).x / g.T) + ',' + Math.floor(g.paths[0].pos(d).y / g.T))) d += 2;
    e.d = d + 4; g.placeEnemy(e);
    const d0 = e.d; g.updateEnemy(e, 0.05);
    assert(Math.abs((e.d - d0) - 1.5 * 1.6 * g.T * 0.05) < 0.01, '加速後距離：' + (e.d - d0));
    assert(e.hasted);
  });

  test('第二關：符文地上的塔傷害 +30%、射程 +0.5，升級後仍保留', () => {
    const g = new Game(TD_CONFIG, L2);
    g.gold = 10000;
    const [rc, rr] = TD_CONFIG.LEVELS[L2].RUNES[0];
    const t = g.placeTower('arrow', rc, rr);
    assert(t.rune);
    eq(t.stats.dmg, Math.round(14 * 1.3)); eq(t.stats.range, 3.5);
    g.upgradeTower(t);
    eq(t.stats.dmg, Math.round(24 * 1.3)); eq(t.stats.range, 3.8);
    const s = buildableNearPath(g); const n = g.placeTower('arrow', s.c, s.r);
    if (!n.rune) eq(n.stats.dmg, 14, '一般地不加成');
  });

  test('第二關：隕石先警告，落地後封印範圍內的塔', () => {
    const g = new Game(TD_CONFIG, L2);
    g.gold = 10000;
    g.rand = () => 0;
    const s = buildableNearPath(g); const t = g.placeTower('magic', s.c, s.r);
    g.waveIndex = 4; g.startWave();
    const hz = TD_CONFIG.LEVELS[L2].HAZARD;
    let warned = 0, hit = 0;
    g.on(ev => { if (ev.type === 'hazardWarn') warned++; if (ev.type === 'meteor') hit += ev.hit; });
    const interval = Math.max(hz.minInterval, hz.interval - (g.waveIndex - 1) * 0.5);
    for (let i = 0; i < 60 * (interval + 0.1); i++) g.update(1 / 60);
    eq(warned, 1, '應出現警告'); eq(g.hazards.length, 1); eq(t.stunT, 0, '警告期間還沒封印');
    for (let i = 0; i < 60 * (hz.warn + 0.1); i++) g.update(1 / 60);
    assert(hit >= 1, '隕石應命中塔'); assert(t.stunT > 0, '塔應被封印');
  });

  test('第一關沒有隕石', () => {
    const g = new Game(TD_CONFIG, 0);
    g.gold = 10000;
    const s = buildableNearPath(g); g.placeTower('magic', s.c, s.r);
    g.waveIndex = 8; g.startWave();
    for (let i = 0; i < 60 * 30; i++) g.update(1 / 60);
    eq(g.hazards.length, 0);
  });

  test('火蜥蜴不受緩速影響', () => {
    const g = new Game(TD_CONFIG, L2);
    const e = g.spawnEnemy('salamander');
    g.impact({ x: e.x, y: e.y, splash: 30, dmg: 1, slow: 0.5, slowDur: 2, target: e, groundOnly: false, ignoreArmor: false, kind: 'ice' });
    eq(e.slowF, 0);
  });

  test('切換關卡會重置狀態', () => {
    const g = new Game(TD_CONFIG, 0);
    runWave(g);
    g.loadLevel(L2);
    eq(g.levelIndex, 1); eq(g.lives, 10); eq(g.waveIndex, 0); eq(g.paths.length, 2);
    assert(g.hasNextLevel === false);
  });

  /* ---------------- 平衡模擬：簡單 AI 自動玩 ---------------- */
  function seeded(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }
  function simulate(order, levelIdx) {
    const g = new Game(TD_CONFIG, levelIdx);
    g.rand = seeded(42);
    const log = [];
    let i = 0;
    const spend = () => {
      for (let guard = 0; guard < 50; guard++) {
        const type = order[i % order.length];
        const def = TD_CONFIG.TOWERS[type];
        if (g.gold >= def.cost && g.towers.length < 6 + g.waveIndex * 2) {
          const s = buildableNearPath(g);
          if (s && g.placeTower(type, s.c, s.r)) { i++; continue; }
        }
        // 否則升級最便宜的塔
        const up = g.towers.filter(t => g.upgradeCost(t) != null).sort((a, b) => g.upgradeCost(a) - g.upgradeCost(b))[0];
        if (up && g.gold >= g.upgradeCost(up) && g.towers.length >= 4) { g.upgradeTower(up); continue; }
        break;
      }
    };
    while (!g.isOver && g.waveIndex < g.totalWaves) {
      spend();
      const livesBefore = g.lives;
      g.startWave();
      let t = 0;
      while (g.waveActive && !g.isOver) {
        g.update(1 / 30); t += 1 / 30;
        if (Math.floor(t * 30) % 30 === 0) spend();
      }
      log.push({ wave: g.waveIndex, lost: livesBefore - g.lives, lives: g.lives, gold: g.gold, kills: g.kills, towers: g.towers.length, sec: Math.round(t) });
    }
    return { g, log };
  }

  const strategies = {
    '均衡配置': ['arrow', 'arrow', 'cannon', 'ice', 'magic', 'arrow', 'cannon', 'magic'],
    '只蓋箭塔': ['arrow'],
    '法師為主': ['arrow', 'arrow', 'magic', 'ice', 'magic', 'magic']
  };
  const sims = {};
  let html = '';
  TD_CONFIG.LEVELS.forEach((lv, li) => {
    html += `<h2>第 ${li + 1} 關：${lv.name}</h2>`;
    for (const [name, order] of Object.entries(strategies)) {
      const { g, log } = simulate(order, li);
      sims[`L${li + 1} ${name}`] = { state: g.state, lives: g.lives, kills: g.kills, waves: g.waveIndex, log };
      html += `<h3>${name}：<span class="${g.state === 'won' ? 'pass' : 'fail'}">${g.state === 'won' ? '勝利' : '失敗'}</span>
        （剩 ${g.lives} 命，擊殺 ${g.kills}，到第 ${g.waveIndex} 波）</h3>
        <table><tr><th>波</th><th>損失生命</th><th>剩餘生命</th><th>金錢</th><th>擊殺</th><th>塔數</th><th>秒</th></tr>
        ${log.map(l => `<tr><td>${l.wave}</td><td>${l.lost}</td><td>${l.lives}</td><td>${l.gold}</td><td>${l.kills}</td><td>${l.towers}</td><td>${l.sec}</td></tr>`).join('')}</table>`;
    }
  });
  document.getElementById('sim').innerHTML = html;

  test('平衡：第一關均衡配置的 AI 至少撐過第 10 波（不會太難）', () => {
    const s = sims['L1 均衡配置'];
    assert(s.state === 'won' || s.waves > 10, '只撐到第 ' + s.waves + ' 波');
  });
  test('平衡：第二關 AI 至少撐過第 8 波（不會太難）', () => {
    const best = Math.max(...Object.entries(sims).filter(([k]) => k.startsWith('L2')).map(([, s]) => s.state === 'won' ? 16 : s.waves));
    assert(best > 8, '最好只撐到第 ' + best + ' 波');
  });
  test('平衡：遊戲有難度（簡單 AI 都無法無傷通關）', () => {
    assert(Object.values(sims).every(s => s.state !== 'won' || s.lives < 10), '太簡單了，有策略無傷通關');
  });

  /* ---------------- 輸出 ---------------- */
  const pass = results.filter(r => r.ok).length;
  document.getElementById('summary').innerHTML =
    `<b class="${pass === results.length ? 'pass' : 'fail'}">${pass} / ${results.length} 通過</b>`;
  document.getElementById('results').innerHTML = results.map(r =>
    `<li class="${r.ok ? 'pass' : 'fail'}">${r.ok ? '✔' : '✘'} ${r.name}${r.ok ? '' : ' — ' + r.err}</li>`).join('');
  window.TEST_RESULTS = { pass, total: results.length, results, sims };
})();
