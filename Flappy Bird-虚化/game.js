/*
 * Flappy Bird · 虚化
 *
 * 逻辑常量与流程取自 Flappy Bird 1.2 (iOS) 的逐字节匹配反编译
 * （github.com/6a6179/flappy-bird-decomp 的 src/gameplay.c、scene*.c、
 *   native.c、renderer.c、engine_frame.c、view.m）。
 *
 * 与原版的差异只有需求指定的两处：
 *   1. 删除死亡判定。不再检测落地/天花板与管道碰撞。
 *      上下边界改为整屏 512 循环；管道不再碰撞，改为按主角位置做格点状虚化。
 *   2. 原版 Game Over 结算流程（分数面板、奖牌、火花、OK/MENU/SHARE 按钮、
 *      die/hit 音效）已按原样实现，但删除死亡判定后没有任何东西会触发它。
 *
 * 输入只有指针（原版只有触摸），未绑定键盘。
 */
(function () {
  'use strict';

  // ================= 原版常量 =================
  var SCREEN_W = 288, SCREEN_H = 512;        // game_objects.h: ScreenWidth / ScreenHeight
  var GROUND_Y = 400;                        // gameplay.h: GroundY（地面贴图顶边）
  var PIPE_GAP = 96;                         // gameplay.h: PipeGap
  var SPEED = 2;                             // game_reset: game->speed = 2
  var BIRD_W = 20, BIRD_H = 20;              // sprite_set_frames(&bird->sprite, "bird", 20, 20, 14, 14)
  var BIRD_INSET_X = 14, BIRD_INSET_Y = 14;
  var BIRD_HOME_X = 80, BIRD_HOME_Y = 246;   // bird_reset: sprite_place(&bird->sprite, 80, 246)
  var FLAP_VELOCITY = -5;                    // bird_flap
  var FLAP_GRAVITY = 0.3;
  var FLAP_ANGULAR_VELOCITY = -10;
  var ANGULAR_ACCELERATION = 0.4;
  var MAX_VELOCITY = 8;                      // bird_update
  var ANGLE_MIN = -20, ANGLE_MAX = 90;
  var PIPE_Y_BASE = 180, PIPE_Y_SPAN = 180;  // next_pipe_y: 180 + sample % 180
  var PIPE_Y_INIT = 274;                     // game_load_assets: pipe_y[i] = 274
  var SCORE_X = 144, SCORE_Y = 100;          // draw_course: font_place(score_font, 144, 100, 6, 1.0)
  var FONT_OVERLAP = 4;                      // init_font(&font->font, "font", 4)
  var MEDAL_BRONZE = 10, MEDAL_SILVER = 20, MEDAL_GOLD = 30, MEDAL_PLATINUM = 40;
  var EVENT_SLOTS = 50;                      // renderer.h: EngineEventSlots
  var EVENT_STEP_MS = 30;                    // viewGameFrame: delay[i] -= 30

  // ================= 本作新增：上下循环 + 管道虚化 =================
  var WRAP_H = SCREEN_H;                     // 循环周期 = 整屏 512
  var GHOST_INNER = 40;                      // 内圈半径：管道不透明度固定 12%
  var GHOST_OUTER = 120;                     // 外圈半径：光滑过渡到完全不透明
  var GHOST_CELL = 4;                        // 格点间距（屏幕固定点阵）
  var GHOST_MIN_ALPHA = 0.12;
  var GHOST_DOT_MIN = 1.4;                   // 内圈格点半径（密度最低）
  var GHOST_DOT_MAX = 3.0;                   // 外圈格点半径（格点连成实心）

  // ================= 枚举 =================
  // view_commands.h
  var ReportScore = 0, ShowLeaderboard = 1, OpenAppStore = 2, CopyrightTapped = 3,
      ShareScore = 4, ConfigureTitle = 6, RoundStarted = 7, RoundEnded = 8,
      PlayPoint = 9, PlaySwoosh = 10, PlayDie = 11, PlayHit = 12, PlayWing = 13;
  // gameplay.h: enum GameEvent
  var EventGameOver = 2, EventDieSound = 3, EventWingSound = 4, EventStartRound = 5,
      EventTitleScreen = 6, EventCopyright = 7;
  // game_objects.h
  var EASE_LINEAR = 0, EASE_CUBIC_OUT = 5, EASE_QUINT_OUT = 11;
  var PANEL_SLIDING_IN = 0, PANEL_COUNTING_SCORE = 1, PANEL_FINISHED = 2;
  var READY_FADING_IN = 0, READY_WAITING_FOR_TAP = 1, READY_FADING_OUT = 2;
  var GAME_OVER_FADING_IN = 0, GAME_OVER_SHOWING_PANEL = 1, GAME_OVER_FINISHED = 2;

  // ================= 缓动（native.c advance_tween）=================
  function cubicOut(t) { var u = t - 1; return u * u * u + 1; }
  function quintOut(t) { var u = t - 1; return u * u * u * u * u + 1; }
  // 原版按 100 点查表：SAMPLE(table) = table[(int)(progress * 100)]
  function sampleCurve(f, p) { return f(((p * 100) | 0) / 100); }

  function tweenNew() {
    return { start: 0, end: 0, distance: 0, durationTicks: 0, step: 0,
             tick: 0, curve: 0, finished: true, value: 0, progress: 0 };
  }
  function tweenStart(t, start, end, curve, seconds) {
    t.start = start; t.end = end; t.distance = end - start;
    t.durationTicks = (seconds * 60) | 0;
    t.step = 1 / t.durationTicks;
    t.tick = 0; t.curve = curve; t.finished = false; t.value = start;
  }
  // scene.c panel_tween：固定 30 tick
  function tweenPanel(t, from, to, easing) {
    t.start = from; t.end = to; t.distance = to - from;
    t.durationTicks = 30; t.step = 1 / 30; t.tick = 0; t.curve = easing;
    t.finished = false; t.value = from;
  }
  function advanceTween(t) {
    if (t.finished) return;
    t.tick++;
    t.progress = t.step * t.tick;
    if (t.curve === EASE_CUBIC_OUT) t.progress = sampleCurve(cubicOut, t.progress);
    else if (t.curve === EASE_QUINT_OUT) t.progress = sampleCurve(quintOut, t.progress);
    t.value = t.progress * t.distance + t.start;
    if (t.tick === t.durationTicks) { t.finished = true; t.value = t.end; t.progress = 1; }
  }
  function runningOrVisible(t) { return !t.finished || t.value !== 0; }

  // ================= 引擎状态（renderer.h AtlasEngine）=================
  var E = {
    delay: [], event: [], argument: [], queueWrite: 0,
    fade: tweenNew(), fadeEvent: 0,
    flash: tweenNew(),
    touchX: [], touchY: [], touchCount: 0,
    outType: [], outValue: [],
    score: 0, bestScore: 0, gamesPlayed: 0
  };
  (function () {
    for (var n = 0; n < EVENT_SLOTS; n++) { E.delay.push(0); E.event.push(0); E.argument.push(0); }
  })();

  function engineSchedule(ev, arg, delay) {
    E.event[E.queueWrite] = ev; E.argument[E.queueWrite] = arg; E.delay[E.queueWrite] = delay;
    if (++E.queueWrite > 49) E.queueWrite = 0;
  }
  function engineOutput(type, value) { E.outType.push(type); E.outValue.push(value); }
  function engineOutputScore(score) {
    E.outType.push(ReportScore); E.outValue.push(score);
    if (E.bestScore < score) E.bestScore = score;
  }
  // native.c start_transition：淡入淡出只在上一次补间结束后才启动
  function startTransition(mode, ev, seconds) {
    var f = E.fade;
    if (!f.finished) return;
    if (mode === 1) tweenStart(f, 0, 1, EASE_CUBIC_OUT, seconds);
    else tweenStart(f, 1, 0, EASE_CUBIC_OUT, seconds);
    advanceTween(f);
    E.fadeEvent = ev;
  }

  // ================= 原版 MWC 随机数 =================
  // view.m 的 GetTime 把毫秒时间戳转 int32 时饱和到 INT_MAX，
  // 于是 flap_random_w = flap_random_z = INT_MAX % 32000 = 27647，
  // 原版的管道高度序列因此是固定序列，这里照原样复现。
  var rndZ = 27647, rndW = 27647;
  function mwcStep() {
    rndZ = (Math.imul(36969, rndZ & 65535) + (rndZ >> 16)) >>> 0;
    rndW = (Math.imul(18000, rndW & 65535) + (rndW >> 16)) >>> 0;
  }
  function mwcPositive() {
    var s = ((rndZ << 16) + rndW) | 0;
    return s < 0 ? (0 - s) | 0 : s;
  }
  function nextPipeY() { mwcStep(); return PIPE_Y_BASE + (mwcPositive() % PIPE_Y_SPAN); }
  function sparkleRandom(span) { mwcStep(); return mwcPositive() % span; }

  // ================= 图集（renderer_atlas.c find_frames / find_sprite）=================
  var ATLAS = window.FB_ATLAS;
  var regions = [];
  (function () {
    for (var n = 0; n < ATLAS.regions.length; n++) {
      var r = ATLAS.regions[n];
      regions.push({ name: r[0], x: r[1], y: r[2], w: r[3], h: r[4] });
    }
  })();
  function findFrames(prefix) {
    var out = [];
    for (var n = 0; n < regions.length; n++) {
      if (regions[n].name.indexOf(prefix) === 0) out.push(regions[n]);
    }
    return out;
  }
  function findSprite(prefix) {
    for (var n = 0; n < regions.length; n++) {
      if (regions[n].name.indexOf(prefix) === 0) return regions[n];
    }
    return null;
  }

  // ================= 绘制 =================
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var img = null;

  function drawRegion(r, x, y, alpha) {
    var a = (alpha === undefined) ? 1 : alpha;
    if (a !== 1) ctx.globalAlpha = a;
    ctx.drawImage(img, r.x, r.y, r.w, r.h, x, y, r.w, r.h);
    if (a !== 1) ctx.globalAlpha = 1;
  }
  function drawRotated(r, x, y, alpha, angleDeg) {
    var hx = r.w >> 1, hy = r.h >> 1;
    ctx.save();
    if (alpha !== 1) ctx.globalAlpha = alpha;
    ctx.translate(x + hx, y + hy);
    ctx.rotate(angleDeg * Math.PI / 180);
    ctx.drawImage(img, r.x, r.y, r.w, r.h, -hx, -hy, r.w, r.h);
    ctx.restore();
  }
  // engine_frame.c overlay：把 32x32 的黑/白贴图铺满全屏
  function drawOverlay(r, alpha) {
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, r.x, r.y, r.w, r.h, -144, -256, 864, 1536);
    ctx.globalAlpha = 1;
  }

  // ================= 动画（native.c animation_tick / sprite_select_animation）=================
  function animationNew(name, frames, fps, loop) {
    return {
      name: name, frames: frames.slice(), count: frames.length,
      interval: (1000 / fps) | 0, repeat: loop & 0xff,
      elapsed: 0, index: 0, frame: frames[0], stopped: false
    };
  }
  function animationTick(a) {
    if (a.stopped) return;
    a.elapsed += 15;
    if (a.elapsed < a.interval) return;
    a.elapsed = 0;
    if (++a.index >= a.count) {
      if (a.repeat) a.index = 0; else a.stopped = true;
    }
    a.frame = a.frames[a.index];
  }
  function animationRewind(a) { a.elapsed = 0; a.index = 0; a.frame = a.frames[0]; }
  function selectAnimation(sprite, slot, restart) {
    var a = sprite.animations[slot];
    if (restart === 1) animationRewind(a);
    if (!a.repeat && a.stopped) animationRewind(a);
    a.stopped = false;
    sprite.animation = a;
  }

  // ================= 按钮（native.c button_*）=================
  function buttonNew(imageName) {
    var r = findSprite(imageName);
    return {
      image: r, x: 0, y: 0, width: r.w, height: r.h,
      down: false, pressed: false, released: false, touched: false,
      active: false, visible: false
    };
  }
  function buttonPlace(b, x, y) {
    b.x = x; b.y = y; b.active = true; b.visible = true;
    b.down = b.pressed = b.released = b.touched = false;
  }
  function buttonHide(b) { b.active = false; b.visible = false; }
  function buttonUpdate(b) {
    var touched = false;
    for (var n = 0; n < E.touchCount; n++) {
      if (E.touchX[n] > b.x && E.touchX[n] < b.x + b.width &&
          E.touchY[n] > b.y && E.touchY[n] < b.y + b.height) { touched = true; break; }
    }
    b.touched = touched;
    b.pressed = false; b.released = false;
    if (b.touched !== b.down) {
      if (b.down) { b.released = true; b.down = false; }
      else { b.pressed = true; b.down = true; }
    }
  }
  function buttonDraw(b) { drawRegion(b.image, b.x, b.down ? b.y + 2 : b.y, 1); }

  // ================= 鸟（gameplay.c bird_*）=================
  var BIRD_FRAME_ORDER = [0, 1, 2, 1, 0, 1, 2, 1, 0, 1, 2, 1];
  var bird = {
    frames: [], animations: [], animation: null,
    x: 0, y: 0, width: BIRD_W, height: BIRD_H,
    insetX: BIRD_INSET_X, insetY: BIRD_INSET_Y,
    alpha: 1, active: false, visible: false,
    angle: 0, angularVelocity: 0, angularAcceleration: 0,
    velocity: 0, gravity: 1,
    hovering: true, phase: 0, bobY: 0, color: 0
  };

  function spritePlace(s, x, y) { s.x = x; s.y = y; s.active = true; s.visible = true; s.alpha = 1; }

  // bird_construct：两套动画共用同一组 12 帧，flap 30fps 不循环，auto 10fps 循环
  function birdConstruct() {
    bird.frames = findFrames('bird');
    bird.animations[0] = animationNew('flap', BIRD_FRAME_ORDER, 30, 0);
    bird.animations[1] = animationNew('auto', BIRD_FRAME_ORDER, 10, 1);
    bird.hovering = true;
  }

  // bird_reset：配色权重 6:2:2
  function birdReset() {
    spritePlace(bird, BIRD_HOME_X, BIRD_HOME_Y);
    bird.angle = 0;
    bird.velocity = 0;
    bird.gravity = 1;
    bird.angularAcceleration = ANGULAR_ACCELERATION;
    bird.hovering = true;
    bird.phase = 0;
    selectAnimation(bird, 1, 1);
    var roll = (Math.random() * 10) | 0;
    bird.color = roll <= 5 ? 0 : (roll <= 7 ? 1 : 2);
  }

  function birdFlap() {
    if (bird.hovering) bird.hovering = false;
    // 原版此处有 if (sprite.y < 0 || hit) return;。
    // 本作 y 恒在 [0, 512)，且死亡判定已删除（hit 恒为 false），该早退永不触发，故省略。
    selectAnimation(bird, 0, 1);
    bird.velocity = FLAP_VELOCITY;
    bird.gravity = FLAP_GRAVITY;
    bird.angularVelocity = FLAP_ANGULAR_VELOCITY;
    bird.angularAcceleration = ANGULAR_ACCELERATION;
    engineSchedule(EventWingSound, 0, 5);
  }

  function birdUpdate() {
    if (bird.active && bird.animation) animationTick(bird.animation);
    if (!bird.hovering) {
      bird.bobY = 0;
      bird.velocity += bird.gravity;
      if (bird.velocity > MAX_VELOCITY) bird.velocity = MAX_VELOCITY;
      bird.y = Math.trunc(bird.y + bird.velocity);
      // 原版：y > GroundY - height 时夹住并清零速度/重力（落地死亡的一部分）。
      // 本作删除死亡判定，改为整屏 512 循环。
      bird.y = ((bird.y % WRAP_H) + WRAP_H) % WRAP_H;
      bird.angle += bird.angularVelocity;
      bird.angularVelocity += bird.angularAcceleration;
      if (bird.angle < ANGLE_MIN) bird.angle = ANGLE_MIN;
      else if (bird.angle > ANGLE_MAX) bird.angle = ANGLE_MAX;
    } else {
      bird.phase += 8;
      if (bird.phase === 360) bird.phase = 0;
      bird.bobY = 4 * Math.sin(bird.phase * Math.PI / 180);
    }
  }

  function birdDraw() {
    if (!bird.visible) return;
    var base = 3 * bird.color;
    var image = bird.frames[base + 1];
    if (bird.animation && !bird.animation.stopped) image = bird.frames[base + bird.animation.frame];
    var dx = bird.x - bird.insetX;
    var dy = Math.trunc((bird.y - bird.insetY) + bird.bobY);
    drawRotated(image, dx, dy, 1, bird.angle);
    // 上下循环：跨越边界时在另一侧同时画一份，保证穿出/穿入连续。
    // 旋转后精灵的纵向范围是 y+10 ± 34。
    if (bird.y > WRAP_H - 44) drawRotated(image, dx, dy - WRAP_H, 1, bird.angle);
    if (bird.y < 24) drawRotated(image, dx, dy + WRAP_H, 1, bird.angle);
  }

  // ================= 管道（gameplay.c）=================
  var pipeUp = null, pipeDown = null, pipeSpacing = 0;
  var pipeX = [0, 0, 0], pipeY = [0, 0, 0];
  var speed = SPEED, warmup = 1, landX = 0;
  var titleScreen = true, background = null;

  // game_load_assets：pipe_spacing = (ScreenWidth - 3 * pipe->width / 2) / 2
  function pipesInit() {
    pipeUp = findSprite('pipe_up');
    pipeDown = findSprite('pipe_down');
    pipeSpacing = (SCREEN_W - 3 * pipeUp.w / 2) / 2;
    pipeX[0] = pipeSpacing - (pipeUp.w >> 1);
    pipeY[0] = PIPE_Y_INIT;
    pipeX[1] = pipeX[0] + pipeSpacing + pipeUp.w;
    pipeY[1] = PIPE_Y_INIT;
    pipeX[2] = pipeX[1] + pipeSpacing + pipeUp.w;
    pipeY[2] = PIPE_Y_INIT;
  }

  // scroll_pipes
  function scrollPipes() {
    pipeX[0] -= speed; pipeX[1] -= speed; pipeX[2] -= speed;
    var first = pipeX[0];
    var birdX = bird.x;
    if (speed > 0 && warmup <= 0 && (first === birdX || first === birdX - 1)) {
      E.score++;
      engineOutput(PlayPoint, 0);
    }
    if (pipeX[0] >= -pipeUp.w) return;
    pipeX[0] = pipeX[1]; pipeY[0] = pipeY[1];
    pipeX[1] = pipeX[2]; pipeY[1] = pipeY[2];
    pipeX[2] = pipeX[1] + pipeSpacing + pipeUp.w;
    pipeY[2] = nextPipeY();
    if (warmup > 0 && --warmup === 0) {
      pipeX[1] = -pipeUp.w;
      pipeX[0] = -pipeUp.w;
    }
  }

  // ================= 管道格点状虚化（本作新增）=================
  // 管道不再碰撞。主角周围内圈半径内管道不透明度固定 12%，内圈到外圈之间用
  // smoothstep 光滑过渡到 100%；同时格点半径随距离递增，外圈处格点连成实心。
  // 格点阵固定在屏幕上（不随管道滚动），避免闪烁。
  var pipeLayer = null, pipeLayerCtx = null, pipeLayerData = null;
  var pipeUpPx = null, pipeDownPx = null;

  function ghostInit() {
    var c = document.createElement('canvas');
    c.width = ATLAS.size; c.height = ATLAS.size;
    var x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    pipeUpPx = x.getImageData(pipeUp.x, pipeUp.y, pipeUp.w, pipeUp.h).data;
    pipeDownPx = x.getImageData(pipeDown.x, pipeDown.y, pipeDown.w, pipeDown.h).data;
    pipeLayer = document.createElement('canvas');
    pipeLayer.width = SCREEN_W; pipeLayer.height = SCREEN_H;
    pipeLayerCtx = pipeLayer.getContext('2d');
    pipeLayerData = pipeLayerCtx.createImageData(SCREEN_W, SCREEN_H);
  }

  // 纵向差按 512 周期折叠，鸟跨越上下边界时虚化圆仍然连续
  function wrapDelta(v) {
    v = v % WRAP_H;
    if (v > WRAP_H / 2) v -= WRAP_H;
    else if (v < -WRAP_H / 2) v += WRAP_H;
    return v;
  }

  function ghostBlit(dst, src, px, py, w, h, bx, by) {
    var y0 = Math.max(0, py), y1 = Math.min(SCREEN_H, py + h);
    var x0 = Math.max(0, px), x1 = Math.min(SCREEN_W, px + w);
    if (y0 >= y1 || x0 >= x1) return;
    var half = GHOST_CELL / 2;
    for (var y = y0; y < y1; y++) {
      var dy = wrapDelta(y + 0.5 - by);
      var rowDst = y * SCREEN_W * 4;
      var rowSrc = (y - py) * w * 4;
      for (var x = x0; x < x1; x++) {
        var so = rowSrc + (x - px) * 4;
        var sa = src[so + 3];
        if (sa === 0) continue;
        var dx = x + 0.5 - bx;
        var d = Math.sqrt(dx * dx + dy * dy);
        var a = 1, m = 1;
        if (d < GHOST_OUTER) {
          var t = d <= GHOST_INNER ? 0 : (d - GHOST_INNER) / (GHOST_OUTER - GHOST_INNER);
          var s = t * t * (3 - 2 * t);
          a = GHOST_MIN_ALPHA + (1 - GHOST_MIN_ALPHA) * s;
          var r = GHOST_DOT_MIN + (GHOST_DOT_MAX - GHOST_DOT_MIN) * s;
          var cx = (x % GHOST_CELL) + 0.5 - half;
          var cy = (y % GHOST_CELL) + 0.5 - half;
          m = r + 0.5 - Math.sqrt(cx * cx + cy * cy);
          if (m < 0) m = 0; else if (m > 1) m = 1;
        }
        var o = rowDst + x * 4;
        dst[o] = src[so]; dst[o + 1] = src[so + 1]; dst[o + 2] = src[so + 2];
        dst[o + 3] = sa * a * m;
      }
    }
  }

  // draw_course 的管道部分：warmup > 0 时不画，第 3 根只在进入屏幕后画
  function drawPipes() {
    if (warmup > 0) return;
    var data = pipeLayerData.data;
    data.fill(0);
    var bx = bird.x + BIRD_W / 2, by = bird.y + BIRD_H / 2;
    var drawn = 0;
    for (var i = 0; i < 3; i++) {
      if (i === 2 && pipeX[2] >= SCREEN_W) continue;
      ghostBlit(data, pipeUpPx, pipeX[i], pipeY[i], pipeUp.w, pipeUp.h, bx, by);
      ghostBlit(data, pipeDownPx, pipeX[i], pipeY[i] - PIPE_GAP - pipeDown.h,
                pipeDown.w, pipeDown.h, bx, by);
      drawn++;
    }
    if (!drawn) return;
    pipeLayerCtx.putImageData(pipeLayerData, 0, 0);
    ctx.drawImage(pipeLayer, 0, 0);
  }

  // ================= 分数（renderer.c init_font / draw_text）=================
  var fontGlyph = {}, fontAdvance = {}, fontHeight = 0;

  function fontInit() {
    var list = findFrames('font');
    for (var n = 0; n < list.length; n++) {
      var code = parseInt(list[n].name.replace(/[^0-9]/g, ''), 10);
      fontGlyph[code] = list[n];
      fontAdvance[code] = list[n].w;
      if (list[n].h > fontHeight) fontHeight = list[n].h;
    }
    fontAdvance[32] = fontAdvance[48];   // 空格取数字 0 的步进
  }

  // font_place(font, 144, 100, 6, 1.0)：alignment 6 = 水平居中 + 垂直居中
  function drawScoreText(value) {
    var text = String(value >>> 0);
    var width = 0, n;
    for (n = 0; n < text.length; n++) width += fontAdvance[text.charCodeAt(n)] - FONT_OVERLAP;
    width += 2;
    var x = SCORE_X - ((width / 2) | 0);
    var y = SCORE_Y - ((fontHeight / 2) | 0);
    for (n = 0; n < text.length; n++) {
      var c = text.charCodeAt(n);
      var g = fontGlyph[c];
      if (g) drawRegion(g, x, y, 1);
      x += fontAdvance[c] - FONT_OVERLAP;
    }
  }

  // ================= Ready 提示（scene_overlays.c）=================
  var ready = { active: false, visible: false, tween: tweenNew(),
                stage: READY_FADING_IN, ready: null, tutorial: null };

  function readyInit() {
    ready.ready = findSprite('text_ready');
    ready.tutorial = findSprite('tutorial');
  }
  function updateReady() {
    advanceTween(ready.tween);
    if (ready.stage === READY_FADING_IN) {
      if (ready.tween.finished) ready.stage = READY_WAITING_FOR_TAP;
    } else if (ready.stage === READY_FADING_OUT) {
      if (ready.tween.finished) { ready.active = true; ready.visible = false; }
    }
  }
  function drawReady() {
    drawRegion(ready.ready, (SCREEN_W - ready.ready.w) >> 1, 146, ready.tween.value);
    drawRegion(ready.tutorial, (SCREEN_W - ready.tutorial.w) >> 1, 220, ready.tween.value);
  }

  // ================= 以下为原版 Game Over 结算流程 =================
  // 删除死亡判定后没有任何东西会调度 EventGameOver，因此这一段不可达；
  // 按「除死亡判定外与原版一致」的要求原样保留。
  var gameOver = { active: false, visible: false, tween: tweenNew(),
                   stage: GAME_OVER_FADING_IN, title: null,
                   offsetY: 0, velocity: 0, gravity: 0 };

  function gameOverInit() { gameOver.title = findSprite('text_game_over'); }
  function showGameOver() {
    gameOver.active = true; gameOver.visible = true;
    tweenStart(gameOver.tween, 0, 1, EASE_QUINT_OUT, 1.0);
    gameOver.offsetY = -1; gameOver.velocity = -2; gameOver.gravity = 0.25;
    gameOver.stage = GAME_OVER_FADING_IN;
    engineOutput(PlaySwoosh, 0);
  }
  function updateGameOver() {
    advanceTween(gameOver.tween);
    if (gameOver.offsetY < 0) {
      gameOver.offsetY = Math.trunc(gameOver.offsetY + gameOver.velocity);
      gameOver.velocity += gameOver.gravity;
    } else {
      gameOver.offsetY = 0;
    }
    if (gameOver.stage === GAME_OVER_FADING_IN) {
      if (gameOver.tween.finished) {
        gameOver.stage = GAME_OVER_SHOWING_PANEL;
        showScorePanel(E.score, E.bestScore, MEDAL_BRONZE, MEDAL_SILVER, MEDAL_GOLD, MEDAL_PLATINUM);
        engineOutput(PlaySwoosh, 0);
      }
    } else if (gameOver.stage === GAME_OVER_SHOWING_PANEL) {
      if (panel.stage === PANEL_FINISHED) gameOver.stage = GAME_OVER_FINISHED;
    }
  }
  function drawGameOver() {
    drawRegion(gameOver.title, (SCREEN_W - gameOver.title.w) >> 1,
               130 + gameOver.offsetY, gameOver.tween.value);
  }

  // scene.c ScorePanel / Medal
  var panel = {
    active: false, visible: false, x: 0, y: 0, width: 0, height: 0,
    score: 0, shownScore: 0, best: 0, newBest: false, finalY: 0,
    stage: PANEL_SLIDING_IN, tween: tweenNew(),
    bronze: 0, silver: 0, gold: 0, platinum: 0,
    background: null, newBadge: null, digits: null,
    medal: { active: false, visible: false, frames: [],
             x: 0, y: 0, width: 0, height: 0, frame: 0, untilSparkle: 0 }
  };

  function panelInit() {
    panel.background = findSprite('score_panel');
    panel.newBadge = findSprite('new');
    panel.digits = { frames: findFrames('number_score'), width: 0, height: 0 };
    panel.digits.width = panel.digits.frames[0].w;
    panel.digits.height = panel.digits.frames[0].h;
    panel.width = panel.background.w;
    panel.height = panel.background.h;
    panel.finalY = (SCREEN_H - panel.height) >> 1;
    panel.medal.frames = findFrames('medals');
  }
  function showScorePanel(score, best, bronze, silver, gold, platinum) {
    panel.score = score; panel.best = best; panel.shownScore = 0;
    panel.bronze = bronze; panel.silver = silver; panel.gold = gold; panel.platinum = platinum;
    panel.active = true; panel.visible = true; panel.newBest = false;
    panel.x = (SCREEN_W - panel.width) >> 1;
    panel.y = 504;
    tweenPanel(panel.tween, 504, panel.finalY, EASE_QUINT_OUT);
    panel.stage = PANEL_SLIDING_IN;
    panel.medal.active = false; panel.medal.visible = false;
  }
  function showMedal(frame) {
    var m = panel.medal;
    m.x = 0; m.y = 0; m.width = m.height = 44; m.frame = frame;
    m.untilSparkle = 30; m.active = true; m.visible = true;
  }
  function updateScorePanel() {
    if (!panel.active) return;
    if (!panel.tween.finished) advanceTween(panel.tween);
    if (panel.stage === PANEL_SLIDING_IN) {
      panel.y = Math.trunc(panel.tween.value);
      if (panel.tween.finished) {
        if (panel.score > 0) {
          panel.stage = PANEL_COUNTING_SCORE;
          tweenPanel(panel.tween, 0, panel.score, EASE_LINEAR);
        } else {
          panel.stage = PANEL_FINISHED;
        }
      }
    } else if (panel.stage === PANEL_COUNTING_SCORE) {
      panel.shownScore = Math.trunc(panel.tween.value);
      if (!panel.tween.finished) return;
      panel.stage = PANEL_FINISHED;
      engineOutputScore(panel.shownScore);
      if (panel.shownScore > panel.best) { panel.best = panel.shownScore; panel.newBest = true; }
      if (panel.shownScore >= panel.platinum) showMedal(0);
      else if (panel.shownScore >= panel.gold) showMedal(1);
      else if (panel.shownScore >= panel.silver) showMedal(2);
      else if (panel.shownScore >= panel.bronze) showMedal(3);
      panel.medal.x = panel.x + 32;
      panel.medal.y = panel.y + 44;
    } else {
      updateMedal();
    }
  }
  // scene_numbers.c draw_number：固定步进，右对齐，最多 places 位
  function drawNumber(font, value, right, y, zeroFill, places) {
    var x = right - font.width;
    var showZero = true;
    while (places > 0) {
      if (value > 0 || showZero) {
        drawRegion(font.frames[value % 10], x, y, 1);
        value = (value / 10) | 0;
        x -= font.width;
        showZero = zeroFill;
      }
      places--;
    }
  }
  function drawScorePanel() {
    if (!panel.visible) return;
    drawRegion(panel.background, panel.x, panel.y, 1);
    drawNumber(panel.digits, panel.shownScore, panel.x + 210, panel.y + 36, false, 10);
    drawNumber(panel.digits, panel.best, panel.x + 210, panel.y + 78, false, 10);
    if (panel.newBest) drawRegion(panel.newBadge, panel.x + 142, panel.y + 60, 1);
    var m = panel.medal;
    if (m.visible) drawRegion(m.frames[m.frame], m.x, m.y, 1);
  }

  // scene.c 火花池
  var sparkles = [], sparkleNext = 0;

  function sparkleInit(count) {
    var frames = findFrames('blink');
    for (var n = 0; n < count; n++) {
      sparkles.push({
        frames: frames,
        animations: [animationNew('blink', [0, 1, 2, 1, 0], 10, 0)],
        animation: null,
        x: 0, y: 0, insetX: 4, insetY: 4, alpha: 1,
        active: false, visible: false
      });
    }
  }
  function showSparkle(s, x, y) {
    s.x = x; s.y = y; s.active = true; s.visible = true; s.alpha = 1;
    selectAnimation(s, 0, 1);
  }
  function updateSparkle(s) {
    if (s.active && s.animation) animationTick(s.animation);
    if (s.animation.stopped) { s.active = false; s.visible = false; }
  }
  function updateMedal() {
    var m = panel.medal;
    if (!m.active || m.untilSparkle <= 0 || --m.untilSparkle > 0) return;
    m.untilSparkle = 30;
    var x = m.x + sparkleRandom(m.width + 6) - 3;
    var y = m.y + sparkleRandom(m.height + 6) - 3;
    var s = sparkles[sparkleNext++];
    if (sparkleNext === sparkles.length) sparkleNext = 0;
    showSparkle(s, x, y);
  }
  function updateSparkles() {
    for (var n = 0; n < sparkles.length; n++) {
      if (sparkles[n].active) updateSparkle(sparkles[n]);
    }
  }
  function drawSparkles() {
    for (var n = 0; n < sparkles.length; n++) {
      var s = sparkles[n];
      if (!s.visible) continue;
      drawRegion(s.frames[s.animation ? s.animation.frame : 0], s.x - s.insetX, s.y - s.insetY, s.alpha);
    }
  }

  // ================= 场景资源与按钮（gameplay_init.c game_load_assets）=================
  var bgDay = null, bgNight = null, land = null, titleRegion = null, copyrightRegion = null;
  var blackRegion = null, whiteRegion = null;
  var btnPlay = null, btnScores = null, btnRate = null, btnPause = null,
      btnResume = null, btnOk = null, btnMenu = null, btnShare = null;

  function loadAssets() {
    blackRegion = findSprite('black');
    whiteRegion = findSprite('white');
    panelInit();
    sparkleInit(10);
    fontInit();
    btnPlay = buttonNew('button_play');
    btnScores = buttonNew('button_score');
    btnOk = buttonNew('button_ok');
    btnMenu = buttonNew('button_menu');
    btnPause = buttonNew('button_pause');
    btnResume = buttonNew('button_resume');
    btnShare = buttonNew('button_share');
    btnRate = buttonNew('button_rate');
    bgDay = findSprite('bg_day');
    bgNight = findSprite('bg_night');
    // 原版还取 find_sprite("bg_forest")，但 atlas.txt 里没有这个区域，返回 NULL 且从未使用。
    land = findSprite('land');
    titleRegion = findSprite('title');
    copyrightRegion = findSprite('brand_copyright');
    pipesInit();
    birdConstruct();
    birdReset();
    readyInit();
    gameOverInit();
    titleScreen = true;
    engineSchedule(EventTitleScreen, 0, 1);
  }

  // game_reset：背景昼/夜 6:4
  function gameReset() {
    background = ((Math.random() * 10) | 0) <= 5 ? bgDay : bgNight;
    for (var n = 0; n < sparkles.length; n++) { sparkles[n].active = false; sparkles[n].visible = false; }
    buttonPlace(btnPlay, (272 - btnPlay.width - btnScores.width) >> 1, 340);
    buttonPlace(btnScores, btnPlay.x + btnPlay.width + 16, 340);
    buttonPlace(btnRate, (SCREEN_W - btnRate.width) >> 1, 270);
    ready.active = false;
    gameOver.active = false;
    panel.active = false; panel.visible = false;
    buttonHide(btnOk); buttonHide(btnMenu); buttonHide(btnPause);
    buttonHide(btnResume); buttonHide(btnShare);
    titleScreen = true;
    landX = 0;
    birdReset();
    speed = SPEED;
    warmup = 1;
    E.score = 0;
  }

  // game_handle_event
  function handleEvent(ev) {
    if (ev === EventGameOver) {
      engineOutput(ReportScore, E.score);
      showGameOver();
      engineOutput(RoundEnded, 0);
    } else if (ev === EventDieSound) {
      engineOutput(PlayDie, 0);
    } else if (ev === EventWingSound) {
      engineOutput(PlayWing, 0);
    } else if (ev === EventStartRound) {
      gameReset();
      btnPlay.active = false; btnScores.active = false; btnRate.active = false;
      titleScreen = false;
      startTransition(0, 0, 0.5);
      landX = 0;
      birdReset();
      speed = SPEED;
      warmup = 1;
      E.score = 0;
      ready.active = true; ready.visible = true;
      tweenStart(ready.tween, 0, 1, EASE_LINEAR, 0.5);
      ready.stage = READY_FADING_IN;
      E.gamesPlayed++;
      engineOutput(RoundStarted, 0);
    } else if (ev === EventTitleScreen) {
      gameReset();
      bird.color = 0;
      startTransition(0, 0, 0.5);
      engineOutput(ConfigureTitle, 0);
    } else if (ev === EventCopyright) {
      engineOutput(CopyrightTapped, 0);
    }
  }

  // ================= 帧绘制（gameplay.c game_frame）=================
  // 原版 draw_course 开头的 check_collisions(game) 已删除：不再检测落地与管道碰撞。
  function drawCourse() {
    drawPipes();
    if (panel.active && panel.stage === PANEL_FINISHED && !btnPlay.active) {
      buttonPlace(btnPlay, (272 - btnPlay.width - btnScores.width) >> 1, 340);
      buttonPlace(btnScores, btnPlay.x + btnPlay.width + 16, 340);
    }
    if (gameOver.active) {
      updateGameOver();
      drawGameOver();
    } else {
      drawScoreText(E.score);
    }
  }

  function drawBirdAndLand() {
    birdDraw();
    drawRegion(land, landX, GROUND_Y, 1);   // ScreenHeight - land->height = 400
  }

  function gameFrame() {
    drawRegion(background, 0, 0, 1);
    landX -= speed;
    if (landX < -23) landX = 0;   // 地面贴图绿带周期 24px，speed=2 时相位 0,2,…,22,0 无缝
    if (!bird.hovering) scrollPipes();
    birdUpdate();
    if (!titleScreen) {
      drawCourse();
      drawBirdAndLand();
    } else {
      drawRegion(titleRegion, (SCREEN_W - titleRegion.w) >> 1, 150, 1);
      bird.x = (SCREEN_W - bird.width) >> 1;
      bird.y = titleRegion.h + 170;
      drawBirdAndLand();
    }
    if (ready.active) { updateReady(); drawReady(); }
    if (titleScreen) {
      drawRegion(copyrightRegion, (SCREEN_W - copyrightRegion.w) >> 1,
                 432 - copyrightRegion.h, 1);
    }
    if (!btnPlay.active) return;
    buttonUpdate(btnPlay); buttonDraw(btnPlay);
    buttonUpdate(btnScores); buttonDraw(btnScores);
    if (btnPlay.released) { startTransition(1, EventStartRound, 0.5); engineOutput(PlaySwoosh, 0); }
    if (btnScores.released) { engineOutput(ShowLeaderboard, 0); engineOutput(PlaySwoosh, 0); }
    if (btnRate.active) {
      buttonUpdate(btnRate); buttonDraw(btnRate);
      if (btnRate.released) engineOutput(OpenAppStore, 0);
    }
  }

  // ================= 输出：音效与最高分（view.m drawView:）=================
  var store = { best: 0, plays: 0 };
  var STORE_KEY = 'flappy-bird-xuhua';

  function storeLoad() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      if (raw) {
        var o = JSON.parse(raw);
        store.best = o.best | 0;
        store.plays = o.plays | 0;
      }
    } catch (e) { /* file:// 下 localStorage 可能不可用，忽略 */ }
  }
  function persist() {
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) { /* 同上 */ }
  }

  // view.m：PlayPoint 用 0.2 音量，其余 1.0
  var SFX_GAIN = {};
  SFX_GAIN[PlayPoint] = ['point', 0.2];
  SFX_GAIN[PlaySwoosh] = ['swoosh', 1];
  SFX_GAIN[PlayDie] = ['die', 1];
  SFX_GAIN[PlayHit] = ['hit', 1];
  SFX_GAIN[PlayWing] = ['wing', 1];

  function flushOutputs() {
    for (var n = 0; n < E.outType.length; n++) {
      var t = E.outType[n], v = E.outValue[n];
      if (t === ReportScore) {
        if (v > store.best) store.best = v;
        persist();
      } else if (t === RoundStarted) {
        store.plays++;
        persist();
      } else if (SFX_GAIN[t]) {
        playSound(SFX_GAIN[t][0], SFX_GAIN[t][1]);
      }
    }
  }

  // ================= 音效（Web Audio；原版用 ObjectAL）=================
  var actx = null, sfxBuffers = {};

  function audioInit() {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !window.FB_SFX) return;
    try { actx = new AC(); } catch (e) { actx = null; return; }
    for (var key in window.FB_SFX) {
      if (!Object.prototype.hasOwnProperty.call(window.FB_SFX, key)) continue;
      (function (name, b64) {
        var bin = atob(b64);
        var u8 = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        actx.decodeAudioData(u8.buffer, function (buf) { sfxBuffers[name] = buf; }, function () {});
      })(key, window.FB_SFX[key]);
    }
  }
  function playSound(name, gain) {
    if (!actx || !sfxBuffers[name]) return;
    if (actx.state === 'suspended') actx.resume();
    var src = actx.createBufferSource();
    src.buffer = sfxBuffers[name];
    var g = actx.createGain();
    g.gain.value = gain;
    src.connect(g); g.connect(actx.destination);
    src.start(0);
  }

  // ================= 一帧（engine_frame.c viewGameFrame）=================
  function frame() {
    E.outType.length = 0; E.outValue.length = 0;
    for (var n = 0; n < EVENT_SLOTS; n++) {
      if (E.delay[n] > 0 && (E.delay[n] -= EVENT_STEP_MS) <= 0) handleEvent(E.event[n]);
    }
    gameFrame();
    updateScorePanel();
    updateSparkles();
    if (runningOrVisible(E.fade)) {
      advanceTween(E.fade);
      if (E.fade.finished) handleEvent(E.fadeEvent);
    }
    if (runningOrVisible(E.flash)) advanceTween(E.flash);
    drawScorePanel();
    drawSparkles();
    if (runningOrVisible(E.fade)) drawOverlay(blackRegion, E.fade.value);
    if (runningOrVisible(E.flash)) drawOverlay(whiteRegion, E.flash.value);
    flushOutputs();
  }

  // ================= 触摸（gameplay.c game_touch_begin / game_touch_end）=================
  // 原版从未 button_place 过暂停键，其 x/y 为 0，于是左上角
  // x ∈ [-20, 46]、y ∈ [-20, 48] 内的触摸不会拍翅。
  function touchBegin(x, y) {
    if (titleScreen) return;
    var p = btnPause;
    if (x >= p.x - 20 && x <= p.x + p.width + 20 &&
        y >= p.y - 20 && y <= p.y + p.height + 20) return;
    if (!bird.hovering) {
      if (speed > 0) birdFlap();
    } else if (ready.active && ready.stage === READY_WAITING_FOR_TAP) {
      ready.stage = READY_FADING_OUT;
      tweenStart(ready.tween, 1, 0, EASE_LINEAR, 0.5);
      bird.hovering = false;
      birdFlap();
    }
  }
  function touchEnd(x0, y0, x, y) {
    if (titleScreen && y >= 482 - copyrightRegion.h && y <= 482) {
      engineSchedule(EventCopyright, 0, 5);
    }
  }

  // ================= 指针输入 =================
  var pointers = {};

  function toGame(e) {
    var r = canvas.getBoundingClientRect();
    return {
      x: Math.trunc((e.clientX - r.left) / r.width * SCREEN_W),
      y: Math.trunc((e.clientY - r.top) / r.height * SCREEN_H)
    };
  }
  function syncTouches() {
    E.touchX = []; E.touchY = []; E.touchCount = 0;
    for (var id in pointers) {
      if (!Object.prototype.hasOwnProperty.call(pointers, id)) continue;
      E.touchX.push(pointers[id].x);
      E.touchY.push(pointers[id].y);
      E.touchCount++;
    }
  }

  canvas.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    if (actx && actx.state === 'suspended') actx.resume();
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* 忽略 */ }
    var p = toGame(e);
    pointers[e.pointerId] = { x: p.x, y: p.y };
    touchBegin(p.x, p.y);
    syncTouches();
  });
  canvas.addEventListener('pointerup', function (e) {
    var p = toGame(e);
    var old = pointers[e.pointerId] || { x: p.x, y: p.y };
    delete pointers[e.pointerId];
    touchEnd(old.x, old.y, p.x, p.y);
    syncTouches();
  });
  canvas.addEventListener('pointercancel', function (e) {
    delete pointers[e.pointerId];
    syncTouches();
  });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  // ================= 布局与主循环 =================
  function fit() {
    var k = Math.floor(Math.min(window.innerWidth / SCREEN_W, window.innerHeight / SCREEN_H));
    if (k < 1) k = 1;
    canvas.style.width = (SCREEN_W * k) + 'px';
    canvas.style.height = (SCREEN_H * k) + 'px';
  }
  window.addEventListener('resize', fit);

  // 原版按 CADisplayLink 60Hz 固定步进；这里用时间累加器保证任意刷新率下都是 60 步/秒
  var STEP_MS = 1000 / 60, acc = 0, last = 0;
  function tick(now) {
    if (!last) last = now;
    acc += now - last;
    last = now;
    var n = 0;
    while (acc >= STEP_MS - 1.5 && n < 4) { frame(); acc -= STEP_MS; n++; }
    if (acc > STEP_MS * 4) acc = 0;
    requestAnimationFrame(tick);
  }

  function boot() {
    ctx.imageSmoothingEnabled = false;
    storeLoad();
    E.bestScore = store.best;
    E.gamesPlayed = store.plays;
    loadAssets();
    ghostInit();
    startTransition(0, 0, 0.5);   // viewGameSetup 末尾的淡入
    fit();
    requestAnimationFrame(tick);
  }

  img = new Image();
  img.onload = boot;
  img.src = 'data:image/png;base64,' + ATLAS.png;
  audioInit();
})();
