/* games_press.js — 下压躲避 / 下压射击 各一个改造版本
 * 1) press-avoid ：射击填格，但填满一整行不再消除；玩家不会被挤压死亡，游戏永不结束，
 *                 只有无尽的随机方块从上方压下来（压满后从底部滚出屏幕）。
 * 2) press-shoot ：被击中的敌人不消失，而是同列的方块逐个判断能否上移：
 *                 上方一格为空就上移一格；上方被占或已经顶到第 0 行就留在原地。
 */
(function (g) {
  'use strict';
  var E23 = g.E23, Games = E23.Games;
  var W = 10, H = 20, PR = 19;

  function randomRow(grid, rand, row, density) {
    var c, gaps = 0;
    for (c = 0; c < W; c++) {
      var v = rand() < density ? 1 : 0;
      grid[row * W + c] = v;
      if (!v) gaps++;
    }
    if (!gaps) grid[row * W + ((rand() * W) | 0)] = 0;      // 至少留一个空格
  }
  function movePlayer(ctx, st) {
    var names = ['left', 'right'], k;
    for (k = 0; k < 2; k++) {
      var name = names[k], dc = k === 0 ? -1 : 1;
      if (ctx.pressed(name)) { st.tryMove(dc); st.hold[name] = 0; }
      else if (ctx.keys[name]) {
        st.hold[name] = (st.hold[name] || 0) + st.dt;
        if (st.hold[name] >= 90) { st.hold[name] = 0; st.tryMove(dc); }
      } else st.hold[name] = 0;
    }
  }

  // ---------------------------------------------------------------- 1) 填满不消除、不会死
  Games.register({
    id: 'press-avoid',
    family: 'press',
    title: '下压躲避·填满也不消除',
    create: function (ctx) {
      var fb = ctx.fb, rand = ctx.rand;
      var grid = new Uint8Array(W * H);
      var pc = 4, score = 0, rows = 0, filled = 0, acc = 0, hold = {}, flash = 0;
      var api = { over: false, won: false, step: null };

      function pushMs() { return Math.max(900, 1800 - ((rows / 12) | 0) * 80); }
      function pushRow() {
        var r, c;
        for (r = H - 1; r > 0; r--) for (c = 0; c < W; c++) grid[r * W + c] = grid[(r - 1) * W + c];
        randomRow(grid, rand, 0, 0.45);
        rows++;
      }
      function shoot() {
        // 射击 = 填一个格子（玩家头顶那一格）
        var idx = (PR - 1) * W + pc;
        if (grid[idx]) { ctx.beep(200, 30, 1); return; }
        grid[idx] = 1;
        filled++;
        flash = 90;
        ctx.beep(700, 30, 1);
        var full = true, c;
        for (c = 0; c < W; c++) if (!grid[(PR - 1) * W + c]) { full = false; break; }
        if (full) { score += 10; ctx.beep(1100, 120, 1); }      // 填满一整行：只记分，不消除
      }
      function draw() {
        var r, c;
        for (r = 0; r < H; r++) for (c = 0; c < W; c++) if (grid[r * W + c]) fb.set(r, c, 1);
        fb.set(PR, pc, 1);
        fb.icon('score', 1); fb.icon('lines', 1);
        fb.setScore(score); fb.setLevel(rows % 20); fb.setSpeed(Math.min(19, 1 + ((rows / 12) | 0)));
      }
      function step(dt) {
        movePlayer(ctx, {
          hold: hold, dt: dt,
          tryMove: function (dc) {
            var nc = pc + dc;
            if (nc < 0 || nc >= W) return;
            pc = nc; ctx.beep(440, 20, 1);
          }
        });
        if (flash > 0) flash -= dt;
        if (ctx.pressed('rotate')) { shoot(); hold.rotate = 0; }
        else if (ctx.keys.rotate) {                     // 按住 rotate 连发填格
          hold.rotate = (hold.rotate || 0) + dt;
          if (hold.rotate >= 100) { hold.rotate = 0; shoot(); }
        } else hold.rotate = 0;
        acc += dt * (ctx.keys.down ? 4 : 1);          // 下键：加速下压
        var guard = 0;
        while (acc >= pushMs() && guard++ < 8) { acc -= pushMs(); pushRow(); }
        draw();
      }
      api.step = step;
      api.info = function () { return { grid: grid, pc: pc, score: score, rows: rows, filled: filled }; };
      draw();
      return api;
    }
  });

  // ---------------------------------------------------------------- 2) 击中不消失，同列上移
  Games.register({
    id: 'press-shoot',
    family: 'press',
    title: '下压射击·打中只会上移',
    create: function (ctx) {
      var fb = ctx.fb, rand = ctx.rand;
      var grid = new Uint8Array(W * H);
      var pc = 4, score = 0, rows = 0, acc = 0, hold = {}, flash = 0;
      var api = { over: false, won: false, step: null };

      function pushMs() { return Math.max(1500, 4000 - ((rows / 6) | 0) * 250); }
      function pushRow() {
        var r, c;
        for (r = H - 1; r > 0; r--) for (c = 0; c < W; c++) grid[r * W + c] = grid[(r - 1) * W + c];
        randomRow(grid, rand, 0, 0.5);
        rows++;
        if (grid[PR * W + pc]) { api.over = true; ctx.beep(160, 500, 1); }   // 被压死
      }
      function shoot() {
        var r, any = false, moved = 0;
        for (r = 0; r < H; r++) if (grid[r * W + pc]) { any = true; break; }
        flash = 70;
        if (!any) { ctx.beep(200, 30, 1); return; }          // 这一列没有敌人：打空
        for (r = 1; r < H; r++) {                             // 逐个方块判断：上方一格为空才上移
          if (grid[r * W + pc] && !grid[(r - 1) * W + pc]) {
            grid[(r - 1) * W + pc] = 1;
            grid[r * W + pc] = 0;
            moved++;
          }
        }
        if (!moved) { ctx.beep(150, 80, 1); return; }         // 这一列的方块都顶到头：不动
        score += 10;
        ctx.beep(880, 40, 1);
      }
      function draw() {
        var r, c;
        for (r = 0; r < H; r++) for (c = 0; c < W; c++) if (grid[r * W + c]) fb.set(r, c, 1);
        if (flash > 0) for (r = 0; r < PR; r++) fb.set(r, pc, 1);      // 开火瞬间整列闪一下
        fb.set(PR, pc, 1);
        fb.icon('score', 1);
        fb.setScore(score); fb.setLevel(rows % 20); fb.setSpeed(Math.min(19, 1 + ((rows / 6) | 0)));
      }
      function step(dt) {
        if (api.over) return;
        movePlayer(ctx, {
          hold: hold, dt: dt,
          tryMove: function (dc) {
            var nc = pc + dc;
            if (nc < 0 || nc >= W) return;
            if (grid[PR * W + nc]) return;        // 不能走进方块里
            pc = nc; ctx.beep(440, 20, 1);
          }
        });
        if (flash > 0) flash -= dt;
        if (ctx.pressed('rotate')) shoot();
        acc += dt;
        var guard = 0;
        while (acc >= pushMs() && guard++ < 4 && !api.over) { acc -= pushMs(); pushRow(); }
        draw();
      }
      api.step = step;
      api.info = function () { return { grid: grid, pc: pc, score: score, rows: rows }; };
      draw();
      return api;
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);