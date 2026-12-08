/* =========================================================================
 *  俄罗斯方块 · 无底洞 （经典 NES 观感）
 *  纯 HTML5 Canvas + 原生 JavaScript + WebAudio 合成
 *  无第三方库 / 无构建步骤 / 无外部资源，可直接以 file:// 双击 index.html 运行
 *
 *  与经典俄罗斯方块的唯一区别：场地底部是「无底洞」。
 *    - 方块触底后先停留 0.8 秒（48 帧）才继续落出屏幕；停留期间每次成功的
 *      移动/旋转都会把停留时长刷新回 0.8 秒；
 *    - 触底后不立即出现新方块，2 秒（120 帧）后才切换到下一个方块并把
 *      控制权交给它；
 *    - 已锁定的方块堆一格一格下沉，下落速度与屏幕内的活动方块完全一致；
 *    - 下落速度按得分绝对值的对数加快：间隔 = 基础等级速度 - 6 × log10(1+|score|)；
 *    - 等级计数跟随实际下落速度：速度每提升一档，LEVEL +1（只增不减）；
 *    - 完全掉出底部线（row >= 20）后开始计时，2 秒后消失并扣分；
 *    - 扣分按累计掉出底部的方块数 N 递增：每块 -1，N 为 5 的倍数额外 -5，
 *      N 为 10 的倍数额外 -10，N 为 10^k(k>=2) 额外 -10^k；
 *    - HUD 的分数是滚动式里程表，逐帧逼近真实分数（分数允许为负）。
 *
 *  经典要素：10x20 场地、NEXT 预览、消行闪烁动画、经典消行计分（40/100/300/1200×等级）、
 *            经典下落速度表、左右砖墙、SCORE/LEVEL/LINES 面板，
 *            以及 Korobeiniki 主题音乐与经典音效（全部由 WebAudio 实时合成）。
 * ========================================================================= */
(function () {
  'use strict';

  /* ========================= 1. 常量 ========================= */
  const COLS = 10;            // 场地列数
  const ROWS = 20;            // 场地行数（可见区域）
  const GRID_H = ROWS + 14;   // 网格缓冲区高度（底部之下留余量，不可见、不参与碰撞）
  const CELL = 28;            // 单格像素
  const WALL = CELL;          // 砖墙厚度

  const FIELD_W = COLS * CELL;        // 280
  const FIELD_H = ROWS * CELL;        // 560
  const MARGIN = 8, HUD_W = 180, GAP = 16;

  const FIELD_X = MARGIN + WALL;                 // 36
  const FIELD_Y = WALL;                          // 28
  const HUD_X = FIELD_X + FIELD_W + WALL + GAP;  // 360
  const CANVAS_W = HUD_X + HUD_W + MARGIN;       // 548
  const CANVAS_H = FIELD_Y + FIELD_H + MARGIN;   // 596

  const OUT_FRAMES = 120;     // 完全掉出底部后的存活帧数（2 秒）
  const SPAWN_FRAMES = 120;   // 触底后到下一个方块出现的等待帧数（2 秒）
  const DWELL_FRAMES = 48;    // 触底后的停留帧数（0.8 秒），移动/旋转可刷新
  const SPEED_PER_LOG = 6;    // |score| 每增加一个数量级，下落间隔减少的帧数
  const MIN_FRAMES = 2;       // 下落间隔下限
  const CLEAR_FRAMES = 24;    // 消行闪烁动画帧数
  const DAS = 10, ARR = 2;    // 按键重复：延迟帧数 / 重复间隔帧数
  const ODO_FRAMES = 24;      // 分数滚动完成所需帧数（0.4 秒）
  const ODO_DIGITS = 6;       // 分数显示位数
  const ODO_FONT = 22;        // 分数数字字号
  const STEP_MS = 1000 / 60;  // 逻辑步长 = 60 FPS

  // 经典 NES 下落速度表：等级 1 每 48 帧下一行，之后逐级加快
  const GRAVITY = [48, 45, 41, 37, 33, 28, 22, 17, 11, 10, 9, 8, 7, 6, 6, 5, 5, 4, 4, 3];
  const LINE_SCORE = [0, 40, 100, 300, 1200];   // 消 1/2/3/4 行

  const FONT_LABEL = 'bold 15px "Microsoft YaHei","SimHei",monospace';
  const FONT_NUM = 'bold 22px monospace';

  function framesPerRow(level) {
    return (level >= 1 && level <= GRAVITY.length) ? GRAVITY[level - 1] : 3;
  }

  // 由消行数决定的基础等级
  function baseLevel() { return Math.floor(G.lines / 10) + 1; }

  // 实际下落间隔：基础等级速度表 + 按 |score| 的对数加速
  // 屏幕内的活动方块与掉出屏幕的方块堆共用这个速度
  function speedFrames() {
    const base = framesPerRow(baseLevel());
    const lg = Math.log10(1 + Math.abs(G.score));
    return Math.max(MIN_FRAMES, Math.round(base - SPEED_PER_LOG * lg));
  }

  // 当前下落间隔对应速度表里的等级：速度越快，等级越高
  function levelFromSpeed(f) {
    let lv = 1;
    for (let i = 1; i <= GRAVITY.length; i++) { if (framesPerRow(i) >= f) { lv = i; } }
    return lv;
  }

  // 等级计数：下落速度每提升一档，等级 +1（等级只增不减）
  function updateLevel() {
    const lv = levelFromSpeed(speedFrames());
    if (lv > G.level) { G.level = lv; sfx('level'); }
  }

  /* ========================= 2. 方块定义 ========================= */
  const PIECE_DEFS = {};
  function defPiece(type, size, cells, color) {
    const states = [cells];
    let cur = cells;
    for (let i = 0; i < 3; i++) {
      cur = cur.map(function (c) { return [size - 1 - c[1], c[0]]; });  // 顺时针
      states.push(cur);
    }
    PIECE_DEFS[type] = { type: type, size: size, states: states, color: color };
  }
  defPiece('I', 4, [[0,1],[1,1],[2,1],[3,1]], '#00ffff');
  defPiece('J', 3, [[0,0],[0,1],[1,1],[2,1]], '#2048ff');
  defPiece('L', 3, [[2,0],[0,1],[1,1],[2,1]], '#ff8c00');
  defPiece('O', 2, [[0,0],[1,0],[0,1],[1,1]], '#ffe000');
  defPiece('S', 3, [[1,0],[2,0],[0,1],[1,1]], '#00d000');
  defPiece('T', 3, [[1,0],[0,1],[1,1],[2,1]], '#b010e0');
  defPiece('Z', 3, [[0,0],[1,0],[1,1],[2,1]], '#e01010');
  const TYPES = ['I', 'J', 'L', 'O', 'S', 'T', 'Z'];

  function randomType() { return TYPES[Math.floor(Math.random() * TYPES.length)]; }

  /* ========================= 3. 音频（WebAudio 合成） ========================= */
  const A = {
    ctx: null, master: null, music: null, sfxBus: null,
    muted: false, musicOn: false,
    curStep: 0, nextStepTime: 0, timer: null
  };

  const NOTE_BASE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function midiOf(name) {
    const m = /^([A-G])(#?)(\d)$/.exec(name);
    return 12 * (parseInt(m[3], 10) + 1) + NOTE_BASE[m[1]] + (m[2] ? 1 : 0);
  }
  function freqOf(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

  // 经典主题 Korobeiniki（Tetris Type A），原曲 4/4 拍：每小节 8 个八分音符位，共 8 小节 = 64 步
  // [音名, 时值（八分音符个数）]；null 为休止
  // 节奏型：第 1、2、7 小节为「长-短短-长-短短」；第 3、6 小节含附点四分音符；第 5 小节弱起
  const MELODY_BARS = [
    [['E5',2],['B4',1],['C5',1],['D5',2],['C5',1],['B4',1]],   // E7
    [['A4',2],['A4',1],['C5',1],['E5',2],['D5',1],['C5',1]],   // Am
    [['B4',3],['C5',1],['D5',2],['E5',2]],                      // E7  B4 为附点四分音符
    [['C5',2],['A4',2],['A4',2],[null,2]],                      // Am
    [[null,1],['D5',1],['F5',1],['A5',3],['G5',1],['F5',1]],   // Dm  休止后弱起，A5 为附点四分音符
    [['E5',3],['C5',1],['E5',2],['D5',1],['C5',1]],             // C   E5 为附点四分音符
    [['B4',2],['B4',1],['C5',1],['D5',2],['E5',2]],             // E7
    [['C5',2],['A4',2],['A4',2],[null,2]]                       // Am
  ];
  // 和声小调：E7（含 G#）与 Am 交替，中段经 Dm → C
  const BAR_CHORDS = ['E7','Am','E7','Am','Dm','C','E7','Am'];
  const CHORDS = {
    E7: { bass: ['E2','B2','E2','B2'], arp: ['E3','G#3','B3','D4','E3','G#3','B3','D4'] },
    Am: { bass: ['A2','E3','A2','E3'], arp: ['A3','C4','E4','C4','A3','C4','E4','C4'] },
    Dm: { bass: ['D3','A2','D3','A2'], arp: ['D4','F4','A4','F4','D4','F4','A4','F4'] },
    C:  { bass: ['C3','G2','C3','G2'], arp: ['C4','E4','G4','E4','C4','E4','G4','E4'] }
  };
  const STEP_DUR = 0.2;   // 一个八分音符的时长（秒），约合 150 BPM
  const MELODY_REPEATS = 2; // 主题完整演奏两遍后循环

  const MUSIC_BY_STEP = [];
  let TOTAL_STEPS = 0;
  (function buildMusic() {
    let step = 0;
    for (let rep = 0; rep < MELODY_REPEATS; rep++) {
      for (let b = 0; b < MELODY_BARS.length; b++) {
        const barStart = step;
        for (let i = 0; i < MELODY_BARS[b].length; i++) {
          const n = MELODY_BARS[b][i][0], d = MELODY_BARS[b][i][1];
          if (n) { (MUSIC_BY_STEP[step] = MUSIC_BY_STEP[step] || []).push({ midi: midiOf(n), dur: d, ch: 'lead' }); }
          step += d;
        }
        if (step - barStart !== 8) { throw new Error('music bar ' + b + ' is not 8 steps'); }
        const ch = CHORDS[BAR_CHORDS[b]];
        // 贝斯：每小节四个四分音符（各占 2 步）
        for (let i = 0; i < 4; i++) {
          const at = barStart + i * 2;
          (MUSIC_BY_STEP[at] = MUSIC_BY_STEP[at] || []).push({ midi: midiOf(ch.bass[i]), dur: 2, ch: 'bass' });
        }
        // 琶音：每小节八个八分音符
        for (let i = 0; i < 8; i++) {
          const at = barStart + i;
          (MUSIC_BY_STEP[at] = MUSIC_BY_STEP[at] || []).push({ midi: midiOf(ch.arp[i]), dur: 1, ch: 'arp' });
        }
      }
    }
    TOTAL_STEPS = step;
  })();

  function ensureAudio() {
    if (A.ctx) {
      if (A.ctx.state === 'suspended') { A.ctx.resume(); }
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    A.ctx = new AC();
    A.master = A.ctx.createGain();
    A.master.gain.value = A.muted ? 0 : 0.9;
    A.master.connect(A.ctx.destination);
    A.music = A.ctx.createGain();
    A.music.gain.value = 0.5;
    A.music.connect(A.master);
    A.sfxBus = A.ctx.createGain();
    A.sfxBus.gain.value = 0.75;
    A.sfxBus.connect(A.master);
  }

  function tone(type, midi, t, dur, vol, dest) {
    const c = A.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freqOf(midi), t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.setValueAtTime(vol, t + Math.max(0.012, dur * 0.72));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.03);
  }

  function scheduleMusic() {
    if (!A.musicOn || !A.ctx) return;
    const horizon = A.ctx.currentTime + 0.3;
    let guard = 0;
    while (A.nextStepTime < horizon && guard++ < 64) {
      const evs = MUSIC_BY_STEP[A.curStep];
      if (evs) {
        for (let i = 0; i < evs.length; i++) {
          const e = evs[i];
          if (e.ch === 'lead') { tone('square', e.midi, A.nextStepTime, e.dur * STEP_DUR * 0.92, 0.13, A.music); }
          else if (e.ch === 'bass') { tone('triangle', e.midi, A.nextStepTime, e.dur * STEP_DUR * 0.9, 0.24, A.music); }
          else { tone('square', e.midi, A.nextStepTime, e.dur * STEP_DUR * 0.7, 0.04, A.music); }
        }
      }
      A.nextStepTime += STEP_DUR;
      A.curStep = (A.curStep + 1) % TOTAL_STEPS;
    }
  }

  function startMusic() {
    if (!A.ctx) return;
    A.music.gain.setTargetAtTime(0.5, A.ctx.currentTime, 0.02);
    if (A.musicOn) return;
    A.musicOn = true;
    A.curStep = 0;
    A.nextStepTime = A.ctx.currentTime + 0.06;
    if (!A.timer) { A.timer = setInterval(scheduleMusic, 60); }
  }

  function stopMusic() {
    if (!A.ctx) return;
    A.musicOn = false;
    A.music.gain.setTargetAtTime(0.0001, A.ctx.currentTime, 0.02);
  }

  function sweep(type, f0, f1, t, dur, vol) {
    const c = A.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) { o.frequency.exponentialRampToValueAtTime(f1, t + dur); }
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(A.sfxBus);
    o.start(t); o.stop(t + dur + 0.03);
  }

  // 经典音效
  function sfx(name) {
    if (!A.ctx || A.muted) return;
    const t = A.ctx.currentTime + 0.005;
    switch (name) {
      case 'move':   sweep('square', 340, 340, t, 0.045, 0.09); break;
      case 'rotate': sweep('square', 480, 720, t, 0.07, 0.09); break;
      case 'lock':   sweep('triangle', 190, 120, t, 0.09, 0.3); break;
      case 'drop':   sweep('triangle', 280, 80, t, 0.13, 0.34); break;
      case 'clear':
        sweep('square', 880, 880, t, 0.08, 0.12);
        sweep('square', 1175, 1175, t + 0.08, 0.14, 0.12);
        break;
      case 'tetris':
        sweep('square', 784, 784, t, 0.07, 0.13);
        sweep('square', 988, 988, t + 0.07, 0.07, 0.13);
        sweep('square', 1175, 1175, t + 0.14, 0.07, 0.13);
        sweep('square', 1568, 1568, t + 0.21, 0.24, 0.14);
        break;
      case 'fall':
        sweep('square', 620, 90, t, 0.34, 0.12);
        sweep('triangle', 140, 50, t + 0.3, 0.16, 0.3);
        break;
      case 'level':
        sweep('square', 523, 523, t, 0.06, 0.12);
        sweep('square', 659, 659, t + 0.06, 0.06, 0.12);
        sweep('square', 784, 784, t + 0.12, 0.06, 0.12);
        sweep('square', 1047, 1047, t + 0.18, 0.16, 0.12);
        break;
      case 'over':
        sweep('square', 659, 659, t, 0.16, 0.13);
        sweep('square', 587, 587, t + 0.18, 0.16, 0.13);
        sweep('square', 523, 523, t + 0.36, 0.16, 0.13);
        sweep('square', 392, 330, t + 0.54, 0.5, 0.13);
        break;
    }
  }

  function setMuted(m) {
    A.muted = m;
    if (A.master) { A.master.gain.setTargetAtTime(m ? 0 : 0.9, A.ctx.currentTime, 0.02); }
  }

  /* ========================= 4. 游戏状态 ========================= */
  const G = {
    grid: [],        // GRID_H x COLS 的占位表（row>=ROWS 为底部之下，不可见、不参与碰撞）
    cells: [],       // 所有已锁定格子 {id,type,c,r}（权威数据）
    blocks: [],      // 已锁定的四格方块 {id,type,cells:[{c,r}],outTimer}
    active: null,    // 当前活动方块 {type,rot,x,y}
    nextType: null,  // NEXT 预览用的下一个方块
    nextId: 1,
    score: 0, level: 1, lines: 0,
    fallCount: 0,    // 累计掉出底部的方块数 N（跨重开累计）
    dropCounter: 0,
    spawnTimer: 0,   // 触底后距离下一个方块出现的帧数
    sinkTimer: 0,
    clearing: null,  // 消行闪烁动画 {rows:[...], t:帧}
    paused: false, over: false,
    popups: [],
    odoCur: 0, odoFrom: 0, odoTo: 0, odoT: 1, odoTarget: 0,
    signT: 0, signVisible: false, signDir: -1,   // 初始朝向「隐藏」，分数为 0 时不显示负号
    dasDir: 0, dasTimer: 0, arrTimer: 0
  };

  function resetGame() {
    G.grid = [];
    for (let r = 0; r < GRID_H; r++) { G.grid.push(new Array(COLS).fill(null)); }
    G.cells = [];
    G.blocks = [];
    G.nextId = 1;
    G.active = null;
    G.nextType = null;
    G.score = 0;
    G.level = 1;
    G.lines = 0;
    G.dropCounter = 0;
    G.spawnTimer = 0;
    G.sinkTimer = 0;
    G.clearing = null;
    G.paused = false;
    G.over = false;
    G.popups = [];
    G.dasDir = 0; G.dasTimer = 0; G.arrTimer = 0;
    spawnPiece();
  }

  function rebuildGrid() {
    for (let r = 0; r < GRID_H; r++) { G.grid[r].fill(null); }
    for (let i = 0; i < G.cells.length; i++) {
      const c = G.cells[i];
      if (c.r >= 0 && c.r < GRID_H) { G.grid[c.r][c.c] = { id: c.id, type: c.type }; }
    }
  }

  /* ========================= 5. 核心逻辑 ========================= */
  function pieceCells(p, dx, dy, rot) {
    const st = PIECE_DEFS[p.type].states[rot & 3];
    const out = [];
    for (let i = 0; i < st.length; i++) {
      out.push({ c: p.x + dx + st[i][0], r: p.y + dy + st[i][1] });
    }
    return out;
  }

  // 只与 row 0..19 内的锁定格碰撞；越过底部线的格子不可碰撞
  function collides(p, dx, dy, rot) {
    const st = PIECE_DEFS[p.type].states[rot & 3];
    for (let i = 0; i < st.length; i++) {
      const c = p.x + dx + st[i][0];
      const r = p.y + dy + st[i][1];
      if (c < 0 || c >= COLS) return true;   // 撞左右边界
      if (r >= ROWS) return true;            // 已到场地最底行 row 19
      if (r >= 0 && G.grid[r][c]) return true;// 撞到已锁定方块
    }
    return false;
  }

  function spawnPiece() {
    const type = G.nextType || randomType();
    G.nextType = randomType();          // NEXT 面板显示的下一个方块
    const def = PIECE_DEFS[type];
    const boxX = (def.size === 4) ? 3 : (def.size === 2 ? 4 : 3);
    G.active = { type: type, rot: 0, x: boxX, y: 0, resting: false, dwell: DWELL_FRAMES, landed: false };
    G.dropCounter = 0;
    if (collides(G.active, 0, 0, 0)) {     // 顶部出生被堵 -> 游戏结束
      G.active = null;
      G.over = true;
      stopMusic();
      sfx('over');
    }
  }

  function tryMove(dx) {
    const p = G.active;
    if (!p) return false;
    if (!collides(p, dx, 0, p.rot)) { p.x += dx; p.dwell = DWELL_FRAMES; return true; }
    return false;
  }

  // 标准 SRS 踢墙表（坐标为屏幕坐标：x 向右，y 向下）
  const KICKS_JLSTZ = {
    '0>1': [[0,0],[-1,0],[-1,-1],[0,2],[-1,2]],
    '1>0': [[0,0],[1,0],[1,1],[0,-2],[1,-2]],
    '1>2': [[0,0],[1,0],[1,1],[0,-2],[1,-2]],
    '2>1': [[0,0],[-1,0],[-1,-1],[0,2],[-1,2]],
    '2>3': [[0,0],[1,0],[1,-1],[0,2],[1,2]],
    '3>2': [[0,0],[-1,0],[-1,1],[0,-2],[-1,-2]],
    '3>0': [[0,0],[-1,0],[-1,1],[0,-2],[-1,-2]],
    '0>3': [[0,0],[1,0],[1,-1],[0,2],[1,2]]
  };
  const KICKS_I = {
    '0>1': [[0,0],[-2,0],[1,0],[-2,-1],[1,2]],
    '1>0': [[0,0],[2,0],[-1,0],[2,1],[-1,-2]],
    '1>2': [[0,0],[-1,0],[2,0],[-1,2],[2,-1]],
    '2>1': [[0,0],[1,0],[-2,0],[1,-2],[-2,1]],
    '2>3': [[0,0],[2,0],[-1,0],[2,1],[-1,-2]],
    '3>2': [[0,0],[-2,0],[1,0],[-2,-1],[1,2]],
    '3>0': [[0,0],[1,0],[-2,0],[1,-2],[-2,1]],
    '0>3': [[0,0],[-1,0],[2,0],[-1,2],[2,-1]]
  };
  // 触底时把方块整体抬起（SRS 表本身不含踢地）
  const FLOOR_KICKS = [[0,-1],[0,-2],[0,-3]];

  function kickList(type, from, to) {
    if (type === 'O') return [[0,0]];                      // O 块不踢
    const table = (type === 'I') ? KICKS_I : KICKS_JLSTZ;
    return table[from + '>' + to].concat(FLOOR_KICKS);
  }

  // 旋转：先按标准 SRS 踢墙表尝试，失败再尝试踢地；
  // 成功时方块会被顺带移动到能放下的位置
  function tryRotate(dir) {
    const p = G.active;
    if (!p) return false;
    const from = p.rot & 3;
    const to = (from + (dir > 0 ? 1 : 3)) & 3;
    const kicks = kickList(p.type, from, to);
    for (let i = 0; i < kicks.length; i++) {
      const ox = kicks[i][0], oy = kicks[i][1];
      if (!collides(p, ox, oy, to)) {
        p.x += ox; p.y += oy; p.rot = to; p.dwell = DWELL_FRAMES;
        return true;
      }
    }
    return false;
  }

  // 硬降：直接落到底部，但不立即锁定 —— 触底后同样进入 0.8 秒停留
  function hardDrop() {
    const p = G.active;
    if (!p) return;
    let d = 0;
    while (!collides(p, 0, d + 1, p.rot)) { d++; }
    p.y += d;
    p.dwell = DWELL_FRAMES;
    sfx('drop');
  }

  function lockPiece() {
    const p = G.active;
    if (!p) return;
    const def = PIECE_DEFS[p.type];
    const id = G.nextId++;
    const block = { id: id, type: p.type, cells: [], outTimer: null };
    const st = def.states[p.rot & 3];
    for (let i = 0; i < st.length; i++) {
      const c = p.x + st[i][0];
      const r = p.y + st[i][1];
      if (r < 0 || r >= GRID_H || c < 0 || c >= COLS) continue;
      const cell = { id: id, type: p.type, c: c, r: r };
      block.cells.push(cell);      // 与 G.cells 共用同一对象，行号始终保持同步
      G.cells.push(cell);
      G.grid[r][c] = { id: id, type: p.type };
    }
    G.blocks.push(block);
    G.active = null;
    G.dropCounter = 0;
    G.dasDir = 0; G.dasTimer = 0; G.arrTimer = 0;
    sfx('lock');

    const full = findFullRows();
    if (full.length) {
      G.clearing = { rows: full, t: CLEAR_FRAMES };
      sfx(full.length === 4 ? 'tetris' : 'clear');
    }
  }

  // 找出 row 0..19 内的满行；已掉出底部（row>=20）的行不参与
  function findFullRows() {
    const full = [];
    for (let r = 0; r < ROWS; r++) {
      let ok = true;
      for (let c = 0; c < COLS; c++) { if (!G.grid[r][c]) { ok = false; break; } }
      if (ok) full.push(r);
    }
    return full;
  }

  // 消行动画结束后：移除满行、上方下移、结算分数与等级
  function collapseRows(full) {
    const set = new Set(full);
    const removed = new Set();
    G.cells = G.cells.filter(function (c) {
      if (set.has(c.r)) { removed.add(c); return false; }
      return true;
    });
    for (let i = 0; i < G.blocks.length; i++) {
      const b = G.blocks[i];
      b.cells = b.cells.filter(function (c) { return !removed.has(c); });
    }
    // 因消行而没有剩余格子的方块直接消失，不计入「掉出底部」，不扣分
    G.blocks = G.blocks.filter(function (b) { return b.cells.length > 0; });

    // 上方行下移：每个剩余格子向下移动它下方被消行的行数
    for (let i = 0; i < G.cells.length; i++) {
      const cell = G.cells[i];
      let shift = 0;
      for (let k = 0; k < full.length; k++) { if (full[k] > cell.r) shift++; }
      cell.r += shift;
    }
    rebuildGrid();

    const n = full.length;
    G.score += LINE_SCORE[n] * G.level;
    G.lines += n;
    return n;   // 等级由 updateLevel() 按实际下落速度统一更新
  }

  // 已锁定的方块堆整体下沉 1 行（整数行步进，一格一格下沉，无补间）
  function sinkStep() {
    let i;
    for (i = 0; i < G.cells.length; i++) { G.grid[G.cells[i].r][G.cells[i].c] = null; }
    for (i = 0; i < G.cells.length; i++) {
      const cell = G.cells[i];
      cell.r++;
      if (cell.r >= GRID_H) { cell.r = GRID_H - 1; }
      G.grid[cell.r][cell.c] = { id: cell.id, type: cell.type };
    }
    updateOutTimers();
  }

  // 完全掉出底部（所有剩余格子 row >= 20）-> 开始 2 秒计时
  function updateOutTimers() {
    for (let i = 0; i < G.blocks.length; i++) {
      const b = G.blocks[i];
      if (b.outTimer !== null || !b.cells.length) continue;
      let allOut = true;
      for (let k = 0; k < b.cells.length; k++) {
        if (b.cells[k].r < ROWS) { allOut = false; break; }
      }
      if (allOut) { b.outTimer = OUT_FRAMES; }
    }
  }

  function tickOutTimers() {
    const dead = [];
    for (let i = 0; i < G.blocks.length; i++) {
      const b = G.blocks[i];
      if (b.outTimer === null) continue;
      b.outTimer--;
      if (b.outTimer <= 0) { dead.push(b); }
    }
    for (let i = 0; i < dead.length; i++) { expireBlock(dead[i]); }
  }

  function expireBlock(b) {
    for (let i = 0; i < b.cells.length; i++) {
      const cl = b.cells[i];
      if (G.grid[cl.r] && G.grid[cl.r][cl.c] && G.grid[cl.r][cl.c].id === b.id) {
        G.grid[cl.r][cl.c] = null;
      }
    }
    G.cells = G.cells.filter(function (c) { return c.id !== b.id; });
    G.blocks = G.blocks.filter(function (x) { return x.id !== b.id; });
    applyPenalty(b);
  }

  // 掉出底部的扣分规则（按累计方块数 N）
  function penaltyParts(N) {
    const parts = [{ amt: 1, kind: 'base' }];
    if (N % 5 === 0) { parts.push({ amt: 5, kind: 'extra' }); }
    if (N % 10 === 0) { parts.push({ amt: 10, kind: 'extra' }); }
    const k = Math.round(Math.log10(N));
    if (k >= 2 && Math.abs(Math.log10(N) - k) < 1e-9) {
      parts.push({ amt: Math.pow(10, k), kind: 'extra' });   // 10^1=10 已被上一条覆盖
    }
    return parts;
  }

  function applyPenalty(b) {
    G.fallCount++;
    const N = G.fallCount;
    const parts = penaltyParts(N);
    sfx('fall');

    let sum = 0;
    for (let i = 0; i < b.cells.length; i++) { sum += b.cells[i].c; }
    const avgC = b.cells.length ? sum / b.cells.length : 0;
    const x = FIELD_X + (avgC + 0.5) * CELL;
    const baseY = FIELD_Y + FIELD_H - 16;   // 从场地底边（无底洞的入口）弹出

    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      G.score -= p.amt;
      const size = 18 + Math.min(14, Math.round(Math.log10(p.amt) * 7));
      G.popups.push({
        x: x, y: baseY - i * 20, text: '-' + p.amt,
        kind: p.kind, size: size, life: 66, maxLife: 66
      });
    }
  }

  function updatePopups() {
    for (let i = 0; i < G.popups.length; i++) {
      G.popups[i].y -= 0.7;
      G.popups[i].life--;
    }
    G.popups = G.popups.filter(function (p) { return p.life > 0; });
  }

  // 分数里程表：逐帧逼近真实分数（约 0.4 秒完成一次变化）
  function updateOdometer() {
    const target = Math.abs(G.score);
    if (target !== G.odoTarget) {
      G.odoFrom = G.odoCur;
      G.odoTo = target;
      G.odoT = 0;
      G.odoTarget = target;
    }
    if (G.odoT < 1) {
      G.odoT = Math.min(1, G.odoT + 1 / ODO_FRAMES);
      const e = 1 - Math.pow(1 - G.odoT, 3);
      G.odoCur = G.odoFrom + (G.odoTo - G.odoFrom) * e;
      if (G.odoT >= 1) { G.odoCur = G.odoTo; }
    } else {
      G.odoCur = G.odoTo;
    }

    const neg = G.score < 0;
    if (neg !== G.signVisible) { G.signVisible = neg; G.signDir = neg ? 1 : -1; }
    G.signT += G.signDir * (1 / 12);
    if (G.signT < 0) G.signT = 0;
    if (G.signT > 1) G.signT = 1;
  }

  function updateShift() {
    if (!G.dasDir) { G.dasTimer = 0; G.arrTimer = 0; return; }
    G.dasTimer++;
    if (G.dasTimer > DAS) {
      G.arrTimer++;
      if (G.arrTimer >= ARR) { G.arrTimer = 0; tryMove(G.dasDir); }
    }
  }

  // 活动方块：能下落就按速度表一格一格下落；触底后进入 0.8 秒停留，
  // 停留期间每次成功的移动/旋转都会把停留时长刷新回 0.8 秒
  function updateActive() {
    const p = G.active;
    if (!p) return;
    if (!collides(p, 0, 1, p.rot)) {
      p.resting = false;
      p.dwell = DWELL_FRAMES;
      G.dropCounter++;
      if (G.dropCounter >= speedFrames()) { G.dropCounter = 0; p.y++; }
    } else {
      if (!p.landed) { p.landed = true; G.spawnTimer = SPAWN_FRAMES; }
      p.resting = true;
      G.dropCounter = 0;
      p.dwell--;
      if (p.dwell <= 0) { lockPiece(); }
    }
  }

  // 方块堆下沉一格会不会压进活动方块所在的格子
  function sinkWouldOverlap() {
    const p = G.active;
    if (!p) return false;
    const occ = {};
    const cs = pieceCells(p, 0, 0, p.rot);
    for (let i = 0; i < cs.length; i++) { occ[cs[i].c + ',' + cs[i].r] = true; }
    for (let i = 0; i < G.cells.length; i++) {
      const cell = G.cells[i];
      if (occ[cell.c + ',' + (cell.r + 1)]) return true; }
    return false;
  }

  // 每帧推进
  function update() {
    if (!G.paused && !G.over) {
      updateShift();
      tickOutTimers();          // 先推进「已完全掉出底部」方块的 2 秒计时
      if (G.spawnTimer > 0) { G.spawnTimer--; }   // 触底后 2 秒的等待计时

      if (G.clearing) {
        // 消行闪烁动画期间场地冻结
        G.clearing.t--;
        if (G.clearing.t <= 0) { collapseRows(G.clearing.rows); G.clearing = null; }
      } else {
        updateActive();
      }

      // 已锁定的方块堆一格一格下沉，速度与屏幕内下落一致；
      // 活动方块正在停留、或下沉会压进活动方块时暂停
      const sf = speedFrames();
      if (G.sinkTimer < sf) { G.sinkTimer++; }
      const blocked = !!G.clearing || (G.active && G.active.resting) || sinkWouldOverlap();
      if (G.sinkTimer >= sf && !blocked) { G.sinkTimer = 0; sinkStep(); }

      // 触底后 2 秒才出现下一个方块并切换控制对象
      if (!G.active && !G.clearing && G.spawnTimer <= 0) { spawnPiece(); }

      updateOutTimers();        // 再检测本帧新出现的「完全掉出底部」
      updateLevel();            // 速度提升时等级计数同步增加
    }
    updatePopups();
    updateOdometer();
  }

  /* ========================= 6. 绘制 ========================= */
  let canvas = null, ctx = null;

  function drawBlock(x, y, color, alpha) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(x, y, CELL, CELL);
    ctx.fillStyle = 'rgba(255,255,255,0.34)';
    ctx.fillRect(x, y, CELL, 3);
    ctx.fillRect(x, y, 3, CELL);
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.fillRect(x, y + CELL - 3, CELL, 3);
    ctx.fillRect(x + CELL - 3, y, 3, CELL);
    ctx.globalAlpha = 1;
  }

  function drawWall(x, y, w, h) {
    ctx.fillStyle = '#6b6b6b';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#565656';
    for (let yy = y; yy < y + h; yy += CELL) {
      ctx.fillRect(x, yy + CELL - 2, w, 2);
      const off = (((yy - y) / CELL) % 2 === 0) ? 0 : CELL / 2;
      for (let xx = x + off; xx < x + w; xx += CELL) { ctx.fillRect(xx, yy, 2, CELL); }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(x, y, w, 2);
  }

  function drawScene() {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // 灰色砖墙：左、右、上；底部敞开（无底洞）
    const wallH = FIELD_Y + FIELD_H;
    drawWall(MARGIN, 0, WALL, wallH);
    drawWall(FIELD_X + FIELD_W, 0, WALL, wallH);
    drawWall(MARGIN, 0, FIELD_X + FIELD_W + WALL - MARGIN, WALL);

    // 底边只有一条虚线：这里没有地板
    ctx.fillStyle = 'rgba(255,90,60,0.28)';
    for (let x = FIELD_X; x < FIELD_X + FIELD_W; x += 8) {
      ctx.fillRect(x, FIELD_Y + FIELD_H, 4, 1);
    }
  }

  function drawLocked() {
    let clearSet = null, blinkOff = false;
    if (G.clearing) {
      clearSet = new Set(G.clearing.rows);
      blinkOff = ((G.clearing.t >> 2) & 1) === 1;   // 消行闪烁
    }
    for (let i = 0; i < G.cells.length; i++) {
      const cell = G.cells[i];
      if (cell.r < 0 || cell.r >= ROWS) continue;   // 已掉出底部，不再绘制
      if (clearSet && clearSet.has(cell.r) && blinkOff) continue;
      drawBlock(FIELD_X + cell.c * CELL, FIELD_Y + cell.r * CELL, PIECE_DEFS[cell.type].color, 1);
    }
  }

  function drawActive() {
    const p = G.active;
    if (!p) return;
    const st = PIECE_DEFS[p.type].states[p.rot & 3];
    const color = PIECE_DEFS[p.type].color;
    for (let i = 0; i < st.length; i++) {
      const c = p.x + st[i][0], r = p.y + st[i][1];
      if (r < 0 || r >= ROWS) continue;
      drawBlock(FIELD_X + c * CELL, FIELD_Y + r * CELL, color, 1);
    }
  }

  function drawPopups() {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < G.popups.length; i++) {
      const p = G.popups[i];
      ctx.globalAlpha = Math.min(1, (p.life / p.maxLife) * 1.5);
      ctx.font = 'bold ' + p.size + 'px monospace';
      ctx.fillStyle = (p.kind === 'base') ? '#eef2fa' : '#ff5a2c';
      ctx.fillText(p.text, p.x, p.y);
    }
    ctx.globalAlpha = 1;
  }

  function digitOf(v, p) { return Math.floor(v / Math.pow(10, p)) % 10; }

  // 滚动式里程表：每一位数字上下滚动，逐位逼近真实分数
  function drawOdometer(x, y) {
    ctx.font = 'bold ' + ODO_FONT + 'px monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const dw = ctx.measureText('0').width;
    const ch = Math.round(ODO_FONT * 1.15);

    const cur = G.odoCur;
    const curInt = Math.floor(cur);
    const frac = cur - curInt;
    const inc = G.odoCur < G.odoTo;
    const dec = G.odoCur > G.odoTo;

    // 负号（单独一格，出现/消失时上下滑入滑出）
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, 14, ch); ctx.clip();
    ctx.font = 'bold ' + ODO_FONT + 'px monospace';
    ctx.fillStyle = '#f2f4f8';
    if (G.signT > 0.001) {
      const sOff = (G.signDir > 0) ? (1 - G.signT) * ch : -G.signT * ch;
      ctx.fillText('-', x, y + ch / 2 + sOff);
    }
    ctx.restore();

    for (let p = 0; p < ODO_DIGITS; p++) {
      const mod = Math.pow(10, p);
      const rolling = (curInt % mod === mod - 1);   // 低位已进位 -> 该位要滚动
      const dx = x + 16 + (ODO_DIGITS - 1 - p) * dw;
      ctx.save();
      ctx.beginPath(); ctx.rect(dx, y, dw, ch); ctx.clip();
      ctx.font = 'bold ' + ODO_FONT + 'px monospace';
      ctx.fillStyle = '#ffffff';
      if (rolling && (inc || dec)) {
        const t = inc ? frac : (1 - frac);
        const fromD = String(digitOf(inc ? curInt : curInt + 1, p));
        const toD = String(digitOf(inc ? curInt + 1 : curInt, p));
        if (inc) {
          ctx.fillText(fromD, dx, y + ch / 2 - t * ch);
          ctx.fillText(toD, dx, y + ch / 2 + (1 - t) * ch);
        } else {
          ctx.fillText(fromD, dx, y + ch / 2 + t * ch);
          ctx.fillText(toD, dx, y + ch / 2 - (1 - t) * ch);
        }
      } else {
        ctx.fillText(String(digitOf(curInt, p)), dx, y + ch / 2);
      }
      ctx.restore();
    }
  }

  // NEXT 预览：下一个方块居中显示在方框里
  function drawNext(x, y) {
    const bw = 4 * CELL, bh = 3 * CELL;
    ctx.fillStyle = '#000';
    ctx.fillRect(x, y, bw, bh);
    ctx.strokeStyle = '#6b6b6b';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, bw - 2, bh - 2);
    if (!G.nextType) return;
    const def = PIECE_DEFS[G.nextType];
    const st = def.states[0];
    let minC = 9, maxC = -9, minR = 9, maxR = -9;
    for (let i = 0; i < st.length; i++) {
      if (st[i][0] < minC) minC = st[i][0];
      if (st[i][0] > maxC) maxC = st[i][0];
      if (st[i][1] < minR) minR = st[i][1];
      if (st[i][1] > maxR) maxR = st[i][1];
    }
    const w = (maxC - minC + 1) * CELL, h = (maxR - minR + 1) * CELL;
    const ox = x + Math.floor((bw - w) / 2) - minC * CELL;
    const oy = y + Math.floor((bh - h) / 2) - minR * CELL;
    for (let i = 0; i < st.length; i++) {
      drawBlock(ox + st[i][0] * CELL, oy + st[i][1] * CELL, def.color, 1);
    }
  }

  function drawHUD() {
    const x = HUD_X;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    ctx.font = FONT_LABEL; ctx.fillStyle = '#e6e6e6';
    ctx.fillText('SCORE', x, 34);
    drawOdometer(x, 58);

    ctx.font = FONT_LABEL; ctx.fillStyle = '#e6e6e6';
    ctx.fillText('LEVEL', x, 118);
    ctx.font = FONT_NUM; ctx.fillStyle = '#ffffff';
    ctx.fillText(String(G.level), x, 140);

    ctx.font = FONT_LABEL; ctx.fillStyle = '#e6e6e6';
    ctx.fillText('LINES', x, 192);
    ctx.font = FONT_NUM; ctx.fillStyle = '#ffffff';
    ctx.fillText(String(G.lines), x, 214);

    ctx.font = FONT_LABEL; ctx.fillStyle = '#e6e6e6';
    ctx.fillText('FALLEN', x, 266);
    ctx.font = FONT_NUM; ctx.fillStyle = '#ffffff';
    ctx.fillText(String(G.fallCount), x, 288);

    ctx.font = FONT_LABEL; ctx.fillStyle = '#e6e6e6';
    ctx.fillText('NEXT', x, 340);
    drawNext(x, 362);
  }

  function drawOverlay(text, sub) {
    ctx.fillStyle = 'rgba(0,0,0,0.74)';
    ctx.fillRect(FIELD_X, FIELD_Y, FIELD_W, FIELD_H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 34px monospace';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, FIELD_X + FIELD_W / 2, FIELD_Y + FIELD_H / 2 - 16);
    if (sub) {
      ctx.font = 'bold 15px "Microsoft YaHei","SimHei",monospace';
      ctx.fillStyle = '#c8cfdc';
      ctx.fillText(sub, FIELD_X + FIELD_W / 2, FIELD_Y + FIELD_H / 2 + 20);
    }
  }

  function render() {
    drawScene();
    drawLocked();
    drawActive();
    drawPopups();
    drawHUD();
    if (G.over) { drawOverlay('GAME OVER', '按 Enter 重新开始'); }
    else if (G.paused) { drawOverlay('PAUSED', '按 P 继续'); }
  }

  /* ========================= 7. 输入与主循环 ========================= */
  function playable() { return !G.paused && !G.over && !!G.active; }

  function startShift(dir) {
    G.dasDir = dir;
    G.dasTimer = 0;
    G.arrTimer = 0;
    if (playable()) { if (tryMove(dir)) { sfx('move'); } }
  }

  function onKeyDown(e) {
    const k = e.key;
    if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' ||
        k === 'ArrowDown' || k === ' ' || k === 'Spacebar') {
      e.preventDefault();
    }
    ensureAudio();                       // 浏览器要求由用户手势解锁音频
    if (e.repeat) return;                // 按键重复由游戏自己处理
    switch (k) {
      case 'ArrowLeft':  startShift(-1); break;
      case 'ArrowRight': startShift(1); break;
      case 'ArrowUp':    if (playable() && tryRotate(1)) { sfx('rotate'); } break;
      case 'z': case 'Z': if (playable() && tryRotate(-1)) { sfx('rotate'); } break;
      case 'ArrowDown': case ' ': case 'Spacebar': if (playable()) { hardDrop(); } break;
      case 'p': case 'P':
        if (!G.over) {
          G.paused = !G.paused;
          if (G.paused) { stopMusic(); } else { startMusic(); }
        }
        break;
      case 'm': case 'M': setMuted(!A.muted); break;
      case 'Enter':
        resetGame();
        startMusic();
        break;
    }
    if (!G.paused && !G.over && !A.musicOn && A.ctx) { startMusic(); }
  }

  function onKeyUp(e) {
    if (e.key === 'ArrowLeft' && G.dasDir === -1) { G.dasDir = 0; G.dasTimer = 0; G.arrTimer = 0; }
    if (e.key === 'ArrowRight' && G.dasDir === 1) { G.dasDir = 0; G.dasTimer = 0; G.arrTimer = 0; }
  }

  function resize() {
    if (!canvas) return;
    const availW = window.innerWidth - 16;
    const availH = window.innerHeight - 96;
    let s = Math.floor(Math.min(availW / CANVAS_W, availH / CANVAS_H));
    if (!isFinite(s) || s < 1) s = 1;
    if (s > 3) s = 3;
    canvas.style.width = (CANVAS_W * s) + 'px';
    canvas.style.height = (CANVAS_H * s) + 'px';
  }

  let last = 0, acc = 0;
  function loop(ts) {
    if (!last) last = ts;
    let dt = ts - last;
    last = ts;
    if (dt > 250) dt = 250;
    acc += dt;
    while (acc >= STEP_MS) { update(); acc -= STEP_MS; }
    render();
    window.requestAnimationFrame(loop);
  }

  function init() {
    canvas = document.getElementById('game');
    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;
    ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', resize);
    resize();
    window.requestAnimationFrame(loop);
  }

  /* ========================= 8. 导出 / 启动 ========================= */
  resetGame();

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      G: G, A: A, resetGame: resetGame, update: update, render: render,
      hardDrop: hardDrop, tryMove: tryMove, tryRotate: tryRotate,
      lockPiece: lockPiece, sinkStep: sinkStep, spawnPiece: spawnPiece,
      findFullRows: findFullRows, collapseRows: collapseRows,
      applyPenalty: applyPenalty, penaltyParts: penaltyParts,
      rebuildGrid: rebuildGrid, collides: collides,
      PIECE_DEFS: PIECE_DEFS, framesPerRow: framesPerRow,
      ROWS: ROWS, COLS: COLS, OUT_FRAMES: OUT_FRAMES,
      SPAWN_FRAMES: SPAWN_FRAMES, CLEAR_FRAMES: CLEAR_FRAMES, DWELL_FRAMES: DWELL_FRAMES,
      speedFrames: speedFrames, baseLevel: baseLevel, levelFromSpeed: levelFromSpeed,
      updateLevel: updateLevel, sinkWouldOverlap: sinkWouldOverlap, kickList: kickList,
      CANVAS_W: CANVAS_W, CANVAS_H: CANVAS_H
    };
  }
  if (typeof document !== 'undefined') { init(); }
})();
