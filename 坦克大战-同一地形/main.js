// 坦克大战 · 主循环与状态机（替代 ROM 的阻塞式 NMI_Wait 循环）
'use strict';

const ST_TITLE_DRAW = 0, ST_TITLE_SCROLL = 1, ST_TITLE_LOOP = 2, ST_DEMO = 3,
      ST_CONSTRUCTION = 4, ST_STAGESEL = 5, ST_LEVEL_INTRO = 6, ST_BATTLE = 7,
      ST_AFTERDEATH = 8, ST_TALLY = 9, ST_GAMEOVER = 10, ST_RECORD = 11;
let gameState = ST_TITLE_DRAW;

function boot() {
  null8Bytes(HiScore_String);
  HiScore_String[2] = 2;               // 默认最高分 20000
  null8Bytes(HiScore_1P_String);
  null8Bytes(HiScore_2P_String);
  null8Bytes(Temp_1PPts_String);
  null8Bytes(Temp_2PPts_String);
  null8Bytes(Num_String);
  titleDrawStart();
  gameState = ST_TITLE_DRAW;
}

// ROM Selected_1player：本作显式初始化生命 / 关卡号 / 选关标志
function startOnePlayer() {
  TanksOnScreen = 5;
  nullBothHiScore();
  initLevelVars();
  stageSelStart();
  gameState = ST_STAGESEL;
}

function stepState() {
  switch (gameState) {
    case ST_TITLE_DRAW:
      if (titleDrawStep()) {
        Construction_Flag = 0;
        titleScrollInit();
        gameState = ST_TITLE_SCROLL;
      }
      break;
    case ST_TITLE_SCROLL:
      if (titleScrollStep()) { titleLoopInit(); gameState = ST_TITLE_LOOP; }
      break;
    case ST_TITLE_LOOP: {
      const r = titleLoopStep();
      if (r === 1) { loadDemoLevel(); gameState = ST_DEMO; }
      else if (r === 2) {
        BkgPal_Number = 0;
        if (CursorPos === 0) startOnePlayer();
        else { TanksOnScreen = 7; constructionEnter(); gameState = ST_CONSTRUCTION; }
      }
      break;
    }
    case ST_DEMO: {
      const r = demoStep();
      if (r === 'title') { nullNT(NT); BkgPal_Number = 3; titleLoopInit(); gameState = ST_TITLE_LOOP; }
      else if (r === 'scroll') { titleScrollInit(); gameState = ST_TITLE_SCROLL; }
      break;
    }
    case ST_CONSTRUCTION:
      if (constructionStep()) { titleLoopInit(); gameState = ST_TITLE_LOOP; }
      break;
    case ST_STAGESEL:
      if (stageSelStep()) { levelIntroStart(); gameState = ST_LEVEL_INTRO; }
      break;
    case ST_LEVEL_INTRO:
      if (levelIntroStep()) { setUpLevelVars(); gameState = ST_BATTLE; }
      break;
    case ST_BATTLE:
      if (Pause_Flag === 0) battleLoop();
      bonusDraw();
      drawAllBulletGFX();
      tanksStatusHandle();
      if (Joypad1_Differ[0] & BTN_START) {
        Pause_Flag ^= 1;
        Sound_PlaybackState[SND.PAUSE] = Pause_Flag;
      }
      drawPause();
      if (levelEndCheck()) {
        Seconds_Counter = 0;
        Frame_Counter = 0;
        Snd_Move = 0; setLoopSlot(SND.MOVE, false);
        Snd_Engine = 0; setLoopSlot(SND.ENGINE, false);
        if (GameOverStr_Timer !== 0) Seconds_Counter = 0xFE;
        gameState = ST_AFTERDEATH;
      }
      break;
    case ST_AFTERDEATH:
      if (HQ_Status !== 0x80) {          // ROM FreezePlayer_OnHQDestroy
        Joypad1_Buttons[0] = 0; Joypad1_Buttons[1] = 0;
        Joypad1_Differ[0] = 0; Joypad1_Differ[1] = 0;
      }
      battleLoop();
      bonusDraw();
      tanksStatusHandle();
      drawAllBulletGFX();
      swapPalColors();
      if (Seconds_Counter === 2) {
        soundStopAll();
        tallyStart();
        gameState = ST_TALLY;
      }
      break;
    case ST_TALLY:
      if (tallyStep()) {
        Level_Number++;
        if (Level_Number === 71) { Level_Number = 1; Level_Mode = 0; }
        if (Level_Number === 36) Level_Mode = 1;
        if (Player_Lives[0] + Player_Lives[1] === 0 || HQ_Status !== 0x80) {
          brickGameOverStart();
          gameState = ST_GAMEOVER;
        } else {
          stageSelStart();
          gameState = ST_STAGESEL;
        }
      }
      break;
    case ST_GAMEOVER:
      if (brickGameOverStep()) {
        nullNT(NT);
        soundStopAll();
        if (updateHiScore()) { recordStart(); gameState = ST_RECORD; }
        else { titleDrawStart(); gameState = ST_TITLE_DRAW; }
      }
      break;
    case ST_RECORD:
      if (recordStep()) { nullNT(NT); titleDrawStart(); gameState = ST_TITLE_DRAW; }
      break;
  }
}

// 一帧：对应 ROM 的 NMI + 主循环
function frame() {
  if (BkgPal_Number >= 0) { setBGPaletteSet(BkgPal_Number); BkgPal_Number = -1; }
  sprClear();
  readJoypads();
  stepState();
  soundTick();
  Frame_Counter = (Frame_Counter + 1) & 0xFF;
  if ((Frame_Counter & 63) === 0) Seconds_Counter = (Seconds_Counter + 1) & 0xFF;
  syncZp();
}
function draw() { renderFrame(viewNT, viewNT2, viewScroll); }

// ── 键盘（方向键 = 十字键，A = Z/J/空格，B = X/K，START = Enter/P，SELECT = Tab）
const KEYMAP = {
  ArrowUp: BTN_UP, ArrowDown: BTN_DOWN, ArrowLeft: BTN_LEFT, ArrowRight: BTN_RIGHT,
  KeyW: BTN_UP, KeyS: BTN_DOWN, KeyA: BTN_LEFT, KeyD: BTN_RIGHT,
  KeyZ: BTN_A, KeyJ: BTN_A, Space: BTN_A,
  KeyX: BTN_B, KeyK: BTN_B,
  Enter: BTN_START, KeyP: BTN_START,
  Tab: BTN_SELECT,
};
window.addEventListener('keydown', function (e) {
  const m = KEYMAP[e.code];
  if (!m) return;
  keyMask |= m;
  keyLatch |= m;
  e.preventDefault();
  soundResume();
});
window.addEventListener('keyup', function (e) {
  const m = KEYMAP[e.code];
  if (!m) return;
  keyMask &= ~m;
  e.preventDefault();
});
window.addEventListener('blur', function () { keyMask = 0; keyLatch = 0; });

// ── 固定 60Hz 步进
const STEP_MS = 1000 / 60;
let lastT = 0, accT = 0;
function mainLoop(t) {
  requestAnimationFrame(mainLoop);
  if (!lastT) lastT = t;
  let dt = t - lastT;
  lastT = t;
  if (dt > 200) dt = 200;
  accT += dt;
  let n = 0;
  while (accT >= STEP_MS && n < 5) { frame(); accT -= STEP_MS; n++; }
  if (n === 5) accT = 0;
  if (n > 0) draw();
}

// 供调试 / 自动化测试使用
window.__bc = {
  frame: frame, draw: draw, boot: boot,
  state: function () { return gameState; },
  setKey: function (mask) { keyMask = mask; },
};

initCHR(function () {
  boot();
  requestAnimationFrame(mainLoop);
});
