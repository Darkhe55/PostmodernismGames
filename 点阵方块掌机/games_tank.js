/* games_tank.js — 坦克大战的一个改造版本（按经典方块掌机的坦克大战重写）
 * 坦克占 3×3 格：玩家 7 格、敌人 5 格，形状不同；子弹是单格。
 * 四个方向键：首次按下新方向只转向，再按（或按住）才前进。
 * 改造规则：敌人不发射子弹，但会把玩家的子弹反弹回来击杀玩家；
 *           敌人被玩家卡住不动满 5 秒即死亡并计分（被卡住时越闪越快）。
 * 键位：left / right / down / rotate（上键）转向或前进；
 *       START 短按开火，长按 1.2 秒回菜单。
 */
(function (g) {
  "use strict";
  var E23 = g.E23, Games = E23.Games;
  var W = 10, H = 20;
  var DIRS = { up: [-1, 0], right: [0, 1], down: [1, 0], left: [0, -1] };
  var KEYDIR = { rotate: "up", down: "down", left: "left", right: "right" };
  var DIRNAMES = ["up", "right", "down", "left"];
  var DIRV = [DIRS.up, DIRS.right, DIRS.down, DIRS.left];
  var SPR_P = {
    up: [".#.", "###", "###"],
    right: ["##.", "###", "##."],
    down: ["###", "###", ".#."],
    left: [".##", "###", ".##"]
  };
  var SPR_E = {
    up: [".#.", ".#.", "###"],
    right: ["#..", "###", "#.."],
    down: ["###", ".#.", ".#."],
    left: ["..#", "###", "..#"]
  };
  var SPAWN_C = [0, 3, 7];
  var WALLS = [[5, 1], [5, 2], [5, 7], [5, 8], [9, 4], [9, 5], [13, 0], [13, 1], [13, 8], [13, 9]];
  var START_R = 17, START_C = 3;
  var BULLET_MS = 70, STUCK_MS = 5000, MAX_BOUNCE = 4;

  Games.register({
    id: "tank-stuck",
    family: "tank",
    title: "坦克大战·卡住它五秒",
    create: function (ctx) {
      var fb = ctx.fb, rand = ctx.rand;
      var walls = new Uint8Array(W * H);
      var i;
      for (i = 0; i < WALLS.length; i++) walls[WALLS[i][0] * W + WALLS[i][1]] = 1;
      var player = { r: START_R, c: START_C, dir: "up" };
      var enemies = [], bullets = [];
      var lives = 3, score = 0, wave = 1;
      var eAcc = 0, bAcc = 0, hold = {}, blink = 0, safe = 0, spawnLeft = 0, spawnAcc = 0;
      var blasts = [], endMs = 0, respawnMs = 0;
      var api = { over: false, won: false, step: null };

      function enemyMs() { return Math.max(240, 520 - wave * 30); }
      function overlap(r1, c1, r2, c2) { return Math.abs(r1 - r2) < 3 && Math.abs(c1 - c2) < 3; }
      function inBox(b, t) { return b.r >= t.r && b.r < t.r + 3 && b.c >= t.c && b.c < t.c + 3; }
      function blocked(r, c, self) {
        var a, b, k, e;
        if (r < 0 || c < 0 || r + 3 > H || c + 3 > W) return true;
        for (a = 0; a < 3; a++) for (b = 0; b < 3; b++) if (walls[(r + a) * W + (c + b)]) return true;
        if (self !== player && overlap(r, c, player.r, player.c)) return true;
        for (k = 0; k < enemies.length; k++) {
          e = enemies[k];
          if (e !== self && overlap(r, c, e.r, e.c)) return true;
        }
        return false;
      }
      function startWave() { spawnLeft = Math.min(6, 2 + wave); spawnAcc = 0; }
      function spawnEnemy() {
        var c = SPAWN_C[(rand() * SPAWN_C.length) | 0];
        if (blocked(0, c, null)) return false;
        enemies.push({ r: 0, c: c, dir: "down", stuck: 0 });
        return true;
      }
      function wallsAt(r, c) {
        if (r < 0 || c < 0 || r + 3 > H || c + 3 > W) return true;
        for (var a = 0; a < 3; a++) for (var b = 0; b < 3; b++) if (walls[(r + a) * W + (c + b)]) return true;
        return false;
      }
      function enemyBlocks(r, c, self) {
        for (var j = 0; j < enemies.length; j++) {
          var e = enemies[j];
          if (e !== self && overlap(r, c, e.r, e.c)) return true;
        }
        return false;
      }
      function touching(r, c) {
        for (var k = 0; k < 4; k++) if (overlap(r + DIRV[k][0], c + DIRV[k][1], player.r, player.c)) return true;
        return false;
      }
      // 从「已经贴住玩家」的所有位置出发做广度优先，得到每个 3x3 位置离玩家的步数；
      // 每个敌人各自算一遍（把别的敌人当成障碍），这样它们会绕开砖墙和彼此逼近
      function distField(self) {
        var d = new Int16Array(W * H), q = [], h, k, r, c;
        for (h = 0; h < d.length; h++) d[h] = -1;
        for (r = 0; r + 3 <= H; r++) for (c = 0; c + 3 <= W; c++) {
          if (wallsAt(r, c) || overlap(r, c, player.r, player.c)) continue;
          if (enemyBlocks(r, c, self) || !touching(r, c)) continue;
          d[r * W + c] = 0;
          q.push(r * W + c);
        }
        for (h = 0; h < q.length; h++) {
          var cur = q[h], cr = (cur / W) | 0, cc = cur % W;
          for (k = 0; k < 4; k++) {
            var nr = cr + DIRV[k][0], nc = cc + DIRV[k][1], idx = nr * W + nc;
            if (wallsAt(nr, nc) || d[idx] >= 0) continue;
            if (overlap(nr, nc, player.r, player.c)) continue;        // 不能站进玩家坦克里
            if (enemyBlocks(nr, nc, self)) continue;
            d[idx] = d[cur] + 1;
            q.push(idx);
          }
        }
        return d;
      }
      function enemyStep(e) {
        var d = distField(e);
        var here = d[e.r * W + e.c];
        if (here === 0) {                                                        // 已经贴住玩家：被卡住
          for (var k2 = 0; k2 < 4; k2++) {
            if (overlap(e.r + DIRV[k2][0], e.c + DIRV[k2][1], player.r, player.c)) { e.dir = DIRNAMES[k2]; break; }
          }
          e.stuck += enemyMs();
          return;
        }
        var bestD = here < 0 ? 9999 : here, best = -1, k, free = [];
        for (k = 0; k < 4; k++) {
          var nr = e.r + DIRV[k][0], nc = e.c + DIRV[k][1];
          if (overlap(nr, nc, player.r, player.c)) continue;                      // 不能开进玩家坦克里
          if (blocked(nr, nc, e)) continue;
          free.push(k);
          var nd = d[nr * W + nc];
          if (nd >= 0 && nd < bestD) { bestD = nd; best = k; }
        }
        if (best < 0 && free.length) best = free[(rand() * free.length) | 0];      // 无路可走时随便挪一步，避免互相堵死
        if (best >= 0) {
          e.r += DIRV[best][0]; e.c += DIRV[best][1]; e.dir = DIRNAMES[best]; e.stuck = 0;
        }
      }
      function fire() {
        var d = DIRS[player.dir];
        var r = player.r + 1 + d[0] * 2, c = player.c + 1 + d[1] * 2;
        if (r < 0 || r >= H || c < 0 || c >= W) { ctx.beep(150, 40, 1); return; }
        if (walls[r * W + c]) { walls[r * W + c] = 0; ctx.beep(300, 30, 1); return; }
        var b = { r: r, c: c, dr: d[0], dc: d[1], reflected: false, bounces: 0 };
        for (var k = 0; k < enemies.length; k++) {
          if (inBox(b, enemies[k])) { b.dr = -b.dr; b.dc = -b.dc; b.reflected = true; b.bounces = 1; break; }
        }
        bullets.push(b);
        ctx.beep(1200, 40, 1);
      }
      function loseLife() {
        lives--;
        blasts.push(new Games.Blast(ctx, player.r + 1, player.c + 1, 2));   // 玩家被炸
        bullets.length = 0;
        if (lives <= 0) { endMs = Games.BLAST_MS + 60; return; }            // 等爆炸播完再结算
        respawnMs = Games.BLAST_MS + 60;                                      // 爆炸播完后重生
      }
      function bulletStep(b) {
        b.r += b.dr; b.c += b.dc;
        if (b.r < 0 || b.r >= H || b.c < 0 || b.c >= W) return true;
        if (walls[b.r * W + b.c]) { walls[b.r * W + b.c] = 0; ctx.beep(300, 30, 1); return true; }
        for (var k = 0; k < enemies.length; k++) {
          if (inBox(b, enemies[k])) {                    // 打在敌人身上：反弹
            b.dr = -b.dr; b.dc = -b.dc; b.reflected = true; b.bounces++;
            ctx.beep(660, 40, 1);
            return b.bounces > MAX_BOUNCE;
          }
        }
        if (b.reflected && inBox(b, player)) {
          if (safe > 0 || respawnMs > 0 || endMs > 0) return true;
          loseLife();
          return true;
        }
        return false;
      }
      function spr(s, r, c) {
        for (var a = 0; a < 3; a++) for (var b = 0; b < 3; b++) {
          if (s[a].charAt(b) === "#") {
            var rr = r + a, cc = c + b;
            if (rr >= 0 && rr < H && cc >= 0 && cc < W) fb.set(rr, cc, 1);
          }
        }
      }
      function draw() {
        var r, c, i2, e, period;
        for (r = 0; r < H; r++) for (c = 0; c < W; c++) if (walls[r * W + c]) fb.set(r, c, 1);
        for (i2 = 0; i2 < enemies.length; i2++) {
          e = enemies[i2];
          if (e.stuck > 0) {
            period = Math.max(120, 520 - ((e.stuck / 12) | 0));
            if ((((blink / period) | 0) % 2) === 1) continue;      // 被卡住时越闪越快
          }
          spr(SPR_E[e.dir], e.r, e.c);
        }
        if (respawnMs <= 0 && endMs <= 0 && (safe <= 0 || (blink % 200) < 120)) spr(SPR_P[player.dir], player.r, player.c);
        for (i2 = 0; i2 < bullets.length; i2++) fb.set(bullets[i2].r, bullets[i2].c, 1);
        for (i2 = 0; i2 < blasts.length; i2++) blasts[i2].draw(fb);
        fb.icon("score", 1);
        fb.setScore(score); fb.setLevel(Math.min(19, wave)); fb.setSpeed(Math.min(19, lives));
      }
      function step(dt) {
        if (api.over) return;
        blink += dt;
        if (safe > 0) safe -= dt;
        var i2;
        for (i2 = blasts.length - 1; i2 >= 0; i2--) if (blasts[i2].step(dt)) blasts.splice(i2, 1);
        if (endMs > 0) {                                    // 玩家被炸：等爆炸播完再结算
          endMs -= dt;
          if (endMs <= 0) { api.over = true; return; }
          draw();
          return;
        }
        if (respawnMs > 0) {                                // 阵亡：爆炸播完后重生
          respawnMs -= dt;
          if (respawnMs <= 0) {
            var taken = false;
            for (i2 = 0; i2 < enemies.length; i2++) if (overlap(START_R, START_C, enemies[i2].r, enemies[i2].c)) taken = true;
            if (taken) respawnMs = 200;                       // 出生点被敌人占着：再等等
            else { player.r = START_R; player.c = START_C; player.dir = "up"; safe = 2000; }
          }
        }
        for (var name in KEYDIR) {
          if (respawnMs > 0) break;
          var dir = KEYDIR[name], go = false;
          if (ctx.pressed(name)) { go = true; hold[name] = 0; }
          else if (ctx.keys[name]) {
            hold[name] = (hold[name] || 0) + dt;
            if (hold[name] >= 170) { hold[name] = 0; go = true; }
          } else hold[name] = 0;
          if (!go) continue;
          if (player.dir !== dir) { player.dir = dir; ctx.beep(520, 20, 1); continue; }   // 新方向：先转向
          var d = DIRS[dir], nr = player.r + d[0], nc = player.c + d[1];
          if (!blocked(nr, nc, player)) { player.r = nr; player.c = nc; ctx.beep(440, 20, 1); }
        }
        if (ctx.pressed("start") && respawnMs <= 0) fire();
        if (spawnLeft > 0) {
          spawnAcc += dt;
          if (spawnAcc >= 700) { spawnAcc = 0; if (spawnEnemy()) spawnLeft--; }
        }
        eAcc += dt; bAcc += dt;
        var guard = 0;
        while (eAcc >= enemyMs() && guard++ < 6) {
          eAcc -= enemyMs();
          for (var i3 = enemies.length - 1; i3 >= 0; i3--) {
            var e = enemies[i3];
            enemyStep(e);
            if (e.stuck >= STUCK_MS) {                     // 被玩家卡住不动满 5 秒：爆炸、计分
              blasts.push(new Games.Blast(ctx, e.r + 1, e.c + 1, 2));
              enemies.splice(i3, 1);
              score += 100;
            }
          }
        }
        guard = 0;
        while (bAcc >= BULLET_MS && guard++ < 8 && !api.over && endMs <= 0) {
          bAcc -= BULLET_MS;
          for (var j = bullets.length - 1; j >= 0; j--) {
            if (bulletStep(bullets[j])) bullets.splice(j, 1);
            if (api.over) break;
          }
        }
        if (!api.over && endMs <= 0 && spawnLeft === 0 && enemies.length === 0) {
          wave++;
          startWave();
          ctx.beep(1200, 200, 1);
        }
        draw();
      }
      api.step = step;
      api.info = function () {
        return { player: player, enemies: enemies, bullets: bullets, walls: walls,
                 lives: lives, score: score, wave: wave, spawnLeft: spawnLeft };
      };
      startWave();
      draw();
      return api;
    }
  });
})(typeof window !== "undefined" ? window : globalThis);
