// 坦克大战 · 坦克状态机、移动与碰撞、敌人 AI、精灵绘制分派
// 逐条对应原版 ROM 反汇编（Battle_City_(J).asm）
'use strict';

let AI_X_Aim = 0, AI_Y_Aim = 0;
let Snd_Move = 0, Snd_Engine = 0;

// ── 名称表访问（ROM GetCoord_InTiles / CoordsToRAMPos）────────────
function ntIdx(tx, ty) {
  if (tx < 0 || tx > 31 || ty < 0 || ty > 29) return -1;
  return ty * NTW + tx;
}
function ntTileAt(px, py) {
  const i = ntIdx((px & 0xFF) >> 3, (py & 0xFF) >> 3);
  return i < 0 ? TILE_BORDER : NT[i];
}
function ntSetAt(px, py, v) {
  const i = ntIdx((px & 0xFF) >> 3, (py & 0xFF) >> 3);
  if (i >= 0 && NT[i] !== v) { NT[i] = v; bgDirty = true; }
}
function markHi(tx, ty) { const i = ntIdx(tx, ty); if (i >= 0) NT[i] |= 0x80; }
function clearHi(tx, ty) { const i = ntIdx(tx, ty); if (i >= 0) NT[i] &= 0x7F; }

// ── ROM Null_Status / Rise_TankStatus_Bit ─────────────────────────
function nullStatus() {
  for (let i = 0; i < 8; i++) { Tank_Status[i] = 0; Player_Ice_Status[i] = 0; }
}
function riseStatus(x, a) { Tank_Status[x] = (Tank_Status[x] & 0x0F) | a; }

// ── ROM TanksStatus_Handle / TankDraw_JumpTable ───────────────────
function tanksStatusHandle() {
  for (let c = 0; c < 8; c++) {
    switch (Tank_Status[c] >> 4) {
      case 0: break;
      case 1: drawKillPoints(c); break;
      case 2: drawSmallExplode1(c); break;
      case 3: case 4: drawBigExplode(c); break;
      case 5: case 6: case 7: drawSmallExplode2(c); break;
      case 0xE: case 0xF: drawRespawn(c); break;
      default: operatingTank(c); break;
    }
  }
}

// ROM Draw_Bullet_Ricochet + Draw_Ricochet：$F1 + |(A>>4) - 7| * 4
function ricochetTile(a) {
  return (0xF1 + Math.abs(((a >> 4) & 0x0F) - 7) * 4) & 0xFF;
}

function drawKillPoints(x) {
  Spr_Attrib = 0;
  let tile = 0xF1;
  if (Tank_Type[x] !== 0) tile = (((Tank_Type[x] >> 3) & 0xFC) - 0x10 + 0xB9) & 0xFF;
  drawWholeSpr(tile, 3, Tank_X[x], Tank_Y[x]);
  Spr_Attrib = 0x20;
}

function drawSmallExplode1(x) {
  Spr_Attrib = 0;
  drawWholeSpr(0xF9, 3, Tank_X[x], Tank_Y[x]);
  Spr_Attrib = 0x20;
}

function drawSmallExplode2(x) {
  Spr_Attrib = 0;
  drawWholeSpr(ricochetTile(Tank_Status[x]), 3, Tank_X[x], Tank_Y[x]);
  Spr_Attrib = 0x20;
}

function drawBigExplode(x) {
  Spr_Attrib = 0;
  const base = ((Tank_Status[x] & 0xF0) - 0x30) ^ 0x10;
  const ox = [-8, 8, -8, 8], oy = [-8, -8, 8, 8];
  for (let a = 0; a < 4; a++) {
    drawWholeSpr((base + 0xD1 + a * 4) & 0xFF, 3,
      (Tank_X[x] + ox[a]) & 0xFF, (Tank_Y[x] + oy[a]) & 0xFF);
  }
  Spr_Attrib = 0x20;
}

// ROM OperatingTank
function operatingTank(x) {
  let pal;
  if (x >= 2) {
    if (Tank_Type[x] & 4) pal = 2 + ((Frame_Counter >> 3) & 1);
    else pal = TANK_TYPE_PAL[((Frame_Counter << 2) + Tank_Type[x]) & 7];
  } else {
    if (Player_Blink_Timer[x] !== 0 && (Frame_Counter & 8)) return;
    pal = x;
  }
  const tile = ((Tank_Type[x] & 0xF0) + Track_Pos[x] + (Tank_Status[x] & 3) * 8) & 0xFF;
  drawWholeSpr(tile, pal, Tank_X[x], Tank_Y[x]);
}

// ROM Respawn：$A1 + |(status & 15) - 7| * 2
function drawRespawn(x) {
  let v = (Tank_Status[x] & 0x0F) - 7;
  if (v < 0) v = -v;
  drawWholeSpr((0xA1 + ((v << 1) & 0xFC)) & 0xFF, 3, Tank_X[x], Tank_Y[x]);
}

// ── ROM Motion_Handle ─────────────────────────────────────────────
function motionHandle() {
  if (EnemyFreeze_Timer !== 0 && (Frame_Counter & 63) === 0) EnemyFreeze_Timer--;
  for (let counter = 7; counter >= 0; counter--) {
    const x = counter;
    if (x < 2) {
      if ((Frame_Counter & 1) === 0 && (Frame_Counter & 3) !== 0) continue;
    } else {
      if (EnemyFreeze_Timer !== 0) {
        const st = Tank_Status[x];
        if ((st & 0x80) && st < 0xE0) continue;
      }
      if ((Tank_Type[x] & 0xF0) !== 0xA0 && ((counter ^ Frame_Counter) & 1) === 0) continue;
    }
    statusCore(x);
  }
}

// ROM Status_Core + TankStatus_JumpTable（索引 = status >> 4）
function statusCore(x) {
  switch (Tank_Status[x] >> 4) {
    case 0: return;
    case 1: case 2: case 3: case 4: case 5: case 6: case 7: explodeHandle(x); return;
    case 8: miscStatusHandle(x); return;
    case 9: getRandomStatus(x); return;
    case 0xA: checkTileReach(x); return;
    case 0xB: aimHQ(x); return;
    case 0xC: aimScndPlayer(x); return;
    case 0xD: aimFirstPlayer(x); return;
    case 0xE: loadTank(x); return;
    case 0xF: setRespawn(x); return;
  }
}

// ROM Misc_Status_Handle
function miscStatusHandle(x) {
  if (x < 2) {
    const ice = Player_Ice_Status[x];
    if ((ice & 0x80) && (ice & 0x7F) !== 0) {
      Player_Ice_Status[x] = (ice - 1) & 0xFF;
      Track_Pos[x] ^= 4;
      checkObj(x);
      return;
    }
  }
  const st = (Tank_Status[x] - 4) & 0xFF;
  Tank_Status[x] = st;
  if ((st & 0x0C) === 0) Tank_Status[x] = (st & 0x0F) | 0xA0;
}

// ROM Check_TileReach
function checkTileReach(x) {
  if (x >= 2 && (Tank_X[x] & 7) === 0 && (Tank_Y[x] & 7) === 0) {
    if ((getRandomA() & 0x0F) === 0) { getRandomAim(x); return; }
  }
  checkObj(x);
}

// ROM Compare_Block_X / Compare_Block_Y
function cmpBlock(a, b) {
  a &= 0xFF;
  return a >= b ? (a - 1) & 0xFF : a;
}

// ROM Check_Obj：两个前导角探针
function checkObj(x) {
  const dir = Tank_Status[x] & 3;
  const t1 = (DX[dir] * 8) & 0xFF, t2 = (DY[dir] * 8) & 0xFF;
  const bx = (Tank_X[x] + DX[dir]) & 0xFF, by = (Tank_Y[x] + DY[dir]) & 0xFF;
  if (!probeFree(cmpBlock(bx + t1 + t2, bx), cmpBlock(by + t1 + t2, by))) { blocked(x); return; }
  if (!probeFree(cmpBlock(bx + t1 - t2, bx), cmpBlock(by + t2 - t1, by))) { blocked(x); return; }
  Tank_X[x] = bx; Tank_Y[x] = by;
  Track_Pos[x] ^= 4;
}

function probeFree(px, py) {
  const t = ntTileAt(px, py);
  if (t & 0x80) return false;      // 被坦克占据
  if (t === 0) return true;
  return t >= 0x20;                // 森林 / 冰 / 基地等可通行
}

// ROM GetRnd_CheckObj / CheckTile_Check_Obj
function blocked(x) {
  if (x < 2) { Track_Pos[x] ^= 4; return; }
  if ((getRandomA() & 3) !== 0) {
    riseStatus(x, 0x80);
    Tank_Status[x] |= 8;
    Track_Pos[x] ^= 4;
    return;
  }
  if ((Tank_X[x] & 7) === 0 && (Tank_Y[x] & 7) === 0) riseStatus(x, 0x90);
  Tank_Status[x] ^= 2;
}

// ROM Get_RandomStatus
function getRandomStatus(x) {
  if ((getRandomA() & 1) === 0) { getRandomAim(x); return; }
  const st = (getRandomA() & 1) ? (Tank_Status[x] + 1) & 0xFF : (Tank_Status[x] - 1) & 0xFF;
  Tank_Status[x] = (st & 3) | 0xA0;
}

// ROM Get_RandomAim
function getRandomAim(x) {
  let a = Respawn_Delay >> 2;
  if (a < Seconds_Counter) { riseStatus(x, 0xB0); return; }
  a >>= 1;
  if (a >= Seconds_Counter) { Tank_Status[x] = (getRandomA() & 3) | 0xA0; return; }
  let target = 0xD0;                                   // 攻 1P
  if (Tank_Status[0] === 0) target = 0xC0;             // 1P 不在场上 → 攻 2P
  else if ((x & 1) && Tank_Status[1] !== 0) target = 0xC0;
  riseStatus(x, target);
}

// ROM Aim_HQ / Aim_ScndPlayer / Aim_FirstPlayer
function aimHQ(x) { AI_X_Aim = 0x78; AI_Y_Aim = 0xD8; Tank_Status[x] = loadAIStatus(x); }
function aimScndPlayer(x) { AI_X_Aim = Tank_X[1]; AI_Y_Aim = Tank_Y[1]; Tank_Status[x] = loadAIStatus(x); }
function aimFirstPlayer(x) { AI_X_Aim = Tank_X[0]; AI_Y_Aim = Tank_Y[0]; Tank_Status[x] = loadAIStatus(x); }

// ROM Relation_To_Byte：>0 → 1，<0 → $FF，=0 → 0
function relationToByte(v) { return v > 0 ? 1 : (v < 0 ? 0xFF : 0); }

// ROM Load_AI_Status
function loadAIStatus(x) {
  // ROM：Relation_To_Byte 返回 $FF 后 CLC / ADC #1 在 8 位下回绕成 $00，
  // 所以 fx / fy 只会是 0 / 1 / 2。这里必须掩回 8 位，否则 $FF+1 = 256 会让
  // AI_STATUS[idx] 取到 undefined，写进 Uint8Array 变成 0 —— 坦克会瞬间消失：
  // 不爆炸、不减敌人数、也没有碰撞体积。
  const fx = (relationToByte(AI_X_Aim - Tank_X[x]) + 1) & 0xFF;
  const fy = (relationToByte(AI_Y_Aim - Tank_Y[x]) + 1) & 0xFF;
  let idx = fy * 3 + fx;
  let second;
  if (x >= 2) second = (getRandomA() & 1) !== 0;
  else second = (((x * 2) ^ Seconds_Counter) & 2) !== 0;
  if (second) idx += 9;
  return AI_STATUS[idx];
}

// ROM Explode_Handle
function explodeHandle(x) {
  let st = (Tank_Status[x] - 1) & 0xFF;
  Tank_Status[x] = st;
  if ((st & 0x0F) !== 0) return;
  st = (st - 0x10) & 0xFF;
  if (st !== 0) {
    Tank_Status[x] = (st === 0x10 ? (st | 6) : (st | 3)) & 0xFF;
    return;
  }
  Tank_Status[x] = 0;
  if (x >= 2) { Enemy_Counter--; return; }
  // 本作设定：生命数归零不算失败，可以为负；死亡也不降武器等级（等级存在 Player_Type）。
  Player_Lives[x]--;
  makeRespawn(x);
}

// ROM Ice_Detect：标记坦克占据的图块 bit7，并检测玩家脚下是否冰面
function iceDetect() {
  for (let c = 7; c >= 0; c--) {
    const st = Tank_Status[c];
    if (!(st & 0x80) || st >= 0xE0) continue;
    const tx = ((Tank_X[c] - 8) & 0xFF) >> 3, ty = ((Tank_Y[c] - 8) & 0xFF) >> 3;
    const i = ntIdx(tx, ty);
    if (i < 0) continue;
    NTAddr_Coord_Lo[c] = i & 0xFF;
    NTAddr_Coord_Hi[c] = (i >> 8) & 3;
    if (c < 2) {
      const j = ntIdx(tx + 1, ty + 1);
      if (j >= 0 && NT[j] === TILE_ICE) Player_Ice_Status[c] |= 0x80;
      else Player_Ice_Status[c] &= 0x7F;
    }
    markHi(tx + 1, ty + 1);
    if ((Tank_X[c] & 7) === 0) { NTAddr_Coord_Hi[c] |= 0x80; markHi(tx, ty + 1); }
    if ((Tank_Y[c] & 7) === 0) { NTAddr_Coord_Hi[c] |= 0x40; markHi(tx + 1, ty); }
  }
}

// ROM HideHiBit_Under_Tank
function hideHiBitUnderTank() {
  for (let c = 7; c >= 0; c--) {
    const st = Tank_Status[c];
    if (!(st & 0x80) || st >= 0xE0) continue;
    const i = ((NTAddr_Coord_Hi[c] & 3) << 8) | NTAddr_Coord_Lo[c];
    const tx = i & 31, ty = i >> 5;
    clearHi(tx + 1, ty + 1);
    if (NTAddr_Coord_Hi[c] & 0x80) clearHi(tx, ty + 1);
    if (NTAddr_Coord_Hi[c] & 0x40) clearHi(tx + 1, ty);
  }
}

// ROM Ice_Move
function iceMove() {
  if ((Frame_Counter & 1) === 0 && (Frame_Counter & 3) !== 0) return;
  for (let x = 1; x >= 0; x--) {
    const st = Tank_Status[x];
    if (!(st & 0x80) || st >= 0xE0) continue;
    if (Player_Blink_Timer[x] !== 0) { Player_Blink_Timer[x]--; setIdle(x); continue; }
    const ice = Player_Ice_Status[x];
    if ((ice & 0x80) && (ice & 0x10)) { setIdle(x); continue; }
    const d = buttonToDir(Joypad1_Buttons[x]);
    if (d < 0) { setIdle(x); continue; }
    if ((ice & 0x80) && (ice & 0x1F) === 0) {
      Player_Ice_Status[x] = 0x9C;
      sndSet(SND.ICE);
    }
    const cur = Tank_Status[x] & 3;
    if (cur !== d && (cur ^ 2) !== d) {
      Tank_X[x] = ((Tank_X[x] + 4) & 0xF8) & 0xFF;
      Tank_Y[x] = ((Tank_Y[x] + 4) & 0xF8) & 0xFF;
    }
    Tank_Status[x] = 0xA0 | d;
  }
}
function setIdle(x) { Tank_Status[x] = (Tank_Status[x] & 0x0F) | 0x88; }

// ROM Set_Respawn / Load_Tank
function setRespawn(x) {
  Tank_Status[x] = (Tank_Status[x] + 1) & 0xFF;
  if ((Tank_Status[x] & 0x0F) === 0x0E) Tank_Status[x] = 0xE0;
}
function loadTank(x) {
  Tank_Status[x] = (Tank_Status[x] + 1) & 0xFF;
  if ((Tank_Status[x] & 0x0F) === 0x0E) loadNewTank(x);
}

// ROM Make_Respawn
function makeRespawn(x) {
  Tank_Type[x] = 0;
  if (x < 2) {
    Tank_X[x] = P_SPAWN_X[x];
    Tank_Y[x] = P_SPAWN_Y[x];
    Player_Blink_Timer[x] = 0;
  } else {
    EnemyRespawn_PlaceIndex = (EnemyRespawn_PlaceIndex + 1) & 0xFF;
    if (EnemyRespawn_PlaceIndex === 3) EnemyRespawn_PlaceIndex = 0;
    Tank_X[x] = E_SPAWN_X[EnemyRespawn_PlaceIndex];
    Tank_Y[x] = E_SPAWN_Y;
    const r = Enemy_Reinforce_Count;
    if (r === 3 || r === 10 || r === 17) { Tank_Type[x] = 4; Bonus_X = 0; }
  }
  Tank_Status[x] = 0xF0;
  drawTSABlock(NT, 0x0F, Tank_X[x], Tank_Y[x]);
}

// ROM Load_New_Tank
function loadNewTank(x) {
  Tank_Status[x] = RESPAWN_STATUS[x];
  if (x < 2) {
    Invisible_Timer[x] = 3;
    Tank_Type[x] = Player_Type[x];
  } else {
    let guard = 0;
    while (Enemy_Count[Enemy_TypeNumber] === 0 && guard++ < 8) {
      Enemy_TypeNumber++;
      if (Enemy_TypeNumber > 3) { Enemy_TypeNumber = 3; break; }
    }
    Enemy_Count[Enemy_TypeNumber]--;
    const lvl = Level_Mode !== 0 ? 35 : Level_Number;
    let a = ENEMY_TYPE_ROM[lvl - 1][Enemy_TypeNumber];   // ROM: (lvl-1)*4 + Enemy_TypeNumber
    if (a === 0xE0) a |= 3;
    Tank_Type[x] = (a | Tank_Type[x]) & 0xFF;
    if (Tank_Type[x] === 0xE7) Tank_Type[x] = 0xE4;
  }
  Track_Pos[x] = 0;
}

// ROM Respawn_Handle
function respawnHandle() {
  if (Respawn_Timer !== 0) { Respawn_Timer--; return; }
  if (Enemy_Reinforce_Count === 0) return;
  // ROM：LDA TanksOnScreen / STA Counter，从 TanksOnScreen 起逐槽下扫，Counter 减到 1 时停手。
  // 1P 的 TanksOnScreen = 5，因此敌方槽位是 5 / 4 / 3 / 2 共 4 辆（ROM 注释：screen can have 4 enemies）。
  let counter = TanksOnScreen;
  for (;;) {
    if (Tank_Status[counter] === 0) {
      Respawn_Timer = Respawn_Delay;
      makeRespawn(counter);
      Enemy_Reinforce_Count--;
      drawEmptyTile(Enemy_Reinforce_Count);
      return;
    }
    counter--;
    if (counter === 1) return;
  }
}

// ROM Play_Snd_Move / Detect_Motion
function detectMotion(x) {
  return (Joypad1_Buttons[x] & 0xF0) !== 0 && Tank_Status[x] !== 0;
}
function setLoopSlot(slot, on) {
  if (on) { if (Sound_PlaybackState[slot] === 0) Sound_PlaybackState[slot] = 1; }
  else Sound_PlaybackState[slot] = 0;
}
function playSndMove() {
  if (Snd_Move !== 0) {
    if (!detectMotion(0) && !detectMotion(1)) { Snd_Move = 0; setLoopSlot(SND.MOVE, false); }
  } else {
    if (detectMotion(0) || detectMotion(1)) { Snd_Move = 1; setLoopSlot(SND.MOVE, true); }
  }
}

// ROM Draw_Player_Lives（本作只有 1P）。ROM 把负数钳成 0；本作设定允许生命数为负，
// 所以负数原样显示：负号写在数字左侧，整串右对齐到第 30 列（与 ROM 的前导零跳过一致）。
function drawPlayerLives() {
  writeTiles(NT, [TILE_LIFE_ICON], 29, 18);
  const v = Player_Lives[0] - 1;
  byteToNumString(v < 0 ? -v : v);
  const digits = [];
  if (Num_String[5] !== 0) digits.push(Num_String[5]);
  digits.push(Num_String[6]);
  const col = 31 - digits.length;
  if (v < 0) writeTiles(NT, [NES_TILE_OVERRIDE['-']], col - 1, 18);
  for (let i = 0; i < digits.length; i++) writeTiles(NT, [digits[i] + DIGIT_TILE_BASE], col + i, 18);
}

// ROM Swap_Pal_Colors：水面调色板每 32 帧交替
function swapPalColors() {
  const f = Frame_Counter & 0x3F;
  if (f === 0) BkgPal_Number = 2;
  else if (f === 0x20) BkgPal_Number = 1;
}
