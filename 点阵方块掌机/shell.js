/* shell.js — E-23 PLUS MARK II 96 in 1 机身外壳（屏幕主体版）
 * 全部图形用自有 SVG 图元（矩形/圆/多边形/文字）重画，保留实机的视觉词汇：
 * 灰塑料壳、黄色丝印框、斜切屏幕凸台、青绿像素方块装饰、黄色圆键与标签、
 * super 字标、红色吉祥物、底部机型行。
 * 坐标系：viewBox 0 0 380 722，1 单位 = 1 CSS 像素。
 * 布局取向：屏幕为主体——LCD 玻璃 300×431.09（约占机身面积 47%），
 * 周围只留必要的边框与按键，其余全部压缩。
 * 导出：E23.Shell.build(rootEl) -> { root, lcdHost, buttons }；E23.Shell.size = { w, h }
 */
(function (g) {
  'use strict';
  var E23 = g.E23 = g.E23 || {};

  // ---- 配色（实机参考的事实值） ----
  var INK = '#121211';
  var YELLOW = '#FAE21B';
  var DECOR = '#0B4840';
  var RED = '#831110';

  // ---- 整机尺寸 ----
  var W = 380, H = 722;

  // ---- 屏幕与 LCD 玻璃位置（玻璃严格保持实机 160.2 : 230.2 的比例） ----
  var LCD = { x: 40, y: 44, w: 300, h: 431.09, rx: 2.4 };
  // 斜切凸台外沿（玻璃四周各外扩 13）
  var BZ = { x0: 27, y0: 31, x1: 353, y1: 488.09 };
  // 黄色丝印框（描边 5，位于凸台外沿之外约 4）
  var FRAME = { x: 23, y: 27, w: 334, h: 465.09 };

  // ---- 两侧像素方块装饰：每侧只留一列 10px ----
  var DECOR_SQ = [];
  (function () {
    for (var i = 0; i < 15; i++) {
      DECOR_SQ.push([5.5, 44 + 30 * i]);
      DECOR_SQ.push([364.5, 44 + 30 * i]);
    }
  })();

  // ---- 7 个按键的几何（圆心、帽半径、帽描边宽、底座半径） ----
  var BTN_GEOM = [
    { name: 'start',  cx: 120,   cy: 518, r: 7.75,  ring: 2.5, base: 10.25 },
    { name: 'onoff',  cx: 190,   cy: 518, r: 7.75,  ring: 2.5, base: 10.25 },
    { name: 'mute',   cx: 260,   cy: 518, r: 7.75,  ring: 2.5, base: 10.25 },
    { name: 'left',   cx: 69,    cy: 574, r: 17.25, ring: 3.5, base: 20.5 },
    { name: 'right',  cx: 154,   cy: 574, r: 17.25, ring: 3.5, base: 20.5 },
    { name: 'down',   cx: 111.5, cy: 612, r: 17.25, ring: 3.5, base: 20.5 },
    { name: 'rotate', cx: 318,   cy: 574, r: 26.0,  ring: 4.0, base: 29.5 }
  ];

  var FONT_SILK = "'Segoe UI','Helvetica Neue',Arial,'PingFang SC','Microsoft YaHei',sans-serif";
  var FONT_ROUND = "'Arial Rounded MT Bold','Trebuchet MS','Segoe UI',Arial,sans-serif";
  var FONT_LOGO = "Georgia,'Times New Roman','Songti SC',serif";

  // 丝印小字：用 textLength 把每段文字钉在固定宽度里
  function silk(x, y, str, size, width, opts) {
    opts = opts || {};
    var s = '<text x="' + x + '" y="' + y + '" font-family="' + FONT_SILK + '" font-size="' + size + '"';
    if (width) s += ' textLength="' + width + '" lengthAdjust="spacingAndGlyphs"';
    s += ' fill="' + (opts.fill || INK) + '"';
    if (opts.weight) s += ' font-weight="' + opts.weight + '"';
    if (opts.style) s += ' font-style="' + opts.style + '"';
    if (opts.anchor) s += ' text-anchor="' + opts.anchor + '"';
    return s + '>' + str + '</text>';
  }

  // 按键下方的小丝印：上行 / 分隔线 / 下行（文字以 x 为中心）
  function btnLabel(x1, x2, yLine, top, bottom) {
    var o = [];
    if (top) o.push(silk(top[0], top[1] + 6.6, top[2], 9.2, top[3], { anchor: 'middle' }));
    o.push('<line x1="' + x1 + '" y1="' + yLine + '" x2="' + x2 + '" y2="' + yLine + '" stroke="' + INK + '" stroke-width="0.8"/>');
    if (bottom) o.push(silk(bottom[0], bottom[1] + 6.6, bottom[2], 9.2, bottom[3], { anchor: 'middle' }));
    return o.join('');
  }

  function buildDefs() {
    return ['<defs>',
      '<linearGradient id="e23BodyV" x1="0" y1="0" x2="0" y2="1">',
        '<stop offset="0" stop-color="#E8E8E1"/><stop offset="0.028" stop-color="#D9D9D0"/>',
        '<stop offset="0.66" stop-color="#CBCBC0"/><stop offset="0.675" stop-color="#C6C6BC"/>',
        '<stop offset="0.695" stop-color="#DCDCCE"/><stop offset="0.715" stop-color="#CFCFC5"/>',
        '<stop offset="0.74" stop-color="#BDBDB5"/><stop offset="0.76" stop-color="#C9C9BD"/>',
        '<stop offset="0.90" stop-color="#C8C8BC"/><stop offset="0.975" stop-color="#BFBFB1"/>',
        '<stop offset="1" stop-color="#CCCCC3"/>',
      '</linearGradient>',
      '<linearGradient id="e23BodyH" x1="0" y1="0" x2="1" y2="0">',
        '<stop offset="0" stop-color="#F2F2EA" stop-opacity="0.9"/><stop offset="0.05" stop-color="#E1E1D8" stop-opacity="0"/>',
        '<stop offset="0.95" stop-color="#E1E1D8" stop-opacity="0"/><stop offset="1" stop-color="#F0F0E8" stop-opacity="0.75"/>',
      '</linearGradient>',
      '<linearGradient id="e23BodyB" x1="0" y1="0" x2="0" y2="1">',
        '<stop offset="0.80" stop-color="#84847a" stop-opacity="0"/><stop offset="0.985" stop-color="#84847a" stop-opacity="0.30"/>',
        '<stop offset="1" stop-color="#DADAD2" stop-opacity="0.5"/>',
      '</linearGradient>',
      '<linearGradient id="e23Bezel" x1="0" y1="1" x2="0" y2="0">',
        '<stop offset="0" stop-color="#ECECE2"/><stop offset="0.012" stop-color="#D8D8CA"/>',
        '<stop offset="0.988" stop-color="#D8D8CA"/><stop offset="1" stop-color="#A0A097"/>',
      '</linearGradient>',
      '<linearGradient id="e23Base" x1="0" y1="0" x2="0" y2="1">',
        '<stop offset="0" stop-color="#E7E7DB"/><stop offset="1" stop-color="#A3A397"/>',
      '</linearGradient>',
      '<linearGradient id="e23Cap" x1="0" y1="0" x2="0" y2="1">',
        '<stop offset="0" stop-color="#FFF17E"/><stop offset="0.4" stop-color="#FFEE67"/><stop offset="1" stop-color="#E3CD15"/>',
      '</linearGradient>',
      '<linearGradient id="e23CapRing" x1="0" y1="0" x2="0" y2="1">',
        '<stop offset="0" stop-color="#FFF4A2"/><stop offset="1" stop-color="#D6C018"/>',
      '</linearGradient>',
      '<radialGradient id="e23FaceG" cx="0.38" cy="0.3" r="0.8">',
        '<stop offset="0" stop-color="#A21A18"/><stop offset="1" stop-color="#7A0F0E"/>',
      '</radialGradient>',
    '</defs>'].join('');
  }

  // ---- 机身 ----
  function buildHousing() {
    var o = ['<g id="e23Housing">'];
    o.push('<rect x="0.711" y="0.799" width="378.578" height="720.402" rx="26" fill="url(#e23BodyV)"/>');
    o.push('<rect x="0.711" y="0.799" width="378.578" height="720.402" rx="26" fill="url(#e23BodyH)"/>');
    o.push('<rect x="0.711" y="0.799" width="378.578" height="720.402" rx="26" fill="url(#e23BodyB)"/>');
    o.push('<rect x="1.75" y="1.85" width="376.3" height="717.9" rx="25" fill="none" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="0.9"/>');
    o.push('<rect x="2.6" y="2.7" width="374.6" height="716.2" rx="24.2" fill="none" stroke="#8E8E82" stroke-opacity="0.35" stroke-width="1.4"/>');
    o.push('</g>');
    return o.join('');
  }

  // ---- 两侧装饰方块 ----
  function buildDecor() {
    var o = ['<g id="e23Decor" fill="none" stroke="' + DECOR + '">'];
    for (var i = 0; i < DECOR_SQ.length; i++) {
      var x = DECOR_SQ[i][0], y = DECOR_SQ[i][1];
      o.push('<rect x="' + x + '" y="' + y + '" width="10" height="10" stroke-width="1.6"/>');
      o.push('<rect x="' + (x + 1.9).toFixed(2) + '" y="' + (y + 1.9).toFixed(2) + '" width="6.2" height="6.2" fill="' + DECOR + '" stroke="none"/>');
    }
    o.push('</g>');
    return o.join('');
  }

  // ---- 屏幕凸台（斜切立体边框）+ 玻璃底 + 黄色外框线 ----
  function buildScreen() {
    var o = ['<g id="e23Screen">'];
    var ix0 = LCD.x, ix1 = LCD.x + LCD.w, iy0 = LCD.y, iy1 = LCD.y + LCD.h;
    // 四面斜切
    o.push('<polygon points="' + BZ.x0 + ',' + BZ.y0 + ' ' + BZ.x1 + ',' + BZ.y0 + ' ' + ix1 + ',' + iy0 + ' ' + ix0 + ',' + iy0 + '" fill="#BFBFB3"/>');
    o.push('<polygon points="' + ix0 + ',' + iy1 + ' ' + ix1 + ',' + iy1 + ' ' + BZ.x1 + ',' + BZ.y1 + ' ' + BZ.x0 + ',' + BZ.y1 + '" fill="#D9D9CB"/>');
    o.push('<polygon points="' + BZ.x0 + ',' + BZ.y0 + ' ' + ix0 + ',' + iy0 + ' ' + ix0 + ',' + iy1 + ' ' + BZ.x0 + ',' + BZ.y1 + '" fill="#D2D2C5"/>');
    o.push('<polygon points="' + BZ.x1 + ',' + BZ.y0 + ' ' + ix1 + ',' + iy0 + ' ' + ix1 + ',' + iy1 + ' ' + BZ.x1 + ',' + BZ.y1 + '" fill="#D2D2C5"/>');
    // 斜切棱线（很淡）
    o.push('<polyline points="' + BZ.x0 + ',' + BZ.y0 + ' ' + ix0 + ',' + iy0 + ' ' + ix1 + ',' + iy0 + ' ' + BZ.x1 + ',' + BZ.y0 + '" fill="none" stroke="#ECECE2" stroke-opacity="0.7" stroke-width="0.7"/>');
    o.push('<polyline points="' + BZ.x0 + ',' + BZ.y1 + ' ' + ix0 + ',' + iy1 + ' ' + ix1 + ',' + iy1 + ' ' + BZ.x1 + ',' + BZ.y1 + '" fill="none" stroke="#8F8F84" stroke-opacity="0.55" stroke-width="0.8"/>');
    // LCD 玻璃底
    o.push('<rect x="' + LCD.x + '" y="' + LCD.y + '" width="' + LCD.w + '" height="' + LCD.h + '" rx="' + LCD.rx + '" fill="#C3CACC" stroke="url(#e23Bezel)" stroke-width="0.8"/>');
    // 黄色丝印框
    o.push('<rect x="' + FRAME.x + '" y="' + FRAME.y + '" width="' + FRAME.w + '" height="' + FRAME.h + '" fill="none" stroke="' + YELLOW + '" stroke-width="5"/>');
    o.push('</g>');
    return o.join('');
  }

  // ---- 7 个按键（底座 + 深色圈 + 黄色键帽 + 下压阴影层 + 命中区） ----
  function buildButtons() {
    var o = ['<g id="e23Buttons">'];
    for (var i = 0; i < BTN_GEOM.length; i++) {
      var b = BTN_GEOM[i];
      var hitR = Math.max(b.base + 5, 26);
      o.push('<g class="e23-btn" data-btn="' + b.name + '" role="button" aria-label="' + b.name + '">');
      o.push('<circle cx="' + b.cx + '" cy="' + b.cy + '" r="' + b.base + '" fill="url(#e23Base)"/>');
      o.push('<circle cx="' + b.cx + '" cy="' + b.cy + '" r="' + (b.r + b.ring / 2).toFixed(2) + '" fill="#73736C"/>');
      o.push('<g class="e23-cap">');
      o.push('<circle cx="' + b.cx + '" cy="' + b.cy + '" r="' + b.r + '" fill="url(#e23Cap)" stroke="url(#e23CapRing)" stroke-width="' + b.ring + '"/>');
      o.push('<ellipse cx="' + b.cx + '" cy="' + (b.cy - b.r * 0.45).toFixed(2) + '" rx="' + (b.r * 0.62).toFixed(2) + '" ry="' + (b.r * 0.30).toFixed(2) + '" fill="#FFFFFF" fill-opacity="0.38"/>');
      o.push('<circle class="e23-cap-shade" cx="' + b.cx + '" cy="' + b.cy + '" r="' + b.r + '" fill="#5b4d00" fill-opacity="0"/>');
      o.push('</g>');
      o.push('<circle class="e23-hit" cx="' + b.cx + '" cy="' + b.cy + '" r="' + hitR + '" fill="#000000" fill-opacity="0" pointer-events="all"/>');
      o.push('</g>');
    }
    o.push('</g>');
    return o.join('');
  }

  // ---- 手绘的红色笑脸吉祥物（中部偏下） ----
  // 原始坐标以 x=301.3 为镜像轴、包围盒约 x 262..341 / y 716..784；
  // 这里整体缩到 0.5 倍并移到中部空档（中心 232, 652）。
  // 原机吉祥物下方还有三个手绘落款笔画，缩到这个尺寸后与手掌糊成一团，这里略去。
  function buildMascot() {
    var o = ['<g id="e23Mascot" transform="translate(81.35 277.1) scale(0.5)">'];
    var bg = '#BEBEB3';
    // 两只张开的手（手掌 + 四指）
    function hand(sx) {
      // sx = 1 左手，-1 右手；以 x=301.3 为镜像轴
      var out = [];
      var fingers = [[13.2, 749.0, 3.1, 24], [19.6, 745.6, 3.2, 26], [26.2, 745.4, 3.2, 26], [32.8, 749.4, 3.0, 24]];
      for (var i = 0; i < fingers.length; i++) {
        var fx = 301.3 + sx * fingers[i][0];
        out.push('<rect x="' + (fx - fingers[i][2]).toFixed(2) + '" y="' + fingers[i][1] + '" width="' + (fingers[i][2] * 2).toFixed(2) + '" height="' + fingers[i][3] + '" rx="' + fingers[i][2].toFixed(2) + '" fill="' + RED + '"/>');
      }
      out.push('<path d="M ' + (301.3 + sx * 10).toFixed(1) + ' 764 L ' + (301.3 + sx * 12).toFixed(1) + ' 758 L ' + (301.3 + sx * 38.5).toFixed(1) + ' 758 L ' + (301.3 + sx * 39.5).toFixed(1) + ' 771 Q ' + (301.3 + sx * 37).toFixed(1) + ' 784 ' + (301.3 + sx * 26).toFixed(1) + ' 784 L ' + (301.3 + sx * 20).toFixed(1) + ' 784 Q ' + (301.3 + sx * 12).toFixed(1) + ' 782 ' + (301.3 + sx * 10).toFixed(1) + ' 774 Z" fill="' + RED + '"/>');
      return out.join('');
    }
    o.push(hand(1));
    o.push(hand(-1));
    // 圆脸
    o.push('<ellipse cx="301.4" cy="741.8" rx="27.4" ry="26.2" fill="' + RED + '"/>');
    // 眼睛
    o.push('<circle cx="293.2" cy="730.4" r="2.5" fill="' + bg + '"/>');
    o.push('<circle cx="309.4" cy="730.4" r="2.5" fill="' + bg + '"/>');
    // 大笑嘴
    o.push('<path d="M 285.6 740.6 Q 301.5 770.5 317.4 740.6" fill="none" stroke="' + bg + '" stroke-width="2.8" stroke-linecap="round"/>');
    o.push('</g>');
    return o.join('');
  }

  // ---- 丝印文字与标志 ----
  function buildSilk() {
    var o = ['<g id="e23Silk">'];
    // 顶部品牌字 super（粗斜体衬线），居中
    o.push(silk(190, 18, 'super', 16, 48, { fill: DECOR, weight: 900, style: 'italic', anchor: 'middle' }).replace(FONT_SILK, FONT_LOGO));
    // 三个小键标签
    o.push(silk(120, 540.3, 'START / PAUSE', 10.3, 68.0, { anchor: 'middle' }));
    o.push(silk(190, 540.3, 'ON/OFF', 10.3, 40.6, { anchor: 'middle' }));
    o.push(silk(260, 540.3, 'MUTE', 10.3, 25.6, { anchor: 'middle' }));
    // 方向键标签：上行 / 线 / 下行
    o.push(btnLabel(292, 344, 621.9, [318, 612.2, 'ROTATE', 38.0], [318, 624.9, 'DIRECTION', 51.8]));
    o.push(btnLabel(51, 87, 611.6, [69, 601.9, 'LEFT', 23.7], [69, 615.2, 'LEVEL', 31.1]));
    o.push(btnLabel(136, 172, 611.6, [154, 601.9, 'RIGHT', 30.3], [154, 615.2, 'SPEED', 32.5]));
    o.push(btnLabel(95, 128, 649.6, [111.5, 639.9, 'DOWN', 30.5], [111.5, 653.2, 'MODE', 27.5]));
    // 大标题 BRICK / GAME（中部横排，压缩到按键之间的空档）
    o.push('<text x="232" y="576" text-anchor="middle" font-family="' + FONT_ROUND + '" font-weight="700" font-size="24" letter-spacing="1" textLength="60" lengthAdjust="spacingAndGlyphs" fill="' + INK + '">BRICK</text>');
    o.push('<text x="232" y="601" text-anchor="middle" font-family="' + FONT_ROUND + '" font-weight="700" font-size="24" letter-spacing="1" textLength="66" lengthAdjust="spacingAndGlyphs" fill="' + INK + '">GAME</text>');
    o.push('<text x="232" y="620" text-anchor="middle" font-family="' + FONT_ROUND + '" font-weight="700" font-size="13" letter-spacing="1.5" fill="' + INK + '">96 IN 1</text>');
    // 底部机型行：黄线 E-23 PLUS MARK II 黄线
    o.push('<line x1="80" y1="698" x2="120" y2="698" stroke="' + YELLOW + '" stroke-width="7"/>');
    o.push('<line x1="259" y1="698" x2="299" y2="698" stroke="' + YELLOW + '" stroke-width="7"/>');
    o.push(silk(126, 705, 'E-23', 19.0, 42.0, { weight: 600 }));
    o.push(silk(172, 703, 'PLUS', 12.0, 31.0, { weight: 700 }));
    o.push(silk(207, 703, 'MARK', 12.0, 35.0, { weight: 700 }));
    o.push(silk(246, 703, 'II', 12.0, 7.0, { weight: 700 }));
    o.push('</g>');
    return o.join('');
  }

  var STYLE_ID = 'e23-shell-style';
  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '.e23-btn{cursor:pointer;touch-action:none;-webkit-tap-highlight-color:transparent;outline:none}',
      '.e23-btn .e23-cap{transform-box:fill-box;transform-origin:50% 50%;transition:transform 70ms ease-out}',
      '.e23-btn .e23-cap circle,.e23-btn .e23-cap ellipse{transition:opacity 70ms ease-out}',
      '.e23-btn.is-down .e23-cap{transform:translateY(2px) scale(0.93)}',
      '.e23-btn.is-down .e23-cap-shade{fill-opacity:0.26}',
      '.e23-btn.is-down .e23-cap ellipse{opacity:0.45}',
      '.e23-device text{pointer-events:none}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function build(rootEl) {
    injectStyle();
    var root = document.createElement('div');
    root.className = 'e23-device';
    root.style.width = W + 'px';
    root.style.height = H + 'px';
    var svg = [
      '<svg class="e23-body" viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="E-23 PLUS MARK II 96 in 1 掌机">',
      buildDefs(),
      buildHousing(),
      buildDecor(),
      buildScreen(),
      buildSilk(),
      buildMascot(),
      buildButtons(),
      '</svg>'
    ].join('');
    root.innerHTML = svg;
    // LCD 玻璃宿主（覆盖在 SVG 的玻璃底上）
    var lcdHost = document.createElement('div');
    lcdHost.className = 'e23-lcdframe';
    lcdHost.style.left = LCD.x + 'px';
    lcdHost.style.top = LCD.y + 'px';
    lcdHost.style.width = LCD.w + 'px';
    lcdHost.style.height = LCD.h + 'px';
    lcdHost.style.borderRadius = LCD.rx + 'px';
    root.appendChild(lcdHost);
    // 按钮元素表
    var buttons = {};
    for (var i = 0; i < BTN_GEOM.length; i++) {
      var nm = BTN_GEOM[i].name;
      buttons[nm] = root.querySelector('.e23-btn[data-btn="' + nm + '"]');
    }
    rootEl.appendChild(root);
    return { root: root, lcdHost: lcdHost, buttons: buttons };
  }

  E23.Shell = { build: build, size: { w: W, h: H }, lcd: LCD };
})(window);
