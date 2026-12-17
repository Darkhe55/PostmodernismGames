/* lcd.js — E-23 PLUS MARK II 96 in 1 的 LCD 玻璃笔段渲染（291 个 RAM 位 -> 笔段）
 * 坐标沿用实机参考的用户坐标（viewBox 102.296 49.591 160.2 230.2）；
 * 所有图形均为自绘：矩形、多边形、圆/椭圆与自有的笔画字形；不依赖任何外部资源。
 * 导出：E23.LCD.create(hostEl) -> { el, update(ram) }
 */
(function (g) {
  'use strict';
  var E23 = g.E23 = g.E23 || {};
  var NS = 'http://www.w3.org/2000/svg';

  var VIEW = { x: 102.296, y: 49.591, w: 160.2, h: 230.2 };

  // ---- 显示映射（棋盘 / 预览 / 数码管 / 图标 → RAM 位） ----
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

  // ---- 几何常量（由参考包围盒归纳） ----
  var BOARD = { x0: 106.43, dx: 9.81, y0: 81.8, dy: 9.8, out: 8, inn: 4.5, pad: 1.75 };
  var NEXT = { x0: 208.7, dx: 9.87, y0: 103.4, dy: 9.83, out: 8, inn: 4.5, pad: 1.75 };
  // 大数码管（分数 6 位 + 前置的「1」）：每个笔段相对本位左上角 x0 的 [dx, y, w, h]
  var BIG_DX = 12.12, BIG_X0 = 186.0;
  var BIG_SEG = {
    a: [2.4, 55.8, 7.0, 2.4], b: [6.7, 57.1, 2.9, 7.5], c: [6.7, 66.2, 2.9, 7.8],
    d: [1.2, 72.8, 6.8, 2.3], e: [0.0, 66.2, 2.8, 8.0], f: [0.0, 56.8, 2.8, 7.9], g: [2.8, 64.4, 4.7, 2.2]
  };
  // 大数码管笔段 -> (lo, hi) 两个 nibble 里的位（v = ram[lo] | ram[hi]<<4）
  var BIG_BIT = { a: [1, 2], b: [1, 3], c: [1, 1], d: [0, 0], e: [0, 1], f: [0, 2], g: [0, 3] };
  var SCORE_DIGITS = [[191, 203], [189, 187], [185, 201], [179, 199]];
  // 小数码管（SPEED / LEVEL）：[dx, y, w, h]，相对个位左上角 (x0, y0)
  var SM_SEG = {
    a: [1.9, 0.0, 5.4, 1.8], b: [6.2, 0.9, 2.1, 4.9], c: [5.6, 7.15, 2.2, 5.0],
    d: [0.8, 11.2, 5.5, 1.6], e: [0.0, 7.3, 2.2, 4.7], f: [0.6, 1.0, 1.9, 4.9], g: [2.2, 5.7, 3.7, 1.6]
  };
  var SM_BIT = { a: [0, 3], f: [0, 2], b: [2, 3], g: [2, 2], c: [4, 3], e: [4, 2], d: [6, 3], one: [6, 2] };

  function r1(v) { return Math.round(v * 100) / 100; }

  // 斜体笔段：平行四边形（向右倾），范围由 bbox 限定
  function slantPts(x, y, w, h) {
    var s = Math.min(1.0, 0.42 * Math.min(w, h));
    return r1(x + s) + ',' + r1(y) + ' ' + r1(x + w) + ',' + r1(y) + ' ' + r1(x + w - s) + ',' + r1(y + h) + ' ' + r1(x) + ',' + r1(y + h);
  }
  function smallPoly(b) { return '<polygon class="f" points="' + slantPts(b[0], b[1], b[2], b[3]) + '"/>'; }

  // ---- 自绘笔画字形（单位高度 1，y 向下；w 为字宽比例） ----
  var GLYPH = {
    A: [0.76, [[0, 1], [0.38, 0], [0.76, 1]], [[0.16, 0.68], [0.6, 0.68]]],
    B: [0.64, [[0, 0], [0, 1]], [[0, 0], [0.4, 0], [0.56, 0.1], [0.56, 0.4], [0.4, 0.5], [0, 0.5]], [[0, 0.5], [0.44, 0.5], [0.64, 0.62], [0.64, 0.88], [0.44, 1], [0, 1]]],
    C: [0.66, [[0.66, 0.14], [0.5, 0], [0.18, 0], [0, 0.16], [0, 0.84], [0.18, 1], [0.5, 1], [0.66, 0.86]]],
    D: [0.66, [[0, 0], [0, 1]], [[0, 0], [0.34, 0], [0.6, 0.16], [0.66, 0.5], [0.6, 0.84], [0.34, 1], [0, 1]]],
    E: [0.58, [[0.58, 0], [0, 0], [0, 1], [0.58, 1]], [[0, 0.5], [0.48, 0.5]]],
    G: [0.70, [[0.68, 0.14], [0.52, 0], [0.18, 0], [0, 0.16], [0, 0.84], [0.18, 1], [0.52, 1], [0.7, 0.85], [0.7, 0.54], [0.4, 0.54]]],
    H: [0.64, [[0, 0], [0, 1]], [[0.64, 0], [0.64, 1]], [[0, 0.5], [0.64, 0.5]]],
    I: [0.14, [[0.07, 0], [0.07, 1]]],
    L: [0.54, [[0, 0], [0, 1], [0.54, 1]]],
    M: [0.84, [[0, 1], [0, 0], [0.42, 0.62], [0.84, 0], [0.84, 1]]],
    N: [0.66, [[0, 1], [0, 0], [0.66, 1], [0.66, 0]]],
    O: [0.70, [[0.17, 0], [0.5, 0], [0.68, 0.16], [0.68, 0.84], [0.5, 1], [0.17, 1], [0, 0.84], [0, 0.16], [0.17, 0]]],
    P: [0.62, [[0, 1], [0, 0], [0.42, 0], [0.62, 0.13], [0.62, 0.45], [0.42, 0.58], [0, 0.58]]],
    R: [0.64, [[0, 1], [0, 0], [0.42, 0], [0.62, 0.13], [0.62, 0.43], [0.42, 0.55], [0, 0.55]], [[0.32, 0.55], [0.64, 1]]],
    S: [0.64, [[0.62, 0.13], [0.48, 0], [0.16, 0], [0, 0.13], [0, 0.37], [0.14, 0.48], [0.5, 0.52], [0.64, 0.64], [0.64, 0.87], [0.48, 1], [0.16, 1], [0, 0.87]]],
    T: [0.66, [[0, 0], [0.66, 0]], [[0.33, 0], [0.33, 1]]],
    U: [0.64, [[0, 0], [0, 0.84], [0.17, 1], [0.47, 1], [0.64, 0.84], [0.64, 0]]],
    V: [0.72, [[0, 0], [0.36, 1], [0.72, 0]]],
    X: [0.66, [[0, 0], [0.66, 1]], [[0.66, 0], [0, 1]]],
    '-': [0.42, [[0, 0.55], [0.42, 0.55]]],
    ' ': [0.42]
  };
  // 在一行内排字并拉伸到 [x, y, w, h]：返回若干 <path class="k"/> 的字符串
  function word(str, x, y, w, h, sw) {
    var i, j, k;
    var gap = 0.155 * h;
    var nat = 0, n = str.length;
    for (i = 0; i < n; i++) nat += GLYPH[str.charAt(i)][0] * h;
    nat += gap * (n - 1);
    var sx = w / nat;
    var out = [];
    var cx = 0;
    for (i = 0; i < n; i++) {
      var gl = GLYPH[str.charAt(i)];
      var cw = gl[0] * h * sx;
      for (j = 1; j < gl.length; j++) {
        var pts = gl[j];
        var d = '';
        for (k = 0; k < pts.length; k++) {
          var px = x + cx + pts[k][0] * h * sx, py = y + pts[k][1] * h;
          d += (k ? 'L' : 'M') + r1(px) + ' ' + r1(py);
        }
        out.push('<path class="k" d="' + d + '" stroke-width="' + (sw || 1.35) + '"/>');
      }
      cx += cw + gap * sx;
    }
    return out.join('');
  }

  // ---- 图标包围盒（参考事实值：[x, y, w, h]） ----
  var BB = {
    '177_1': [235.2, 80.2, 24.3, 17.3], '187_0': [209.8, 91.0, 20.1, 7.4], '197_1': [211.6, 147.2, 28.4, 7.6],
    '193_2': [136.1, 54.9, 29.9, 7.6], '195_2': [125.1, 54.9, 11.0, 7.4], '195_0': [125.1, 66.8, 9.4, 7.7],
    '193_0': [143.0, 66.7, 23.3, 7.5], '183_3': [211.6, 249.7, 27.1, 7.7], '182_3': [211.7, 224.7, 30.8, 7.4],
    '182_2': [212.3, 193.5, 26.5, 7.4], '182_1': [211.6, 214.5, 32.1, 7.4], '182_0': [211.7, 204.2, 32.8, 7.4],
    '183_2': [211.9, 262.5, 25.9, 13.5], '183_1': [225.2, 239.6, 11.4, 6.3], '183_0': [213.5, 235.8, 12.6, 9.5],
    '178_3': [248.7, 111.0, 11.3, 8.2], '178_0': [248.8, 122.3, 11.1, 9.7], '178_2': [250.3, 138.1, 10.2, 12.0],
    '197_0': [249.0, 154.4, 10.4, 6.0], '205_0': [250.5, 165.1, 8.0, 8.7], '180_2': [249.6, 178.5, 9.0, 9.0],
    '180_0': [248.5, 190.3, 10.4, 12.0], '180_1': [248.2, 205.1, 10.8, 6.9], '180_3': [248.0, 214.0, 11.7, 9.1],
    '181_0': [248.6, 226.7, 11.4, 10.1], '181_1': [248.9, 239.8, 10.5, 10.8], '181_3': [247.0, 253.9, 14.4, 10.2],
    '181_2': [248.8, 267.2, 9.2, 9.0]
  };

  // ---- 各图标的自绘图形（局部坐标 0..w, 0..h；f=实心, k=描边, c=镂空底色, h=镂空线） ----
  var DRAW = {
    // 15 个文字图标：自有笔画字形排进各自包围盒
    '177_1': function () { return word('GAME', 0, 0, 24.3, 7.4, 1.35) + word('OVER', 0.4, 9.9, 22.3, 7.4, 1.35); },
    '187_0': function () { return word('NEXT', 0, 0, 20.1, 7.4, 1.3); },
    '197_1': function () { return word('SPEED', 0, 0, 28.4, 7.6, 1.35); },
    '193_2': function () { return word('SCORE', 0, 0, 29.9, 7.6, 1.35); },
    '195_2': function () { return word('HI-', 0, 0, 11.0, 7.4, 1.35); },
    '193_0': function () { return word('LINES', 0, 0, 23.3, 7.5, 1.35); },
    '183_3': function () { return word('PAUSE', 0, 0, 27.1, 7.7, 1.35); },
    '182_3': function () { return word('ROTATE', 0, 0, 30.8, 7.4, 1.3); },
    '182_2': function () { return word('LEVEL', 0, 0, 26.5, 7.4, 1.3); },
    '182_1': function () { return word('GAME B', 0, 0, 32.1, 7.4, 1.3); },
    '182_0': function () { return word('GAME A', 0, 0, 32.8, 7.4, 1.3); },
    // 音符（声音）标记：符头 + 斜符干 + 符尾
    '195_0': function () {
      return '<ellipse class="f" cx="2.6" cy="5.9" rx="2.3" ry="1.6" transform="rotate(-24 2.6 5.9)"/>' +
        '<path class="k" d="M4.3 5.2 L7.3 0.7 L8.9 0.7 L8.9 4.6" stroke-width="1.1"/>';
    },
    // 茶杯（TEA TIME）：两只带柄茶杯 + 茶托 + 三缕热气
    '183_2': function () {
      var o = '';
      o += '<ellipse class="k" cx="12.6" cy="11.6" rx="12.6" ry="1.85" stroke-width="0.95"/>';
      o += '<ellipse class="k" cx="12.6" cy="11.5" rx="7.4" ry="1.0" stroke-width="0.7"/>';
      o += '<path class="f" d="M11.4 4.2 Q11.8 7.4 17.4 7.4 Q22.8 7.4 23.2 4.2 Q20.4 5.6 17.4 5.6 Q14.2 5.6 11.4 4.2 Z"/>';
      o += '<ellipse class="k" cx="17.3" cy="4.0" rx="6.0" ry="1.45" stroke-width="0.9"/>';
      o += '<path class="k" d="M22.9 4.4 Q25.6 3.6 25.0 2.2 Q24.4 1.2 22.4 2.0" stroke-width="1.1"/>';
      o += '<path class="f" d="M4.6 6.4 Q5.0 10.8 12.2 10.8 Q19.4 10.8 19.8 6.4 Q16.4 8.2 12.2 8.2 Q8.0 8.2 4.6 6.4 Z"/>';
      o += '<ellipse class="k" cx="12.2" cy="6.2" rx="7.6" ry="1.7" stroke-width="0.95"/>';
      o += '<path class="k" d="M9.0 4.6 Q8.3 3.4 9.1 2.3 Q9.7 1.3 9.0 0.2 M12.0 3.9 Q11.3 2.8 12.1 1.8 Q12.7 0.9 12.1 0.1 M15.0 3.6 Q14.4 2.7 15.1 1.9" stroke-width="0.85"/>';
      return o;
    },
    // 旋转方向箭头（左：粗弧向下；右：细弧向左）
    '183_0': function () {
      return '<path class="k" d="M12.2 1.7 Q6.6 -0.7 3.0 2.9" stroke-width="1.55"/>' +
        '<polygon class="f" points="0.3,9.2 0.9,3.5 5.5,5.5 3.1,5.9 2.0,7.3"/>';
    },
    '183_1': function () {
      return '<path class="k" d="M10.8 0.9 Q5.8 -0.8 2.8 2.8" stroke-width="1.4"/>' +
        '<polygon class="f" points="0.2,6.0 1.2,2.1 4.7,3.9 2.6,4.1 1.8,5.0"/>';
    },
    // 13 个小图案（食物）
    '178_3': function () { // 皇冠船
      return '<path class="f" d="M0.3 6.3 H11.0 Q9.8 8.1 7.4 8.1 H3.6 Q1.2 8.1 0.3 6.3 Z"/>' +
        '<polygon class="f" points="5.65,0.2 6.9,5.4 4.4,5.4"/>' +
        '<circle class="f" cx="2.3" cy="2.2" r="1.0"/><circle class="f" cx="9.0" cy="2.2" r="1.0"/>' +
        '<path class="k" d="M2.15 3.2 L2.5 6.0 M9.15 3.2 L8.8 6.0" stroke-width="0.7"/>' +
        '<rect class="f" x="2.9" y="4.9" width="5.5" height="1.4" rx="0.4"/>';
    },
    '178_0': function () { // 四角星
      return '<path class="f" d="M5.6 0 Q6.5 3.4 11.1 4.6 Q6.5 5.9 5.6 9.7 Q4.7 5.9 0 4.6 Q4.7 3.4 5.6 0 Z"/>';
    },
    '178_2': function () { // 蘑菇树
      return '<path class="f" d="M0.2 6.5 Q0.2 0.9 5.1 0.9 Q10.0 0.9 10.0 6.5 Q7.6 7.6 5.1 7.6 Q2.6 7.6 0.2 6.5 Z"/>' +
        '<circle class="c" cx="2.9" cy="4.0" r="0.95"/><circle class="c" cx="6.9" cy="3.3" r="0.9"/><circle class="c" cx="5.0" cy="5.5" r="0.75"/><circle class="c" cx="8.4" cy="5.2" r="0.65"/>' +
        '<path class="f" d="M4.0 7.0 L4.4 9.2 Q5.0 10.2 4.0 11.3 L2.6 11.7 H7.6 L6.2 11.3 Q5.2 10.2 5.8 9.2 L6.2 7.0 Z"/>';
    },
    '197_0': function () { // 香蕉/胡萝卜形
      return '<path class="f" d="M0.4 4.5 Q0.2 2.4 2.2 2.0 Q5.2 1.4 7.6 2.5 L9.2 1.1 L9.0 2.7 L10.4 2.3 L9.1 3.6 Q6.2 5.6 2.8 5.9 Q1.0 6.0 0.4 4.5 Z"/>';
    },
    '205_0': function () { // 花苞/草莓杯
      return '<path class="f" d="M0.5 3.3 Q0.1 6.3 2.1 8.0 Q4.0 8.9 5.9 8.0 Q7.9 6.3 7.5 3.3 Q4.0 4.6 0.5 3.3 Z"/>' +
        '<polygon class="f" points="0.4,3.4 1.8,1.0 2.8,2.6 4.0,0.2 5.2,2.6 6.2,1.0 7.6,3.4 4.0,4.5"/>' +
        '<ellipse class="c" cx="2.6" cy="5.3" rx="0.5" ry="0.75"/><ellipse class="c" cx="4.0" cy="6.4" rx="0.5" ry="0.75"/><ellipse class="c" cx="5.4" cy="5.3" rx="0.5" ry="0.75"/>';
    },
    '180_2': function () { // 鱼
      return '<ellipse class="f" cx="3.7" cy="5.2" rx="3.3" ry="2.35" transform="rotate(-14 3.7 5.2)"/>' +
        '<polygon class="f" points="6.2,4.2 9.0,1.9 8.3,5.0 9.0,7.5 6.2,5.6"/>' +
        '<polygon class="f" points="2.8,3.6 4.2,1.2 5.0,3.5"/>' +
        '<circle class="c" cx="1.9" cy="4.7" r="0.55"/>';
    },
    '180_0': function () { // 菠萝
      return '<ellipse class="f" cx="5.1" cy="7.4" rx="3.9" ry="4.5"/>' +
        '<polygon class="f" points="5.1,0.2 6.3,3.2 3.9,3.2"/>' +
        '<polygon class="f" points="2.2,1.2 4.4,2.9 2.5,3.7"/>' +
        '<polygon class="f" points="8.0,1.2 7.7,3.7 5.8,2.9"/>' +
        '<path class="h" d="M1.8 5.8 L8.6 9.0 M8.4 5.8 L1.6 9.0 M3.0 4.0 L7.2 10.6 M7.2 4.0 L3.0 10.6"/>';
    },
    '180_1': function () { // 西瓜片
      return '<path class="f" d="M0.2 1.0 H10.6 Q10.4 6.8 5.4 6.8 Q0.4 6.8 0.2 1.0 Z"/>' +
        '<path class="h" d="M1.3 1.9 Q1.8 5.6 5.4 5.6 Q9.0 5.6 9.5 1.9" stroke-width="0.75"/>' +
        '<ellipse class="c" cx="3.2" cy="2.9" rx="0.55" ry="0.8"/><ellipse class="c" cx="5.4" cy="3.4" rx="0.55" ry="0.8"/><ellipse class="c" cx="7.6" cy="2.9" rx="0.55" ry="0.8"/>';
    },
    '180_3': function () { // 番茄/柿子
      return '<path class="f" d="M0.9 4.8 Q0.0 4.0 0.5 2.9 Q1.4 2.1 2.6 2.8 Q5.0 1.4 8.0 1.7 Q11.0 2.2 11.5 4.9 Q11.8 7.5 9.0 8.5 Q5.8 9.4 2.8 8.5 Q0.5 7.5 0.9 4.8 Z"/>' +
        '<polygon class="f" points="6.0,0.2 7.0,1.9 9.4,1.1 7.6,2.7 8.9,3.9 6.5,3.2 4.9,4.2 5.2,2.7 2.8,1.9 5.0,2.1"/>' +
        '<path class="h" d="M3.2 5.6 Q3.6 6.8 5.2 7.4 M7.6 5.8 Q7.4 6.6 6.4 7.2"/>';
    },
    '181_0': function () { // 葡萄
      var cs = [[2.2, 2.6], [5.0, 1.8], [7.9, 2.4], [3.5, 5.0], [6.2, 4.4], [8.9, 5.1], [4.4, 7.3], [7.0, 7.2], [5.7, 8.9]];
      var o = '';
      for (var i = 0; i < cs.length; i++) o += '<circle class="f" cx="' + cs[i][0] + '" cy="' + cs[i][1] + '" r="1.25"/>';
      o += '<path class="k" d="M5.2 0.8 L5.4 2.0 M5.3 1.0 Q6.6 0.1 8.2 0.6" stroke-width="0.8"/>';
      o += '<ellipse class="f" cx="8.6" cy="1.0" rx="1.7" ry="0.75" transform="rotate(18 8.6 1.0)"/>';
      return o;
    },
    '181_1': function () { // 苹果
      return '<path class="f" d="M5.0 2.3 Q3.0 0.9 1.5 2.5 Q-0.2 4.7 0.8 7.7 Q2.1 10.5 4.5 10.7 Q5.2 10.7 5.8 10.3 Q6.5 10.8 7.5 10.6 Q9.9 10.1 10.3 6.9 Q10.5 3.5 8.7 2.5 Q7.3 1.5 5.0 2.3 Z"/>' +
        '<path class="k" d="M5.5 2.2 L5.9 0.5" stroke-width="1.0"/>' +
        '<ellipse class="f" cx="7.7" cy="1.3" rx="1.9" ry="0.85" transform="rotate(-18 7.7 1.3)"/>' +
        '<ellipse class="c" cx="2.9" cy="4.8" rx="0.6" ry="1.5" transform="rotate(-18 2.9 4.8)"/>';
    },
    '181_3': function () { // 香蕉串
      return '<path class="f" d="M12.4 3.2 Q6.0 0.8 0.4 1.6 Q1.6 3.0 6.4 3.8 Q10.2 4.2 12.4 3.2 Z"/>' +
        '<path class="f" d="M12.6 3.6 Q7.6 3.0 1.2 5.0 Q2.4 6.4 7.4 5.8 Q10.8 5.4 12.6 3.6 Z"/>' +
        '<path class="f" d="M12.8 3.8 Q8.4 5.4 3.6 9.6 Q6.0 9.9 9.2 7.2 Q11.6 5.4 12.8 3.8 Z"/>' +
        '<circle class="f" cx="13.0" cy="3.5" r="1.3"/>';
    },
    '181_2': function () { // 樱桃
      return '<circle class="f" cx="2.2" cy="6.6" r="2.15"/><circle class="f" cx="7.0" cy="6.4" r="2.15"/>' +
        '<circle class="c" cx="1.7" cy="6.1" r="0.6"/><circle class="c" cx="6.5" cy="5.9" r="0.6"/>' +
        '<path class="k" d="M2.6 4.9 Q3.8 1.9 4.4 1.0 M6.7 4.6 Q5.8 2.2 4.4 1.0" stroke-width="0.8"/>' +
        '<ellipse class="f" cx="6.3" cy="1.5" rx="1.9" ry="0.8" transform="rotate(-24 6.3 1.5)"/>';
    }
  };

  // 15 个文字/标志图标与 13 个食物图标的 RAM 位
  var ICONS = [
    ['177_1', 177, 1], ['195_0', 195, 0], ['195_2', 195, 2], ['193_2', 193, 2], ['193_0', 193, 0],
    ['187_0', 187, 0], ['197_1', 197, 1], ['182_2', 182, 2], ['182_0', 182, 0], ['182_1', 182, 1],
    ['182_3', 182, 3], ['183_0', 183, 0], ['183_1', 183, 1], ['183_3', 183, 3], ['183_2', 183, 2]
  ];
  var FOODS = [
    ['178_3', 178, 3], ['178_0', 178, 0], ['178_2', 178, 2], ['197_0', 197, 0], ['205_0', 205, 0],
    ['180_2', 180, 2], ['180_0', 180, 0], ['180_1', 180, 1], ['180_3', 180, 3], ['181_0', 181, 0],
    ['181_1', 181, 1], ['181_3', 181, 3], ['181_2', 181, 2]
  ];

  // ---- 样式（只注入一次） ----
  var STYLE_ID = 'e23-lcd-style';
  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '.lcd-svg{display:block;width:100%;height:100%}',
      '.lcd-svg .seg .f{fill:#93a0a6;fill-opacity:0.25}',
      '.lcd-svg .seg .k{fill:none;stroke:#93a0a6;stroke-opacity:0.27;stroke-linecap:round;stroke-linejoin:round}',
      '.lcd-svg .seg .c{fill:#c3cacc}',
      '.lcd-svg .seg .h{fill:none;stroke:#c3cacc;stroke-width:0.6;stroke-linecap:round}',
      '.lcd-svg .seg.on .f{fill:#14171a;fill-opacity:1}',
      '.lcd-svg .seg.on .k{stroke:#14171a;stroke-opacity:1}',
      '.lcd-svg .lcd-print{fill:none;stroke:#191d20;stroke-opacity:0.8;stroke-width:0.9}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function create(hostEl) {
    injectStyle();
    var meta = [];   // 每个笔段：[ram 地址, 位]
    var body = [];   // 每个笔段的 SVG 内容
    function add(a, b, inner) { meta.push([a, b]); body.push(inner); }
    var r, c, k;

    // 1) 棋盘 10 x 20（每格 = 外框 + 实心内块）
    for (r = 0; r < 20; r++) {
      for (c = 0; c < 10; c++) {
        var bx = r1(BOARD.x0 + c * BOARD.dx), by = r1(BOARD.y0 + r * BOARD.dy);
        var bm = boardBit(r, c);
        add(bm[0], bm[1],
          '<rect class="k" x="' + bx + '" y="' + by + '" width="' + BOARD.out + '" height="' + BOARD.out + '" stroke-width="0.95"/>' +
          '<rect class="f" x="' + r1(bx + BOARD.pad) + '" y="' + r1(by + BOARD.pad) + '" width="' + BOARD.inn + '" height="' + BOARD.inn + '"/>');
      }
    }
    // 2) NEXT 4 x 4
    for (r = 0; r < 4; r++) {
      for (c = 0; c < 4; c++) {
        var nx = r1(NEXT.x0 + c * NEXT.dx), ny = r1(NEXT.y0 + r * NEXT.dy);
        var nm = nextBit(r, c);
        add(nm[0], nm[1],
          '<rect class="k" x="' + nx + '" y="' + ny + '" width="' + NEXT.out + '" height="' + NEXT.out + '" stroke-width="0.95"/>' +
          '<rect class="f" x="' + r1(nx + NEXT.pad) + '" y="' + r1(ny + NEXT.pad) + '" width="' + NEXT.inn + '" height="' + NEXT.inn + '"/>');
      }
    }
    // 3) 分数区：前置「1」+ 4 位完整七段 + 2 位只能显示「0」的七段
    add(193, 3,
      '<polygon class="f" points="' + slantPts(181.3, 57.0, 2.9, 7.6) + '"/>' +
      '<polygon class="f" points="' + slantPts(180.6, 66.2, 2.8, 8.0) + '"/>');
    var segOrder = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    for (var d = 0; d < 4; d++) {
      var pair = SCORE_DIGITS[d];
      var x0 = BIG_X0 + d * BIG_DX;
      for (k = 0; k < 7; k++) {
        var sn = segOrder[k];
        var bb = BIG_SEG[sn];
        var bitr = BIG_BIT[sn];
        add(pair[bitr[0]], bitr[1], '<polygon class="f" points="' + slantPts(r1(x0 + bb[0]), bb[1], bb[2], bb[3]) + '"/>');
      }
    }
    // 只能显示「0」的两位：a b c d e f（无中横 g）
    var zeroSegs = ['a', 'b', 'c', 'd', 'e', 'f'];
    for (var z = 0; z < 2; z++) {
      var zx = BIG_X0 + (4 + z) * BIG_DX;
      for (k = 0; k < 6; k++) {
        var zb = BIG_SEG[zeroSegs[k]];
        add(177, 2 + z, '<polygon class="f" points="' + slantPts(r1(zx + zb[0]), zb[1], zb[2], zb[3]) + '"/>');
      }
    }
    // 4) SPEED / LEVEL 小数码管（十位只能显示「1」）
    function smallDigit(ramAddr, onesX, tensX, y0) {
      var order = ['a', 'f', 'b', 'g', 'c', 'e', 'd'];
      for (var j = 0; j < order.length; j++) {
        var s = SM_SEG[order[j]];
        var bt = SM_BIT[order[j]];
        add(ramAddr + bt[0], bt[1], smallPoly([r1(onesX + s[0]), r1(y0 + s[1]), s[2], s[3]]));
      }
      // 十位的「1」：上下两截竖笔
      add(ramAddr + 6, 2,
        smallPoly([r1(tensX + 0.5), r1(y0 + 1.0), 2.1, 4.9]) +
        smallPoly([tensX, r1(y0 + 7.2), 2.2, 5.1]));
    }
    smallDigit(196, 225.0, 218.4, 159.6); // SPEED
    smallDigit(204, 223.5, 216.8, 177.2); // LEVEL

    // 5) display 图标（15 个文字/标志 + 13 个食物）
    function addIcon(key, addr, bit) {
      var bb = BB[key];
      add(addr, bit, '<g transform="translate(' + bb[0] + ' ' + bb[1] + ')">' + DRAW[key]() + '</g>');
    }
    for (k = 0; k < ICONS.length; k++) addIcon(ICONS[k][0], ICONS[k][1], ICONS[k][2]);
    for (k = 0; k < FOODS.length; k++) addIcon(FOODS[k][0], FOODS[k][1], FOODS[k][2]);

    // ---- 组装 SVG ----
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'lcd-svg');
    svg.setAttribute('viewBox', VIEW.x + ' ' + VIEW.y + ' ' + VIEW.w + ' ' + VIEW.h);
    svg.setAttribute('aria-hidden', 'true');
    var html = [];
    html.push('<defs>');
    html.push('<linearGradient id="lcdGloss" x1="0" y1="0" x2="0.35" y2="1">');
    html.push('<stop offset="0" stop-color="#ffffff" stop-opacity="0.42"/><stop offset="0.2" stop-color="#ffffff" stop-opacity="0.10"/><stop offset="0.32" stop-color="#ffffff" stop-opacity="0"/><stop offset="1" stop-color="#2c3a40" stop-opacity="0.10"/>');
    html.push('</linearGradient>');
    html.push('<linearGradient id="lcdInnerShadow" x1="0" y1="0" x2="0" y2="1">');
    html.push('<stop offset="0" stop-color="#26343a" stop-opacity="0.34"/><stop offset="0.035" stop-color="#26343a" stop-opacity="0"/><stop offset="0.965" stop-color="#26343a" stop-opacity="0"/><stop offset="1" stop-color="#26343a" stop-opacity="0.22"/>');
    html.push('</linearGradient>');
    html.push('</defs>');
    html.push('<g id="lcdSegs">');
    for (k = 0; k < body.length; k++) html.push('<g class="seg">' + body[k] + '</g>');
    html.push('</g>');
    // 印刷黑框（棋盘外框线）
    html.push('<rect class="lcd-print" x="104.612" y="80.002" width="99.774" height="197.603"/>');
    // 玻璃质感：高光 + 内阴影（不拦截指针）
    html.push('<rect x="102.3" y="49.6" width="160.2" height="230.2" rx="1.6" fill="url(#lcdGloss)" pointer-events="none"/>');
    html.push('<rect x="102.3" y="49.6" width="160.2" height="230.2" rx="1.6" fill="url(#lcdInnerShadow)" pointer-events="none"/>');
    svg.innerHTML = html.join('');
    hostEl.appendChild(svg);

    // ---- 笔段引用表（update 时只做位测试 + 类切换） ----
    var nodes = svg.querySelectorAll('g.seg');
    var n = meta.length;
    var segA = new Uint8Array(n), segB = new Uint8Array(n), segOn = new Uint8Array(n), segEl = new Array(n);
    for (k = 0; k < n; k++) { segA[k] = meta[k][0]; segB[k] = meta[k][1]; segEl[k] = nodes[k]; }

    function update(ram) {
      for (var i = 0; i < n; i++) {
        var on = (ram[segA[i]] >> segB[i]) & 1;
        if (on !== segOn[i]) {
          segOn[i] = on;
          if (on) segEl[i].classList.add('on'); else segEl[i].classList.remove('on');
        }
      }
    }

    return { el: svg, update: update, count: n };
  }

  E23.LCD = { create: create };
})(window);
