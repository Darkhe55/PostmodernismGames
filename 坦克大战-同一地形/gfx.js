// 坦克大战 · 图形层：CHR 贴图解码、调色板、图块缓存、背景层与精灵队列
'use strict';

const canvas = document.getElementById('screen');
canvas.width = NES_W;
canvas.height = NES_H;
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

// ── CHR 贴图：32×16 个图块，每格 9px（8px + 1px 分隔）──────────────
const CHR_CELL = 9, CHR_BORDER = 1;
let chrReady = false;
let chrIdx = null;                    // 每个图块 64 个颜色索引（0-3）
const tileCache = new Map();

function grayToIdx(r) { return r < 0x2B ? 0 : r < 0x7F ? 1 : r < 0xD5 ? 2 : 3; }

// ── 调色板：NES_PAL[0..3] 背景，NES_PAL[4..7] 精灵 ────────────────
const NES_PAL = [];
for (let i = 0; i < 8; i++) NES_PAL.push(['#000000', '#000000', '#000000', '#000000']);
let activeBGSet = -1;
let bgDirty = true;

function setBGPaletteSet(n) {
  if (activeBGSet === n) return;
  activeBGSet = n;
  const bgSet = BG_PALETTE_SETS[n];
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) NES_PAL[i][j] = NES_MASTER_HEX[bgSet[i][j] & 0x3F];
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) NES_PAL[4 + i][j] = NES_MASTER_HEX[SP_PALETTE_DATA[i][j] & 0x3F];
  tileCache.clear();
  bgDirty = true;
}
setBGPaletteSet(3);

function initCHR(onReady) {
  const img = new Image();
  img.onload = () => {
    const oc = document.createElement('canvas');
    oc.width = img.width; oc.height = img.height;
    const octx = oc.getContext('2d');
    octx.drawImage(img, 0, 0);
    chrIdx = new Uint8Array(512 * 64);
    for (let t = 0; t < 512; t++) {
      const sx = (t % 32) * CHR_CELL + CHR_BORDER;
      const sy = ((t / 32) | 0) * CHR_CELL + CHR_BORDER;
      const d = octx.getImageData(sx, sy, 8, 8).data;
      for (let i = 0; i < 64; i++) chrIdx[t * 64 + i] = grayToIdx(d[i * 4]);
    }
    tileCache.clear();
    bgDirty = true;
    chrReady = true;
    if (onReady) onReady();
  };
  img.src = 'data:image/png;base64,' + CHR_PNG_B64;
}

// 取一个 8×8 图块的缓存画布。tileAbs：0-255 背景库，256-511 精灵库
function getTileCanvas(tileAbs, palIdx, transparent) {
  const key = (tileAbs << 4) | (palIdx << 1) | (transparent ? 1 : 0);
  let c = tileCache.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = 8; c.height = 8;
    const cctx = c.getContext('2d');
    const id = cctx.createImageData(8, 8);
    const pal = NES_PAL[palIdx];
    for (let i = 0; i < 64; i++) {
      const ci = chrIdx[tileAbs * 64 + i];
      if (transparent && ci === 0) continue;
      const hex = pal[ci];
      id.data[i * 4]     = parseInt(hex.slice(1, 3), 16);
      id.data[i * 4 + 1] = parseInt(hex.slice(3, 5), 16);
      id.data[i * 4 + 2] = parseInt(hex.slice(5, 7), 16);
      id.data[i * 4 + 3] = 255;
    }
    cctx.putImageData(id, 0, 0);
    tileCache.set(key, c);
  }
  return c;
}

function drawCHRTile(tileAbs, palIdx, x, y, transparent) {
  if (!chrReady) return;
  ctx.drawImage(getTileCanvas(tileAbs, palIdx, transparent), x, y);
}

// 读出图块的第 0 位平面（ROM Draw_Char 用它判断字模像素）
function glyphPlane0(tile) {
  const out = new Uint8Array(8);
  for (let r = 0; r < 8; r++) {
    let b = 0;
    for (let c = 0; c < 8; c++) if (chrIdx[tile * 64 + r * 8 + c] & 1) b |= 0x80 >> c;
    out[r] = b;
  }
  return out;
}

// ── 背景层（名称表 + 属性表）──────────────────────────────────────
const bgCanvas = document.createElement('canvas');
bgCanvas.width = NES_W; bgCanvas.height = NES_H;
const bgCtx = bgCanvas.getContext('2d');

function drawNTLayer(target, nt, dy) {
  for (let ty = 0; ty < NTH; ty++) {
    const y = ty * 8 + dy;
    if (y <= -8 || y >= NES_H) continue;
    const rowBase = ty * NTW;
    const attrRow = ATTR_BASE + ((ty >> 2) << 3);
    const shiftY = (ty & 2) ? 4 : 0;
    for (let tx = 0; tx < NTW; tx++) {
      // bit7 是「坦克占据」标记：ROM 每帧由 HideHiBit_Under_Tank 清掉后才送 PPU，
      // 所以地形图块显示时要掩掉。但基地图块 $C8-$CF 与 HUD 旗帜 $FC/$FD 的索引
      // 本身就带 bit7，掩掉会显示成字母（H/J/I/K 之类），必须原样保留。
      const raw = nt[rowBase + tx];
      const tile = (raw & 0x80) && raw < 0xC8 ? raw & 0x7F : raw;
      if (tile === 0) continue;
      const a = nt[attrRow + (tx >> 2)];
      const pal = (a >> (shiftY + ((tx & 2) ? 2 : 0))) & 3;
      target.drawImage(getTileCanvas(tile, pal, true), tx * 8, y);
    }
  }
}

// scroll：0 表示完整显示 nt；240 表示完整显示 nt2（ROM 竖向滚动换名表）
function renderBackground(nt, nt2, scroll) {
  // 必须用 clearRect：NES 背景色索引 0 是透明的，behind 精灵（森林下的坦克）
  // 要透过森林缝隙显示出来；整块填黑会把它们连同碰撞体积一起盖掉。
  bgCtx.clearRect(0, 0, NES_W, NES_H);
  if (!chrReady) return;
  if (!nt2 || !scroll) { drawNTLayer(bgCtx, nt, 0); return; }
  drawNTLayer(bgCtx, nt, -scroll);
  drawNTLayer(bgCtx, nt2, NES_H - scroll);
}

// ── 精灵队列（按 OAM 顺序入队，渲染时低序号在上）──────────────────
const sprList = [];
let Spr_Attrib = 0x20;        // ROM Spr_Attrib：非 0 时森林处的精灵置于背景之后

function sprClear() { sprList.length = 0; }

// ROM SaveSprTo_SprBuffer：单个 8×16 OAM 条目
function saveSprToBuffer(tile, pal, x, y) {
  if (sprList.length >= 64) return;
  const tx = (x + 3) >> 3, ty = (y - 8) >> 3;
  let behind = false;
  if (Spr_Attrib !== 0 && ty >= 0 && ty < NTH && tx >= 0 && tx < NTW && (NT[ty * NTW + tx] & 0x7F) === TILE_FOREST) behind = true;
  sprList.push({ tile: tile & 0xFF, pal: 4 + (pal & 3), x: x, y: y - 7, behind: behind });
}

// ROM Draw_WholeSpr：左条目 (X-8,Y) 图块 T、右条目 (X,Y) 图块 T+2
function drawWholeSpr(tile, pal, x, y) {
  saveSprToBuffer(tile, pal, x - 8, y);
  saveSprToBuffer(tile + 2, pal, x, y);
}

function drawSprEntry(s) {
  const bank = (s.tile & 1) ? 0 : 256;
  ctx.drawImage(getTileCanvas(bank + (s.tile & 0xFE), s.pal, true), s.x, s.y);
  ctx.drawImage(getTileCanvas(bank + (s.tile | 1), s.pal, true), s.x, s.y + 8);
}

// 背景缓存上一次渲染所用的参数。名称表或滚动量一变就必须重画：
// 只靠 bgDirty 的话，标题滚动阶段（每帧只改 viewScroll）不会触发重画，
// 背景会停在滚动起点那帧——即空的 NT——于是整屏只剩精灵。
let lastBGNT = null, lastBGNT2 = null, lastBGScroll = -1;

function renderFrame(nt, nt2, scroll) {
  if (bgDirty || nt !== lastBGNT || nt2 !== lastBGNT2 || scroll !== lastBGScroll) {
    renderBackground(nt, nt2, scroll);
    if (chrReady) { bgDirty = false; lastBGNT = nt; lastBGNT2 = nt2; lastBGScroll = scroll; }
  }
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, NES_W, NES_H);
  for (let i = sprList.length - 1; i >= 0; i--) if (sprList[i].behind) drawSprEntry(sprList[i]);
  ctx.drawImage(bgCanvas, 0, 0);
  for (let i = sprList.length - 1; i >= 0; i--) if (!sprList[i].behind) drawSprEntry(sprList[i]);
}

// ── 直接向画布画文字（调试 / 菜单用）──────────────────────────────
function drawNesText(str, x, y, palIdx) {
  if (!chrReady) return;
  const s = str.toUpperCase();
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const tile = NES_TILE_OVERRIDE[ch] !== undefined ? NES_TILE_OVERRIDE[ch] : s.charCodeAt(i);
    if (tile >= 0x20 && tile <= 0x7F) drawCHRTile(tile, palIdx, x + i * 8, y, false);
  }
}
