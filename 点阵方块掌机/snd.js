/* snd.js — WebAudio 蜂鸣器音色（单通道，后到音符/off/end 立即打断）
 * 事件由 core.sound.events 提供：
 *   { t, type:'start', ch } / { t, type:'note', ch, i, n, f, eff, dur } / { t, type:'off' } / { t, type:'end' }
 * 调度时间 = audioCtx.currentTime + (ev.t - coreCycles) / 1e6（1 周期 = 1 微秒）。
 * eff 取自实机声音掩码（通道 3,4,5,11 为 1）：eff=1 按「音效通道」处理——短促衰减的打击式音头；
 * eff=0 按「旋律/持续通道」处理——方波持续到该音符结束。两者都是单声道方波蜂鸣器音色。
 * 导出：E23.Snd.create() -> { handle(events, coreCycles), resume() }
 */
(function (g) {
  'use strict';
  var E23 = g.E23 = g.E23 || {};

  var LATE_LIMIT = 0.2;      // 过期超过 0.2 秒的事件直接丢弃
  var MASTER_VOL = 0.20;     // 主音量（适中，不刺耳）
  var ENV_PEAK = 0.55;       // 单音包络峰值（相对主音量）
  var TONE_LOWPASS = 3600;   // 低通截止（削弱方波高频毛刺）

  function create() {
    var ctx = null, master = null, tone = null;
    var voice = null;        // 当前唯一的发声通道 { osc, gain, start, end, stopped }

    function ensure() {
      if (ctx) return ctx;
      var AC = g.AudioContext || g.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { try { ctx = new AC(); } catch (e2) { ctx = null; return null; } }
      master = ctx.createGain();
      master.gain.value = MASTER_VOL;
      tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = TONE_LOWPASS;
      tone.Q.value = 0.6;
      tone.connect(master);
      master.connect(ctx.destination);
      return ctx;
    }

    function resume() {
      var c = ensure();
      if (!c) return;
      if (c.state !== 'running') {
        try { var p = c.resume(); if (p && p.catch) p.catch(function () {}); } catch (e) { /* 忽略 */ }
      }
    }

    // 立即（或在 when 时刻）掐断当前音
    function stopVoice(when) {
      if (!voice) return;
      var v = voice; voice = null;
      var now = ctx.currentTime;
      var t = (typeof when === 'number' && when > now) ? when : now;
      if (t < v.start) t = v.start;
      if (t >= v.end + 0.01) return;      // 自然结束即可
      try {
        var gn = v.gain.gain;
        if (typeof gn.cancelAndHoldAtTime === 'function' && t > now + 0.003) {
          gn.cancelAndHoldAtTime(t);
        } else {
          gn.cancelScheduledValues(t);
          gn.setValueAtTime(v.eff ? ENV_PEAK * 0.35 : ENV_PEAK, t);
        }
        gn.linearRampToValueAtTime(0.0001, t + 0.012);
        v.osc.stop(t + 0.03);
      } catch (e) { /* 已停止的节点忽略 */ }
    }

    // 排一个音：f 为 Hz，t0 为 AudioContext 开始时刻，dur 为持续秒数，eff ∈ {0,1}
    function schedule(f, t0, dur, eff) {
      var now = ctx.currentTime;
      if (t0 < now + 0.002) t0 = now + 0.002;
      if (!(dur > 0)) dur = 2.0;            // 没有 dur 时靠后续事件打断
      if (dur > 4.0) dur = 4.0;
      dur = Math.max(dur, 0.006);
      var tEnd = t0 + dur;
      var osc = ctx.createOscillator();
      var gnode = ctx.createGain();
      osc.type = 'square';
      var hz = Math.max(40, Math.min(12000, f));
      osc.frequency.setValueAtTime(hz, t0);
      var gn = gnode.gain;
      if (eff) {
        // 音效通道：快起 + 指数衰减的「嘀/嗒」音头，尾音很轻
        gn.setValueAtTime(0.0001, t0);
        gn.linearRampToValueAtTime(ENV_PEAK, t0 + 0.002);
        gn.exponentialRampToValueAtTime(ENV_PEAK * 0.16, t0 + Math.min(0.075, dur * 0.9 + 0.004));
        gn.exponentialRampToValueAtTime(ENV_PEAK * 0.03, Math.max(tEnd, t0 + 0.08));
      } else {
        // 持续通道：短起音、平顶、尾部 8ms 收尾防爆音
        var rel = Math.min(0.008, dur * 0.3);
        gn.setValueAtTime(0.0001, t0);
        gn.linearRampToValueAtTime(ENV_PEAK, t0 + Math.min(0.003, dur * 0.2));
        gn.setValueAtTime(ENV_PEAK, Math.max(t0 + 0.003, tEnd - rel));
        gn.linearRampToValueAtTime(0.0001, tEnd);
      }
      osc.connect(gnode);
      gnode.connect(tone);
      osc.start(t0);
      osc.stop(tEnd + 0.02);
      voice = { osc: osc, gain: gnode, start: t0, end: tEnd, eff: eff ? 1 : 0 };
    }

    // 每帧调用：消费 core.sound.events；coreCycles 为当前核心周期数
    function handle(events, coreCycles) {
      if (!events || !events.length) return;
      var c = ensure();
      if (!c || c.state !== 'running') return;   // 自动播放策略：上下文未运行则丢弃
      var now = c.currentTime;
      for (var i = 0; i < events.length; i++) {
        var ev = events[i];
        if (!ev) continue;
        var t = now + (ev.t - coreCycles) / 1e6;
        if (ev.type === 'start') {
          stopVoice(t);
        } else if (ev.type === 'note') {
          stopVoice(t);                           // 同时只有一个发声通道
          if (!(ev.f > 0)) continue;              // 休止
          if (t < c.currentTime - LATE_LIMIT) continue;   // 过期太久，丢弃
          schedule(ev.f, t, (ev.dur || 0) / 1e6, ev.eff ? 1 : 0);
        } else if (ev.type === 'off' || ev.type === 'end') {
          if (t < c.currentTime - LATE_LIMIT) continue;
          stopVoice(t);
        }
      }
    }

    return { handle: handle, resume: resume };
  }

  E23.Snd = { create: create };
})(window);
