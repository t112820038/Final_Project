/* =========================================================
 * 遊戲核心邏輯（不碰 DOM，可單獨測試）
 * ========================================================= */
var TDEngine = (function () {
  'use strict';

  function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }

  /* ---------- 路徑 ---------- */
  class Path {
    constructor(points, tile) {
      this.pts = points.map(([c, r]) => ({ x: (c + 0.5) * tile, y: (r + 0.5) * tile }));
      this.segs = [];
      let acc = 0;
      for (let i = 0; i < this.pts.length - 1; i++) {
        const a = this.pts[i], b = this.pts[i + 1];
        const len = dist(a.x, a.y, b.x, b.y);
        this.segs.push({ a, b, len, start: acc });
        acc += len;
      }
      this.length = acc;
      // 路徑經過的格子
      this.tiles = new Set();
      for (let i = 0; i < points.length - 1; i++) {
        let [c0, r0] = points[i];
        const [c1, r1] = points[i + 1];
        const dc = Math.sign(c1 - c0), dr = Math.sign(r1 - r0);
        for (;;) {
          this.tiles.add(c0 + ',' + r0);
          if (c0 === c1 && r0 === r1) break;
          c0 += dc; r0 += dr;
        }
      }
    }
    pos(d) {
      d = Math.max(0, Math.min(d, this.length));
      for (const s of this.segs) {
        if (d <= s.start + s.len) {
          const k = s.len ? (d - s.start) / s.len : 0;
          return { x: s.a.x + (s.b.x - s.a.x) * k, y: s.a.y + (s.b.y - s.a.y) * k, dx: Math.sign(s.b.x - s.a.x) };
        }
      }
      const last = this.pts[this.pts.length - 1];
      return { x: last.x, y: last.y, dx: 1 };
    }
  }

  /* ---------- 怪物 ---------- */
  class Enemy {
    constructor(id, type, def, hpMult, path, pathIdx) {
      this.id = id; this.type = type; this.def = def;
      this.path = path; this.pathIdx = pathIdx || 0;
      this.maxHp = Math.round(def.hp * hpMult);
      this.hp = this.maxHp;
      this.armor = def.armor || 0;
      this.reward = def.reward;
      this.d = 0; this.x = 0; this.y = 0; this.dir = 1;
      this.slowF = 0; this.slowT = 0; this.hitT = 0;
      this.abilityT = 0; this.enraged = false;
      this.phase2 = false; this.shieldT = 0; this.shieldCd = 8; this.silenceCd = 2;
      this.alive = true;
    }
    get remaining() { return this.path.length - this.d; }
  }

  /* ---------- 防禦塔 ---------- */
  class Tower {
    constructor(id, type, def, c, r, tile) {
      this.id = id; this.type = type; this.def = def;
      this.c = c; this.r = r;
      this.x = (c + 0.5) * tile; this.y = (r + 0.5) * tile;
      this.level = 0; this.cd = 0; this.flash = 0; this.angle = 0; this.stunT = 0;
      this.spent = def.cost; this.kills = 0; this.damage = 0;
      this.rune = false; this._stats = null; this._statsLv = -1;
    }
    // 符文地：傷害 +30%、射程 +0.5
    get stats() {
      if (this._statsLv !== this.level) {
        const b = this.def.levels[this.level];
        this._stats = this.rune ? Object.assign({}, b, { dmg: Math.round(b.dmg * 1.3), range: +(b.range + 0.5).toFixed(2) }) : b;
        this._statsLv = this.level;
      }
      return this._stats;
    }
    get maxLevel() { return this.def.levels.length - 1; }
  }

  /* ---------- 遊戲 ---------- */
  class Game {
    constructor(cfg, levelIndex) {
      this.cfg = cfg;
      this.T = cfg.TILE;
      this.listeners = [];
      this.rand = Math.random;      // 測試時可替換
      this.loadLevel(levelIndex || 0);
    }

    /* 讀取關卡：路線、地形、波次 */
    loadLevel(i) {
      const cfg = this.cfg;
      this.levelIndex = i;
      this.lv = cfg.LEVELS[i];
      const keys = s => new Set((s || []).map(([c, r]) => c + ',' + r));
      this.paths = this.lv.PATHS.map(p => new Path(p, cfg.TILE));
      this.path = this.paths[0];
      this.pathTiles = new Set();
      for (const p of this.paths) for (const k of p.tiles) this.pathTiles.add(k);
      this.blocked = keys(this.lv.BLOCKED);
      this.runes = keys(this.lv.RUNES);
      this.haste = keys(this.lv.HASTE);
      this.reset();
    }

    opt(key) { return this.lv[key] != null ? this.lv[key] : this.cfg[key]; }
    get waves() { return this.lv.WAVES; }
    get hasNextLevel() { return this.levelIndex + 1 < this.cfg.LEVELS.length; }

    reset() {
      const cfg = this.cfg;
      this.gold = this.opt('START_GOLD');
      this.lives = cfg.START_LIVES;
      this.kills = 0;
      this.leaked = 0;
      this.waveIndex = 0;          // 已開始的波數（= 目前波次編號）
      this.waveActive = false;
      this.spawnQueue = [];
      this.spawnClock = 0;
      this.enemies = [];
      this.towers = [];
      this.projectiles = [];
      this.fx = [];
      this.hazards = [];
      this.hazardT = 0;
      this.altPath = 0;
      this.state = 'ready';        // ready | playing | won | lost
      this.time = 0;
      this.nextId = 1;
      this.stats = { damage: 0, goldEarned: 0, spawned: 0 };
      this.emit({ type: 'reset', level: this.levelIndex });
    }

    on(fn) { this.listeners.push(fn); }
    emit(ev) { for (const fn of this.listeners) fn(ev, this); }

    get totalWaves() { return this.waves.length; }
    get isOver() { return this.state === 'won' || this.state === 'lost'; }
    get bosses() { return this.enemies.filter(e => e.alive && e.def.boss); }

    /* ----- 建造 / 升級 / 販賣 ----- */
    inBounds(c, r) { return c >= 0 && r >= 0 && c < this.cfg.COLS && r < this.cfg.ROWS; }
    towerAt(c, r) { return this.towers.find(t => t.c === c && t.r === r) || null; }
    isBuildable(c, r) {
      const k = c + ',' + r;
      return this.inBounds(c, r) && !this.pathTiles.has(k) && !this.blocked.has(k);
    }
    canPlace(c, r) { return this.isBuildable(c, r) && !this.towerAt(c, r); }

    placeTower(type, c, r) {
      const def = this.cfg.TOWERS[type];
      if (!def || this.isOver || !this.canPlace(c, r) || this.gold < def.cost) return null;
      this.gold -= def.cost;
      const t = new Tower(this.nextId++, type, def, c, r, this.T);
      t.rune = this.runes.has(c + ',' + r);
      this.towers.push(t);
      this.emit({ type: 'build', tower: t });
      return t;
    }

    upgradeCost(t) {
      const next = t.def.levels[t.level + 1];
      return next ? next.cost : null;
    }

    upgradeTower(t) {
      const cost = this.upgradeCost(t);
      if (cost == null || this.isOver || this.gold < cost) return false;
      this.gold -= cost;
      t.level++;
      t.spent += cost;
      this.fx.push({ kind: 'levelup', x: t.x, y: t.y, t: 0, life: 0.6 });
      this.emit({ type: 'upgrade', tower: t });
      return true;
    }

    sellValue(t) { return Math.floor(t.spent * this.opt('SELL_RATIO')); }

    sellTower(t) {
      const i = this.towers.indexOf(t);
      if (i < 0 || this.isOver) return 0;
      const v = this.sellValue(t);
      this.gold += v;
      this.towers.splice(i, 1);
      this.fx.push({ kind: 'text', text: '+' + v, color: '#ffd84d', x: t.x, y: t.y - 10, t: 0, life: 1 });
      this.emit({ type: 'sell', tower: t, value: v });
      return v;
    }

    /* ----- 波次 ----- */
    nextWaveInfo() {
      const w = this.waves[this.waveIndex];
      if (!w) return null;
      const counts = {};
      for (const g of w.groups) counts[g.type] = (counts[g.type] || 0) + g.count;
      return {
        number: this.waveIndex + 1,
        boss: w.groups.some(g => this.cfg.ENEMIES[g.type].boss),
        counts
      };
    }

    startWave() {
      if (this.isOver || this.waveActive || this.waveIndex >= this.totalWaves) return false;
      const info = this.nextWaveInfo();
      const wave = this.waves[this.waveIndex];
      this.waveIndex++;
      const q = [];
      for (const g of wave.groups) {
        for (let i = 0; i < g.count; i++) q.push({ t: (g.delay || 0) + i * g.interval, type: g.type, path: g.path });
      }
      q.sort((a, b) => a.t - b.t);
      this.spawnQueue = q;
      this.spawnClock = 0;
      this.waveActive = true;
      this.hazardT = 0;
      this.state = 'playing';
      this.emit({ type: 'waveStart', wave: this.waveIndex, boss: info.boss });
      return true;
    }

    hpMultiplier(waveNum) { return 1 + this.opt('HP_SCALE') * (waveNum - 1); }

    /* pathIdx：走哪一條路；沒指定就輪流 */
    spawnEnemy(type, d, hpRatio, pathIdx) {
      const def = this.cfg.ENEMIES[type];
      const ratio = hpRatio == null ? 1 : hpRatio;   // 召喚物只套用部分血量成長
      const mult = def.boss ? this.opt('BOSS_HP_MULT') : 1 + (this.hpMultiplier(Math.max(1, this.waveIndex)) - 1) * ratio;
      if (pathIdx == null || !this.paths[pathIdx]) {
        pathIdx = this.altPath % this.paths.length;
        this.altPath++;
      }
      const e = new Enemy(this.nextId++, type, def, mult, this.paths[pathIdx], pathIdx);
      e.d = d || 0;
      this.placeEnemy(e);
      this.enemies.push(e);
      this.stats.spawned++;
      if (def.boss) this.emit({ type: 'bossSpawn', enemy: e });
      return e;
    }

    placeEnemy(e) {
      const p = e.path.pos(e.d);
      e.x = p.x; e.y = p.y;
      if (p.dx) e.dir = p.dx;
    }

    finishWave() {
      this.waveActive = false;
      this.hazards = [];
      const bonus = this.opt('WAVE_BONUS_BASE') + this.waveIndex * this.opt('WAVE_BONUS_PER');
      this.gold += bonus;
      this.stats.goldEarned += bonus;
      this.emit({ type: 'waveClear', wave: this.waveIndex, bonus });
      if (this.waveIndex >= this.totalWaves) {
        this.state = 'won';
        this.emit({ type: 'victory' });
      }
    }

    /* ----- 主更新 ----- */
    update(dt) {
      if (this.isOver) return;
      this.time += dt;

      if (this.waveActive) {
        this.spawnClock += dt;
        while (this.spawnQueue.length && this.spawnQueue[0].t <= this.spawnClock) {
          const s = this.spawnQueue.shift();
          this.spawnEnemy(s.type, 0, 1, s.path);
        }
        this.updateHazards(dt);
      }

      const list = this.enemies.slice();
      for (const e of list) {
        this.updateEnemy(e, dt);
        if (this.isOver) return;
      }
      for (const t of this.towers) this.updateTower(t, dt);
      this.updateProjectiles(dt);
      this.updateFx(dt);

      this.enemies = this.enemies.filter(e => e.alive);
      if (this.waveActive && !this.spawnQueue.length && !this.enemies.length) this.finishWave();
    }

    updateEnemy(e, dt) {
      if (!e.alive) return;
      if (e.hitT > 0) e.hitT -= dt;
      if (e.slowT > 0) { e.slowT -= dt; if (e.slowT <= 0) e.slowF = 0; }

      let speed = e.def.speed;
      switch (e.def.ability) {
        case 'rage':
          if (e.hp < e.maxHp * 0.5) {
            if (!e.enraged) {
              e.enraged = true;
              this.fx.push({ kind: 'text', text: '狂暴！', color: '#ff5050', x: e.x, y: e.y - 40, t: 0, life: 1.4, big: true });
              this.emit({ type: 'bossAbility', enemy: e, text: e.def.name + ' 進入狂暴狀態！' });
            }
            speed *= 1.7;
          }
          break;
        case 'regen':
          e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.01 * dt);
          break;
        case 'overlord':
          speed *= this.updateOverlord(e, dt);
          break;
      }

      const slow = e.def.immuneSlow ? 0 : e.def.boss ? e.slowF * 0.5 : e.slowF;
      if (this.haste.size && this.haste.has(Math.floor(e.x / this.T) + ',' + Math.floor(e.y / this.T))) {
        speed *= 1.6;          // 熔岩加速路段
        e.hasted = true;
      } else e.hasted = false;
      e.d += speed * (1 - slow) * this.T * dt;

      if (e.d >= e.path.length) {
        e.alive = false;
        const cost = e.def.livesCost || (e.def.boss ? (this.opt('BOSS_LIVES_COST') || 1) : 1);
        this.lives = Math.max(0, this.lives - cost);
        this.leaked++;
        this.emit({ type: 'leak', enemy: e, cost });
        if (this.lives <= 0) {
          this.state = 'lost';
          this.emit({ type: 'gameOver' });
        }
        return;
      }
      this.placeEnemy(e);
    }

    /* 最終魔王：
     *  - 定時召喚小惡魔（第二型態改召喚小惡魔＋蝙蝠，頻率更高）
     *  - 定時張開暗影護盾 3 秒，受到傷害 -85%
     *  - 血量 < 50% 進入第二型態：加速，並定時封印附近的塔 2.5 秒
     *  回傳速度倍率 */
    updateOverlord(e, dt) {
      const p2 = e.hp < e.maxHp * 0.5;
      if (p2 && !e.phase2) {
        e.phase2 = true;
        e.abilityT = 0; e.shieldCd = 3; e.silenceCd = 1.5;
        this.fx.push({ kind: 'text', text: '第二型態！', color: '#e040fb', x: e.x, y: e.y - 50, t: 0, life: 1.6, big: true });
        this.emit({ type: 'bossAbility', enemy: e, ability: 'phase2', text: e.def.name + ' 進入第二型態！' });
      }

      e.abilityT += dt;
      if (e.abilityT >= (p2 ? 3.5 : 5)) {
        e.abilityT = 0;
        const list = p2 ? ['imp', 'imp', 'bat'] : ['imp', 'imp', 'imp'];
        const ratio = this.opt('SUMMON_HP_RATIO') == null ? 1 : this.opt('SUMMON_HP_RATIO');
        list.forEach((type, i) => this.spawnEnemy(type, Math.max(0, e.d - 25 - i * 18), ratio, e.pathIdx));
        this.fx.push({ kind: 'summon', x: e.x, y: e.y, t: 0, life: 0.8 });
        this.emit({ type: 'bossAbility', enemy: e, ability: 'summon', quiet: true });
      }

      if (e.shieldT > 0) e.shieldT -= dt;
      e.shieldCd -= dt;
      if (e.shieldCd <= 0) {
        e.shieldT = 3;
        e.shieldCd = p2 ? 9 : 12;
        this.emit({ type: 'bossAbility', enemy: e, ability: 'shield', text: '暗影護盾！傷害大幅降低' });
      }

      if (p2) {
        e.silenceCd -= dt;
        if (e.silenceCd <= 0) {
          e.silenceCd = 8;
          const r = 3.5 * this.T;
          let n = 0;
          for (const t of this.towers) if (dist(t.x, t.y, e.x, e.y) <= r) { t.stunT = 2.5; n++; }
          this.fx.push({ kind: 'silence', x: e.x, y: e.y, r, t: 0, life: 0.7 });
          this.emit({ type: 'bossAbility', enemy: e, ability: 'silence', text: `暗影衝擊！封印了 ${n} 座塔` });
        }
        return 1.5;
      }
      return 1;
    }

    /* ----- 場地干擾：隕石 -----
     * 波次進行中定時在「有塔的位置」落下隕石，先出現警告圈，
     * warn 秒後落地，半徑內的塔被封印 stun 秒。波數越後面越頻繁、越多顆。 */
    updateHazards(dt) {
      const hz = this.lv.HAZARD;
      if (hz && hz.type === 'meteor' && this.waveIndex >= (hz.firstWave || 1) && this.towers.length) {
        this.hazardT += dt;
        const interval = Math.max(hz.minInterval || hz.interval, hz.interval - (this.waveIndex - 1) * 0.5);
        if (this.hazardT >= interval) {
          this.hazardT = 0;
          const n = 1 + Math.floor(this.waveIndex / 6);
          for (let i = 0; i < n; i++) {
            const t = this.towers[Math.floor(this.rand() * this.towers.length)];
            const ox = (this.rand() - 0.5) * this.T, oy = (this.rand() - 0.5) * this.T;
            this.hazards.push({ kind: 'meteor', x: t.x + ox, y: t.y + oy, r: hz.radius * this.T, t: 0, warn: hz.warn, stun: hz.stun });
          }
          this.emit({ type: 'hazardWarn', count: n });
        }
      }
      for (const h of this.hazards) {
        h.t += dt;
        if (!h.done && h.t >= h.warn) {
          h.done = true;
          let n = 0;
          for (const t of this.towers) if (dist(t.x, t.y, h.x, h.y) <= h.r) { t.stunT = Math.max(t.stunT, h.stun); n++; }
          this.fx.push({ kind: 'meteor', x: h.x, y: h.y, r: h.r, t: 0, life: 0.6 });
          this.emit({ type: 'meteor', hit: n });
        }
      }
      this.hazards = this.hazards.filter(h => !h.done);
    }

    findTarget(t) {
      const range = t.stats.range * this.T;
      let best = null;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        if (t.def.groundOnly && e.def.flying) continue;
        if (dist(t.x, t.y, e.x, e.y) > range + e.def.size * 0.5) continue;
        if (!best || e.remaining < best.remaining) best = e;   // 打最接近城堡的
      }
      return best;
    }

    updateTower(t, dt) {
      if (t.cd > 0) t.cd -= dt;
      if (t.flash > 0) t.flash -= dt;
      if (t.stunT > 0) { t.stunT -= dt; return; }
      if (t.cd > 0) return;
      const e = this.findTarget(t);
      if (!e) return;
      t.cd = t.stats.rate;
      t.flash = 0.12;
      t.angle = Math.atan2(e.y - t.y, e.x - t.x);
      this.fire(t, e);
      this.emit({ type: 'fire', tower: t });
    }

    fire(t, e) {
      const s = t.stats, def = t.def;
      if (def.projectile === 'beam') {
        this.fx.push({ kind: 'beam', x1: t.x, y1: t.y - 18, x2: e.x, y2: e.y, t: 0, life: 0.2, color: def.color, level: t.level });
        this.damage(e, s.dmg, true, t);
        return;
      }
      this.projectiles.push({
        kind: def.projectile, x: t.x, y: t.y - 16, target: e, tx: e.x, ty: e.y,
        speed: def.projSpeed, dmg: s.dmg, splash: (s.splash || 0) * this.T,
        slow: s.slow || 0, slowDur: s.slowDur || 0,
        groundOnly: !!def.groundOnly, ignoreArmor: !!def.ignoreArmor,
        tower: t, angle: 0, alive: true
      });
    }

    updateProjectiles(dt) {
      for (const p of this.projectiles) {
        if (p.target && p.target.alive) { p.tx = p.target.x; p.ty = p.target.y; }
        const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy), step = p.speed * dt;
        p.angle = Math.atan2(dy, dx);
        if (d <= step + 2) {
          p.x = p.tx; p.y = p.ty;
          this.impact(p);
          p.alive = false;
        } else {
          p.x += dx / d * step;
          p.y += dy / d * step;
        }
      }
      this.projectiles = this.projectiles.filter(p => p.alive);
    }

    impact(p) {
      const hit = e => {
        this.damage(e, p.dmg, p.ignoreArmor, p.tower);
        if (p.slow && e.alive && !e.def.immuneSlow) {
          e.slowF = Math.max(e.slowF, p.slow);
          e.slowT = Math.max(e.slowT, p.slowDur);
        }
      };
      if (p.splash > 0) {
        this.emit({ type: 'impact', kind: p.kind });
        this.fx.push({ kind: p.kind === 'ice' ? 'frost' : 'explosion', x: p.x, y: p.y, r: p.splash, t: 0, life: 0.35 });
        for (const e of this.enemies) {
          if (!e.alive || (p.groundOnly && e.def.flying)) continue;
          if (dist(p.x, p.y, e.x, e.y) <= p.splash + e.def.size * 0.3) hit(e);
        }
      } else if (p.target && p.target.alive) {
        hit(p.target);
      }
    }

    damage(e, amount, ignoreArmor, tower) {
      if (!e.alive) return 0;
      let real = ignoreArmor ? amount : Math.max(amount * 0.3, amount - e.armor);
      if (e.shieldT > 0) real *= 0.15;
      e.hp -= real;
      e.hitT = 0.08;
      this.stats.damage += real;
      if (tower) tower.damage += real;
      if (e.hp <= 0) this.killEnemy(e, tower);
      return real;
    }

    killEnemy(e, tower) {
      e.alive = false;
      e.hp = 0;
      this.gold += e.reward;
      this.kills++;
      this.stats.goldEarned += e.reward;
      if (tower) tower.kills++;
      this.fx.push({ kind: 'text', text: '+' + e.reward, color: '#ffd84d', x: e.x, y: e.y - 14, t: 0, life: 0.9, big: e.def.boss });
      this.fx.push({ kind: 'death', x: e.x, y: e.y, r: e.def.size, t: 0, life: e.def.boss ? 1 : 0.4 });
      this.emit({ type: 'kill', enemy: e, tower });
    }

    updateFx(dt) {
      for (const f of this.fx) f.t += dt;
      this.fx = this.fx.filter(f => f.t < f.life);
    }
  }

  return { Game, Path, Enemy, Tower };
})();

if (typeof module !== 'undefined') module.exports = TDEngine;
