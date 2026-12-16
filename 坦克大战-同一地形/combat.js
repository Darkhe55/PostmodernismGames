// 坦克大战 · 子弹、道具、基地、战斗主循环
// 逐条对应原版 ROM 反汇编（Battle_City_(J).asm）
'use strict';

// ── ROM AllBulletsStatus_Handle / BulletStatus_Handle ─────────────
function allBulletsStatusHandle() {
  for (let c = 9; c >= 0; c--) {
    switch (Bullet_Status[c] >> 4) {
      case 0: break;
      case 1: case 2: case 3: makeRicochet(c); break;
      case 4: bulletMove(c); break;
    }
  }
}

function moveBulletCoord(c, d) {
  Bullet_X[c] = (Bullet_X[c] + DX[d] * 2) & 0xFF;
  Bullet_Y[c] = (Bullet_Y[c] + DY[d] * 2) & 0xFF;
}

// ROM Bullet_Move：每帧 2 像素，属性 bit0 置位则 4 像素
function bulletMove(c) {
  const d = Bullet_Status[c] & 3;
  moveBulletCoord(c, d);
  if (Bullet_Property[c] & 1) moveBulletCoord(c, d);
}

// ROM Make_Ricochet：$33 → $23 → $13 → 0，每帧 3 帧
function makeRicochet(c) {
  let st = (Bullet_Status[c] - 1) & 0xFF;
  Bullet_Status[c] = st;
  if ((st & 0x0F) !== 0) return;
  st = ((st & 0xF0) - 0x10) & 0xFF;
  if (st !== 0) st |= 3;
  Bullet_Status[c] = st;
}

// ── ROM Draw_All_BulletGFX ────────────────────────────────────────
function drawAllBulletGFX() {
  for (let c = 9; c >= 0; c--) {
    const k = Bullet_Status[c] >> 4;
    if (k === 0) continue;
    if (k === 4) {
      saveSprToBuffer((0xB1 + (Bullet_Status[c] & 3) * 2) & 0xFF, 2,
        (Bullet_X[c] - 5) & 0xFF, Bullet_Y[c]);
    } else {
      drawWholeSpr(ricochetTile((Bullet_Status[c] + 0x40) & 0xFF), 3,
        Bullet_X[c], Bullet_Y[c]);
    }
  }
}

// ── ROM Bullet_Fly_Handle：两次地形判定 ───────────────────────────
function bulletFlyHandle() {
  for (let c = 9; c >= 0; c--) {
    if ((Bullet_Status[c] & 0xF0) !== 0x40) continue;
    if (Bullet_Property[c] === 0 && ((c ^ Frame_Counter) & 1) === 0) continue;
    const d = Bullet_Status[c] & 3;
    const ax = Math.abs(DX[d]), ay = Math.abs(DY[d]);
    const bx = Bullet_X[c], by = Bullet_Y[c];
    if ((bx >> 3) !== 0) {
      bulletToObjectImpact(c, bx, by, (bx + ay * 4) & 0xFF, (by + ax * 4) & 0xFF);
    }
    const p2x = (bx - ay) & 0xFF, p2y = (by - ax) & 0xFF;
    if ((p2x >> 3) !== 0) {
      bulletToObjectImpact(c, p2x, p2y, (bx - ay * 5) & 0xFF, (by - ax * 5) & 0xFF);
    }
  }
}

function armouredWall(c) { if (c < 2) sndSet(SND.ARMOUR_RICOCHET_WALL); }

// ROM BulletToObject_Impact_Handle
function bulletToObjectImpact(c, tilePxX, tilePxY, sprX, sprY) {
  let temp = 1;
  if (sprY & 4) temp <<= 2;
  if (sprX & 4) temp <<= 1;
  const i = ntIdx((tilePxX & 0xFF) >> 3, (tilePxY & 0xFF) >> 3);
  if (i < 0) return 0;
  const tile = NT[i];
  if (((temp | 0xF0) & tile) === 0) return 0;          // Check_Object 为 0：空地
  if ((tile & 0xFC) === 0xC8 && HQ_Status !== 0) {     // 命中基地
    HQ_Status = 0x27;
    sndSet(SND.HQ_EXPLODE);
    sndSet(SND.PLAYER_EXPLODE);
    drawDestroyedHQ(NT);
    Bullet_Status[c] = 0x33;
    return 0;
  }
  if (tile >= 0x12) return 0;                           // 水 / 森林 / 冰 / 坦克占据：穿过
  Bullet_Status[c] = 0x33;
  if (tile === 0x11) { armouredWall(c); return 0; }
  if (Bullet_Property[c] & 2) {                         // 穿甲弹：整格清除
    NT[i] = 0; bgDirty = true;
    sndSet(SND.BRICK_RICOCHET);
    return 0;
  }
  if (tile === 0x10) { armouredWall(c); return 0; }
  if (c < 2) sndSet(SND.BRICK_RICOCHET);
  NT[i] = tile & (~temp & 0xFF);                        // 只清掉命中的那个砖象限
  bgDirty = true;
  return 1;
}

// ── ROM BulletToBullet_Impact_Handle：只检查 0/1/8/9 号子弹 ───────
function bulletToBulletImpact() {
  for (let c = 9; c >= 0; c--) {
    if (c & 6) continue;
    if ((Bullet_Status[c] & 0xF0) !== 0x40) continue;
    for (let c2 = 9; c2 >= 0; c2--) {
      if ((c & 7) === (c2 & 7)) continue;
      if ((Bullet_Status[c2] & 0xF0) !== 0x40) continue;
      if (Math.abs(Bullet_X[c2] - Bullet_X[c]) >= 6) continue;
      if (Math.abs(Bullet_Y[c2] - Bullet_Y[c]) >= 6) continue;
      Bullet_Status[c] = 0;
      Bullet_Status[c2] = 0;
    }
  }
}

// ── ROM BulletToTank_Impact_Handle ────────────────────────────────
function bulletToTankImpact() {
  // 敌方子弹命中玩家（子弹 2..7）
  for (let x = 1; x >= 0; x--) {
    const st = Tank_Status[x];
    if (!(st & 0x80) || st >= 0xE0) continue;
    for (let y = 7; y >= 2; y--) {
      if ((Bullet_Status[y] & 0xF0) !== 0x40) continue;
      if (Math.abs(Bullet_X[y] - Tank_X[x]) >= 10) continue;
      if (Math.abs(Bullet_Y[y] - Tank_Y[x]) >= 10) continue;
      Bullet_Status[y] = 0x33;
      if (Invisible_Timer[x] !== 0) { Bullet_Status[y] = 0; continue; }
      Tank_Status[x] = 0x73;
      sndSet(SND.PLAYER_EXPLODE);
      // 本作设定：死亡不降武器等级，武器等级存在 Player_Type，这里不清零。
      // Tank_Type[x] 仍要清零，否则 drawKillPoints 会取到错误图块；
      // loadNewTank 会用 Tank_Type[x] = Player_Type[x] 把等级恢复回来。
      Tank_Type[x] = 0;
    }
  }
  // 玩家子弹命中敌人（子弹 0/1/8/9）
  for (let x = 7; x >= 2; x--) {
    const st = Tank_Status[x];
    if (!(st & 0x80) || st >= 0xE0) continue;
    for (let c2 = 9; c2 >= 0; c2--) {
      if (c2 & 6) continue;
      if ((Bullet_Status[c2] & 0xF0) !== 0x40) continue;
      if (Math.abs(Bullet_X[c2] - Tank_X[x]) >= 10) continue;
      if (Math.abs(Bullet_Y[c2] - Tank_Y[x]) >= 10) continue;
      Bullet_Status[c2] = 0x33;
      if (Tank_Type[x] & 4) bonusAppearHandle();
      if (Tank_Type[x] === 0xE4) Tank_Type[x]--;
      if ((Tank_Type[x] & 3) === 0) {
        Tank_Status[x] = 0x73;
        sndSet(SND.ENEMY_EXPLODE);
        const k = (Tank_Type[x] >> 5) - 4;
        const who = c2 & 1;
        if (who === 0) Enmy_KlledBy1P_Count[k]++; else Enmy_KlledBy2P_Count[k]++;
        if (Level_Mode !== 2) {
          numToNumString(KILL_PTS[k]);
          addScoreTo(who === 0 ? HiScore_1P_String : HiScore_2P_String);
          addLife();
        }
      } else {
        Tank_Type[x]--;
        sndSet(SND.ARMOUR_RICOCHET_TANK);
      }
    }
  }
  // 友军伤害：冻结并闪烁最长 200 帧
  for (let x = 1; x >= 0; x--) {
    const st = Tank_Status[x];
    if (!(st & 0x80) || st >= 0xE0) continue;
    for (let c2 = 9; c2 >= 0; c2--) {
      if (c2 & 6) continue;
      if ((Bullet_Status[c2] & 0xF0) !== 0x40) continue;
      if (((x ^ c2) & 1) === 0) continue;
      if (Math.abs(Bullet_X[c2] - Tank_X[x]) >= 10) continue;
      if (Math.abs(Bullet_Y[c2] - Tank_Y[x]) >= 10) continue;
      Bullet_Status[c2] = 0x33;
      if (Invisible_Timer[x] !== 0) { Bullet_Status[c2] = 0; continue; }
      if (Player_Blink_Timer[x] !== 0) continue;
      if (Level_Mode === 2) continue;
      Player_Blink_Timer[x] = 0xC8;
      break;
    }
  }
}

// ── ROM Make_Shot ─────────────────────────────────────────────────
function makeShot(x) {
  if (Bullet_Status[x] !== 0) return;
  if (x < 2) sndSet(SND.SHOOT);              // 敌人开火无声
  const d = Tank_Status[x] & 3;
  Bullet_Status[x] = 0x40 | d;
  Bullet_X[x] = (Tank_X[x] + DX[d] * 8) & 0xFF;
  Bullet_Y[x] = (Tank_Y[x] + DY[d] * 8) & 0xFF;
  Bullet_Property[x] = 0;
  const t = Tank_Type[x] & 0xF0;
  if (t === 0) return;
  if (t === 0xC0) { Bullet_Property[x] = 1; return; }
  if (t === 0x60) { Bullet_Property[x] = 3; return; }
  if (t & 0x80) return;
  Bullet_Property[x] = 1;                   // 玩家 1~2 星：快速弹
}

// ROM Make_Player_Shot：A/B 边沿触发；2 星坦克可连发两弹
function makePlayerShot() {
  for (let x = 1; x >= 0; x--) {
    const st = Tank_Status[x];
    if (!(st & 0x80) || st >= 0xE0) continue;
    if ((Joypad1_Differ[x] & 3) === 0) continue;
    if ((Tank_Type[x] & 0xC0) === 0x40 && Bullet_Status[x] !== 0) {
      if (Bullet_Status[x + 8] !== 0) continue;
      Bullet_Status[x + 8] = Bullet_Status[x];
      Bullet_X[x + 8] = Bullet_X[x];
      Bullet_Y[x + 8] = Bullet_Y[x];
      Bullet_Property[x + 8] = Bullet_Property[x];
      Bullet_Status[x] = 0;
    }
    makeShot(x);
  }
}

// ROM Make_Enemy_Shot：冻结时不出手，随机 1/32 概率开火
function makeEnemyShot() {
  if (EnemyFreeze_Timer !== 0) return;
  for (let x = 7; x >= 2; x--) {
    const st = Tank_Status[x];
    if (!(st & 0x80) || st >= 0xE0) continue;
    if ((getRandomA() & 0x1F) === 0) makeShot(x);
  }
}

// ── ROM HQ_Handle ─────────────────────────────────────────────────
function hqHandle() {
  if (HQArmour_Timer !== 0 && (Frame_Counter & 0x0F) === 0) {
    let normal = false;
    if ((Frame_Counter & 63) === 0) {
      HQArmour_Timer--;
      if (HQArmour_Timer === 0) normal = true;
    }
    if (normal) hqRestoreArea();
    else if (HQArmour_Timer < 4) {
      if (Frame_Counter & 0x10) drawArmourHQ(NT); else hqRestoreArea();
    }
  }
  if (HQ_Status === 0 || (HQ_Status & 0x80)) return;
  HQ_Status--;
  let idx = Math.abs((HQ_Status >> 2) - 5);
  idx = Math.abs(idx - 5);
  hqExplodeFrame(idx);
}

function hqExplodeFrame(idx) {
  switch (idx) {
    case 1: drawWholeSpr(0xF1, 3, 0x78, 0xD8); break;
    case 2: drawWholeSpr(0xF5, 3, 0x78, 0xD8); break;
    case 3: drawWholeSpr(0xF9, 3, 0x78, 0xD8); break;
    case 4: hqBigExplode(0x00); break;
    case 5: hqBigExplode(0x10); break;
    default: break;
  }
}
function hqBigExplode(base) {
  drawWholeSpr((0xD1 + base) & 0xFF, 3, 0x70, 0xD0);
  drawWholeSpr((0xD5 + base) & 0xFF, 3, 0x80, 0xD0);
  drawWholeSpr((0xD9 + base) & 0xFF, 3, 0x70, 0xE0);
  drawWholeSpr((0xDD + base) & 0xFF, 3, 0x80, 0xE0);
}

// ── ROM Invisible_Timer_Handle：护盾 ──────────────────────────────
function invisibleTimerHandle() {
  for (let x = 1; x >= 0; x--) {
    if (Invisible_Timer[x] === 0) continue;
    if ((Frame_Counter & 63) === 0) Invisible_Timer[x]--;
    drawWholeSpr((0x29 + ((Frame_Counter & 2) << 1)) & 0xFF, 2, Tank_X[x], Tank_Y[x]);
  }
}

// ── ROM Bonus_Appear_Handle ───────────────────────────────────────
function bonusAppearHandle() {
  sndSet(SND.BONUS_APPEARS);
  for (let guard = 0; guard < 64; guard++) {
    Bonus_X = BONUS_COORDS[getRandomA() & 3];
    Bonus_Y = BONUS_COORDS[getRandomA() & 3];
    Bonus_Number = 0xFF;
    BonusPts_TimeCounter = 0;
    bonusHandle();                      // 试算：不能刷在玩家身上
    if (BonusPts_TimeCounter === 0) break;
  }
  Bonus_Number = BONUS_TYPES[getRandomA() & 7];
  BonusPts_TimeCounter = 0;
}

// ── ROM Bonus_Handle + Bonus_JumpTable ────────────────────────────
function bonusHandle() {
  if (Bonus_X === 0) return;
  if (BonusPts_TimeCounter !== 0) return;
  for (let tn = 1; tn >= 0; tn--) {
    const st = Tank_Status[tn];
    if (!(st & 0x80) || st >= 0xE0) continue;
    if (Math.abs(Tank_X[tn] - Bonus_X) >= 12) continue;
    if (Math.abs(Tank_Y[tn] - Bonus_Y) >= 12) continue;
    BonusPts_TimeCounter = BONUS_PTS_FRAMES;
    if (Bonus_Number & 0x80) return;
    if (Level_Mode !== 2) {
      numToNumString(BONUS_PTS);
      addScoreTo(tn === 0 ? HiScore_1P_String : HiScore_2P_String);
      addLife();
      sndSet(SND.BONUS_TAKEN);
    }
    applyBonus(Bonus_Number, tn);
    return;
  }
}

function applyBonus(n, x) {
  switch (n) {
    case 0: Invisible_Timer[x] = 10; break;                   // 头盔
    case 1: EnemyFreeze_Timer = 10; break;                   // 怀表
    case 2:                                                  // 铲子
      if (HQ_Status & 0x80) { hqSaveArea(); drawArmourHQ(NT); HQArmour_Timer = 20; }
      break;
    case 3:                                                  // 星星
      if (Player_Type[x] !== 0x60) { Player_Type[x] += 0x20; Tank_Type[x] = Player_Type[x]; }
      break;
    case 4:                                                  // 手雷
      sndSet(SND.ENEMY_EXPLODE);
      for (let y = 7; y >= 2; y--) {
        const st = Tank_Status[y];
        if (!(st & 0x80) || st >= 0xE0) continue;
        Tank_Status[y] = 0x73;
        Tank_Type[y] = 0;
      }
      break;
    case 5:                                                  // 命
      Player_Lives[x]++;
      sndSet(SND.ANCILLARY_LIFE1);
      sndSet(SND.ANCILLARY_LIFE2);
      break;
    default: break;                                          // 手枪：原版未使用
  }
}

// ── ROM Bonus_Draw ────────────────────────────────────────────────
function bonusDraw() {
  if (Bonus_X === 0) return;
  let tile;
  if (BonusPts_TimeCounter !== 0) {
    BonusPts_TimeCounter--;
    if (BonusPts_TimeCounter === 0) { Bonus_X = 0; return; }
    tile = 0x3B;
  } else {
    if ((Frame_Counter & 8) === 0) return;
    tile = (0x81 + Bonus_Number * 4) & 0xFF;
  }
  Spr_Attrib = 0;
  drawWholeSpr(tile, 2, Bonus_X, Bonus_Y);
  Spr_Attrib = 0x20;
}

// ── ROM GameOver_Str_Move_Handle / Draw_Fixed_GameOver ────────────
const GO_DX = [0, 0xFF, 0, 1];
const GO_DY = [0xFF, 0, 1, 0];
function gameOverStrMoveHandle() {
  if (GameOverStr_Timer === 0) return;
  if (Level_Mode === 2) return;
  if ((Frame_Counter & 0x0F) === 0) {
    GameOverStr_Timer--;
    if (GameOverStr_Timer === 0) GameOverStr_Y = 0xF0;
  }
  if (GameOverStr_Timer >= 10) {
    GameOverStr_X = (GameOverStr_X + GO_DX[GameOverScroll_Type]) & 0xFF;
    GameOverStr_Y = (GameOverStr_Y + GO_DY[GameOverScroll_Type]) & 0xFF;
  }
  Spr_Attrib = 0;
  drawWholeSpr(0x79, 3, GameOverStr_X, GameOverStr_Y);
  drawWholeSpr(0x7D, 3, (GameOverStr_X + 0x10) & 0xFF, GameOverStr_Y);
  Spr_Attrib = 0x20;
}

// ── ROM Battle_Loop ───────────────────────────────────────────────
function battleLoop() {
  iceDetect();
  iceMove();
  motionHandle();
  hideHiBitUnderTank();
  allBulletsStatusHandle();
  hqHandle();
  invisibleTimerHandle();
  makePlayerShot();
  makeEnemyShot();
  respawnHandle();
  bulletFlyHandle();
  bulletToBulletImpact();
  bulletToTankImpact();
  bonusHandle();
  gameOverStrMoveHandle();
  playSndMove();
  drawPlayerLives();
  swapPalColors();
}

// ── ROM LevelEnd_Check ────────────────────────────────────────────
function levelEndCheck() {
  // 本作设定：生命数归零不算失败，只有基地被毁才结束本关
  if (HQ_Status === 0) {
    GameOverStr_X = 0x70;
    GameOverStr_Y = 0xF0;
    GameOverScroll_Type = 0;
    GameOverStr_Timer = 0x11;
    Frame_Counter = 0;
    return true;
  }
  return Enemy_Counter === 0;
}

// ── ROM Load_Enemy_Count / Hide_All_Bullets / Null_KilledEnms_Count
function loadEnemyCount() {
  const lvl = Level_Mode !== 0 ? 35 : Level_Number;
  for (let k = 0; k < 4; k++) Enemy_Count[k] = ENEMY_COUNT_ROM[lvl - 1][k];
}
function hideAllBullets() { for (let i = 0; i < 10; i++) Bullet_Status[i] = 0; }
function nullKilledEnmsCount() {
  for (let i = 0; i < 4; i++) { Enmy_KlledBy1P_Count[i] = 0; Enmy_KlledBy2P_Count[i] = 0; }
}
