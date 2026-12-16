// 坦克大战 · 声音：NES APU 引擎（Web Audio）
// 依据 vgrichina/battlecity 的 MIT 授权 APU 重实现改写；
// 槽位顺序与触发方式按原版 ROM 反汇编（Sound_PlaybackState / Sound_PtrTbl）校正。
'use strict';

const NES_CPU_CLOCK = 1789773;
const NES_PITCH = [2034, 1920, 1812, 1710, 1603, 1524, 1438, 1358, 1282, 1210, 1142, 1078];
const NES_NOISE_PERIODS = [4, 8, 16, 32, 64, 96, 128, 160, 202, 254, 380, 508, 762, 1016, 2034, 4068];

function periodToFreq(period, isTriangle) {
  if (period <= 0) return 440;
  const div = isTriangle ? 32 : 16;
  return NES_CPU_CLOCK / (div * (period + 1));
}

function noteToPeriod(noteByte) {
  const semi = (noteByte >> 3) & 0x0F;
  const oct = noteByte & 0x07;
  if (semi >= 12) return 0;
  return NES_PITCH[semi] >> oct;
}

// ── 声音数据（ROM Sound_PtrTbl 顺序，28 个槽）─────────────────────
// 格式：[通道, 占空比/音量, 扫频, 定时器高, (噪声寄存器), ...命令..., 0xE8]
const SOUND_SEQ = [
  /* 0 Sound_Pause */
  [0x02,0x82,0x7F,0x40, 0x64,0x1B,0x2B,0x3B,0x1C,0x2C,0x3C,0x6C,0x53,0xE8],
  /* 1 Sound_Battle1 */
  [0x01,0x81,0x7F,0x40, 0xEF,0x68,0x1B,0x2B,0x33,0xF0,0x02,0x06,0x33,0x43,0x53,0xF0,0x02,0x0C,0x43,0x53,0x04,0xF0,0x02,0x12,0x5B,0x0C,0x1C,0xF0,0x02,0x18,0x78,0x1C,0x68,0x1C,0x1C,0x1C,0x78,0x1C,0xE8],
  /* 2 Sound_Battle2 */
  [0x03,0x10,0x7F,0x08, 0x78,0x1A,0x68,0x1A,0xF1,0x03,0x07,0x78,0x32,0x68,0x32,0xF1,0x03,0x0E,0x78,0x42,0x68,0x42,0xF1,0x03,0x15,0x5A,0xF1,0x03,0x19,0x0B,0xF1,0x03,0x1D,0x78,0x52,0x68,0x52,0xF1,0x03,0x24,0x78,0x52,0xE8],
  /* 3 sound_Battle3 */
  [0x02,0x81,0x7F,0x40, 0x78,0x51,0x68,0x51,0xF2,0x03,0x07,0x78,0x0A,0x68,0x0A,0xF2,0x03,0x0E,0x78,0x1A,0x68,0x1A,0xF2,0x03,0x15,0x32,0xF2,0x03,0x19,0x42,0xF2,0x03,0x1D,0x78,0x3A,0x68,0x3A,0xF2,0x03,0x24,0x78,0x3A,0xE8],
  /* 4 sound_Ancillary_Life1 */
  [0x01,0xA0,0x7F,0x40, 0x66,0x1C,0x3C,0x1C,0x53,0x1C,0x3C,0x05,0x72,0x54,0xE8],
  /* 5 sound_Ancillary_Life2 */
  [0x02,0x90,0x7F,0x40, 0x62,0x38,0x66,0xEA,0x20,0x3B,0x53,0x3B,0x1B,0x3B,0x53,0x1C,0x6A,0x14,0xE8],
  /* 6 sound_BonusTaken */
  [0x02,0x80,0x7F,0x40, 0x63,0x52,0x1B,0x3B,0x53,0x4A,0x13,0x33,0x4B,0x1B,0x3B,0x53,0x1C,0x3C,0xE8],
  /* 7 sound_PlayerExplode */
  [0x04,0x1F,0x7F,0x30,0x0A, 0x62,0x49,0x49,0xEA,0x1E,0x49,0x49,0xEA,0x1D,0x49,0x49,0xEA,0x1C,0x49,0x49,0xEA,0x1B,0x49,0x49,0xEA,0x1A,0x49,0xEA,0x19,0x49,0xEA,0x18,0x49,0xE8],
  /* 8 sound_Unknown1（ROM 未触发） */
  [0x02,0x1F,0x7F,0x30, 0x62,0x00,0x01,0x00,0xEA,0x1E,0x01,0x00,0xEA,0x1D,0x01,0x00,0x01,0x00,0xEA,0x1C,0x01,0xEA,0x1B,0x00,0xEA,0x1A,0x01,0xEA,0x19,0x00,0xE8],
  /* 9 sound_BonusAppears */
  [0x02,0x60,0x7F,0x40, 0x64,0x52,0x3A,0x52,0x03,0x52,0x03,0x13,0x1B,0xE8],
  /* 10 sound_EnemyExplode */
  [0x04,0x1F,0x7F,0x40,0x0A, 0x62,0x51,0xEA,0x1E,0x51,0xEA,0x08,0x6A,0x51,0xE8],
  /* 11 sound_HQExplode */
  [0x02,0x20,0x7F,0x30, 0x63,0x1A,0x12,0x51,0x31,0x19,0x11,0x50,0x30,0x18,0xE8],
  /* 12 sound_BrickRicochet */
  [0x03,0x07,0x7F,0x08, 0x61,0x3A,0x13,0x22,0xE8],
  /* 13 sound_ArmourRicochetWall */
  [0x02,0xD5,0x7F,0x00, 0x62,0x1C,0x1D,0xE8],
  /* 14 sound_ArmourRicochetTank */
  [0x02,0x40,0x7F,0x00, 0x61,0x3D,0x62,0x45,0xEA,0x10,0x28,0xE8],
  /* 15 sound_Shoot */
  [0x01,0x8F,0x82,0x10, 0x6F,0x2C,0xE8],
  /* 16 sound_Ice */
  [0x01,0x1F,0x7F,0x28, 0x61,0x22,0x42,0x5A,0x1B,0xE8],
  /* 17 sound_Move（循环） */
  [0x02,0x80,0x94,0x48, 0x62,0x40,0x48,0xF9,0x05,0xE8],
  /* 18 sound_Engine（循环） */
  [0x02,0x8C,0x94,0x40, 0x61,0x10,0x64,0x18,0xF9,0x05,0xE8],
  /* 19 sound_PtsCount1 */
  [0x02,0x80,0x7F,0x18, 0x61,0x39,0xE8],
  /* 20 sound_PtsCount2 */
  [0x04,0x00,0x7F,0x28,0x0A, 0x61,0x28,0xE8],
  /* 21 sound_RecordPts1 */
  [0x01,0xB8,0x7F,0x40, 0xEF,0x65,0x0C,0x53,0xF0,0x0C,0x05,0x0C,0x53,0xF0,0x0C,0x0B,0x34,0x24,0xF0,0x08,0x10,0xEA,0x30,0xB0,0x50,0xEA,0x20,0x9C,0x54,0xE8],
  /* 22 sound_RecordPts2 */
  [0x02,0xB8,0x7F,0x40, 0x65,0x43,0x33,0xF1,0x0C,0x04,0x43,0x33,0xF1,0x0C,0x0A,0x14,0x4B,0xF1,0x08,0x0F,0xEA,0x3A,0x30,0x50,0x09,0x29,0x31,0x51,0x0A,0x2A,0x32,0x52,0x0B,0x2B,0x33,0x53,0x0C,0x2C,0x9C,0xEA,0x20,0x2C,0xE8],
  /* 23 sound_RecordPts3 */
  [0x03,0x00,0x7F,0x08, 0xA1,0x01,0x01,0xEE,0x15,0x6A,0x0B,0x0B,0x0B,0xEE,0x22,0x6F,0x33,0x65,0x43,0x7E,0xEE,0x33,0x53,0x6A,0xEE,0x15,0x43,0x33,0x53,0x6F,0xEE,0x22,0x13,0x65,0x23,0x7E,0xEE,0x33,0x33,0x6A,0xEE,0x15,0x23,0x13,0x4A,0x9C,0xEE,0xFF,0x32,0xE8],
  /* 24 sound_GameOver1 */
  [0x01,0x42,0x7F,0x40, 0x66,0x1B,0x0B,0x78,0x1B,0x68,0x52,0x42,0x32,0x1A,0x1A,0x1A,0x78,0x1A,0xE8],
  /* 25 sound_GameOver2 */
  [0x02,0x82,0x7F,0x40, 0x66,0x52,0x52,0x78,0x52,0x68,0x32,0x2A,0x12,0x1A,0x1A,0x1A,0x78,0x1A,0xE8],
  /* 26 sound_GameOver3 */
  [0x03,0x10,0x7F,0x08, 0x66,0x3B,0x33,0x78,0x3B,0x68,0x1B,0x0B,0x52,0x52,0x52,0x52,0x78,0x52,0xE8],
  /* 27 sound_BonusPts */
  [0x02,0x82,0x7F,0x40, 0x63,0x53,0x1B,0x1C,0x3B,0x3C,0x53,0x6A,0x54,0xE8],
];

// ── 槽位（= ROM Sound_PlaybackState 的下标，$300-$31B）────────────
const SND = {
  PAUSE: 0, BGM_SQ1: 1, BGM_TRI: 2, BGM_SQ2: 3,
  ANCILLARY_LIFE1: 4, ANCILLARY_LIFE2: 5, BONUS_TAKEN: 6, PLAYER_EXPLODE: 7,
  UNKNOWN1: 8, BONUS_APPEARS: 9, ENEMY_EXPLODE: 10, HQ_EXPLODE: 11,
  BRICK_RICOCHET: 12, ARMOUR_RICOCHET_WALL: 13, ARMOUR_RICOCHET_TANK: 14,
  SHOOT: 15, ICE: 16, MOVE: 17, ENGINE: 18,
  PTS_COUNT1: 19, PTS_COUNT2: 20,
  RECORD_PTS1: 21, RECORD_PTS2: 22, RECORD_PTS3: 23,
  GAME_OVER1: 24, GAME_OVER2: 25, GAME_OVER3: 26,
  BONUS_PTS: 27,
};
const SND_SLOTS = 28;

// 播放状态：0=停，1=刚触发（下一帧初始化），2+=播放中（ROM Sound_PlaybackState）
const Sound_PlaybackState = new Uint8Array(SND_SLOTS);

let audioCtx = null;
let masterGain = null;
let soundEnabled = true;
let audioInited = false;
const channels = [null, null, null, null];
let noiseBuffer = null;
const dutyWaves = [null, null, null, null];

function initWaves() {
  const duties = [0.125, 0.25, 0.5, 0.75];
  for (let d = 0; d < 4; d++) {
    const n = 64;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let i = 1; i < n; i++) real[i] = (2 / (i * Math.PI)) * Math.sin(i * Math.PI * duties[d]);
    dutyWaves[d] = audioCtx.createPeriodicWave(real, imag);
  }
  const len = 32767;
  noiseBuffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  let shiftReg = 1;
  for (let i = 0; i < len; i++) {
    const feedback = (shiftReg & 1) ^ ((shiftReg >> 1) & 1);
    shiftReg = (shiftReg >> 1) | (feedback << 14);
    data[i] = (shiftReg & 1) ? -1 : 1;
  }
}

function initAudio() {
  if (audioInited) return;
  audioInited = true;
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  } catch (e) {
    soundEnabled = false;
    return;
  }
  initWaves();
  masterGain = audioCtx.createGain();
  masterGain.gain.value = 0.15;
  masterGain.connect(audioCtx.destination);
  for (let i = 0; i < 4; i++) {
    channels[i] = { osc: null, gain: null, active: false };
    createChannelNodes(i);
  }
}

function createChannelNodes(chIdx) {
  const ch = channels[chIdx];
  if (!ch || !audioCtx) return;
  if (ch.osc) { try { ch.osc.stop(); } catch (e) {} }
  if (ch.gain) { try { ch.gain.disconnect(); } catch (e) {} }
  ch.gain = audioCtx.createGain();
  ch.gain.gain.value = 0;
  ch.gain.connect(masterGain);
  if (chIdx < 2) {
    ch.osc = audioCtx.createOscillator();
    ch.osc.setPeriodicWave(dutyWaves[2]);
    ch.osc.frequency.value = 440;
    ch.osc.connect(ch.gain);
    ch.osc.start();
  } else if (chIdx === 2) {
    ch.osc = audioCtx.createOscillator();
    ch.osc.type = 'triangle';
    ch.osc.frequency.value = 440;
    ch.osc.connect(ch.gain);
    ch.osc.start();
  } else {
    ch.osc = audioCtx.createBufferSource();
    ch.osc.buffer = noiseBuffer;
    ch.osc.loop = true;
    ch.osc.connect(ch.gain);
    ch.osc.start();
  }
  ch.active = true;
}

// ── 槽状态 ────────────────────────────────────────────────────────
const slots = [];
for (let i = 0; i < SND_SLOTS; i++) {
  slots.push({
    active: false, channel: 0, seq: null, pos: 0, dur: 0, durSaved: 0,
    vol: 0, freq: 0, period: 0, noisePeriodIdx: 0, duty: 2, volByte: 0,
    loopCtr: [0, 0, 0], needsWrite: false,
    useEnvelope: false, envVol: 15, envDivider: 0, envPeriod: 0, envLoop: false, envStartFlag: false,
    sweepEnabled: false, sweepPeriod: 0, sweepNegate: false, sweepShift: 0, sweepDivider: 0,
    muted: false,
  });
}

function updateVolState(s) {
  const constVol = !!(s.volByte & 0x10);
  s.useEnvelope = !constVol;
  s.duty = (s.volByte >> 6) & 3;
  if (constVol) {
    s.vol = s.volByte & 0x0F;
  } else {
    s.envPeriod = s.volByte & 0x0F;
    s.envLoop = !!(s.volByte & 0x20);
  }
}

// ROM initializeNewSound：从数据流重新装载寄存器初值
function initSlot(slotIdx) {
  const seq = SOUND_SEQ[slotIdx];
  const s = slots[slotIdx];
  s.active = true;
  s.seq = seq;
  const chSel = seq[0];
  s.channel = (chSel >= 1 && chSel <= 4) ? chSel - 1 : 0;
  s.volByte = seq[1];
  const constVol = !!(seq[1] & 0x10);
  s.useEnvelope = !constVol;
  s.duty = (seq[1] >> 6) & 3;
  if (constVol) {
    s.vol = seq[1] & 0x0F;
  } else {
    s.envPeriod = seq[1] & 0x0F;
    s.envLoop = !!(seq[1] & 0x20);
    s.envVol = 15;
    s.envDivider = s.envPeriod;
    s.envStartFlag = true;
    s.vol = 15;
  }
  s.sweepEnabled = false;
  if (s.channel < 2) {
    const sweep = seq[2];
    if (sweep & 0x80) {
      s.sweepEnabled = true;
      s.sweepPeriod = (sweep >> 4) & 7;
      s.sweepNegate = !!(sweep & 0x08);
      s.sweepShift = sweep & 7;
      s.sweepDivider = s.sweepPeriod;
    }
  }
  s.pos = chSel === 4 ? 5 : 4;
  s.dur = 0;
  s.durSaved = 0;
  s.freq = 0;
  s.period = 0;
  s.noisePeriodIdx = 0;
  s.needsWrite = false;
  s.loopCtr = [0, 0, 0];
  s.muted = false;
}

// ── 通道辅助 ──────────────────────────────────────────────────────
function setChannelFreq(chIdx, freqOrPeriod) {
  if (!channels[chIdx] || !channels[chIdx].active) return;
  const ch = channels[chIdx];
  if (chIdx < 3 && ch.osc) {
    const freq = Math.max(20, Math.min(freqOrPeriod, 20000));
    ch.osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
  }
  if (chIdx === 3 && ch.osc) {
    const period = NES_NOISE_PERIODS[freqOrPeriod & 0x0F];
    const freq = NES_CPU_CLOCK / period;
    ch.osc.playbackRate.setValueAtTime(freq / audioCtx.sampleRate, audioCtx.currentTime);
  }
}

function setChannelDuty(chIdx, dutyIdx) {
  if (chIdx >= 2 || !channels[chIdx] || !channels[chIdx].osc) return;
  channels[chIdx].osc.setPeriodicWave(dutyWaves[dutyIdx & 3]);
}

function setChannelVol(chIdx, vol4bit) {
  if (!channels[chIdx] || !channels[chIdx].gain) return;
  let gain;
  if (chIdx === 2) gain = vol4bit > 0 ? 0.6 : 0;
  else if (chIdx === 3) gain = (vol4bit / 15) * 0.4;
  else gain = (vol4bit / 15) * 0.5;
  channels[chIdx].gain.gain.setValueAtTime(gain, audioCtx.currentTime);
}

// ── 每帧引擎（ROM Play_Sound：暂停时只处理槽 0）──────────────────
function soundTick() {
  // 音频不可用时仍推进槽状态机（GAME OVER / 破纪录画面依赖音效结束才继续）
  const nSlots = Pause_Flag !== 0 ? 1 : SND_SLOTS;

  // ── 第一遍：推进各槽的数据流 ──
  for (let i = 0; i < nSlots; i++) {
    const flag = Sound_PlaybackState[i];
    const s = slots[i];
    if (flag === 0) { s.active = false; continue; }
    if (flag === 1) { Sound_PlaybackState[i] = 2; initSlot(i); }
    if (!s.active) continue;

    if (s.dur > 0) {
      s.dur--;
      if (s.dur > 0) continue;
    }
    const seq = s.seq;
    let safety = 40;
    while (s.pos < seq.length && safety-- > 0) {
      const b = seq[s.pos++];
      if (b <= 0x5F) {
        if (s.channel < 3) {
          s.period = noteToPeriod(b);
          s.freq = periodToFreq(s.period, s.channel === 2);
        } else {
          s.noisePeriodIdx = b & 0x0F;
        }
        s.envStartFlag = true;
        s.muted = false;
        if (s.sweepEnabled) s.sweepDivider = s.sweepPeriod;
        s.needsWrite = true;
        if (s.durSaved > 0 && s.dur === 0) s.dur = s.durSaved;
        break;
      } else if (b === 0x60) {
        if (s.durSaved > 0) s.dur = s.durSaved;
        break;
      } else if (b >= 0x61 && b <= 0xE7) {
        s.dur = b - 0x60;
        s.durSaved = s.dur;
      } else if (b === 0xE8) {
        s.active = false;
        Sound_PlaybackState[i] = 0;
        break;
      } else if (b === 0xE9) {
        if (s.pos < seq.length) { s.volByte = (s.volByte & 0x3F) | seq[s.pos++]; updateVolState(s); }
      } else if (b === 0xEA) {
        if (s.pos < seq.length) { s.volByte = (s.volByte & 0xC0) | seq[s.pos++]; updateVolState(s); }
      } else if (b === 0xEB) {
        if (s.pos < seq.length) { s.volByte = (s.volByte & 0xF0) | seq[s.pos++]; updateVolState(s); }
      } else if (b === 0xEC) {
        if (s.pos < seq.length) {
          const sweep = seq[s.pos++];
          if (s.channel < 2) {
            s.sweepEnabled = !!(sweep & 0x80);
            s.sweepPeriod = (sweep >> 4) & 7;
            s.sweepNegate = !!(sweep & 0x08);
            s.sweepShift = sweep & 7;
            s.sweepDivider = s.sweepPeriod;
          }
        }
      } else if (b === 0xED) {
        if (s.pos < seq.length) s.pos++;
      } else if (b === 0xEE) {
        if (s.pos < seq.length) { s.volByte = seq[s.pos++]; updateVolState(s); }
      } else if (b === 0xEF) {
        s.loopCtr = [0, 0, 0];
      } else if (b >= 0xF0 && b <= 0xF2) {
        const level = b - 0xF0;
        if (s.pos + 1 < seq.length) {
          const repeatCount = seq[s.pos++];
          const restartOff = seq[s.pos++];
          s.loopCtr[level]++;
          if (s.loopCtr[level] >= repeatCount) s.loopCtr[level] = 0;
          else s.pos = (s.seq[0] === 4 ? 5 : 4) + restartOff;
        }
      } else if (b >= 0xF3 && b <= 0xF8) {
        // 无参数，仅推进内部子计数器
      } else if (b === 0xF9) {
        if (s.pos < seq.length) s.pos = seq[s.pos];
      } else {
        if (s.pos < seq.length) s.pos++;
      }
    }
  }

  // ── 包络（每帧约 3 个四分之一帧时钟）──
  for (let i = 0; i < nSlots; i++) {
    const s = slots[i];
    if (!s.active || !s.useEnvelope) continue;
    for (let q = 0; q < 3; q++) {
      if (s.envStartFlag) {
        s.envStartFlag = false;
        s.envVol = 15;
        s.envDivider = s.envPeriod;
      }
      if (s.envDivider > 0) s.envDivider--;
      else {
        s.envDivider = s.envPeriod;
        if (s.envVol > 0) s.envVol--;
        else if (s.envLoop) s.envVol = 15;
      }
    }
  }

  // ── 扫频（每帧 2 个半帧时钟，仅脉冲通道）──
  for (let i = 0; i < nSlots; i++) {
    const s = slots[i];
    if (!s.active || !s.sweepEnabled || s.channel >= 2) continue;
    if (s.period <= 0) continue;
    for (let h = 0; h < 2; h++) {
      if (s.sweepDivider > 0) s.sweepDivider--;
      else {
        s.sweepDivider = s.sweepPeriod;
        if (s.sweepShift > 0) {
          const change = s.period >> s.sweepShift;
          let newPeriod;
          if (s.sweepNegate) newPeriod = s.period - change - (s.channel === 0 ? 1 : 0);
          else newPeriod = s.period + change;
          if (newPeriod > 0 && newPeriod < 0x800) {
            s.period = newPeriod;
            s.freq = periodToFreq(s.period, false);
            s.needsWrite = true;
          } else if (newPeriod >= 0x800) {
            s.muted = true;   // 硬件静音；写 $4003/$4007 时解除
          }
        }
      }
    }
  }

  // ── 第二遍：写入音频（槽号小者优先占用通道）──
  const chClaimed = [false, false, false, false];
  for (let i = 0; i < nSlots; i++) {
    if (Sound_PlaybackState[i] === 0) continue;
    const s = slots[i];
    const ch = s.channel;
    if (chClaimed[ch]) continue;
    chClaimed[ch] = true;
    if (s.muted) { setChannelVol(ch, 0); continue; }
    if (ch < 2) setChannelDuty(ch, s.duty);
    if (s.needsWrite) {
      if (ch < 3) setChannelFreq(ch, s.freq);
      else setChannelFreq(3, s.noisePeriodIdx);
      s.needsWrite = false;
    }
    setChannelVol(ch, s.useEnvelope ? s.envVol : s.vol);
  }
  for (let c = 0; c < 4; c++) if (!chClaimed[c]) setChannelVol(c, 0);
}

// ── 对外接口 ──────────────────────────────────────────────────────
function sndSet(slot) { Sound_PlaybackState[slot] = 1; }
function sndClear(slot) { Sound_PlaybackState[slot] = 0; }

// ROM Sound_Stop：清空全部槽与通道
function soundStopAll() {
  for (let i = 0; i < SND_SLOTS; i++) {
    Sound_PlaybackState[i] = 0;
    slots[i].active = false;
    slots[i].muted = false;
  }
  if (audioCtx) for (let c = 0; c < 4; c++) setChannelVol(c, 0);
}

function soundResume() {
  if (!audioInited) initAudio();
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}
