// ===================== 界面：HUD / 背包 / 配件 / 工作台 / 小地图 / 枪械 3D 预览 =====================
(function (G) {
  const T = THREE;
  const $ = (s) => document.querySelector(s);
  const UI = (G.UI = { cur: null });
  const el = {};
  let bagSel = -1, viewW = 'pistol', benchTab = 'upgrade';
  const CATN = { ammo: '弹药', med: '医疗', food: '食物饮水', mat: '材料', attach: '枪械配件', gear: '护具' };
  const SLOT_ORDER = ['muzzle', 'optic', 'mag', 'under'];

  UI.init = function () {
    // 生命：胶囊条；饱食 / 水分 / 体力：圆环（参考图底部的布局）
    const hp = document.querySelector('.sbar.hp');
    el.hp = { root: hp, fill: hp.querySelector('.fill'), val: hp.querySelector('.val') };
    el.rings = {};
    for (const k of ['hunger', 'thirst', 'stamina']) { const r = document.querySelector('.ring.' + k); el.rings[k] = { root: r, fg: r.querySelector('.fg') }; }
    // 底部快捷栏：3 把枪 + 医疗 / 头盔 / 护甲 / 手电；当前武器上方浮着弹种标签和弹量
    el.wb = $('#weaponbar');
    el.wslots = {};
    const tap = (d, act) => d.addEventListener('pointerdown', (e) => { if (G.touch.on) { e.preventDefault(); G.touchAction(act); } });
    G.WORDER.forEach((w, i) => {
      const d = document.createElement('div'); d.className = 'wslot';
      d.innerHTML = `<div class="atop"><div class="arow"><span class="atag"></span><kbd>T</kbd></div><div class="cnt"><b class="mag"></b><span class="res"></span><i class="rl"><u></u></i></div></div>`
        + `<div class="box">${G.WICONS[w]}<span class="lv"></span><span class="am"></span></div><span class="key">${i + 1}</span>`;
      el.wb.appendChild(d);
      el.wslots[w] = { root: d, lv: d.querySelector('.lv'), am: d.querySelector('.am'), tag: d.querySelector('.atag'), mag: d.querySelector('.mag'), res: d.querySelector('.res'), rl: d.querySelector('.rl u') };
      tap(d, 'w' + i);
    });
    const sep = document.createElement('i'); sep.className = 'sep'; el.wb.appendChild(sep);
    el.q = {};
    for (const [k, key, act] of [['med', 'Q', 'heal'], ['helm', '盔', 'bag'], ['armor', '甲', 'bag'], ['flash', 'F', 'flash']]) {
      const d = document.createElement('div'); d.className = 'wslot q ' + k;
      d.innerHTML = `<div class="box"><span class="ic"></span><span class="am"></span><i class="d"><u></u></i></div><span class="key">${key}</span>`;
      el.wb.appendChild(d); el.q[k] = { root: d, ic: d.querySelector('.ic'), am: d.querySelector('.am'), d: d.querySelector('.d u') };
      tap(d, act);
    }
    el.q.flash.ic.innerHTML = '<svg viewBox="0 0 32 32"><path d="M5 12h11l6-5v18l-6-5H5z" fill="#cfc8b4"/><path d="M25 10l4-2.5M26 16h4.5M25 22l4 2.5" stroke="#ffe7a0" stroke-width="2" stroke-linecap="round"/></svg>';
    el.load = $('#load'); el.loadSt = el.load.querySelector('.ls'); el.loadKg = el.load.querySelector('.lk');
    el.cd = $('#nightcd'); el.beacon = $('#beacon'); el.bArr = el.beacon.querySelector('.arr'); el.bDist = el.beacon.querySelector('.dist'); el.bLb = el.beacon.querySelector('.lb');
    el.hints = $('#hints'); el.mmc = $('#minimap'); el.hb = $('#hbars');
    $('#helpchip').addEventListener('click', () => UI.toggleHints());
    el.beacon.addEventListener('pointerdown', (e) => { e.preventDefault(); UI.toggleMap(); });
    $('#prompt').addEventListener('pointerdown', (e) => { if (G.touch.on) { e.preventDefault(); G.touchAction('interact'); } });
    el.day = $('#clock-day'); el.time = $('#clock-time'); el.phase = $('#clock-phase'); el.kills = $('#kills');
    el.prompt = $('#prompt'); el.use = $('#usebar'); el.ufill = el.use.querySelector('.fill'); el.ulbl = el.use.querySelector('.lbl');
    el.vig = $('#vignette'); el.ch = $('#crosshair'); el.feed = $('#feed'); el.banner = $('#banner');
    el.mm = el.mmc.getContext('2d');
    try { if (localStorage.getItem('zs_map') === '1') el.mmc.classList.remove('hidden'); } catch (e) { /* 忽略 */ }

    document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => UI.close()));
    $('#bag-sort').onclick = () => { G.S.inv.sort(); bagSel = -1; G.Audio.ui(); UI.renderBag(); };
    document.querySelectorAll('#bench-tabs button').forEach((b) => (b.onclick = () => {
      benchTab = b.dataset.tab; document.querySelectorAll('#bench-tabs button').forEach((x) => x.classList.toggle('on', x === b));
      G.Audio.ui(); UI.renderBench();
    }));
    pvInit();
    buildMinimapBg();
  };

  // ---------------- HUD ----------------
  UI.toggleHints = () => { el.hints.classList.toggle('hidden'); G.Audio.ui(); };
  UI.toggleMap = () => {
    const on = !el.mmc.classList.toggle('hidden');
    try { localStorage.setItem('zs_map', on ? '1' : '0'); } catch (e) { /* 忽略 */ }
    G.Audio.ui();
  };
  // 只在值变化时改 DOM
  const set = (o, k, v) => { if (o['_' + k] !== v) { o['_' + k] = v; return true; } return false; };
  const mmss = (t) => { t = Math.max(0, Math.round(t)); return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0'); };
  let vigFlash = 0;
  UI.hud = function (dt) {
    const S = G.S, P = S.player, W = G.World;
    // 生命胶囊
    const hpP = Math.max(0, Math.min(1, P.hp / P.maxHp));
    if (set(el.hp, 'v', Math.round(hpP * 200))) {
      el.hp.fill.style.width = hpP * 100 + '%'; el.hp.val.textContent = Math.ceil(Math.max(0, P.hp)) + ' / ' + P.maxHp;
      el.hp.root.classList.toggle('low', hpP < 0.25);
    }
    for (const [k, v] of [['hunger', P.hunger], ['thirst', P.thirst], ['stamina', P.stamina]]) {
      const r = el.rings[k], pc = Math.max(0, Math.min(100, v));
      if (!set(r, 'v', Math.round(pc))) continue;
      r.fg.style.strokeDasharray = pc + ' 100'; r.root.classList.toggle('low', pc < 25);
    }
    // 武器栏
    const aid = G.ammoOf(P.cur), ad = G.AMMO[aid];
    for (const w of G.WORDER) {
      const s = el.wslots[w], ws = P.weapons[w], on = w === P.cur;
      if (set(s, 'on', on)) s.root.classList.toggle('on', on);
      const lv = '★'.repeat(ws.level);
      if (set(s, 'lv', lv)) s.lv.textContent = lv;
      const am = String(ws.ammo);
      if (set(s, 'am', am)) s.am.textContent = am;
      if (!on) continue;
      const tag = `<span class="t-${ad.tag.toLowerCase()}">${ad.short}</span>` + (ad.pen > 1 ? `<small>穿透${ad.pen}</small>` : '');
      if (set(s, 'tag', tag)) s.tag.innerHTML = tag;
      if (set(s, 'mag', am)) s.mag.textContent = am.padStart(2, '0');
      s.mag.classList.toggle('low', ws.ammo <= Math.ceil(P.stats.mag * 0.25));
      const res = '/' + S.inv.count(aid);
      if (set(s, 'res', res)) s.res.textContent = res;
      s.rl.style.width = P.reloadT > 0 ? ((1 - P.reloadT / P.reloadDur) * 100) + '%' : '0%';
      if (set(s, 'rld', P.reloadT > 0)) s.root.classList.toggle('reloading', P.reloadT > 0);
    }
    // 医疗 / 护具 / 手电
    const nk = S.inv.count('medkit'), nb = S.inv.count('bandage');
    if (set(el.q.med, 'k', nk + ':' + nb)) {
      el.q.med.ic.innerHTML = G.ICONS[nk > 0 ? 'medkit' : 'bandage']; el.q.med.am.textContent = nk + nb;
      el.q.med.root.classList.toggle('empty', nk + nb === 0);
    }
    for (const k of ['helm', 'armor']) {
      const g = P.gear[k], q = el.q[k];
      if (!set(q, 'k', g ? g.id + ':' + Math.ceil(g.dur) : '-')) continue;
      q.root.classList.toggle('empty', !g);
      if (!g) { q.ic.innerHTML = ''; q.am.textContent = ''; q.d.style.width = '0'; continue; }
      const def = G.GEAR[g.id], f = g.dur / def.dur;
      q.ic.innerHTML = G.ICONS[g.id]; q.am.textContent = def.lvl + '级'; q.d.style.width = f * 100 + '%';
      q.root.classList.toggle('low', f < 0.3); q.root.classList.toggle('broken', g.dur <= 0);
    }
    if (set(el.q.flash, 'on', !!P.flashOn)) el.q.flash.root.classList.toggle('lit', !!P.flashOn);
    // 负重状态（左下角）
    const r = P.wt / P.wtCap, st = r < 0.5 ? '轻盈' : r <= 1 ? '正常' : r <= 1.25 ? '负重' : '超重';
    if (set(el, 'ld', st + P.wt.toFixed(1))) {
      el.loadSt.textContent = st; el.loadKg.textContent = P.wt.toFixed(1) + ' / ' + P.wtCap + ' kg';
      el.load.className = r < 0.5 ? 'light' : r <= 1 ? '' : r <= 1.25 ? 'heavy' : 'over';
    }
    // 时钟 + 入夜 / 天亮倒计时
    const h = G.hour(), hh = Math.floor(h), mm = Math.floor((h - hh) * 60 / 10) * 10;
    const ts = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
    if (set(el, 'ts', ts)) el.time.textContent = ts;
    const dstr = '第 ' + S.day + ' 天';
    if (set(el, 'dd', dstr)) el.day.textContent = dstr;
    const night = G.isNight();
    if (set(el, 'nt', night)) { el.phase.textContent = night ? '夜晚' : '白天'; el.phase.classList.toggle('night', night); el.cd.classList.toggle('night', night); }
    const left = ((night ? 5 : 20) - h + 24) % 24 * (G.DAY_LEN || 300) / 24;
    const cd = (night ? '距离天亮 ' : '距离入夜 ') + '<b>' + mmss(left) + '</b>';
    if (set(el, 'cdv', cd)) { el.cd.innerHTML = cd; el.cd.classList.toggle('soon', !night && left < 30); }
    const ks = `击杀 <b>${S.kills}</b>`;
    if (set(el, 'ks', ks)) el.kills.innerHTML = ks;
    // 回营地的方向（屏幕上方 = 世界 -z，右 = +x）
    const B = W.base, bx = (B.minX + B.maxX) / 2, bz = (B.minZ + B.maxZ) / 2, dx = bx - P.x, dz = bz - P.z;
    const inBase = P.x > B.minX && P.x < B.maxX && P.z > B.minZ && P.z < B.maxZ;
    const dist = inBase ? '' : Math.round(Math.hypot(dx, dz)) + ' M';
    if (set(el, 'bd', dist)) { el.bDist.textContent = dist; el.bLb.textContent = inBase ? '在营地' : '营地'; el.beacon.classList.toggle('home', inBase); }
    if (!inBase) el.bArr.style.transform = `rotate(${Math.atan2(dx, -dz).toFixed(3)}rad)`;
    // 使用进度
    if (P.use) { el.use.classList.remove('hidden'); el.ulbl.textContent = P.use.label; el.ufill.style.width = (P.use.t / P.use.dur) * 100 + '%'; }
    else el.use.classList.add('hidden');
    // 受伤暗角
    vigFlash = Math.max(0, vigFlash - dt * 2.2);
    const low = P.hp < 30 ? 0.35 + Math.sin(S.time * 5) * 0.15 : 0;
    el.vig.style.opacity = Math.max(vigFlash, low);
  };
  UI.hurt = () => { vigFlash = 1; };

  UI.crosshair = function (x, y, gap, hit, mark, kind) {
    el.ch.style.transform = `translate(${x}px, ${y}px)`;
    if (!el.hm) { el.hm = document.createElement('em'); el.hm.className = 'hm'; el.hm.innerHTML = '<s></s><s></s><s></s><s></s>'; el.ch.appendChild(el.hm); }
    const mk = kind === 'kill' ? mark / 0.42 : mark / 0.22, ms = mk > 0 ? Math.round(mk * 20) : 0;
    if (el.hm._m !== ms || el.hm._k !== kind) {
      el.hm._m = ms; el.hm._k = kind;
      el.hm.className = 'hm' + (kind === 'kill' ? ' kill' : '');
      el.hm.style.opacity = Math.min(1, mk * 1.6);
      el.hm.style.transform = `rotate(45deg) scale(${(kind === 'kill' ? 1.25 : 1) * (1 + (1 - mk) * 0.35)})`;
    }
    const g = Math.round(gap);
    if (el.ch._g !== g) {
      el.ch._g = g;
      el.ch.children[0].style.top = -(g + 9) + 'px'; el.ch.children[1].style.top = g + 'px';
      el.ch.children[2].style.left = -(g + 9) + 'px'; el.ch.children[3].style.left = g + 'px';
    }
    el.ch.classList.toggle('hit', hit);
  };
  UI.showCrosshair = (v) => el.ch.classList.toggle('hidden', !v || G.touch.on);

  UI.toast = function (html, color) {
    const d = document.createElement('div'); d.className = 'toast';
    if (color) d.style.borderLeftColor = color;
    d.innerHTML = html; el.feed.appendChild(d);
    while (el.feed.children.length > 7) el.feed.removeChild(el.feed.firstChild);
    setTimeout(() => d.classList.add('out'), 2800); setTimeout(() => d.remove(), 3400);
  };
  let bannerT = null;
  UI.banner = function (title, sub, night) {
    el.banner.querySelector('h1').textContent = title; el.banner.querySelector('p').textContent = sub || '';
    el.banner.className = 'show' + (night ? ' night' : '');
    clearTimeout(bannerT); bannerT = setTimeout(() => (el.banner.className = night ? 'night' : ''), 3800);
  };
  let lastPrompt = null;
  UI.prompt = function (text, dim) {
    const key = text + '|' + dim;
    if (key === lastPrompt) return; lastPrompt = key;
    if (!text) { el.prompt.classList.add('hidden'); return; }
    el.prompt.classList.remove('hidden'); el.prompt.classList.toggle('dim', !!dim);
    el.prompt.innerHTML = (dim ? '' : `<span class="kc">${G.touch.on ? '点击' : 'E'}</span>`) + text;
  };

  // ---------------- 伤害数字 ----------------
  const nums = [], tv = new T.Vector3();
  UI.dmgNum = function (x, y, z, v, kind) {
    let d = nums.find((n) => !n.alive);
    if (!d) { if (nums.length > 50) return; d = { el: document.createElement('div'), p: new T.Vector3() }; $('#nums').appendChild(d.el); nums.push(d); }
    d.alive = true; d.t = 0; d.p.set(x, y, z); d.vx = (Math.random() - 0.5) * 1.2;
    d.el.className = 'dn' + (kind ? ' ' + kind : '');
    d.el.textContent = typeof v === 'number' ? Math.round(v) : v;
    d.el.style.display = 'block';
  };
  // ---------------- 敌人头顶血条 ----------------
  // 掠夺者在画面里就显示（一眼认出是持枪的人）；丧尸只在挨打后 4 秒内显示
  const hbs = [];
  function hbars(cam) {
    const S = G.S; let n = 0;
    const show = (e, y, kind) => {
      if (n >= 24) return;
      tv.set(e.x, y, e.z).project(cam);
      if (tv.z > 1 || Math.abs(tv.x) > 1.05 || Math.abs(tv.y) > 1.05) return;
      let b = hbs[n];
      if (!b) { b = { el: document.createElement('div') }; b.el.innerHTML = '<u></u>'; b.u = b.el.firstChild; el.hb.appendChild(b.el); hbs.push(b); }
      n++;
      const f = Math.max(0, e.hp / e.maxHp), sx = (tv.x * 0.5 + 0.5) * innerWidth, sy = (-tv.y * 0.5 + 0.5) * innerHeight;
      if (b.kind !== kind) { b.kind = kind; b.el.className = 'hb ' + kind; }
      if (b.f !== f) { b.f = f; b.u.style.width = f * 100 + '%'; }
      b.el.style.transform = `translate(${sx | 0}px, ${sy | 0}px)`;
      if (b.el.style.display !== 'block') b.el.style.display = 'block';
    };
    if (S.running && !S.over) {
      for (const r of S.raiders) if (!r.dead) show(r, 2.35, 'raider');
      for (const z of S.zombies) {
        if (z.dead) continue;
        if (z._hpS !== z.hp) { if (z._hpS !== undefined) z._hbT = S.time; z._hpS = z.hp; }
        if (z._hbT !== undefined && S.time - z._hbT < 4) show(z, 2.25 * z.def.scale, z.type === 'brute' ? 'brute' : 'zombie');
      }
    }
    for (let i = n; i < hbs.length; i++) if (hbs[i].el.style.display !== 'none') hbs[i].el.style.display = 'none';
  }
  UI.updateNums = function (dt, cam) {
    hbars(cam);
    for (const d of nums) {
      if (!d.alive) continue;
      d.t += dt;
      if (d.t > 0.9) { d.alive = false; d.el.style.display = 'none'; continue; }
      d.p.y += dt * 1.8; d.p.x += d.vx * dt;
      tv.copy(d.p).project(cam);
      const sx = (tv.x * 0.5 + 0.5) * innerWidth, sy = (-tv.y * 0.5 + 0.5) * innerHeight;
      const s = d.t < 0.12 ? 1 + (0.12 - d.t) * 5 : 1;
      d.el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%) scale(${s})`;
      d.el.style.opacity = d.t > 0.6 ? (0.9 - d.t) / 0.3 : 1;
    }
  };

  // ---------------- 小地图 ----------------
  const MM = { x0: -62, z0: -97, w: 160, h: 194, k: 2 };
  function buildMinimapBg() {
    const W = G.World;
    const c = document.createElement('canvas'); c.width = MM.w * MM.k; c.height = MM.h * MM.k;
    const g = c.getContext('2d');
    const X = (x) => (x - MM.x0) * MM.k, Z = (z) => (z - MM.z0) * MM.k;
    g.fillStyle = '#2d3524'; g.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < 1600; i++) {
      const x = MM.x0 + Math.random() * MM.w, z = MM.z0 + Math.random() * MM.h;
      if (W.fbm(x * 0.035 + 3, z * 0.035) > 0.5) { g.fillStyle = 'rgba(20,34,18,.55)'; g.fillRect(X(x) - 2, Z(z) - 2, 5, 5); }
    }
    g.fillStyle = '#2c5566';
    for (let z = MM.z0; z < MM.z0 + MM.h; z += 0.5) { const rx = W.riverX(z); g.fillRect(X(rx - W.RH), Z(z), W.RH * 2 * MM.k, MM.k); }
    g.fillStyle = '#4a4a4c'; g.fillRect(X(50), 0, 10 * MM.k, c.height);
    g.fillStyle = '#6a5a40'; g.fillRect(X(24), Z(-3), 26 * MM.k, 6 * MM.k);
    const B = W.base;
    g.fillStyle = '#5c4e38'; g.fillRect(X(B.minX), Z(B.minZ), (B.maxX - B.minX) * MM.k, (B.maxZ - B.minZ) * MM.k);
    g.strokeStyle = '#e8a33a'; g.lineWidth = 2; g.strokeRect(X(B.minX), Z(B.minZ), (B.maxX - B.minX) * MM.k, (B.maxZ - B.minZ) * MM.k);
    g.fillStyle = '#7a6a52'; g.fillRect(X(W.dock.minX), Z(W.dock.minZ), (W.dock.maxX - W.dock.minX) * MM.k, (W.dock.maxZ - W.dock.minZ) * MM.k);
    for (const b of W.buildings) { g.fillStyle = '#58534b'; g.fillRect(X(b.cx - b.w / 2), Z(b.cz - b.d / 2), b.w * MM.k, b.d * MM.k); g.strokeStyle = '#8a8478'; g.lineWidth = 1.5; g.strokeRect(X(b.cx - b.w / 2), Z(b.cz - b.d / 2), b.w * MM.k, b.d * MM.k); }
    MM.bg = c;
  }
  UI.minimap = function () {
    if (el.mmc.classList.contains('hidden')) return;
    const S = G.S, P = S.player, W = G.World, g = el.mm, R = 90;
    g.clearRect(0, 0, 180, 180);
    g.save(); g.beginPath(); g.arc(R, R, R, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#141713'; g.fillRect(0, 0, 180, 180);
    const px = (P.x - MM.x0) * MM.k, pz = (P.z - MM.z0) * MM.k;
    g.drawImage(MM.bg, px - R, pz - R, 180, 180, 0, 0, 180, 180);
    const toS = (x, z) => [R + (x - P.x) * MM.k, R + (z - P.z) * MM.k];
    // 工作台
    let [bx, bz] = toS(W.bench.x, W.bench.z);
    g.fillStyle = '#4fb0e8'; g.fillRect(bx - 4, bz - 4, 8, 8);
    for (const c of W.crates) {
      if (c.opened) continue;
      const [x, z] = toS(c.x, c.z);
      g.fillStyle = c.rare ? '#7fd0ff' : '#ffc04a';
      g.beginPath(); g.moveTo(x, z - 4); g.lineTo(x + 3.5, z); g.lineTo(x, z + 4); g.lineTo(x - 3.5, z); g.fill();
    }
    for (const p of S.pickups) { const [x, z] = toS(p.x, p.z); g.fillStyle = '#e6e1d3'; g.fillRect(x - 1, z - 1, 2.5, 2.5); }
    for (const zb of S.zombies) {
      if (zb.dead) continue;
      const [x, z] = toS(zb.x, zb.z);
      g.fillStyle = zb.type === 'brute' ? '#ff3b2f' : zb.state === 'chase' ? '#ff6b5b' : '#b0574c';
      g.beginPath(); g.arc(x, z, zb.type === 'brute' ? 4 : 2.6, 0, Math.PI * 2); g.fill();
    }
    for (const r of S.raiders) {
      if (r.dead) continue;
      const [x, z] = toS(r.x, r.z);
      g.fillStyle = r.state === 'combat' ? '#ffb020' : '#c98a2a'; g.strokeStyle = '#1a1208'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, z - 4.5); g.lineTo(x + 4, z + 3); g.lineTo(x - 4, z + 3); g.closePath(); g.fill(); g.stroke();
    }
    g.restore();
    // 玩家
    g.save(); g.translate(R, R); g.rotate(-P.rot + Math.PI);
    g.fillStyle = '#e8a33a'; g.beginPath(); g.moveTo(0, -8); g.lineTo(5.5, 6); g.lineTo(0, 3); g.lineTo(-5.5, 6); g.closePath(); g.fill();
    g.restore();
    g.fillStyle = 'rgba(232,163,58,.8)'; g.font = 'bold 11px sans-serif'; g.textAlign = 'center'; g.fillText('N', R, 12);
  };

  // ---------------- 枪械 3D 预览 ----------------
  const PV = {};
  function pvInit() {
    PV.canvas = document.createElement('canvas');
    PV.r = new T.WebGLRenderer({ canvas: PV.canvas, antialias: true, alpha: true });
    PV.r.setPixelRatio(Math.min(devicePixelRatio, 2));
    PV.r.toneMapping = T.ACESFilmicToneMapping; PV.r.toneMappingExposure = 1.6;
    PV.scene = new T.Scene();
    PV.cam = new T.PerspectiveCamera(26, 2, 0.01, 50);
    PV.scene.add(new T.HemisphereLight('#eef3ff', '#5a4a30', 3.2));
    const k = new T.DirectionalLight('#fff2dd', 4.5); k.position.set(2, 3, 3); PV.scene.add(k);
    const f = new T.DirectionalLight('#dfe8ff', 2.5); f.position.set(0, 0.5, 4); PV.scene.add(f);
    const r = new T.DirectionalLight('#e8a33a', 3.5); r.position.set(-3, 1, -2); PV.scene.add(r);
    PV.holder = new T.Group(); PV.scene.add(PV.holder);
    PV.rot = 0; PV.drag = false;
    PV.canvas.addEventListener('pointerdown', (e) => { PV.drag = true; PV.lx = e.clientX; PV.canvas.setPointerCapture(e.pointerId); });
    PV.canvas.addEventListener('pointermove', (e) => { if (!PV.drag) return; PV.rot += (e.clientX - PV.lx) * 0.012; PV.lx = e.clientX; });
    PV.canvas.addEventListener('pointerup', () => (PV.drag = false));
  }
  function pvShow(container, wid, attach) {
    if (PV.canvas.parentNode !== container) container.appendChild(PV.canvas);
    let nm = container.querySelector('.pv-name');
    if (!nm) { nm = document.createElement('div'); nm.className = 'pv-name'; container.appendChild(nm); }
    const ws = G.S.player.weapons[wid];
    nm.innerHTML = `${G.WEAPONS[wid].name} <span style="color:#e8a33a;font-size:12px">Lv.${ws.level}</span><small>${G.WEAPONS[wid].type} · ${G.WEAPONS[wid].desc}</small>`;
    PV.holder.clear();
    const g = G.Models.buildGun(wid, attach).group;
    const bb = new T.Box3().setFromObject(g), size = bb.getSize(new T.Vector3()), c = bb.getCenter(new T.Vector3());
    g.position.sub(c);
    const wrap = new T.Group(); wrap.add(g); wrap.scale.setScalar(Math.min(1.25 / Math.max(size.z, 0.3), 0.72 / Math.max(size.y, 0.05)));
    PV.holder.add(wrap);
    const w = container.clientWidth || 500, h = container.clientHeight || 190;
    PV.r.setSize(w, h, false); PV.cam.aspect = w / h; PV.cam.updateProjectionMatrix();
    PV.cam.position.set(0, 0.45, 2.9); PV.cam.lookAt(0, -0.02, 0);
  }
  UI.tick = function (dt) {
    if (!UI.cur) return;
    if (!PV.drag) PV.rot += dt * 0.5;
    PV.holder.rotation.set(0.12, Math.PI / 2 + Math.sin(PV.rot) * 0.75, 0);
    PV.r.render(PV.scene, PV.cam);
  };

  // ---------------- 面板开关 ----------------
  UI.open = function (which) {
    const S = G.S;
    if (S.over) return;
    $('#panel-bag').classList.add('hidden'); $('#panel-bench').classList.add('hidden');
    UI.cur = which; S.paused = true; G.S.mouseDown = false;
    if (G.touch.on) G.touch.reset();
    document.body.classList.remove('playing'); UI.showCrosshair(false); UI.prompt(null);
    viewW = S.player.cur; bagSel = -1;
    if (which === 'bag') { $('#panel-bag').classList.remove('hidden'); UI.renderBag(); }
    else { $('#panel-bench').classList.remove('hidden'); UI.renderBench(); }
    G.Audio.ui();
  };
  UI.close = function () {
    if (!UI.cur) return;
    $('#panel-bag').classList.add('hidden'); $('#panel-bench').classList.add('hidden');
    UI.cur = null; G.S.paused = false;
    document.body.classList.add('playing'); UI.showCrosshair(true);
    G.Audio.ui();
  };

  function wtabs(container, onPick) {
    container.innerHTML = '';
    for (const w of G.WORDER) {
      const d = document.createElement('div'); d.className = 'wtab' + (w === viewW ? ' on' : '');
      d.innerHTML = `${G.WICONS[w]}${G.WEAPONS[w].name}<span class="lv">Lv.${G.S.player.weapons[w].level}</span>`;
      d.onclick = () => { viewW = w; G.Audio.ui(); onPick(); };
      container.appendChild(d);
    }
  }

  const STATDEF = [
    ['伤害', (s) => s.dmg * s.pellets, 260, (v) => Math.round(v)],
    ['射速', (s) => s.rate * 60, 900, (v) => Math.round(v)],
    ['弹匣', (s) => s.mag, 90, (v) => v],
    ['换弹', (s) => s.reload, 3.6, (v) => v.toFixed(2) + 's', true],
    ['精准', (s) => Math.max(0, 1 - s.spread / 0.25), 1, (v) => Math.round(v * 100)],
    ['射程', (s) => s.range, 85, (v) => Math.round(v) + 'm'],
    ['枪声', (s) => s.noise, 50, (v) => Math.round(v) + 'm', true],
    ['暴击', (s) => s.crit, 0.4, (v) => Math.round(v * 100) + '%'],
  ];
  function statsHTML(s, base) {
    return STATDEF.map(([k, f, max, fmt, inv]) => {
      const v = f(s), b = base ? f(base) : v;
      const frac = (x) => Math.max(0.02, Math.min(1, inv ? 1 - x / max : x / max));
      const better = inv ? v < b - 1e-6 : v > b + 1e-6, worse = inv ? v > b + 1e-6 : v < b - 1e-6;
      const fb = frac(b), fv = frac(v);
      const bar = `<i style="width:${Math.min(fb, fv) * 100}%"></i>` + (better ? `<u style="left:${fb * 100}%;width:${(fv - fb) * 100}%"></u>` : '');
      return `<div class="st"><span class="k">${k}</span><div class="bar">${bar}</div><span class="v" style="${worse ? 'color:#f08a7a' : ''}">${fmt(v)}</span></div>`;
    }).join('');
  }

  // ---------------- 背包面板 ----------------
  UI.renderBag = function () {
    const S = G.S, inv = S.inv, P = S.player;
    if (bagSel >= 0 && !inv.slots[bagSel]) bagSel = -1;
    $('#bag-cap').textContent = `${inv.used()} / ${inv.cap}`;
    // 装备栏：头盔 / 护甲 / 背包（背包等级在工作台升级）
    const eq = $('#bag-equip'); eq.innerHTML = '';
    const selS = inv.slots[bagSel], selG = selS && G.GEAR[selS.id];
    for (const k of ['helm', 'armor']) {
      const g = P.gear[k], d = document.createElement('div');
      d.className = 'eslot' + (g ? ' filled' : '') + (selG && selG.slot === k ? ' can' : '');
      if (g) {
        const def = G.GEAR[g.id], f = g.dur / def.dur;
        d.innerHTML = `${G.ICONS[g.id]}<div class="en"><span style="color:${G.RAR[def.rarity]}">${def.name}</span><small>${def.lvl} 级 · ${Math.ceil(g.dur)}/${def.dur}</small><span class="d"><u style="width:${f * 100}%"></u></span></div>`;
        d.title = '点击卸下';
      } else d.innerHTML = `<div class="en"><span class="mut">${G.GEAR_SLOTS[k]}</span><small>— 空 —</small></div>`;
      d.onclick = () => { if (selG && selG.slot === k) { G.equipGear(bagSel); bagSel = -1; } else if (g) G.unequipGear(k); UI.renderBag(); };
      eq.appendChild(d);
    }
    const pk = document.createElement('div'); pk.className = 'eslot filled static';
    pk.innerHTML = `<svg viewBox="0 0 32 32"><path d="M10 9q0-5 6-5t6 5h3l2 18H5L7 9z" fill="#7a5a34"/><rect x="11" y="15" width="10" height="7" rx="1" fill="#5a4026"/></svg><div class="en"><span>背包 Lv.${S.packLv + 1}</span><small>${inv.cap} 格 · 负重上限 ${G.carryCap()}kg</small></div>`;
    eq.appendChild(pk);
    const w = G.carryWeight(), cap = G.carryCap(), wb = $('#bag-wt');
    wb.querySelector('i').style.width = Math.min(100, w / cap * 100) + '%';
    wb.querySelector('b').style.width = Math.max(0, Math.min(25, (w - cap) / cap * 100)) + '%';
    wb.querySelector('.v').textContent = `${w.toFixed(1)} / ${cap} kg`;
    wb.classList.toggle('over', w > cap);
    const grid = $('#bag-grid'); grid.innerHTML = '';
    for (let i = 0; i < inv.cap; i++) {
      const s = inv.slots[i], d = document.createElement('div');
      d.className = 'slot' + (i === bagSel ? ' sel' : '');
      if (s) {
        const it = G.ITEMS[s.id];
        d.innerHTML = G.iconOf(s.id) + (s.n > 1 ? `<span class="n">${s.n}</span>` : '') + `<span class="rb" style="background:${G.RAR[it.rarity || 0]}"></span>`;
        if (it.cat === 'attach' && it.fits.includes(viewW)) d.classList.add('fit');
        d.title = it.name;
      }
      d.onclick = () => { bagSel = s ? i : -1; G.Audio.ui(); UI.renderBag(); };
      d.ondblclick = () => { if (s) quickAction(i); };
      grid.appendChild(d);
    }
    renderDetail();
    wtabs($('#bag-wtabs'), () => UI.renderBag());
    const ws = P.weapons[viewW];
    pvShow($('#bag-preview'), viewW, ws.attach);
    // 配件槽
    const att = $('#bag-att'); att.innerHTML = '';
    const sel = inv.slots[bagSel], selIt = sel && G.ITEMS[sel.id];
    for (const slot of SLOT_ORDER) {
      const cur = ws.attach[slot], d = document.createElement('div');
      const can = selIt && selIt.cat === 'attach' && selIt.slot === slot && selIt.fits.includes(viewW);
      d.className = 'aslot' + (cur ? ' filled' : '') + (can ? ' can' : '');
      const ci = cur && G.ITEMS[cur];
      d.innerHTML = `<div class="sl">${G.SLOTS[slot]}</div><div class="an" style="color:${ci ? G.RAR[ci.rarity] : 'var(--muted)'}">${ci ? ci.name : '— 空 —'}</div>${cur ? G.iconOf(cur) : ''}`;
      d.title = can ? '点击装配选中的配件' : cur ? '点击卸下' : '在左侧选中配件后点击此处装配';
      d.onclick = () => {
        if (can) { G.equipAttach(viewW, bagSel); bagSel = -1; }
        else if (cur) G.unequipAttach(viewW, slot);
        UI.renderBag();
      };
      att.appendChild(d);
    }
    $('#bag-stats').innerHTML = statsHTML(G.computeStats(viewW, ws), G.computeStats(viewW, { level: ws.level, attach: {} }));
  };
  function quickAction(i) {
    const s = G.S.inv.slots[i]; if (!s) return;
    const it = G.ITEMS[s.id];
    if (it.cat === 'med' || it.cat === 'food') G.useItemNow(i);
    else if (it.cat === 'gear') G.equipGear(i);
    else if (it.cat === 'attach') {
      if (it.fits.includes(viewW)) G.equipAttach(viewW, i);
      else { const w = G.WORDER.find((x) => it.fits.includes(x)); viewW = w; G.equipAttach(w, i); }
    }
    bagSel = -1; UI.renderBag();
  }
  function renderDetail() {
    const box = $('#item-detail'), s = G.S.inv.slots[bagSel];
    if (!s) { box.innerHTML = `<div class="empty-tip">选择一个物品查看详情<br><small>${G.touch.on ? '选中后用下方按钮使用 / 装备' : '双击：快速使用 / 装备配件'}</small></div>`; return; }
    const it = G.ITEMS[s.id], rc = G.RAR[it.rarity || 0];
    let h = `<h4 style="color:${rc}">${it.name}${s.n > 1 ? ' <small>×' + s.n + '</small>' : ''}</h4><div class="rar" style="color:${rc}">${G.RARN[it.rarity || 0]} · ${CATN[it.cat]}</div><div class="desc">${it.desc}</div>`;
    if (it.cat === 'attach') {
      h += '<div class="mods">' + G.modList(it.mods).map((m) => `<span class="mod ${m.good ? 'good' : 'bad'}">${m.t}</span>`).join('') + '</div>';
      h += `<div class="desc">槽位：${G.SLOTS[it.slot]} · 适用：${it.fits.map((w) => G.WEAPONS[w].name).join('、')}</div>`;
    }
    if (it.cat === 'gear') {
      const dur = s.dur === undefined ? it.dur : s.dur;
      h += `<div class="mods"><span class="mod good">防护 ${it.lvl} 级</span><span class="mod">耐久 ${Math.ceil(dur)}/${it.dur}</span><span class="mod">${it.wt} kg</span></div>`;
    }
    if (it.cat === 'ammo' && G.AMMO[s.id]) {
      const a = G.AMMO[s.id];
      h += `<div class="mods"><span class="mod good">穿透 ${a.pen} 级</span><span class="mod">伤害 ×${a.dmg}</span><span class="mod">适用：${G.WEAPONS[a.cal].name}</span></div>`;
    }
    h += `<div class="desc wt">重量 ${(G.itemWt(s.id) * s.n).toFixed(2)} kg</div>`;
    h += '<div class="acts">';
    if (it.cat === 'med' || it.cat === 'food') h += '<button class="btn pri" data-a="use">使用</button>';
    if (it.cat === 'gear') h += '<button class="btn pri" data-a="wear">装备</button>';
    if (it.cat === 'attach') {
      const can = it.fits.includes(viewW);
      h += `<button class="btn pri" data-a="equip" ${can ? '' : 'disabled'}>装备到 ${G.WEAPONS[viewW].name}</button>`;
    }
    h += '<button class="btn" data-a="drop1">丢弃 1</button>';
    if (s.n > 1) h += '<button class="btn" data-a="dropall">全部丢弃</button>';
    h += '</div>';
    box.innerHTML = h;
    box.querySelectorAll('button').forEach((b) => (b.onclick = () => {
      const a = b.dataset.a;
      if (a === 'use') G.useItemNow(bagSel);
      else if (a === 'wear') { G.equipGear(bagSel); bagSel = -1; }
      else if (a === 'equip') { G.equipAttach(viewW, bagSel); bagSel = -1; }
      else if (a === 'drop1') G.dropItem(bagSel, 1);
      else if (a === 'dropall') G.dropItem(bagSel, 9999);
      UI.renderBag();
    }));
  }

  // ---------------- 工作台面板 ----------------
  function costHTML(cost) {
    const inv = G.S.inv;
    return '<div class="cost">' + Object.keys(cost).map((k) => {
      const have = inv.count(k), ok = have >= cost[k];
      return `<div class="c ${ok ? '' : 'no'}">${G.iconOf(k)}${G.ITEMS[k].name} <b>${have}/${cost[k]}</b></div>`;
    }).join('') + '</div>';
  }
  UI.renderBench = function () {
    const S = G.S, inv = S.inv, P = S.player;
    $('#bench-mats').innerHTML = ['scrap', 'parts'].map((k) => `<div class="mat">${G.iconOf(k)}${G.ITEMS[k].name}<b>${inv.count(k)}</b></div>`).join('') +
      `<div class="mat" style="margin-left:auto">背包 <b>${inv.used()}/${inv.cap}</b></div>`;
    const box = $('#bench-content');
    if (benchTab === 'upgrade') {
      const ws = P.weapons[viewW], max = ws.level >= G.UPG.max;
      const cur = G.computeStats(viewW, ws), nxt = G.computeStats(viewW, { level: Math.min(G.UPG.max, ws.level + 1), attach: ws.attach });
      const cost = G.UPG.cost(ws.level);
      const row = (k, a, b, fmt) => `<tr><td>${k}</td><td class="n">${fmt(a)}</td><td class="up">${max ? '' : '→ ' + fmt(b)}</td></tr>`;
      box.innerHTML = `<div class="up-layout">
        <div><div class="wtabs" id="up-wtabs"></div><div class="pv-wrap" id="up-preview"><div class="pv-tip">拖动旋转</div></div>
          <div class="sec-title">强化等级</div><div class="lvl">${Array.from({ length: G.UPG.max }, (_, i) => `<i class="${i < ws.level ? 'on' : ''}"></i>`).join('')}</div>
          <div class="stats">${statsHTML(cur)}</div></div>
        <div><div class="sec-title">${max ? '已达到最高等级' : `升级到 Lv.${ws.level + 1}`}</div>
          <table class="cmp">
            ${row('伤害', cur.dmg, nxt.dmg, (v) => v.toFixed(1) + (cur.pellets > 1 ? ' ×' + cur.pellets : ''))}
            ${row('射速', cur.rate * 60, nxt.rate * 60, (v) => Math.round(v) + ' 发/分')}
            ${row('弹匣', cur.mag, nxt.mag, (v) => v + ' 发')}
            ${row('换弹', cur.reload, nxt.reload, (v) => v.toFixed(2) + ' 秒')}
            ${row('精准', 1 - cur.spread / 0.25, 1 - nxt.spread / 0.25, (v) => Math.round(v * 100))}
          </table>
          ${max ? '<div class="desc" style="color:var(--muted)">这把枪已经被你改造到极限。</div>' : costHTML(cost) + `<button class="btn pri big" id="btn-upg" ${inv.has(cost) ? '' : 'disabled'}>升 级</button>`}
          <p style="margin-top:16px;font-size:12px;color:var(--muted);line-height:1.7">每级提升：伤害 +14% · 射速 +6% · 弹匣 +12% · 换弹 -7% · 散布 -6%<br>枪械零件可从军用物资箱、巨尸身上获得，或用废金属在“物资制作”中合成。</p>
        </div></div>`;
      wtabs($('#up-wtabs'), () => UI.renderBench());
      pvShow($('#up-preview'), viewW, ws.attach);
      const b = $('#btn-upg'); if (b) b.onclick = () => { G.upgradeWeapon(viewW); UI.renderBench(); };
    } else if (benchTab === 'craft') {
      box.innerHTML = '<div class="recipes">' + G.RECIPES.map((r, i) => {
        const it = G.ITEMS[r.out], ok = inv.has(r.cost);
        const mult = {}; for (const k in r.cost) mult[k] = r.cost[k] * 5;
        return `<div class="recipe"><div class="top">${G.iconOf(r.out)}<div><b style="color:${G.RAR[it.rarity || 0]}">${it.name} ×${r.n}</b><small>${CATN[it.cat]}</small></div></div>
          ${costHTML(r.cost)}<div class="acts"><button class="btn pri" data-i="${i}" data-n="1" ${ok ? '' : 'disabled'}>制作</button><button class="btn" data-i="${i}" data-n="5" ${inv.has(mult) ? '' : 'disabled'}>×5</button></div></div>`;
      }).join('') + '</div>';
      box.querySelectorAll('button[data-i]').forEach((b) => (b.onclick = () => { G.craft(+b.dataset.i, +b.dataset.n); UI.renderBench(); }));
    } else {
      const lv = S.packLv, nx = G.PACK[lv + 1];
      box.innerHTML = `<div class="pack-card"><div class="sec-title" style="justify-content:center">背包等级 ${lv + 1} / ${G.PACK.length}</div>
        <div class="big">${G.PACK[lv].cap}${nx ? ' → ' + nx.cap : ''} 格</div>
        <p style="color:var(--muted);margin-bottom:16px">加固背包框架、缝补额外口袋，携带更多物资。角色背后的背包也会变大。</p>
        ${nx ? costHTML(nx.cost) + `<button class="btn pri big" id="btn-pack" ${inv.has(nx.cost) ? '' : 'disabled'}>扩 容</button>` : '<p>背包已扩容到最大。</p>'}</div>`;
      const b = $('#btn-pack'); if (b) b.onclick = () => { G.upgradePack(); UI.renderBench(); };
    }
  };

  UI.gameOver = function (html) {
    $('#over-stats').innerHTML = html;
    $('#screen-over').classList.remove('hidden');
    document.body.classList.remove('playing'); UI.showCrosshair(false);
  };
})(window.G);
