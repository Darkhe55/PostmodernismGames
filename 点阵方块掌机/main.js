/* main.js — 组装与主循环
 * 1) E23.Shell.build -> E23.LCD.create -> E23.Snd.create -> E23.Remix.create -> E23.Input.attach
 * 2) 改造关卡调度层（remix.js）负责菜单、99%/1% 抽签、改造关卡与原版 ROM 关卡的切换；
 *    主循环每帧把 remix.frame(dtMs) 返回的 256 半字节显存交给 LCD，蜂鸣器由调度层内部驱动
 * 3) 整机按外壳尺寸（E23.Shell.size）等比缩放并居中，适配任意窗口尺寸
 */
(function (g) {
  'use strict';
  var E23 = g.E23;
  var doc = g.document;
  if (!E23 || !E23.Remix) return;

  var core = E23.createCore();
  var stage = doc.getElementById('stage');
  var shell = E23.Shell.build(stage);
  var lcd = E23.LCD.create(shell.lcdHost);
  var snd = E23.Snd.create();
  var remix = E23.Remix.create({ core: core, snd: snd });
  var pad = { setButton: function (name, down) { remix.setButton(name, down); } };
  var input = E23.Input.attach(pad, shell.buttons);

  // ---- 浏览器自动播放策略：首次用户交互（按键 / 点击 / 触摸）时恢复音频上下文 ----
  function wake() { snd.resume(); }
  g.addEventListener('pointerdown', wake, true);
  g.addEventListener('keydown', wake, true);
  g.addEventListener('touchstart', wake, { capture: true, passive: true });

  // ---- 等比缩放适配窗口（保持外壳比例，不出现滚动条） ----
  var size = (E23.Shell && E23.Shell.size) || { w: 380, h: 722 };
  var W = size.w, H = size.h;
  stage.style.width = W + 'px';
  stage.style.height = H + 'px';
  function fit() {
    var vw = g.innerWidth || doc.documentElement.clientWidth || W;
    var vh = g.innerHeight || doc.documentElement.clientHeight || H;
    var s = Math.min(vw / W, vh / H) * 0.975;
    if (!(s > 0)) s = 0.01;
    var x = (vw - W * s) / 2;
    var y = (vh - H * s) / 2;
    stage.style.transform = 'translate(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px) scale(' + s.toFixed(5) + ')';
  }
  g.addEventListener('resize', fit);
  g.addEventListener('orientationchange', fit);
  fit();

  // ---- 主循环 ----
  var MAX_STEP_MS = 250;         // 单帧最多推进 250ms（切后台回来不会瞬间跑很久）
  var last = performance.now();
  function frame(now) {
    var dtMs = now - last;
    last = now;
    if (!(dtMs > 0)) dtMs = 0;
    if (dtMs > MAX_STEP_MS) dtMs = MAX_STEP_MS;
    lcd.update(remix.frame(dtMs));
    g.requestAnimationFrame(frame);
  }
  // 页面从后台恢复时重置时间基准，避免把后台停留时间算进下一帧
  doc.addEventListener('visibilitychange', function () {
    if (!doc.hidden) last = performance.now();
  });
  g.requestAnimationFrame(frame);

  // 调试/测试入口（只读引用）
  E23.app = { core: core, shell: shell, lcd: lcd, snd: snd, input: input, remix: remix };
})(window);