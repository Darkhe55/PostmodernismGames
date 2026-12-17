/* games.js — 改造关卡注册表与共用工具
 * 每个改造关卡用 E23.Games.register({ id, family, title, create }) 注册；
 * create(ctx) 返回 { step(dtMs), over, won }：
 *   ctx.fb      显存合成器（每帧由调度器清空，关卡自己画满）
 *   ctx.rand()  随机数
 *   ctx.keys    七个键当前是否按住；ctx.pressed(name) 本帧是否刚按下
 *   ctx.beep(Hz, 毫秒, eff) / ctx.silence()  蜂鸣器
 * 注册顺序即「文本顺序」，菜单编号的绑定由 remix.js 按固定种子打乱。
 */
(function (g) {
  'use strict';
  var E23 = g.E23 = g.E23 || {};
  var Games = E23.Games = E23.Games || {};
  Games.list = Games.list || [];
  Games.register = function (def) { Games.list.push(def); };

  // 7 种方块；每种 4 个朝向（顺时针），每个朝向都归一化到自身包围盒左上角
  var BASE = [
    [[1, 0], [1, 1], [1, 2], [1, 3]],   // I
    [[0, 1], [0, 2], [1, 1], [1, 2]],   // O
    [[0, 1], [1, 0], [1, 1], [1, 2]],   // T
    [[0, 1], [0, 2], [1, 0], [1, 1]],   // S
    [[0, 0], [0, 1], [1, 1], [1, 2]],   // Z
    [[0, 0], [1, 0], [1, 1], [1, 2]],   // J
    [[0, 2], [1, 0], [1, 1], [1, 2]]    // L
  ];
  function rotCW(cells) {
    return cells.map(function (p) { return [p[1], 3 - p[0]]; });
  }
  function normalize(cells) {
    var mr = 99, mc = 99, i;
    for (i = 0; i < cells.length; i++) {
      if (cells[i][0] < mr) mr = cells[i][0];
      if (cells[i][1] < mc) mc = cells[i][1];
    }
    return cells.map(function (p) { return [p[0] - mr, p[1] - mc]; });
  }
  Games.TET = BASE.map(function (cells) {
    var out = [], cur = cells, i;
    for (i = 0; i < 4; i++) { out.push(normalize(cur)); cur = rotCW(cur); }
    return out;
  });
  Games.shapeSize = function (cells) {
    var h = 0, w = 0, i;
    for (i = 0; i < cells.length; i++) {
      if (cells[i][0] + 1 > h) h = cells[i][0] + 1;
      if (cells[i][1] + 1 > w) w = cells[i][1] + 1;
    }
    return { h: h, w: w };
  };

  // 可复现的伪随机（mulberry32）
  Games.prng = function (seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  Games.clamp = function (v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); };
  Games.LINE_SCORE = [0, 100, 300, 500, 800];

  // 爆炸特效（各关卡共用）：new Games.Blast(ctx, 中心行, 中心列, 尺寸)
  //   step(dt) 推进动画并按阶段发出下行的蜂鸣，返回 true 表示播完（共 600 毫秒）
  //   draw(fb) 把当前这一帧的爆炸画到点阵上：实心菱形 → 扩大 → 空心环 → 闪烁的环
  var BLAST_STEP = 150, BLAST_HZ = [900, 620, 400, 230];
  function Blast(ctx, r, c, size) {
    this.ctx = ctx; this.r = r; this.c = c;
    this.size = size || 1;
    this.t = 0; this.stage = -1;
  }
  Blast.prototype.step = function (dt) {
    this.t += dt;
    var stage = Math.min(3, (this.t / BLAST_STEP) | 0);
    if (stage !== this.stage) {
      this.stage = stage;
      this.ctx.beep(BLAST_HZ[stage], stage === 3 ? 180 : 70, 1);
    }
    return this.t >= BLAST_STEP * 4;
  };
  Blast.prototype.draw = function (fb) {
    if (this.stage < 0) return;
    if (this.stage === 3 && (((this.t / 60) | 0) % 2) === 1) return;      // 最后一段闪烁
    var rad = [1, 2, this.size + 1, this.size + 2][this.stage];
    var hollow = this.stage >= 2;
    for (var dr = -rad; dr <= rad; dr++) {
      var span = rad - Math.abs(dr);
      for (var dc = -span; dc <= span; dc++) {
        if (hollow && Math.abs(dr) + Math.abs(dc) !== rad) continue;
        var r = this.r + dr, c = this.c + dc;
        if (r < 0 || r >= 20 || c < 0 || c >= 10) continue;
        fb.set(r, c, 1);
      }
    }
  };
  Games.Blast = Blast;
  Games.BLAST_MS = BLAST_STEP * 4;
})(typeof window !== 'undefined' ? window : globalThis);