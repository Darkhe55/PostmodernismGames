// 坦克大战 · 全局状态、名称表地形模型、建造模式
'use strict';

// ── 名称表缓冲（960 图块 + 64 属性字节）───────────────────────────
const NT = new Uint8Array(NT_SIZE);      // 游戏画面（ROM 上层名称表）
const NT2 = new Uint8Array(NT_SIZE);     // 标题画面（ROM 下层名称表）
let customNT = null;                     // 建造模式保存的地形，null 表示从未建造

// ── 帧与全局状态 ──────────────────────────────────────────────────
let Frame_Counter = 0, Seconds_Counter = 0;
let Pause_Flag = 0;
let BkgPal_Number = -1;
let Scroll_Byte = 0;
let Level_Number = 1, Level_Mode = 0, EnterGame_Flag = 0;
let CursorPos = 0, Construction_Flag = 0;
let TanksOnScreen = 5;
let HQ_Status = 0x80, HQArmour_Timer = 0;
let EnemyFreeze_Timer = 0;
let Respawn_Timer = 0, Respawn_Delay = 190;
let Enemy_Reinforce_Count = 0, Enemy_Counter = 0;
let Enemy_TypeNumber = 0;
let EnemyRespawn_PlaceIndex = 0;
let Bonus_X = 0, Bonus_Y = 0, Bonus_Number = 0, BonusPts_TimeCounter = 0;
let GameOverStr_X = 0x70, GameOverStr_Y = 0xF0, GameOverStr_Timer = 0, GameOverScroll_Type = 0;
let Random_Lo = 0x5A, Random_Hi = 0x37;
const zp = new Uint8Array(256);          // 零页镜像，供 ROM 式 RNG 取值

// ── 实体数组（8 辆坦克、10 发子弹）────────────────────────────────
const Tank_X = new Uint8Array(8), Tank_Y = new Uint8Array(8);
const Tank_Status = new Uint8Array(8), Tank_Type = new Uint8Array(8);
const Track_Pos = new Uint8Array(8);
const Player_Ice_Status = new Uint8Array(8);
const Player_Blink_Timer = new Uint8Array(8);
const Invisible_Timer = new Uint8Array(8);
const Player_Type = new Uint8Array(8);
const NTAddr_Coord_Lo = new Uint8Array(8), NTAddr_Coord_Hi = new Uint8Array(8);
const Bullet_X = new Uint8Array(10), Bullet_Y = new Uint8Array(10);
const Bullet_Status = new Uint8Array(10), Bullet_Property = new Uint8Array(10);
const Enemy_Count = new Uint8Array(4);
const Enmy_KlledBy1P_Count = new Uint8Array(4);
const Enmy_KlledBy2P_Count = new Uint8Array(4);
const Player_Lives = [0, 0];             // ROM Player1_Lives 数组：0=1P 1=2P
const AddLife_Flag = [0, 0];

// ── 分数串（7 位十进制 + 0xFF 结尾，下标 6 为个位）────────────────
const HiScore_1P_String = new Uint8Array(8);
const HiScore_2P_String = new Uint8Array(8);
const HiScore_String = new Uint8Array(8);
const Temp_1PPts_String = new Uint8Array(8);
const Temp_2PPts_String = new Uint8Array(8);
const Num_String = new Uint8Array(8);

// ── 手柄（1=A 2=B 4=SELECT 8=START 10=上 20=下 40=左 80=右）──────
const BTN_A = 1, BTN_B = 2, BTN_SELECT = 4, BTN_START = 8;
const BTN_UP = 0x10, BTN_DOWN = 0x20, BTN_LEFT = 0x40, BTN_RIGHT = 0x80;
const Joypad1_Buttons = new Uint8Array(2);
const Joypad1_Differ = new Uint8Array(2);
let keyMask = 0;
let keyLatch = 0;   // 本帧内按下过的键：保证按下与抬起落在同一帧时也能读到

function readJoypads() {
  const mask = (keyMask | keyLatch) & 0xFF;
  keyLatch = 0;
  Joypad1_Differ[0] = mask & ~Joypad1_Buttons[0] & 0xFF;
  Joypad1_Buttons[0] = mask;
  Joypad1_Differ[1] = 0;
  Joypad1_Buttons[1] = 0;
}

// ROM Button_To_DirectionIndex：优先级 右 > 左 > 下 > 上
function buttonToDir(btn) {
  if (btn & BTN_RIGHT) return 3;
  if (btn & BTN_LEFT) return 1;
  if (btn & BTN_DOWN) return 2;
  if (btn & BTN_UP) return 0;
  return -1;
}

// ── RNG（ROM Get_Random_A）────────────────────────────────────────
function syncZp() {
  // 镜像 ROM 零页布局，让 Get_Random_A 的 zp[Random_Hi] 取到真实游戏状态
  zp[0x0A] = Seconds_Counter;
  zp[0x0B] = Frame_Counter;
  zp[0x0F] = Random_Lo;
  zp[0x10] = Random_Hi;
  zp[0x45] = HQArmour_Timer;
  zp[0x46] = Level_Mode;
  zp[0x51] = Player_Lives[0];
  zp[0x52] = Player_Lives[1];
  zp[0x62] = BonusPts_TimeCounter;
  zp[0x66] = AddLife_Flag[0];
  zp[0x67] = AddLife_Flag[1];
  zp[0x68] = HQ_Status;
  zp[0x6C] = TanksOnScreen;
  zp[0x6D] = Pause_Flag;
  zp[0x6F] = Player_Blink_Timer[0];
  zp[0x70] = Player_Blink_Timer[1];
  for (let i = 0; i < 4; i++) {
    zp[0x73 + i] = Enmy_KlledBy1P_Count[i];
    zp[0x77 + i] = Enmy_KlledBy2P_Count[i];
    zp[0x8A + i] = Enemy_Count[i];
  }
  zp[0x7F] = Enemy_Reinforce_Count;
  zp[0x80] = Enemy_Counter;
  zp[0x82] = Respawn_Timer;
  zp[0x84] = Respawn_Delay;
  zp[0x85] = Level_Number;
  zp[0x86] = Bonus_X;
  zp[0x87] = Bonus_Y;
  zp[0x88] = Bonus_Number;
  zp[0x8E] = Enemy_TypeNumber;
  for (let i = 0; i < 8; i++) {
    zp[0x8F + i] = Tank_X[i];
    zp[0x97 + i] = Tank_Y[i];
    zp[0x9F + i] = Tank_Status[i];
    zp[0xA7 + i] = Tank_Type[i];
    zp[0xAF + i] = Track_Pos[i];
    zp[0xDF + i] = NTAddr_Coord_Lo[i];
    zp[0xE7 + i] = NTAddr_Coord_Hi[i];
  }
  for (let i = 0; i < 10; i++) {
    zp[0xB7 + i] = Bullet_X[i];
    zp[0xC1 + i] = Bullet_Y[i];
    zp[0xCB + i] = Bullet_Status[i];
    zp[0xD5 + i] = Bullet_Property[i];
  }
}

function getRandomA() {
  Random_Hi = (Random_Hi + 1) & 0xFF;
  Random_Lo = (Random_Lo * 7 + Seconds_Counter + zp[Random_Hi]) & 0xFF;
  return Random_Lo;
}

// ── 名称表基础操作 ────────────────────────────────────────────────
function nullNT(nt) { nt.fill(0); bgDirty = true; }

// ROM Make_GrayFrame：全屏灰框 + 26×26 黑色场地，属性全 0
function makeGrayFrame(nt) {
  nt.fill(TILE_BORDER, 0, NT_TILES);
  nt.fill(0, ATTR_BASE, NT_SIZE);
  for (let ty = FIELD_TY; ty < FIELD_TY + FIELD_TH; ty++)
    for (let tx = FIELD_TX; tx < FIELD_TX + FIELD_TW; tx++) nt[ty * NTW + tx] = TILE_EMPTY;
  bgDirty = true;
}

// ROM Draw_TSABlock：把一个 16×16 地块写进名称表并更新属性
function drawTSABlock(nt, block, px, py) {
  const b = block & 0x0F;
  const tx = px >> 3, ty = py >> 3;
  const pal = TSA_PAL[b];
  const q = ((ty & 2) ? 2 : 0) + ((tx & 2) ? 1 : 0);
  const mask = [0xFC, 0xF3, 0xCF, 0x3F][q];
  // ROM TSA_Pal_Ops：属性字节序号 = ((Y*2) & $F8) + (X>>2) = (Y>>2)*8 + (X>>2)
  const ai = ATTR_BASE + ((ty >> 2) << 3) + (tx >> 2);
  nt[ai] = (nt[ai] & mask) | ((pal * 0x55) & (~mask & 0xFF));
  const t = TSA[b];
  const bx = tx & 0xFE, by = ty & 0xFE;
  nt[by * NTW + bx] = t[0];
  nt[by * NTW + bx + 1] = t[1];
  nt[(by + 1) * NTW + bx] = t[2];
  nt[(by + 1) * NTW + bx + 1] = t[3];
  bgDirty = true;
}

// ── 基地 ──────────────────────────────────────────────────────────
function drawHQRows(nt, rows) {
  for (let r = 0; r < rows.length; r++)
    for (let c = 0; c < rows[r].length; c++) nt[(HQ_ROW + r) * NTW + HQ_COL + c] = rows[r][c];
  bgDirty = true;
}

function drawNormalHQ(nt) {
  drawHQRows(nt, HQ_NORMAL);
  nt[HQ_ATTR_A] = 0;
  nt[HQ_ATTR_B] &= 0xCC;
  bgDirty = true;
}

function drawArmourHQ(nt) {
  drawHQRows(nt, HQ_ARMOUR);
  nt[HQ_ATTR_A] = 0x3F;
  nt[HQ_ATTR_B] = (nt[HQ_ATTR_B] & 0xCC) | 0x33;
  bgDirty = true;
}

function drawNakedHQ(nt) {
  for (let r = 0; r < 2; r++)
    for (let c = 0; c < 2; c++) nt[(HQ_EAGLE_ROW + r) * NTW + HQ_EAGLE_COL + c] = HQ_NAKED[r][c];
  nt[HQ_ATTR_A] &= 0x3F;
  bgDirty = true;
}

function drawDestroyedHQ(nt) {
  for (let r = 0; r < 2; r++)
    for (let c = 0; c < 2; c++) nt[(HQ_EAGLE_ROW + r) * NTW + HQ_EAGLE_COL + c] = HQ_DEAD[r][c];
  bgDirty = true;
}

// 铲子道具：保存基地 6×4 区域原状，到期后原样恢复（默认关卡即「无围墙」）
let hqSaved = null;
function hqSaveArea() {
  hqSaved = new Uint8Array(HQ_W * HQ_H + 2);
  for (let r = 0; r < HQ_H; r++)
    for (let c = 0; c < HQ_W; c++) hqSaved[r * HQ_W + c] = NT[(HQ_ROW + r) * NTW + HQ_COL + c];
  hqSaved[HQ_W * HQ_H] = NT[HQ_ATTR_A];
  hqSaved[HQ_W * HQ_H + 1] = NT[HQ_ATTR_B];
}
function hqRestoreArea() {
  if (!hqSaved) { drawNormalHQ(NT); return; }
  for (let r = 0; r < HQ_H; r++)
    for (let c = 0; c < HQ_W; c++) NT[(HQ_ROW + r) * NTW + HQ_COL + c] = hqSaved[r * HQ_W + c];
  NT[HQ_ATTR_A] = hqSaved[HQ_W * HQ_H];
  NT[HQ_ATTR_B] = hqSaved[HQ_W * HQ_H + 1];
  bgDirty = true;
}

// ── 砖块大字（ROM Draw_Char / Draw_BrickStr）───────────────────────
function drawBrickChar(nt, code, blockX, blockY) {
  if (!chrReady) return;
  const glyph = glyphPlane0(code & 0xFF);
  for (let r = 0; r < 8; r++) {
    const y = blockY + 4 + r * 4;
    const ty = y >> 3;
    for (let c = 0; c < 8; c++) {
      const x = blockX + c * 4;
      const tx = x >> 3;
      const idx = ty * NTW + tx;
      const t = nt[idx];
      if (t & 0xF0) continue;                  // 只改砖图块
      const qbit = 1 << (((y & 4) ? 2 : 0) + ((x & 4) ? 1 : 0));
      const on = (glyph[r] >> (7 - c)) & 1;
      nt[idx] = on ? (t | qbit) : (t & (~qbit & 0xFF));
    }
  }
  bgDirty = true;
}

function drawBrickStr(nt, text, blockX, blockY, charBase) {
  const base = charBase || 0;
  for (let i = 0; i < text.length; i++) {
    drawBrickChar(nt, text.charCodeAt(i) + base, blockX, blockY);
    blockX += 0x20;
  }
}

// 破纪录画面的数字串：前导 0 每位右移 32 像素
function drawBrickDigits(nt, str, blockX, blockY) {
  let i = 0, x = blockX;
  while (str[i] === 0) { i++; x += 0x20; }
  for (;;) {
    const v = str[i];
    if (v >= 0x80) break;
    drawBrickChar(nt, v + ASCII_DIGIT_BASE, x, blockY);
    x += 0x20;
    i++;
  }
}

// ── 文本写入名称表 ────────────────────────────────────────────────
function tilesOf(str) {
  const a = [];
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    a.push(NES_TILE_OVERRIDE[ch] !== undefined ? NES_TILE_OVERRIDE[ch] : str.charCodeAt(i));
  }
  a.push(0xFF);
  return a;
}

function writeStr(nt, ptr, from, col, row, charBase) {
  let y = from, x = col;
  const base = charBase || 0;
  let changed = false;
  for (;;) {
    const b = ptr[y];
    if (b === undefined || b === 0xFF) break;
    const v = b >= 0x80 ? b : (b + base) & 0xFF;
    if (x >= 0 && x < NTW) {
      const i = row * NTW + x;
      if (nt[i] !== v) { nt[i] = v; changed = true; }
    }
    x++; y++;
  }
  if (changed) bgDirty = true;
}

// ROM PtrToNonzeroStrElem + Save_Str_To_ScrBuffer：跳过前导 0 并同步右移列号
function writeNumStr(nt, ptr, from, col, row, charBase, tmpBase) {
  let y = from, x = col;
  while (ptr[y] === 0) { y++; x++; }
  if (ptr[y] === 0xFF) {
    const back = tmpBase ? 1 : 2;
    for (let k = 0; k < back; k++) { if (y > from) { y--; x--; } }
  }
  writeStr(nt, ptr, y, x, row, charBase);
}

function writeTiles(nt, tiles, col, row) { writeStr(nt, tiles, 0, col, row, 0); }

// ── 分数 ──────────────────────────────────────────────────────────
function null8Bytes(str) { str.fill(0, 0, 7); str[7] = 0xFF; }

// ROM Num_To_NumString：0 → 1000；否则高半字节写第 4 位、低半字节写第 5 位
function numToNumString(v) {
  null8Bytes(Num_String);
  if (v === 0) { Num_String[3] = 1; return; }
  Num_String[5] = v & 0x0F;
  Num_String[4] = (v >> 4) & 0x0F;
}

// ROM ByteTo_Num_String：两位十进制，写第 5、6 位
function byteToNumString(v) {
  null8Bytes(Num_String);
  while (v >= 10) { v -= 10; Num_String[5]++; }
  Num_String[6] = v;
}

// ROM Add_Score：把 Num_String 逐位加到目标串
function addScoreTo(str) {
  let x = 6, y = 6, carry = 0;
  for (;;) {
    let a = Num_String[y] + str[x] + carry;
    if (a >= 10) { a -= 10; carry = 1; } else carry = 0;
    str[x] = a;
    x--; y--;
    if (y < 0) break;
  }
}

// ROM Add_Life：基地完好、每局一次、分数 >= 20000 时奖一条命
function addLife() {
  if (HQ_Status !== 0x80) return;
  if (AddLife_Flag[0]) return;
  if (HiScore_1P_String[2] < 2) return;
  Player_Lives[0]++;
  AddLife_Flag[0] = 1;
  sndSet(SND.ANCILLARY_LIFE1);
  sndSet(SND.ANCILLARY_LIFE2);
}

// ROM Update_HiScore：返回是否刷新纪录（本作无 2P）
function updateHiScore() {
  for (let x = 0; x < 7; x++) {
    if (HiScore_1P_String[x] !== HiScore_String[x]) {
      if (HiScore_1P_String[x] > HiScore_String[x]) {
        for (let i = 0; i < 7; i++) HiScore_String[i] = HiScore_1P_String[i];
        return true;
      }
      return false;
    }
  }
  return false;
}

// ROM Init_Level_VARs（本作在开始单人游戏时显式调用）
function initLevelVars() {
  Player_Type[0] = 0; Player_Type[1] = 0;
  AddLife_Flag[0] = 0; AddLife_Flag[1] = 0;
  EnterGame_Flag = 0;
  Player_Lives[0] = START_LIVES;
  Player_Lives[1] = 0;
  EnemyRespawn_PlaceIndex = 0;
  Level_Number = 1;
  Level_Mode = 0;
}

function nullBothHiScore() {
  null8Bytes(HiScore_1P_String);
  null8Bytes(HiScore_2P_String);
}

// ── 关卡地形装载 ──────────────────────────────────────────────────
function loadLevelRows(nt, rows) {
  for (let r = 0; r < 13; r++)
    for (let c = 0; c < 13; c++)
      drawTSABlock(nt, DEMO_CHAR_MAP[rows[r][c]], 16 + c * 16, 16 + r * 16);
}

// 默认关卡：空场地 + 裸基地；建造模式地形：每关都从保存的地形重建
function loadPlayfield() {
  makeGrayFrame(NT);
  if (customNT) NT.set(customNT);
  drawNakedHQ(NT);
  hqSaved = null;
}

// ── 建造模式（ROM Construction / Move_Tank / Check_BorderReach）────
let BkgOccurence_Flag = 0, Joypad_Delay = 0, TSA_BlockNumber = 0;

function constructionEnter() {
  viewNT = NT; viewNT2 = null; viewScroll = 0;   // ROM Construction 显示 NT0
  if (customNT) NT.set(customNT);
  else { makeGrayFrame(NT); drawNormalHQ(NT); }
  nullStatus();
  Tank_X[0] = 0x10; Tank_Y[0] = 0x18;
  Tank_Status[0] = 0x84;
  Tank_Type[0] = 0;
  Spr_Attrib = 0;
  Track_Pos[0] = 0;
  BkgOccurence_Flag = 0;
  Joypad_Delay = 0;
  TSA_BlockNumber = 0;
  Scroll_Byte = 0;
  Player_Blink_Timer[0] = 0; Player_Blink_Timer[1] = 0;
  checkBorderReach();
  bgDirty = true;
}

function checkBorderReach() {
  if (Tank_X[0] >= 0xD8) Tank_X[0] = 0xD8;
  if (Tank_X[0] < 0x18) Tank_X[0] = 0x18;
  if (Tank_Y[0] >= 0xD8) Tank_Y[0] = 0xD8;
  if (Tank_Y[0] < 0x18) Tank_Y[0] = 0x18;
}

function moveConstructionTank() {
  if (Joypad1_Buttons[0] & 0xF0) {
    Joypad_Delay++;
    BkgOccurence_Flag = 0;
    if (Joypad_Delay === 0x14) {
      Joypad_Delay = 0x0F;
      const d = buttonToDir(Joypad1_Buttons[0]);
      if (d >= 0) { Tank_X[0] += DX[d] * 16; Tank_Y[0] += DY[d] * 16; }
    } else if (Joypad1_Differ[0] & 0xF0) {
      const d = buttonToDir(Joypad1_Differ[0]);
      if (d >= 0) { Tank_X[0] += DX[d] * 16; Tank_Y[0] += DY[d] * 16; }
    }
  } else {
    Joypad_Delay = 0;
  }
  checkBorderReach();
}

function constructionStep() {
  moveConstructionTank();
  if (Frame_Counter & 0x10) tanksStatusHandle();

  if ((Joypad1_Buttons[0] & 0xF0) === 0) {
    if (Joypad1_Differ[0] & BTN_A) {
      if (!BkgOccurence_Flag) BkgOccurence_Flag = 1;
      else { TSA_BlockNumber++; if (TSA_BlockNumber === 0x0E) TSA_BlockNumber = 0; }
      drawTSABlock(NT, TSA_BlockNumber, Tank_X[0], Tank_Y[0]);
    } else if (Joypad1_Differ[0] & BTN_B) {
      if (!BkgOccurence_Flag) BkgOccurence_Flag = 1;
      else { TSA_BlockNumber--; if (TSA_BlockNumber === 0xFF) TSA_BlockNumber = 0x0D; }
      drawTSABlock(NT, TSA_BlockNumber, Tank_X[0], Tank_Y[0]);
    }
  }
  if (Joypad1_Buttons[0] & 0x03) drawTSABlock(NT, TSA_BlockNumber, Tank_X[0], Tank_Y[0]);

  if (Joypad1_Differ[0] & BTN_START) {
    Spr_Attrib = 0x20;
    Construction_Flag++;
    customNT = new Uint8Array(NT_SIZE);
    customNT.set(NT);
    // 建造模式下光标坦克不属于地形，保存前清掉它的状态
    nullStatus();
    return true;
  }
  return false;
}
