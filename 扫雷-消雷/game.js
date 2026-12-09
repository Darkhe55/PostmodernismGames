/*
 * 扫雷 · 消雷
 * 经典 Windows XP 扫雷的界面、布局、难度与操作。
 * 唯一区别：点中地雷不会爆炸 —— 地雷直接消失变成空地，
 * 并立即刷新周围格子的数字与左上角的地雷总数。
 * 胜利条件：已揭开格子数 + 剩余地雷数 >= 格子总数。
 */
(function () {
  'use strict';

  var CELL = 16;
  var STORE = 'minesweeper-xiaolei-v1';

  /* ------------------------------------------------------------------ *
   * 难度
   * ------------------------------------------------------------------ */
  var DIFFS = {
    beginner:     { label: '初级', rows: 9,  cols: 9,  mines: 10 },
    intermediate: { label: '中级', rows: 16, cols: 16, mines: 40 },
    expert:       { label: '高级', rows: 16, cols: 30, mines: 99 }
  };
  var CUSTOM = { rows: 9, cols: 9, mines: 10 };
  var BEST_KEYS = ['beginner', 'intermediate', 'expert'];

  /* ------------------------------------------------------------------ *
   * 调色板（画布与 CSS 变量共用同一套语义）
   * ------------------------------------------------------------------ */
  var PALETTES = {
    color: {
      bg: '#C0C0C0', light: '#FFFFFF', dark: '#808080',
      mine: '#000000', mineHi: '#FFFFFF',
      flag: '#FF0000', pole: '#000000', q: '#000000',
      nums: ['', '#0000FF', '#008000', '#FF0000', '#000080',
             '#800000', '#008080', '#000000', '#808080'],
      face: '#FFFF00', faceLine: '#000000',
      led: '#FF0000', ledOff: '#4A0000'
    },
    mono: {
      bg: '#FFFFFF', light: '#FFFFFF', dark: '#000000',
      mine: '#000000', mineHi: '#FFFFFF',
      flag: '#000000', pole: '#000000', q: '#000000',
      nums: ['', '#000000', '#000000', '#000000', '#000000',
             '#000000', '#000000', '#000000', '#000000'],
      face: '#FFFFFF', faceLine: '#000000',
      led: '#000000', ledOff: '#D8D8D8'
    }
  };

  /* ------------------------------------------------------------------ *
   * 16×16 像素精灵（'.' 透明）
   * ------------------------------------------------------------------ */
  var SPR = {
    mine: [
      '................',
      '.......##.......',
      '.......##.......',
      '...#...##...#...',
      '.....######.....',
      '....##oo####....',
      '...##oo######...',
      '.##############.',
      '.##############.',
      '...##########...',
      '....########....',
      '.....######.....',
      '....#..##..#....',
      '...#...##...#...',
      '.......##.......',
      '.......##.......'
    ],
    flag: [
      '................',
      '................',
      '........#.......',
      '........#r......',
      '........#rr.....',
      '........#rrr....',
      '........#rrrr...',
      '........#rrrrr..',
      '........#rrrr...',
      '........#rrr....',
      '........#rr.....',
      '........#r......',
      '........#.......',
      '........#.......',
      '.....#######....',
      '.....#######....'
    ],
    q: [
      '................',
      '................',
      '.....######.....',
      '....########....',
      '....##....##....',
      '....##....##....',
      '..........##....',
      '.........##.....',
      '........##......',
      '........##......',
      '................',
      '........##......',
      '........##......',
      '................',
      '................',
      '................'
    ]
  };

  /* ------------------------------------------------------------------ *
   * 七段数码管
   * ------------------------------------------------------------------ */
  var SEG = {
    a: [2, 1, 8, 2], b: [10, 3, 2, 7], c: [10, 12, 2, 8],
    d: [2, 20, 8, 2], e: [1, 12, 2, 8], f: [1, 3, 2, 7], g: [2, 10, 8, 2]
  };
  var SEG_ORDER = 'abcdefg';
  var DIGITS = {
    '0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc',
    '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg',
    '-': 'g'
  };

  /* ------------------------------------------------------------------ *
   * DOM
   * ------------------------------------------------------------------ */
  function $(id) { return document.getElementById(id); }
  var win = $('win'), menubar = $('menubar'), panel = $('panel'), field = $('field');
  var board = $('board'), bctx = board.getContext('2d');
  var mcCv = $('mineCount'), mcCtx = mcCv.getContext('2d');
  var tmCv = $('timer'), tmCtx = tmCv.getContext('2d');
  var faceBtn = $('faceBtn'), faceCv = $('faceCanvas'), fctx = faceCv.getContext('2d');
  var tbIcon = $('tbIcon');
  var dlgLayer = $('dialogLayer');

  /* ------------------------------------------------------------------ *
   * 状态
   * ------------------------------------------------------------------ */
  var S = {
    diff: 'beginner', rows: 9, cols: 9, mines: 10,
    mine: [], count: [], st: [],      /* st: 0 未揭开 / 1 已揭开 / 2 旗 / 3 问号 */
    minesLeft: 0, flags: 0, revealed: 0,
    placed: false, started: false, won: false,
    time: 0, timerId: 0, gid: 0,
    marks: true, color: true, sound: true,
    face: 'smile', scale: 1
  };
  var P = { pal: PALETTES.color, spr: {} };
  var M = {
    downL: false, downR: false, both: false,
    anchor: -1, cur: -1, wasRevealed: false
  };
  var FX = [];
  var fxRaf = 0;

  /* ------------------------------------------------------------------ *
   * 持久化
   * ------------------------------------------------------------------ */
  var store = {};
  function loadStore() {
    try { store = JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { store = {}; }
    if (typeof store !== 'object' || !store) store = {};
    if (typeof store.marks !== 'boolean') store.marks = true;
    if (typeof store.color !== 'boolean') store.color = true;
    if (typeof store.sound !== 'boolean') store.sound = true;
    if (!store.best || typeof store.best !== 'object') store.best = {};
    BEST_KEYS.forEach(function (k) {
      var b = store.best[k];
      if (!b || typeof b !== 'object' || typeof b.time !== 'number') {
        store.best[k] = { time: 999, name: '匿名' };
      }
      if (typeof store.best[k].name !== 'string' || !store.best[k].name) {
        store.best[k].name = '匿名';
      }
    });
  }
  function saveStore() {
    try { localStorage.setItem(STORE, JSON.stringify(store)); } catch (e) { /* file:// 可能禁用 */ }
  }

  /* ------------------------------------------------------------------ *
   * 小工具
   * ------------------------------------------------------------------ */
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function pad(n, w) { var s = String(n); while (s.length < w) s = '0' + s; return s; }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  /* ------------------------------------------------------------------ *
   * 音效（WebAudio 合成）
   * ------------------------------------------------------------------ */
  var AC = null;
  function ensureAudio() {
    if (AC) {
      if (AC.state === 'suspended' && AC.resume) { try { AC.resume(); } catch (e) { /* 忽略 */ } }
      return;
    }
    var Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return;
    try { AC = new Ctor(); } catch (e) { AC = null; }
  }
  function tone(type, f0, f1, dur, vol, delay) {
    if (!AC || !S.sound) return;
    var t0 = AC.currentTime + (delay || 0);
    var o = AC.createOscillator(), g = AC.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(AC.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }
  function sfx(name) {
    if (!S.sound) return;
    if (name === 'reveal') tone('square', 1400, 900, 0.05, 0.06);
    else if (name === 'flag') tone('square', 700, 1050, 0.06, 0.07);
    else if (name === 'unflag') tone('square', 1050, 700, 0.06, 0.07);
    else if (name === 'mine') {
      tone('sawtooth', 520, 55, 0.32, 0.12);
      tone('square', 260, 40, 0.32, 0.08);
    } else if (name === 'win') {
      [523, 659, 784, 1047].forEach(function (f, i) {
        tone('square', f, f, 0.14, 0.08, i * 0.11);
      });
    } else if (name === 'menu') tone('square', 1000, 1000, 0.025, 0.05);
  }

  /* ------------------------------------------------------------------ *
   * 精灵与调色板
   * ------------------------------------------------------------------ */
  function buildSprite(rows, map) {
    var cv = document.createElement('canvas');
    cv.width = CELL; cv.height = CELL;
    var g = cv.getContext('2d');
    for (var y = 0; y < CELL; y++) {
      var line = rows[y];
      for (var x = 0; x < CELL; x++) {
        var ch = line.charAt(x);
        if (ch === '.' || ch === '') continue;
        g.fillStyle = map[ch];
        g.fillRect(x, y, 1, 1);
      }
    }
    return cv;
  }
  function applyPalette() {
    document.body.className = S.color ? '' : 'mono';
    P.pal = S.color ? PALETTES.color : PALETTES.mono;
    P.spr = {
      mine: buildSprite(SPR.mine, { '#': P.pal.mine, 'o': P.pal.mineHi }),
      flag: buildSprite(SPR.flag, { '#': P.pal.pole, 'r': P.pal.flag }),
      q: buildSprite(SPR.q, { '#': P.pal.q })
    };
    if (tbIcon) {
      var g = tbIcon.getContext('2d');
      g.fillStyle = P.pal.bg;
      g.fillRect(0, 0, CELL, CELL);
      g.drawImage(P.spr.mine, 0, 0);
    }
  }

  /* ------------------------------------------------------------------ *
   * 棋盘几何
   * ------------------------------------------------------------------ */
  function layout() {
    var w = S.cols * CELL, h = S.rows * CELL;
    board.width = w;
    board.height = h;
    board.style.width = w + 'px';
    board.style.height = h + 'px';
    panel.style.width = (w + 6) + 'px';
    field.style.width = (w + 6) + 'px';
    applyScale();
  }
  function applyScale() {
    var w = win.offsetWidth, h = win.offsetHeight;
    if (!w || !h) return;
    var aw = window.innerWidth - 24, ah = window.innerHeight - 24;
    var n = Math.floor(Math.min(aw / w, ah / h));
    n = clamp(n, 1, 4);
    S.scale = n;
    win.style.transform = n > 1 ? 'scale(' + n + ')' : '';
  }
  function cellAt(e) {
    var r = board.getBoundingClientRect();
    if (!r.width) return -1;
    var k = r.width / (S.cols * CELL);
    var x = (e.clientX - r.left) / k, y = (e.clientY - r.top) / k;
    if (x < 0 || y < 0) return -1;
    var c = Math.floor(x / CELL), rr = Math.floor(y / CELL);
    if (c >= S.cols || rr >= S.rows) return -1;
    return rr * S.cols + c;
  }
  function forNeighbors(i, fn) {
    var r = (i / S.cols) | 0, c = i % S.cols;
    for (var dr = -1; dr <= 1; dr++) {
      var nr = r + dr;
      if (nr < 0 || nr >= S.rows) continue;
      for (var dc = -1; dc <= 1; dc++) {
        var nc = c + dc;
        if (nc < 0 || nc >= S.cols) continue;
        if (dr === 0 && dc === 0) continue;
        fn(nr * S.cols + nc);
      }
    }
  }
  function isNeighbor(a, b) {
    var dr = ((a / S.cols) | 0) - ((b / S.cols) | 0);
    var dc = (a % S.cols) - (b % S.cols);
    return dr >= -1 && dr <= 1 && dc >= -1 && dc <= 1 && !(dr === 0 && dc === 0);
  }

  /* ------------------------------------------------------------------ *
   * 绘制
   * ------------------------------------------------------------------ */
  function drawCell(g, x, y, i) {
    var pal = P.pal, s = S.st[i];
    g.fillStyle = pal.bg;
    g.fillRect(x, y, CELL, CELL);
    if (s === 1) {
      g.fillStyle = pal.dark;
      g.fillRect(x, y, CELL, 1);
      g.fillRect(x, y, 1, CELL);
      var n = S.count[i];
      if (n > 0) {
        g.fillStyle = pal.nums[n] || pal.nums[8];
        g.font = 'bold 15px Arial, Helvetica, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(String(n), x + 8, y + 9);
      }
      return;
    }
    var pressed = false;
    if (s === 0 || s === 3) {
      if (M.both) pressed = (M.cur >= 0 && (M.cur === i || isNeighbor(M.cur, i)));
      else pressed = (M.cur === i);
    }
    if (pressed) {
      g.fillStyle = pal.dark;
      g.fillRect(x, y, CELL, 1);
      g.fillRect(x, y, 1, CELL);
      return;
    }
    g.fillStyle = pal.light;
    g.fillRect(x, y, CELL - 2, 2);
    g.fillRect(x, y, 2, CELL - 2);
    g.fillStyle = pal.dark;
    g.fillRect(x, y + CELL - 2, CELL, 2);
    g.fillRect(x + CELL - 2, y, 2, CELL);
    if (s === 2) g.drawImage(P.spr.flag, x, y);
    else if (s === 3) g.drawImage(P.spr.q, x, y);
  }
  function drawBoard() {
    var g = bctx, i;
    g.fillStyle = P.pal.bg;
    g.fillRect(0, 0, board.width, board.height);
    for (i = 0; i < S.st.length; i++) {
      drawCell(g, (i % S.cols) * CELL, ((i / S.cols) | 0) * CELL, i);
    }
    if (FX.length) {
      for (var k = 0; k < FX.length; k++) {
        var f = FX[k];
        var a = 1 - f.t / 13;
        if (a <= 0) continue;
        g.globalAlpha = a;
        g.drawImage(P.spr.mine, (f.i % S.cols) * CELL, ((f.i / S.cols) | 0) * CELL);
        g.globalAlpha = 1;
      }
    }
  }
  function drawLed(g, value) {
    var pal = P.pal, str, i, k;
    g.fillStyle = '#000000';
    g.fillRect(0, 0, 39, 23);
    if (value < 0) str = '-' + pad(Math.min(99, -value), 2);
    else str = pad(Math.min(999, value), 3);
    for (i = 0; i < 3; i++) {
      var on = DIGITS[str.charAt(i)] || '';
      var ox = i * 13 + 1;
      for (k = 0; k < 7; k++) {
        var name = SEG_ORDER.charAt(k);
        var r = SEG[name];
        g.fillStyle = on.indexOf(name) >= 0 ? pal.led : pal.ledOff;
        g.fillRect(ox + r[0], 1 + r[1], r[2], r[3]);
      }
    }
  }
  function drawFace() {
    var g = fctx, pal = P.pal;
    g.clearRect(0, 0, 22, 22);
    g.fillStyle = pal.face;
    g.beginPath();
    g.arc(11, 11, 9, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 1;
    g.strokeStyle = pal.faceLine;
    g.beginPath();
    g.arc(11, 11, 9.5, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = pal.faceLine;
    if (S.face === 'win') {
      g.fillRect(5, 7, 5, 3);
      g.fillRect(12, 7, 5, 3);
      g.fillRect(10, 8, 2, 1);
      g.beginPath();
      g.arc(11, 12, 6, 0.15 * Math.PI, 0.85 * Math.PI);
      g.stroke();
      return;
    }
    if (S.face === 'wow') {
      g.fillRect(6, 6, 2, 3);
      g.fillRect(14, 6, 2, 3);
      g.beginPath();
      g.arc(11, 15, 2.5, 0, Math.PI * 2);
      g.stroke();
      return;
    }
    g.fillRect(7, 7, 2, 2);
    g.fillRect(13, 7, 2, 2);
    g.beginPath();
    g.arc(11, 12, 6, 0.15 * Math.PI, 0.85 * Math.PI);
    g.stroke();
  }
  function render() {
    drawBoard();
    drawLed(mcCtx, S.minesLeft - S.flags);
    drawLed(tmCtx, S.time);
    drawFace();
  }

  /* ------------------------------------------------------------------ *
   * 消雷淡出动画
   * ------------------------------------------------------------------ */
  function fxStep() {
    fxRaf = 0;
    for (var k = 0; k < FX.length; k++) FX[k].t++;
    FX = FX.filter(function (f) { return f.t <= 12; });
    render();
    if (FX.length) fxRaf = requestAnimationFrame(fxStep);
  }
  function addFx(i) {
    FX.push({ i: i, t: 0 });
    if (!fxRaf) fxRaf = requestAnimationFrame(fxStep);
  }

  /* ------------------------------------------------------------------ *
   * 游戏逻辑
   * ------------------------------------------------------------------ */
  function placeMines(safe) {
    var n = S.rows * S.cols, idx = [], i;
    for (i = 0; i < n; i++) if (i !== safe) idx.push(i);
    for (i = idx.length - 1; i > 0; i--) {
      var j = (Math.random() * (i + 1)) | 0;
      var t = idx[i]; idx[i] = idx[j]; idx[j] = t;
    }
    for (i = 0; i < S.mines && i < idx.length; i++) S.mine[idx[i]] = true;
    /* 地雷格也要算邻居数：它被消除后会变成普通格子 */
    for (i = 0; i < n; i++) {
      var c = 0;
      forNeighbors(i, function (k) { if (S.mine[k]) c++; });
      S.count[i] = c;
    }
    S.placed = true;
  }
  function revealCell(i) {
    S.st[i] = 1;
    S.revealed++;
  }
  function defuse(i) {
    S.mine[i] = false;
    S.minesLeft--;
    S.st[i] = 1;
    S.revealed++;
    forNeighbors(i, function (k) { S.count[k]--; });
    addFx(i);
    sfx('mine');
  }
  /* 所有「已揭开且数字为 0」的格子把周围非雷未揭开格全部展开；连锁不会消雷 */
  function settle() {
    var changed = true, guard = 0;
    while (changed && guard++ < 2000) {
      changed = false;
      for (var i = 0; i < S.st.length; i++) {
        if (S.st[i] !== 1 || S.count[i] !== 0) continue;
        forNeighbors(i, function (k) {
          if ((S.st[k] === 0 || S.st[k] === 3) && !S.mine[k]) {
            S.st[k] = 1;
            S.revealed++;
            changed = true;
          }
        });
      }
    }
  }
  function checkWin() {
    if (S.won) return;
    if (S.revealed + S.minesLeft < S.rows * S.cols) return;
    S.won = true;
    stopTimer();
    S.face = 'win';
    for (var i = 0; i < S.st.length; i++) {
      if (S.mine[i] && S.st[i] !== 2) { S.st[i] = 2; S.flags++; }
    }
    sfx('win');
    render();
    var gid = S.gid, diff = S.diff, tm = S.time;
    setTimeout(function () { if (S.gid === gid && S.won) afterWin(diff, tm); }, 350);
  }
  function clickCell(i) {
    if (S.won) return;
    if (S.st[i] === 1 || S.st[i] === 2) return;
    if (!S.placed) placeMines(i);
    if (!S.started) startTimer();
    if (S.mine[i]) defuse(i);
    else { revealCell(i); sfx('reveal'); }
    settle();
    checkWin();
    render();
  }
  function chord(i) {
    if (S.won || S.st[i] !== 1 || S.count[i] <= 0) return;
    var f = 0;
    forNeighbors(i, function (k) { if (S.st[k] === 2) f++; });
    if (f !== S.count[i]) return;
    var hit = false, boom = false;
    forNeighbors(i, function (k) {
      if (S.st[k] === 0 || S.st[k] === 3) {
        hit = true;
        if (S.mine[k]) { defuse(k); boom = true; }
        else revealCell(k);
      }
    });
    if (!hit) return;
    if (!boom) sfx('reveal');
    settle();
    checkWin();
    render();
  }
  function flagCycle(i) {
    if (S.won) return;
    var s = S.st[i];
    if (s === 1) return;
    if (s === 0) {
      S.st[i] = 2; S.flags++; sfx('flag');
    } else if (s === 2) {
      S.flags--;
      S.st[i] = S.marks ? 3 : 0;
      sfx('unflag');
    } else {
      S.st[i] = 0;
      sfx('unflag');
    }
    render();
  }
  function clearQuestions() {
    for (var i = 0; i < S.st.length; i++) if (S.st[i] === 3) S.st[i] = 0;
  }

  /* ------------------------------------------------------------------ *
   * 计时
   * ------------------------------------------------------------------ */
  function startTimer() {
    S.started = true;
    S.time = 0;
    stopTimer();
    S.timerId = setInterval(function () {
      if (S.time < 999) S.time++;
      drawLed(tmCtx, S.time);
    }, 1000);
  }
  function stopTimer() {
    if (S.timerId) { clearInterval(S.timerId); S.timerId = 0; }
  }

  /* ------------------------------------------------------------------ *
   * 开局 / 难度
   * ------------------------------------------------------------------ */
  function newGame() {
    stopTimer();
    var n = S.rows * S.cols, i;
    S.mine = []; S.count = []; S.st = [];
    for (i = 0; i < n; i++) { S.mine[i] = false; S.count[i] = 0; S.st[i] = 0; }
    S.minesLeft = S.mines;
    S.flags = 0;
    S.revealed = 0;
    S.placed = false;
    S.started = false;
    S.won = false;
    S.time = 0;
    S.face = 'smile';
    S.gid++;
    FX = [];
    M.downL = M.downR = M.both = false;
    M.anchor = M.cur = -1;
    layout();
    render();
  }
  function setDiff(key) {
    S.diff = key;
    var d = key === 'custom' ? CUSTOM : DIFFS[key];
    S.rows = d.rows; S.cols = d.cols; S.mines = d.mines;
    syncMenu();
    newGame();
  }

  /* ------------------------------------------------------------------ *
   * 菜单
   * ------------------------------------------------------------------ */
  var MENUS = [
    { key: 'game', label: '游戏(G)', items: [
      { id: 'new', label: '开局(N)', acc: 'F2' },
      { sep: true },
      { id: 'beginner', label: '初级(B)', radio: true },
      { id: 'intermediate', label: '中级(I)', radio: true },
      { id: 'expert', label: '高级(E)', radio: true },
      { id: 'custom', label: '自定义(C)...', radio: true },
      { sep: true },
      { id: 'marks', label: '标记(?)(M)', check: true },
      { id: 'color', label: '颜色(L)', check: true },
      { id: 'sound', label: '声音(S)', check: true },
      { sep: true },
      { id: 'best', label: '扫雷英雄榜(T)...' },
      { sep: true },
      { id: 'exit', label: '退出(X)' }
    ] },
    { key: 'help', label: '帮助(H)', items: [
      { id: 'help', label: '帮助主题(H)', acc: 'F1' },
      { sep: true },
      { id: 'about', label: '关于扫雷(A)...' }
    ] }
  ];
  var openMenu = null;

  function mnLabel(text) {
    return text.replace(/\(([A-Za-z])\)$/, '(<u>$1</u>)');
  }
  function buildMenus() {
    menubar.innerHTML = '';
    MENUS.forEach(function (m) {
      var wrap = document.createElement('div');
      wrap.className = 'menu';
      var lab = document.createElement('div');
      lab.className = 'menu-label';
      lab.innerHTML = mnLabel(m.label);
      wrap.appendChild(lab);
      var sub = document.createElement('div');
      sub.className = 'submenu';
      m.items.forEach(function (it) {
        if (it.sep) {
          var sp = document.createElement('div');
          sp.className = 'sep';
          sub.appendChild(sp);
          return;
        }
        var d = document.createElement('div');
        d.className = 'item';
        d.setAttribute('data-id', it.id);
        d.innerHTML = mnLabel(it.label) +
          (it.acc ? '<span class="acc">' + esc(it.acc) + '</span>' : '');
        sub.appendChild(d);
        it.el = d;
      });
      wrap.appendChild(sub);
      menubar.appendChild(wrap);
      m.el = wrap; m.lab = lab; m.sub = sub;
    });
  }
  function syncMenu() {
    MENUS.forEach(function (m) {
      m.items.forEach(function (it) {
        if (!it.el) return;
        var old = it.el.querySelector('.check');
        if (old) old.parentNode.removeChild(old);
        var oldR = it.el.querySelector('.radio');
        if (oldR) oldR.parentNode.removeChild(oldR);
        if (it.check && S[it.id]) {
          var s = document.createElement('span');
          s.className = 'check';
          it.el.insertBefore(s, it.el.firstChild);
        } else if (it.radio && S.diff === it.id) {
          var r = document.createElement('span');
          r.className = 'radio';
          it.el.insertBefore(r, it.el.firstChild);
        }
      });
    });
  }
  function menuOfLabel(lab) {
    for (var i = 0; i < MENUS.length; i++) if (MENUS[i].lab === lab) return MENUS[i];
    return null;
  }
  function openM(m) {
    if (openMenu && openMenu !== m) openMenu.el.classList.remove('open');
    openMenu = m;
    if (m) { m.el.classList.add('open'); sfx('menu'); }
  }
  function closeMenus() {
    if (openMenu) { openMenu.el.classList.remove('open'); openMenu = null; }
  }
  function doAction(id) {
    switch (id) {
      case 'new': newGame(); break;
      case 'beginner':
      case 'intermediate':
      case 'expert': setDiff(id); break;
      case 'custom': openCustom(); break;
      case 'marks':
        S.marks = !S.marks; store.marks = S.marks; saveStore();
        if (!S.marks) clearQuestions();
        syncMenu(); render();
        break;
      case 'color':
        S.color = !S.color; store.color = S.color; saveStore();
        applyPalette(); syncMenu(); render();
        break;
      case 'sound':
        S.sound = !S.sound; store.sound = S.sound; saveStore();
        syncMenu();
        break;
      case 'best': openBest(); break;
      case 'exit': tryExit(); break;
      case 'help': openHelp(); break;
      case 'about': openAbout(); break;
    }
  }

  /* ------------------------------------------------------------------ *
   * 对话框
   * ------------------------------------------------------------------ */
  var dlgOpen = false;
  function openDialog(title, bodyHtml, buttons) {
    dlgLayer.innerHTML = '';
    var d = document.createElement('div');
    d.className = 'dlg';
    var t = document.createElement('div');
    t.className = 'dlg-title';
    var tt = document.createElement('span');
    tt.textContent = title;
    var x = document.createElement('span');
    x.className = 'x';
    x.textContent = '×';
    x.addEventListener('click', function () { closeDialog(); });
    t.appendChild(tt);
    t.appendChild(x);
    d.appendChild(t);
    var b = document.createElement('div');
    b.className = 'dlg-body';
    b.innerHTML = bodyHtml;
    d.appendChild(b);
    var row = document.createElement('div');
    row.className = 'dlg-btns';
    buttons.forEach(function (bt) {
      var el = document.createElement('button');
      el.className = 'btn' + (bt.primary ? ' primary' : '');
      el.textContent = bt.label;
      el.addEventListener('click', function () {
        var keep = bt.on ? bt.on() : false;
        if (keep !== true) closeDialog();
      });
      row.appendChild(el);
    });
    b.appendChild(row);
    dlgLayer.appendChild(d);
    dlgLayer.classList.add('on');
    dlgOpen = true;
    var first = d.querySelector('input');
    if (first) { try { first.focus(); first.select(); } catch (e) { /* 忽略 */ } }
    return d;
  }
  function closeDialog() {
    dlgLayer.classList.remove('on');
    dlgLayer.innerHTML = '';
    dlgOpen = false;
  }
  function dlgVal(id) {
    var el = $(id);
    return el ? el.value : '';
  }

  function openCustom() {
    var html =
      '<div class="dlg-row"><label>高度(H):</label>' +
      '<input id="cdRows" type="text" value="' + CUSTOM.rows + '"></div>' +
      '<div class="dlg-row"><label>宽度(W):</label>' +
      '<input id="cdCols" type="text" value="' + CUSTOM.cols + '"></div>' +
      '<div class="dlg-row"><label>雷数(M):</label>' +
      '<input id="cdMines" type="text" value="' + CUSTOM.mines + '"></div>';
    openDialog('自定义雷区', html, [
      { label: '确定', primary: true, on: function () {
          var r = clamp(parseInt(dlgVal('cdRows'), 10) || 9, 9, 24);
          var c = clamp(parseInt(dlgVal('cdCols'), 10) || 9, 9, 30);
          var maxM = (r - 1) * (c - 1);
          var m = clamp(parseInt(dlgVal('cdMines'), 10) || 10, 10, maxM);
          CUSTOM.rows = r; CUSTOM.cols = c; CUSTOM.mines = m;
          setDiff('custom');
      } },
      { label: '取消' }
    ]);
  }

  function openBest() {
    var html = '<div class="hero-row"><span></span><span>时间</span><span>名字</span></div>';
    BEST_KEYS.forEach(function (k) {
      var b = store.best[k];
      html += '<div class="hero-row"><span>' + DIFFS[k].label + '</span>' +
              '<span>' + b.time + ' 秒</span><span>' + esc(b.name) + '</span></div>';
    });
    openDialog('扫雷英雄榜', html, [
      { label: '重新计分(R)', on: function () {
          BEST_KEYS.forEach(function (k) { store.best[k] = { time: 999, name: '匿名' }; });
          saveStore();
          openBest();
          return true;
      } },
      { label: '确定', primary: true }
    ]);
  }

  function afterWin(diff, tm) {
    if (diff === 'custom' || !store.best[diff]) return;
    if (tm >= store.best[diff].time) return;
    var html = '<div class="dlg-text">已破纪录！请留名：</div>' +
      '<div class="dlg-row"><label></label>' +
      '<input id="recName" type="text" maxlength="20" value="' + esc(store.best[diff].name) + '"></div>';
    openDialog('扫雷英雄榜', html, [
      { label: '确定', primary: true, on: function () {
          var nm = (dlgVal('recName') || '').replace(/^\s+|\s+$/g, '') || '匿名';
          store.best[diff] = { time: tm, name: nm };
          saveStore();
      } }
    ]);
  }

  function openHelp() {
    var html = '<div class="dlg-text">' +
      '目标：揭开所有不是地雷的格子。\n\n' +
      '操作\n' +
      '· 单击左键：揭开格子。\n' +
      '· 单击右键：插旗 / 标记(?) / 取消。\n' +
      '· 左右键同按，或双击已揭开的数字：\n' +
      '  当周围旗数等于该数字时，揭开其余邻格。\n' +
      '· 单击笑脸或按 F2：重新开局。\n\n' +
      '与经典扫雷唯一的不同\n' +
      '点中地雷不会爆炸，地雷会直接消失变成空地，\n' +
      '周围格子的数字与左上角的地雷总数立即刷新。\n' +
      '当「已揭开格子数 + 剩余地雷数」不小于格子总数时获胜。\n\n' +
      '提示：第一次点击一定不是地雷。' +
      '</div>';
    openDialog('帮助主题', html, [{ label: '确定', primary: true }]);
  }
  function openAbout() {
    var html = '<div class="dlg-text">' +
      '扫雷 · 消雷\n\n' +
      '经典 Windows XP 扫雷的界面、布局、难度与操作，\n' +
      '唯一区别是点中地雷即把它消除。' +
      '</div>';
    openDialog('关于扫雷', html, [{ label: '确定', primary: true }]);
  }
  function notice(text) {
    openDialog('扫雷', '<div class="dlg-text">' + esc(text) + '</div>',
      [{ label: '确定', primary: true }]);
  }
  function tryExit() {
    try { window.close(); } catch (e) { /* 忽略 */ }
    setTimeout(function () {
      if (!window.closed) notice('浏览器不允许脚本关闭标签页，\n请手动关闭本页面。');
    }, 150);
  }

  /* ------------------------------------------------------------------ *
   * 事件
   * ------------------------------------------------------------------ */
  function bindBoard() {
    board.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    board.addEventListener('mousedown', function (e) {
      ensureAudio();
      e.preventDefault();
      if (S.won) return;
      var c = cellAt(e);
      if (e.button === 0) {
        M.downL = true;
        M.wasRevealed = (c >= 0 && S.st[c] === 1);
      } else if (e.button === 2) {
        M.downR = true;
      } else if (e.button === 1) {
        M.downL = true; M.downR = true;
      } else {
        return;
      }
      if (M.downL && M.downR) {
        M.both = true;
        M.anchor = c;
        M.cur = c;
        S.face = 'wow';
      } else if (e.button === 0) {
        M.both = false;
        M.anchor = c;
        M.cur = c;
        S.face = 'wow';
      } else {
        if (c >= 0) flagCycle(c);
      }
      render();
    });

    board.addEventListener('mousemove', function (e) {
      if (S.won || (!M.downL && !M.downR)) return;
      var c = cellAt(e);
      if (c !== M.cur) { M.cur = c; render(); }
    });

    window.addEventListener('mouseup', function (e) {
      if (e.button === 0) M.downL = false;
      else if (e.button === 2) M.downR = false;
      else if (e.button === 1) { M.downL = false; M.downR = false; }
      if (M.downL || M.downR) return;          /* 和弦要等两个键都松开 */
      var wasBoth = M.both, anchor = M.anchor;
      M.both = false;
      M.anchor = -1;
      M.cur = -1;
      if (S.won) { render(); return; }
      var c = cellAt(e);
      if (wasBoth) {
        if (anchor >= 0 && c === anchor) {
          if (S.st[anchor] === 1) chord(anchor);
          else if (S.st[anchor] === 0 || S.st[anchor] === 3) clickCell(anchor);
        }
      } else if (e.button === 0 && anchor >= 0) {
        if (c === anchor) clickCell(anchor);
      }
      if (!S.won) S.face = 'smile';
      render();
    });

    board.addEventListener('dblclick', function (e) {
      if (S.won || !M.wasRevealed) return;
      var c = cellAt(e);
      if (c >= 0 && S.st[c] === 1) chord(c);
    });
  }

  function bindFace() {
    faceBtn.addEventListener('mousedown', function (e) {
      e.preventDefault();
      faceBtn.classList.add('down');
    });
    window.addEventListener('mouseup', function () {
      faceBtn.classList.remove('down');
    });
    faceBtn.addEventListener('click', function () {
      ensureAudio();
      newGame();
    });
  }

  function bindMenus() {
    menubar.addEventListener('mousedown', function (e) {
      var t = e.target;
      var lab = t.closest ? t.closest('.menu-label') : null;
      if (lab) {
        e.preventDefault();
        var m = menuOfLabel(lab);
        if (openMenu === m) closeMenus();
        else openM(m);
        return;
      }
      var it = t.closest ? t.closest('.item') : null;
      if (it) {
        e.preventDefault();
        var id = it.getAttribute('data-id');
        closeMenus();
        doAction(id);
      }
    });
    menubar.addEventListener('mouseover', function (e) {
      if (!openMenu) return;
      var t = e.target;
      var lab = t.closest ? t.closest('.menu-label') : null;
      if (!lab) return;
      var m = menuOfLabel(lab);
      if (m && m !== openMenu) openM(m);
    });
    document.addEventListener('mousedown', function (e) {
      if (!openMenu) return;
      var t = e.target;
      if (t.closest && t.closest('#menubar')) return;
      closeMenus();
    });
    win.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }

  function bindTitlebar() {
    var mn = $('tbMin'), cl = $('tbClose');
    if (mn) {
      mn.addEventListener('click', function () {
        notice('浏览器窗口无法由脚本最小化，\n请使用浏览器自带的窗口控制。');
      });
    }
    if (cl) cl.addEventListener('click', function () { tryExit(); });
  }

  function bindKeys() {
    window.addEventListener('keydown', function (e) {
      if (dlgOpen) {
        if (e.key === 'Escape') { e.preventDefault(); closeDialog(); }
        else if (e.key === 'Enter') {
          var b = dlgLayer.querySelector('.btn.primary');
          if (b) { e.preventDefault(); b.click(); }
        }
        return;
      }
      if (e.key === 'F2') { e.preventDefault(); newGame(); }
      else if (e.key === 'F1') { e.preventDefault(); doAction('help'); }
      else if (e.key === 'Escape') closeMenus();
      else if (openMenu && /^[a-zA-Z]$/.test(e.key || '')) {
        var ch = e.key.toUpperCase();
        var pick = null;
        openMenu.items.forEach(function (it) {
          if (it.label && it.label.indexOf('(' + ch + ')') >= 0) pick = it;
        });
        if (pick) { e.preventDefault(); closeMenus(); doAction(pick.id); }
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * 启动
   * ------------------------------------------------------------------ */
  function boot() {
    loadStore();
    S.marks = store.marks;
    S.color = store.color;
    S.sound = store.sound;
    buildMenus();
    applyPalette();
    bindBoard();
    bindFace();
    bindMenus();
    bindTitlebar();
    bindKeys();
    window.addEventListener('resize', applyScale);
    setDiff('beginner');
  }

  /* 调试 / 测试句柄 */
  window.__Mines = {
    S: S, M: M, P: P, FX: FX,
    newGame: newGame, setDiff: setDiff, clickCell: clickCell,
    chord: chord, flagCycle: flagCycle, placeMines: placeMines,
    settle: settle, checkWin: checkWin, render: render,
    applyPalette: applyPalette, applyScale: applyScale,
    doAction: doAction, openCustom: openCustom, openBest: openBest,
    openHelp: openHelp, openAbout: openAbout, closeDialog: closeDialog,
    CUSTOM: CUSTOM, DIFFS: DIFFS, getStore: function () { return store; }, saveStore: saveStore
  };

  boot();
})();
