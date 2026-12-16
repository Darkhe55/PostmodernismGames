// 超级马里奥 · 无限循环 —— 核心逻辑
(function () {
'use strict';
const SMB = window.SMB, G = window.GFX;
const W = 256, H = 240;

const s8 = (v) => { v &= 0xff; return v >= 128 ? v - 256 : v; };
const u8 = (v) => v & 0xff;

// ======================= 地图（71 列一块，无限重复） =======================
const CHUNK_W = SMB.CHUNK_W, ROWS = SMB.ROWS;
const chunks = new Map();

function buildChunk() {
  const mt = new Uint8Array(CHUNK_W * ROWS);
  const set = (c, r, v) => { if (c >= 0 && c < CHUNK_W && r >= 0 && r < ROWS) mt[c * ROWS + r] = v; };
  // 原版背景景物每 48 列（3 页）循环一次，按列号取模铺满整块地图
  const scenByCol = new Map();
  for (const [col, startRow, type] of SMB.SCEN) scenByCol.set(col, [startRow, type]);
  for (let c = 0; c < CHUNK_W; c++) {
    const s = scenByCol.get(c % SMB.SCEN_CYCLE);
    if (!s) continue;
    const list = SMB.SCEN_MT[s[1]];
    for (let k = 0; k < 3; k++) {
      const r = s[0] + k;
      if (r >= SMB.GROUND_ROW) break;
      set(c, r, list[k]);
    }
  }
  for (let c = 0; c < CHUNK_W; c++) {
    if (c === 69 || c === 70) continue;            // 第一个悬崖：2 格宽
    set(c, SMB.GROUND_ROW, SMB.MT_GROUND);
    set(c, SMB.GROUND_ROW + 1, SMB.MT_GROUND);
  }
  for (const p of SMB.PIPES) {
    const top = SMB.GROUND_ROW - p.h;
    set(p.c, top, 0x10); set(p.c + 1, top, 0x11);
    for (let r = top + 1; r < SMB.GROUND_ROW; r++) { set(p.c, r, 0x14); set(p.c + 1, r, 0x15); }
  }
  for (const b of SMB.BLOCKS) set(b.c, b.r, b.mt);
  return { mt, spawns: SMB.ENEMIES.map((e) => ({ c: e.c, r: e.r, done: false })) };
}
function getChunk(ci) {
  let c = chunks.get(ci);
  if (!c) { c = buildChunk(); chunks.set(ci, c); }
  return c;
}
function getMT(col, row) {
  if (row < 0 || row >= ROWS || col < 0) return 0;
  const ci = Math.floor(col / CHUNK_W);
  return getChunk(ci).mt[(col - ci * CHUNK_W) * ROWS + row];
}
function setMT(col, row, v) {
  if (row < 0 || row >= ROWS || col < 0) return;
  const ci = Math.floor(col / CHUNK_W);
  getChunk(ci).mt[(col - ci * CHUNK_W) * ROWS + row] = v;
}

// ======================= 碰撞用方块缓冲 =======================
const BLOCK_BUFF_BOUNDS = [0x10, 0x51, 0x88, 0xc0];
const SOLID_EXT = [0x10, 0x61, 0x88, 0xc4];
const CLIMB_EXT = [0x24, 0x6d, 0x8a, 0xc6];
const bufferMT = (mt) => (mt >= BLOCK_BUFF_BOUNDS[mt >> 6] ? mt : 0);
const isSolid = (mt) => mt >= SOLID_EXT[mt >> 6];
const isClimb = (mt) => mt >= CLIMB_EXT[mt >> 6];
const isCoinMT = (mt) => mt === 0xc2 || mt === 0xc3;
const isHidden = (mt) => mt === 0x5f || mt === 0x60;
const ENEMY_NONSOLID = (mt) => mt === 0x26 || mt === 0xc2 || mt === 0xc3 || mt === 0x5f || mt === 0x60;

const bounces = [];   // 正在弹跳的方块
function bounceAt(col, row) {
  for (const b of bounces) if (b.col === col && b.row === row) return b;
  return null;
}
function probe(px, py) {
  if (px < 0) return 0;
  const col = px >> 4;
  const row = (py >> 4) - 2;
  if (row < 0 || row >= ROWS) return 0;
  let mt = getMT(col, row);
  const bb = bounceAt(col, row);
  if (bb && !bb.dead) mt = bb.blanked ? 0 : SMB.MT_BLANK_HIT;
  return bufferMT(mt);
}

// ======================= 游戏状态 =======================
const S = {
  mode: 'TITLE', modeTimer: 0, frame: 0,
  camX: 0, scrollLock: 0,
  sub: 8, timerControl: 0,
  score: 0, coins: 0, lives: 3, topScore: 0,
  gameTimer: 400, gameTimerCtrl: 0,
  colorRotate: 0, colorRotateOff: 0,
  deathStarted: false, deathWait: 0,
  paused: false,
  prevAB: 0,
  intervalCtrl: 0x14
};
const P = {};
const enemies = [];
const powerups = [];
const fireballs = [];
const floaters = [];
const chunksFx = [];
const jumpCoins = [];
const explosions = [];

let lrButtons = 0, udButtons = 0, abButtons = 0;

function resetPlayer() {
  P.x = 0x28; P.y = 176;
  P.xs = 0; P.xf = 0; P.vy = 0; P.yf = 0; P.yd = 0;
  P.state = 0; P.facing = 1; P.movingDir = 1;
  P.size = 1; P.status = 0; P.crouch = 0;
  P.animCtrl = 0; P.animTimer = 0; P.animTimerSet = 7;
  P.runningTimer = 0; P.runningSpeed = 0;
  P.jumpSwimTimer = 0; P.jumpOriginY = 0; P.diffToHaltJump = 1;
  P.vertForce = 0x28; P.vertForceDown = 0x28;   // Entrance_GameTimerSetup: lda #$28 / sta VerticalForceDown
  P.maxLeft = 0xd8; P.maxRight = 0x28; P.fricLow = 0xe4; P.fricHigh = 0;
  P.collisionBits = 0xff; P.sideCollisionTimer = 0; P.blockBounceTimer = 0;
  P.stompChain = 0; P.injuryTimer = 0; P.changeSizeFlag = 0;
  P.fireballTimer = 0; P.starTimer = 0; P.absSpeed = 0;
  P.xScroll = 0; P.sprAttrib = 0; P.stompTimer = 0;
}

function resetLevel() {
  chunks.clear();
  bounces.length = 0; enemies.length = 0; powerups.length = 0;
  fireballs.length = 0; floaters.length = 0; chunksFx.length = 0;
  jumpCoins.length = 0; explosions.length = 0;
  S.camX = 0; S.scrollLock = 0; S.sub = 8; S.timerControl = 0;
  S.gameTimer = 400; S.gameTimerCtrl = 0;
  S.deathStarted = false; S.deathWait = 0; S.paused = false;
  S.intervalCtrl = 0x14;
  resetPlayer();
}

function setRoutine(sub, state) {
  S.sub = sub;
  P.state = state;
  S.timerControl = 0xff;
}

// ======================= 分数 / 金币 =======================
function addScore(n) {
  S.score += n;
  if (S.score > 999999) S.score = 999999;
  if (S.score > S.topScore) S.topScore = S.score;
}
function giveCoin() {
  S.coins++;
  if (S.coins >= 100) { S.coins -= 100; S.lives++; G.play('oneUp'); }
  addScore(200);
  G.play('coin');
}
// 原版飘字：FloateyNum_Control（1..11）对应 ScoreUpdateData；计时器 $30，降到 $2b 时结算
const SCORE_BY_CTRL = [0, 100, 200, 400, 500, 800, 1000, 2000, 4000, 5000, 8000, 0];
function addFloaterNum(x, y, ctrl) {
  const c = Math.max(1, Math.min(11, ctrl | 0));
  floaters.push({
    x, y, ctrl: c, life: 0x30, awarded: false, pal: 2,
    tiles: c === 11 ? SMB.FLOAT_1UP : SMB.FLOAT_NUMS[SCORE_BY_CTRL[c]]
  });
}
function awardFloater(ctrl) {
  if (ctrl === 11) { S.lives++; G.play('oneUp'); return; }   // 原版：$0b 给 1UP，不加分
  addScore(SCORE_BY_CTRL[ctrl]);
}

// ======================= 物理基础 =======================
function moveObjX(o) {
  const frac = (o.xs << 4) & 0xff;
  let int = (o.xs >> 4) & 0x0f;
  if (int >= 8) int -= 16;
  const sum = o.xf + frac;
  const carry = sum > 255 ? 1 : 0;
  o.xf = sum & 0xff;
  o.x += int + carry;
  return int + carry;
}
function imposeGravity(o, force, maxSpd) {
  const d = o.yd + o.yf;
  const c1 = d > 255 ? 1 : 0;
  o.yd = d & 0xff;
  o.y += s8(o.vy) + c1;
  const f = o.yf + force;
  const c2 = f > 255 ? 1 : 0;
  o.yf = f & 0xff;
  o.vy = u8(o.vy + c2);
  if (s8(o.vy) >= maxSpd && o.yf >= 0x80) { o.vy = maxSpd; o.yf = 0; }
}

// ======================= 玩家运动 =======================
const JUMP_MFORCE = [0x20, 0x20, 0x1e, 0x28, 0x28];
const FALL_MFORCE = [0x70, 0x70, 0x60, 0x90, 0x90];
const PLAYER_YSPD = [0xfc, 0xfc, 0xfc, 0xfb, 0xfb];
const INIT_MFORCE = [0, 0, 0, 0, 0];
const MAX_LEFT = [0xd8, 0xe8, 0xf0];
const MAX_RIGHT = [0x28, 0x18, 0x10];
const FRICTION = [0xe4, 0x98, 0xd0];
const ANIM_TMR = [2, 4, 7];

function playerPhysicsSub() {
  // 跳跃启动
  const a = abButtons & 0x80;
  if (a && !(S.prevAB & 0x80)) {
    if (P.state === 0) initJump();
  }
  xPhysics();
}
function initJump() {
  P.jumpSwimTimer = 0x20;
  P.yd = 0;
  P.jumpOriginY = P.y;
  P.state = 1;
  const v = P.absSpeed;
  let y = 0;
  if (v >= 0x09) y = 1;
  if (v >= 0x10) y = 2;
  if (v >= 0x19) y = 3;
  if (v >= 0x1c) y = 4;
  P.diffToHaltJump = 1;
  P.vertForce = JUMP_MFORCE[y];
  P.vertForceDown = FALL_MFORCE[y];
  P.yf = INIT_MFORCE[y];
  P.vy = PLAYER_YSPD[y];
  G.play(P.size === 0 ? 'jumpBig' : 'jumpSmall');
}
function xPhysics() {
  let y = 0, f = 0;
  if (P.state === 0) {
    y = 1;
    y = 0;                                     // 非水域关卡
    if (lrButtons === P.movingDir) {
      if (abButtons & 0x40) { P.runningTimer = 0x0a; }
      else if (P.runningTimer !== 0) { /* 保持 y=0 */ }
      else { y = 1; f = fastFriction(); }
    } else { y = 1; f = fastFriction(); }
  } else {
    if (P.absSpeed >= 0x19) { y = 0; f = 0; }
    else { y = 1; f = fastFriction(); }
  }
  P.maxLeft = MAX_LEFT[y];
  P.maxRight = MAX_RIGHT[y];
  P.fricLow = FRICTION[f];
  P.fricHigh = 0;
  if (P.facing !== P.movingDir) {
    const v = P.fricLow << 1;
    P.fricHigh = (v >> 8) & 1;
    P.fricLow = v & 0xff;
  }
}
function fastFriction() {
  if (P.runningSpeed !== 0) return 2;
  if (P.absSpeed >= 0x21) return 2;
  return 1;
}
function getPlayerAnimSpeed() {
  const v = P.absSpeed;
  let y;
  if (v >= 0x1c) { P.runningSpeed = v; y = 0; }
  else {
    y = v >= 0x0e ? 1 : 2;
    const joy = (lrButtons | udButtons | (abButtons & 0x40)) & 0x7f;
    if (joy !== 0) {
      if ((joy & 3) !== P.movingDir) {
        if (v < 0x0b) { P.movingDir = P.facing; P.xs = 0; P.xf = 0; P.absSpeed = 0; }
      } else { P.runningSpeed = 0; }
    }
  }
  P.animTimerSet = ANIM_TMR[y];
}
function imposeFriction() {
  const eff = lrButtons & P.collisionBits;
  let dir;
  if (eff === 0) {
    if (P.xs === 0) { P.absSpeed = 0; return; }
    dir = s8(P.xs) > 0 ? -1 : 1;
  } else {
    dir = (eff & 1) ? 1 : -1;
  }
  const amount = ((P.fricHigh << 8) | P.fricLow) & 0xffff;
  let v = ((s8(P.xs) << 8) | P.xf) & 0xffff;
  v = dir > 0 ? (v + amount) & 0xffff : (v - amount) & 0xffff;
  let xs = (v >> 8) & 0xff;
  const xf = v & 0xff;
  if (dir > 0) { if (s8(xs) >= s8(P.maxRight)) xs = P.maxRight; }
  else { if (s8(xs) < s8(P.maxLeft)) xs = P.maxLeft; }
  P.xs = xs; P.xf = xf;
  P.absSpeed = Math.abs(s8(xs));
}
function onGroundStateSub() {
  getPlayerAnimSpeed();
  if (lrButtons) P.facing = lrButtons;
  imposeFriction();
  P.xScroll = moveObjX(P);
}
function lrAir() {
  if (lrButtons) imposeFriction();
  P.xScroll = moveObjX(P);
  if (S.sub === 0x0b) P.vertForce = 0x28;
  movePlayerVertically();
}
function jumpSwimSub() {
  if (s8(P.vy) >= 0) { P.vertForce = P.vertForceDown; }
  else {
    const held = (abButtons & 0x80) & S.prevAB;
    if (!held) {
      const diff = P.jumpOriginY - P.y;
      if (diff >= P.diffToHaltJump) P.vertForce = P.vertForceDown;
    }
  }
  lrAir();
}
function fallingSub() {
  P.vertForce = P.vertForceDown;
  lrAir();
}
function movePlayerVertically() {
  imposeGravity(P, P.vertForce, 4);
}

// ======================= 镜头 =======================
function scrollHandler() {
  let amt = P.xScroll;
  if (S.scrollLock) { return; }
  if (P.x - S.camX < 0x50) return;
  if (P.sideCollisionTimer !== 0) return;
  if (amt <= 0) return;
  let y = amt;
  if (y >= 2) y -= 1;
  if (P.x - S.camX < 0x70) amt = y; else amt = P.xScroll;
  S.camX += amt;
}

// ======================= 玩家背景碰撞 =======================
function playerBGCollision() {
  if (S.sub === 0x0b || S.sub < 4) return;
  if (P.state === 0 || P.state === 3) P.state = 2;
  const yHigh = P.y < 0 ? 0 : 1 + (P.y >> 8);
  if (yHigh !== 1) return;
  P.collisionBits = 0xff;
  if ((P.y & 0xff) >= 0xcf) return;

  const big = P.size === 0 && !P.crouch;
  const headOff = big ? 4 : 18;
  const upperExt = big ? 0x20 : 0x10;

  // ---- 头部 ----
  if (P.y >= upperExt) {
    const px = P.x + 8, py = P.y + headOff;
    const mt = probe(px, py);
    if (mt !== 0) {
      if (isCoinMT(mt)) { takeCoinMTile(px >> 4, (py >> 4) - 2); return; }
      if (s8(P.vy) < 0 && (P.y & 0x0f) >= 4) {
        if (isSolid(mt)) {
          if (mt !== 0x26) G.play('bump');
          P.vy = 1;
        } else if (P.blockBounceTimer !== 0) {
          P.vy = 1;
        } else {
          playerHeadCollision(mt, px >> 4, (py >> 4) - 2);
        }
      }
    }
  }

  // ---- 脚部 ----
  if ((P.y & 0xff) < 0xcf) {
    const lx = P.x + 3, rx = P.x + 12, fy = P.y + 32;
    const l = probe(lx, fy), r = probe(rx, fy);
    let mt = 0;
    if (l !== 0) {
      if (isCoinMT(l)) { takeCoinMTile(lx >> 4, (fy >> 4) - 2); return; }
      mt = l;
    } else if (r !== 0) {
      if (isCoinMT(r)) { takeCoinMTile(rx >> 4, (fy >> 4) - 2); return; }
      mt = r;
    }
    if (mt !== 0 && !isClimb(mt) && s8(P.vy) >= 0 && mt !== 0xc5 && !isHidden(mt)) {
      if ((P.y & 0x0f) >= 5) {
        impedePlayerMove(P.movingDir);
      } else {
        P.y &= 0xf0;
        P.vy = 0; P.yf = 0;
        P.stompChain = 0;
        P.state = 0;
      }
    }
  }

  // ---- 侧面 ----
  const sidePts = big
    ? [[2, 8, 0x20, 0xe4], [2, 24, 0x08, 0xd0], [13, 8, 0x20, 0xe4], [13, 24, 0x08, 0xd0]]
    : [[2, 24, 0x20, 0xe4], [2, 24, 0x08, 0xd0], [13, 24, 0x20, 0xe4], [13, 24, 0x08, 0xd0]];
  let counter = 2;
  for (let i = 0; i < 4; i++) {
    const [dx, dy, lo, hi] = sidePts[i];
    if (i === 2) counter = 1;
    if (P.y < lo || P.y >= hi) continue;
    const px = P.x + dx, py = P.y + dy;
    const mt = probe(px, py);
    if (mt === 0) continue;
    if (i % 2 === 0 && (mt === 0x1c || mt === 0x6b || isClimb(mt))) continue;
    if (isHidden(mt)) continue;
    if (isCoinMT(mt)) { takeCoinMTile(px >> 4, (py >> 4) - 2); return; }
    impedePlayerMove(counter);
    return;
  }
}

function impedePlayerMove(side) {
  const v = s8(P.xs);
  if (side === 2) {                 // 左侧被挡
    if (v >= 1) { P.collisionBits &= ~2; return; }
    P.sideCollisionTimer = 0x10;
    P.xs = 0; P.absSpeed = 0;
    P.x += 1;
    P.collisionBits &= ~2;
  } else {                          // 右侧被挡
    if (v < 0) { P.collisionBits &= ~1; return; }
    P.sideCollisionTimer = 0x10;
    P.xs = 0; P.absSpeed = 0;
    P.x -= 1;
    P.collisionBits &= ~1;
  }
}

function takeCoinMTile(col, row) {
  setMT(col, row, 0);
  giveCoin();
}

// ======================= 顶块 =======================
const BRICK_Q_METATILES = [0xc1, 0xc0, 0x5f, 0x60, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x5b, 0x5c, 0x5d, 0x5e];
const BLOCK_CODE = ['power', 'coin', 'coin', '1up', 'power', 'vine', 'star', 'coin', '1up'];

function blockBumpedChk(mt) {
  const i = BRICK_Q_METATILES.indexOf(mt);
  return i;   // -1 = 未匹配
}

function playerHeadCollision(mt, col, row) {
  const small = P.size !== 0;
  let state = small ? 0x11 : 0x12;
  const idx = blockBumpedChk(mt);
  let finalMT;
  if (idx < 0) {
    finalMT = small ? mt : 0;
  } else {
    state = 0x11;
    finalMT = SMB.MT_EMPTY;
    if (mt === 0x58 || mt === 0x5d) finalMT = mt;
  }
  const b = {
    col, row, state,
    x: (P.x + 8) & 0xf0,
    y: (P.y + (small || P.crouch ? 0x12 : 0x04)) & 0xf0,
    vy: 0xfe, yf: 0, yd: 0,
    finalMT, origMT: mt,
    drawMT: idx >= 0 ? SMB.MT_EMPTY : mt
  };
  if (bounces.length >= 2) bounces.shift();
  bounces.push(b);
  P.blockBounceTimer = 0x10;
  if (state === 0x11) bumpBlock(b, idx);
  else brickShatter(b);
}

function bumpBlock(b, idx) {
  G.play('bump');
  P.vy = 0;
  b.vy = 0xfe;
  if (idx < 0) return;
  const kind = BLOCK_CODE[idx >= 9 ? idx - 5 : idx];
  if (kind === 'coin') {
    // 原版 CoinBlock：跳起的金币 + GiveOneCoin（200 分），不弹飘字
    jumpCoins.push({ x: b.col * 16 + 5, y: 32 + b.row * 16 - 16, vy: 0xfb, yf: 0, yd: 0, state: 1 });
    giveCoin();
  } else if (kind === '1up') {
    spawnPowerUp(b, 3);
  } else if (kind === 'star') {
    spawnPowerUp(b, 2);
  } else if (kind === 'power') {
    spawnPowerUp(b, -1);
  }
}

function brickShatter(b) {
  addScore(50);
  G.play('breakBlock');
  setMT(b.col, b.row, 0);          // 原版：碎砖立刻把该格清空
  b.finalMT = 0;
  b.dead = true;
  chunksFx.push({ x: b.col * 16, y: 32 + b.row * 16, xs: 0xf0, xf: 0, vy: 0xfa, yf: 0, yd: 0, life: 90 });
  chunksFx.push({ x: b.col * 16 + 6, y: 32 + b.row * 16 + 8, xs: 0x10, xf: 0, vy: 0xfc, yf: 0, yd: 0, life: 90 });
}

function updateBounces() {
  for (let i = bounces.length - 1; i >= 0; i--) {
    const b = bounces[i];
    imposeGravity(b, 0x50, 8);
    if ((b.y & 0x0f) < 5) {
      setMT(b.col, b.row, b.finalMT);
      bounces.splice(i, 1);
    }
  }
}

function spawnPowerUp(b, type) {
  if (type < 0) {
    type = P.status >= 2 ? 1 : P.status;   // 小→蘑菇，大→花，火→花
  }
  powerups.push({
    x: b.col * 16, y: 32 + b.row * 16 - 8,
    type, state: 1, grow: 0, xs: 0, xf: 0, vy: 0, yf: 0, yd: 0, dir: 1, prio: true
  });
  G.play('powerAppear');
}

function updatePowerUps() {
  for (let i = powerups.length - 1; i >= 0; i--) {
    const p = powerups[i];
    if (p.state < 0x80) {              // 正在从砖块里长出来
      if ((S.frame & 3) === 0) {
        p.y -= 1;
        p.grow++;
        if (p.grow >= 16) {            // 原版：state 到 $11 时共上升 16 像素
          p.state = 0x80;
          p.xs = 0x10;                 // 1.0 px/帧
          p.dir = 1;
          p.prio = false;
        }
      }
    } else if (p.type !== 1) {              // 原版：花长出后静止不动，只有蘑菇/1UP/星会移动
      moveObjX(p);
      imposeGravity(p, 0x3d, 3);                    // 原版：道具与敌人共用 MoveD_EnemyVertically
      const under = probe(p.x + 8, p.y + 24);        // 原版 ChkUnderEnemy：(X+8, Y+$18)
      // 原版 HandleEToBGCollision：脚下是被顶起的方块（$23）。只有蘑菇/1UP 走 ShroomM 才做 BG 碰撞检测；
      // 星走 EnemyJump（只会重新落地再起跳），花走 RunPUSubs（完全没有 BG 碰撞），故都不适用
      if (under === SMB.MT_BLANK_HIT && (p.type === 0 || p.type === 3)) {
        const bb = bounceAt((p.x + 8) >> 4, ((p.y + 24) >> 4) - 2);
        if (bb) bb.blanked = true;                  // 原版把方块缓冲该格写 $00，避免重复触发
        bumpPowerUpAboveBlock(p);                   // 原版 SetStun；不给分、不播音效，并跳过落地与侧向判定
      } else {
        if (under !== 0 && !ENEMY_NONSOLID(under) && s8(p.vy) >= 0) {
          p.y = (p.y & 0xf0) | 8;                    // 原版 EnemyLanding
          p.vy = 0; p.yf = 0;
        }
        const ahead = probe(p.x + (p.dir === 1 ? 16 : 0), p.y + 20);
        if (ahead !== 0 && !ENEMY_NONSOLID(ahead)) { p.xs = -p.xs; p.dir = -p.dir; }
        if (p.y > 260 || p.x < S.camX - 64 || p.x > S.camX + 320) { powerups.splice(i, 1); continue; }
      }
    }
    // 与玩家接触（原版 PlayerEnemyCollision：偶数帧、state>=6、玩家在屏内、道具完全在屏内）
    if (p.state >= 0x80 || p.grow >= 5) {
      if (S.sub === 8 && (S.frame & 1) === 0 && P.y < 0xd0 &&
          p.x >= S.camX && p.x + 16 <= S.camX + 256) {
        const pb = playerBox();
        if (boxesHit(pb, [p.x + 2, p.y + 9, p.x + 14, p.y + 21])) {   // 道具包围盒 $03
          // 原版 ChkForPUpCollision（$d881）：道具 ID = $2e 时无条件 jmp HandlePowerUpCollision，
          // 不看玩家竖直速度、不看接触方向 —— 从下方直接顶到同样是拾取，不会弹起或反向
          collectPowerUp(p); powerups.splice(i, 1);
        }
      }
    }
  }
}

// 原版 SetStun（$e02f）：道具被顶起的方块弹到 —— 上移 2 像素、竖直速度 -3、方向改为远离玩家、1px/帧
// 原版只写 Enemy_Y_Speed，不动 Enemy_Y_MoveForce / YMF_Dummy，这里同样保留 p.yf / p.yd
// （道具站在地上时 yf 已被落地判定清零，差异仅在亚像素累加器上）
function bumpPowerUpAboveBlock(p) {
  p.state = (p.state & 0xf0) | 0x02;
  p.y -= 2;
  p.vy = 0xfd;                                      // 原版：水域为 $ff，本项目无水域
  const right = p.x - P.x >= 0;                     // 原版 PlayerEnemyDiff：道具 X - 玩家 X
  p.dir = right ? 1 : 2;                            // 原版 Enemy_MovingDir：1=右 2=左
  p.xs = right ? 0x10 : 0xf0;                       // 原版 EnemyBGCXSpdData：$10 / $f0
}

function collectPowerUp(p) {
  // 原版 HandlePowerUpCollision：先弹飘字（默认 1000 分），再按类型处理
  if (p.type === 3) { addFloaterNum(p.x, p.y, 11); G.play('powerUp'); return; }
  addFloaterNum(p.x, p.y, 6);
  G.play('powerUp');
  if (p.type === 2) { P.starTimer = 0x23; return; }
  if (P.status === 0) { P.status = 1; setRoutine(9, 0); return; }   // 小 → 大：PlayerChangeSize
  if (P.status === 1) { P.status = 2; setRoutine(0x0c, 0); }        // 大 → 火焰：PlayerFireFlower
  // 火焰状态再吃花：只有 1000 分
}

// ======================= 敌人 =======================
function spawnEnemies() {
  const right = S.camX + 256;
  const c0 = Math.floor(right / (CHUNK_W * 16));
  const c1 = Math.floor((right + 48) / (CHUNK_W * 16));
  for (let ci = c0; ci <= c1; ci++) {
    const ch = getChunk(ci);
    for (const sp of ch.spawns) {
      if (sp.done) continue;
      const ex = (ci * CHUNK_W + sp.c) * 16;
      if (ex >= right && ex < right + 48) {
        if (enemies.length < 5) {     // 缓冲满时原版不推进数据指针，留待下一帧
          sp.done = true;
          enemies.push({
            type: 'goomba', x: ex, y: sp.r * 16 + 8,
            xs: 0xf8, xf: 0, vy: 0, yf: 0, yd: 0,
            dir: 2, state: 0, flat: false, dead: false, t: 0, intervalTimer: 0
          });
        }
      }
    }
  }
}

function updateEnemies() {
  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    e.t++;
    if (S.intervalTick && e.intervalTimer > 0) e.intervalTimer--;
    if (e.flat) {                       // 被踩扁：原版间隔计时器降到 $0e 时清除
      if (e.intervalTimer === 0x0e) enemies.splice(i, 1);
      continue;
    }
    if (e.dead) {                       // 被顶块/火球击飞：倒立下落，滚出屏幕后清除
      moveObjX(e);
      imposeGravity(e, 0x3d, 3);
      if (e.y > 300 || e.x < S.camX - 80 || e.x > S.camX + 400) enemies.splice(i, 1);
      continue;
    }
    moveObjX(e);
    imposeGravity(e, 0x3d, 3);
    const under = probe(e.x + 8, e.y + 24);          // 原版 ChkUnderEnemy：(X+8, Y+$18)
    if (under === SMB.MT_BLANK_HIT) {                // 原版 HandleEToBGCollision：站在被顶起的方块上
      const bb = bounceAt((e.x + 8) >> 4, ((e.y + 24) >> 4) - 2);
      if (bb) bb.blanked = true;                     // 原版把该格 block buffer 写 0，避免重复触发
      defeatEnemyAboveBlock(e);
      continue;
    }
    if (under !== 0 && !ENEMY_NONSOLID(under) && s8(e.vy) >= 0) {
      e.y = (e.y & 0xf0) | 8;                        // 原版 EnemyLanding
      e.vy = 0; e.yf = 0;
    }
    const ahead = probe(e.x + (e.dir === 1 ? 16 : 0), e.y + 20);   // 原版 DoEnemySideCheck：(X+$00/$10, Y+$14)
    if (ahead !== 0 && !ENEMY_NONSOLID(ahead)) { e.xs = -e.xs; e.dir = e.dir === 1 ? 2 : 1; }
    if (e.y > 300 || e.x < S.camX - 80 || e.x > S.camX + 400) { enemies.splice(i, 1); continue; }
    playerEnemyCollision(e);
  }
}

// 原版 BoundBoxCtrlData + BoundingBoxCore：玩家包围盒 [左上X, 左上Y, 右下X, 右下Y]
function playerBox() {
  if (P.size === 0) {
    return P.crouch ? [P.x + 3, P.y + 20, P.x + 13, P.y + 32]      // 大体型蹲下
                    : [P.x + 2, P.y + 8, P.x + 14, P.y + 32];      // 大体型站立
  }
  return [P.x + 2, P.y + 20, P.x + 14, P.y + 32];                  // 小体型
}
// 原版 PlayerCollisionCore：边缘相接也算碰撞
function boxesHit(a, b) {
  return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

function defeatEnemyAboveBlock(e) {
  // 原版 KillEnemyAboveBlock → ShellOrBlockDefeat → SetStun
  e.dead = true;
  e.y -= 2;
  e.vy = 0xfc; e.yf = 0; e.yd = 0;
  const right = e.x - P.x >= 0;
  e.dir = right ? 1 : 2;
  e.xs = right ? 0x10 : 0xf0;
  addFloaterNum(e.x, e.y, 1);
  G.play('smack');
}

function playerEnemyCollision(e) {
  if (S.sub !== 8) return;
  if ((S.frame & 1) !== 0) return;                       // 原版：仅偶数帧检测
  if (P.y >= 0xd0) return;                               // 原版 CheckPlayerVertical
  if (e.x < S.camX || e.x + 16 > S.camX + 256) return;   // 原版：敌人完全在屏内才检测
  if (!boxesHit(playerBox(), [e.x + 3, e.y + 14, e.x + 13, e.y + 20])) return;   // 板栗仔 SmallBBox = $09
  const stomping = s8(P.vy) > 0 || P.stompTimer !== 0;
  if (stomping) {
    // 原版 HandleStompedShellE：连踩计数 + 踩踏计时器（每帧衰减），$0b 及以上给 1UP
    P.stompChain++;
    addFloaterNum(e.x, e.y, Math.min(P.stompChain + P.stompTimer, 11));
    P.stompTimer++;
    P.vy = 0xfc;
    e.flat = true;
    e.intervalTimer = 0x10;
    e.vy = 0; e.xs = 0;
    G.play('stomp');
  } else {
    injurePlayer();
  }
}

function injurePlayer() {
  if (P.injuryTimer !== 0) return;
  if (P.starTimer !== 0) return;
  if (P.status === 0) { killPlayer(); return; }
  P.status = 0;
  P.injuryTimer = 8;              // 间隔计时器：每 20 帧减 1，共约 160 帧无敌
  G.play('injury');
  setRoutine(0x0a, 1);
}

function killPlayer() {
  P.xs = 0;
  P.vy = 0xfc;
  G.stopMusic();
  G.play('death');
  setRoutine(0x0b, 1);
}

// ======================= 火球 =======================
function processFireballs() {
  if (P.status >= 2 && (abButtons & 0x40) && !(S.prevAB & 0x40)) {
    if (!P.crouch && P.state !== 3 && P.y < 256 && fireballs.length < 2) {
      fireballs.push({
        x: P.x + 4, y: P.y + (P.size === 0 ? 16 : 24),
        xs: P.facing === 1 ? 0x40 : 0xc0, xf: 0,
        vy: 4, yf: 0, yd: 0, explode: 0, t: 0
      });
      P.fireballTimer = 0x0a;
      G.play('fireball');
    }
  }
  for (let i = fireballs.length - 1; i >= 0; i--) {
    const f = fireballs[i];
    f.t++;
    if (f.explode > 0) {
      f.explode--;
      if (f.explode === 0) fireballs.splice(i, 1);
      continue;
    }
    moveObjX(f);
    imposeGravity(f, 0x50, 3);
    const under = probe(f.x + 4, f.y + 8);
    if (under !== 0 && !ENEMY_NONSOLID(under)) {
      if (s8(f.vy) < 0) { f.explode = 12; G.play('fireHit'); continue; }   // 上升时撞到方块底部才爆炸
      f.vy = 0xfd; f.y = f.y & 0xf8;      // 原版：每次落地都反弹，不限次数
    }
    const side = probe(f.x + (f.xs > 0 ? 8 : 0), f.y + 4);
    if (side !== 0 && !ENEMY_NONSOLID(side)) { f.explode = 12; G.play('fireHit'); continue; }
    if (f.x < S.camX - 16 || f.x > S.camX + 272 || f.y > 260) { fireballs.splice(i, 1); continue; }
    for (const e of enemies) {
      if (e.flat || e.dead) continue;
      if (e.x < f.x + 8 && e.x + 16 > f.x && e.y + 8 < f.y + 8 && e.y + 24 > f.y) {
        addFloaterNum(e.x, e.y, 1);            // 原版 GoombaPoints：100 分
        e.dead = true;                          // 原版 ShellOrBlockDefeat：击飞倒立下落
        e.y -= 2;
        e.vy = 0xfd; e.yf = 0; e.yd = 0;
        const right = e.x - P.x >= 0;
        e.dir = right ? 1 : 2;
        e.xs = right ? 0x10 : 0xf0;
        f.explode = 12;
        G.play('fireHit');
        G.play('smack');
        break;
      }
    }
  }
}

// ======================= 特效 =======================
function updateFx() {
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.life--;
    if (f.life === 0x2b && !f.awarded) { f.awarded = true; awardFloater(f.ctrl); }   // 原版：计时器降到 $2b 时结算
    if (f.y >= 0x18) f.y -= 1;                                                       // 原版：每帧上升 1 像素
    if (f.life <= 0) floaters.splice(i, 1);
  }
  for (let i = chunksFx.length - 1; i >= 0; i--) {
    const c = chunksFx[i];
    moveObjX(c);
    imposeGravity(c, 0x50, 6);
    c.life--;
    if (c.life <= 0 || c.y > 260) chunksFx.splice(i, 1);
  }
  for (let i = jumpCoins.length - 1; i >= 0; i--) {
    const c = jumpCoins[i];
    // 原版 ProcJumpCoin：state=1 时持续受重力，下落速度到 $05 后转为飘字对象并计数到 $30 清除
    if (c.state === 1) {
      imposeGravity(c, 0x50, 6);
      if (s8(c.vy) >= 5) c.state = 2;
    } else {
      c.state++;
      if (c.state >= 0x30) jumpCoins.splice(i, 1);
    }
  }
  for (let i = explosions.length - 1; i >= 0; i--) {
    explosions[i].t--;
    if (explosions[i].t <= 0) explosions.splice(i, 1);
  }
}

// ======================= 主流程 =======================
function readInput() {
  const h = G.held;
  abButtons = (h.A ? 0x80 : 0) | (h.B ? 0x40 : 0);
  lrButtons = (h.R ? 1 : 0) | (h.L ? 2 : 0);
  udButtons = (h.U ? 8 : 0) | (h.D ? 4 : 0);
}

function playerCtrlRoutine() {
  if (S.sub !== 0x0b) readInput(); else { abButtons = 0; lrButtons = 0; udButtons = 0; }
  if (udButtons & 4) {
    if (P.state === 0 && lrButtons) { lrButtons = 0; udButtons = 0; }
  }
  // PlayerMovementSubs
  P.crouch = (P.size === 0 && P.state === 0 && (udButtons & 4)) ? 1 : 0;
  playerPhysicsSub();
  if (P.changeSizeFlag === 0) {
    if (P.state === 0) onGroundStateSub();
    else if (P.state === 1) jumpSwimSub();
    else fallingSub();
  }
  if (P.xs !== 0) P.movingDir = s8(P.xs) > 0 ? 1 : 2;
  scrollHandler();
  if (P.x < S.camX) { P.x = S.camX; if (s8(P.xs) < 0) { P.xs = 0; P.absSpeed = 0; } }
  // 掉出屏幕
  if (P.y >= 256) {
    S.scrollLock = 1;
    if (S.sub !== 0x0b && !S.deathStarted) { S.deathStarted = true; G.stopMusic(); G.play('death'); }
    const need = S.sub === 0x0b ? 1024 : 1536;
    if (P.y >= need) S.sub = 6;
  }
}

function decrementTimers() {
  S.intervalTick = false;
  // 原版：TimerControl 非 0 时只递减它本身，其余全部计时器冻结
  if (S.timerControl !== 0) {
    S.timerControl--;
    if (S.timerControl !== 0) return;
  }
  // 每帧计时器（$0780-$0794）
  if (P.animTimer > 0) P.animTimer--;
  if (P.jumpSwimTimer > 0) P.jumpSwimTimer--;
  if (P.runningTimer > 0) P.runningTimer--;
  if (P.blockBounceTimer > 0) P.blockBounceTimer--;
  if (P.sideCollisionTimer > 0) P.sideCollisionTimer--;
  if (P.stompTimer > 0) P.stompTimer--;
  if (S.gameTimerCtrl > 0) S.gameTimerCtrl--;
  if (P.fireballTimer > 0) P.fireballTimer--;
  // 间隔计时器（$0795-$07a3）：每 20 帧递减一次
  S.intervalCtrl--;
  if (S.intervalCtrl < 0) {
    S.intervalCtrl = 0x14;
    S.intervalTick = true;
    if (P.injuryTimer > 0) P.injuryTimer--;
    if (P.starTimer > 0) P.starTimer--;
  }
}

function runGameTimer() {
  if (S.sub < 8) return;
  if (P.y >= 256) return;
  if (S.timerControl !== 0) return;
  if (S.gameTimerCtrl !== 0) return;      // 由 decrementTimers 按帧递减
  S.gameTimerCtrl = 0x18;
  S.gameTimer--;
  // 计时器不再因归零杀死玩家：可以一直减到 -999，再减一次就回到 999
  if (S.gameTimer < -999) S.gameTimer = 999;
}

function colorRotation() {
  if ((S.frame & 7) !== 0) return;
  G.bgPal[3][1] = SMB.COLOR_ROTATE[S.colorRotateOff];
  S.colorRotateOff = (S.colorRotateOff + 1) % 6;
}

function initChangeSize() {
  if (P.changeSizeFlag !== 0) return;
  P.animCtrl = 0;
  P.changeSizeFlag = 1;
  P.size ^= 1;
}

function gameRoutines() {
  switch (S.sub) {
    case 9:      // PlayerChangeSize
      if (S.timerControl === 0xf8) initChangeSize();
      else if (S.timerControl === 0xc4) { S.timerControl = 0; S.sub = 8; }
      break;
    case 0x0a:   // PlayerInjuryBlink
      if (S.timerControl > 0xf0) break;
      if (S.timerControl === 0xf0) { initChangeSize(); break; }   // 原版在 $f0 恰好落入 InitChangeSize
      if (S.timerControl === 0xc8) { S.timerControl = 0; S.sub = 8; break; }
      playerCtrlRoutine();
      break;
    case 0x0c:   // PlayerFireFlower：每 4 帧轮换精灵调色板，$c0 时复位
      if (S.timerControl === 0xc0) { S.timerControl = 0; S.sub = 8; P.sprAttrib &= 0xfc; }
      else P.sprAttrib = (P.sprAttrib & 0xfc) | ((S.frame >> 2) & 3);
      break;
    case 0x0b:   // PlayerDeath
      if (S.timerControl >= 0xf0) break;
      playerCtrlRoutine();
      break;
    case 6:      // PlayerLoseLife
      S.lives -= 1;
      S.mode = 'LIVES';
      S.modeTimer = 150;
      resetLevel();
      break;
    default:     // 8 = 正常控制
      playerCtrlRoutine();
  }
}

function playFrame() {
  if (G.edge.START) {
    S.paused = !S.paused;
    G.play('pause');
    if (S.paused) { G.stopMusic(); } else if (S.sub === 8) { G.startMusic(); }
  }
  if (S.paused) return;
  decrementTimers();
  gameRoutines();
  playerBGCollision();      // 原版由 GameEngine 每帧调用，与当前例程无关
  spawnEnemies();
  processFireballs();
  updateEnemies();
  updatePowerUps();
  updateBounces();
  updateFx();
  runGameTimer();
  colorRotation();
  S.prevAB = abButtons;
  // 清理早已滚出视野的区块
  const cur = Math.floor((S.camX + 128) / (CHUNK_W * 16));
  for (const k of chunks.keys()) if (k < cur - 2) chunks.delete(k);
}

// ======================= 渲染 =======================
function drawMetatile(mt, sx, sy) {
  if (mt === 0) return;
  const pal = mt >> 6;
  const t = SMB.MT[pal][mt & 0x3f];
  if (!t) return;
  // 原版元贴图的 4 字节顺序是列优先：左上、左下、右上、右下
  G.blitBG(sx, sy, t[0], pal);            // 左上
  G.blitBG(sx, sy + 8, t[1], pal);        // 左下
  G.blitBG(sx + 8, sy, t[2], pal);        // 右上
  G.blitBG(sx + 8, sy + 8, t[3], pal);    // 右下
}

function drawPlayfield() {
  G.clearScreen(SMB.BG_COLOR);
  const firstCol = Math.floor(S.camX / 16);
  for (let c = firstCol; c <= firstCol + 17; c++) {
    const sx = c * 16 - S.camX;
    for (let r = 0; r < ROWS; r++) {
      const mt = getMT(c, r);
      if (mt === 0) continue;
      if (bounceAt(c, r)) continue;
      drawMetatile(mt, sx, 32 + r * 16);
    }
  }
  for (const b of bounces) {
    const sx = b.col * 16 - S.camX;
    if (b.dead) continue;
    drawMetatile(b.drawMT, sx, b.y);
  }
  drawHUD();
}

function drawHUD() {
  G.drawText('MARIO', 3, 2, 2);
  G.drawText('WORLD  TIME', 18, 2, 2);
  const s = String(S.score).padStart(6, '0');
  G.drawText(S.score >= 100000 ? s : ' ' + s.slice(1), 2, 3, 2);
  G.drawTileAt(0x2e, 11, 3, 3);
  G.drawTileAt(0x29, 12, 3, 2);
  G.drawText(String(S.coins).padStart(2, '0'), 13, 3, 2);
  G.drawText('1-1', 19, 3, 2);
  // 负数带负号并补满 3 位数字，整体右对齐到原来的 3 位位置
  const tn = S.gameTimer;
  const ts = tn < 0 ? '-' + String(-tn).padStart(3, '0') : String(tn).padStart(3, '0');
  G.drawText(ts, 26 - (ts.length - 3), 3, 2);
}

function drawPlayer() {
  if (S.sub === 6) return;
  if (P.injuryTimer > 0 && (S.frame & 1)) return;
  let offset;
  if (S.sub === 0x0b) offset = 0xb0;
  else if (P.changeSizeFlag) offset = changeSizeOffset();
  else offset = actionOffset();
  const frame = Math.floor(offset / 8);
  const tiles = SMB.PLAYER_GFX[frame];
  const pal = P.sprAttrib & 3;
  // 火焰马里奥换色
  const spPal = P.status >= 2 ? [0x22, 0x37, 0x27, 0x16] : null;
  const hflip = P.facing !== 1;
  // 原版 ChkForPlayerAttrib（$f0e9）：
  //   GameEngineSubroutine == $0b（死亡）或 PlayerGfxOffset == $c8（大站立）
  //       → 第 3、4 行都做「左块清 hflip/vflip、右块置 hflip」
  //   PlayerGfxOffset ∈ {$50 蹲, $b8 小站立, $c0 变大中间帧} → 只做第 4 行
  const special = [];
  if (S.sub === 0x0b || offset === 0xc8) { special[2] = 1; special[3] = 1; }
  else if (offset === 0x50 || offset === 0xb8 || offset === 0xc0) special[3] = 1;
  const sx = P.x - S.camX, sy = P.y;
  if (spPal) {
    const old = G.spPal[0].slice();
    for (let i = 0; i < 4; i++) G.spPal[0][i] = spPal[i];
    G.blitSpritePair(sx, sy, tiles, 4, pal, hflip, false, special);
    for (let i = 0; i < 4; i++) G.spPal[0][i] = old[i];
  } else {
    G.blitSpritePair(sx, sy, tiles, 4, pal, hflip, false, special);
  }
}

function changeSizeOffset() {
  const y = P.animCtrl;
  if ((S.frame & 3) === 0) {
    P.animCtrl++;
    if (P.animCtrl >= 10) { P.animCtrl = 0; P.changeSizeFlag = 0; }
  }
  const i = P.animCtrl;
  if (P.size === 0) {
    return 0xb8 + SMB.CHANGE_SIZE_ADDER[i] * 8;
  }
  const a = SMB.CHANGE_SIZE_ADDER[i + 10];
  return a !== 0 ? 0x88 : 0x28;
}

function actionOffset() {
  // PlayerGfxTblOffsets：大体型 walk=$00 skid=$18 stand=$c8 crouch=$50 jump=$20 throw=$58
  //                       小体型 walk=$60 skid=$78 stand=$b8 jump=$80（小马里奥不会蹲）
  const v = P.absSpeed;
  const small = P.size !== 0;
  let base;
  if (P.state === 1) {
    base = (P.crouch && !small) ? 0x50 : (small ? 0x80 : 0x20);
    P.animCtrl = 0;
  } else if (P.state === 2) {
    base = (small ? 0x60 : 0x00) + P.animCtrl * 8;
  } else {
    if (P.crouch && !small) base = 0x50;
    else if (v === 0 && lrButtons === 0) base = small ? 0xb8 : 0xc8;
    else if (v >= 0x09 && (P.movingDir & P.facing) === 0) base = small ? 0x78 : 0x18;
    else base = (small ? 0x60 : 0x00) + P.animCtrl * 8;
    if (P.animTimer === 0) {
      P.animTimer = P.animTimerSet;
      P.animCtrl++;
      if (P.animCtrl >= 3) P.animCtrl = 0;
    }
  }
  if (P.fireballTimer > 0 && P.size === 0) return 0x58;   // 扔火球帧
  return base;
}

function drawEnemies() {
  for (const e of enemies) {
    const sx = e.x - S.camX, sy = e.y;
    if (sx < -24 || sx > 280) continue;
    if (e.flat) {
      // 原版：踩扁的板栗仔用第三行图块，纵向坐标比行走时高 1 像素；
      // MirrorEnemyGfx（$ec=4）对第三行做：左块垂直翻转，右块垂直+水平翻转
      const t = SMB.GOOMBA_FLAT;
      G.blitSprite(sx, sy + 15, t[4], 3, false, true, false);
      G.blitSprite(sx + 8, sy + 15, t[5], 3, true, true, false);
      continue;
    }
    const t = SMB.GOOMBA_TILES;
    const flip = e.dir === 1;
    for (let k = 0; k < 3; k++) {
      const r = e.dead ? 2 - k : k;              // 原版：击飞后整块倒立
      let a = t[r * 2], b = t[r * 2 + 1], fa = false, fb2 = false;
      if (flip) { const tmp = a; a = b; b = tmp; fa = fb2 = true; }
      G.blitSprite(sx, sy + k * 8, a, 3, fa, e.dead, false);
      G.blitSprite(sx + 8, sy + k * 8, b, 3, fb2, e.dead, false);
    }
  }
}

function drawPowerUps() {
  for (const p of powerups) {
    const sx = p.x - S.camX, sy = p.y + 8;
    const t = SMB.POWERUP_GFX[p.type];
    let attr = SMB.POWERUP_ATTR[p.type];
    if (p.type === 1 || p.type === 2) {
      attr = ((S.frame >> 1) & 3) | (p.prio ? 0x20 : 0);
    }
    const prio = p.prio;
    // 原版 FlipPUpRightSide：只有花(type 1)与星(type 2)翻转右列，蘑菇/1UP 不翻转
    const rh = (p.type === 1 || p.type === 2);
    G.blitSprite(sx, sy, t[0], attr & 3, false, false, prio);
    G.blitSprite(sx + 8, sy, t[1], attr & 3, rh, false, prio);
    G.blitSprite(sx, sy + 8, t[2], attr & 3, false, false, prio);
    G.blitSprite(sx + 8, sy + 8, t[3], attr & 3, rh, false, prio);
  }
}

function drawFx() {
  for (const f of fireballs) {
    const sx = f.x - S.camX, sy = f.y;
    if (f.explode > 0) {
      const idx = f.explode > 8 ? 0 : f.explode > 4 ? 1 : 2;
      G.blitSprite(sx, sy, SMB.EXPLOSION_TILES[idx], 2, false, false, false);
    } else {
      const t = SMB.FIREBALL_TILES[(S.frame >> 2) & 1];
      G.blitSprite(sx, sy, t, 2, false, false, false);
    }
  }
  for (const c of jumpCoins) {
    if (c.state !== 1) continue;
    const sx = c.x - S.camX;
    const idx = [0, 1, 2, 3][(S.frame >> 2) & 3];
    const t = SMB.JUMP_COIN_TILES[idx];
    G.blitSprite(sx, c.y, t, 2, false, false, false);
    G.blitSprite(sx, c.y + 8, t, 2, false, true, false);
  }
  for (const c of chunksFx) {
    G.blitSprite(c.x - S.camX, c.y, SMB.BRICK_CHUNK_TILE, 3, false, false, false);
  }
  for (const f of floaters) {
    const sx = f.x - S.camX, sy = f.y - 8;      // 原版：精灵 Y = 飘字 Y - 8
    G.blitSprite(sx, sy, f.tiles[0], f.pal, false, false, false);
    G.blitSprite(sx + 8, sy, f.tiles[1], f.pal, false, false, false);
  }
  for (const e of explosions) {
    const idx = e.t > 8 ? 0 : e.t > 4 ? 1 : 2;
    G.blitSprite(e.x - S.camX, e.y, SMB.EXPLOSION_TILES[idx], 2, false, false, false);
  }
}

function drawTitle() {
  G.clearScreen(SMB.BLANK_BG);
  G.drawNameTable(G.titleTable);
  // 玩家选择蘑菇图标（1 PLAYER GAME 左侧）
  G.drawTileAt(0xce, 9, 18, 2);
  // TOP- 最高分
  const s = String(S.topScore).padStart(6, '0');
  G.drawText(s, 17, 23, 2);
}

function drawLives() {
  G.clearScreen(SMB.BLANK_BG);
  G.drawText('WORLD', 11, 10, 2);   // 原版 WorldLivesDisplay 写在 $214b（row 10, col 11）
  G.drawText('1-1', 17, 10, 2);
  G.drawTileAt(0x29, 15, 14, 2);
  const n = S.lives;
  if (n < 0) {
    G.drawText('-' + String(Math.abs(n)), 17, 14, 2);
  } else if (n >= 10) {
    G.drawTileAt(SMB.CROWN_TILE, 17, 14, 3);
    G.drawText(String(n - 10), 18, 14, 2);
  } else {
    G.drawText(String(n), 18, 14, 2);
  }
  // 屏幕中央的小马里奥
  // 原版 DrawPlayer_Intermediate（$efa4）：IntermediatePlayerData 给出 Y=$58、X=$60、朝向 $01、属性 $00、4 行，
  // PlayerGfxOffset = $b8（小站立）；画完后单独给第 4 行右侧精灵置 hflip（Sprite_Attributes+32 |= $40）
  const tiles = SMB.PLAYER_GFX[0xb8 / 8];
  G.blitSpritePair(0x60, 0x58, tiles, 4, 0, false, false, [undefined, undefined, undefined, 1]);
}

function render() {
  if (S.mode === 'TITLE') { drawTitle(); return; }
  if (S.mode === 'LIVES') { drawLives(); return; }
  drawPlayfield();
  drawPowerUps();
  drawEnemies();
  drawFx();
  drawPlayer();
}

// ======================= 主循环 =======================
function titleFrame() {
  if (G.edge.START || G.edge.A) {
    G.ensureAudio();
    G.play('start');
    S.mode = 'LIVES';
    S.modeTimer = 150;
    S.score = 0; S.coins = 0; S.lives = 3;
    resetLevel();
  }
}
function livesFrame() {
  S.modeTimer--;
  if (S.modeTimer <= 0 || G.edge.START) {
    S.mode = 'PLAY';
    G.startMusic();          // 原版：关卡开始时播放地面主题
  }
}

let last = 0, acc = 0;
function tick(ts) {
  if (!last) last = ts;
  let dt = ts - last;
  last = ts;
  if (dt > 100) dt = 100;
  acc += dt;
  const step = 1000 / 60;
  let stepped = false;
  while (acc >= step) {
    acc -= step;
    stepped = true;
    G.pollInput();
    S.frame++;
    if (S.mode === 'TITLE') titleFrame();
    else if (S.mode === 'LIVES') livesFrame();
    else playFrame();
  }
  if (stepped) { render(); G.present(); }
  requestAnimationFrame(tick);
}

function boot() {
  const canvas = document.getElementById('screen');
  G.initCanvas(canvas);
  G.initInput(window);
  resetLevel();
  render();
  G.present();
  requestAnimationFrame(tick);
}

window.addEventListener('DOMContentLoaded', boot);
if (document.readyState !== 'loading') boot();
})();
