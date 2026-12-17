/* gfx.js — 改造关卡用的显存合成器
 * 改造关卡不跑 ROM，而是直接合成一份与原机同格式的 256 半字节 RAM，交给 E23.LCD.update(ram)。
 * 这样改造关卡与原版关卡共用同一块 LCD 的同一套笔段：10x20 点阵、NEXT 4x4、
 * SCORE（前导 1 + 4 位七段）、SPEED / LEVEL 小数码管、15 个图标与 13 个食物图标。
 * 导出：E23.Gfx.create() -> { ram, board, next, clear, set, get, setNext, getNext,
 *        icon, food, setScore, setSpeed, setLevel, zero, drawDigit, fillBoard, compose }
 */
(function (g) {
  'use strict';
  var E23 = g.E23 = g.E23 || {};

  var BIT_A = [3, 0, 2, 1], BIT_B = [2, 0, 1, 3], BIT_C = [0, 1, 3, 2];
  function boardBit(row, col) {
    if (col < 4) return [217 + row * 2, 3 - col];
    if (col < 8) return [216 + row * 2, 7 - col];
    if (row < 4) return [col === 8 ? 194 : 192, BIT_A[row]];
    if (row < 12) return [196 + (row - 4) * 2, col === 8 ? 0 : 1];
    if (row < 16) return [col === 8 ? 214 : 212, BIT_B[row - 12]];
    return [col === 8 ? 215 : 213, BIT_C[row - 16]];
  }
  function nextBit(row, col) { return [190 - col * 2, BIT_A[row]]; }

  // 预计算位表：board 200 格、next 16 格
  var BOARD_BIT = [], NEXT_BIT = [];
  (function () {
    var r, c;
    for (r = 0; r < 20; r++) for (c = 0; c < 10; c++) BOARD_BIT.push(boardBit(r, c));
    for (r = 0; r < 4; r++) for (c = 0; c < 4; c++) NEXT_BIT.push(nextBit(r, c));
  })();

  // 大数码管（分数）：v = ram[lo] | ram[hi] << 4；a=0x40 b=0x80 c=0x20 d=0x01 e=0x02 f=0x04 g=0x08
  var SEG7 = [0xe7, 0xa0, 0xcb, 0xe9, 0xac, 0x6d, 0x6f, 0xe0, 0xef, 0xed];
  var SCORE_DIGITS = [[191, 203], [189, 187], [185, 201], [179, 199]];
  var SCORE_LEAD = [193, 3];          // 分数最左边的「1」
  var ZERO_DIGITS = [[177, 2], [177, 3]];   // 只能显示 0 的两位
  // 小数码管（SPEED / LEVEL）：a=1 f=2 b=4 g=8 c=16 e=32 d=64
  var SMALL = [119, 20, 109, 93, 30, 91, 123, 21, 127, 95];
  var SMALL_ADDR = { speed: 196, level: 204 };
  var SMALL_SEG = [[0, 3], [0, 2], [2, 3], [2, 2], [4, 3], [4, 2], [6, 3]];   // a f b g c e d
  var SMALL_ONE = [6, 2];             // 十位的「1」

  var ICONS = {
    over: [177, 1], sound: [195, 0], hi: [195, 2], score: [193, 2], lines: [193, 0],
    next: [187, 0], speed: [197, 1], level: [182, 2], gameA: [182, 0], gameB: [182, 1],
    rotate: [182, 3], left: [183, 0], right: [183, 1], pause: [183, 3], tea: [183, 2]
  };
  var FOODS = [[178, 3], [178, 0], [178, 2], [197, 0], [205, 0], [180, 2], [180, 0], [180, 1],
               [180, 3], [181, 0], [181, 1], [181, 3], [181, 2]];

  // 菜单大数字（与原机菜单同一套 5x7 字形）：每行 5 位，bit4 = 最左一格
  var DIGIT = [
    [14, 17, 17, 17, 17, 17, 14],
    [4, 12, 4, 4, 4, 4, 14],
    [14, 17, 1, 2, 4, 8, 31],
    [14, 17, 1, 14, 1, 17, 14],
    [2, 6, 10, 18, 18, 31, 2],
    [31, 16, 30, 1, 1, 17, 14],
    [14, 17, 16, 30, 17, 17, 14],
    [31, 1, 2, 4, 4, 8, 8],
    [14, 17, 17, 14, 17, 17, 14],
    [14, 17, 17, 15, 1, 17, 14]
  ];
  var DIGIT_ROWS = 7, DIGIT_COLS = 5;

  function create() {
    var ram = new Uint8Array(256);
    var board = new Uint8Array(200);
    var next = new Uint8Array(16);
    var icons = {}, foods = {}, zeros = [0, 0];
    var score = -1, speed = -1, level = -1;

    function clear() {
      board.fill(0); next.fill(0);
      icons = {}; foods = {}; zeros = [0, 0];
      score = -1; speed = -1; level = -1;
    }
    function set(r, c, v) {
      if (r < 0 || r >= 20 || c < 0 || c >= 10) return;
      board[r * 10 + c] = v ? 1 : 0;
    }
    function get(r, c) {
      if (r < 0 || r >= 20 || c < 0 || c >= 10) return 0;
      return board[r * 10 + c];
    }
    function setNext(r, c, v) {
      if (r < 0 || r >= 4 || c < 0 || c >= 4) return;
      next[r * 4 + c] = v ? 1 : 0;
    }
    function getNext(r, c) {
      if (r < 0 || r >= 4 || c < 0 || c >= 4) return 0;
      return next[r * 4 + c];
    }
    function fillBoard(v) { board.fill(v ? 1 : 0); }
    function icon(name, on) {
      if (!ICONS[name]) return;
      icons[name] = on ? 1 : 0;
    }
    function food(i, on) {
      if (i < 0 || i >= FOODS.length) return;
      foods[i] = on ? 1 : 0;
    }
    function setScore(n) { score = (n < 0) ? -1 : (n > 19999 ? 19999 : (n | 0)); }
    function setSpeed(n) { speed = (n < 0) ? -1 : (n > 19 ? 19 : (n | 0)); }
    function setLevel(n) { level = (n < 0) ? -1 : (n > 19 ? 19 : (n | 0)); }
    function zero(i, on) { if (i === 0 || i === 1) zeros[i] = on ? 1 : 0; }

    // 在点阵里画一个大数字：r0/c0 为左上角（7 行 x 5 列）
    function drawDigit(d, r0, c0) {
      var rows = DIGIT[d];
      if (!rows) return;
      for (var r = 0; r < DIGIT_ROWS; r++) {
        var bits = rows[r];
        for (var c = 0; c < DIGIT_COLS; c++) {
          if ((bits >> (4 - c)) & 1) set(r0 + r, c0 + c, 1);
        }
      }
    }

    function bit(addr, b) { ram[addr] = (ram[addr] | (1 << b)) & 0xF; }

    function writeBigDigit(v, pair) {
      ram[pair[0]] = (v & 0x0F) & 0xF;
      ram[pair[1]] = ((v >> 4) & 0x0F) & 0xF;
    }

    function writeSmall(n, addr) {
      var tens = n >= 10, ones = n % 10, m = SMALL[ones], i;
      for (i = 0; i < 7; i++) {
        if (m & (1 << i)) bit(addr + SMALL_SEG[i][0], SMALL_SEG[i][1]);
      }
      if (tens) bit(addr + SMALL_ONE[0], SMALL_ONE[1]);
    }

    function compose() {
      var i, k, v;
      ram.fill(0);
      for (i = 0; i < 200; i++) {
        if (board[i]) { k = BOARD_BIT[i]; bit(k[0], k[1]); }
      }
      for (i = 0; i < 16; i++) {
        if (next[i]) { k = NEXT_BIT[i]; bit(k[0], k[1]); }
      }
      if (score >= 0) {
        var s = score >= 10000 ? score - 10000 : score;
        var d = [(s / 1000) | 0, ((s / 100) | 0) % 10, ((s / 10) | 0) % 10, s % 10];
        var started = false;
        for (i = 0; i < 4; i++) {
          if (d[i] !== 0) started = true;
          v = started ? SEG7[d[i]] : 0;
          writeBigDigit(v, SCORE_DIGITS[i]);
        }
        if (score >= 10000) bit(SCORE_LEAD[0], SCORE_LEAD[1]);
      }
      for (i = 0; i < 2; i++) {
        if (zeros[i]) bit(ZERO_DIGITS[i][0], ZERO_DIGITS[i][1]);
      }
      if (speed >= 0) writeSmall(speed, SMALL_ADDR.speed);
      if (level >= 0) writeSmall(level, SMALL_ADDR.level);
      for (var name in icons) {
        if (icons[name]) { k = ICONS[name]; bit(k[0], k[1]); }
      }
      for (var fi in foods) {
        if (foods[fi]) { k = FOODS[fi]; bit(k[0], k[1]); }
      }
      return ram;
    }

    return {
      ram: ram, board: board, next: next,
      clear: clear, set: set, get: get, setNext: setNext, getNext: getNext,
      fillBoard: fillBoard, icon: icon, food: food,
      setScore: setScore, setSpeed: setSpeed, setLevel: setLevel, zero: zero,
      drawDigit: drawDigit, compose: compose,
      state: function () { return { score: score, speed: speed, level: level, icons: icons, foods: foods }; },
      DIGIT_ROWS: DIGIT_ROWS, DIGIT_COLS: DIGIT_COLS
    };
  }

  E23.Gfx = { create: create, DIGIT: DIGIT, ICONS: ICONS, FOODS: FOODS };
})(typeof window !== 'undefined' ? window : globalThis);