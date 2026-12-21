/* =========================================================
 * 畫面繪製（Canvas 2D）
 * ========================================================= */
var TDRender = (function () {
  'use strict';

  function seeded(seed) {
    return function () { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  }

  class Renderer {
    constructor(canvas, game, images) {
      this.cv = canvas;
      this.ctx = canvas.getContext('2d');
      this.game = game;
      this.img = images;
      this.cfg = game.cfg;
      this.T = game.T;
      this.hover = null;      // {c, r}
      this.selected = null;   // Tower
      this.placing = null;    // tower type
      this.bg = this.buildBackground();
    }

    /* 換關卡時重畫背景 */
    rebuild() {
      this.selected = null; this.placing = null; this.hover = null;
      this.bg = this.buildBackground();
      this.hasteMarks = this.buildHasteMarks();
    }

    /* ----- 靜態背景（地面、道路、地形、裝飾）只畫一次 ----- */
    buildBackground() {
      const { COLS, ROWS } = this.cfg, T = this.T, g = this.game;
      const volcano = g.lv.theme === 'volcano';
      const c = document.createElement('canvas');
      c.width = COLS * T; c.height = ROWS * T;
      const x = c.getContext('2d');
      const rnd = seeded(20261221 + g.levelIndex * 7);

      // 地面
      for (let r = 0; r < ROWS; r++) {
        for (let col = 0; col < COLS; col++) {
          x.fillStyle = volcano ? ((col + r) % 2 ? '#4a3b36' : '#453630') : ((col + r) % 2 ? '#6aab4a' : '#64a445');
          x.fillRect(col * T, r * T, T, T);
        }
      }
      if (volcano) {
        // 岩石紋理與熔岩裂縫
        for (let i = 0; i < 500; i++) {
          x.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,.18)' : 'rgba(255,255,255,.05)';
          x.beginPath(); x.ellipse(rnd() * c.width, rnd() * c.height, 1 + rnd() * 3, 1 + rnd() * 2, rnd() * 3, 0, 7); x.fill();
        }
        x.lineCap = 'round';
        for (let i = 0; i < 26; i++) {
          let px = rnd() * c.width, py = rnd() * c.height;
          x.strokeStyle = 'rgba(255,110,30,.55)'; x.lineWidth = 1.5 + rnd() * 1.5;
          x.shadowColor = '#ff6d00'; x.shadowBlur = 6;
          x.beginPath(); x.moveTo(px, py);
          for (let k = 0; k < 4; k++) { px += (rnd() - 0.5) * 30; py += (rnd() - 0.5) * 30; x.lineTo(px, py); }
          x.stroke();
        }
        x.shadowBlur = 0;
        // 灰燼
        for (let i = 0; i < 80; i++) {
          x.fillStyle = 'rgba(200,190,180,.25)';
          x.beginPath(); x.arc(rnd() * c.width, rnd() * c.height, 1 + rnd(), 0, 7); x.fill();
        }
      } else {
        x.strokeStyle = 'rgba(40,90,30,.45)';
        x.lineWidth = 1.5;
        for (let i = 0; i < 700; i++) {
          const px = rnd() * c.width, py = rnd() * c.height;
          x.beginPath(); x.moveTo(px, py); x.lineTo(px + (rnd() - 0.5) * 3, py - 4 - rnd() * 3); x.stroke();
        }
        const flowers = ['#fff59d', '#f8bbd0', '#ffffff', '#b3e5fc'];
        for (let i = 0; i < 70; i++) {
          const px = rnd() * c.width, py = rnd() * c.height;
          x.fillStyle = flowers[i % flowers.length];
          for (let k = 0; k < 4; k++) {
            x.beginPath(); x.arc(px + Math.cos(k * 1.57) * 2.2, py + Math.sin(k * 1.57) * 2.2, 1.6, 0, 7); x.fill();
          }
          x.fillStyle = '#ffb300'; x.beginPath(); x.arc(px, py, 1.2, 0, 7); x.fill();
        }
      }

      // 道路（每條路線）
      const roadCols = volcano ? ['#2b1d18', '#6d5a50', '#8a7566'] : ['#5b4326', '#a77d4b', '#c9a26b'];
      const stroke = (pts, w, col) => {
        x.strokeStyle = col; x.lineWidth = w; x.lineJoin = 'round'; x.lineCap = 'butt';
        x.beginPath(); x.moveTo(pts[0].x, pts[0].y);
        for (const p of pts) x.lineTo(p.x, p.y);
        x.stroke();
      };
      [[T + 8, 0], [T + 2, 1], [T - 6, 2]].forEach(([w, ci]) => g.paths.forEach(p => stroke(p.pts, w, roadCols[ci])));
      for (const path of g.paths) {
        for (let i = 0; i < 200; i++) {
          const p = path.pos(rnd() * path.length);
          x.fillStyle = volcano ? (rnd() < 0.5 ? 'rgba(40,30,25,.6)' : 'rgba(180,160,140,.4)') : (rnd() < 0.5 ? 'rgba(120,88,50,.6)' : 'rgba(235,210,160,.6)');
          x.beginPath();
          x.ellipse(p.x + (rnd() - 0.5) * (T - 10), p.y + (rnd() - 0.5) * (T - 10), 1 + rnd() * 2, 1 + rnd() * 1.5, 0, 0, 7);
          x.fill();
        }
      }

      // 熔岩加速路段
      for (const k of g.haste) {
        const [hc, hr] = k.split(',').map(Number);
        const grd = x.createRadialGradient((hc + .5) * T, (hr + .5) * T, 2, (hc + .5) * T, (hr + .5) * T, T * 0.6);
        grd.addColorStop(0, 'rgba(255,170,40,.85)'); grd.addColorStop(1, 'rgba(200,40,0,.35)');
        x.fillStyle = grd;
        x.fillRect(hc * T + 3, hr * T + 3, T - 6, T - 6);
      }

      // 不能蓋的格子：草原畫灌木、熔岩畫岩石
      const bush = (bx, by, s) => {
        x.fillStyle = 'rgba(0,0,0,.2)'; x.beginPath(); x.ellipse(bx, by + s * 0.6, s, s * 0.35, 0, 0, 7); x.fill();
        x.fillStyle = '#2e7d32';
        for (const [ox, oy, rr] of [[-0.5, 0, 0.6], [0.5, 0, 0.6], [0, -0.4, 0.7]]) {
          x.beginPath(); x.arc(bx + ox * s, by + oy * s, rr * s, 0, 7); x.fill();
        }
        x.fillStyle = '#43a047'; x.beginPath(); x.arc(bx - s * 0.15, by - s * 0.55, s * 0.35, 0, 7); x.fill();
      };
      const rock = (bx, by, s) => {
        x.fillStyle = 'rgba(0,0,0,.3)'; x.beginPath(); x.ellipse(bx, by + s * 0.7, s * 1.1, s * 0.35, 0, 0, 7); x.fill();
        x.fillStyle = '#5d4e48'; x.strokeStyle = '#211814'; x.lineWidth = 2;
        x.beginPath(); x.moveTo(bx - s, by + s * 0.6); x.lineTo(bx - s * 0.7, by - s * 0.4); x.lineTo(bx - s * 0.1, by - s);
        x.lineTo(bx + s * 0.8, by - s * 0.5); x.lineTo(bx + s, by + s * 0.6); x.closePath(); x.fill(); x.stroke();
        x.strokeStyle = 'rgba(255,120,40,.8)'; x.lineWidth = 1.5;
        x.beginPath(); x.moveTo(bx - s * 0.3, by - s * 0.5); x.lineTo(bx, by); x.lineTo(bx + s * 0.3, by + s * 0.2); x.stroke();
      };
      for (const k of g.blocked) {
        const [bc, br] = k.split(',').map(Number);
        (volcano ? rock : bush)((bc + 0.5) * T, (br + 0.5) * T, 12);
      }

      // 符文地
      for (const k of g.runes) {
        const [rc, rr] = k.split(',').map(Number), cx = (rc + .5) * T, cy = (rr + .5) * T;
        x.fillStyle = 'rgba(80,200,255,.18)'; x.fillRect(rc * T + 1, rr * T + 1, T - 2, T - 2);
        x.strokeStyle = '#7fe3ff'; x.lineWidth = 2; x.shadowColor = '#40c4ff'; x.shadowBlur = 8;
        x.beginPath(); x.arc(cx, cy, T * 0.38, 0, 7); x.stroke();
        x.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = i * Math.PI / 3 - Math.PI / 2;
          x[i ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * T * 0.3, cy + Math.sin(a) * T * 0.3);
        }
        x.closePath(); x.stroke();
        x.shadowBlur = 0;
      }

      // 淡淡格線
      x.strokeStyle = volcano ? 'rgba(0,0,0,.12)' : 'rgba(0,0,0,.05)'; x.lineWidth = 1;
      for (let col = 1; col < COLS; col++) { x.beginPath(); x.moveTo(col * T, 0); x.lineTo(col * T, c.height); x.stroke(); }
      for (let r = 1; r < ROWS; r++) { x.beginPath(); x.moveTo(0, r * T); x.lineTo(c.width, r * T); x.stroke(); }
      return c;
    }

    /* 加速路段的箭頭位置與方向 */
    buildHasteMarks() {
      const g = this.game, T = this.T, marks = [], seen = new Set();
      for (const path of g.paths) {
        for (let d = 0; d < path.length; d += 4) {
          const p = path.pos(d), k = Math.floor(p.x / T) + ',' + Math.floor(p.y / T);
          if (!g.haste.has(k) || seen.has(k)) continue;
          const [c, r] = k.split(',').map(Number);
          const q = path.pos(d + 8);
          seen.add(k);
          marks.push({ x: (c + .5) * T, y: (r + .5) * T, a: Math.atan2(q.y - p.y, q.x - p.x) });
        }
      }
      return marks;
    }

    /* ----- 每一幀 ----- */
    draw() {
      const ctx = this.ctx, g = this.game, T = this.T, now = performance.now() / 1000;
      if (!this.hasteMarks) this.hasteMarks = this.buildHasteMarks();
      ctx.clearRect(0, 0, this.cv.width, this.cv.height);
      ctx.drawImage(this.bg, 0, 0);

      // 加速路段的流動箭頭
      ctx.save();
      for (const m of this.hasteMarks) {
        ctx.save();
        ctx.translate(m.x, m.y); ctx.rotate(m.a);
        const off = ((now * 30) % 16) - 8;
        ctx.globalAlpha = 0.85; ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = 3; ctx.lineCap = 'round';
        for (const o of [-6, 6]) {
          ctx.beginPath(); ctx.moveTo(o + off - 4, -6); ctx.lineTo(o + off + 2, 0); ctx.lineTo(o + off - 4, 6); ctx.stroke();
        }
        ctx.restore();
      }
      ctx.restore();

      // 符文地脈動
      const pulse = 0.25 + Math.sin(now * 3) * 0.15;
      ctx.fillStyle = `rgba(127,227,255,${pulse})`;
      for (const k of g.runes) {
        const [rc, rr] = k.split(',').map(Number);
        ctx.beginPath(); ctx.arc((rc + .5) * T, (rr + .5) * T, 5, 0, 7); ctx.fill();
      }

      // 傳送門（每條路線的起點）
      for (const path of g.paths) {
        const start = path.pos(T * 1.2);
        ctx.save();
        ctx.translate(start.x - T * 0.6, start.y);
        ctx.rotate(now * 1.5);
        ctx.globalAlpha = 0.95;
        ctx.drawImage(this.img.portal, -26, -26, 52, 52);
        ctx.restore();
      }

      // 放置預覽
      if (this.placing && this.hover) this.drawPlacement();

      // 選取的塔：射程
      if (this.selected) this.drawRange(this.selected.x, this.selected.y, this.selected.stats.range, 'rgba(255,255,255,.12)', 'rgba(255,255,255,.7)');

      // 塔
      for (const t of g.towers) this.drawTower(t, now);

      // 怪物（地面先、飛行後；同層依 y 排序）
      const sorted = g.enemies.filter(e => e.alive).sort((a, b) => (a.def.flying - b.def.flying) || (a.y - b.y));
      for (const e of sorted) this.drawEnemy(e, now);

      // 城堡（終點），蓋在怪物上面 → 怪物走進城門
      const last = g.path.pts[g.path.pts.length - 1];
      ctx.drawImage(this.img.castle, last.x - T * 3, last.y - 62, 84, 84);

      for (const p of g.projectiles) this.drawProjectile(p);
      for (const f of g.fx) this.drawFx(f);
      for (const h of g.hazards) this.drawHazard(h, now);

      this.drawBossBar();
    }

    /* 隕石警告：紅色圈逐漸收縮，中間陰影變大 */
    drawHazard(h, now) {
      const ctx = this.ctx, k = Math.min(1, h.t / h.warn);
      ctx.save();
      ctx.globalAlpha = 0.25 + 0.2 * Math.sin(now * 14);
      ctx.fillStyle = '#ff3d00';
      ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, 7); ctx.fill();
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = '#ff6e40'; ctx.lineWidth = 3; ctx.setLineDash([8, 6]);
      ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, 7); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#ffd180'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(h.x, h.y, h.r * 0.9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); ctx.stroke();
      ctx.fillStyle = 'rgba(0,0,0,.45)';
      ctx.beginPath(); ctx.ellipse(h.x, h.y, h.r * 0.5 * k, h.r * 0.25 * k, 0, 0, 7); ctx.fill();
      // 掉落中的隕石
      const fy = h.y - (1 - k) * 260;
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(255,140,0,.5)';
      ctx.beginPath(); ctx.moveTo(h.x - 9, fy - 30); ctx.lineTo(h.x + 9, fy - 30); ctx.lineTo(h.x, fy); ctx.fill();
      ctx.fillStyle = '#5d4037'; ctx.strokeStyle = '#ff6d00'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(h.x, fy, 10, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffccbc'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('⚠ ' + Math.max(0, h.warn - h.t).toFixed(1), h.x, h.y + h.r + 14);
      ctx.restore();
    }

    drawRange(x, y, range, fill, line) {
      const ctx = this.ctx;
      ctx.beginPath();
      ctx.arc(x, y, range * this.T, 0, Math.PI * 2);
      ctx.fillStyle = fill; ctx.fill();
      ctx.setLineDash([6, 5]); ctx.strokeStyle = line; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.setLineDash([]);
    }

    drawPlacement() {
      const ctx = this.ctx, T = this.T, { c, r } = this.hover, g = this.game;
      if (!g.inBounds(c, r)) return;
      const def = this.cfg.TOWERS[this.placing];
      const ok = g.canPlace(c, r) && g.gold >= def.cost;
      ctx.fillStyle = ok ? 'rgba(80,255,120,.35)' : 'rgba(255,60,60,.4)';
      ctx.fillRect(c * T, r * T, T, T);
      this.drawRange((c + 0.5) * T, (r + 0.5) * T, def.levels[0].range,
        ok ? 'rgba(120,255,150,.12)' : 'rgba(255,80,80,.1)', ok ? 'rgba(160,255,180,.8)' : 'rgba(255,120,120,.8)');
      ctx.globalAlpha = 0.6;
      ctx.drawImage(this.img['tower_' + this.placing], (c + 0.5) * T - 22, (r + 0.5) * T - 28, 44, 44);
      ctx.globalAlpha = 1;
    }

    drawTower(t, now) {
      const ctx = this.ctx;
      const size = 42 + t.level * 5;
      // 滿級光環
      if (t.level >= t.maxLevel) {
        const pulse = 0.5 + Math.sin(now * 3 + t.id) * 0.2;
        const grd = ctx.createRadialGradient(t.x, t.y, 4, t.x, t.y, 28);
        grd.addColorStop(0, t.def.color); grd.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = pulse; ctx.fillStyle = grd;
        ctx.beginPath(); ctx.arc(t.x, t.y, 28, 0, 7); ctx.fill();
        ctx.globalAlpha = 1;
      }
      if (t === this.selected) {
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
        ctx.strokeRect(t.c * this.T + 1, t.r * this.T + 1, this.T - 2, this.T - 2);
      }
      const recoil = t.flash > 0 ? 2 : 0;
      const stunned = t.stunT > 0;
      if (stunned) ctx.filter = 'grayscale(1) brightness(.6)';
      ctx.drawImage(this.img['tower_' + t.type], t.x - size / 2, t.y - size + 18 + recoil, size, size);
      ctx.filter = 'none';
      if (stunned) {
        ctx.strokeStyle = 'rgba(206,147,216,.9)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(t.x, t.y - 6, 16 + Math.sin(now * 8) * 2, 0, 7); ctx.stroke();
        ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
        ctx.fillStyle = '#e1bee7'; ctx.fillText('封印', t.x, t.y - size + 14);
      }
      if (t.rune) {
        ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
        ctx.fillStyle = '#7fe3ff'; ctx.fillText('✦', t.x + 15, t.y - 14);
      }
      // 等級星星
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      const stars = '★'.repeat(t.level + 1);
      ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillText(stars, t.x + 1, t.y + 18);
      ctx.fillStyle = '#ffd84d'; ctx.fillText(stars, t.x, t.y + 17);
    }

    drawEnemy(e, now) {
      const ctx = this.ctx, s = e.def.size, w = s * 2.3;
      const fly = e.def.flying;
      const bob = Math.sin(now * (fly ? 10 : 7) + e.id) * (fly ? 3 : 1.5);
      const lift = fly ? 16 : 0;

      // 加速中：火焰殘影
      if (e.hasted) {
        ctx.fillStyle = 'rgba(255,120,20,.45)';
        for (let i = 1; i <= 3; i++) {
          ctx.beginPath(); ctx.arc(e.x - e.dir * i * 7, e.y - lift - s * 0.3, s * (0.7 - i * 0.15), 0, 7); ctx.fill();
        }
      }
      // 影子
      ctx.fillStyle = 'rgba(0,0,0,.28)';
      ctx.beginPath(); ctx.ellipse(e.x, e.y + s * 0.55, s * (fly ? 0.55 : 0.85), s * 0.28, 0, 0, 7); ctx.fill();

      // Boss 光環
      if (e.def.boss) {
        ctx.globalAlpha = 0.35 + Math.sin(now * 4) * 0.1;
        ctx.fillStyle = e.enraged ? '#ff1744' : e.phase2 ? '#d500f9' : '#ffd84d';
        ctx.beginPath(); ctx.ellipse(e.x, e.y + s * 0.5, s * 1.1, s * 0.4, 0, 0, 7); ctx.fill();
        ctx.globalAlpha = 1;
      }

      ctx.save();
      ctx.translate(e.x, e.y - lift + bob - s * 0.35);
      if (e.dir < 0) ctx.scale(-1, 1);
      if (e.hitT > 0) ctx.filter = 'brightness(2.2)';
      ctx.drawImage(this.img['enemy_' + e.type], -w / 2, -w / 2, w, w);
      ctx.filter = 'none';
      ctx.restore();

      // 暗影護盾
      if (e.shieldT > 0) {
        const cy = e.y - lift - s * 0.35;
        ctx.save();
        ctx.globalAlpha = 0.35 + Math.sin(now * 10) * 0.1;
        ctx.fillStyle = '#7c4dff';
        ctx.beginPath(); ctx.arc(e.x, cy, s * 1.35, 0, 7); ctx.fill();
        ctx.globalAlpha = 0.9; ctx.strokeStyle = '#e040fb'; ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i <= 6; i++) {
          const a = i * Math.PI / 3 + now;
          ctx[i ? 'lineTo' : 'moveTo'](e.x + Math.cos(a) * s * 1.35, cy + Math.sin(a) * s * 1.35);
        }
        ctx.stroke();
        ctx.restore();
      }

      // 緩速效果
      if (e.slowF > 0) {
        ctx.fillStyle = 'rgba(127,227,255,.35)';
        ctx.beginPath(); ctx.arc(e.x, e.y - lift - s * 0.35, s * 0.95, 0, 7); ctx.fill();
      }

      // 血條
      if (!e.def.boss && e.hp < e.maxHp) {
        const bw = s * 2, by = e.y - lift - s * 1.6;
        ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(e.x - bw / 2 - 1, by - 1, bw + 2, 5);
        const k = Math.max(0, e.hp / e.maxHp);
        ctx.fillStyle = k > 0.5 ? '#66e36d' : k > 0.25 ? '#ffd84d' : '#ff5252';
        ctx.fillRect(e.x - bw / 2, by, bw * k, 3);
      }
    }

    drawProjectile(p) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      if (p.kind === 'arrow') {
        ctx.strokeStyle = '#6d4c41'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-10, 0); ctx.lineTo(4, 0); ctx.stroke();
        ctx.fillStyle = '#cfd8dc'; ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(3, -3); ctx.lineTo(3, 3); ctx.fill();
        ctx.strokeStyle = '#e53935'; ctx.beginPath(); ctx.moveTo(-10, -2); ctx.lineTo(-7, 0); ctx.lineTo(-10, 2); ctx.stroke();
      } else if (p.kind === 'shell') {
        ctx.fillStyle = '#212121'; ctx.beginPath(); ctx.arc(0, 0, 6, 0, 7); ctx.fill();
        ctx.fillStyle = '#757575'; ctx.beginPath(); ctx.arc(-2, -2, 2, 0, 7); ctx.fill();
        ctx.fillStyle = 'rgba(255,140,40,.7)'; ctx.beginPath(); ctx.arc(-8, 0, 3, 0, 7); ctx.fill();
      } else if (p.kind === 'ice') {
        ctx.shadowColor = '#7fe3ff'; ctx.shadowBlur = 10;
        ctx.fillStyle = '#c9f6ff';
        ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(0, -4); ctx.lineTo(-8, 0); ctx.lineTo(0, 4); ctx.fill();
      }
      ctx.restore();
    }

    drawFx(f) {
      const ctx = this.ctx, k = f.t / f.life;
      ctx.save();
      switch (f.kind) {
        case 'beam': {
          ctx.globalAlpha = 1 - k;
          ctx.shadowColor = f.color; ctx.shadowBlur = 14;
          ctx.strokeStyle = f.color; ctx.lineWidth = 6 + f.level * 2; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(f.x1, f.y1); ctx.lineTo(f.x2, f.y2); ctx.stroke();
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(f.x1, f.y1); ctx.lineTo(f.x2, f.y2); ctx.stroke();
          break;
        }
        case 'explosion': {
          ctx.globalAlpha = 1 - k;
          ctx.fillStyle = 'rgba(255,160,50,.55)';
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.4 + k * 0.6), 0, 7); ctx.fill();
          ctx.fillStyle = 'rgba(255,240,150,.8)';
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 0.35 * (1 - k), 0, 7); ctx.fill();
          break;
        }
        case 'frost': {
          ctx.globalAlpha = 1 - k;
          ctx.strokeStyle = '#bff4ff'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.3 + k * 0.7), 0, 7); ctx.stroke();
          ctx.fillStyle = 'rgba(127,227,255,.25)'; ctx.fill();
          break;
        }
        case 'death': {
          ctx.globalAlpha = 1 - k;
          ctx.fillStyle = '#eeeeee';
          for (let i = 0; i < 6; i++) {
            const a = i * 1.047, d = f.r * (0.3 + k * 1.2);
            ctx.beginPath(); ctx.arc(f.x + Math.cos(a) * d, f.y + Math.sin(a) * d - k * 8, f.r * 0.3 * (1 - k) + 1, 0, 7); ctx.fill();
          }
          break;
        }
        case 'summon': {
          ctx.globalAlpha = 1 - k;
          ctx.strokeStyle = '#e040fb'; ctx.lineWidth = 4;
          ctx.beginPath(); ctx.arc(f.x, f.y, 10 + k * 50, 0, 7); ctx.stroke();
          break;
        }
        case 'silence': {
          ctx.globalAlpha = 1 - k;
          ctx.fillStyle = 'rgba(74,20,140,.3)';
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.2 + k * 0.8), 0, 7); ctx.fill();
          ctx.strokeStyle = '#e040fb'; ctx.lineWidth = 5;
          ctx.stroke();
          break;
        }
        case 'meteor': {
          ctx.globalAlpha = 1 - k;
          ctx.fillStyle = 'rgba(255,110,0,.6)';
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.5 + k * 0.7), 0, 7); ctx.fill();
          ctx.fillStyle = 'rgba(255,230,120,.9)';
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 0.45 * (1 - k), 0, 7); ctx.fill();
          ctx.fillStyle = '#4e342e';
          for (let i = 0; i < 8; i++) {
            const a = i * 0.785, d = f.r * (0.3 + k * 1.1);
            ctx.beginPath(); ctx.arc(f.x + Math.cos(a) * d, f.y + Math.sin(a) * d - k * 10, 4 * (1 - k) + 1, 0, 7); ctx.fill();
          }
          break;
        }
        case 'levelup': {
          ctx.globalAlpha = 1 - k;
          ctx.strokeStyle = '#ffd84d'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(f.x, f.y, 10 + k * 30, 0, 7); ctx.stroke();
          ctx.fillStyle = '#ffd84d'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
          ctx.fillText('LEVEL UP', f.x, f.y - 30 - k * 14);
          break;
        }
        case 'text': {
          ctx.globalAlpha = 1 - k * k;
          ctx.font = (f.big ? 'bold 20px' : 'bold 13px') + ' sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)';
          ctx.strokeText(f.text, f.x, f.y - k * 24);
          ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y - k * 24);
          break;
        }
      }
      ctx.restore();
    }

    drawBossBar() {
      const bosses = this.game.bosses;
      if (!bosses.length) return;
      const ctx = this.ctx, W = this.cv.width;
      bosses.forEach((b, i) => {
        const bw = 360, x = (W - bw) / 2, y = 10 + i * 34;
        ctx.fillStyle = 'rgba(0,0,0,.65)';
        ctx.fillRect(x - 6, y - 4, bw + 12, 30);
        ctx.fillStyle = '#3a0d0d'; ctx.fillRect(x, y + 12, bw, 10);
        ctx.fillStyle = b.shieldT > 0 ? '#b388ff' : b.enraged || b.phase2 ? '#ff1744' : '#e53935';
        ctx.fillRect(x, y + 12, bw * Math.max(0, b.hp / b.maxHp), 10);
        ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = '#ffd84d';
        const tags = (b.phase2 ? '【第二型態】' : '') + (b.shieldT > 0 ? '【護盾】' : '') + (b.enraged ? '【狂暴】' : '');
        ctx.fillText('BOSS  ' + b.def.name + ' ' + tags + '  漏掉 -' + (b.def.livesCost || this.cfg.BOSS_LIVES_COST || 1) + '❤', x, y + 8);
        ctx.textAlign = 'right'; ctx.fillStyle = '#fff';
        ctx.fillText(Math.ceil(b.hp) + ' / ' + b.maxHp, x + bw, y + 8);
      });
    }
  }

  return { Renderer };
})();
