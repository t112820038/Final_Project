/* =========================================================
 * 遊戲設定檔：所有數值（塔、怪物、關卡、波次、地圖）都在這裡調整
 * ========================================================= */
var TD_CONFIG = {
  TILE: 40,          // 每格像素
  COLS: 24,          // 地圖寬（格）
  ROWS: 15,          // 地圖高（格）

  START_GOLD: 150,   // 起始金錢
  START_LIVES: 10,   // 起始生命：漏一隻小怪扣 1 條
  BOSS_LIVES_COST: 5, // Boss 走到終點扣 5 條
  SELL_RATIO: 0.7,   // 賣塔退回花費比例
  BOSS_HP_MULT: 1,   // Boss 血量倍率（各關可覆寫）
  HP_SCALE: 0.5,     // 每一波一般怪血量成長 (+50%/波)，Boss 不套用
  SUMMON_HP_RATIO: 0.35, // 魔王召喚物只吃 35% 的血量成長
  WAVE_BONUS_BASE: 20,   // 過關獎勵 = BASE + 波數 * PER
  WAVE_BONUS_PER: 5,
  AUTO_WAVE_DELAY: 3,    // 勾選「自動下一波」時的間隔秒數

  SCENERY: {
    portal: 'assets/scenery/portal.svg',
    castle: 'assets/scenery/castle.svg'
  },

  /* ---------- 防禦塔 ----------
   * levels[0] 為建造時等級，之後每一級的 cost 為升級費用
   * range 單位：格；rate：每幾秒攻擊一次；splash：爆炸半徑（格）
   */
  TOWERS: {
    arrow: {
      name: '箭塔', key: '1', img: 'assets/towers/arrow.svg', color: '#e0b46c',
      desc: '攻速快的單體攻擊，可攻擊飛行單位。',
      cost: 50, projectile: 'arrow', projSpeed: 560,
      levels: [
        { dmg: 14, range: 3.0, rate: 0.55 },
        { cost: 45, dmg: 24, range: 3.3, rate: 0.45 },
        { cost: 90, dmg: 40, range: 3.7, rate: 0.35 }
      ]
    },
    cannon: {
      name: '砲塔', key: '2', img: 'assets/towers/cannon.svg', color: '#ff8a3d',
      desc: '範圍爆炸傷害，無法攻擊飛行單位。',
      cost: 90, projectile: 'shell', projSpeed: 330, groundOnly: true,
      levels: [
        { dmg: 32, range: 2.8, rate: 1.4, splash: 1.0 },
        { cost: 75, dmg: 55, range: 3.0, rate: 1.25, splash: 1.15 },
        { cost: 140, dmg: 95, range: 3.3, rate: 1.1, splash: 1.3 }
      ]
    },
    ice: {
      name: '冰霜塔', key: '3', img: 'assets/towers/ice.svg', color: '#7fe3ff',
      desc: '小範圍傷害並使敵人緩速（Boss 減半）。',
      cost: 70, projectile: 'ice', projSpeed: 420,
      levels: [
        { dmg: 8, range: 2.6, rate: 0.9, splash: 0.7, slow: 0.35, slowDur: 1.5 },
        { cost: 60, dmg: 14, range: 2.9, rate: 0.8, splash: 0.8, slow: 0.45, slowDur: 2.0 },
        { cost: 110, dmg: 22, range: 3.2, rate: 0.7, splash: 0.9, slow: 0.55, slowDur: 2.5 }
      ]
    },
    magic: {
      name: '法師塔', key: '4', img: 'assets/towers/magic.svg', color: '#c77dff',
      desc: '高傷害魔法光束，無視護甲。',
      cost: 140, projectile: 'beam', ignoreArmor: true,
      levels: [
        { dmg: 55, range: 3.8, rate: 1.3 },
        { cost: 120, dmg: 100, range: 4.2, rate: 1.1 },
        { cost: 220, dmg: 180, range: 4.6, rate: 0.9 }
      ]
    }
  },

  /* ---------- 怪物 ----------
   * speed 單位：格/秒；armor：每次受傷減免（最低保留 30% 傷害）
   * immuneSlow：不受緩速
   * ability: rage 半血狂暴加速 / regen 持續回血 / overlord 最終魔王（召喚、暗影護盾、第二型態封印附近的塔）
   */
  ENEMIES: {
    slime:  { name: '史萊姆',   img: 'assets/enemies/slime.svg',  hp: 45,  speed: 1.5, reward: 5,  size: 15 },
    goblin: { name: '哥布林',   img: 'assets/enemies/goblin.svg', hp: 32,  speed: 2.6, reward: 6,  size: 14 },
    golem:  { name: '岩石魔像', img: 'assets/enemies/golem.svg',  hp: 170, speed: 0.95, armor: 6, reward: 14, size: 19 },
    bat:    { name: '吸血蝙蝠', img: 'assets/enemies/bat.svg',    hp: 38,  speed: 2.1, reward: 7,  size: 14, flying: true },
    salamander: { name: '火蜥蜴', img: 'assets/enemies/salamander.svg', hp: 70, speed: 2.3, reward: 8, size: 15, immuneSlow: true },
    imp:    { name: '小惡魔',   img: 'assets/enemies/imp.svg',    hp: 60,  speed: 1.8, reward: 3,  size: 13 },
    ogre:   { name: '巨魔酋長', img: 'assets/enemies/ogre.svg',   hp: 3000, speed: 0.75, armor: 4, reward: 120, size: 30, boss: true, ability: 'rage' },
    dragon: { name: '熔岩巨龍', img: 'assets/enemies/dragon.svg', hp: 6000, speed: 0.8, armor: 6, reward: 250, size: 34, boss: true, ability: 'regen' },
    demon:  { name: '暗影魔王', img: 'assets/enemies/demon.svg',  hp: 15000, speed: 0.6, armor: 8, reward: 800, size: 38, boss: true, ability: 'overlord' }
  },

  /* ---------- 關卡 ----------
   * 每一關可覆寫上面的共用設定（START_GOLD、HP_SCALE…）
   * PATHS：一條或多條敵人路線（格座標，起點/終點在畫面外，終點都要接到城堡）
   * 波次的 group 可指定 path（0、1…），沒指定就輪流走各條路
   * delay：此組在波次開始後幾秒出現；interval：每隻間隔秒數
   * 地形：BLOCKED 不能蓋；RUNES 符文地（塔傷害 +30%、射程 +0.5）；HASTE 加速路段（敵人 +60% 速度）
   * HAZARD：場地干擾（meteor 隕石：先出現警告圈，落地後封印範圍內的塔）
   */
  LEVELS: [
    {
      id: 1, name: '翠綠草原', theme: 'grass',
      desc: '單一路線，熟悉各種塔與怪物的基本關卡。',
      PATHS: [[[-1, 2], [5, 2], [5, 7], [2, 7], [2, 12], [10, 12], [10, 4], [15, 4],
               [15, 10], [20, 10], [20, 2], [24, 2]]],
      BLOCKED: [[22, 1], [23, 1], [22, 3], [23, 3]],
      WAVES: [
        { groups: [{ type: 'slime', count: 10, interval: 1.0 }] },
        { groups: [{ type: 'slime', count: 12, interval: 0.9 }, { type: 'goblin', count: 5, interval: 1.2, delay: 6 }] },
        { groups: [{ type: 'goblin', count: 14, interval: 0.6 }, { type: 'slime', count: 10, interval: 0.8, delay: 4 }] },
        { groups: [{ type: 'golem', count: 4, interval: 2.5 }, { type: 'slime', count: 12, interval: 0.7, delay: 2 }] },
        { groups: [{ type: 'slime', count: 10, interval: 0.7 }, { type: 'ogre', count: 1, interval: 1, delay: 6 }] },
        { groups: [{ type: 'bat', count: 12, interval: 0.8 }, { type: 'goblin', count: 12, interval: 0.6, delay: 3 }] },
        { groups: [{ type: 'golem', count: 8, interval: 1.8 }, { type: 'bat', count: 10, interval: 0.9, delay: 5 }] },
        { groups: [{ type: 'goblin', count: 20, interval: 0.4 }, { type: 'golem', count: 6, interval: 2, delay: 4 }, { type: 'slime', count: 15, interval: 0.5, delay: 8 }] },
        { groups: [{ type: 'bat', count: 18, interval: 0.6 }, { type: 'golem', count: 10, interval: 1.5, delay: 3 }] },
        { groups: [{ type: 'golem', count: 6, interval: 1.5 }, { type: 'dragon', count: 1, interval: 1, delay: 8 }, { type: 'bat', count: 10, interval: 0.8, delay: 10 }] },
        { groups: [{ type: 'goblin', count: 30, interval: 0.35 }, { type: 'bat', count: 15, interval: 0.6, delay: 5 }] },
        { groups: [{ type: 'golem', count: 16, interval: 1.1 }, { type: 'slime', count: 25, interval: 0.4, delay: 2 }] },
        { groups: [{ type: 'bat', count: 25, interval: 0.45 }, { type: 'golem', count: 12, interval: 1.2, delay: 4 }, { type: 'goblin', count: 20, interval: 0.4, delay: 10 }] },
        { groups: [{ type: 'ogre', count: 2, interval: 6 }, { type: 'golem', count: 14, interval: 1, delay: 3 }, { type: 'bat', count: 20, interval: 0.5, delay: 6 }] },
        { groups: [{ type: 'goblin', count: 20, interval: 0.4 }, { type: 'golem', count: 10, interval: 1.2, delay: 4 }, { type: 'demon', count: 1, interval: 1, delay: 12 }, { type: 'bat', count: 20, interval: 0.5, delay: 14 }, { type: 'golem', count: 6, interval: 2, delay: 24 }, { type: 'goblin', count: 12, interval: 0.6, delay: 34 }] }
      ]
    },
    {
      id: 2, name: '熔岩荒原', theme: 'volcano',
      desc: '兩個傳送門、兩條路線同時進攻！有加速的熔岩路段、可強化塔的符文地，還會有隕石落下封印你的塔。',
      START_GOLD: 290,
      HP_SCALE: 0.53,
      BOSS_HP_MULT: 0.88,     // 第二關 Boss 常常兩隻一起來，單隻血量略降
      PATHS: [
        [[-1, 1], [10, 1], [10, 3], [2, 3], [2, 5], [13, 5], [13, 7], [24, 7]],
        [[-1, 13], [10, 13], [10, 11], [2, 11], [2, 9], [17, 9], [17, 7], [24, 7]]
      ],
      BLOCKED: [[22, 6], [23, 6], [22, 8], [23, 8], [0, 7], [1, 7], [6, 7], [20, 2], [21, 2], [20, 12], [21, 12], [14, 12]],
      RUNES: [[8, 7], [15, 8], [6, 2], [6, 12], [19, 5], [12, 10]],
      HASTE: [[1, 1], [2, 1], [3, 1], [4, 1], [1, 13], [2, 13], [3, 13], [4, 13], [18, 7], [19, 7], [20, 7], [21, 7]],
      HAZARD: { type: 'meteor', firstWave: 3, interval: 15, minInterval: 8, warn: 2, radius: 1.3, stun: 3 },
      WAVES: [
        { groups: [{ type: 'slime', count: 12, interval: 0.8 }] },
        { groups: [{ type: 'goblin', count: 12, interval: 0.6, path: 0 }, { type: 'slime', count: 10, interval: 0.9, delay: 2, path: 1 }] },
        { groups: [{ type: 'salamander', count: 6, interval: 1.4 }, { type: 'slime', count: 12, interval: 0.7, delay: 3 }] },
        { groups: [{ type: 'golem', count: 5, interval: 2.2, path: 1 }, { type: 'goblin', count: 14, interval: 0.55, delay: 2, path: 0 }] },
        { groups: [{ type: 'slime', count: 16, interval: 0.6 }, { type: 'ogre', count: 1, interval: 1, delay: 4, path: 0 }, { type: 'ogre', count: 1, interval: 1, delay: 10, path: 1 }] },
        { groups: [{ type: 'bat', count: 16, interval: 0.6 }, { type: 'salamander', count: 10, interval: 0.9, delay: 4 }] },
        { groups: [{ type: 'golem', count: 10, interval: 1.4 }, { type: 'salamander', count: 12, interval: 0.7, delay: 6 }] },
        { groups: [{ type: 'goblin', count: 30, interval: 0.3 }, { type: 'bat', count: 15, interval: 0.6, delay: 5 }] },
        { groups: [{ type: 'golem', count: 14, interval: 1.1 }, { type: 'salamander', count: 16, interval: 0.6, delay: 4 }] },
        { groups: [{ type: 'golem', count: 8, interval: 1.5 }, { type: 'dragon', count: 1, interval: 1, delay: 6, path: 1 }, { type: 'ogre', count: 1, interval: 1, delay: 12, path: 0 }] },
        { groups: [{ type: 'salamander', count: 25, interval: 0.45 }, { type: 'bat', count: 20, interval: 0.5, delay: 3 }] },
        { groups: [{ type: 'golem', count: 18, interval: 0.9 }, { type: 'goblin', count: 25, interval: 0.4, delay: 5 }] },
        { groups: [{ type: 'bat', count: 30, interval: 0.35 }, { type: 'salamander', count: 20, interval: 0.5, delay: 6 }, { type: 'golem', count: 10, interval: 1.2, delay: 10 }] },
        { groups: [{ type: 'golem', count: 12, interval: 1.2 }, { type: 'dragon', count: 1, interval: 1, delay: 2, path: 0 }, { type: 'dragon', count: 1, interval: 1, delay: 10, path: 1 }] },
        { groups: [{ type: 'salamander', count: 20, interval: 0.5 }, { type: 'ogre', count: 2, interval: 8, delay: 4 }, { type: 'demon', count: 1, interval: 1, delay: 10, path: 1 }, { type: 'golem', count: 12, interval: 1.5, delay: 15 }, { type: 'bat', count: 20, interval: 0.5, delay: 25 }] }
      ]
    }
  ]
};

if (typeof module !== 'undefined') module.exports = TD_CONFIG;
