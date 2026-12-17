/* games_snake.js — 贪吃蛇的三个改造版本
 * 1) snake-ai     ：AI 控蛇、玩家控食物；AI 出错率从 50% 逐步降到 0；把蛇喂到咬自己或占满屏幕都算赢
 * 2) snake-poison ：毒食物缩短一格；长度 2 格以内必出普通食物、3 格随机、4 格及以上必出毒；四周无墙（循环地图）
 * 3) snake-evade  ：食物会躲玩家，移速与玩家一致，每步都往离蛇头最远处走（不犯错，设计上追不上）；四周无墙（循环地图）
 * 四个动作键：左 / 右 / 下 / rotate（当「上」用）。
 */
(function (g) {
  'use strict';
  var E23 = g.E23, Games = E23.Games;
  var DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]];      // 右 下 左 上
  var KEYDIR = { right: [0, 1], down: [1, 0], left: [0, -1], rotate: [-1, 0] };
  var KEYS = ['left', 'right', 'down', 'rotate'];

  function drawBody(fb, body) {
    for (var i = 0; i < body.length; i++) fb.set(body[i].r, body[i].c, 1);
  }
  function hasCell(body, r, c, skipTail) {
    var n = skipTail ? body.length - 1 : body.length;
    for (var i = 0; i < n; i++) if (body[i].r === r && body[i].c === c) return true;
    return false;
  }

  // ---------------------------------------------------------------- 1) AI 控蛇，你喂食
  Games.register({
    id: 'snake-ai',
    family: 'snake',
    title: '贪吃蛇·AI 控蛇你喂食',
    create: function (ctx) {
      var fb = ctx.fb, rand = ctx.rand;
      var W = 10, H = 20, GROW = 2;
      var body = [{ r: 19, c: 6 }, { r: 19, c: 5 }, { r: 19, c: 4 }];
      var dir = [0, 1];
      var food = { r: 9, c: 4 };
      var eaten = 0, grow = 0, acc = 0, blink = 0, hold = {};
      var api = { over: false, won: false, step: null };

      function stepMs() { return Math.max(80, 400 - eaten * 14); }
      function errRate() { return Math.max(0, 0.5 - eaten * 0.05); }      // 喂满 10 次后完全不出错
      function freeSpace(r, c) {
        var seen = {}, stack = [[r, c]], n = 0;
        seen[r * W + c] = 1;
        while (stack.length && n < 90) {
          var p = stack.pop(); n++;
          for (var i = 0; i < 4; i++) {
            var rr = p[0] + DIRS[i][0], cc = p[1] + DIRS[i][1];
            if (rr < 0 || rr >= H || cc < 0 || cc >= W) continue;
            var key = rr * W + cc;
            if (seen[key] || hasCell(body, rr, cc, true)) continue;
            seen[key] = 1; stack.push([rr, cc]);
          }
        }
        return n;
      }
      function placeFood() {
        var free = [], r, c;
        for (r = 0; r < H; r++) for (c = 0; c < W; c++) if (!hasCell(body, r, c, false)) free.push([r, c]);
        if (!free.length) { food = null; return; }
        var p = free[(rand() * free.length) | 0];
        food = { r: p[0], c: p[1] };
      }
      function moveFood(d) {
        if (!food) return;
        var r = food.r + d[0], c = food.c + d[1];
        if (r < 0 || r >= H || c < 0 || c >= W) return;
        if (hasCell(body, r, c, false)) return;
        food.r = r; food.c = c;
        ctx.beep(520, 20, 1);
      }
      function chooseMove() {
        var head = body[0], opts = [], i;
        for (i = 0; i < 4; i++) {
          var d = DIRS[i];
          if (d[0] === -dir[0] && d[1] === -dir[1]) continue;
          var r = head.r + d[0], c = head.c + d[1];
          if (r < 0 || r >= H || c < 0 || c >= W) continue;
          if (hasCell(body, r, c, true)) continue;
          opts.push({ d: d, r: r, c: c });
        }
        if (!opts.length) return null;
        if (rand() < errRate()) return opts[(rand() * opts.length) | 0];
        var best = null, bestScore = -Infinity;
        for (i = 0; i < opts.length; i++) {
          var o = opts[i], s = 0;
          if (food && o.r === food.r && o.c === food.c) s -= 1000;      // 尽力躲开食物
          if (food) s += (Math.abs(o.r - food.r) + Math.abs(o.c - food.c)) * 4;
          s += freeSpace(o.r, o.c) * 2;
          if (s > bestScore) { bestScore = s; best = o; }
        }
        return best;
      }
      function snakeStep() {
        var mv = chooseMove();
        if (!mv) {
          // 无路可走：咬到自己 —— 玩家胜利（另一种胜利是蛇身占满屏幕）
          var head = body[0];
          var tries = [dir, [dir[1], -dir[0]], [-dir[1], dir[0]], [-dir[0], -dir[1]]];
          for (var i = 0; i < 4; i++) {
            var r = head.r + tries[i][0], c = head.c + tries[i][1];
            if (r >= 0 && r < H && c >= 0 && c < W && hasCell(body, r, c, false)) {
              body.unshift({ r: r, c: c }); body.pop(); break;
            }
          }
          api.won = true;
          ctx.beep(180, 400, 1);
          return;
        }
        dir = mv.d;
        body.unshift({ r: mv.r, c: mv.c });
        if (food && mv.r === food.r && mv.c === food.c) {
          eaten++; grow += GROW;
          ctx.beep(980, 90, 1);
          placeFood();
        }
        if (grow > 0) grow--; else body.pop();
      }
      // 蛇身占满整块 10x20 屏幕：玩家胜利
      function full() {
        var seen = new Uint8Array(W * H), i;
        for (i = 0; i < body.length; i++) seen[body[i].r * W + body[i].c] = 1;
        for (i = 0; i < W * H; i++) if (!seen[i]) return false;
        return true;
      }
      function draw() {
        drawBody(fb, body);
        if (food && (blink % 500) < 250) fb.set(food.r, food.c, 1);
        for (var i = 0; i < Math.min(13, eaten); i++) fb.food(i, 1);
        fb.icon('score', 1);
        fb.setScore(body.length); fb.setLevel(Math.min(19, eaten)); fb.setSpeed(Math.min(19, 1 + ((eaten / 2) | 0)));
      }
      function step(dt) {
        if (api.over || api.won) return;
        blink += dt;
        for (var k = 0; k < KEYS.length; k++) {
          var name = KEYS[k];
          if (ctx.pressed(name)) { moveFood(KEYDIR[name]); hold[name] = 0; }
          else if (ctx.keys[name]) {
            hold[name] = (hold[name] || 0) + dt;
            if (hold[name] >= 110) { hold[name] = 0; moveFood(KEYDIR[name]); }
          } else hold[name] = 0;
        }
        acc += dt;
        var guard = 0;
        while (acc >= stepMs() && guard++ < 8 && !api.won) { acc -= stepMs(); snakeStep(); }
        if (!api.won && full()) { api.won = true; ctx.beep(1200, 400, 1); }   // 占满屏幕才算赢
        draw();
      }
      api.step = step;
      api.info = function () { return { body: body, food: food, eaten: eaten, err: errRate(), stepMs: stepMs(), full: full() }; };
      placeFood();
      draw();
      return api;
    }
  });

  // ---------------------------------------------------------------- 2) 毒食物 + 循环地图
  Games.register({
    id: 'snake-poison',
    family: 'snake',
    title: '贪吃蛇·毒食物与循环地图',
    create: function (ctx) {
      var fb = ctx.fb, rand = ctx.rand;
      var W = 10, H = 20;
      var body = [{ r: 19, c: 6 }, { r: 19, c: 5 }, { r: 19, c: 4 }];
      var dir = [0, 1];
      var food = null;
      var eaten = 0, acc = 0, blink = 0, pending = null;
      var api = { over: false, won: false, step: null };

      function stepMs() { return Math.max(110, 190 - eaten * 3); }
      function placeFood() {
        var free = [], r, c;
        for (r = 0; r < H; r++) for (c = 0; c < W; c++) if (!hasCell(body, r, c, false)) free.push([r, c]);
        if (!free.length) { food = null; return; }
        var p = free[(rand() * free.length) | 0];
        var len = body.length, poison;
        if (len <= 2) poison = false;           // 长度 2 格以内：必定普通食物
        else if (len >= 4) poison = true;       // 长度达到 4 格：必定毒食物
        else poison = rand() < 0.5;             // 长度 3 格：随机
        food = { r: p[0], c: p[1], poison: poison };
      }
      function snakeStep() {
        var head = body[0];
        var r = (head.r + dir[0] + H) % H, c = (head.c + dir[1] + W) % W;      // 四周无墙：循环地图
        if (hasCell(body, r, c, true)) { api.over = true; ctx.beep(180, 400, 1); return; }
        body.unshift({ r: r, c: c });
        var ate = !!(food && r === food.r && c === food.c);
        if (ate && food.poison) {
          body.pop();                              // 本步照常缩尾
          if (body.length > 1) body.pop();         // 毒食物：再缩一格
          ctx.beep(160, 160, 1);
        } else if (!ate) {
          body.pop();
        } else {
          ctx.beep(980, 70, 1);                    // 普通食物：不缩尾 = 长度 +1
        }
        if (ate) { eaten++; placeFood(); }
      }
      function draw() {
        drawBody(fb, body);
        if (food) {
          var period = food.poison ? 140 : 800, on = food.poison ? 70 : 400;
          if ((blink % period) < on) fb.set(food.r, food.c, 1);
          fb.food(food.poison ? 12 : 0, 1);
        }
        fb.icon('score', 1);
        fb.setScore(eaten * 10); fb.setLevel(body.length); fb.setSpeed(Math.min(19, 1 + ((eaten / 3) | 0)));
      }
      function step(dt) {
        if (api.over) return;
        blink += dt;
        for (var k = 0; k < KEYS.length; k++) {
          var name = KEYS[k], d = KEYDIR[name];
          if (ctx.pressed(name) && !(d[0] === -dir[0] && d[1] === -dir[1])) { pending = d; }
        }
        acc += dt;
        var guard = 0;
        while (acc >= stepMs() && guard++ < 8 && !api.over) {
          acc -= stepMs();
          if (pending) { dir = pending; pending = null; }
          snakeStep();
        }
        draw();
      }
      api.step = step;
      api.info = function () { return { body: body, food: food, eaten: eaten, len: body.length }; };
      placeFood();
      draw();
      return api;
    }
  });

  // ---------------------------------------------------------------- 3) 食物会躲你
  Games.register({
    id: 'snake-evade',
    family: 'snake',
    title: '贪吃蛇·食物会躲你',
    create: function (ctx) {
      var fb = ctx.fb, rand = ctx.rand;
      var W = 10, H = 20;
      var body = [{ r: 19, c: 6 }, { r: 19, c: 5 }, { r: 19, c: 4 }, { r: 19, c: 3 }, { r: 19, c: 2 }];
      var dir = [0, 1];
      var food = null;
      var eaten = 0, acc = 0, blink = 0, pending = null;
      var api = { over: false, won: false, step: null };

      function stepMs() { return Math.max(110, 190 - eaten * 4); }
      function placeFood() {
        var free = [], r, c;
        for (r = 0; r < H; r++) for (c = 0; c < W; c++) if (!hasCell(body, r, c, false)) free.push([r, c]);
        if (!free.length) { food = null; return; }
        var p = free[(rand() * free.length) | 0];
        food = { r: p[0], c: p[1] };
      }
      // 循环地图上的距离（没有墙：上下左右都能绕过去）
      function wrapDist(r1, c1, r2, c2) {
        var dr = Math.abs(r1 - r2), dc = Math.abs(c1 - c2);
        if (dr > H - dr) dr = H - dr;
        if (dc > W - dc) dc = W - dc;
        return dr + dc;
      }
      // 食物与蛇头距离不超过 3 格时才动，且每步只走一格 —— 与玩家同速；
      // 每一步都挑离蛇头最远的方向，从不犯错：默认设计就是追不上
      function foodStep() {
        if (!food) return;
        var head = body[0];
        if (wrapDist(head.r, head.c, food.r, food.c) > 3) return;
        var opts = [], i, r, c;
        for (i = 0; i < 4; i++) {
          r = (food.r + DIRS[i][0] + H) % H;
          c = (food.c + DIRS[i][1] + W) % W;
          if (hasCell(body, r, c, false)) continue;
          opts.push({ r: r, c: c });
        }
        if (!opts.length) return;
        var best = null, bestD = -1;
        for (var k = 0; k < opts.length; k++) {
          var nd = wrapDist(head.r, head.c, opts[k].r, opts[k].c);
          if (nd > bestD) { bestD = nd; best = opts[k]; }
        }
        if (best) { food.r = best.r; food.c = best.c; }
      }
      function snakeStep() {
        var head = body[0];
        var r = (head.r + dir[0] + H) % H, c = (head.c + dir[1] + W) % W;      // 四周无墙：循环地图
        if (hasCell(body, r, c, true)) {                                         // 只有咬到自己才算输
          api.over = true; ctx.beep(180, 400, 1); return;
        }
        body.unshift({ r: r, c: c });
        if (food && r === food.r && c === food.c) {
          eaten++;
          ctx.beep(980, 70, 1);
          placeFood();
        } else {
          body.pop();
        }
      }
      function draw() {
        drawBody(fb, body);
        if (food && (blink % 500) < 250) fb.set(food.r, food.c, 1);
        for (var i = 0; i < Math.min(13, eaten); i++) fb.food(i, 1);
        fb.icon('score', 1);
        fb.setScore(eaten * 10); fb.setLevel(body.length); fb.setSpeed(Math.min(19, 1 + ((eaten / 2) | 0)));
      }
      function step(dt) {
        if (api.over) return;
        blink += dt;
        for (var k = 0; k < KEYS.length; k++) {
          var name = KEYS[k], d = KEYDIR[name];
          if (ctx.pressed(name) && !(d[0] === -dir[0] && d[1] === -dir[1])) { pending = d; }
        }
        acc += dt;
        var guard = 0;
        while (acc >= stepMs() && guard++ < 8 && !api.over) {
          acc -= stepMs();
          if (pending) { dir = pending; pending = null; }
          foodStep();          // 食物先躲，蛇再走
          snakeStep();
        }
        draw();
      }
      api.step = step;
      api.info = function () { return { body: body, food: food, eaten: eaten, len: body.length }; };
      placeFood();
      draw();
      return api;
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);