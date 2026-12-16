// 坦克大战 · 结算屏（ROM Draw_Pts_Screen / Draw_Pts_Screen_Template / Draw_Tank_Column）
'use strict';

const TALLY_INTRO = 0, TALLY_TYPE_INIT = 1, TALLY_COUNT = 2, TALLY_COUNT_WAIT = 3,
      TALLY_TYPE_GAP = 4, TALLY_TOTAL = 5, TALLY_TOTAL2 = 6, TALLY_END = 7;
let tallyPhase = 0, tallyTimer = 0, tallyType = 0, tallyEndCount = 0;
let BrickChar_X = 0, BrickChar_Y = 0;
let TotalEnmy_KilledBy1P = 0, TotalEnmy_KilledBy2P = 0;

// ROM Fill_Attrib_Table
function fillAttribTable(nt) {
  const A = ATTR_BASE;
  for (let i = 0; i < 4; i++) nt[A + i] = 0x50;
  for (let i = 4; i < 8; i++) nt[A + i] = 0xA0;
  for (const i of [8, 9, 10, 13, 14, 15]) nt[A + i] = 0x50;
  for (const i of [16, 17, 18, 21, 22, 23]) nt[A + i] = 0x0A;
  for (const i of [48, 49, 50, 53, 54, 55]) nt[A + i] = 0x05;
  bgDirty = true;
}

// ROM Draw_Pts_Screen_Template（本作只有 1P，不画 II- / 右箭头 / 右侧 PTS）
function drawPtsTemplate(nt) {
  writeTiles(nt, tilesOf('HIkSCORE'), 8, 3);
  writeNumStr(nt, HiScore_String, 1, 0x12, 3, ASCII_DIGIT_BASE, 1);
  writeTiles(nt, tilesOf('STAGE'), 12, 5);
  byteToNumString(Level_Number);
  writeNumStr(nt, Num_String, 1, 0x0E, 5, ASCII_DIGIT_BASE, 1);
  writeTiles(nt, tilesOf('^kPLAYER'), 3, 7);
  writeNumStr(nt, HiScore_1P_String, 1, 5, 9, ASCII_DIGIT_BASE, 1);
  for (const r of [0x0C, 0x0F, 0x12, 0x15]) {
    writeTiles(nt, [TILE_ARROW_LEFT], 0x0E, r);
    writeTiles(nt, tilesOf('PTS'), 8, r);
  }
  writeTiles(nt, [0x5C, 0x5C, 0x5C, 0x5C, 0x5C, 0x5C, 0x5C, 0x5C], 0x0C, 0x16);
  writeTiles(nt, tilesOf('TOTAL'), 6, 0x17);
}

// ROM Draw_Tank_Column
function drawTankColumn() {
  const ys = [0x64, 0x7C, 0x94, 0xAC];
  const ts = [0x80, 0xA0, 0xC0, 0xE0];
  for (let i = 0; i < 4; i++) drawWholeSpr(ts[i], 2, 0x81, ys[i]);
}

function tallyStart() {
  nullNT(NT2);
  fillAttribTable(NT2);
  BkgPal_Number = 3;
  drawPtsTemplate(NT2);
  TotalEnmy_KilledBy1P = 0;
  TotalEnmy_KilledBy2P = 0;
  for (let i = 0; i < 4; i++) {
    TotalEnmy_KilledBy1P += Enmy_KlledBy1P_Count[i];
    TotalEnmy_KilledBy2P += Enmy_KlledBy2P_Count[i];
  }
  tallyType = 0;
  tallyPhase = TALLY_INTRO;
  tallyTimer = 30;
  viewNT = NT2; viewNT2 = null; viewScroll = 0;
}

// 返回 true 表示结算结束
function tallyStep() {
  drawTankColumn();
  switch (tallyPhase) {
    case TALLY_INTRO:
      if (--tallyTimer <= 0) tallyPhase = TALLY_TYPE_INIT;
      break;
    case TALLY_TYPE_INIT:
      null8Bytes(Temp_1PPts_String);
      null8Bytes(Temp_2PPts_String);
      BrickChar_X = 0;
      BrickChar_Y = 0;
      tallyPhase = TALLY_COUNT;
      break;
    case TALLY_COUNT: {
      let endCount = 0;
      numToNumString(KILL_PTS[tallyType]);
      if (Enmy_KlledBy1P_Count[tallyType] !== 0) {
        sndSet(SND.PTS_COUNT1);
        sndSet(SND.PTS_COUNT2);
        Enmy_KlledBy1P_Count[tallyType]--;
        BrickChar_X++;
        addScoreTo(Temp_1PPts_String);
        endCount = 1;
        addLife();
      }
      const row = tallyType * 3 + 0x0C;
      writeNumStr(NT2, HiScore_1P_String, 1, 5, 9, ASCII_DIGIT_BASE, 1);
      writeNumStr(NT2, Temp_1PPts_String, 1, 1, row, ASCII_DIGIT_BASE, 1);
      byteToNumString(BrickChar_X);
      writeNumStr(NT2, Num_String, 1, 8, row, ASCII_DIGIT_BASE, 1);
      tallyEndCount = endCount;
      tallyPhase = TALLY_COUNT_WAIT;
      tallyTimer = 8;
      break;
    }
    case TALLY_COUNT_WAIT:
      if (--tallyTimer > 0) break;
      if (tallyEndCount !== 0) { tallyPhase = TALLY_COUNT; break; }
      tallyType++;
      if (tallyType === 4) { tallyPhase = TALLY_TOTAL; tallyTimer = 30; }
      else { tallyPhase = TALLY_TYPE_GAP; tallyTimer = 20; }
      break;
    case TALLY_TYPE_GAP:
      if (--tallyTimer <= 0) tallyPhase = TALLY_TYPE_INIT;
      break;
    case TALLY_TOTAL:
      if (--tallyTimer > 0) break;
      byteToNumString(TotalEnmy_KilledBy1P);
      writeNumStr(NT2, Num_String, 1, 8, 0x17, ASCII_DIGIT_BASE, 1);
      tallyPhase = TALLY_TOTAL2;
      tallyTimer = 15;
      break;
    case TALLY_TOTAL2:
      if (--tallyTimer <= 0) { tallyPhase = TALLY_END; tallyTimer = 120; }
      break;
    case TALLY_END:
      if (--tallyTimer <= 0) { BkgPal_Number = 0; return true; }
      break;
  }
  return false;
}
