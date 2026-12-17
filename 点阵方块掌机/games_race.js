/* games_race.js — 赛车的一个改造版本（按经典方块掌机的赛车重写）
 * 原版玩法：两条车道，玩家车和障碍车都是 3×3 的赛车形状；路面不断向前滚动并逐渐加速，
 *           左右换道躲避障碍，里程就是分数。
 * 改造规则：赛车越开越慢，60 秒后彻底熄火；熄火后路面停住、分数冻结，
 *           但中线仍在闪、仍可左右换道，撞上停着的障碍照样算撞车。
 */
(function (g) {
  "use strict";
  var E23 = g.E23, Games = E23.Games;
  var W = 10, H = 20;
  var LANES = [0, 7];             // 两条车道：赛车（宽 3）左边缘所在列，贴着两侧；中间第 4、5 列是中线
  var CAR = [".#.", "###", "###"];
  var CAR_R = 16;                 // 玩家赛车上边缘所在行（占 16..18 行）
  var V0 = 8;                     // 初始速度：每秒 8 格
  var STALL_MS = 60000;           // 60 秒后彻底熄火

  Games.register({
    id: "race-stall",
    family: "race",
    title: "赛车·越开越慢直到熄火",
    create: function (ctx) {
      var fb = ctx.fb, rand = ctx.rand;
      var lane = 0;
      var obstacles = [];
      var dist = 0, t = 0, roadOff = 0, acc = 0, hold = {}, blink = 0, steps = 0;
      var blasts = [], crashMs = 0;
      var api = { over: false, won: false, step: null };

      function speed() { return t >= STALL_MS ? 0 : V0 * (1 - t / STALL_MS); }
      function scrollMs() { var v = speed(); return v > 0.25 ? 1000 / v : Infinity; }
      function crash() {
        for (var i = 0; i < obstacles.length; i++) {
          var o = obstacles[i];
          if (o.lane === lane && o.r <= CAR_R + 2 && o.r + 2 >= CAR_R) return true;
        }
        return false;
      }
      // 撞车：玩家车和被撞的障碍车一起爆炸，等爆炸播完再结算
      function startCrash() {
        var i, o;
        if (crashMs > 0) return;
        crashMs = Games.BLAST_MS + 60;
        blasts.push(new Games.Blast(ctx, CAR_R + 1, LANES[lane] + 1, 2));
        for (i = 0; i < obstacles.length; i++) {
          o = obstacles[i];
          if (o.lane === lane && o.r <= CAR_R + 2 && o.r + 2 >= CAR_R) {
            blasts.push(new Games.Blast(ctx, o.r + 1, LANES[o.lane] + 1, 1));
          }
        }
      }
      function canSpawn(l) {
        var other = 1 - l;
        for (var i = 0; i < obstacles.length; i++) {
          var o = obstacles[i];
          if (o.lane === l && o.r < 6) return false;                 // 这一道顶上还有车
          if (o.lane === other && o.r < 4 && o.r > -6) return false;  // 另一道刚出过车：留出换道空档
        }
        return true;
      }
      function scrollStep() {
        var i;
        roadOff++;
        dist++;
        steps++;
        for (i = obstacles.length - 1; i >= 0; i--) {
          obstacles[i].r++;
          if (obstacles[i].r > H) obstacles.splice(i, 1);
        }
        if (steps % 5 === 0) {
          var l = (rand() * 2) | 0;
          if (canSpawn(l)) { obstacles.push({ r: -3, lane: l }); ctx.beep(300, 40, 1); }
        }
        if (steps % 10 === 0) ctx.beep(200 + speed() * 40, 60, 1);
      }
      function car(r, c) {
        for (var a = 0; a < 3; a++) for (var b = 0; b < 3; b++) {
          if (CAR[a].charAt(b) === "#") {
            var rr = r + a, cc = c + b;
            if (rr >= 0 && rr < H && cc >= 0 && cc < W) fb.set(rr, cc, 1);
          }
        }
      }
      function draw() {
        var r, i;
        var phase = speed() > 0 ? roadOff : ((blink / 400) | 0);   // 熄火后中线还在闪
        for (r = 0; r < H; r++) {
          if (((r + phase) % 4) < 2) { fb.set(r, 4, 1); fb.set(r, 5, 1); }
        }
        for (i = 0; i < obstacles.length; i++) car(obstacles[i].r, LANES[obstacles[i].lane]);
        if (crashMs <= 0) car(CAR_R, LANES[lane]);
        for (i = 0; i < blasts.length; i++) blasts[i].draw(fb);
        fb.icon("score", 1);
        fb.setScore(dist); fb.setLevel(1); fb.setSpeed(Math.min(19, Math.round(speed())));
      }
      function step(dt) {
        if (api.over) return;
        blink += dt;
        t += dt;
        var i;
        for (i = blasts.length - 1; i >= 0; i--) if (blasts[i].step(dt)) blasts.splice(i, 1);
        if (crashMs > 0) {                                // 撞车：等爆炸播完再结算
          crashMs -= dt;
          if (crashMs <= 0) { api.over = true; return; }
          draw();
          return;
        }
        var names = ["left", "right"], k;
        for (k = 0; k < 2; k++) {
          var name = names[k], dc = k === 0 ? -1 : 1;
          var go = false;
          if (ctx.pressed(name)) { go = true; hold[name] = 0; }
          else if (ctx.keys[name]) {
            hold[name] = (hold[name] || 0) + dt;
            if (hold[name] >= 180) { hold[name] = 0; go = true; }
          } else hold[name] = 0;
          if (go) {
            var nl = lane + dc;
            if (nl >= 0 && nl < LANES.length) { lane = nl; ctx.beep(440, 20, 1); }
          }
        }
        if (crash()) { startCrash(); draw(); return; }
        var sm = scrollMs();
        if (sm !== Infinity) {
          acc += dt;
          var guard = 0;
          while (acc >= sm && guard++ < 6) {
            acc -= sm;
            scrollStep();
            if (crash()) { startCrash(); break; }
          }
        } else acc = 0;                  // 熄火：路面不再滚动，但游戏没有停
        draw();
      }
      api.step = step;
      api.info = function () {
        return { obstacles: obstacles, lane: lane, dist: dist, t: t, speed: speed(), roadOff: roadOff };
      };
      draw();
      return api;
    }
  });
})(typeof window !== "undefined" ? window : globalThis);
