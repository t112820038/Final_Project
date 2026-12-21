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
    eq(g.lives, 10, '生命'); eq(g.gold, g.opt('START_GOLD'), '金錢'); eq(g.kills, 0, '擊殺');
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

  test('物理 / 魔法傷害：護甲、物防、魔防', () => {
    const g = new Game(TD_CONFIG);
    const k = g.spawnEnemy('knight'), a = g.spawnEnemy('arcane');
    let hp = k.hp; g.damage(k, 100, 'phys'); eq(+(hp - k.hp).toFixed(2), +((100 - k.armor) * (1 - k.pres)).toFixed(2), '騎士：扣護甲再乘 (1-物防)');
    hp = k.hp; g.damage(k, 100, 'magic'); eq(hp - k.hp, 100, '騎士不擋魔法');
    hp = a.hp; g.damage(a, 100, 'magic'); eq(+(hp - a.hp).toFixed(2), +(100 * (1 - a.mres)).toFixed(2), '秘法魔像擋魔法');
    hp = a.hp; g.damage(a, 100, 'phys'); eq(hp - a.hp, 100, '秘法魔像不擋物理');
    // 法師塔是魔法傷害，箭塔是物理
    eq(new TDEngine.Tower(1, 'magic', TD_CONFIG.TOWERS.magic, 0, 0, 40).dmgType, 'magic');
    eq(new TDEngine.Tower(1, 'arrow', TD_CONFIG.TOWERS.arrow, 0, 0, 40).dmgType, 'phys');
  });

  test('轉職：三級後才可轉職，二選一，改變傷害類型與數值', () => {
    const g = new Game(TD_CONFIG);
    g.gold = 100000;
    const s = buildableNearPath(g);
    const t = g.placeTower('magic', s.c, s.r);
    assert(!g.promoteTower(t, 0), '一級不能轉職');
    g.upgradeTower(t); g.upgradeTower(t);
    assert(t.canPromote); eq(g.upgradeCost(t), null);
    const gold = g.gold, spent = t.spent, br = TD_CONFIG.TOWERS.magic.branches[0];
    assert(g.promoteTower(t, 0));
    eq(t.branch, 0); eq(t.dmgType, 'phys'); eq(t.stats.dmg, br.dmg); eq(g.gold, gold - br.cost); eq(t.spent, spent + br.cost);
    assert(!g.promoteTower(t, 1), '不能再轉第二次');
    assert(!t.canPromote);
    const t2 = g.placeTower('magic', buildableNearPath(g).c, buildableNearPath(g).r);
    g.upgradeTower(t2); g.upgradeTower(t2); g.promoteTower(t2, 1);
    eq(t2.dmgType, 'magic'); eq(t2.name, '大法師');
    for (const [type, def] of Object.entries(TD_CONFIG.TOWERS)) {
      eq(def.branches.length, 2, type + ' 要有兩條轉職路線');
      assert(def.branches.some(b => b.dmgType === 'phys') && def.branches.some(b => b.dmgType === 'magic'), type + ' 要有物理與魔法路線');
    }
  });

  test('轉職特效：連鎖閃電、多重射擊、燃燒、破甲、暴風雪', () => {
    const g = new Game(TD_CONFIG);
    g.gold = 100000;
    const mk = (type, br) => {
      const s = buildableNearPath(g), t = g.placeTower(type, s.c, s.r);
      g.upgradeTower(t); g.upgradeTower(t); g.promoteTower(t, br); return t;
    };
    const near = t => {   // 在塔附近排一串怪
      let best = 0, bd = 1e9;
      for (let d = 0; d < g.path.length; d += 5) { const p = g.path.pos(d), dd = Math.hypot(p.x - t.x, p.y - t.y); if (dd < bd) { bd = dd; best = d; } }
      return [0, 12, 24, 36, 48].map(o => { const e = g.spawnEnemy('golem'); e.d = best + o; g.placeEnemy(e); e.maxHp = e.hp = 1e6; return e; });
    };
    const arch = mk('magic', 1);
    let es = near(arch);
    g.fire(arch, es[0]);
    eq(es.filter(e => e.hp < 1e6).length, 5, '連鎖閃電打到 5 隻');
    g.towers = []; g.enemies = [];
    const xb = mk('arrow', 1); es = near(xb);
    g.fire(xb, es[0]); eq(g.projectiles.length, 3, '秘法弩 3 發'); g.projectiles = [];
    g.towers = []; g.enemies = [];
    const fire = mk('cannon', 1); es = near(fire);
    g.hitWith(fire, es[0], 10); assert(es[0].burnT > 0, '燃燒');
    const hp = es[0].hp; g.updateEnemy(es[0], 1); assert(hp - es[0].hp > 30, '燃燒每秒扣血');
    const siege = mk('cannon', 0);
    g.hitWith(siege, es[1], 10); assert(es[1].shredT > 0);
    eq(+g.resist(es[1], 100, 'phys').toFixed(2), 100 - Math.max(0, 6 - 5), '破甲後護甲降低');
    g.towers = []; g.enemies = [];
    const bl = mk('ice', 1); es = near(bl);
    g.fire(bl, es[0]);
    assert(es.filter(e => e.slowF > 0).length >= 3, '暴風雪範圍緩速');
  });

  test('護甲減傷；真實傷害不扣', () => {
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
    assert(g.hasNextLevel === true);
    g.loadLevel(2);
    assert(g.hasNextLevel === false, '第三關是最後一關');
  });

  /* ---------------- 第三關 ---------------- */
  const L3 = 2;
  test('第三關：地形設定正確', () => {
    const g = new Game(TD_CONFIG, L3);
    eq(g.paths.length, 3);
    for (const k of g.runes) assert(g.isBuildable(...k.split(',').map(Number)), '符文地應可建造：' + k);
    for (const k of g.blocked) assert(!g.pathTiles.has(k), '墓碑不應擋路：' + k);
    for (const k of g.fog) assert(!g.pathTiles.has(k), '迷霧不含路面');
    const ends = g.paths.map(p => p.pts.at(-1).x + ',' + p.pts.at(-1).y);
    eq(new Set(ends).size, 1, '終點都在城堡');
    eq(TD_CONFIG.LEVELS[L3].ROUTES.length, 15, '每波都有閘門設定');
  });

  test('第三關：閘門每波切換，怪物只走開放的路線', () => {
    const g = new Game(TD_CONFIG, L3);
    const seen = [];
    for (let w = 0; w < 4; w++) {
      g.startWave();
      const used = new Set();
      while (g.waveActive && !g.isOver) { g.update(1 / 30); g.enemies.forEach(e => used.add(e.pathIdx)); g.lives = 10; }
      seen.push([...used].sort().join(','));
      eq([...used].sort().join(','), TD_CONFIG.LEVELS[L3].ROUTES[w].slice().sort().join(','), `第 ${w + 1} 波路線`);
    }
  });

  test('第三關：迷霧裡的塔射程 -25%', () => {
    const g = new Game(TD_CONFIG, L3);
    g.gold = 10000;
    const [c, r] = [...g.fog][0].split(',').map(Number);
    const t = g.placeTower('arrow', c, r);
    assert(t.fog); eq(t.stats.range, 2.25);
  });

  test('怨靈：靈體狀態打不到、不受傷害', () => {
    const g = new Game(TD_CONFIG, L3);
    const e = g.spawnEnemy('ghost');
    e.abilityT = 2.6; g.updateEnemy(e, 0.01);
    assert(e.ethereal, '應為靈體');
    const hp = e.hp; g.damage(e, 50, true); eq(e.hp, hp, '靈體不受傷');
    e.abilityT = 0; g.updateEnemy(e, 0.01);
    assert(!e.ethereal); g.damage(e, 10, true); eq(e.hp, hp - 10);
  });

  test('骷髏兵：第一次倒下會復活，第二次才給錢與擊殺數', () => {
    const g = new Game(TD_CONFIG, L3);
    const e = g.spawnEnemy('skeleton');
    const gold = g.gold;
    g.damage(e, 9999, true);
    assert(e.alive, '應該復活'); eq(e.hp, Math.round(e.maxHp * 0.5)); eq(g.kills, 0); eq(g.gold, gold);
    const d0 = e.d; g.updateEnemy(e, 0.5); eq(e.d, d0, '復活中不會移動');
    g.damage(e, 9999, true); assert(e.alive, '復活中打不到');
    g.updateEnemy(e, 1);
    g.damage(e, 9999, true);
    assert(!e.alive); eq(g.kills, 1); eq(g.gold, gold + e.reward);
  });

  test('巫妖王：召喚骷髏、冰霜新星凍結塔、半血命匣無敵', () => {
    const g = new Game(TD_CONFIG, L3);
    g.gold = 10000;
    const lich = g.spawnEnemy('lich', 0, 1, 1);
    lich.d = 500; g.placeEnemy(lich);
    const n0 = g.enemies.length;
    for (let i = 0; i < 5.9 * 60; i++) g.updateEnemy(lich, 1 / 60);
    // 在巫妖王旁邊蓋一座塔，等冰霜新星
    let best = null;
    for (let r = 0; r < g.cfg.ROWS; r++) for (let c = 0; c < g.cfg.COLS; c++) if (g.canPlace(c, r)) {
      const d = Math.hypot((c + .5) * g.T - lich.x, (r + .5) * g.T - lich.y);
      if (!best || d < best.d) best = { c, r, d };
    }
    const t = g.placeTower('arrow', best.c, best.r);
    for (let i = 0; i < 0.3 * 60; i++) g.updateEnemy(lich, 1 / 60);
    eq(g.enemies.length, n0 + 3, '6 秒召喚 3 隻骷髏');
    assert(t.stunT > 0 && t.frozen, '冰霜新星應凍結附近的塔');
    lich.hp = lich.maxHp * 0.45;
    g.updateEnemy(lich, 0.01);
    assert(lich.phylT > 0 && lich.untouchable, '命匣應無敵');
    const hp = lich.hp; g.damage(lich, 1000, true); assert(lich.hp >= hp, '無敵中不受傷');
    for (let i = 0; i < 4.1 * 60; i++) g.updateEnemy(lich, 1 / 60);
    assert(!lich.untouchable, '命匣結束'); assert(lich.hp > hp, '命匣期間回血');
  });

  test('第三關：血月先警告，之後怪物加速', () => {
    const g = new Game(TD_CONFIG, L3);
    const hz = TD_CONFIG.LEVELS[L3].HAZARD;
    g.waveIndex = 5; g.startWave();
    let warn = 0, on = 0;
    g.on(ev => { if (ev.type === 'bloodmoonWarn') warn++; if (ev.type === 'bloodmoon') on++; });
    const interval = Math.max(hz.minInterval, hz.interval - (g.waveIndex - 1) * 0.7);
    for (let i = 0; i < 60 * (interval + 0.1); i++) { g.update(1 / 60); g.lives = 10; }
    eq(warn, 1); eq(on, 0);
    for (let i = 0; i < 60 * (hz.warn + 0.1); i++) { g.update(1 / 60); g.lives = 10; }
    eq(on, 1); assert(g.bloodT > 0);
    const e = g.spawnEnemy('slime', 100, 1, 2); const d0 = e.d; g.updateEnemy(e, 0.1);
    assert(Math.abs((e.d - d0) - 1.5 * hz.speed * g.T * 0.1) < 0.01, '血月加速');
  });

  /* ---------------- 存檔 / 讀檔 ---------------- */
  test('存檔：戰鬥中存檔再讀檔，之後的戰局完全一致', () => {
    for (const li of [0, 1, 2]) {
      const A = new Game(TD_CONFIG, li);
      A.rand = seeded(5);
      A.gold = 5000;
      let n = 0;
      for (let r = 0; r < A.cfg.ROWS && n < 8; r++) for (let c = 0; c < A.cfg.COLS && n < 8; c++) {
        if (!A.canPlace(c, r)) continue;
        const near = A.paths.some(p => p.tiles.has((c + 1) + ',' + r) || p.tiles.has(c + ',' + (r + 1)));
        if (!near) continue;
        const t = A.placeTower(['arrow', 'cannon', 'ice', 'magic'][n % 4], c, r);
        A.upgradeTower(t); A.upgradeTower(t); A.promoteTower(t, n % 2); n++;
      }
      A.waveIndex = 9; A.startWave();                 // 第 10 波（有 Boss）
      for (let i = 0; i < 60 * 20; i++) A.update(1 / 60);
      assert(A.waveActive && A.enemies.length > 0, '應該在戰鬥中');
      const json = JSON.stringify(A.serialize());
      const B = new Game(TD_CONFIG, 0).restore(JSON.parse(json));
      eq(B.levelIndex, li); eq(B.gold, A.gold); eq(B.lives, A.lives); eq(B.kills, A.kills); eq(B.waveIndex, A.waveIndex);
      eq(B.towers.length, A.towers.length); eq(B.enemies.length, A.enemies.length);
      eq(B.towers.map(t => t.name + t.stats.dmg + t.rune + t.fog).join(), A.towers.map(t => t.name + t.stats.dmg + t.rune + t.fog).join(), '塔與轉職');
      // 子彈不存檔 → A 也清掉子彈，然後兩邊用同樣的亂數繼續跑
      A.projectiles = [];
      A.rand = seeded(77); B.rand = seeded(77);
      for (let i = 0; i < 60 * 40; i++) { A.update(1 / 60); B.update(1 / 60); }
      const sig = g => [g.gold, g.lives, g.kills, g.waveIndex, g.waveActive, g.state, g.enemies.length,
        Math.round(g.enemies.reduce((s, e) => s + e.hp + e.d, 0))].join('|');
      eq(sig(B), sig(A), `第 ${li + 1} 關讀檔後戰局不同`);
    }
  });

  test('存檔：讀檔後 Boss 技能狀態、燃燒來源都保留', () => {
    const g = new Game(TD_CONFIG, 2);
    g.gold = 9999; g.waveIndex = 14; g.startWave();
    const lich = g.spawnEnemy('lich', 300, 1, 1);
    lich.hp = lich.maxHp * 0.4; lich.phase2 = true; lich.phylT = 2; lich.ethereal = true;
    const t = g.placeTower('cannon', [...g.fog][0].split(',')[0] | 0, [...g.fog][0].split(',')[1] | 0);
    g.upgradeTower(t); g.upgradeTower(t); g.promoteTower(t, 1);
    const sk = g.spawnEnemy('skeleton', 100); sk.revived = true; sk.burnT = 2; sk.burnDps = 35; sk.burnTower = t;
    g.bloodT = 3;
    const B = new Game(TD_CONFIG, 0).restore(JSON.parse(JSON.stringify(g.serialize())));
    const L = B.enemies.find(e => e.type === 'lich'), S = B.enemies.find(e => e.type === 'skeleton');
    assert(L.phase2 && L.phylT === 2 && L.untouchable, 'Boss 狀態');
    eq(Math.round(L.hp), Math.round(lich.hp)); eq(L.maxHp, lich.maxHp);
    assert(S.revived && S.burnTower === B.towers[0], '燃燒來源');
    assert(B.towers[0].fog && B.towers[0].name === '烈焰砲'); eq(B.bloodT, 3);
  });

  test('存檔：壞掉的存檔會被拒絕', () => {
    const g = new Game(TD_CONFIG, 0);
    let threw = false;
    try { g.restore({ version: 99 }); } catch (e) { threw = true; }
    assert(threw);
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
        // 否則升級（或轉職）最便宜的塔；轉職輪流選物理 / 魔法路線
        const costOf = t => t.canPromote ? t.def.branches[t.id % 2].cost : g.upgradeCost(t);
        const up = g.towers.filter(t => costOf(t) != null).sort((a, b) => costOf(a) - costOf(b))[0];
        if (up && g.gold >= costOf(up) && g.towers.length >= 4) {
          if (up.canPromote) g.promoteTower(up, up.id % 2); else g.upgradeTower(up);
          continue;
        }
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

  /* 強力 AI：把塔蓋在覆蓋最多路面的位置（符文地加分、迷霧扣分），
   * 轉職時兩條路線混搭，用來確認「會玩的玩家」打得過 */
  function simulateStrong(order, levelIdx, seed, maxTowers, branchPick) {
    const cap = maxTowers || (w => 3 + Math.floor(w * 0.7));
    const g = new Game(TD_CONFIG, levelIdx);
    g.rand = seeded(seed || 7);
    const samples = [];
    for (const p of g.paths) for (let d = 0; d < p.length; d += 10) samples.push(p.pos(d));
    const spots = [];
    for (let r = 0; r < g.cfg.ROWS; r++) for (let c = 0; c < g.cfg.COLS; c++) {
      if (!g.isBuildable(c, r)) continue;
      const k = c + ',' + r, R = 3.3 * (g.fog.has(k) ? 0.75 : 1) * g.T;
      let n = 0;
      for (const q of samples) if (Math.hypot(q.x - (c + .5) * g.T, q.y - (r + .5) * g.T) <= R) n++;
      spots.push({ c, r, score: n * (g.runes.has(k) ? 1.3 : 1) });
    }
    spots.sort((a, b) => b.score - a.score);
    const log = [];
    let i = 0;
    const pick = branchPick || (t => t.id % 2);
    const spend = () => {
      for (let guard = 0; guard < 60; guard++) {
        const type = order[i % order.length], def = TD_CONFIG.TOWERS[type];
        const costOf = t => t.canPromote ? t.def.branches[pick(t)].cost : g.upgradeCost(t);
        const up = g.towers.filter(t => costOf(t) != null).sort((a, b) => (b.type === 'magic') - (a.type === 'magic') || costOf(a) - costOf(b))[0];
        const wantBuild = g.towers.length < cap(g.waveIndex);
        if (wantBuild && g.gold >= def.cost) {
          const s = spots.find(s => g.canPlace(s.c, s.r));
          if (s && g.placeTower(type, s.c, s.r)) { i++; continue; }
        }
        if (up && g.gold >= costOf(up) && !wantBuild) {
          if (up.canPromote) g.promoteTower(up, pick(up)); else g.upgradeTower(up);
          continue;
        }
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
        if (Math.floor(t * 30) % 15 === 0) spend();
      }
      log.push({ wave: g.waveIndex, lost: livesBefore - g.lives, lives: g.lives, gold: g.gold, kills: g.kills, towers: g.towers.length, sec: Math.round(t) });
    }
    return { g, log };
  }
  window.simulateStrong = simulateStrong;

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

  // 強力 AI：每關跑 4 種配置
  const strongOrders = {
    '混搭': ['arrow', 'ice', 'magic', 'cannon', 'magic', 'arrow', 'magic'],
    '法師冰霜': ['arrow', 'ice', 'magic', 'magic', 'ice', 'magic'],
    '大量塔': ['arrow', 'arrow', 'cannon', 'ice', 'magic', 'arrow'],
    '物理為主': ['arrow', 'cannon', 'arrow', 'ice', 'arrow', 'cannon']
  };
  const strong = {};
  html = '<h2>強力 AI（挑好位置、會轉職）</h2><table><tr><th>關卡</th><th>配置</th><th>結果</th><th>剩餘生命</th><th>到第幾波</th><th>每波損失</th></tr>';
  TD_CONFIG.LEVELS.forEach((lv, li) => {
    for (const [name, order] of Object.entries(strongOrders)) {
      const { g, log } = simulateStrong(order, li, 7);
      strong[`L${li + 1} ${name}`] = { state: g.state, lives: g.lives, waves: g.waveIndex };
      html += `<tr><td>${li + 1}</td><td>${name}</td><td class="${g.state === 'won' ? 'pass' : 'fail'}">${g.state === 'won' ? '勝利' : '失敗'}</td><td>${g.lives}</td><td>${g.waveIndex}</td><td>${log.map(l => l.lost).join(' ')}</td></tr>`;
    }
  });
  document.getElementById('sim').innerHTML += html + '</table>';

  TD_CONFIG.LEVELS.forEach((lv, li) => {
    test(`平衡：第 ${li + 1} 關打得過（至少一種強力 AI 配置能通關）`, () => {
      const wins = Object.entries(strong).filter(([k, s]) => k.startsWith('L' + (li + 1)) && s.state === 'won');
      assert(wins.length >= 1, '沒有任何配置能通關');
    });
    test(`平衡：第 ${li + 1} 關有難度（強力 AI 也大多失敗）`, () => {
      const list = Object.entries(strong).filter(([k]) => k.startsWith('L' + (li + 1)));
      assert(list.filter(([, s]) => s.state === 'won').length <= 2, '太多配置能通關');
    });
  });
  test('平衡：沒有任何配置能無傷通關', () => {
    assert([...Object.values(sims), ...Object.values(strong)].every(s => s.state !== 'won' || s.lives < 10), '有配置無傷通關');
  });

  /* ---------------- 輸出 ---------------- */
  const pass = results.filter(r => r.ok).length;
  document.getElementById('summary').innerHTML =
    `<b class="${pass === results.length ? 'pass' : 'fail'}">${pass} / ${results.length} 通過</b>`;
  document.getElementById('results').innerHTML = results.map(r =>
    `<li class="${r.ok ? 'pass' : 'fail'}">${r.ok ? '✔' : '✘'} ${r.name}${r.ok ? '' : ' — ' + r.err}</li>`).join('');
  window.TEST_RESULTS = { pass, total: results.length, results, sims };
})();
