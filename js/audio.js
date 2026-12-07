// ===================== 合成音效（WebAudio，无需音频文件） =====================
(function (G) {
  let ctx = null, master, nbuf;
  const A = (G.Audio = {});

  A.init = function () {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.5;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);
    nbuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = nbuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  };

  let volK = 1; // 远处枪声用：临时整体压低音量
  function env(g, t, a, peak, dec) {
    peak *= volK;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }
  function noise(dur, type, freq, vol, q, delay) {
    if (!ctx) return;
    const t = ctx.currentTime + (delay || 0);
    const s = ctx.createBufferSource(); s.buffer = nbuf; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q || 0.7;
    const g = ctx.createGain(); env(g, t, 0.003, vol, dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t, Math.random() * 1.2); s.stop(t + dur + 0.05);
  }
  // 弹壳落地的金属轻响（限频，避免全自动时糊成一片）
  let tinkT = 0;
  A.tink = function (dist) {
    if (!ctx || dist > 14) return;
    const now = ctx.currentTime; if (now - tinkT < 0.05) return; tinkT = now;
    const v = 0.05 * (1 - dist / 14), f = 2600 + Math.random() * 1800;
    tone('sine', f, f * 0.96, 0.07, v); tone('triangle', f * 1.51, f * 1.45, 0.05, v * 0.5);
  };
  function tone(type, f0, f1, dur, vol, delay) {
    if (!ctx) return;
    const t = ctx.currentTime + (delay || 0);
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = ctx.createGain(); env(g, t, 0.005, vol, dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
  }

  A.shot = function (kind, sup, k) {
    if (k !== undefined && k < 1) { volK = Math.max(0.08, k); try { A.shot(kind, sup); } finally { volK = 1; } return; }
    if (sup) { noise(0.09, 'bandpass', 1500, 0.32, 1.3); tone('square', 380, 120, 0.05, 0.04); noise(0.04, 'highpass', 3000, 0.1, 1, 0.05); return; }
    // 四层：高频“啪”（crack）+ 中频枪身 + 低频冲击（thump）+ 尾音回响；另加一点机械声
    if (kind === 'pistol') {
      noise(0.04, 'highpass', 2400, 0.55); noise(0.16, 'lowpass', 3400, 0.95); tone('sine', 190, 42, 0.14, 0.9);
      noise(0.45, 'lowpass', 520, 0.2, 0.7, 0.03); noise(0.02, 'bandpass', 4200, 0.18, 4, 0.06);
    } else if (kind === 'rifle') {
      noise(0.035, 'highpass', 2600, 0.5); noise(0.12, 'lowpass', 2900, 0.85); tone('sine', 150, 38, 0.11, 0.85);
      noise(0.38, 'lowpass', 480, 0.22, 0.7, 0.02);
    } else {
      noise(0.05, 'highpass', 1800, 0.6); noise(0.42, 'lowpass', 1600, 1.15); tone('sine', 95, 24, 0.34, 1.2); tone('triangle', 60, 22, 0.3, 0.5);
      noise(0.8, 'lowpass', 380, 0.32, 0.7, 0.04);
      noise(0.07, 'bandpass', 2200, 0.28, 3, 0.38); noise(0.07, 'bandpass', 1700, 0.3, 3, 0.5);
    }
  };
  A.reload = () => { noise(0.05, 'bandpass', 2500, 0.25, 3); noise(0.06, 'bandpass', 1800, 0.3, 3, 0.35); tone('square', 900, 600, 0.03, 0.05, 0.6); };
  A.empty = () => tone('square', 1500, 1200, 0.03, 0.08);
  A.swap = () => { noise(0.05, 'bandpass', 2000, 0.2, 2); noise(0.05, 'bandpass', 2600, 0.2, 2, 0.12); };
  A.hit = () => noise(0.07, 'lowpass', 700, 0.4);
  // 命中确认音：短促的高频“咔”；击杀加一声低沉的闷响（霰弹多颗弹丸同时命中时限频）
  let tickT = 0;
  A.hitTick = function (kill) {
    if (!ctx) return;
    const now = ctx.currentTime; if (now - tickT < 0.035 && !kill) return; tickT = now;
    tone('square', 2300, 1700, 0.028, 0.07); noise(0.025, 'bandpass', 3800, 0.16, 3);
    if (kill) { tone('square', 1500, 1100, 0.05, 0.08, 0.03); tone('sine', 140, 50, 0.18, 0.4); }
  };
  A.kill = () => { noise(0.25, 'lowpass', 380, 0.45); tone('sawtooth', 120, 40, 0.3, 0.1); };
  A.hurt = () => { tone('sawtooth', 220, 90, 0.2, 0.16); noise(0.12, 'lowpass', 900, 0.4); };
  A.pickup = () => tone('sine', 660, 990, 0.08, 0.13);
  A.ui = () => tone('sine', 520, 700, 0.05, 0.07);
  A.loot = () => { noise(0.15, 'lowpass', 900, 0.3); tone('triangle', 400, 600, 0.1, 0.06, 0.1); };
  A.eat = () => { for (let i = 0; i < 3; i++) noise(0.05, 'bandpass', 900 + i * 200, 0.25, 2, i * 0.12); };
  A.craft = () => { noise(0.06, 'bandpass', 3000, 0.3, 4); noise(0.06, 'bandpass', 2200, 0.3, 4, 0.12); tone('triangle', 800, 1200, 0.12, 0.1, 0.2); };
  A.upgrade = () => { [523, 659, 784, 1046].forEach((f, i) => tone('triangle', f, f, 0.18, 0.12, i * 0.08)); };
  A.night = () => { tone('sawtooth', 70, 55, 2.2, 0.12); tone('sine', 110, 82, 2.2, 0.1); };
  A.groan = function (dist, type) {
    if (!ctx) return;
    const vol = Math.max(0, 1 - dist / 28) * (type === 'brute' ? 0.3 : 0.18);
    if (vol < 0.01) return;
    const t = ctx.currentTime, dur = 0.8 + Math.random() * 0.8;
    const base = type === 'brute' ? 55 : type === 'runner' ? 150 : 95;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(base * (0.9 + Math.random() * 0.3), t); o.frequency.linearRampToValueAtTime(base * 0.7, t + dur);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 5 + Math.random() * 6;
    const lg = ctx.createGain(); lg.gain.value = base * 0.15; lfo.connect(lg); lg.connect(o.frequency);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700; f.Q.value = 4;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.15); g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(f); f.connect(g); g.connect(master);
    o.start(t); lfo.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
  };
})(window.G);
