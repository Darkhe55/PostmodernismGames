/* games_invaders.js — 太空入侵者的两个改造版本
 * 1) invaders-guard ：敌人是保护者，替玩家挡下从上方落下的子弹；敌人不还击、压到屏幕底部也不伤人；
 *                   玩家打空某一列后，子弹会顺着这一列落到底，碰到玩家即死。
 * 2) invaders-catch ：玩家不能开火；敌人不下降，轮流派出一名冲向玩家所在的行；
 *                   敌人随机游走，一旦踩上玩家头顶的 45 度斜线就沿斜线滑向玩家 —— 不操作也能自动接住；
 *                   最后一名是炸弹，必须躲开。
 */
(function (g) {
  'use strict';
  var E23 = g.E23, Games = E23.Games;

  // 原机开局阵型：5 行 10 / 10 / 8 / 8 / 6
  var FORM = [];
  (function () {
    var rows = [[0, 9], [0, 9], [1, 8], [1, 8], [2, 7]];
    for (var i = 0; i < rows.length; i++) for (var c = rows[i][0]; c <= rows[i][1]; c++) FORM.push([i, c]);
  })();
  function newFormation() {
    return FORM.map(function (p) { return { r: p[0], c: p[1], alive: true }; });
  }

  // ---------------------------------------------------------------- 1) 敌人是保护者
  Games.register({
    id: 'invaders-guard',
    family: 'invaders',
    title: '太空入侵者·敌人是保护者',
    create: function (ctx) {
      var fb = ctx.fb, rand = ctx.rand;
      var W = 10, H = 20, PR = 19;
      var form = newFormation();
      var bullets = [];
      var pc = 4, score = 0, level = 1;
      var bAcc = 0, sAcc = 0, dAcc = 0, hold = {}, blink = 0;
      var blasts = [], endMs = 0;
      var api = { over: false, won: false, step: null };

      function spawnMs() { return Math.max(200, 900 - level * 90); }
      function bulletMs() { return Math.max(70, 170 - level * 12); }
      function descendMs() { return Math.max(1500, 3200 - level * 200); }
      function enemyAt(r, c) {
        for (var i = 0; i < form.length; i++) {
          var e = form[i];
          if (e.alive && e.r === r && e.c === c) return e;
        }
        return null;
      }
      function aliveCount() {
        var n = 0;
        for (var i = 0; i < form.length; i++) if (form[i].alive) n++;
        return n;
      }
      function fire() {
        var best = null;
        for (var i = 0; i < form.length; i++) {
          var e = form[i];
          if (e.alive && e.c === pc && (!best || e.r > best.r)) best = e;
        }
        if (!best) { ctx.beep(200, 30, 1); return; }
        best.alive = false;
        score += 10;
        blasts.push(new Games.Blast(ctx, best.r, best.c, 1));      // 被打掉的保护者爆炸
      }
      function stepBullets() {
        var i;
        for (i = bullets.length - 1; i >= 0; i--) {
          var b = bullets[i];
          b.r++;
          if (b.r > PR) { bullets.splice(i, 1); continue; }
          if (enemyAt(b.r, b.c)) { bullets.splice(i, 1); continue; }      // 被保护者挡下
          if (b.r === PR && b.c === pc) {                          // 子弹打到玩家
            blasts.push(new Games.Blast(ctx, PR, pc, 2));
            endMs = Games.BLAST_MS + 60;
          }
        }
      }
      function descend() {
        var low = -1, i;
        for (i = 0; i < form.length; i++) if (form[i].alive && form[i].r > low) low = form[i].r;
        if (low < 0 || low >= PR - 1) return;       // 压到玩家头顶上一行就停：压屏不会压死玩家
        for (i = 0; i < form.length; i++) if (form[i].alive) form[i].r++;
      }
      function draw() {
        var i;
        for (i = 0; i < form.length; i++) if (form[i].alive) fb.set(form[i].r, form[i].c, 1);
        for (i = 0; i < bullets.length; i++) if ((blink % 120) < 80) fb.set(bullets[i].r, bullets[i].c, 1);
        if (endMs <= 0) fb.set(PR, pc, 1);
        for (i = 0; i < blasts.length; i++) blasts[i].draw(fb);
        fb.icon('score', 1);
        fb.setScore(score); fb.setLevel(Math.min(19, level)); fb.setSpeed(Math.min(19, level));
      }
      function step(dt) {
        if (api.over) return;
        blink += dt;
        var bi;
        for (bi = blasts.length - 1; bi >= 0; bi--) if (blasts[bi].step(dt)) blasts.splice(bi, 1);
        if (endMs > 0) {                                    // 玩家被炸：等爆炸播完再结算
          endMs -= dt;
          if (endMs <= 0) { api.over = true; return; }
          draw();
          return;
        }
        var names = ['left', 'right'], k;
        for (k = 0; k < 2; k++) {
          var name = names[k], dc = k === 0 ? -1 : 1;
          if (ctx.pressed(name)) { if (pc + dc >= 0 && pc + dc < W) { pc += dc; ctx.beep(440, 20, 1); } hold[name] = 0; }
          else if (ctx.keys[name]) {
            hold[name] = (hold[name] || 0) + dt;
            if (hold[name] >= 90) { hold[name] = 0; if (pc + dc >= 0 && pc + dc < W) pc += dc; }
          } else hold[name] = 0;
        }
        if (ctx.pressed('rotate')) fire();
        sAcc += dt; bAcc += dt; dAcc += dt;
        var guard = 0;
        while (sAcc >= spawnMs() && guard++ < 8) {
          sAcc -= spawnMs();
          var c = (rand() * W) | 0;
          if (!enemyAt(0, c)) bullets.push({ r: 0, c: c });
        }
        guard = 0;
        while (bAcc >= bulletMs() && guard++ < 8 && !api.over && endMs <= 0) { bAcc -= bulletMs(); stepBullets(); }
        guard = 0;
        while (dAcc >= descendMs() && guard++ < 4) { dAcc -= descendMs(); descend(); }
        if (!api.over && endMs <= 0 && aliveCount() === 0) {
          level++;
          form = newFormation();
          bullets = [];
          ctx.beep(1200, 200, 1);
        }
        draw();
      }
      api.step = step;
      api.info = function () { return { form: form, bullets: bullets, pc: pc, score: score, level: level, alive: aliveCount() }; };
      draw();
      return api;
    }
  });

  // ---------------------------------------------------------------- 2) 接住敌人
  Games.register({
    id: 'invaders-catch',
    family: 'invaders',
    title: '太空入侵者·接住它',
    create: function (ctx) {
      var fb = ctx.fb, rand = ctx.rand;
      var W = 10, H = 20, PR = 19;
      var form = newFormation();
      var runners = [];
      var pc = 4, score = 0, level = 1;
      var dAcc = 0, rAcc = 0, hold = {}, blink = 0;
      var blasts = [], endMs = 0;
      var api = { over: false, won: false, step: null };

      function dispatchMs() { return Math.max(380, 900 - level * 60); }
      function runnerMs() { return Math.max(90, 150 - level * 8); }
      function remaining() {
        var n = 0;
        for (var i = 0; i < form.length; i++) if (form[i].alive) n++;
        return n;
      }
      function dispatch() {
        var pool = [], i;
        for (i = 0; i < form.length; i++) if (form[i].alive) pool.push(form[i]);
        if (!pool.length) return;
        var e = pool[(rand() * pool.length) | 0];
        e.alive = false;
        var last = remaining() === 0;          // 阵型里最后一名 = 炸弹
        runners.push({ r: e.r, c: e.c, bomb: last });
        ctx.beep(last ? 300 : 700, 60, 1);
      }
      // 随机游走，但保证不越过玩家头顶的 45 度斜线：h = |c - pc|，d = PR - r
      function runnerStep(o) {
        var d = PR - o.r, h = Math.abs(o.c - pc), dir = pc > o.c ? 1 : -1;
        var opts = [], i;
        if (d <= 0) return true;                // 已到玩家所在的一行，由调用方结算
        if (h === d) {                          // 正好踩在斜线上：沿斜线滑向玩家
          o.r += 1; o.c += dir;
          return false;
        }
        if (h < d) {
          opts.push([1, 0]);                    // 向下（权重加倍）
          opts.push([1, 0]);
          if (h + 1 <= d) opts.push([0, -dir]); // 向外侧（不会越过斜线）
          opts.push([0, dir]);                  // 向玩家一侧
        } else {
          opts.push([0, dir]);
          opts.push([1, 0]);
        }
        var mv = opts[(rand() * opts.length) | 0];
        var nr = o.r + mv[0], nc = o.c + mv[1];
        if (nr < 0 || nr > PR || nc < 0 || nc >= W) {
          nc = o.c + dir;                       // 撞墙：改成朝玩家一侧横移
          if (nc < 0 || nc >= W) nc = o.c;
          nr = o.r;
        }
        o.r = nr; o.c = nc;
        return false;
      }
      function settle(o) {
        if (o.c === pc) {
          if (o.bomb) {                                                 // 被炸弹炸死
            blasts.push(new Games.Blast(ctx, PR, pc, 2));
            endMs = Games.BLAST_MS + 60;
          } else { score += 10; ctx.beep(980, 60, 1); }                 // 接住
        } else {
          if (o.bomb) blasts.push(new Games.Blast(ctx, o.r, o.c, 1));   // 炸弹落在别处：白炸
          else {                                                        // 敌人突破：失守
            blasts.push(new Games.Blast(ctx, PR, pc, 2));
            endMs = Games.BLAST_MS + 60;
          }
        }
      }
      function draw() {
        var i;
        for (i = 0; i < form.length; i++) if (form[i].alive) fb.set(form[i].r, form[i].c, 1);
        for (i = 0; i < runners.length; i++) {
          var o = runners[i];
          if (!o.bomb || (blink % 160) < 90) fb.set(o.r, o.c, 1);
        }
        if (endMs <= 0) fb.set(PR, pc, 1);
        for (i = 0; i < blasts.length; i++) blasts[i].draw(fb);
        fb.icon('score', 1);
        fb.setScore(score); fb.setLevel(Math.min(19, level)); fb.setSpeed(Math.min(19, level));
      }
      function step(dt) {
        if (api.over) return;
        blink += dt;
        var bi;
        for (bi = blasts.length - 1; bi >= 0; bi--) if (blasts[bi].step(dt)) blasts.splice(bi, 1);
        if (endMs > 0) {                                    // 玩家被炸：等爆炸播完再结算
          endMs -= dt;
          if (endMs <= 0) { api.over = true; return; }
          draw();
          return;
        }
        var names = ['left', 'right'], k;
        for (k = 0; k < 2; k++) {
          var name = names[k], dc = k === 0 ? -1 : 1;
          if (ctx.pressed(name)) { if (pc + dc >= 0 && pc + dc < W) { pc += dc; ctx.beep(440, 20, 1); } hold[name] = 0; }
          else if (ctx.keys[name]) {
            hold[name] = (hold[name] || 0) + dt;
            if (hold[name] >= 90) { hold[name] = 0; if (pc + dc >= 0 && pc + dc < W) pc += dc; }
          } else hold[name] = 0;
        }
        dAcc += dt; rAcc += dt;
        var guard = 0;
        while (dAcc >= dispatchMs() && guard++ < 4 && endMs <= 0) {
          dAcc -= dispatchMs();
          var rem = remaining();
          if (rem > 1) dispatch();
          else if (rem === 1 && !runners.length) dispatch();      // 最后一名（炸弹）单独出场
        }
        guard = 0;
        while (rAcc >= runnerMs() && guard++ < 8 && !api.over && endMs <= 0) {
          rAcc -= runnerMs();
          for (var i = runners.length - 1; i >= 0; i--) {
            if (runnerStep(runners[i])) { settle(runners[i]); runners.splice(i, 1); }
          }
        }
        if (!api.over && endMs <= 0 && !runners.length && remaining() === 0) {
          level++;
          form = newFormation();
          ctx.beep(1200, 200, 1);
        }
        draw();
      }
      api.step = step;
      api.info = function () { return { form: form, runners: runners, pc: pc, score: score, level: level, remaining: remaining() }; };
      draw();
      return api;
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);
