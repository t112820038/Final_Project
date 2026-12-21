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
      this.ethereal = false; this.revived = false; this.reviveT = 0;
      this.novaCd = 6; this.raiseCd = 4; this.phylT = 0;
      this.pres = def.pres || 0; this.mres = def.mres || 0;
      this.stunT = 0; this.burnT = 0; this.burnDps = 0; this.burnTower = null;
      this.shredT = 0; this.shredArmor = 0; this.shredPres = 0;
      this.alive = true;
    }
    get remaining() { return this.path.length - this.d; }
    // 無法被鎖定 / 傷害（靈體、復活中、命匣）
    get untouchable() { return this.ethereal || this.reviveT > 0; }
  }

  /* ---------- 防禦塔 ---------- */
  class Tower {
    constructor(id, type, def, c, r, tile) {
      this.id = id; this.type = type; this.def = def;
      this.c = c; this.r = r;
      this.x = (c + 0.5) * tile; this.y = (r + 0.5) * tile;
      this.level = 0; this.cd = 0; this.flash = 0; this.angle = 0; this.stunT = 0;
      this.spent = def.cost; this.kills = 0; this.damage = 0;
      this.rune = false; this.fog = false; this._stats = null; this._statsLv = -1;
      this.branch = null;            // 轉職路線（0 / 1），null = 未轉職
    }
    get branchDef() { return this.branch == null ? null : this.def.branches[this.branch]; }
    get dmgType() { return (this.branchDef || this.def).dmgType || 'phys'; }
    get attack() { return this.branchDef ? this.branchDef.attack : this.def.projectile; }
    get name() { return this.branchDef ? this.branchDef.name : this.def.name; }
    get color() { return this.branchDef ? this.branchDef.color : this.def.color; }
    get canPromote() { return this.branch == null && this.level === this.maxLevel && !!this.def.branches; }
    // 符文地：傷害 +30%、射程 +0.5；迷霧：射程 -25%
    get stats() {
      const key = this.level + (this.branch == null ? '' : 'b' + this.branch);
      if (this._statsLv !== key) {
        const b = this.branchDef || this.def.levels[this.level];
        let s = b;
        if (this.rune) s = Object.assign({}, s, { dmg: Math.round(b.dmg * 1.3), range: +(s.range + 0.5).toFixed(2) });
        if (this.fog) s = Object.assign({}, s, { range: +(s.range * 0.75).toFixed(2) });
        this._stats = s;
        this._statsLv = key;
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
      this.fog = new Set();
      for (const [c1, r1, c2, r2] of this.lv.FOG || []) {
        for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) {
          const k = c + ',' + r;
          if (!this.pathTiles.has(k)) this.fog.add(k);
        }
      }
      this.reset();
    }

    /* 第 n 波開放的路線（機關閘門） */
    routesFor(waveNum) {
      const r = this.lv.ROUTES;
      if (!r) return this.paths.map((_, i) => i);
      return r[Math.min(r.length, Math.max(1, waveNum)) - 1];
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
      this.bloodWarn = 0; this.bloodT = 0;
      this.active = this.routesFor(1);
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
      t.fog = this.fog.has(c + ',' + r);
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

    /* 轉職：三級塔二選一 */
    promoteTower(t, i) {
      const br = t.def.branches && t.def.branches[i];
      if (!br || !t.canPromote || this.isOver || this.gold < br.cost) return false;
      this.gold -= br.cost;
      t.spent += br.cost;
      t.branch = i;
      t.level++;
      this.fx.push({ kind: 'levelup', x: t.x, y: t.y, t: 0, life: 0.9, color: br.color });
      this.fx.push({ kind: 'text', text: br.name + '！', color: br.color, x: t.x, y: t.y - 30, t: 0, life: 1.3, big: true });
      this.emit({ type: 'promote', tower: t, branch: br });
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
        routes: this.routesFor(this.waveIndex + 1),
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
      this.active = this.routesFor(this.waveIndex);
      this.state = 'playing';
      this.emit({ type: 'waveStart', wave: this.waveIndex, boss: info.boss, routes: this.active });
      return true;
    }

    hpMultiplier(waveNum) { return 1 + this.opt('HP_SCALE') * (waveNum - 1); }

    /* pathIdx：走哪一條路；沒指定就輪流 */
    spawnEnemy(type, d, hpRatio, pathIdx) {
      const def = this.cfg.ENEMIES[type];
      const ratio = hpRatio == null ? 1 : hpRatio;   // 召喚物只套用部分血量成長
      const mult = def.boss ? this.opt('BOSS_HP_MULT') : 1 + (this.hpMultiplier(Math.max(1, this.waveIndex)) - 1) * ratio;
      if (pathIdx == null || !this.paths[pathIdx]) {
        const act = this.active && this.active.length ? this.active : this.paths.map((_, i) => i);
        pathIdx = act[this.altPath % act.length];
        this.altPath++;
      }
      const e = new Enemy(this.nextId++, type, def, mult, this.paths[pathIdx], pathIdx);
      if (!def.boss && this.opt('REWARD_MULT')) e.reward = Math.max(1, Math.round(def.reward * this.opt('REWARD_MULT')));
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
      this.bloodWarn = 0; this.bloodT = 0;
      this.active = this.routesFor(this.waveIndex + 1);
      const bonus = this.opt('WAVE_BONUS_BASE') + this.waveIndex * this.opt('WAVE_BONUS_PER');
      this.gold += bonus;
      this.stats.goldEarned += bonus;
      this.emit({ type: 'waveClear', wave: this.waveIndex, bonus });
      if (this.waveIndex >= this.totalWaves) {
        this.state = 'won';
        this.emit({ type: 'victory' });
      }
    }

    /* ----- 存檔 / 讀檔 -----
     * 存下整個戰局（包含戰鬥中的怪物、塔的狀態、出怪佇列、場地干擾），
     * 只有飛行中的子彈與特效不存（讀檔後重新開火即可）。 */
    serialize() {
      const plain = (o, skip) => {
        const r = {};
        for (const [k, v] of Object.entries(o)) {
          if (skip.includes(k) || typeof v === 'function') continue;
          if (v === null || ['number', 'string', 'boolean'].includes(typeof v)) r[k] = v;
        }
        return r;
      };
      return {
        version: 1,
        savedAt: Date.now(),
        level: this.levelIndex,
        game: {
          gold: this.gold, lives: this.lives, kills: this.kills, leaked: this.leaked,
          waveIndex: this.waveIndex, waveActive: this.waveActive, state: this.state,
          spawnQueue: this.spawnQueue.map(q => Object.assign({}, q)), spawnClock: this.spawnClock,
          hazards: this.hazards.map(h => Object.assign({}, h)), hazardT: this.hazardT,
          altPath: this.altPath, bloodWarn: this.bloodWarn, bloodT: this.bloodT,
          active: this.active.slice(), time: this.time, nextId: this.nextId,
          stats: Object.assign({}, this.stats)
        },
        towers: this.towers.map(t => plain(t, ['def', '_stats', '_statsLv', 'rune', 'fog'])),
        enemies: this.enemies.filter(e => e.alive).map(e => Object.assign(plain(e, ['def', 'path', 'burnTower']),
          { burnTowerId: e.burnTower ? e.burnTower.id : null }))
      };
    }

    restore(data) {
      if (!data || data.version !== 1 || !this.cfg.LEVELS[data.level]) throw new Error('存檔格式不正確');
      this.loadLevel(data.level);
      const G = data.game;
      Object.assign(this, {
        gold: G.gold, lives: G.lives, kills: G.kills, leaked: G.leaked,
        waveIndex: G.waveIndex, waveActive: G.waveActive, state: G.state,
        spawnQueue: G.spawnQueue, spawnClock: G.spawnClock, hazards: G.hazards, hazardT: G.hazardT,
        altPath: G.altPath, bloodWarn: G.bloodWarn, bloodT: G.bloodT,
        active: G.active, time: G.time, nextId: G.nextId, stats: G.stats
      });
      this.towers = data.towers.map(d => {
        const def = this.cfg.TOWERS[d.type];
        const t = new Tower(d.id, d.type, def, d.c, d.r, this.T);
        Object.assign(t, d);
        t.rune = this.runes.has(t.c + ',' + t.r);
        t.fog = this.fog.has(t.c + ',' + t.r);
        t._statsLv = -1;
        return t;
      });
      const byId = new Map(this.towers.map(t => [t.id, t]));
      this.enemies = data.enemies.map(d => {
        const def = this.cfg.ENEMIES[d.type];
        const pathIdx = this.paths[d.pathIdx] ? d.pathIdx : 0;
        const e = new Enemy(d.id, d.type, def, 1, this.paths[pathIdx], pathIdx);
        const { burnTowerId, ...rest } = d;
        Object.assign(e, rest, { pathIdx });
        e.burnTower = byId.get(burnTowerId) || null;
        this.placeEnemy(e);
        return e;
      });
      this.projectiles = []; this.fx = [];
      this.emit({ type: 'restore' });
      return this;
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

      if (e.shredT > 0) e.shredT -= dt;
      if (e.burnT > 0) {
        e.burnT -= dt;
        this.damage(e, e.burnDps * dt, 'magic', e.burnTower, true);
        if (!e.alive) return;
      }
      if (e.stunT > 0) { e.stunT -= dt; return; }

      if (e.reviveT > 0) {               // 骷髏復活中：原地不動
        e.reviveT -= dt;
        return;
      }

      let speed = e.def.speed;
      switch (e.def.ability) {
        case 'phase':
          e.abilityT += dt;
          e.ethereal = (e.abilityT % 4) > 2.5;
          break;
        case 'lich':
          speed *= this.updateLich(e, dt);
          break;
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
          e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.012 * dt);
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
      if (this.bloodT > 0) speed *= this.lv.HAZARD.speed || 1.4;   // 血月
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

    /* 巫妖王：
     *  - 每 6 秒（第二型態 4 秒）在身後召喚骷髏兵（第二型態再加怨靈）
     *  - 每 9 秒施放冰霜新星：凍結 3 格內的塔 2 秒
     *  - 第一次血量 < 50%：命匣啟動，4 秒無敵並回復 10% 血量，之後進入第二型態（加速 1.3 倍）
     *  回傳速度倍率 */
    updateLich(e, dt) {
      if (e.phylT > 0) {
        e.phylT -= dt;
        e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.025 * dt);
        if (e.phylT <= 0) e.ethereal = false;
        return 0.3;
      }
      if (!e.phase2 && e.hp < e.maxHp * 0.5) {
        e.phase2 = true;
        e.phylT = 4; e.ethereal = true;
        this.fx.push({ kind: 'text', text: '命匣復甦！', color: '#69f0ae', x: e.x, y: e.y - 50, t: 0, life: 1.6, big: true });
        this.emit({ type: 'bossAbility', enemy: e, ability: 'phylactery', text: e.def.name + ' 命匣啟動！無敵並回血' });
        return 0.3;
      }
      const ratio = this.opt('SUMMON_HP_RATIO') == null ? 1 : this.opt('SUMMON_HP_RATIO');
      e.raiseCd -= dt;
      if (e.raiseCd <= 0) {
        e.raiseCd = e.phase2 ? 4 : 6;
        const list = e.phase2 ? ['skeleton', 'skeleton', 'ghost', 'ghost'] : ['skeleton', 'skeleton', 'skeleton'];
        list.forEach((type, i) => this.spawnEnemy(type, Math.max(0, e.d - 25 - i * 18), ratio, e.pathIdx));
        this.fx.push({ kind: 'summon', x: e.x, y: e.y, t: 0, life: 0.8 });
        this.emit({ type: 'bossAbility', enemy: e, ability: 'summon', quiet: true });
      }
      e.novaCd -= dt;
      if (e.novaCd <= 0) {
        e.novaCd = 9;
        const r = 3 * this.T;
        let n = 0;
        for (const t of this.towers) if (dist(t.x, t.y, e.x, e.y) <= r) { t.stunT = Math.max(t.stunT, 2); t.frozen = true; n++; }
        this.fx.push({ kind: 'nova', x: e.x, y: e.y, r, t: 0, life: 0.7 });
        this.emit({ type: 'bossAbility', enemy: e, ability: 'nova', text: `冰霜新星！凍結了 ${n} 座塔` });
      }
      return e.phase2 ? 1.3 : 1;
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
      if (hz && hz.type === 'bloodmoon' && this.waveIndex >= (hz.firstWave || 1)) {
        if (this.bloodT > 0) this.bloodT -= dt;
        else if (this.bloodWarn > 0) {
          this.bloodWarn -= dt;
          if (this.bloodWarn <= 0) { this.bloodT = hz.duration; this.emit({ type: 'bloodmoon' }); }
        } else {
          this.hazardT += dt;
          const interval = Math.max(hz.minInterval || hz.interval, hz.interval - (this.waveIndex - 1) * 0.7);
          if (this.hazardT >= interval) {
            this.hazardT = 0;
            this.bloodWarn = hz.warn;
            this.emit({ type: 'bloodmoonWarn' });
          }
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

    inRange(t, extra) {
      const range = t.stats.range * this.T;
      const list = [];
      for (const e of this.enemies) {
        if (!e.alive || e.untouchable) continue;
        if (t.def.groundOnly && e.def.flying) continue;
        if (dist(t.x, t.y, e.x, e.y) > range + e.def.size * 0.5 + (extra || 0)) continue;
        list.push(e);
      }
      return list;
    }

    findTarget(t) {
      const strongest = t.stats.target === 'strongest';
      let best = null;
      for (const e of this.inRange(t)) {
        if (!best) best = e;
        else if (strongest ? e.hp > best.hp : e.remaining < best.remaining) best = e;   // 預設打最接近城堡的
      }
      return best;
    }

    updateTower(t, dt) {
      if (t.cd > 0) t.cd -= dt;
      if (t.flash > 0) t.flash -= dt;
      if (t.stunT > 0) { t.stunT -= dt; if (t.stunT <= 0) t.frozen = false; return; }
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
      const s = t.stats, def = t.def, atk = t.attack, type = t.dmgType;
      if (atk === 'beam') {
        // 光束（大法師可連鎖彈跳）
        let cur = e, dmg = s.dmg, x1 = t.x, y1 = t.y - 18;
        const hit = new Set();
        for (let j = 0; j <= (s.chain || 0) && cur; j++) {
          hit.add(cur);
          this.fx.push({ kind: 'beam', x1, y1, x2: cur.x, y2: cur.y, t: 0, life: 0.22, color: t.color, level: t.level, chain: j > 0 });
          this.hitWith(t, cur, dmg);
          x1 = cur.x; y1 = cur.y; dmg *= 0.7;
          let next = null, nd = 2.6 * this.T;
          for (const o of this.enemies) {
            if (!o.alive || o.untouchable || hit.has(o)) continue;
            const d = dist(o.x, o.y, x1, y1);
            if (d < nd) { nd = d; next = o; }
          }
          cur = next;
        }
        return;
      }
      if (atk === 'smite') {
        // 戰鬥法師：光之戰錘直接砸在目標位置
        const r = (s.splash || 0.9) * this.T;
        this.fx.push({ kind: 'smite', x: e.x, y: e.y, r, t: 0, life: 0.45 });
        this.emit({ type: 'impact', kind: 'smite' });
        for (const o of this.enemies) {
          if (!o.alive || o.untouchable) continue;
          if (dist(o.x, o.y, e.x, e.y) <= r + o.def.size * 0.3) this.hitWith(t, o, s.dmg);
        }
        return;
      }
      if (atk === 'aura') {
        // 暴風雪：命中射程內所有敵人
        this.fx.push({ kind: 'blizzard', x: t.x, y: t.y, r: s.range * this.T, t: 0, life: 0.5 });
        for (const o of this.inRange(t)) this.hitWith(t, o, s.dmg);
        return;
      }
      const targets = [e];
      if (s.multishot > 1) {
        const others = this.inRange(t).filter(o => o !== e).sort((a, b) => a.remaining - b.remaining);
        targets.push(...others.slice(0, s.multishot - 1));
      }
      for (const tg of targets) {
        this.projectiles.push({
          kind: atk, x: t.x, y: t.y - 16, target: tg, tx: tg.x, ty: tg.y,
          speed: (t.branchDef && t.branchDef.projSpeed) || def.projSpeed, dmg: s.dmg, splash: (s.splash || 0) * this.T,
          groundOnly: !!def.groundOnly, dmgType: type,
          tower: t, angle: 0, alive: true
        });
      }
    }

    /* 塔命中一個敵人：計算爆擊、對緩速加成、緩速、燃燒、破甲、擊暈 */
    hitWith(t, e, dmg) {
      if (!e.alive || e.untouchable) return 0;
      const s = t.stats;
      let crit = false;
      if (s.crit && this.rand() < s.crit) { dmg *= 2.5; crit = true; }
      if (s.vsSlowed && e.slowF > 0) dmg *= s.vsSlowed;
      if (s.shred) { e.shredT = s.shred.dur; e.shredArmor = s.shred.armor; e.shredPres = s.shred.pres; }
      const real = this.damage(e, dmg, t.dmgType, t);
      if (crit) this.fx.push({ kind: 'text', text: '爆擊 ' + Math.round(real), color: '#ff7043', x: e.x, y: e.y - 26, t: 0, life: 0.8 });
      if (!e.alive) return real;
      if (s.slow && !e.def.immuneSlow) {
        e.slowF = Math.max(e.slowF, s.slow);
        e.slowT = Math.max(e.slowT, s.slowDur);
      }
      if (s.burn) { e.burnT = s.burn.dur; e.burnDps = Math.max(e.burnT > 0 ? e.burnDps : 0, s.burn.dps); e.burnTower = t; }
      if (s.stun && !e.def.boss && this.rand() < s.stun) e.stunT = Math.max(e.stunT, 0.6);
      return real;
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
        if (p.tower) return this.hitWith(p.tower, e, p.dmg);
        this.damage(e, p.dmg, p.dmgType);
        if (p.slow && e.alive && !e.def.immuneSlow) { e.slowF = Math.max(e.slowF, p.slow); e.slowT = Math.max(e.slowT, p.slowDur); }
      };
      if (p.splash > 0) {
        this.emit({ type: 'impact', kind: p.kind });
        this.fx.push({ kind: p.kind === 'ice' ? 'frost' : p.kind === 'fireball' ? 'fire' : 'explosion', x: p.x, y: p.y, r: p.splash, t: 0, life: 0.35 });
        for (const e of this.enemies) {
          if (!e.alive || e.untouchable || (p.groundOnly && e.def.flying)) continue;
          if (dist(p.x, p.y, e.x, e.y) <= p.splash + e.def.size * 0.3) hit(e);
        }
      } else if (p.target && p.target.alive) {
        hit(p.target);
      }
    }

    /* 傷害計算
     *  type 'phys'：先扣護甲（最低保留 30%），再乘 (1 - 物防)
     *  type 'magic'：無視護甲，乘 (1 - 魔防)
     *  type true / 'true'：真實傷害（測試用） */
    resist(e, amount, type) {
      if (type === true || type === 'true') return amount;
      if (type === 'magic') return amount * (1 - e.mres);
      const sh = e.shredT > 0;
      const armor = Math.max(0, e.armor - (sh ? e.shredArmor : 0));
      const pres = Math.max(0, e.pres - (sh ? e.shredPres : 0));
      return Math.max(amount * 0.3, amount - armor) * (1 - pres);
    }

    damage(e, amount, type, tower, dot) {
      if (!e.alive || e.untouchable) return 0;
      let real = this.resist(e, amount, type);
      if (e.shieldT > 0) real *= 0.15;
      e.hp -= real;
      if (!dot) e.hitT = 0.08;
      this.stats.damage += real;
      if (tower) tower.damage += real;
      if (e.hp <= 0) this.killEnemy(e, tower);
      return real;
    }

    killEnemy(e, tower) {
      if (e.def.ability === 'revive' && !e.revived) {   // 骷髏兵第一次倒下 → 原地復活
        e.revived = true;
        e.hp = Math.round(e.maxHp * 0.5);
        e.reviveT = 1.2;
        e.slowF = 0; e.slowT = 0; e.burnT = 0;
        this.fx.push({ kind: 'text', text: '復活！', color: '#cfd8dc', x: e.x, y: e.y - 20, t: 0, life: 1 });
        this.emit({ type: 'revive', enemy: e });
        return;
      }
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
