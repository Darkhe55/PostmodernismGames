/* games_tetris.js — 俄罗斯方块的两个改造版本
 * 1) tetris-ai   ：AI 定落点，玩家改「下一个」方块的形状（左右换类型）与朝向（rotate）
 * 2) tetris-spin ：rotate 不转方块，而是让整块屏幕转 90 度；四个动作键的角色跟着屏幕一起转
 */
(function (g) {
  'use strict';
  var E23 = g.E23, Games = E23.Games, TET = Games.TET;

  // 局面评估：越高越好（堆叠高度、空洞、起伏越小越好，消行越多越好）
  function evalBoard(w, W, H) {
    var agg = 0, holes = 0, bump = 0, full = 0, maxH = 0;
    var heights = [], r, c;
    for (c = 0; c < W; c++) {
      var h = 0, seen = false;
      for (r = 0; r < H; r++) {
        if (w[r * W + c]) { if (!seen) { h = H - r; seen = true; } }
        else if (seen) holes++;
      }
      heights.push(h); agg += h; if (h > maxH) maxH = h;
    }
    for (c = 0; c + 1 < W; c++) bump += Math.abs(heights[c] - heights[c + 1]);
    for (r = 0; r < H; r++) {
      var all = true;
      for (c = 0; c < W; c++) { if (!w[r * W + c]) { all = false; break; } }
      if (all) full++;
    }
    return -0.510066 * agg + 0.760666 * full - 0.35663 * holes - 0.184483 * bump - 0.02 * maxH;
  }

  // ---------------------------------------------------------------- 1) AI 落子
  Games.register({
    id: 'tetris-ai',
    family: 'tetris',
    title: '俄罗斯方块·AI 落子',
    create: function (ctx) {
      var fb = ctx.fb, rand = ctx.rand;
      var W = 10, H = 20;
      var grid = new Uint8Array(W * H);
      var work = new Uint8Array(W * H);
      var score = 0, lines = 0, level = 0;
      var cur = null, nxt = { type: (rand() * 7) | 0, rot: 0 };
      var api = { over: false, won: false, step: null };

      function hit(cells, r0, c0) {
        for (var i = 0; i < 4; i++) {
          var r = r0 + cells[i][0], c = c0 + cells[i][1];
          if (r < 0 || r >= H || c < 0 || c >= W) return true;
          if (grid[r * W + c]) return true;
        }
        return false;
      }
      function bestColumn(type, rot) {
        var cells = TET[type][rot], sz = Games.shapeSize(cells);
        var best = -1, bestVal = -Infinity;
        for (var c = 0; c + sz.w <= W; c++) {
          var rr = -4;
          while (rr < H && hit(cells, rr, c)) rr++;
          if (rr >= H || hit(cells, rr, c)) continue;
          while (!hit(cells, rr + 1, c)) rr++;
          work.set(grid);
          for (var i = 0; i < 4; i++) work[(rr + cells[i][0]) * W + c + cells[i][1]] = 1;
          var v = evalBoard(work, W, H);
          if (v > bestVal) { bestVal = v; best = c; }
        }
        return best;
      }
      function spawn() {
        var type = nxt.type, rot = nxt.rot;
        var cells = TET[type][rot], sz = Games.shapeSize(cells);
        var target = bestColumn(type, rot);
        var startC = ((W - sz.w) / 2) | 0;
        nxt = { type: (rand() * 7) | 0, rot: 0 };
        if (target < 0) { api.over = true; cur = null; return; }
        if (hit(cells, 0, startC)) startC = target;
        if (hit(cells, 0, startC)) { api.over = true; cur = null; return; }
        cur = { type: type, rot: rot, r: 0, c: startC, target: target, phase: 0, acc: 0 };
      }
      function lock() {
        var cells = TET[cur.type][cur.rot], i, r, c;
        for (i = 0; i < 4; i++) grid[(cur.r + cells[i][0]) * W + cur.c + cells[i][1]] = 1;
        var cleared = 0;
        for (r = H - 1; r >= 0; r--) {
          var all = true;
          for (c = 0; c < W; c++) { if (!grid[r * W + c]) { all = false; break; } }
          if (!all) continue;
          for (var k = r; k > 0; k--) for (c = 0; c < W; c++) grid[k * W + c] = grid[(k - 1) * W + c];
          for (c = 0; c < W; c++) grid[c] = 0;
          cleared++; r++;
        }
        if (cleared) {
          lines += cleared;
          score += Games.LINE_SCORE[Math.min(4, cleared)] * (level + 1);
          level = (lines / 10) | 0;
          ctx.beep(880, 120, 1);
        } else {
          ctx.beep(330, 40, 1);
        }
        spawn();
      }
      function draw() {
        var r, c, i;
        for (r = 0; r < H; r++) for (c = 0; c < W; c++) if (grid[r * W + c]) fb.set(r, c, 1);
        if (cur) {
          var cells = TET[cur.type][cur.rot];
          for (i = 0; i < 4; i++) fb.set(cur.r + cells[i][0], cur.c + cells[i][1], 1);
        }
        var nc = TET[nxt.type][nxt.rot];
        for (i = 0; i < 4; i++) fb.setNext(nc[i][0], nc[i][1], 1);
        fb.icon('next', 1); fb.icon('lines', 1); fb.icon('score', 1);
        fb.setScore(score); fb.setLevel(level); fb.setSpeed(Math.min(19, level + 1));
      }
      function step(dt) {
        if (api.over) return;
        // 玩家只改「下一个」：rotate 转朝向，左右换类型
        if (ctx.pressed('rotate')) { nxt.rot = (nxt.rot + 1) % 4; ctx.beep(660, 30, 1); }
        if (ctx.pressed('left')) { nxt.type = (nxt.type + 6) % 7; ctx.beep(520, 30, 1); }
        if (ctx.pressed('right')) { nxt.type = (nxt.type + 1) % 7; ctx.beep(520, 30, 1); }
        if (!cur) { spawn(); if (api.over) { draw(); return; } }
        var fast = ctx.keys.down;
        var slideMs = 70, dropMs = Math.max(45, 120 - level * 7);
        cur.acc += dt * (fast ? 4 : 1);
        var guard = 0;
        while (cur && !api.over && guard++ < 40) {
          var cells = TET[cur.type][cur.rot];
          if (cur.phase === 0) {
            if (cur.acc < slideMs) break;
            cur.acc -= slideMs;
            if (cur.c === cur.target) { cur.phase = 1; continue; }
            var dc = cur.target > cur.c ? 1 : -1;
            if (!hit(cells, cur.r, cur.c + dc)) cur.c += dc; else cur.phase = 1;
          } else {
            if (cur.acc < dropMs) break;
            cur.acc -= dropMs;
            if (!hit(cells, cur.r + 1, cur.c)) cur.r++; else lock();
          }
        }
        draw();
      }
      api.step = step;
      api.info = function () { return { cur: cur, nxt: nxt, score: score, lines: lines, level: level }; };
      spawn();
      draw();
      return api;
    }
  });

  // ---------------------------------------------------------------- 2) 屏幕会转
  // 场地取 10x10（画在第 5..14 行），这样整块屏幕转 90 度后仍然完整可见。
  // 角色环：RING = [rotate, right, down, left]，角色 = [转屏幕, 位移+, 加速下落, 位移-]；
  // 屏幕每转一次，所有角色往环上的下一个键挪一格 —— 于是「底部转到左侧」时：
  //   左键 = 加速下落，右键 = 转屏幕，下键 / rotate = 上下调整位置。
  Games.register({
    id: 'tetris-spin',
    family: 'tetris',
    title: '俄罗斯方块·屏幕会转',
    create: function (ctx) {
      var fb = ctx.fb, rand = ctx.rand;
      var N = 10, R0 = 5;
      var field = new Uint8Array(N * N);
      var score = 0, lines = 0, level = 0;
      var grav = 0;                                   // 0 下 1 左 2 上 3 右（屏幕方向）
      var GRAV = [[1, 0], [0, -1], [-1, 0], [0, 1]];
      var POS = [[0, 1], [1, 0], [0, -1], [-1, 0]];
      var NEG = [[0, -1], [-1, 0], [0, 1], [1, 0]];
      var RING = ['rotate', 'right', 'down', 'left'];
      var cur = null, nxt = { type: (rand() * 7) | 0 };
      var api = { over: false, won: false, step: null };

      function keyOf(role) { return RING[(role + grav) % 4]; }
      function hit(cells, r0, c0) {
        for (var i = 0; i < 4; i++) {
          var r = r0 + cells[i][0], c = c0 + cells[i][1];
          if (r < 0 || r >= N || c < 0 || c >= N) return true;
          if (field[r * N + c]) return true;
        }
        return false;
      }
      // 屏幕坐标 <-> 重力坐标（v = 从远离重力一侧数起的层号，u = 垂直于重力）
      function toScreen(u, v) {
        if (grav === 0) return [v, u];
        if (grav === 2) return [N - 1 - v, u];
        if (grav === 1) return [u, N - 1 - v];
        return [u, v];
      }
      function spawnPos(cells) {
        var sz = Games.shapeSize(cells), r = 0, c = 0;
        if (grav === 0) { r = 0; c = ((N - sz.w) / 2) | 0; }
        else if (grav === 2) { r = N - sz.h; c = ((N - sz.w) / 2) | 0; }
        else if (grav === 1) { c = N - sz.w; r = ((N - sz.h) / 2) | 0; }
        else { c = 0; r = ((N - sz.h) / 2) | 0; }
        return { r: r, c: c };
      }
      function spawn() {
        var type = nxt.type, cells = TET[type][0];
        var p = spawnPos(cells);
        nxt = { type: (rand() * 7) | 0 };
        if (hit(cells, p.r, p.c)) { api.over = true; cur = null; return; }
        cur = { type: type, r: p.r, c: p.c, acc: 0 };
      }
      function clearLayers() {
        var layers = [], v, u, full = 0;
        for (v = 0; v < N; v++) {
          var row = [], all = true;
          for (u = 0; u < N; u++) {
            var p = toScreen(u, v), val = field[p[0] * N + p[1]];
            row.push(val);
            if (!val) all = false;
          }
          if (all) full++; else layers.push(row);
        }
        if (!full) return 0;
        for (v = 0; v < N; v++) {
          var src = v < full ? null : layers[v - full];
          for (u = 0; u < N; u++) {
            var q = toScreen(u, v);
            field[q[0] * N + q[1]] = src ? src[u] : 0;
          }
        }
        return full;
      }
      function lockPiece() {
        var cells = TET[cur.type][0];
        for (var i = 0; i < 4; i++) {
          var r = cur.r + cells[i][0], c = cur.c + cells[i][1];
          if (r >= 0 && r < N && c >= 0 && c < N) field[r * N + c] = 1;
        }
        var full = clearLayers();
        if (full) {
          lines += full;
          score += Games.LINE_SCORE[Math.min(4, full)] * (level + 1);
          level = (lines / 10) | 0;
          ctx.beep(880, 120, 1);
        } else {
          ctx.beep(330, 40, 1);
        }
        spawn();
      }
      function spin() {
        var out = new Uint8Array(N * N);
        for (var r = 0; r < N; r++) for (var c = 0; c < N; c++) out[r * N + c] = field[(N - 1 - c) * N + r];
        field = out;
        grav = (grav + 1) % 4;
        if (!cur) return;
        // 当前方块保持屏幕上的形状与位置；与转过来的堆叠重叠时沿反重力方向挤出去
        var cells = TET[cur.type][0], gv = GRAV[grav], guard = 0;
        while (hit(cells, cur.r, cur.c) && guard++ < N) { cur.r -= gv[0]; cur.c -= gv[1]; }
        if (hit(cells, cur.r, cur.c)) lockPiece();
      }
      function tryMove(v) {
        if (!cur) return;
        var cells = TET[cur.type][0];
        if (!hit(cells, cur.r + v[0], cur.c + v[1])) { cur.r += v[0]; cur.c += v[1]; ctx.beep(440, 20, 1); }
      }
      function draw() {
        var r, c, i;
        for (r = 0; r < N; r++) for (c = 0; c < N; c++) if (field[r * N + c]) fb.set(R0 + r, c, 1);
        if (cur) {
          var cells = TET[cur.type][0];
          for (i = 0; i < 4; i++) fb.set(R0 + cur.r + cells[i][0], cur.c + cells[i][1], 1);
        }
        var nc = TET[nxt.type][0];
        for (i = 0; i < 4; i++) fb.setNext(nc[i][0], nc[i][1], 1);
        fb.icon('next', 1); fb.icon('lines', 1);
        fb.icon('left', grav === 1); fb.icon('right', grav === 3);
        fb.setScore(score); fb.setLevel(level); fb.setSpeed(Math.min(19, level + 1));
      }
      function step(dt) {
        if (api.over) return;
        if (ctx.pressed(keyOf(0))) { spin(); ctx.beep(700, 60, 1); }
        if (api.over) { draw(); return; }
        if (!cur) { spawn(); if (api.over) { draw(); return; } }
        if (ctx.pressed(keyOf(1))) tryMove(POS[grav]);
        if (ctx.pressed(keyOf(3))) tryMove(NEG[grav]);
        var dropMs = Math.max(60, 260 - level * 12);
        var fast = ctx.keys[keyOf(2)];
        cur.acc += dt * (fast ? 4 : 1);
        var guard = 0;
        while (cur && !api.over && guard++ < 40) {
          if (cur.acc < dropMs) break;
          cur.acc -= dropMs;
          var cells = TET[cur.type][0], gv = GRAV[grav];
          if (!hit(cells, cur.r + gv[0], cur.c + gv[1])) { cur.r += gv[0]; cur.c += gv[1]; }
          else lockPiece();
        }
        draw();
      }
      api.step = step;
      api.info = function () { return { grav: grav, cur: cur, nxt: nxt, field: field, score: score, lines: lines }; };
      spawn();
      draw();
      return api;
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);