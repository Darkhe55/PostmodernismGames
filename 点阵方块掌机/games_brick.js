/* games_brick.js — 打砖块的三个改造版本（ROM 里没有打砖块，这三个是原生新写的）
 * 1) brick-grow   ：左键让挡板向左伸一格、右键向右伸一格；可以铺满底部，铺满后不能再动
 * 2) brick-fade   ：开局 3 秒后挡板开始闪烁并逐渐收缩到 1 格，闪烁越来越慢，
 *                   直到某次隐身超过 5 秒后彻底不再显形
 * 3) brick-thick  ：挡板随时间变厚（始终离最矮的砖块留 3 格），侧面碰撞反转法向，
 *                   按住 rotate 压缩厚度并蓄力，松手后第一次弹球按按住时长线性加速，
 *                   之后每次撞击减速 1/3 直到回到原速
 */
(function (g) {
  'use strict';
  var E23 = g.E23, Games = E23.Games;
  var W = 10, H = 20;

  function makeBrick(ctx, cfg) {
    var fb = ctx.fb, rand = ctx.rand;
    var bricks = new Uint8Array(W * H);
    var pad = { c0: 3, len: cfg.len0, thick: cfg.thick0 || 1 };
    var ball = null;
    var lives = 3, score = 0, level = 1, bricksLeft = 0;
    var speedMult = 1, acc = 0, stuck = 0, pause = 0;
    var visible = true, phase = 'on', phaseMs = 0, cycle = 0, shrinkAcc = 0, elapsed = 0;
    var holdMs = 0, boost = 0, naturalThick = cfg.thick0 || 1, thickAcc = 0, compAcc = 0, restAcc = 0;
    var hold = {};
    var api = { over: false, won: false, step: null };

    function baseMs() { return Math.max(120, 210 - (level - 1) * 12); }
    function padTop() { return H - pad.thick; }
    function padHit(r, c) {
      return visible && r >= padTop() && r <= H - 1 && c >= pad.c0 && c < pad.c0 + pad.len;
    }
    function brickAt(r, c) {
      return r >= 0 && r < H && c >= 0 && c < W && bricks[r * W + c] === 1;
    }
    function lowestBrick() {
      for (var r = H - 1; r >= 0; r--) {
        for (var c = 0; c < W; c++) if (bricks[r * W + c]) return r;
      }
      return -1;
    }
    function maxThick() {
      var low = lowestBrick();
      if (low < 0) return H;
      return Math.max(1, 16 - low);          // 挡板顶行 >= 最矮砖块 + 4：中间留 3 格
    }
    function fillBricks() {
      var r, c;
      bricks.fill(0);
      bricksLeft = 0;
      var rows = 4 + ((level - 1) % 3);
      for (r = 1; r <= rows; r++) {
        for (c = 0; c < W; c++) {
          var v = ((r + c + level) % 2 === 0) ? 1 : 0;
          if (level % 3 === 0 && (c === 0 || c === W - 1)) v = 0;
          if (v) { bricks[r * W + c] = 1; bricksLeft++; }
        }
      }
    }
    function respawn() {
      ball = { r: Math.max(0, padTop() - 1), c: Math.min(W - 1, pad.c0 + (pad.len >> 1)), dr: -1, dc: rand() < 0.5 ? 1 : -1 };
      speedMult = 1;
      pause = 600;
      stuck = 0;
    }
    function loseBall() {
      lives--;
      ctx.beep(160, 400, 1);
      if (lives <= 0) { api.over = true; ball = null; return; }
      respawn();
    }
    function hitBrick(r, c) {
      bricks[r * W + c] = 0;
      bricksLeft--;
      score += 10;
      ctx.beep(880, 40, 1);
    }
    function onBounce() {
      if (boost > 0) { speedMult = 1 + boost; boost = 0; }
      else if (speedMult > 1) {
        speedMult = 1 + (speedMult - 1) * (2 / 3);        // 每次撞击减速 1/3
        if (speedMult < 1.02) speedMult = 1;
      }
    }
    function ballStep() {
      if (!ball) return;
      var r = ball.r, c = ball.c, dr = ball.dr, dc = ball.dc;
      var nr = r + dr, nc = c + dc;
      if (nc < 0 || nc >= W) { dc = -dc; nc = c + dc; }
      if (nr < 0) { dr = -dr; nr = r + dr; }
      if (nr > H - 1) { loseBall(); return; }
      if (brickAt(nr, nc)) {
        hitBrick(nr, nc);
        if (brickAt(nr, c) && !brickAt(r, nc)) dr = -dr;
        else if (brickAt(r, nc) && !brickAt(nr, c)) dc = -dc;
        else { dr = -dr; dc = -dc; }
        ball.dr = dr; ball.dc = dc;
        onBounce();
        if (++stuck > 12) { loseBall(); }
        return;
      }
      if (padHit(nr, nc)) {
        var side = !padHit(nr, c);
        if (side && !cfg.sideNormal) dc = -dc;
        else dr = -dr;                     // 顶面碰撞；或「侧面碰撞反转法向」
        ball.dr = dr; ball.dc = dc;
        ctx.beep(520, 30, 1);
        onBounce();
        if (++stuck > 12) { loseBall(); }
        return;
      }
      ball.r = nr; ball.c = nc; ball.dr = dr; ball.dc = dc;
      stuck = 0;
    }
    function ballInPad(c0, len, thick) {
      if (!ball) return false;
      return ball.r >= H - thick && ball.r <= H - 1 && ball.c >= c0 && ball.c < c0 + len;
    }
    function movePad(dc) {
      if (!cfg.canMove) return;
      var nc = pad.c0 + dc;
      if (nc < 0 || nc + pad.len > W) return;
      if (ballInPad(nc, pad.len, pad.thick)) return;      // 不把球夹进挡板里
      pad.c0 = nc;
      ctx.beep(440, 20, 1);
    }
    function extendPad(dc) {
      if (dc < 0) {
        if (pad.c0 <= 0) return false;
        pad.c0--; pad.len++;
      } else {
        if (pad.c0 + pad.len >= W) return false;
        pad.len++;
      }
      ctx.beep(660, 20, 1);
      return true;
    }
    function padInput(dt) {
      var names = ['left', 'right'], k;
      for (k = 0; k < 2; k++) {
        var name = names[k], dc = k === 0 ? -1 : 1;
        if (ctx.pressed(name)) { if (cfg.extend) extendPad(dc); else movePad(dc); hold[name] = 0; }
        else if (ctx.keys[name]) {
          hold[name] = (hold[name] || 0) + dt;
          if (hold[name] >= 90) { hold[name] = 0; if (cfg.extend) extendPad(dc); else movePad(dc); }
        } else hold[name] = 0;
      }
    }
    function stepFade(dt) {
      // 3 秒后开始闪烁；闪烁节奏越来越慢；隐身超过 5 秒后彻底不再显形
      elapsed += dt;
      if (elapsed < 3000) return;
      phaseMs += dt;
      var onMs = 350 * Math.pow(1.2, cycle), offMs = 300 * Math.pow(1.4, cycle);
      if (phase === 'on') {
        if (phaseMs >= onMs) { phase = 'off'; phaseMs = 0; }
      } else {
        if (phaseMs >= offMs) {
          if (offMs > 5000) { visible = false; phase = 'gone'; return; }   // 这一次隐身超过 5 秒：再也不显形
          phase = 'on'; phaseMs = 0; cycle++;
        }
      }
      visible = phase === 'on';
      shrinkAcc += dt;
      if (shrinkAcc >= 5000 && pad.len > 1) {
        shrinkAcc = 0;
        pad.len--;
        if (pad.c0 + pad.len > W) pad.c0 = W - pad.len;
      }
    }
    function stepThick(dt) {
      // 自然变厚
      thickAcc += dt;
      if (thickAcc >= 4000) {
        thickAcc = 0;
        if (naturalThick < maxThick()) naturalThick++;
      }
      if (naturalThick > maxThick()) naturalThick = maxThick();
      if (pad.thick > naturalThick) pad.thick = naturalThick;
      // 按住 rotate：压缩厚度并蓄力
      if (ctx.keys.rotate) {
        holdMs += dt;
        compAcc += dt;
        if (compAcc >= 150 && pad.thick > 1) { compAcc = 0; pad.thick--; }
      } else {
        if (holdMs > 0) {
          boost = Math.min(3, holdMs * 0.0012);     // 按得越久，第一次弹球越快（线性）
          holdMs = 0;
          compAcc = 0;
        }
        // 松手后厚度恢复
        restAcc += dt;
        if (restAcc >= 120) {
          restAcc = 0;
          if (pad.thick < naturalThick && !ballInPad(pad.c0, pad.len, pad.thick + 1)) pad.thick++;
        }
      }
    }
    function draw() {
      var r, c;
      for (r = 0; r < H; r++) for (c = 0; c < W; c++) if (bricks[r * W + c]) fb.set(r, c, 1);
      if (visible) {
        for (r = padTop(); r < H; r++) for (c = pad.c0; c < pad.c0 + pad.len; c++) fb.set(r, c, 1);
      }
      if (ball) fb.set(ball.r, ball.c, 1);
      fb.icon('score', 1);
      fb.setScore(score); fb.setLevel(Math.min(19, level)); fb.setSpeed(Math.min(19, lives));
    }
    function step(dt) {
      if (api.over) return;
      padInput(dt);
      if (cfg.fade) stepFade(dt);
      if (cfg.thicken) stepThick(dt);
      if (pause > 0) { pause -= dt; draw(); return; }
      acc += dt;
      var interval = baseMs() / speedMult, guard = 0;
      while (acc >= interval && guard++ < 6 && !api.over) {
        acc -= interval;
        ballStep();
        if (!ball) break;
        if (bricksLeft <= 0) {
          level++;
          fillBricks();
          respawn();
          ctx.beep(1200, 200, 1);
          break;
        }
      }
      draw();
    }
    api.step = step;
    api.info = function () {
      return { pad: pad, ball: ball, bricks: bricks, lives: lives, score: score, level: level,
               bricksLeft: bricksLeft, visible: visible, speedMult: speedMult, boost: boost,
               naturalThick: naturalThick, maxThick: maxThick(), elapsed: elapsed, cycle: cycle };
    };
    fillBricks();
    respawn();
    draw();
    return api;
  }

  // ---------------------------------------------------------------- 1) 挡板只会伸展
  Games.register({
    id: 'brick-grow',
    family: 'brick',
    title: '打砖块·挡板只会伸展',
    create: function (ctx) {
      return makeBrick(ctx, { len0: 4, thick0: 1, canMove: false, extend: true });
    }
  });

  // ---------------------------------------------------------------- 2) 挡板闪烁收缩直到消失
  Games.register({
    id: 'brick-fade',
    family: 'brick',
    title: '打砖块·挡板会消失',
    create: function (ctx) {
      return makeBrick(ctx, { len0: 4, thick0: 1, canMove: true, fade: true });
    }
  });

  // ---------------------------------------------------------------- 3) 挡板变厚 + 蓄力
  Games.register({
    id: 'brick-thick',
    family: 'brick',
    title: '打砖块·挡板变厚与蓄力',
    create: function (ctx) {
      return makeBrick(ctx, { len0: 3, thick0: 1, canMove: true, thicken: true, sideNormal: true });
    }
  });
})(typeof window !== 'undefined' ? window : globalThis);