/* remix.js — 改造关卡调度层
 * 1) 菜单：只列改造关卡编号 01..14；编号与改造版本的绑定按写死的随机种子打乱，每次开机一致。
 * 2) 选关：按 START 时 99% 进入该编号绑定的改造关卡，1% 随机进入一个原版 ROM 关卡。
 * 3) 原版关卡失败（GAME OVER 标志点亮）不会回主菜单，而是立即随机进入另一个原版关卡。
 * 4) 改造关卡失败回菜单；改造关卡里长按 START 约 1.2 秒可提前回菜单。
 * 5) ON/OFF：关机黑屏；再按一次开机回到改造菜单（也是原版关卡里唯一的退出方式）。
 * 导出：E23.Remix.create({ core, snd }) -> { setButton(name, down), frame(dtMs) -> ram, state }
 */
(function (g) {
  'use strict';
  var E23 = g.E23, Games = E23.Games;

  var SEED = 0x5EED2024;          // 写死的随机种子：编号绑定每次开机一致
  var ORIGINAL_CHANCE = 0.01;     // 1% 概率玩到原版关卡
  var ORIGINAL_COUNT = 99;        // 原版 ROM 关卡 1..99
  var END_MS = 1600;              // 改造关卡胜利后闪烁多久回菜单
  var END_FILL_MS = 2100;         // 失败时铺满屏幕的时长
  var END_HOLD_MS = 350;          // 铺满后停留多久再切回菜单
  var FILL_ROW_MS = 110;          // 失败铺屏：每行点亮间隔（自下而上，与原机一致）
  var EXIT_HOLD_MS = 1200;        // 长按 START 回菜单

  // 家族象形图（画在 NEXT 4x4 里），打乱之后至少还能认出是哪一类
  var FAMILY_ICON = {
    tetris: ['0000', '1110', '0100', '0000'],
    snake: ['0000', '0110', '1100', '0000'],
    invaders: ['1111', '0110', '1111', '0000'],
    press: ['0010', '0010', '0110', '1111'],
    brick: ['0000', '0001', '0000', '1111'],
    tank: ['0110', '1111', '0110', '0000'],
    race: ['0110', '0110', '1111', '0000']
  };

  function shuffledBinding() {
    var rand = Games.prng(SEED);
    var idx = [], i, j, t;
    for (i = 0; i < Games.list.length; i++) idx.push(i);
    for (i = idx.length - 1; i > 0; i--) {
      j = (rand() * (i + 1)) | 0;
      t = idx[i]; idx[i] = idx[j]; idx[j] = t;
    }
    return idx;                 // 编号 k（1 起）-> Games.list[idx[k - 1]]
  }

  function create(deps) {
    var core = deps.core, snd = deps.snd;
    var fb = E23.Gfx.create();
    var binding = shuffledBinding();
    var n = binding.length;
    var keys = { start: false, onoff: false, mute: false, left: false, down: false, right: false, rotate: false };
    var edges = {};
    var mode = 'menu';            // menu | game | rom | off
    var sel = 1;
    var game = null, gameDef = null;
    var endMs = 0, endKind = '';
    var startHeld = 0, startFresh = false;
    var muted = false;
    var clock = 0;                // 改造关卡自己的微秒时钟（声音事件用）
    var events = [];
    var romNo = 0, romArmed = false;
    var blank = new Uint8Array(256);
    var endBoard = new Uint8Array(200), endNext = new Uint8Array(16);
    var endIcons = null, endFoods = null, endScore = -1, endSpeed = -1, endLevel = -1;
    var PAD = ['left', 'right', 'down', 'rotate'];

    function beep(f, durMs, eff) { events.push({ t: clock, type: 'note', f: f, dur: durMs * 1000, eff: eff ? 1 : 0 }); }
    function silence() { events.push({ t: clock, type: 'off' }); }

    function randomOriginal(exclude) {
      var v = exclude;
      while (v === exclude) v = 1 + ((Math.random() * ORIGINAL_COUNT) | 0);
      return v;
    }

    // ---- 原版 ROM 关卡：复位 -> 静音同步 -> 下移 N-1 次 -> START ----
    function tap(name) {
      core.setButton(name, true);
      core.runCycles(30000);
      core.setButton(name, false);
      core.runCycles(150000);
    }
    function startRom(no) {
      var i;
      romNo = no;
      mode = 'rom';
      romArmed = false;
      core.reset();
      core.sound.events.length = 0;
      core.runCycles(300000);
      if (muted) tap('mute');
      for (i = 1; i < no; i++) tap('down');
      tap('start');
      core.sound.events.length = 0;        // 导航过程的声音不播
      for (i = 0; i < PAD.length; i++) core.setButton(PAD[i], keys[PAD[i]]);
    }
    function romFrame(dtMs) {
      core.runCycles(Math.round(dtMs * 1000));
      var ev = core.sound.events;
      if (ev && ev.length) {
        if (!muted) snd.handle(ev, core.cycles);
        ev.length = 0;
      }
      var over = (core.ram[177] >> 1) & 1;      // GAME OVER 标志
      if (!romArmed) {
        if (!over) romArmed = true;
      } else if (over) {
        startRom(randomOriginal(romNo));         // 失败：立即随机进入另一个原版关卡
      }
      return core.ram;
    }

    // ---- 改造关卡 ----
    function startGame(idx) {
      gameDef = Games.list[idx];
      game = gameDef.create({
        fb: fb,
        rand: Math.random,
        keys: keys,
        pressed: function (name) { return !!edges[name]; },
        beep: beep,
        silence: silence
      });
      mode = 'game';
      endMs = 0;
      endKind = '';
      startHeld = 0;
      startFresh = false;
      beep(660, 80, 1);
    }
    // 失败瞬间把最后一帧存下来：铺屏动画在这张定格画面上往上铺，而不是清屏重画
    function snapshot() {
      var s = fb.state(), k;
      endBoard.set(fb.board);
      endNext.set(fb.next);
      endIcons = s.icons; endFoods = s.foods;
      endScore = s.score; endSpeed = s.speed; endLevel = s.level;
    }
    function restoreFrame() {
      var k;
      fb.board.set(endBoard);
      fb.next.set(endNext);
      if (endIcons) for (k in endIcons) fb.icon(k, endIcons[k]);
      if (endFoods) for (k in endFoods) fb.food(k, endFoods[k]);
      fb.setScore(endScore); fb.setSpeed(endSpeed); fb.setLevel(endLevel);
    }
    function toMenu() {
      mode = 'menu';
      game = null;
      gameDef = null;
      endMs = 0;
      silence();
    }
    function gameFrame(dtMs) {
      if (endMs > 0) {
        endMs -= dtMs;
        if (endKind === 'win') {
          if ((((endMs / 200) | 0) % 2) === 0) fb.fillBoard(1);
        } else {
          // 失败：从最底下一行往上逐行铺满方块，铺满后切回菜单
          restoreFrame();
          var gone = END_FILL_MS + END_HOLD_MS - endMs;
          var rows = Math.min(20, Math.floor(gone / FILL_ROW_MS) + 1);
          for (var i = 0; i < rows; i++) {
            for (var c = 0; c < 10; c++) fb.set(19 - i, c, 1);
          }
          fb.icon('over', 1);
        }
        if (endMs <= 0) toMenu();
        return;
      }
      if (edges.start) { startFresh = true; startHeld = 0; }
      else if (keys.start && startFresh) {
        startHeld += dtMs;
        if (startHeld >= EXIT_HOLD_MS) { toMenu(); return; }
      } else if (!keys.start) { startFresh = false; startHeld = 0; }
      game.step(dtMs);
      if (game.over || game.won) {
        endKind = game.won ? 'win' : 'over';
        endMs = game.won ? END_MS : (END_FILL_MS + END_HOLD_MS);
        if (game.over) { snapshot(); fb.icon('over', 1); beep(180, 500, 1); }
        else { fb.fillBoard(1); beep(1200, 300, 1); }
      }
    }

    // ---- 菜单 ----
    function drawMenu() {
      var def = Games.list[binding[sel - 1]];
      var icon = FAMILY_ICON[def.family], r, c;
      fb.drawDigit(Math.floor(sel / 10) % 10, 3, 2);       // 十位：第 3..9 行
      fb.drawDigit(sel % 10, 11, 2);                        // 个位：第 11..17 行
      if (icon) {
        for (r = 0; r < 4; r++) for (c = 0; c < 4; c++) if (icon[r].charAt(c) === '1') fb.setNext(r, c, 1);
      }
      fb.icon('next', 1);
      fb.icon('sound', !muted);
      fb.setLevel(sel);
    }
    function menuFrame() {
      if (edges.left) { sel = sel <= 1 ? n : sel - 1; beep(440, 20, 1); }
      if (edges.right || edges.down || edges.rotate) { sel = sel >= n ? 1 : sel + 1; beep(440, 20, 1); }
      drawMenu();
      if (edges.start) {
        if (Math.random() < ORIGINAL_CHANCE) startRom(randomOriginal(0));
        else startGame(binding[sel - 1]);
      }
    }

    function setButton(name, down) {
      if (!(name in keys)) return;
      var was = keys[name];
      keys[name] = !!down;
      if (down && !was) {
        edges[name] = true;
        if (name === 'onoff') {
          if (mode === 'off') { mode = 'menu'; sel = 1; silence(); }
          else { mode = 'off'; game = null; gameDef = null; endMs = 0; }
          return;
        }
        if (name === 'mute') { muted = !muted; if (muted) silence(); }
      }
      if (mode === 'rom' && name !== 'onoff') core.setButton(name, down);
    }

    function frame(dtMs) {
      var ram;
      clock += dtMs * 1000;
      if (mode === 'off') {
        events.length = 0;
        edges = {};
        return blank;
      }
      if (mode === 'rom') {
        ram = romFrame(dtMs);
        edges = {};
        return ram;
      }
      fb.clear();
      if (mode === 'menu') menuFrame(); else gameFrame(dtMs);
      if (events.length) {
        if (!muted) snd.handle(events, clock);
        events.length = 0;
      }
      edges = {};
      return fb.compose();
    }

    return {
      setButton: setButton,
      frame: frame,
      state: function () {
        return { mode: mode, sel: sel, game: gameDef ? gameDef.id : null, romNo: romNo, muted: muted,
                 endMs: endMs, endKind: endKind,
                 binding: binding.map(function (i) { return Games.list[i].id; }) };
      }
    };
  }

  E23.Remix = { create: create, SEED: SEED, ORIGINAL_CHANCE: ORIGINAL_CHANCE };
})(typeof window !== 'undefined' ? window : globalThis);