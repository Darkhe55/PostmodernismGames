/* input.js — 键盘 + 指针/触摸输入
 * 指针：每个按键 pointerdown 按下，pointerup / pointercancel / pointerleave 释放；支持多指同时按多个键。
 * 键盘：←→↓ 方向，↑/空格/Z 旋转，Enter 开始，M 静音，O 开关机；忽略自动重复；阻止方向键/空格滚动页面。
 * 窗口失焦时释放全部按键。导出：E23.Input.attach(core, buttons) -> { destroy() }
 */
(function (g) {
  'use strict';
  var E23 = g.E23 = g.E23 || {};

  // 物理键（event.code 优先，兼容不同键盘布局时用 event.key 兜底）
  var KEYMAP = {
    ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'down',
    ArrowUp: 'rotate', Space: 'rotate', KeyZ: 'rotate',
    Enter: 'start', NumpadEnter: 'start',
    KeyM: 'mute', KeyO: 'onoff'
  };
  var KEYMAP_KEY = {
    ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'down',
    ArrowUp: 'rotate', ' ': 'rotate', Spacebar: 'rotate', z: 'rotate', Z: 'rotate',
    Enter: 'start', m: 'mute', M: 'mute', o: 'onoff', O: 'onoff'
  };
  var SCROLL_KEYS = { ArrowLeft: 1, ArrowRight: 1, ArrowDown: 1, ArrowUp: 1, Space: 1, Spacebar: 1 };

  function attach(core, buttons) {
    buttons = buttons || {};
    var names = ['start', 'onoff', 'mute', 'left', 'down', 'right', 'rotate'];
    var downPtr = {};        // 每个逻辑键：当前按住的 pointerId 集合
    var downKey = {};        // 每个逻辑键：当前按住的物理键集合
    var state = {};          // 当前是否已按下（去重后发给 core）
    var i;
    for (i = 0; i < names.length; i++) { downPtr[names[i]] = {}; downKey[names[i]] = {}; state[names[i]] = false; }

    function apply(name, down) {
      if (!(name in state)) return;
      if (state[name] === down) return;
      state[name] = down;
      var el = buttons[name];
      if (el && el.classList) el.classList.toggle('is-down', down);
      try { core.setButton(name, down); } catch (e) { /* 核心未就绪时忽略 */ }
    }
    function refresh(name) {
      var active = false, k;
      for (k in downPtr[name]) { if (downPtr[name][k]) { active = true; break; } }
      if (!active) { for (k in downKey[name]) { if (downKey[name][k]) { active = true; break; } } }
      apply(name, active);
    }

    function releaseAll() {
      for (var j = 0; j < names.length; j++) {
        downPtr[names[j]] = {}; downKey[names[j]] = {}; apply(names[j], false);
      }
    }

    var cleanups = [];

    // ---- 指针 / 触摸 ----
    for (i = 0; i < names.length; i++) {
      (function (name) {
        var el = buttons[name];
        if (!el || !el.addEventListener) return;
        function onDown(e) {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          if (e.preventDefault) e.preventDefault();
          if (e.stopPropagation) e.stopPropagation();
          downPtr[name][e.pointerId] = true;
          refresh(name);
        }
        function onUp(e) {
          if (downPtr[name][e.pointerId]) {
            delete downPtr[name][e.pointerId];
            refresh(name);
          }
        }
        function onLeave(e) { onUp(e); }
        function onCtx(e) { if (e.preventDefault) e.preventDefault(); }
        el.addEventListener('pointerdown', onDown);
        el.addEventListener('pointerup', onUp);
        el.addEventListener('pointercancel', onUp);
        el.addEventListener('pointerleave', onLeave);
        el.addEventListener('lostpointercapture', onUp);
        el.addEventListener('contextmenu', onCtx);
        cleanups.push(function () {
          el.removeEventListener('pointerdown', onDown);
          el.removeEventListener('pointerup', onUp);
          el.removeEventListener('pointercancel', onUp);
          el.removeEventListener('pointerleave', onLeave);
          el.removeEventListener('lostpointercapture', onUp);
          el.removeEventListener('contextmenu', onCtx);
        });
      })(names[i]);
    }

    // ---- 键盘 ----
    function keyButton(e) {
      var b = KEYMAP[e.code];
      if (b) return b;
      return KEYMAP_KEY[e.key] || null;
    }
    function onKeyDown(e) {
      var isScroll = SCROLL_KEYS[e.code] || SCROLL_KEYS[e.key];
      if (isScroll && e.preventDefault) e.preventDefault();   // 阻止方向键 / 空格滚动页面
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      var name = keyButton(e);
      if (!name) return;
      if (e.preventDefault) e.preventDefault();
      if (e.repeat) return;                                   // 连发由核心处理
      var id = e.code || e.key;
      downKey[name][id] = true;
      refresh(name);
    }
    function onKeyUp(e) {
      if (SCROLL_KEYS[e.code] || SCROLL_KEYS[e.key]) { if (e.preventDefault) e.preventDefault(); }
      var name = keyButton(e);
      if (!name) return;
      var id = e.code || e.key;
      if (downKey[name][id]) { delete downKey[name][id]; refresh(name); }
    }
    function onBlur() { releaseAll(); }
    function onVis() { if (document.hidden) releaseAll(); }
    function onDrag(e) { if (e.preventDefault) e.preventDefault(); }

    g.addEventListener('keydown', onKeyDown);
    g.addEventListener('keyup', onKeyUp);
    g.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVis);
    document.addEventListener('dragstart', onDrag);
    cleanups.push(function () {
      g.removeEventListener('keydown', onKeyDown);
      g.removeEventListener('keyup', onKeyUp);
      g.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('dragstart', onDrag);
    });

    return {
      destroy: function () {
        releaseAll();
        for (var c = 0; c < cleanups.length; c++) cleanups[c]();
        cleanups = [];
      }
    };
  }

  E23.Input = { attach: attach };
})(window);
