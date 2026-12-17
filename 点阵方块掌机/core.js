/* core.js — E-23 PLUS MARK II 96 in 1 游戏核心
 * 自研 Holtek HT943 4 位 MCU 解释器（指令集、RAM、端口、定时器、中断、HALT、
 * 声音通道状态机），逐周期执行内嵌的原机固件。
 * 时钟 1 MHz（1 周期 = 1 微秒），定时器分频 16。
 *
 * 数据来源（披露）：内嵌的 4 KB 主 ROM 与 640 B 声音 ROM 为原机固件数据，
 * 以 base64 形式存放在本文件内；LFSR2DIV / SPEED_DIV / EFFECT 为声音参数表。
 * 解释器为本项目自研代码，未使用任何第三方库。
 */
(function (g) {
  'use strict';

  var ROM_B64 = 'Dzh+MF8PNIBMf/5n4AI6XAAFEDoFEDoF6Wh8AEJEHOR8gGxkgkKGkiSikoaSkoL+ipJEopKYkpKCApKS/qKSoJKSfABibAScTMBsfP5mWwsMUwwMVgt8BRByBVUMH1EJDPgRUwgF871RC3If995dBf5m+BH+P/Dy+rNiCXpTAwUGEAUQcQVy/nZTA2EDBAcUcAcQ/foEEUxWAwUpEAUQdwVXAwQCBREEAgX55f39WAMNBLihUAMMdxu4iVMDchsoYQly2H1w+wf8xSewxXf3o/DU4MUngP4qiQOY5lAIDHobuPJ54O5RCAx9G7jyfMDxcAVgCFIAfgUQfAVy601XC3MeLlAJDHcdEAwENgUQyREMEWAK82LZHwURcQURcAXgelELfR1dBf5mWQUNUAUMEHUF+rP69nhjBQdQCX4JyUV8CcUgDvgRYwwGAslSWQUMRQ74Ivf0UwUEgV33+VEIBCThZfAOJRW5Y1IEDFUIfh1cA2MD/nP4Iv4//iH+nGwB/hVz/nYMERUGuY8VDOGI/iH4dP4s/hPKLvkNUQtyH3r3vH33qf2Y9/n4CFoAfxv5YlAAYAH+F28DDm4BWAVzCbHLaAAxucvi/mgB44lQAWAA/hdTAHMJyakNEXcFWgB/HgS59VgFfRuwblMFBI6OlTD9oeFUWAV0CSqyGT8odNojUAkEbAeSCRZcBCsGChAUogzCGXggJP4YfsojKl8EBLoZfPe84an+E/76WwAM+Q1ZBQSSRPzFWgl2CcowWQUNZg/3k1AIfxsmUwV2GrJVilVwJOOJJ0EFKgImcAIk44lTBQSOw5Vt/iH+B1sADPh0VARtAv4XYAH+Ff4syif+IV8DBJqLeB9iA+OJHnP3qVUBBB73+fn6GdrXe/ep9/n5+hkpsqn5aOKf81opZAEHeiT5YVIA/gwlFbqx+fr5aPNewrv5YVUBDBEEupNTBQQCypPw5nzho/NewpVVAQSzKnD3vGUBBhckWATzcGUBBpL6KHAmKwMZ2vQkXQTjAmEAXATzcNsNK/DcaAz3k/r2XwMEgcmzGOw4UwV2GrFpjv9cA/4JcFoABeS9UgR89+zLNHTjVlIDBDGzQhFtAPNidstWUAFsARAGHxEdG7tVEBQlu0bhaXj3vOFpagDjYGcMUABGACULs2kYECcKs28YLipGASUINgUnJHAmECExu4PLcxkhQgO7cy5WASUFJxAFVgH+YLOy/MXzvV8DBIPWUwUEjB+UXSeHNbPF96gnl16fZV8DdxqyYB6Bzew8VwsEm8Mu+wdpBQaD1hQGWgn37MvWFQ79oW0FBrPqWAl99+zL6g9TDX8eUQ0eXwMEhAFTBQSD+IwI5AF69+rMAV4PeB5XCwSbluOQfffqzB1WBXIeBIwZ+eRx5Bv54fnZ5AEns8VGAJQtGIQtGIwtGClQAglDA77HUgNlAwQoBgUpBxUhEbw5YAL4GQZDAyhzGwcUFCUFIQspBcvFFRHkSCcChG6MnJSrXwMEi8XMv+uiUgUEs8WDxREEs8UNefep9/T5+hjcjPlo817Ef+SadST5YVMAfRu0mhUlvI7jxVADeRu0v/nkUAMM+fPkt1ADBLS/+eRQAw3588T1+eH3qP55XwMEi8VSBQS7xVAGBLPFdPfqy8X52f4HZgNQAwYLtOQPxOQODmgDBjG871AGBePF+dj4WMvFe/epVAF6BWMEBo0EBPnl8PJ49+rNBFQBDAS8/PhqsZtTBAQeuaV097zlX7aKfAcVewm1LgIOxS4O+Gr+ZFIFBLU99/DwDuVfWA1/+BQSDRBzBVAMeQVSDA1dDXcFXw0FVAMNXAN6BRByBff5+WF0/nZQBgX54eanEAwQYAkGRAgof08EERu6RAVSBQS2GPf0+foYKbWUUgD+DPloUwQM+fr5aPNexZRTBAS89VIFBIW9XAUMYQgGQw8xKgIbvbkF+WHiRPAO4kRQAv5gvgI6Qge9uXQFEQxQBvgTDVQGeQVYBgVcBg06QgcoQwe95ChWAykFEHQFEHEFKUMPQQko5gBQBioEAwUQpfkZ3fb+B1ECBLW5DQRQBgAAIGwA/hf5aOJEXAP+YL4lUAYEvoji1FQD/glXAwQ/tjr39Pn6GCm2OlMEDGMDRg77pvgIUABiAP5zUgB5/gD5+vn6+WjzXsZPUwQEvPX5YfnhYAYGvohVAwQxtogRfQnOiHAOFAc6KEEKznsoZgMpBxQEPwcUcAf52OJEegf4av5kUAJ/+BT+e18PDBF8BVADdQVTA3MF+s/4EVMMBALOwfzFWglyG767DHj3qUMEvqn9oeJEUAIEKClsAwf54WwDBlAD/e5QA3YJxy8QYwHzYs8v+FjPDij4GSMmECEkEQQHFabtbAMGBd8c+eFgAeMAXgIEMbrUdfep+eH6z+bBYANGA/um+frHL0YB5ub54fnd+BkEKH8FUwMp/e73qObBUwRyBeT1evep/iFqA1cLBI9DDw8O/pxWA3gbv1RsAf4V+QrnZ/4ox5FsAf4V5435ClYDDOdq+QpWAw34dGgC/hX+LFgFBM+Ht4P+If6cbAH+FeeN/iHnj1gCZAT+F/76+Q3jxVQJcAUQp5ZaBSUFEX4dESdYBQXnsXBYBQUQfxuHu1MMfxuHu1gFBEsuKL/CUgQFUwx/G4febQV4B3tXCBowEKfREq/RJUMCJBnfzX9RDQVfDAVTDXAFLlcJCcfnLmcM5/x6YwHn/HBpAFAABRBwBSUQBRAnBVUAegVXBXkFLlQJcAUQoBQuXwIQBDG4GxEuUggMOh4EKEEHyDIoQQfAIlAFDGAJBgLIRHQbuEQFKUAHKDptA1oDBQcRFSkFB+6cYQNXA+hcVgNgAyoGG7hpEBQhQwm4XSsuUAUNf01uCwftmFwCfwUQoHZRBHFGAAVmAHQHFQdWA3kJyJZBBcCUQw8/BxQQEASwqzERuKNzGuiofxtCAzFmAAdnBXAHZwAHVgN5Cci/QQPAv0EMB9jLdQkEyMdwUADo1nMJKEEKKcjUeVIAZgNGD+upbAJYAwQxuOkRcxsxJFEEBD+5KlsABLD5HlYAcQXp+lwABAcUVgANBLj5UQQFLirpDitkBFwCBgUQFKESySRcAmwBBh8QFKEeUQRyKOiAWwAEsTkeWAMEP7E5VgAMBlwABXEoVwAEJulOXAAEANlNAQEFJxe5RXIm2Wjo+xRWAA0EuTnpBnBcAAUQoWRbBXQfKOoHXwAEAgURIZFxUwDqKinBg0MPHXAfUgANBDG5jRANVAANBLlvVwUEgaVSAHoJBcmhEAxGAemuiaxaAAS5vEYCVQAEUgAJBRDJuQwZ2a5YAAQkEAQmUQQEtfk/sT4/sVg/s5k/sQZwBcLPcWYD6edjA+nncenlcGADXAAFUgBGAeuodOuUYAAEBxRwB1wAfwVbAXAFWwV7HShYACUFECcFVQAEEQUpkW9RAGMFBoIf6ipRAAS6KhF0GxCyWHHVtwQRTSApRAwiE2cFBoo8EilCDEYBsk5DDBiaTkYIsk5GBGsFBpF8KRoqslwrWwEMXAAEAwUQol5QAAwEumwQDFQADQS6FlcFBIKJUAAEKFUAegtQAAUpCQXKiRAMVwUEsbySrUYPWwEEsp0YQwq6nRhaAASxvFAAfAkFEH4IBem8XAAEAum8cFAMBRAQBUYJEBCiwRJ8HRnavHAFEKLGEqrGLmYDOihBCsrYKCkHFDooBxRwBylBBMLqOkIBB2YDRgLrplEEdQXp+mwEKus0bAeTABZTDHQfKus4KF0JfgnE8VoJchu9+QVWBXEeBAJgCdsoBsr7kvtoCOszVwt0Hsr2BpL2aAQrUwx7HVEMeh10y0BxH1ELcx1SAHwFEH0FdChbAQVYBwYFEBQhQwy7UymLbBEEu3p6BRnbX3AF64B5IAQqNgVSDXsdy4B0H8OAUQt0H3dVAAVoBwYxMSh/XQBPEQVXBXMFUQQF6WgUWwENBLuG6QZgA0YAUAAGBXAQBRQUBrO3MbPJegUVBiQR68V6CQXLxRAMESUVu70pMbDcMbX5cVUABVcFdQUps+I/sfA/svAuDVAA/fr9/fn6w/vzXsPnUgUEi/9096nkvVAA/gxQAGIA/nNSBQSMdQJ096nMWfhSzjtYAfxqUAIFXAL4E/kkbAb3k/4hUAb4E/55ZAEH+dlfA3IF4v5kAeOJZAEOBoQw+dlXA/5gtE7+B+ww+FjMVOT1fve87Gj4WM47UQb8ahEF+dl596nkvQxhCAZABBu8aAUuUgD+DBFpAPNiw/l/+WJ196lQA38bUgD+DRFgAP5zUAB3/g34CFoADPn6KT++PX8k+WFSAP36JRW8pfe87Lf5+vloUAD+YLyz+WFvAveT7j1w1bdgAFMJfAnNaXAFE38bJDMFJRxDD7T1hWqNiv2YUAAzQw+U5BCk5hKs5jc+4GEQBCY0BSccQw8oQgxVCb0KBRN3HRIphRMQcAUTfh1TBQS1YHYatTSNYBEEjUNWCAQAes0qfRIJzUNwBRNxHyZVCASFPzRDD41DDCdEAiZVCAQBes1LfhIJzWBwBRN4HymVXCdECO1fJ0QEJlQIJ0MPHEMPJi5TBQS9ceEhVwt4HnsdXwNyG72AcfnZ+vb4Ef2T/aHjlmAAUwxxHgSFn0pZBX8FflcIBTAGLkUHUwxxG18DHIWYUQsEAQFXCxydmH/tmShjCQ4UDgZDCL3eBxQOFA4UDhQOFA4Gvd4UDhQOBr3eFA4Gvd4UDmYBBr3pFAa16g8VD9ot7Mi2BT8Qtf8/tgkRDS567gBRA3EJBRDOBgwuVwN/7g12CQUQzfguZARcAnQoBAcQFBneGS5QA2YDde4YZATuLmwBK1wCBhq+OhAUpjEqLvlh4v5eAgQoEQQQBRERBBAFESkFaAsEAgUGAgcUFCW+URCmTy4EEBwuWwRwKCkFIRG+aCMTvmgucu4YUAMFUQNwBRAFLuQD6APiAwZgTIGMQQDx5ENOQOoDLoGOIQJjBEFZAwQqA2wABxR0AwdcAhUGDigUBhVOEAUQpqsRBB5aAx0EKO73bABcAgQCBQYDBxCmxRQlvsNZA3QJXABsAgQHEBSm2sb2FXAHFSWW41sAFBAEtuwEBxAUpvAZ3sEuVgNgA+4l/79/P/6+fj6Xlf29fT38vHw819X7u3s7+rp6OldV+bl5Ofi4eDgXFfe3dzf2tnY21tT1tXU19LR0NFZU87NzM/KycjIWFPGxcTHwsHAwlpTvr28v7q5uLhJS7a1tLeysbCwQUOurayvqqmoqDk7pqWkp6KhoKAxM56dnJ+amZiYKSuWlZSXkpGQkCEjjo2Mj4qJiIgZG4aFhIeCgYCAERN+fXx/enl4eQkDdnV0d3JxcHIKA25tbG9qaWhoCANmZWRnYmFgYwsDU1tjamJSW3N7g4qCcnpfXVwNDg8OZ2VkJSYnJi8tLDU2NzZvbWw9Pj89+MG15M1tfcH97ACIWRw==';
  var SROM_B64 = 'Vms1Wm12ez1ebzcbDUZjMVgsFkslUml0Ol1udzsdTmdra2tra2tra2tra2tra2trR0dHR0dHR0dHR0dHR0dHR1ZWNTVtbXt7Xl43Nw0NY2NYWBYWJSVpaTo6bm47O05OGRkZGRkZGRkZGRkZGRkZGRkZGRkZGRkZGRkZGRkZGRkPDw8PDx8fHz8/P39/fn59enVqVSpUKVMmTGkWMUYNbyA0PiRbezdjFmk6bjtOM0xTVCpVanV6fX5/Px8PBwMBRUVXV0JCEREtLTc3LCxSUm5uMzNTU1RUVVV6en5+f386Ojo6Ojo6OiUlJSUlJSUlRkZGRkZGRkZISEhISEhISDU1NTVGRkZGS0tLS0ZGRkZLS0tLOzs7Ozs7Ozs7Ozs7aSwNXjUySSQRRxxwQgsvPnlyZUoVK1cuXDlzZk0aNGgdHR07O3d3bm5dXTo6dHRpUiVLFixYYw0AAAAAAAAAAH9/f35+fn19enp1alVUU0xnTnduXXRpUktYY0ZvXnt2Xl52dl5eXgAxMQAAdHQAAEtLLCxLS3R0XV1dXQAAAAB0dAAAdHQAAB0dAAAZGQAAZ2cAAAAAAABnZwAAAAAAAFlZb29vb29vY2MsLGNjb29ZWSMjIyMjI1tbb29vb2Njb29ZWVlZWVlbW1lZIyNfXwUFLi4uLi4uLi4uLgAAAAA6Ojo6Y2MsLFJSUlIsLGNjb29vAG9vLCw6Ojo6UlIsLGNjYwBjYywsUlJSUjo6OjosLCwsb29vbwBvb29vb29vUlJSAFJSbm4zMzMzHR1ubjo6OgA6OiwsOjo6OlJSLCxjY2MAY2MsLFJSUlI6Ojo6LCwsLG9vbwBvb29vb29vbw==';
  var LFSR2DIV = [0,2,123,3,124,75,117,4,125,101,111,76,118,42,69,5,126,66,63,102,112,86,36,77,119,21,95,43,70,25,105,6,127,115,99,67,64,34,19,103,113,17,15,87,37,55,89,78,120,39,60,22,96,52,57,44,71,91,30,26,106,47,80,7,1,122,74,116,100,110,41,68,65,62,85,35,20,94,24,104,114,98,33,18,16,14,54,88,38,59,51,56,90,29,46,79,121,73,109,40,61,84,93,23,97,32,13,53,58,50,28,45,72,108,83,92,31,12,49,27,107,82,11,48,81,10,9,8];
  var SPEED_DIV = [7,41,103,31,63,63,109,31,123,119,1,37,17,114,11,11];
  var EFFECT = [0,0,0,1,1,1,0,0,0,0,0,1,0,0,0,0];
  var FREQ_DIV = 64;
  var CLOCK = 1000000;
  var TIMER_DIV = 16;

  var BTN = {
    start: { port: 'PS', mask: 0 },
    onoff: { port: 'PS', mask: 2 },
    mute: { port: 'PS', mask: 1 },
    left: { port: 'PP', mask: 3 },
    down: { port: 'PP', mask: 1 },
    right: { port: 'PP', mask: 2 },
    rotate: { port: 'PP', mask: 0 }
  };
  var WAKE = { PP: 0, PM: 0, PS: 4 };
  var PULLUP = { PP: 15, PM: 15, PS: 15 };
  var BTN_NAMES = ['start', 'onoff', 'mute', 'left', 'down', 'right', 'rotate'];

  var B64T = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function b64ToBytes(s) {
    var out = [], buf = 0, bits = 0, i, c;
    for (i = 0; i < s.length; i++) {
      c = B64T.indexOf(s.charAt(i));
      if (c < 0) continue;
      buf = (buf << 6) | c; bits += 6;
      if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
    }
    return new Uint8Array(out);
  }

  var ROM = b64ToBytes(ROM_B64);
  var SROM = b64ToBytes(SROM_B64);

  function Cpu(rom, srom) {
    this.rom = rom;
    this.srom = srom;
    this.sound = { events: [] };
    this.reset();
  }

  Cpu.prototype.reset = function () {
    this.acc = 0; this.wr = [0, 0, 0, 0, 0];
    this.pc = 0; this.stack = 0;
    this.ei = 0; this.cf = 0; this.tf = 0; this.ef = 0; this.halt = 0; this.resetFlag = 0;
    this.timerf = 0; this.tc = 0; this.timerCounter = 0;
    this.instrCount = 0; this.cycles = 0;
    if (!this.ram) this.ram = new Uint8Array(256);
    for (var i = 0; i < 256; i++) this.ram[i] = 0xF;
    this.pa = 0; this.pp = PULLUP.PP; this.pm = PULLUP.PM; this.ps = PULLUP.PS;
    this.snd = { on: false, ch: 0, note: 0, repeat: false, counter: 0 };
  };

  Cpu.prototype.romByte = function (a) { return this.rom[a % this.rom.length]; };
  Cpu.prototype.readRAM = function (rp) { return this.ram[(this.wr[rp + 1] << 4) | this.wr[rp]]; };
  Cpu.prototype.writeRAM = function (rp, v) { this.ram[(this.wr[rp + 1] << 4) | this.wr[rp]] = v & 0xF; };

  Cpu.prototype.setPin = function (port, pin, level) {
    var k = port.toLowerCase();
    var cur = this[k];
    var v = (~(1 << pin) & cur) | (level << pin);
    this[k] = v & 0xF;
    if (this.halt && (WAKE[port] & (1 << pin)) && !level) { this.ef = 1; this.halt = 0; }
  };
  Cpu.prototype.releasePin = function (port, pin) {
    var k = port.toLowerCase();
    this[k] = (this[k] & ~(1 << pin)) | (PULLUP[port] & (1 << pin));
  };
  Cpu.prototype.setButton = function (name, down) {
    var b = BTN[name];
    if (!b) return;
    if (down) this.setPin(b.port, b.mask, 0); else this.releasePin(b.port, b.mask);
  };

  Cpu.prototype.interrupt = function (loc) {
    this.stack = (this.cf << 12) | (this.pc & 0xFFF);
    this.pc = (this.pc & 0xF000) | loc;
  };

  Cpu.prototype.soundClock = function (cyc) {
    var s = this.snd;
    if (!s.on) return;
    s.counter -= cyc;
    while (s.counter <= 0) {
      var size = s.ch >= 12 ? 64 : 32;
      if (s.note >= size) {
        s.note = 0;
        if (!s.repeat) { s.on = false; this.sound.events.push({ t: this.cycles, type: 'end' }); break; }
      } else {
        var dur = LFSR2DIV[SPEED_DIV[s.ch]] * FREQ_DIV * 16;
        s.counter += dur;
        var off = s.ch < 12 ? s.ch * 32 : 384 + (s.ch - 12) * 64;
        var n = this.srom[off + s.note];
        this.sound.events.push({
          t: this.cycles, type: 'note', ch: s.ch, i: s.note, n: n,
          f: n ? CLOCK / FREQ_DIV / LFSR2DIV[n] * 2 : 0,
          eff: EFFECT[s.ch] & 1, dur: dur
        });
        s.note++;
      }
    }
  };

  Cpu.prototype.timerClock = function (cyc) {
    this.timerCounter -= cyc;
    while (this.timerCounter <= 0) {
      this.timerCounter += TIMER_DIV;
      if (this.timerf) { this.tc = (this.tc + 1) & 0xFF; if (this.tc === 0) this.tf = 1; }
    }
  };

  Cpu.prototype.step = function () {
    if (this.halt || this.resetFlag) { this.cycles += 8; return 8; }
    if (this.ei && this.stack === 0) {
      if (this.ef) { this.ef = 0; this.interrupt(8); }
      else if (this.tf) { this.tf = 0; this.interrupt(4); }
    }
    var op = this.romByte(this.pc);
    var cyc = this.exec(op);
    this.soundClock(cyc);
    this.timerClock(cyc);
    this.instrCount++;
    this.cycles += cyc;
    return cyc;
  };

  Cpu.prototype.runCycles = function (n) {
    var left = n;
    while (left > 0) left -= this.step();
  };

  Cpu.prototype.exec = function (op) {
    var a = this.acc, r = this.wr, t;
    switch (op) {
      case 0x00: this.cf = a & 1; this.acc = (this.cf << 3) | (a >> 1); this.pc++; return 4;
      case 0x01: this.cf = a >> 3; this.acc = (this.cf | (a << 1)) & 0xF; this.pc++; return 4;
      case 0x02: t = a & 1; this.acc = (this.cf << 3) | (a >> 1); this.cf = t; this.pc++; return 4;
      case 0x03: t = a >> 3; this.acc = (this.cf | (a << 1)) & 0xF; this.cf = t; this.pc++; return 4;
      case 0x04: this.acc = this.readRAM(0); this.pc++; return 4;
      case 0x05: this.writeRAM(0, a); this.pc++; return 4;
      case 0x06: this.acc = this.readRAM(2); this.pc++; return 4;
      case 0x07: this.writeRAM(2, a); this.pc++; return 4;
      case 0x08: t = a + this.readRAM(0) + this.cf; this.cf = t > 15 ? 1 : 0; this.acc = t & 0xF; this.pc++; return 4;
      case 0x09: t = a + this.readRAM(0); this.cf = t > 15 ? 1 : 0; this.acc = t & 0xF; this.pc++; return 4;
      case 0x0a: t = a + (this.readRAM(0) ^ 0xF) + this.cf; this.cf = t > 15 ? 1 : 0; this.acc = t & 0xF; this.pc++; return 4;
      case 0x0b: t = a + (this.readRAM(0) ^ 0xF) + 1; this.cf = t > 15 ? 1 : 0; this.acc = t & 0xF; this.pc++; return 4;
      case 0x0c: this.writeRAM(0, (this.readRAM(0) + 1) & 0xF); this.pc++; return 4;
      case 0x0d: this.writeRAM(0, (this.readRAM(0) - 1) & 0xF); this.pc++; return 4;
      case 0x0e: this.writeRAM(2, (this.readRAM(2) + 1) & 0xF); this.pc++; return 4;
      case 0x0f: this.writeRAM(2, (this.readRAM(2) - 1) & 0xF); this.pc++; return 4;
      case 0x10: case 0x12: case 0x14: case 0x16: case 0x18:
        r[(op >> 1) & 7] = (r[(op >> 1) & 7] + 1) & 0xF; this.pc++; return 4;
      case 0x11: case 0x13: case 0x15: case 0x17: case 0x19:
        r[(op >> 1) & 7] = (r[(op >> 1) & 7] - 1) & 0xF; this.pc++; return 4;
      case 0x1a: this.acc = a & this.readRAM(0); this.pc++; return 4;
      case 0x1b: this.acc = a ^ this.readRAM(0); this.pc++; return 4;
      case 0x1c: this.acc = a | this.readRAM(0); this.pc++; return 4;
      case 0x1d: this.writeRAM(0, this.readRAM(0) & a); this.pc++; return 4;
      case 0x1e: this.writeRAM(0, this.readRAM(0) ^ a); this.pc++; return 4;
      case 0x1f: this.writeRAM(0, this.readRAM(0) | a); this.pc++; return 4;
      case 0x20: case 0x22: case 0x24: case 0x26: case 0x28: r[(op >> 1) & 7] = a; this.pc++; return 4;
      case 0x21: case 0x23: case 0x25: case 0x27: case 0x29: this.acc = r[(op >> 1) & 7]; this.pc++; return 4;
      case 0x2a: this.cf = 0; this.pc++; return 4;
      case 0x2b: this.cf = 1; this.pc++; return 4;
      case 0x2c: this.ei = 1; this.pc++; return 4;
      case 0x2d: this.ei = 0; this.pc++; return 4;
      case 0x2e: this.pc = (this.pc & 0xF000) | (this.stack & 0xFFF); this.stack = 0; return 4;
      case 0x2f: this.pc = (this.pc & 0xF000) | (this.stack & 0xFFF); this.cf = (this.stack >> 12) & 1; this.stack = 0; return 4;
      case 0x30: this.pa = a; this.pc++; return 4;
      case 0x31: this.acc = (a + 1) & 0xF; this.pc++; return 4;
      case 0x32: this.acc = this.pm; this.pc++; return 4;
      case 0x33: this.acc = this.ps; this.pc++; return 4;
      case 0x34: this.acc = this.pp; this.pc++; return 4;
      case 0x35: this.pc++; return 4;
      case 0x36: if (a > 9 || this.cf) { this.acc = (a + 6) & 0xF; this.cf = 1; } this.pc++; return 4;
      case 0x37: this.pc += 2; this.halt = 1; this.ef = 0; this.snd.on = false;
        this.sound.events.push({ t: this.cycles, type: 'off' }); return 8;
      case 0x38: this.timerf = 1; this.pc++; return 4;
      case 0x39: this.timerf = 0; this.pc++; return 4;
      case 0x3a: this.acc = this.tc & 0xF; this.pc++; return 4;
      case 0x3b: this.acc = (this.tc >> 4) & 0xF; this.pc++; return 4;
      case 0x3c: this.tc = (this.tc & 0xF0) | a; this.pc++; return 4;
      case 0x3d: this.tc = (this.tc & 0x0F) | (a << 4); this.pc++; return 4;
      case 0x3e: this.pc++; return 4;
      case 0x3f: this.acc = (a - 1) & 0xF; this.pc++; return 4;
      case 0x40: t = a + (this.romByte(this.pc + 1) & 0xF); this.cf = t > 15 ? 1 : 0; this.acc = t & 0xF; this.pc += 2; return 8;
      case 0x41: t = a + (this.romByte(this.pc + 1) ^ 0xF) + 1; this.cf = t > 15 ? 1 : 0; this.acc = t & 0xF; this.pc += 2; return 8;
      case 0x42: this.acc = a & (this.romByte(this.pc + 1) & 0xF); this.pc += 2; return 8;
      case 0x43: this.acc = a ^ (this.romByte(this.pc + 1) & 0xF); this.pc += 2; return 8;
      case 0x44: this.acc = a | (this.romByte(this.pc + 1) & 0xF); this.pc += 2; return 8;
      case 0x45: t = this.romByte(this.pc + 1) & 0xF; this.snd.on = true; this.snd.note = 0; this.snd.ch = t;
        this.sound.events.push({ t: this.cycles, type: 'start', ch: t }); this.pc += 2; return 8;
      case 0x46: r[4] = this.romByte(this.pc + 1) & 0xF; this.pc += 2; return 8;
      case 0x47: this.tc = this.romByte(this.pc + 1); this.pc += 2; return 8;
      case 0x48: this.snd.repeat = false; this.pc++; return 4;
      case 0x49: this.snd.repeat = true; this.pc++; return 4;
      case 0x4a: this.snd.on = false; this.sound.events.push({ t: this.cycles, type: 'off' }); this.pc++; return 4;
      case 0x4b: this.snd.on = true; this.snd.note = 0; this.snd.ch = a;
        this.sound.events.push({ t: this.cycles, type: 'start', ch: a }); this.pc++; return 4;
      case 0x4c: this.pc += 1; t = (this.pc & 0xFF00) | (a << 4) | this.readRAM(0);
        this.acc = this.romByte(t) & 0xF; r[4] = (this.romByte(t) >> 4) & 0xF; return 8;
      case 0x4d: this.pc += 1; t = (this.pc & 0xF000) | 0xF00 | (a << 4) | this.readRAM(0);
        this.acc = this.romByte(t) & 0xF; r[4] = (this.romByte(t) >> 4) & 0xF; return 8;
      case 0x4e: this.pc += 1; t = (this.pc & 0xFF00) | (a << 4) | r[4];
        this.acc = this.romByte(t) & 0xF; this.writeRAM(0, (this.romByte(t) >> 4) & 0xF); return 8;
      case 0x4f: this.pc += 1; t = (this.pc & 0xF000) | 0xF00 | (a << 4) | r[4];
        this.acc = this.romByte(t) & 0xF; this.writeRAM(0, (this.romByte(t) >> 4) & 0xF); return 8;
      default: break;
    }
    if (op >= 0x50 && op <= 0x5f) { r[0] = op & 0xF; r[1] = this.romByte(this.pc + 1) & 0xF; this.pc += 2; return 8; }
    if (op >= 0x60 && op <= 0x6f) { r[2] = op & 0xF; r[3] = this.romByte(this.pc + 1) & 0xF; this.pc += 2; return 8; }
    if (op >= 0x70 && op <= 0x7f) { this.acc = op & 0xF; this.pc++; return 4; }
    if (op >= 0x80 && op <= 0x9f) {
      var al = this.romByte(this.pc + 1); this.pc += 2;
      if (a & (1 << ((op >> 3) & 3))) this.pc = (this.pc & 0xF800) | ((op & 7) << 8) | al;
      return 8;
    }
    if (op >= 0xa0 && op <= 0xdf) {
      var al2 = this.romByte(this.pc + 1); this.pc += 2;
      var cond = false;
      if (op < 0xa8) cond = r[0] !== 0;
      else if (op < 0xb0) cond = r[1] !== 0;
      else if (op < 0xb8) cond = a === 0;
      else if (op < 0xc0) cond = a !== 0;
      else if (op < 0xc8) cond = this.cf !== 0;
      else if (op < 0xd0) cond = this.cf === 0;
      else if (op < 0xd8) { cond = this.tf !== 0; if (cond) this.tf = 0; }
      else cond = r[4] !== 0;
      if (cond) this.pc = (this.pc & 0xF800) | ((op & 7) << 8) | al2;
      return 8;
    }
    if (op >= 0xe0 && op <= 0xef) { this.pc = (this.pc & 0xF000) | ((op & 0xF) << 8) | this.romByte(this.pc + 1); return 8; }
    if (op >= 0xf0) { this.stack = (this.pc + 2) & 0xFFF; this.pc = (this.pc & 0xF000) | ((op & 0xF) << 8) | this.romByte(this.pc + 1); return 8; }
    this.pc++; return 4;
  };

  var BLANK = new Uint8Array(256);   // 全 0 = 全部笔段熄灭（CPU 休眠/复位时屏幕不驱动）

  function createCore() {
    var cpu = new Cpu(ROM, SROM);
    var api = {
      cycles: 0,
      sound: cpu.sound,
      cpu: cpu,
      setButton: function (name, down) { cpu.setButton(name, down); },
      reset: function () { cpu.reset(); this.cycles = cpu.cycles; },
      runCycles: function (n) { cpu.runCycles(n); this.cycles = cpu.cycles; }
    };
    // 屏幕内容：休眠（HALT）或复位时返回全灭的显存，与实机不驱动 LCD 一致
    Object.defineProperty(api, 'ram', {
      get: function () { return (cpu.halt || cpu.resetFlag) ? BLANK : cpu.ram; }
    });
    Object.defineProperty(api, 'halted', {
      get: function () { return !!(cpu.halt || cpu.resetFlag); }
    });
    return api;
  }

  g.E23 = g.E23 || {};
  g.E23.createCore = createCore;
  g.E23.BUTTONS = BTN_NAMES;
  g.E23.CLOCK = CLOCK;
  g.E23.TIMER_DIV = TIMER_DIV;
})(typeof window !== 'undefined' ? window : globalThis);
