// 坦克大战 · 各画面：标题、选关、关卡开场、HUD、暂停、GAME OVER、破纪录、演示关
// 逐条对应原版 ROM 反汇编（Battle_City_(J).asm）
'use strict';

const dispNT = new Uint8Array(NT_SIZE);   // 关卡开场转场时实际显示的名称表
let viewNT = NT, viewNT2 = null, viewScroll = 0;

function fillRow(nt, row, tile) {
  for (let x = 0; x < NTW; x++) nt[row * NTW + x] = tile;
  bgDirty = true;
}
function copyRow(dst, src, row) {
  const b = row * NTW;
  for (let x = 0; x < NTW; x++) dst[b + x] = src[b + x];
  bgDirty = true;
}

// ── 标题画面（ROM Draw_TitleScreen，画进下层名称表 NT2）──────────
let titleStep = 0;
function titleDrawStart() {
  titleStep = 0;
  nullNT(NT2);
  BkgPal_Number = 3;
  Scroll_Byte = 0;
  viewNT = NT2; viewNT2 = null; viewScroll = 0;
}
function titleDrawStep() {
  switch (titleStep) {
    case 0:   // 砖块大字 + I- / HI- 分数
      drawBrickStr(NT2, 'BATTLE', 0x1A, 0x2E, 0);
      drawBrickStr(NT2, 'CITY', 0x3C, 0x56, 0);
      writeTiles(NT2, TITLE_TEXT.iDash, 2, 3);
      writeNumStr(NT2, HiScore_1P_String, 1, 4, 3, ASCII_DIGIT_BASE, 0);
      writeTiles(NT2, TITLE_TEXT.hiDash, 11, 3);
      writeNumStr(NT2, HiScore_String, 1, 0x0E, 3, ASCII_DIGIT_BASE, 0);
      break;
    case 1:   // 菜单（已移除 2 PLAYERS，原第 19 行留空）
      writeTiles(NT2, tilesOf('1 PLAYER'), 11, 17);
      writeTiles(NT2, tilesOf('CONSTRUCTION'), 11, 21);
      break;
    case 2:
      writeTiles(NT2, TITLE_TEXT.namcot, 11, 23);
      writeTiles(NT2, tilesOf(TITLE_TEXT.copyright), 4, 25);
      break;
    case 3:
      writeTiles(NT2, tilesOf(TITLE_TEXT.rights), 6, 27);
      break;
  }
  titleStep++;
  return titleStep >= 4;
}

// ROM Null_Upper_NT + Scroll_TitleScrn
function titleScrollInit() {
  nullNT(NT);
  BkgPal_Number = 3;
  Scroll_Byte = 0;
  viewNT = NT; viewNT2 = NT2; viewScroll = 0;
}
function titleScrollStep() {
  Scroll_Byte++;
  viewScroll = Scroll_Byte;
  if (Joypad1_Differ[0] & 0x0C) return true;   // SELECT / START 提前退出
  return Scroll_Byte >= 0xF0;
}

// ROM Title_Screen_Loop
function titleLoopInit() {
  BkgPal_Number = 3;
  nullStatus();
  Tank_X[0] = TITLE_CURSOR_X;
  Tank_Y[0] = TITLE_ITEMS[CursorPos].cursorY;
  Tank_Status[0] = 0x83;
  Seconds_Counter = 0;
  Tank_Type[0] = 0;
  Track_Pos[0] = 0;
  Player_Blink_Timer[0] = 0;
  Player_Blink_Timer[1] = 0;
  Scroll_Byte = 0;
  viewNT = NT2; viewNT2 = null; viewScroll = 0;
}
// 返回 0=继续，1=进演示关，2=开始
function titleLoopStep() {
  if ((Frame_Counter & 3) === 0) Track_Pos[0] ^= 4;
  tanksStatusHandle();
  // ROM 只用 SELECT 移动光标；这里额外兼容方向键 / WASD 的上下键
  const d = Joypad1_Differ[0];
  if (d & (BTN_SELECT | BTN_DOWN)) { CursorPos++; Seconds_Counter = 0; }
  else if (d & BTN_UP) { CursorPos--; if (CursorPos < 0) CursorPos = TITLE_ITEMS.length - 1; Seconds_Counter = 0; }
  if (CursorPos >= TITLE_ITEMS.length) CursorPos = 0;
  Tank_Y[0] = TITLE_ITEMS[CursorPos].cursorY;
  if (Seconds_Counter === 10 && Construction_Flag === 0) return 1;
  if (Joypad1_Differ[0] & BTN_START) return 2;
  return 0;
}

// ── 选关屏（ROM Start_StageSelScrn / FillNT_with_Grey）───────────
let stageSelPhase = 0, stageSelRow = 0;
function stageSelStart() {
  soundStopAll();
  Scroll_Byte = 0;
  Pause_Flag = 0;
  BkgPal_Number = 4;
  stageSelPhase = 0;
  stageSelRow = 0;
  viewNT = NT; viewNT2 = null; viewScroll = 0;
}

// ROM Draw_StageNumString
function drawStageNumString() {
  writeTiles(NT, [0x23, 0x24, 0x25, 0x26, 0x27, 0x11, 0x11], 12, 14);
  byteToNumString(Level_Number);
  writeNumStr(NT, Num_String, 1, 0x0E, 14, DIGIT_TILE_BASE, 0);
}

function stageSelStep() {
  if (stageSelPhase === 0) {          // 上下合拢的灰幕
    fillRow(NT, stageSelRow, TILE_BORDER);
    fillRow(NT, 29 - stageSelRow, TILE_BORDER);
    stageSelRow++;
    if (stageSelRow >= 16) stageSelPhase = 1;
    return false;
  }
  drawStageNumString();
  if (EnterGame_Flag !== 0) return true;
  if (Joypad1_Differ[0] & BTN_START) return true;
  let d = 0;
  if (Joypad1_Differ[0] & BTN_A) d = 1;
  else if (Joypad1_Buttons[0] & BTN_A) { if ((Frame_Counter & 7) === 0) d = 1; }
  else if (Joypad1_Differ[0] & BTN_B) d = -1;
  else if (Joypad1_Buttons[0] & BTN_B) { if ((Frame_Counter & 7) === 0) d = -1; }
  if (d !== 0) {
    Frame_Counter = 0;
    Level_Number += d;
    if (Level_Number >= 0x24) Level_Number = 0x23;
    if (Level_Number <= 0) Level_Number = 1;
  }
  return false;
}

// ── 关卡开场（ROM Start_Level / Copy_AttribToScrnBuff / FillNT_with_Black）
let introPhase = 0, introIdx = 0;
function levelIntroStart() {
  dispNT.set(NT);                       // 选关画面快照
  loadPlayfield();                      // NT = 本关地形（默认无地形 / 建造地形）
  Sound_PlaybackState[SND.BGM_SQ1] = 1;
  Sound_PlaybackState[SND.BGM_TRI] = 1;
  Sound_PlaybackState[SND.BGM_SQ2] = 1;
  introPhase = 0;
  introIdx = 0;
  viewNT = dispNT; viewNT2 = null; viewScroll = 0;
}
function levelIntroStep() {
  if (introPhase === 0) {               // 64 帧逐字节拷贝属性表
    dispNT[ATTR_BASE + introIdx] = NT[ATTR_BASE + introIdx];
    bgDirty = true;
    introIdx++;
    if (introIdx >= 64) { introPhase = 1; introIdx = 0; }
    return false;
  }
  const b = 15 - introIdx;              // 从中间向外展开
  copyRow(dispNT, NT, b);
  copyRow(dispNT, NT, 29 - b);
  introIdx++;
  if (introIdx >= 16) {
    BkgPal_Number = 0;
    viewNT = NT;
    return true;
  }
  return false;
}

// ROM SetUp_LevelVARs
function setUpLevelVars() {
  hideAllBullets();
  nullStatus();
  GameOverStr_Y = 0xF0;
  GameOverStr_Timer = 0;
  if (Player_Lives[0] !== 0) makeRespawn(0);
  if (Player_Lives[1] !== 0) makeRespawn(1);
  Enemy_Reinforce_Count = 20;
  Enemy_Counter = 20;
  Enemy_TypeNumber = 0;
  Seconds_Counter = 0;
  Construction_Flag = 0;
  HQArmour_Timer = 0;
  Player_Blink_Timer[0] = 0;
  Player_Blink_Timer[1] = 0;
  Invisible_Timer[0] = 0;
  Invisible_Timer[1] = 0;
  Respawn_Timer = 0;
  Bonus_X = 0;
  EnemyFreeze_Timer = 0;
  EnemyRespawn_PlaceIndex = 0;
  nullKilledEnmsCount();
  drawReinforcements();
  drawIP();
  drawLevelFlag();
  loadEnemyCount();
  HQ_Status = 0x80;
  Snd_Engine = 1;
  setLoopSlot(SND.ENGINE, true);
  EnterGame_Flag = 1;
  const lvl = Level_Mode === 1 ? 35 : Level_Number;
  Respawn_Delay = (190 - lvl * 4) & 0xFF;
}

// ── HUD（ROM Draw_Reinforcemets / Draw_EmptyTile / Draw_IP / Draw_LevelFlag）
function drawReinforcements() {
  for (let a = 18; a >= 0; a -= 2) writeTiles(NT, TILE_REINFORCE, 29, (a >> 1) + 3);
}
function drawEmptyTile(a) {
  writeTiles(NT, [TILE_BORDER], (a & 1) + 29, (a >> 1) + 3);
}
function drawIP() { writeTiles(NT, TILE_IP, 29, 17); }
function drawLevelFlag() {
  writeTiles(NT, TILE_FLAG_UPPER, 29, 23);
  writeTiles(NT, TILE_FLAG_LOWER, 29, 24);
  byteToNumString(Level_Number);
  writeNumStr(NT, Num_String, 1, 0x19, 25, DIGIT_TILE_BASE, 0);
}

// ROM Draw_Pause
function drawPause() {
  if (Pause_Flag === 0) return;
  if ((Frame_Counter & 0x10) === 0) return;
  Spr_Attrib = 0;
  const tiles = [0x17, 0x19, 0x1B, 0x1D, 0x1F];
  for (let i = 0; i < 5; i++) saveSprToBuffer(tiles[i], 3, 0x64 + i * 8, 0x80);
  Spr_Attrib = 0x20;
}

// ── ROM Draw_Brick_GameOver ───────────────────────────────────────
function brickGameOverStart() {
  nullNT(NT);
  drawBrickStr(NT, 'GAME', 0x3C, 0x46, 0);
  drawBrickStr(NT, 'OVER', 0x3C, 0x78, 0);
  Seconds_Counter = 0;
  sndSet(SND.GAME_OVER1);
  sndSet(SND.GAME_OVER2);
  sndSet(SND.GAME_OVER3);
  viewNT = NT; viewNT2 = null; viewScroll = 0;
}
function brickGameOverStep() {
  if (Joypad1_Differ[0] & 0x0C) return true;
  return Sound_PlaybackState[SND.GAME_OVER1] === 0;
}

// ── ROM Draw_Record_HiScore ───────────────────────────────────────
function recordStart() {
  nullNT(NT);
  drawBrickStr(NT, 'HISCORE', 0x10, 0x32, 0);
  drawBrickDigits(NT, HiScore_String, RECORD_DIGIT_X, RECORD_DIGIT_Y);
  Seconds_Counter = 0;
  sndSet(SND.RECORD_PTS1);
  sndSet(SND.RECORD_PTS2);
  sndSet(SND.RECORD_PTS3);
  viewNT = NT; viewNT2 = null; viewScroll = 0;
}
function recordStep() {
  BkgPal_Number = (Frame_Counter & 3) + 5;    // 调色板 5-8 闪烁
  if (Sound_PlaybackState[SND.RECORD_PTS1] === 0) { BkgPal_Number = 0; return true; }
  return false;
}

// ── 演示关（ROM Load_DemoLevel / Demo_AI / BonusLevel_ButtonCheck）
function loadDemoLevel() {
  Pause_Flag = 1;                    // 演示期间只处理声音槽 0（静音）
  BkgPal_Number = 0;
  initLevelVars();
  Player_Lives[1] = 3;               // 演示关固定两辆玩家坦克
  Scroll_Byte = 0;
  Seconds_Counter = 0;
  Frame_Counter = 0;
  makeGrayFrame(NT);
  loadLevelRows(NT, DEMO_LEVEL_ROWS);
  Level_Number = DEMO_LEVEL_NUMBER;
  Level_Mode = 2;
  drawBrickStr(NT, 'BATTLE', 0x1A, 0x46, 0);
  drawBrickStr(NT, 'CITY', 0x3C, 0x78, 0);
  setUpLevelVars();
  drawNormalHQ(NT);
  TanksOnScreen = 5;
  viewNT = NT; viewNT2 = null; viewScroll = 0;
}

function tankDirButton(st) { return [0x13, 0x43, 0x23, 0x83][st & 3]; }

// ROM Demo_AI：优先吃道具，否则瞄准最近的存活敌人
function demoAI() {
  for (let c = 1; c >= 0; c--) {
    let btn = 0;
    if (Bonus_X !== 0 && BonusPts_TimeCounter === 0) {
      AI_X_Aim = Bonus_X;
      AI_Y_Aim = Bonus_Y;
      btn = tankDirButton(loadAIStatus(c));
    } else {
      for (const off of [2, 4, 3]) {
        const st = Tank_Status[c + off];
        if ((st & 0x80) && st < 0xE0) {
          AI_X_Aim = Tank_X[c + off];
          AI_Y_Aim = Tank_Y[c + off];
          btn = tankDirButton(loadAIStatus(c));
          break;
        }
      }
    }
    Joypad1_Buttons[c] = btn;
    Joypad1_Differ[c] = btn;
    if (Tank_Y[c] >= 0xC8) Joypad1_Differ[c] &= 0xF0;   // 靠近底部时不开火
  }
}

// 返回 null=继续，'title'=回标题循环，'scroll'=重新滚动标题
function demoStep() {
  if (Joypad1_Differ[0] & 0x0C) return 'title';
  demoAI();
  battleLoop();
  bonusDraw();
  tanksStatusHandle();
  drawAllBulletGFX();
  if (levelEndCheck()) return 'scroll';
  return null;
}
