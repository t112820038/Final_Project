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
      this._routeKey = null;
      this.leak = null;
      this.bg = this.buildBackground();
      this.hasteMarks = this.buildHasteMarks();
    }

    /* ----- 靜態背景（地面、道路、地形、裝飾）只畫一次 ----- */
    buildBackground() {
      const { COLS, ROWS } = this.cfg, T = this.T, g = this.game;
      const volcano = g.lv.theme === 'volcano', grave = g.lv.theme === 'graveyard';
      const c = document.createElement('canvas');
      c.width = COLS * T; c.height = ROWS * T;
      const x = c.getContext('2d');
      const rnd = seeded(20261221 + g.levelIndex * 7);

      // 地面
      for (let r = 0; r < ROWS; r++) {
        for (let col = 0; col < COLS; col++) {
          x.fillStyle = volcano ? ((col + r) % 2 ? '#4a3b36' : '#453630')
            : grave ? ((col + r) % 2 ? '#34423c' : '#303d37')
            : ((col + r) % 2 ? '#6aab4a' : '#64a445');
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
      } else if (grave) {
        // 枯草與骨頭
        x.strokeStyle = 'rgba(150,160,130,.35)'; x.lineWidth = 1.5;
        for (let i = 0; i < 500; i++) {
          const px = rnd() * c.width, py = rnd() * c.height;
          x.beginPath(); x.moveTo(px, py); x.lineTo(px + (rnd() - 0.5) * 4, py - 3 - rnd() * 3); x.stroke();
        }
        x.strokeStyle = 'rgba(230,230,220,.55)'; x.lineWidth = 2; x.lineCap = 'round';
        for (let i = 0; i < 30; i++) {
          const px = rnd() * c.width, py = rnd() * c.height, a = rnd() * 3;
          x.beginPath(); x.moveTo(px - Math.cos(a) * 5, py - Math.sin(a) * 5); x.lineTo(px + Math.cos(a) * 5, py + Math.sin(a) * 5); x.stroke();
        }
        for (let i = 0; i < 40; i++) {
          x.fillStyle = 'rgba(105,240,174,.25)';
          x.beginPath(); x.arc(rnd() * c.width, rnd() * c.height, 1 + rnd() * 1.5, 0, 7); x.fill();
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
      const roadCols = volcano ? ['#2b1d18', '#6d5a50', '#8a7566'] : grave ? ['#14191a', '#4a5052', '#626a6c'] : ['#5b4326', '#a77d4b', '#c9a26b'];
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
          x.fillStyle = (volcano || grave) ? (rnd() < 0.5 ? 'rgba(20,20,20,.5)' : 'rgba(180,180,170,.35)') : (rnd() < 0.5 ? 'rgba(120,88,50,.6)' : 'rgba(235,210,160,.6)');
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
      const tomb = (bx, by, s) => {
        x.fillStyle = 'rgba(0,0,0,.35)'; x.beginPath(); x.ellipse(bx, by + s * 0.8, s, s * 0.3, 0, 0, 7); x.fill();
        x.fillStyle = '#8d9599'; x.strokeStyle = '#2c3133'; x.lineWidth = 2;
        x.beginPath(); x.moveTo(bx - s * 0.7, by + s * 0.8); x.lineTo(bx - s * 0.7, by - s * 0.3);
        x.arc(bx, by - s * 0.3, s * 0.7, Math.PI, 0); x.lineTo(bx + s * 0.7, by + s * 0.8); x.closePath(); x.fill(); x.stroke();
        x.strokeStyle = '#4d5559'; x.lineWidth = 2;
        x.beginPath(); x.moveTo(bx, by - s * 0.6); x.lineTo(bx, by + s * 0.2); x.moveTo(bx - s * 0.3, by - s * 0.3); x.lineTo(bx + s * 0.3, by - s * 0.3); x.stroke();
        x.fillStyle = '#5d7a4a'; x.fillRect(bx - s * 0.8, by + s * 0.65, s * 1.6, s * 0.2);
      };
      for (const k of g.blocked) {
        const [bc, br] = k.split(',').map(Number);
        (volcano ? rock : grave ? tomb : bush)((bc + 0.5) * T, (br + 0.5) * T, 12);
      }
      // 迷霧區底色
      for (const k of g.fog) {
        const [fc, fr] = k.split(',').map(Number);
        x.fillStyle = 'rgba(170,160,200,.16)'; x.fillRect(fc * T, fr * T, T, T);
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
      x.strokeStyle = (volcano || grave) ? 'rgba(0,0,0,.12)' : 'rgba(0,0,0,.05)'; x.lineWidth = 1;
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

      // 關閉的路線（機關閘門）
      this.drawRoutes(now);

      // 傳送門（每條路線的起點，重複的只畫一次）
      const portals = new Set();
      for (const path of g.paths) {
        const a = path.pts[0], b = path.pts[1], len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const px = a.x + (b.x - a.x) / len * T * 1.1, py = a.y + (b.y - a.y) / len * T * 1.1;
        const key = Math.round(px) + ',' + Math.round(py);
        if (portals.has(key)) continue;
        portals.add(key);
        ctx.save();
        ctx.translate(px, py);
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

      // 迷霧（飄動）
      if (g.fog.size) {
        ctx.save();
        for (const k of g.fog) {
          const [fc, fr] = k.split(',').map(Number);
          const ox = Math.sin(now * 0.7 + fc * 1.3 + fr) * 6, oy = Math.cos(now * 0.5 + fr * 1.7) * 4;
          ctx.fillStyle = 'rgba(200,195,225,.22)';
          ctx.beginPath(); ctx.ellipse((fc + .5) * T + ox, (fr + .5) * T + oy, T * 0.75, T * 0.45, 0, 0, 7); ctx.fill();
        }
        ctx.restore();
      }

      // 怪物（地面先、飛行後；同層依 y 排序）
      const sorted = g.enemies.filter(e => e.alive).sort((a, b) => (a.def.flying - b.def.flying) || (a.y - b.y));
      for (const e of sorted) this.drawEnemy(e, now);

      // 城堡（終點），蓋在怪物上面 → 怪物走進城門
      const last = g.path.pts[g.path.pts.length - 1];
      ctx.drawImage(this.img.castle, last.x - T * 3, last.y - 62, 84, 84);

      for (const p of g.projectiles) this.drawProjectile(p);
      for (const f of g.fx) this.drawFx(f);
      for (const h of g.hazards) this.drawHazard(h, now);
      this.drawBloodMoon(now);

      this.drawBossBar();
      this.drawLeakFx();
    }

    /* 第三關的機關閘門：未開放的墓道變暗並畫上柵欄 */
    drawRoutes(now) {
      const g = this.game, T = this.T, ctx = this.ctx;
      if (!g.lv.ROUTES) return;
      const active = g.waveActive ? g.active : g.routesFor(g.waveIndex + 1);
      const key = active.join(',');
      if (this._routeKey !== key) {
        this._routeKey = key;
        const on = new Set();
        active.forEach(i => { for (const k of g.paths[i].tiles) on.add(k); });
        this._closed = [];
        this._gates = [];
        g.paths.forEach((p, i) => {
          if (active.includes(i)) return;
          let gate = null;
          for (let d = 0; d < p.length; d += 8) {
            const q = p.pos(d), k = Math.floor(q.x / T) + ',' + Math.floor(q.y / T);
            if (on.has(k) || !g.inBounds(...k.split(',').map(Number))) continue;
            if (!gate) gate = k;
          }
          for (const k of p.tiles) if (!on.has(k) && g.inBounds(...k.split(',').map(Number))) this._closed.push(k);
          if (gate) this._gates.push(gate);
        });
      }
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,.55)';
      for (const k of this._closed) { const [c, r] = k.split(',').map(Number); ctx.fillRect(c * T, r * T, T, T); }
      for (const k of this._gates) {
        const [c, r] = k.split(',').map(Number), x = c * T, y = r * T;
        ctx.fillStyle = '#3b2f2f'; ctx.fillRect(x + 2, y + 2, T - 4, T - 4);
        ctx.strokeStyle = '#b0a090'; ctx.lineWidth = 3;
        for (let i = 1; i <= 4; i++) { ctx.beginPath(); ctx.moveTo(x + i * T / 5, y + 3); ctx.lineTo(x + i * T / 5, y + T - 3); ctx.stroke(); }
        ctx.beginPath(); ctx.moveTo(x + 3, y + T / 2); ctx.lineTo(x + T - 3, y + T / 2); ctx.stroke();
        ctx.fillStyle = '#ff5252'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('封閉', x + T / 2, y - 3);
      }
      ctx.restore();
    }

    /* 血月：警告時畫面邊緣閃紅，發動時整個畫面染紅 */
    drawBloodMoon(now) {
      const g = this.game, ctx = this.ctx, W = this.cv.width, H = this.cv.height;
      if (g.bloodWarn > 0) {
        const a = 0.25 + 0.2 * Math.sin(now * 12);
        const grd = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.65);
        grd.addColorStop(0, 'rgba(180,0,0,0)'); grd.addColorStop(1, `rgba(200,0,0,${a})`);
        ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
      }
      if (g.bloodT > 0) {
        ctx.fillStyle = 'rgba(160,0,20,.18)'; ctx.fillRect(0, 0, W, H);
        ctx.save();
        ctx.shadowColor = '#ff1744'; ctx.shadowBlur = 25;
        ctx.fillStyle = '#d50000';
        ctx.beginPath(); ctx.arc(W - 50, 50, 26, 0, 7); ctx.fill();
        ctx.restore();
        ctx.fillStyle = '#ffcdd2'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('血月 ' + g.bloodT.toFixed(1), W - 50, 94);
      }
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
      const size = 42 + Math.min(t.level, 2) * 5 + (t.branchDef ? 6 : 0);
      // 滿級 / 轉職光環
      if (t.level >= t.maxLevel) {
        const br = t.branchDef, R = br ? 34 : 28;
        const pulse = 0.5 + Math.sin(now * 3 + t.id) * 0.2;
        const grd = ctx.createRadialGradient(t.x, t.y, 4, t.x, t.y, R);
        grd.addColorStop(0, t.color); grd.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = pulse; ctx.fillStyle = grd;
        ctx.beginPath(); ctx.arc(t.x, t.y, R, 0, 7); ctx.fill();
        if (br) {
          ctx.globalAlpha = 0.8; ctx.strokeStyle = br.color; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(t.x, t.y + 2, 19, now * 2, now * 2 + 4.5); ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      if (t === this.selected) {
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
        ctx.strokeRect(t.c * this.T + 1, t.r * this.T + 1, this.T - 2, this.T - 2);
      }
      const recoil = t.flash > 0 ? 2 : 0;
      const stunned = t.stunT > 0;
      if (stunned) ctx.filter = t.frozen ? 'saturate(0.3) brightness(1.3) hue-rotate(160deg)' : 'grayscale(1) brightness(.6)';
      if (!stunned && t.branchDef) ctx.filter = t.branch === 0 ? 'saturate(1.3) sepia(.25)' : 'saturate(1.5) hue-rotate(20deg)';
      ctx.drawImage(this.img['tower_' + t.type], t.x - size / 2, t.y - size + 18 + recoil, size, size);
      ctx.filter = 'none';
      if (stunned) {
        ctx.strokeStyle = 'rgba(206,147,216,.9)'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(t.x, t.y - 6, 16 + Math.sin(now * 8) * 2, 0, 7); ctx.stroke();
        ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
        ctx.fillStyle = t.frozen ? '#b2ebf2' : '#e1bee7'; ctx.fillText(t.frozen ? '冰凍' : '封印', t.x, t.y - size + 14);
      }
      if (t.fog) {
        ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
        ctx.fillStyle = '#c5cae9'; ctx.fillText('☁', t.x - 15, t.y - 14);
      }
      if (t.rune) {
        ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
        ctx.fillStyle = '#7fe3ff'; ctx.fillText('✦', t.x + 15, t.y - 14);
      }
      // 等級星星 / 轉職徽章
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      if (t.branchDef) {
        const br = t.branchDef;
        ctx.fillStyle = 'rgba(0,0,0,.75)';
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(t.x - 16, t.y + 9, 32, 13, 6) : ctx.rect(t.x - 16, t.y + 9, 32, 13); ctx.fill();
        ctx.strokeStyle = br.color; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = br.dmgType === 'magic' ? '#e1bee7' : '#ffccbc';
        ctx.fillText(br.glyph + (br.dmgType === 'magic' ? '魔' : '物'), t.x, t.y + 19);
      } else {
        const stars = '★'.repeat(t.level + 1);
        ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillText(stars, t.x + 1, t.y + 18);
        ctx.fillStyle = '#ffd84d'; ctx.fillText(stars, t.x, t.y + 17);
      }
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

      if (this.game.bloodT > 0) {
        ctx.fillStyle = 'rgba(255,23,68,.35)';
        ctx.beginPath(); ctx.arc(e.x, e.y - lift - s * 0.35, s * 1.05, 0, 7); ctx.fill();
      }
      ctx.save();
      ctx.translate(e.x, e.y - lift + bob - s * 0.35);
      if (e.dir < 0) ctx.scale(-1, 1);
      if (e.ethereal) ctx.globalAlpha = 0.3;
      if (e.reviveT > 0) { ctx.globalAlpha = 0.4 + 0.3 * Math.sin(now * 20); ctx.rotate(Math.PI / 2 * Math.min(1, e.reviveT)); }
      if (e.hitT > 0) ctx.filter = 'brightness(2.2)';
      ctx.drawImage(this.img['enemy_' + e.type], -w / 2, -w / 2, w, w);
      ctx.filter = 'none';
      ctx.restore();

      // 巫妖命匣
      if (e.phylT > 0) {
        ctx.save();
        ctx.globalAlpha = 0.4 + Math.sin(now * 8) * 0.15;
        ctx.strokeStyle = '#69f0ae'; ctx.lineWidth = 4; ctx.fillStyle = 'rgba(105,240,174,.25)';
        ctx.beginPath(); ctx.arc(e.x, e.y - s * 0.35, s * 1.4, 0, 7); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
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

      // 燃燒 / 擊暈 / 破甲
      if (e.burnT > 0) {
        ctx.fillStyle = 'rgba(255,87,34,.6)';
        for (let i = 0; i < 3; i++) {
          const fx = e.x + Math.sin(now * 9 + i * 2) * s * 0.5, fy = e.y - lift - s * 0.2 - ((now * 40 + i * 9) % 18);
          ctx.beginPath(); ctx.arc(fx, fy, 3, 0, 7); ctx.fill();
        }
      }
      if (e.stunT > 0) {
        ctx.fillStyle = '#fff59d'; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('✦✦', e.x, e.y - lift - s * 1.3);
      }
      if (e.shredT > 0) {
        ctx.fillStyle = '#ff7043'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('破甲', e.x, e.y + s * 0.95);
      }
      if (!e.def.boss && (e.pres >= 0.5 || e.mres >= 0.5)) {
        ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
        ctx.fillStyle = e.pres >= 0.5 ? '#ffb74d' : '#ce93d8';
        ctx.fillText(e.pres >= 0.5 ? '🛡物' : '🔮魔', e.x, e.y - lift - s * 1.75);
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
      } else if (p.kind === 'bolt') {
        ctx.shadowColor = '#ff7043'; ctx.shadowBlur = 8;
        ctx.strokeStyle = '#ffccbc'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(-18, 0); ctx.lineTo(6, 0); ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(11, 0); ctx.lineTo(4, -4); ctx.lineTo(4, 4); ctx.fill();
      } else if (p.kind === 'arcane') {
        ctx.shadowColor = '#b388ff'; ctx.shadowBlur = 12;
        ctx.fillStyle = '#e1bee7';
        ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-3, -4); ctx.lineTo(-9, 0); ctx.lineTo(-3, 4); ctx.fill();
      } else if (p.kind === 'fireball') {
        ctx.shadowColor = '#ff1744'; ctx.shadowBlur = 16;
        ctx.fillStyle = 'rgba(255,87,34,.7)'; ctx.beginPath(); ctx.arc(-6, 0, 6, 0, 7); ctx.fill();
        ctx.fillStyle = '#ffeb3b'; ctx.beginPath(); ctx.arc(0, 0, 6, 0, 7); ctx.fill();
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
          ctx.strokeStyle = f.color; ctx.lineWidth = f.chain ? 4 : 6 + Math.min(f.level, 2) * 2; ctx.lineCap = 'round';
          // 連鎖閃電畫成鋸齒
          const pts = [[f.x1, f.y1]];
          if (f.level > 2) {
            for (let i = 1; i < 6; i++) {
              const q = i / 6, nx = -(f.y2 - f.y1), ny = f.x2 - f.x1, L = Math.hypot(nx, ny) || 1, j = (Math.random() - 0.5) * 16;
              pts.push([f.x1 + (f.x2 - f.x1) * q + nx / L * j, f.y1 + (f.y2 - f.y1) * q + ny / L * j]);
            }
          }
          pts.push([f.x2, f.y2]);
          const line = () => { ctx.beginPath(); pts.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y)); ctx.stroke(); };
          line();
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; line();
          break;
        }
        case 'smite': {
          ctx.globalAlpha = 1 - k;
          ctx.fillStyle = 'rgba(255,213,79,.35)';
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.5 + k * 0.6), 0, 7); ctx.fill();
          ctx.strokeStyle = '#fff59d'; ctx.lineWidth = 4; ctx.stroke();
          // 從天而降的光柱
          const grd = ctx.createLinearGradient(f.x, f.y - 120, f.x, f.y);
          grd.addColorStop(0, 'rgba(255,248,225,0)'); grd.addColorStop(1, 'rgba(255,236,179,.9)');
          ctx.fillStyle = grd; ctx.fillRect(f.x - 10 * (1 - k), f.y - 120, 20 * (1 - k), 120);
          break;
        }
        case 'blizzard': {
          ctx.globalAlpha = 0.5 * (1 - k);
          ctx.strokeStyle = '#e0f7fa'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 7); ctx.stroke();
          ctx.fillStyle = '#ffffff';
          for (let i = 0; i < 14; i++) {
            const a = i * 0.449 + f.x, d = f.r * ((i * 0.37 + k) % 1);
            ctx.beginPath(); ctx.arc(f.x + Math.cos(a) * d, f.y + Math.sin(a) * d, 2, 0, 7); ctx.fill();
          }
          break;
        }
        case 'fire': {
          ctx.globalAlpha = 1 - k;
          ctx.fillStyle = 'rgba(255,61,0,.5)';
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.4 + k * 0.6), 0, 7); ctx.fill();
          ctx.fillStyle = 'rgba(255,235,59,.8)';
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 0.3 * (1 - k), 0, 7); ctx.fill();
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
        case 'nova': {
          ctx.globalAlpha = 1 - k;
          ctx.fillStyle = 'rgba(128,222,234,.3)';
          ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.2 + k * 0.8), 0, 7); ctx.fill();
          ctx.strokeStyle = '#e0f7fa'; ctx.lineWidth = 5; ctx.stroke();
          for (let i = 0; i < 12; i++) {
            const a = i * Math.PI / 6, d = f.r * (0.2 + k * 0.8);
            ctx.fillStyle = '#b2ebf2';
            ctx.beginPath(); ctx.moveTo(f.x + Math.cos(a) * d, f.y + Math.sin(a) * d);
            ctx.lineTo(f.x + Math.cos(a + 0.1) * (d - 12), f.y + Math.sin(a + 0.1) * (d - 12));
            ctx.lineTo(f.x + Math.cos(a - 0.1) * (d - 12), f.y + Math.sin(a - 0.1) * (d - 12)); ctx.fill();
          }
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
          ctx.strokeStyle = f.color || '#ffd84d'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(f.x, f.y, 10 + k * 30, 0, 7); ctx.stroke();
          if (!f.color) {
            ctx.fillStyle = '#ffd84d'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
            ctx.fillText('LEVEL UP', f.x, f.y - 30 - k * 14);
          }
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

    /* 漏怪畫面回饋：小怪 → 淡淡的紅邊；Boss → 整個畫面紅光連閃 4 下＋大字警告 */
    leakFx(boss, name, cost) {
      this.leak = { boss, name, cost, t0: performance.now() / 1000 };
    }
    drawLeakFx() {
      if (!this.leak) return;
      const ctx = this.ctx, W = this.cv.width, H = this.cv.height;
      const k = performance.now() / 1000 - this.leak.t0;
      const life = this.leak.boss ? 2.2 : 0.5;
      if (k > life) { this.leak = null; return; }
      ctx.save();
      if (!this.leak.boss) {
        const a = 0.45 * (1 - k / life);
        const grd = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, W * 0.62);
        grd.addColorStop(0, 'rgba(255,0,0,0)'); grd.addColorStop(1, `rgba(255,30,30,${a})`);
        ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
      } else {
        // 4 次閃爍，強度逐漸減弱
        const pulse = Math.max(0, Math.sin(k * Math.PI * 4 / 1.6)) * Math.max(0, 1 - k / life);
        ctx.fillStyle = `rgba(200,0,0,${0.55 * pulse})`; ctx.fillRect(0, 0, W, H);
        const grd = ctx.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, W * 0.65);
        grd.addColorStop(0, 'rgba(120,0,0,0)'); grd.addColorStop(1, `rgba(90,0,0,${0.85 * Math.max(0, 1 - k / life)})`);
        ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
        // 裂痕
        ctx.strokeStyle = `rgba(255,220,220,${0.6 * Math.max(0, 1 - k / life)})`; ctx.lineWidth = 3;
        const cracks = [[0, 0.1, 0.18, 0.25, 0.1, 0.42], [1, 0.85, 0.8, 0.7, 0.9, 0.55], [0.05, 1, 0.2, 0.82, 0.32, 0.9]];
        for (const [x1, y1, x2, y2, x3, y3] of cracks) {
          ctx.beginPath(); ctx.moveTo(x1 * W, y1 * H); ctx.lineTo(x2 * W, y2 * H); ctx.lineTo(x3 * W, y3 * H); ctx.stroke();
        }
        if (k < 1.8) {
          const s = 1 + Math.max(0, 0.4 - k) * 1.5;
          ctx.translate(W / 2, H / 2); ctx.scale(s, s);
          ctx.textAlign = 'center'; ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(40,0,0,.85)';
          ctx.font = 'bold 54px sans-serif';
          ctx.strokeText('⚠ 城堡遭受重擊！', 0, -10); ctx.fillStyle = '#ff5252'; ctx.fillText('⚠ 城堡遭受重擊！', 0, -10);
          ctx.font = 'bold 26px sans-serif';
          const sub = `${this.leak.name} 突破防線　生命 -${this.leak.cost}`;
          ctx.lineWidth = 6; ctx.strokeText(sub, 0, 34); ctx.fillStyle = '#ffe0e0'; ctx.fillText(sub, 0, 34);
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
        const tags = (b.phylT > 0 ? '【命匣無敵】' : '') + (b.phase2 ? '【第二型態】' : '') + (b.shieldT > 0 ? '【護盾】' : '') + (b.enraged ? '【狂暴】' : '');
        ctx.fillText('BOSS  ' + b.def.name + ' ' + tags + '  漏掉 -' + (b.def.livesCost || this.cfg.BOSS_LIVES_COST || 1) + '❤', x, y + 8);
        ctx.textAlign = 'right'; ctx.fillStyle = '#fff';
        ctx.fillText(Math.ceil(b.hp) + ' / ' + b.maxHp, x + bw, y + 8);
      });
    }
  }

  return { Renderer };
})();
