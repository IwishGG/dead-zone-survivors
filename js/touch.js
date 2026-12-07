// ===================== 手机触屏：左浮动摇杆（推到外圈 = 冲刺）+ 右侧固定开火摇杆 =====================
// 右侧沿用手游里最常见的射击摇杆：
//   · 按住不拖 → 自动瞄准最近的可见敌人并持续开火（没有敌人就朝面前开火）
//   · 拖动     → 手动瞄准（带轻微吸附），按住期间持续开火
//   · 轻点     → 至少打出一发（射速冷却中也会缓存这次点击）
(function (G) {
  const coarse = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  const isTouch = !!(coarse || (navigator.maxTouchPoints > 0 && 'ontouchstart' in window)) || /[?&]touch\b/.test(location.search);
  const TC = (G.touch = { on: isTouch, mx: 0, mz: 0, ax: 0, az: 0, aiming: false, manual: false, fire: false, tapT: 0, sprint: false });
  G.lowSpec = isTouch;
  TC.setSprint = (v) => { TC.sprint = v; };
  if (!isTouch) return;
  document.body.classList.add('touch', 'lowspec');

  // 开始界面改成触屏说明
  const grid = document.querySelector('.ctrl-grid');
  if (grid) grid.innerHTML = [
    ['左边拖动', '移动'], ['推到最外圈', '冲刺'], ['按住开火键', '自动瞄准射击'], ['拖动开火键', '手动瞄准射击'],
    ['点提示框', '互动 / 搜刮'], ['点武器栏', '切枪 / 治疗 / 手电'], ['换弹 / 治疗', '开火键旁边'], ['背包 / 视角 / 弹种 / 暂停', '顶部按钮'],
  ].map(([k, v]) => `<div><b>${k}</b>${v}</div>`).join('');

  document.querySelectorAll('[data-close]').forEach((b) => (b.textContent = '关闭 ✕'));
  const foot = document.querySelector('.screen .foot');
  if (foot) foot.textContent = '提示：戴红臂章的掠夺者会开枪，换穿甲弹（顶部“弹种”）才打得穿他们的防弹衣 · 超重会变慢';
  const root = document.createElement('div');
  root.id = 'touch'; root.className = 'hidden';
  root.innerHTML = `
    <div class="tz" id="tz-l"></div><div class="tz" id="tz-r"></div>
    <div class="stick" id="st-l"><i></i><em>冲刺</em></div>
    <div id="fs"><b class="base"></b><i><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></i></div>
    <div class="tbtn sm2" id="tb-reload" data-k="reload">换弹</div>
    <div class="tbtn sm2" id="tb-heal" data-k="heal">治疗</div>
    <div class="ttop"><div class="tbtn sm" data-k="bag">背包</div><div class="tbtn sm" data-k="flash">手电</div><div class="tbtn sm" data-k="view">视角</div><div class="tbtn sm" data-k="ammo">弹种</div><div class="tbtn sm" data-k="pause">暂停</div></div>`;
  document.body.appendChild(root);
  const rot = document.createElement('div');
  rot.id = 'rotate'; rot.innerHTML = '<div class="phone"></div><p>请将手机横过来游玩</p>';
  document.body.appendChild(rot);
  const buzz = (ms) => { try { navigator.vibrate && navigator.vibrate(ms); } catch (_) { /* ignore */ } };

  // ---------------- 左：浮动移动摇杆，推到外圈冲刺 ----------------
  const R = 58, DEAD = 0.14, SPRINT_IN = 0.97, SPRINT_OUT = 0.82;
  {
    const zone = document.getElementById('tz-l'), el = document.getElementById('st-l'), knob = el.querySelector('i');
    let id = null, ox = 0, oy = 0;
    zone.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      id = e.pointerId; try { zone.setPointerCapture(id); } catch (_) { /* ignore */ }
      ox = e.clientX; oy = e.clientY;
      el.style.transform = `translate(${ox}px, ${oy}px)`; el.classList.add('on');
      knob.style.transform = 'translate(-50%, -50%)'; e.preventDefault();
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      let dx = e.clientX - ox, dy = e.clientY - oy;
      const l = Math.hypot(dx, dy);
      if (l > R * 1.5) { // 手指拖得太远时底座跟过去（这时一定在冲刺区）
        const k = (l - R * 1.5) / l; ox += dx * k; oy += dy * k; dx = e.clientX - ox; dy = e.clientY - oy;
        el.style.transform = `translate(${ox}px, ${oy}px)`;
      }
      const raw = Math.hypot(dx, dy) / R, c = raw > 1 ? 1 / raw : 1;
      knob.style.transform = `translate(calc(-50% + ${dx * c}px), calc(-50% + ${dy * c}px))`;
      const x = (dx * c) / R, y = (dy * c) / R, m = Math.hypot(x, y);
      if (m < DEAD) { TC.mx = TC.mz = 0; } else { TC.mx = x; TC.mz = y; }
      // 冲刺：推到最外圈进入，收回到 82% 以内退出（滞回，避免边缘抖动）
      const sp = TC.sprint ? raw > SPRINT_OUT : raw >= SPRINT_IN;
      if (sp !== TC.sprint) { TC.sprint = sp; el.classList.toggle('sprint', sp); if (sp) buzz(12); }
    });
    const end = (e) => { if (e.pointerId !== id) return; id = null; el.classList.remove('on', 'sprint'); TC.mx = TC.mz = 0; TC.sprint = false; };
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
  }

  // ---------------- 右：固定开火摇杆 ----------------
  // 右半屏任意位置按下都算按住开火键；方向 = 手指相对按下点的位移（不会因为没按准中心而跳方向），
  // 摇杆头画在固定的底座上
  {
    const zone = document.getElementById('tz-r'), fs = document.getElementById('fs'), knob = fs.querySelector('i');
    const FR = 62, AIM_DEAD = 0.28;
    let id = null, sx = 0, sy = 0, t0 = 0;
    zone.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      id = e.pointerId; try { zone.setPointerCapture(id); } catch (_) { /* ignore */ }
      sx = e.clientX; sy = e.clientY; t0 = performance.now();
      TC.fire = true; TC.aiming = true; TC.manual = false; TC.shots = 0;
      fs.classList.add('firing'); knob.style.transform = 'translate(-50%, -50%)'; e.preventDefault();
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const dx = e.clientX - sx, dy = e.clientY - sy, l = Math.hypot(dx, dy), m = l / FR, c = m > 1 ? 1 / m : 1;
      knob.style.transform = `translate(calc(-50% + ${dx * c}px), calc(-50% + ${dy * c}px))`;
      if (m > AIM_DEAD) { TC.manual = true; TC.ax = dx / l; TC.az = dy / l; }
      else if (TC.manual && m < AIM_DEAD * 0.6) TC.manual = false; // 拖回中心 → 回到自动瞄准
      fs.classList.toggle('manual', TC.manual);
    });
    const end = (e) => {
      if (e.pointerId !== id) return; id = null;
      // 轻点：这次按住期间一发都没打出去（射速冷却中），就缓存 0.25 秒
      if (!TC.shots && performance.now() - t0 < 300) TC.tapT = 0.25;
      TC.fire = false; TC.aiming = false; TC.manual = false;
      fs.classList.remove('firing', 'manual'); knob.style.transform = 'translate(-50%, -50%)';
    };
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
  }

  root.querySelectorAll('.tbtn').forEach((b) => b.addEventListener('pointerdown', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (G.touchAction) G.touchAction(b.dataset.k);
    b.classList.add('press'); setTimeout(() => b.classList.remove('press'), 120);
  }));

  TC.show = (v) => root.classList.toggle('hidden', !v);
  TC.reset = () => {
    TC.mx = TC.mz = 0; TC.aiming = TC.fire = TC.manual = TC.sprint = false; TC.tapT = 0;
    document.querySelectorAll('.stick').forEach((s) => s.classList.remove('on', 'sprint'));
    document.getElementById('fs').classList.remove('firing', 'manual');
  };

  TC.goFullscreen = function () {
    const d = document.documentElement;
    const req = d.requestFullscreen || d.webkitRequestFullscreen;
    try {
      const p = req && req.call(d, { navigationUI: 'hide' });
      const lock = () => { try { screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {}); } catch (_) { /* ignore */ } };
      if (p && p.then) p.then(lock).catch(() => {}); else lock();
    } catch (_) { /* 某些浏览器（如 iOS Safari）不支持全屏，忽略 */ }
  };
})(window.G);
