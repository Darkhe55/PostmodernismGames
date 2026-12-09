// 图形 / 输入 / 音效底层
(function () {
'use strict';
const SMB = window.SMB;
const W = 256, H = 240;

// ---------- CHR 解码 ----------
const bin = atob(window.CHR_B64);
const CHR = new Uint8Array(bin.length);
for (let i = 0; i < bin.length; i++) CHR[i] = bin.charCodeAt(i);
const TILES = new Uint8Array(512 * 64);
for (let t = 0; t < 512; t++) {
  const off = t * 16;
  for (let y = 0; y < 8; y++) {
    const lo = CHR[off + y], hi = CHR[off + 8 + y];
    for (let x = 0; x < 8; x++) {
      const bit = 7 - x;
      TILES[t * 64 + y * 8 + x] = ((lo >> bit) & 1) | (((hi >> bit) & 1) << 1);
    }
  }
}

// ---------- 帧缓冲 ----------
const fb = new Uint8Array(W * H);       // NES 颜色索引
const opaque = new Uint8Array(W * H);   // 该像素是否由不透明背景占据
let bgColor = SMB.BG_COLOR;
const bgPal = SMB.BG_PAL.map((p) => p.slice());
const spPal = SMB.SP_PAL.map((p) => p.slice());
const rgb = SMB.NESPAL;

function clearScreen(color) {
  bgColor = color;
  fb.fill(color);
  opaque.fill(0);
}

function blitBG(x, y, tile, palIdx) {
  const base = (256 + tile) * 64;
  const p = bgPal[palIdx & 3];
  for (let py = 0; py < 8; py++) {
    const yy = y + py;
    if (yy < 0 || yy >= H) continue;
    const row = yy * W;
    for (let px = 0; px < 8; px++) {
      const xx = x + px;
      if (xx < 0 || xx >= W) continue;
      const v = TILES[base + py * 8 + px];
      if (v === 0) { fb[row + xx] = bgColor; opaque[row + xx] = 0; }
      else { fb[row + xx] = p[v]; opaque[row + xx] = 1; }
    }
  }
}

function blitSprite(x, y, tile, palIdx, hflip, vflip, prio) {
  const base = tile * 64;
  const p = spPal[palIdx & 3];
  // NES 硬件：OAM 的 Y 字节比精灵实际首行扫描线小 1（精灵显示在 OAM_Y+1 .. OAM_Y+8）
  for (let py = 0; py < 8; py++) {
    const yy = y + 1 + py;
    if (yy < 0 || yy >= H) continue;
    const sy = vflip ? 7 - py : py;
    const row = yy * W;
    for (let px = 0; px < 8; px++) {
      const xx = x + px;
      if (xx < 0 || xx >= W) continue;
      const sx = hflip ? 7 - px : px;
      const v = TILES[base + sy * 8 + sx];
      if (v === 0) continue;
      if (prio && opaque[row + xx]) continue;
      fb[row + xx] = p[v];
    }
  }
}

// 绘制一帧 2 列 × rows 行的精灵组（左右两块 8x8）
function blitSpritePair(x, y, tiles, rows, palIdx, hflip, prio, flipSpec) {
  for (let r = 0; r < rows; r++) {
    let t0 = tiles[r * 2], t1 = tiles[r * 2 + 1];
    let f0 = false, f1 = false;
    if (hflip) { const t = t0; t0 = t1; t1 = t; f0 = f1 = true; }
    if (flipSpec && flipSpec[r]) {
      // 原版 ChkForPlayerAttrib：某些行的翻转位被特殊处理
      const s = flipSpec[r];
      if (s === 1) { f0 = false; f1 = true; }
    }
    blitSprite(x, y + r * 8, t0, palIdx, f0, false, prio);
    blitSprite(x + 8, y + r * 8, t1, palIdx, f1, false, prio);
  }
}

function drawText(str, col, row, palIdx) {
  for (let i = 0; i < str.length; i++) {
    const t = SMB.charTile(str[i]);
    if (t !== 0x24 || str[i] === ' ') blitBG((col + i) * 8, row * 8, t, palIdx);
    else blitBG((col + i) * 8, row * 8, 0x24, palIdx);
  }
}

function drawTileAt(tile, col, row, palIdx) {
  blitBG(col * 8, row * 8, tile, palIdx);
}

// ---------- 虚拟名称表（标题画面用）----------
function makeNameTable() {
  return { nt: new Uint8Array(32 * 30).fill(0x24), at: new Uint8Array(64) };
}
function writeVram(tbl, addr, v) {
  if (addr >= 0x2000 && addr < 0x23c0) tbl.nt[addr - 0x2000] = v;
  else if (addr >= 0x23c0 && addr < 0x2400) tbl.at[addr - 0x23c0] = v;
}
function applyVramBuffer(tbl, buf, start, end) {
  let i = start;
  while (i < end - 2) {
    const hi = buf[i];
    if (hi === 0x00 || hi === 0xff) break;
    const lo = buf[i + 1], ctrl = buf[i + 2];
    i += 3;
    const len = ctrl & 0x3f;
    const vertical = (ctrl & 0x80) !== 0;
    const repeat = (ctrl & 0x40) !== 0;
    let addr = ((hi << 8) | lo) & 0xffff;
    for (let k = 0; k < len; k++) {
      writeVram(tbl, addr, repeat ? buf[i] : buf[i + k]);
      addr = (addr + (vertical ? 32 : 1)) & 0xffff;
    }
    i += repeat ? 1 : len;
  }
}
function drawNameTable(tbl) {
  for (let ty = 0; ty < 30; ty++) {
    for (let tx = 0; tx < 32; tx++) {
      const at = tbl.at[(ty >> 2) * 8 + (tx >> 2)];
      const q = ((ty >> 1) & 1) * 2 + ((tx >> 1) & 1);
      const pal = (at >> (q * 2)) & 3;
      blitBG(tx * 8, ty * 8, tbl.nt[ty * 32 + tx], pal);
    }
  }
}

// 标题画面数据：原版存放在 CHR 的 PPU $1EC0 处
const TITLE_DATA_START = 4096 + 0x0ec0;
const TITLE_DATA_LEN = 314;
const titleTable = makeNameTable();
applyVramBuffer(titleTable, CHR, TITLE_DATA_START, TITLE_DATA_START + TITLE_DATA_LEN);

// ---------- 输出到 canvas ----------
let ctx = null, imgData = null, out32 = null;
function initCanvas(canvas) {
  canvas.width = W; canvas.height = H;
  ctx = canvas.getContext('2d');
  imgData = ctx.createImageData(W, H);
  out32 = new Uint32Array(imgData.data.buffer);
}
function present() {
  for (let i = 0; i < W * H; i++) {
    const c = rgb[fb[i] & 0x3f];
    out32[i] = (255 << 24) | (c[2] << 16) | (c[1] << 8) | c[0];
  }
  ctx.putImageData(imgData, 0, 0);
}

// ---------- 输入 ----------
const KEYMAP = {
  ArrowLeft: 'L', ArrowRight: 'R', ArrowUp: 'U', ArrowDown: 'D',
  KeyA: 'L', KeyD: 'R', KeyW: 'U', KeyS: 'D',
  KeyZ: 'A', KeyJ: 'A', Space: 'A',
  KeyX: 'B', KeyK: 'B', ShiftLeft: 'B', ShiftRight: 'B',
  Enter: 'START', KeyP: 'START'
};
// raw   = 物理按键状态（keydown/keyup 直接维护）
// latch = 两次轮询之间发生过的按下；保证再短的点按也至少生效一帧
// held  = 每个逻辑帧轮询后交给游戏逻辑读取的有效状态
const raw = { L: 0, R: 0, U: 0, D: 0, A: 0, B: 0, START: 0 };
const latch = { L: 0, R: 0, U: 0, D: 0, A: 0, B: 0, START: 0 };
const edgeLatch = { L: 0, R: 0, U: 0, D: 0, A: 0, B: 0, START: 0 };
const held = { L: 0, R: 0, U: 0, D: 0, A: 0, B: 0, START: 0 };
const prev = { L: 0, R: 0, U: 0, D: 0, A: 0, B: 0, START: 0 };
const edge = { L: 0, R: 0, U: 0, D: 0, A: 0, B: 0, START: 0 };
function initInput(target) {
  target.addEventListener('keydown', (e) => {
    const k = KEYMAP[e.code];
    if (k) { raw[k] = 1; latch[k] = 1; edgeLatch[k] = 1; e.preventDefault(); }
  });
  target.addEventListener('keyup', (e) => {
    const k = KEYMAP[e.code];
    if (k) { raw[k] = 0; e.preventDefault(); }
  });
  target.addEventListener('blur', () => {
    for (const k in held) { raw[k] = 0; latch[k] = 0; edgeLatch[k] = 0; held[k] = 0; prev[k] = 0; }
  });
}
function pollInput() {
  for (const k in held) {
    const now = (raw[k] || latch[k]) ? 1 : 0;
    edge[k] = (edgeLatch[k] || (now && !prev[k])) ? 1 : 0;
    prev[k] = now;
    held[k] = now;
    latch[k] = 0;
    edgeLatch[k] = 0;
  }
}

// ---------- 音效（WebAudio 方波）----------
let actx = null;
function ensureAudio() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) actx = new AC();
  }
  if (actx && actx.state === 'suspended') actx.resume();
}
function tone(freq, dur, type, vol, delay) {
  if (!actx) return;
  const t0 = actx.currentTime + (delay || 0);
  const o = actx.createOscillator();
  const g = actx.createGain();
  o.type = type || 'square';
  o.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(vol || 0.12, t0);
  g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
  o.connect(g); g.connect(actx.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
function sweep(f0, f1, dur, type, vol) {
  if (!actx) return;
  const t0 = actx.currentTime;
  const o = actx.createOscillator();
  const g = actx.createGain();
  o.type = type || 'square';
  o.frequency.setValueAtTime(f0, t0);
  o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  g.gain.setValueAtTime(vol || 0.12, t0);
  g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
  o.connect(g); g.connect(actx.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
function noise(dur, vol) {
  if (!actx) return;
  const n = Math.floor(actx.sampleRate * dur);
  const buf = actx.createBuffer(1, n, actx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = actx.createBufferSource();
  const g = actx.createGain();
  g.gain.value = vol || 0.15;
  s.buffer = buf; s.connect(g); g.connect(actx.destination);
  s.start();
}
const SFX = {
  jumpSmall() { sweep(260, 620, 0.16, 'square', 0.10); },
  jumpBig() { sweep(180, 520, 0.22, 'square', 0.10); },
  coin() { tone(988, 0.07, 'square', 0.10, 0); tone(1319, 0.28, 'square', 0.10, 0.07); },
  bump() { sweep(180, 70, 0.10, 'triangle', 0.22); },
  breakBlock() { noise(0.22, 0.20); },
  stomp() { sweep(420, 880, 0.09, 'square', 0.11); },
  powerAppear() { [392, 494, 587, 784].forEach((f, i) => tone(f, 0.06, 'square', 0.09, i * 0.05)); },
  powerUp() { [523, 659, 784, 1047, 1319, 1568, 2093].forEach((f, i) => tone(f, 0.07, 'square', 0.09, i * 0.055)); },
  oneUp() { [659, 784, 1319, 1047, 1175, 1568].forEach((f, i) => tone(f, 0.09, 'square', 0.10, i * 0.075)); },
  injury() { [494, 370, 294].forEach((f, i) => tone(f, 0.09, 'square', 0.10, i * 0.08)); },
  death() {
    [494, 698, 698, 698, 659, 587, 523, 330, 262].forEach((f, i) =>
      tone(f, i === 8 ? 0.35 : 0.11, 'square', 0.10, i * 0.11));
  },
  fireball() { sweep(900, 250, 0.09, 'square', 0.09); },
  fireHit() { noise(0.12, 0.14); },
  smack() { sweep(340, 110, 0.09, 'square', 0.11); },
  score() { tone(1047, 0.05, 'square', 0.07, 0); },
  pause() { tone(659, 0.08, 'square', 0.10, 0); tone(659, 0.08, 'square', 0.10, 0.12); tone(659, 0.08, 'square', 0.10, 0.24); },
  start() { tone(523, 0.08, 'square', 0.10, 0); tone(784, 0.16, 'square', 0.10, 0.09); }
};
function play(name) { if (actx && SFX[name]) SFX[name](); }
// ---------- 背景音乐：原版 SMB 地面关卡主题（Ground Theme）----------
const NOTE_BASE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function midiOf(name) {
  const m = /^([A-G])(#?)(\d)$/.exec(name);
  return 12 * (parseInt(m[3], 10) + 1) + NOTE_BASE[m[1]] + (m[2] ? 1 : 0);
}
function freqOf(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }

// 每一页 = 原版一个「音乐头」对应的数据段（MusicHeaderData + GroundMusicHeaderOfs）
// [音名, 时值(格)]，null 为休止；1 格 = 3 帧 = 0.05 秒（原版 9 帧 = 八分音符，200 BPM）
// lead = 原版方波 2（主旋律）；bass = 原版三角波（NES 三角波分频是方波的两倍，故低一个八度）
// 全部音高与时值由 ROM 原始音符数据解码而来（FreqRegLookupTbl / MusicLengthLookupTbl）
// 页 0 是引子，只播一次；页 1..32 循环（原版 GroundMusicHeaderOfs $11 → $31，到 $32 时回到 $12）
const MUSIC_PAGES = [
  { // 页 0（48 格）
    lead: [["E5",3],["E5",6],["E5",6],["C5",3],["E5",6],["G5",12],[null,12]],
    bass: [["D3",3],["D3",6],["D3",6],["D3",3],["D3",3],[null,3],["G4",12],["G3",12]]
  },
  { // 页 1（96 格）
    lead: [["C5",9],["G4",9],["E4",9],["A4",6],["B4",6],["A#4",3],["A4",3],[null,3],["G4",4],["E5",4],["G5",4],["A5",3],[null,3],["F5",3],["G5",6],["E5",6],["C5",3],["D5",3],["B4",9]],
    bass: [["G3",9],["E3",9],["C3",9],["F3",6],["G3",6],["F#3",3],["F3",3],[null,3],["E3",4],["C4",4],["E4",4],["F4",3],[null,3],["D4",3],["E4",3],[null,3],["C4",3],[null,3],["A3",3],["B3",3],["G3",9]]
  },
  { // 页 2（96 格）
    lead: [["C5",9],["G4",9],["E4",9],["A4",6],["B4",6],["A#4",3],["A4",3],[null,3],["G4",4],["E5",4],["G5",4],["A5",3],[null,3],["F5",3],["G5",6],["E5",6],["C5",3],["D5",3],["B4",9]],
    bass: [["G3",9],["E3",9],["C3",9],["F3",6],["G3",6],["F#3",3],["F3",3],[null,3],["E3",4],["C4",4],["E4",4],["F4",3],[null,3],["D4",3],["E4",3],[null,3],["C4",3],[null,3],["A3",3],["B3",3],["G3",9]]
  },
  { // 页 3（48 格）
    lead: [[null,6],["G5",3],["F#5",3],["F5",3],["D#5",3],[null,3],["E5",3],[null,3],["G#4",3],["A4",3],["C5",3],[null,3],["A4",3],["C5",3],["D5",3]],
    bass: [["C3",9],["G3",9],["C4",6],["F3",9],["C4",3],["C4",6],["F3",6]]
  },
  { // 页 4（48 格）
    lead: [[null,6],["G5",3],["F#5",3],["F5",3],["D#5",3],[null,3],["E5",3],[null,3],["C6",3],[null,3],["C6",3],["C6",12]],
    bass: [["C3",9],["E3",9],["G3",3],["C4",6],["G5",6],["G5",3],["G5",6],["G3",6]]
  },
  { // 页 5（48 格）
    lead: [[null,6],["G5",3],["F#5",3],["F5",3],["D#5",3],[null,3],["E5",3],[null,3],["G#4",3],["A4",3],["C5",3],[null,3],["A4",3],["C5",3],["D5",3]],
    bass: [["C3",9],["G3",9],["C4",6],["F3",9],["C4",3],["C4",6],["F3",6]]
  },
  { // 页 6（48 格）
    lead: [[null,6],["D#5",9],["D5",9],["C5",12],[null,12]],
    bass: [["C3",6],["G#3",9],["A#3",9],["C4",9],["G3",3],["G3",6],["C3",6]]
  },
  { // 页 7（48 格）
    lead: [[null,6],["G5",3],["F#5",3],["F5",3],["D#5",3],[null,3],["E5",3],[null,3],["G#4",3],["A4",3],["C5",3],[null,3],["A4",3],["C5",3],["D5",3]],
    bass: [["C3",9],["G3",9],["C4",6],["F3",9],["C4",3],["C4",6],["F3",6]]
  },
  { // 页 8（48 格）
    lead: [[null,6],["G5",3],["F#5",3],["F5",3],["D#5",3],[null,3],["E5",3],[null,3],["C6",3],[null,3],["C6",3],["C6",12]],
    bass: [["C3",9],["E3",9],["G3",3],["C4",6],["G5",6],["G5",3],["G5",6],["G3",6]]
  },
  { // 页 9（48 格）
    lead: [[null,6],["G5",3],["F#5",3],["F5",3],["D#5",3],[null,3],["E5",3],[null,3],["G#4",3],["A4",3],["C5",3],[null,3],["A4",3],["C5",3],["D5",3]],
    bass: [["C3",9],["G3",9],["C4",6],["F3",9],["C4",3],["C4",6],["F3",6]]
  },
  { // 页 10（48 格）
    lead: [[null,6],["D#5",9],["D5",9],["C5",12],[null,12]],
    bass: [["C3",6],["G#3",9],["A#3",9],["C4",9],["G3",3],["G3",6],["C3",6]]
  },
  { // 页 11（48 格）
    lead: [["C5",3],["C5",6],["C5",6],["C5",3],["D5",3],[null,3],["E5",3],["C5",3],[null,3],["A4",3],["G4",12]],
    bass: [["G#2",9],["D#3",9],["G#3",6],["G3",9],["C3",9],["G2",6]]
  },
  { // 页 12（48 格）
    lead: [["C5",3],["C5",3],[null,3],["C5",3],[null,3],["C5",3],["D5",3],["E5",9],[null,9],[null,9]],
    bass: [["G#2",9],["D#3",9],["G#3",6],["G3",9],["C3",9],["G2",6]]
  },
  { // 页 13（48 格）
    lead: [["C5",3],["C5",6],["C5",6],["C5",3],["D5",3],[null,3],["E5",3],["C5",3],[null,3],["A4",3],["G4",12]],
    bass: [["G#2",9],["D#3",9],["G#3",6],["G3",9],["C3",9],["G2",6]]
  },
  { // 页 14（48 格）
    lead: [["E5",3],["E5",6],["E5",6],["C5",3],["E5",6],["G5",12],[null,12]],
    bass: [["D3",3],["D3",6],["D3",6],["D3",3],["D3",3],[null,3],["G4",12],["G3",12]]
  },
  { // 页 15（96 格）
    lead: [["C5",9],["G4",9],["E4",9],["A4",6],["B4",6],["A#4",3],["A4",3],[null,3],["G4",4],["E5",4],["G5",4],["A5",3],[null,3],["F5",3],["G5",6],["E5",6],["C5",3],["D5",3],["B4",9]],
    bass: [["G3",9],["E3",9],["C3",9],["F3",6],["G3",6],["F#3",3],["F3",3],[null,3],["E3",4],["C4",4],["E4",4],["F4",3],[null,3],["D4",3],["E4",3],[null,3],["C4",3],[null,3],["A3",3],["B3",3],["G3",9]]
  },
  { // 页 16（96 格）
    lead: [["C5",9],["G4",9],["E4",9],["A4",6],["B4",6],["A#4",3],["A4",3],[null,3],["G4",4],["E5",4],["G5",4],["A5",3],[null,3],["F5",3],["G5",6],["E5",6],["C5",3],["D5",3],["B4",9]],
    bass: [["G3",9],["E3",9],["C3",9],["F3",6],["G3",6],["F#3",3],["F3",3],[null,3],["E3",4],["C4",4],["E4",4],["F4",3],[null,3],["D4",3],["E4",3],[null,3],["C4",3],[null,3],["A3",3],["B3",3],["G3",9]]
  },
  { // 页 17（48 格）
    lead: [["E5",3],["C5",6],["G4",9],["G#4",6],["A4",3],["F5",3],[null,3],["F5",3],["A4",12]],
    bass: [["C3",9],["F#3",3],["G3",6],["C4",6],["F3",6],["F3",6],["C4",3],["C4",3],["F3",3],[null,3]]
  },
  { // 页 18（48 格）
    lead: [["B4",4],["A5",4],["A5",4],["A5",4],["G5",4],["F5",4],["E5",3],["C5",3],[null,3],["A4",3],["G4",12]],
    bass: [["D3",9],["F3",3],["G3",6],["B3",6],["G3",6],["G3",6],["C4",3],["C4",3],["G3",3],[null,3]]
  },
  { // 页 19（48 格）
    lead: [["E5",3],["C5",6],["G4",9],["G#4",6],["A4",3],["F5",3],[null,3],["F5",3],["A4",12]],
    bass: [["C3",9],["F#3",3],["G3",6],["C4",6],["F3",6],["F3",6],["C4",3],["C4",3],["F3",3],[null,3]]
  },
  { // 页 20（48 格）
    lead: [["B4",3],["F5",3],[null,3],["F5",3],["F5",4],["E5",4],["D5",4],["C5",12],[null,12]],
    bass: [["G3",9],["G3",3],["G3",4],["A3",4],["B3",4],["C4",6],["G3",6],["C3",12]]
  },
  { // 页 21（48 格）
    lead: [["E5",3],["C5",6],["G4",9],["G#4",6],["A4",3],["F5",3],[null,3],["F5",3],["A4",12]],
    bass: [["C3",9],["F#3",3],["G3",6],["C4",6],["F3",6],["F3",6],["C4",3],["C4",3],["F3",3],[null,3]]
  },
  { // 页 22（48 格）
    lead: [["B4",4],["A5",4],["A5",4],["A5",4],["G5",4],["F5",4],["E5",3],["C5",3],[null,3],["A4",3],["G4",12]],
    bass: [["D3",9],["F3",3],["G3",6],["B3",6],["G3",6],["G3",6],["C4",3],["C4",3],["G3",3],[null,3]]
  },
  { // 页 23（48 格）
    lead: [["E5",3],["C5",6],["G4",9],["G#4",6],["A4",3],["F5",3],[null,3],["F5",3],["A4",12]],
    bass: [["C3",9],["F#3",3],["G3",6],["C4",6],["F3",6],["F3",6],["C4",3],["C4",3],["F3",3],[null,3]]
  },
  { // 页 24（48 格）
    lead: [["B4",3],["F5",3],[null,3],["F5",3],["F5",4],["E5",4],["D5",4],["C5",12],[null,12]],
    bass: [["G3",9],["G3",3],["G3",4],["A3",4],["B3",4],["C4",6],["G3",6],["C3",12]]
  },
  { // 页 25（48 格）
    lead: [["C5",3],["C5",6],["C5",6],["C5",3],["D5",3],[null,3],["E5",3],["C5",3],[null,3],["A4",3],["G4",12]],
    bass: [["G#2",9],["D#3",9],["G#3",6],["G3",9],["C3",9],["G2",6]]
  },
  { // 页 26（48 格）
    lead: [["C5",3],["C5",3],[null,3],["C5",3],[null,3],["C5",3],["D5",3],["E5",9],[null,9],[null,9]],
    bass: [["G#2",9],["D#3",9],["G#3",6],["G3",9],["C3",9],["G2",6]]
  },
  { // 页 27（48 格）
    lead: [["C5",3],["C5",6],["C5",6],["C5",3],["D5",3],[null,3],["E5",3],["C5",3],[null,3],["A4",3],["G4",12]],
    bass: [["G#2",9],["D#3",9],["G#3",6],["G3",9],["C3",9],["G2",6]]
  },
  { // 页 28（48 格）
    lead: [["E5",3],["E5",6],["E5",6],["C5",3],["E5",6],["G5",12],[null,12]],
    bass: [["D3",3],["D3",6],["D3",6],["D3",3],["D3",3],[null,3],["G4",12],["G3",12]]
  },
  { // 页 29（48 格）
    lead: [["E5",3],["C5",6],["G4",9],["G#4",6],["A4",3],["F5",3],[null,3],["F5",3],["A4",12]],
    bass: [["C3",9],["F#3",3],["G3",6],["C4",6],["F3",6],["F3",6],["C4",3],["C4",3],["F3",3],[null,3]]
  },
  { // 页 30（48 格）
    lead: [["B4",4],["A5",4],["A5",4],["A5",4],["G5",4],["F5",4],["E5",3],["C5",3],[null,3],["A4",3],["G4",12]],
    bass: [["D3",9],["F3",3],["G3",6],["B3",6],["G3",6],["G3",6],["C4",3],["C4",3],["G3",3],[null,3]]
  },
  { // 页 31（48 格）
    lead: [["E5",3],["C5",6],["G4",9],["G#4",6],["A4",3],["F5",3],[null,3],["F5",3],["A4",12]],
    bass: [["C3",9],["F#3",3],["G3",6],["C4",6],["F3",6],["F3",6],["C4",3],["C4",3],["F3",3],[null,3]]
  },
  { // 页 32（48 格）
    lead: [["B4",3],["F5",3],[null,3],["F5",3],["F5",4],["E5",4],["D5",4],["C5",12],[null,12]],
    bass: [["G3",9],["G3",3],["G3",4],["A3",4],["B3",4],["C4",6],["G3",6],["C3",12]]
  }
];
const MUSIC_STEP = 0.05;   // 一格 0.05 秒 → 四分音符 0.3 秒 = 200 BPM

const MUSIC_BY_STEP = [];
let MUSIC_TOTAL = 0;
let MUSIC_LOOP_START = 0;
(function buildMusic() {
  let step = 0;
  for (let i = 0; i < MUSIC_PAGES.length; i++) {
    const pg = MUSIC_PAGES[i];
    let ls = step, bs = step;
    for (const ev of pg.lead) {
      if (ev[0]) { (MUSIC_BY_STEP[ls] = MUSIC_BY_STEP[ls] || []).push({ midi: midiOf(ev[0]), dur: ev[1], ch: 'lead' }); }
      ls += ev[1];
    }
    for (const ev of pg.bass) {
      if (ev[0]) { (MUSIC_BY_STEP[bs] = MUSIC_BY_STEP[bs] || []).push({ midi: midiOf(ev[0]), dur: ev[1], ch: 'bass' }); }
      bs += ev[1];
    }
    if (ls !== bs || ls !== step + pg.lead.reduce((a, e) => a + e[1], 0)) { throw new Error('music page ' + i + ' channel length mismatch'); }
    step = ls;
    if (i === 0) { MUSIC_LOOP_START = step; }
  }
  MUSIC_TOTAL = step;
})();
const M = { on: false, cur: 0, next: 0, timer: null, gain: null };
function musicNote(type, midi, t, dur, vol) {
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freqOf(midi), t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.006);
  g.gain.setValueAtTime(vol, t + Math.max(0.012, dur * 0.8));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(M.gain);
  o.start(t); o.stop(t + dur + 0.02);
}
function scheduleMusic() {
  if (!M.on || !actx) return;
  const horizon = actx.currentTime + 0.3;
  let guard = 0;
  while (M.next < horizon && guard++ < 64) {
    const evs = MUSIC_BY_STEP[M.cur];
    if (evs) {
      for (let i = 0; i < evs.length; i++) {
        const e = evs[i];
        if (e.ch === 'lead') { musicNote('square', e.midi, M.next, e.dur * MUSIC_STEP * 0.9, 0.09); }
        else { musicNote('triangle', e.midi, M.next, e.dur * MUSIC_STEP * 0.9, 0.16); }
      }
    }
    M.next += MUSIC_STEP;
    M.cur = (M.cur + 1 >= MUSIC_TOTAL) ? MUSIC_LOOP_START : M.cur + 1;
  }
}
function startMusic() {
  if (!actx) return;
  if (!M.gain) {
    M.gain = actx.createGain();
    M.gain.gain.value = 0.55;
    M.gain.connect(actx.destination);
  }
  if (M.on) return;
  M.on = true;
  M.cur = 0;
  M.next = actx.currentTime + 0.08;
  if (!M.timer) { M.timer = setInterval(scheduleMusic, 60); }
}
function stopMusic() { M.on = false; }

window.GFX = {
  W, H, CHR, TILES, fb, opaque, bgPal, spPal,
  clearScreen, blitBG, blitSprite, blitSpritePair, drawText, drawTileAt,
  titleTable, drawNameTable, makeNameTable, applyVramBuffer, writeVram,
  initCanvas, present, initInput, pollInput, held, edge, ensureAudio, play,
  startMusic, stopMusic
};
})();
