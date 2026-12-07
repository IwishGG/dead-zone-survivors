// ===================== 游戏主逻辑 =====================
(function (G) {
  const T = THREE, W = G.World, TC = G.touch;
  const S = (G.S = {
    running: false, paused: false, over: false, time: 0, day: 1, tod: 2 / 24, kills: 0,
    zombies: [], bullets: [], parts: [], pickups: [], decals: [], shake: 0, spawnT: 4, packLv: 0,
    mouseDown: false, focus: null, hitT: 0, kickX: 0, kickZ: 0, hitStop: 0, punch: 0, jolt: { t: 1, dur: 0 }, chKick: 0, hitMarkT: 0, hitKind: '', camDist: 24,
  });
  const DAY_LEN = 300; // 一整天 = 5 分钟
  G.DAY_LEN = DAY_LEN;
  let renderer, scene, camera, sun, hemi, muzzleLight, flash, laser, laserDot;
  let P, aimCone = null;
  const keys = {};
  const mouse = { x: innerWidth / 2, y: innerHeight / 2, right: false };
  const aim = new T.Vector3(), tv = new T.Vector3(), tv2 = new T.Vector3(), muz = new T.Vector3();
  const ray = new T.Raycaster(), ndc = new T.Vector2(), aimPlane = new T.Plane(new T.Vector3(0, 1, 0), -1.3);
  const camLook = new T.Vector3(3, 0, 3);
  const rand = Math.random;

  // ---------------- 时间 ----------------
  G.hour = () => (6 + S.tod * 24) % 24;
  G.isNight = () => { const h = G.hour(); return h >= 20 || h < 5; };
  function daylight() {
    const h = G.hour(); let d;
    if (h >= 6.5 && h < 18) d = 1; else if (h >= 18 && h < 20.5) d = 1 - (h - 18) / 2.5;
    else if (h >= 4.5 && h < 6.5) d = (h - 4.5) / 2; else d = 0;
    return d * d * (3 - 2 * d);
  }

  // ---------------- 粒子 / 血迹 ----------------
  const PG = new T.BoxGeometry(1, 1, 1);
  const SMOKE_G = new T.IcosahedronGeometry(0.5, 1);
  const hdr = (hex, k) => new T.Color(hex).multiplyScalar(k); // HDR 颜色：亮度 >1 才会进 Bloom
  const softMat = (hex, op) => new T.MeshStandardMaterial({ color: hex, transparent: true, opacity: op, depthWrite: false, roughness: 1, flatShading: true });
  const PDEF = {
    blood: { geo: PG, mat: new T.MeshStandardMaterial({ color: '#6a0808', roughness: 0.35 }) },
    flesh: { geo: PG, mat: new T.MeshStandardMaterial({ color: '#4f5e3c', roughness: 0.8, flatShading: true }) },
    spark: { geo: G.FX.streakGeo, mat: G.FX.sparkMat },   // 拉丝火花（fx.js 的 shader）
    ember: { geo: G.FX.streakGeo, mat: G.FX.emberMat },
    shell: { geo: new T.CylinderGeometry(0.5, 0.5, 2.4, 6).rotateX(Math.PI / 2), mat: new T.MeshStandardMaterial({ color: '#c9a03e', metalness: 0.85, roughness: 0.28 }) },
    dust: { geo: PG, mat: new T.MeshStandardMaterial({ color: '#7a6a4a', roughness: 1 }) },
    smoke: { geo: SMOKE_G, mat: softMat('#8a8580', 0.32) },
    puff: { geo: SMOKE_G, mat: softMat('#c4beb4', 0.2) },   // 枪口硝烟
    mist: { geo: SMOKE_G, mat: softMat('#5c0a0a', 0.42) },  // 血雾
    kick: { geo: SMOKE_G, mat: softMat('#8f8063', 0.26) },  // 脚步 / 倒地扬尘
  };
  const SOFT = { smoke: 1, puff: 1, mist: 1, kick: 1 };
  const pools = {};
  function part(type, x, y, z, vx, vy, vz, life, size) {
    if (S.parts.length > (G.lowSpec ? 380 : 700)) return;
    const arr = pools[type] || (pools[type] = []);
    let m = arr.pop();
    if (!m) { m = new T.Mesh(PDEF[type].geo, PDEF[type].mat); m.castShadow = false; scene.add(m); }
    m.visible = true; m.position.set(x, y, z); m.scale.setScalar(size); m.rotation.set(rand() * 3, rand() * 3, 0);
    S.parts.push({ m, type, vx, vy, vz, life, max: life, size, rest: false, hit: false });
  }
  function updateParts(dt) {
    for (let i = S.parts.length - 1; i >= 0; i--) {
      const p = S.parts[i]; p.life -= dt;
      if (p.life <= 0) { p.m.visible = false; pools[p.type].push(p.m); S.parts[i] = S.parts[S.parts.length - 1]; S.parts.pop(); continue; }
      const m = p.m;
      if (SOFT[p.type]) {
        const drag = Math.exp(-dt * (p.type === 'smoke' ? 0 : 3.5));
        p.vx *= drag; p.vz *= drag; if (p.type !== 'smoke') p.vy *= drag;
        m.position.x += p.vx * dt; m.position.y += p.vy * dt; m.position.z += p.vz * dt;
        const k = 1 - p.life / p.max, f = p.life / p.max < 0.3 ? p.life / p.max / 0.3 : 1;
        const grow = p.type === 'smoke' ? 0.5 + k * 1.8 : 0.4 + Math.sqrt(k) * 1.6;
        m.scale.setScalar(p.size * grow * f); m.rotation.y += dt * 0.4;
        continue;
      }
      if (p.type === 'spark' || p.type === 'ember') {
        // 拉丝：记录“头”的位置，尾巴沿速度反方向拖出，长度随速度变化；宽度方向始终对着镜头
        if (p.hx === undefined) { p.hx = m.position.x; p.hy = m.position.y; p.hz = m.position.z; m.frustumCulled = false; }
        const ember = p.type === 'ember';
        if (ember) { p.vy += 0.6 * dt; p.vx += Math.sin(S.time * 2.3 + p.max * 50) * dt * 1.2; p.vz += Math.cos(S.time * 1.9 + p.max * 70) * dt * 1.2; }
        else p.vy -= 12 * dt;
        p.hx += p.vx * dt; p.hy += p.vy * dt; p.hz += p.vz * dt;
        if (!ember && p.hy < 0.03) { p.hy = 0.03; p.vy *= -0.35; p.vx *= 0.6; p.vz *= 0.6; } // 落地再弹一下
        const k = p.life / p.max, fade = Math.min(1, k * 2.5), sp = Math.hypot(p.vx, p.vy, p.vz);
        const len = ember ? 0.05 + sp * 0.06 : Math.min(0.7, Math.max(0.05, sp * 0.035));
        G.FX.orientStreak(m, p.hx, p.hy, p.hz, p.vx, p.vy, p.vz, len * (0.4 + 0.6 * fade), p.size * 2.5 * fade, camera.position);
        continue;
      }
      if (p.rest) { if (p.life < 0.5) m.scale.setScalar(p.size * p.life / 0.5); continue; }
      p.vy -= (p.type === 'ember' ? -1.5 : 16) * dt;
      m.position.x += p.vx * dt; m.position.y += p.vy * dt; m.position.z += p.vz * dt;
      const gy = p.type === 'shell' ? p.size * 0.5 : 0.03;
      if (m.position.y < gy) {
        m.position.y = gy;
        if (p.type === 'blood' && !p.hit) { // 血滴落地留下小血点
          p.hit = true;
          if (rand() < 0.35) decal(m.position.x, m.position.z, 0.06 + rand() * 0.1, 0.15);
          p.life = Math.min(p.life, 0.12);
        }
        p.vy *= -0.32; p.vx *= 0.55; p.vz *= 0.55;
        if (p.type === 'shell' || p.type === 'flesh') {
          if (Math.abs(p.vy) < 0.6) { p.rest = true; m.rotation.x = p.type === 'shell' ? 0 : m.rotation.x; m.rotation.z = 0; }
          else if (p.type === 'shell' && Math.abs(p.vy) > 1.2) G.Audio.tink && G.Audio.tink(Math.hypot(m.position.x - P.x, m.position.z - P.z));
        }
      }
      else { m.rotation.x += dt * (p.type === 'shell' ? 18 : 8); m.rotation.y += dt * 6; }
      if (p.life < 0.3) m.scale.setScalar(p.size * p.life / 0.3);
    }
  }
  function blood(x, y, z, n, dx, dz) {
    // 沿子弹方向的锥形喷射 + 一团血雾
    for (let i = 0; i < n; i++) {
      const sp = 3 + rand() * 4;
      part('blood', x, y, z, (dx || 0) * sp + (rand() - 0.5) * 3, 0.8 + rand() * 3, (dz || 0) * sp + (rand() - 0.5) * 3, 0.6 + rand() * 0.8, 0.04 + rand() * 0.07);
    }
    part('mist', x, y, z, (dx || 0) * 2.5, 0.3, (dz || 0) * 2.5, 0.35, 0.35 + n * 0.03);
  }
  const decalGeo = new T.CircleGeometry(1, 9); decalGeo.rotateX(-Math.PI / 2);
  const decalMat = new T.MeshStandardMaterial({ color: '#3a0606', roughness: 0.4, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const impactLights = [];
  function impactLight(x, y, z, i) {
    if (!impactLights.length) return;
    let l = impactLights[0]; for (const o of impactLights) if (o.intensity < l.intensity) l = o;
    l.position.set(x, y, z); l.intensity = i;
  }
  let decalY = 0;
  function decal(x, z, s, grow) {
    let d = S.decals.length >= 160 ? S.decals.shift() : null;
    if (!d) { d = { m: new T.Mesh(decalGeo, decalMat) }; d.m.receiveShadow = true; scene.add(d.m); }
    decalY = (decalY + 1) % 40; // 叠放的血迹错开一点高度，避免闪烁
    d.m.position.set(x, W.groundY(x, z) + 0.02 + decalY * 0.0004, z); d.m.rotation.y = rand() * 6; d.m.scale.set(0.01, 1, 0.01);
    d.s = s; d.t = 0; d.life = 45; d.sx = 0.7 + rand() * 0.6; d.grow = grow || 0.4;
    S.decals.push(d);
  }
  function updateDecals(dt) {
    for (let i = S.decals.length - 1; i >= 0; i--) {
      const d = S.decals[i]; d.t += dt;
      let k = Math.min(1, d.t / d.grow); k = 1 - (1 - k) * (1 - k) * (1 - k); // 缓出：血泊慢慢洇开
      if (d.t > d.life - 4) k = Math.max(0, (d.life - d.t) / 4);
      d.m.scale.set(d.s * k * d.sx, 1, d.s * k);
      if (d.t >= d.life) { scene.remove(d.m); S.decals.splice(i, 1); }
    }
  }

  // ---------------- 初始化 ----------------
  // WebGL 可能不可用（Claude 桌面应用的预览面板、关了硬件加速的浏览器）：多试几种参数，都不行就给出明确提示
  function makeRenderer() {
    const cv = document.getElementById('game');
    for (const o of [{ powerPreference: 'high-performance' }, { powerPreference: 'default' }, { powerPreference: 'low-power' }]) {
      try { return new T.WebGLRenderer(Object.assign({ canvas: cv, antialias: false }, o)); } catch (e) { console.warn('WebGL 创建失败：', o.powerPreference, e && e.message); }
    }
    return null;
  }
  function noWebGL() {
    const btn = document.getElementById('btn-start');
    btn.textContent = '无法启动 3D 画面'; btn.disabled = true; btn.style.opacity = '0.5'; btn.style.cursor = 'not-allowed';
    const box = document.createElement('div');
    box.style.cssText = 'margin:14px auto 0;max-width:520px;padding:12px 16px;border-radius:8px;background:rgba(160,40,30,.25);border:1px solid rgba(232,90,60,.6);color:#f3e6d8;font-size:14px;line-height:1.6;text-align:left';
    box.innerHTML = '当前窗口<b>不支持 WebGL</b>（3D 画面需要它）。Claude 桌面应用里的预览面板就是这种情况，关掉了“硬件加速”的浏览器也会这样。<br>'
      + '请用 <b>Chrome / Edge / Firefox</b> 打开：<a href="https://claude.ai/artifact/2beqdGr8wPnQccQUqAG1Sb" target="_blank" rel="noopener" style="color:#f0b04a">在浏览器中打开《末日余生》</a><br>'
      + '如果已经在浏览器里：设置 → 系统 → 打开“使用图形加速”，重启浏览器后再试。';
    btn.insertAdjacentElement('afterend', box);
  }
  function init() {
    renderer = makeRenderer();
    if (!renderer) { noWebGL(); return; }
    // 场景在后期里按约一半分辨率渲染（微缩 / 像素感），这里的像素比只影响最后放大那一步，开到 2 也很便宜
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight);
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap; // PCF 才认 shadow.radius：影子边缘更柔（参考图是柔和的接触阴影）
    renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
    scene = new T.Scene(); scene.background = new T.Color('#8d9ca2'); scene.fog = new T.Fog('#8d9ca2', 45, 120);
    // 长焦（20°）+ 拉远：接近正交的等距视角，像在看桌上的沙盘；near 提高给深度精度（AO / 景深 / 薄雾都靠它）
    camera = new T.PerspectiveCamera(FOV, innerWidth / innerHeight, 12, 380);
    G.Post.init(renderer);
    initEnv();
    hemi = new T.HemisphereLight('#c9d6dc', '#4a4030', 1.0); scene.add(hemi);
    sun = new T.DirectionalLight('#ffe2b8', 2.6); sun.castShadow = true;
    const sm = G.lowSpec ? 1024 : 2048, se = G.lowSpec ? 32 : 42;
    sun.shadow.mapSize.set(sm, sm);
    const sc = sun.shadow.camera; sc.left = -se; sc.right = se; sc.top = se; sc.bottom = -se; sc.near = 1; sc.far = 160;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04; sun.shadow.radius = G.lowSpec ? 2 : 3.2;
    scene.add(sun, sun.target);
    muzzleLight = new T.PointLight('#ffb050', 0, 12, 2); scene.add(muzzleLight);
    // 手电：光斑形状交给双瓣 cookie（外晕 + 内核），所以 penumbra 设 0
    flash = new T.SpotLight('#fff1d0', 0, 38, 0.5, 0, 1.2); flash.map = G.FX.flashCookie; scene.add(flash, flash.target);

    W.build(scene);
    G.Grass.build(scene);
    for (const f of W.fires) {
      if (f.light === false || (G.lowSpec && f.kind === 'torch')) continue; // 手机上门口火把只留火焰不加灯
      const l = new T.PointLight(f.kind === 'furnace' ? '#ff7a2a' : '#ff8a30', f.base, 20, 1.9);
      l.position.set(f.lx ?? f.x, f.y + 0.6, f.lz ?? f.z); scene.add(l); f.light = l;
    }
    // 命中墙体的瞬间小火光（只在桌面开，避免手机多一盏灯的开销）
    if (!G.lowSpec) for (let i = 0; i < 2; i++) { const l = new T.PointLight('#ffb060', 0, 5, 2); scene.add(l); impactLights.push(l); }
    G.Post.lights = W.fires.map((f) => f.light).filter(Boolean).concat([muzzleLight], impactLights); // 这些灯会照亮贴地薄雾
    G.FX.init(scene, renderer); // 含枪口火焰（射流 + 星芒）
    const lm = new T.MeshBasicMaterial({ color: '#ff2a1a', transparent: true, opacity: 0.75, blending: T.AdditiveBlending, depthWrite: false });
    laser = new T.Mesh(new T.BoxGeometry(0.025, 0.025, 1), lm); laser.visible = false; scene.add(laser);
    laserDot = new T.Mesh(new T.SphereGeometry(0.07, 8, 6), new T.MeshBasicMaterial({ color: hdr('#ff4030', 5) })); laserDot.visible = false; scene.add(laserDot);

    S.inv = new G.Inventory(G.PACK[0].cap);
    [['ammo_9mm', 60], ['ammo_556', 60], ['ammo_12g', 14], ['bandage', 3], ['food_can', 2], ['water', 2], ['scrap', 45], ['parts', 2], ['att_reddot', 1], ['att_suppressor', 1]]
      .forEach(([id, n]) => S.inv.add(id, n));
    createPlayer();
    // 初始散布的丧尸（比以前少：一部分威胁交给掠夺者）
    const seeds = [[40, -30], [60, 30], [-20, -50], [-30, 50], [75, 70], [35, -75], [80, -10]];
    for (const [x, z] of seeds) if (!W.cellBlocked(x, z)) spawnZombie(rand() < 0.8 ? 'walker' : 'runner', x, z, 'idle');
    // 掠夺者：和玩家、丧尸都敌对的人类势力。开局在镇子两头各有一队
    G.Raid = G.Raiders({
      S, scene, W, part, blood, decal, hurtPlayer, damageZombie, dropPickup, rand, hdr, impactLight,
      alertNoise: (x, z, r) => alertNoise(x, z, r, true),
      muzzleFlash: (x, y, z) => { muzzleLight.position.set(x, y, z); muzzleLight.intensity = 30; },
    });
    G.Raid.squad(72, -46, 3); G.Raid.squad(44, 58, 2);
    aimCone = G.AimCone(scene);
    G.onGear = () => { if (G.UI.cur === 'bag') G.UI.renderBag(); };
    W.computeFlow(P.x, P.z);
    G.UI.init();
    bindEvents();
    G.dbg = { step: (dt) => { update(dt); G.Post.render(scene, camera, dt); }, spawn: spawnZombie, drop: dropPickup, part, mouse, keys, camera: () => camera, renderer: () => renderer, scene: () => scene, player: () => P,
      // 固定机位对比用：传送玩家 + 设定时间（小时）
      spot(x, z, hour) { P.x = x; P.z = z; P.hp = P.maxHp || 100; S.tod = (((hour - 6) % 24) + 24) % 24 / 24; camLook.set(x, 0, z); for (const zb of S.zombies) if (Math.hypot(zb.x - x, zb.z - z) < 25) { zb.x = 95; zb.z = 90; } } };
    updateLighting(0);
    requestAnimationFrame(loop);
  }

  // ---------------- 玩家 ----------------
  function createPlayer() {
    const m = G.Models.player(); scene.add(m.root);
    P = S.player = {
      m, x: 3, z: 3, rot: Math.PI, vx: 0, vz: 0, r: 0.42,
      hp: 100, maxHp: 100, hunger: 85, thirst: 80, stamina: 100,
      weapons: { pistol: { level: 1, attach: {}, ammo: 0 }, rifle: { level: 1, attach: {}, ammo: 0 }, shotgun: { level: 1, attach: {}, ammo: 0 } },
      cur: 'pistol', fireCD: 0, reloadT: 0, reloadDur: 1, trig: false, walk: 0, recoil: 0, bloom: 0,
      use: null, lastHurt: -99, flashOn: true, tired: false, swapT: 0, drinkCD: 0, sprinting: false, autoReload: -1,
      gear: { helm: null, armor: { id: 'vest_1', dur: G.GEAR.vest_1.dur } }, kickA: 0, wt: 0, wtCap: 30,
    };
    for (const w of G.WORDER) P.weapons[w].ammoType = G.WEAPONS[w].ammo;
    for (const w of G.WORDER) P.weapons[w].ammo = G.computeStats(w, P.weapons[w]).mag;
    equipGun();
  }
  function equipGun() {
    if (P.gun) P.m.gunMount.remove(P.gun.group);
    const ws = P.weapons[P.cur];
    P.gun = G.Models.buildGun(P.cur, ws.attach);
    P.gun.group.scale.setScalar(1.6);
    P.m.gunMount.add(P.gun.group);
    P.stats = G.computeStats(P.cur, ws);
    if (P.cur === 'pistol') { P.m.gunMount.position.set(0.0, 0.55, 0.58); P.pose = [-1.48, -0.32, -0.05, -1.48, 0.42, -0.05]; }
    else { P.m.gunMount.position.set(0.06, 0.47, 0.4); P.pose = [-1.2, -0.22, -0.5, -1.36, 0.55, -0.15]; }
    for (const w of G.WORDER) {
      const st = G.computeStats(w, P.weapons[w]), ex = P.weapons[w].ammo - st.mag;
      if (ex > 0) { P.weapons[w].ammo = st.mag; giveItem(G.ammoOf(w), ex, true); }
    }
    P.m.backpack.scale.setScalar(1 + S.packLv * 0.13);
  }
  G.onLoadout = equipGun;

  function computeAim() {
    ndc.set((mouse.x / innerWidth) * 2 - 1, -(mouse.y / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (!ray.ray.intersectPlane(aimPlane, aim)) aim.set(P.x, 1.3, P.z + 1);
  }

  function updatePlayer(dt) {
    const st = P.stats;
    let ix = 0, iz = 0;
    if (keys.KeyW || keys.ArrowUp) iz -= 1; if (keys.KeyS || keys.ArrowDown) iz += 1;
    if (keys.KeyA || keys.ArrowLeft) ix -= 1; if (keys.KeyD || keys.ArrowRight) ix += 1;
    if (TC.on && (TC.mx || TC.mz)) { ix = TC.mx; iz = TC.mz; } // 摇杆为模拟量，不归一化
    const moving = ix !== 0 || iz !== 0, len = Math.max(1, Math.hypot(ix, iz)); ix /= len; iz /= len;
    if (P.stamina <= 0) P.tired = true; else if (P.stamina > 25) P.tired = false;
    if (TC.on && TC.sprint && !moving) TC.setSprint(false);
    // 负重：超重变慢，超过 125% 不能冲刺（每 0.25s 重算一次）
    P.wtT = (P.wtT || 0) - dt;
    if (P.wtT <= 0) { P.wtT = 0.25; P.wt = G.carryWeight(); P.wtCap = G.carryCap(); }
    const heavy = P.wt > P.wtCap * 1.25;
    P.sprinting = (keys.ShiftLeft || keys.ShiftRight || TC.sprint) && moving && !P.tired && !P.use && !mouse.right && !heavy;
    if (P.sprinting) P.stamina = Math.max(0, P.stamina - 20 * dt);
    else P.stamina = Math.min(100, P.stamina + (moving ? 9 : 16) * dt * (P.hunger > 20 ? 1 : 0.5));
    let spd = (P.sprinting ? 7.6 : 4.6) * st.move;
    if (P.use) spd *= 0.45; if (mouse.right) spd *= 0.65;
    if (P.hunger <= 0 || P.thirst <= 0) spd *= 0.85;
    spd *= G.weightMul(P.wt, P.wtCap);
    const k = 1 - Math.exp(-dt * 12);
    P.vx += (ix * spd - P.vx) * k; P.vz += (iz * spd - P.vz) * k;
    P.x += P.vx * dt; P.z += P.vz * dt;
    W.resolve(P, P.r);

    if (TC.on) {
      // 触屏射击摇杆：按住不拖 = 自动瞄准最近的可见敌人；拖动 = 手动方向 + 轻微吸附；都不按时朝移动方向
      if (!(P.fireCD > 0 && P.reloadT <= 0)) TC.tapT = Math.max(0, TC.tapT - dt); // 射速冷却中保留这次轻点，冷却一结束就打出去
      pickTarget(dt);
      const shooting = TC.aiming || TC.tapT > 0;
      let reach = 3;
      if (shooting && TC.manual) { const a = assistAim(TC.ax, TC.az); P.tax = a[0]; P.taz = a[1]; reach = 7; }
      else if (shooting && P.tgt) {
        const dx = P.tgt.x - P.x, dz = P.tgt.z - P.z, d = Math.hypot(dx, dz) || 1;
        P.tax = dx / d; P.taz = dz / d; reach = Math.max(2, d);
      } else if (moving && !shooting) { const l = Math.hypot(ix, iz); P.tax = ix / l; P.taz = iz / l; }
      if (P.tax === undefined) { P.tax = 0; P.taz = -1; }
      aim.set(P.x + P.tax * reach, 1.3, P.z + P.taz * reach);
      updateTgtRing(dt, shooting);
    } else computeAim();
    P.rot = Math.atan2(aim.x - P.x, aim.z - P.z);

    // 动画
    const m = P.m, sp = Math.hypot(P.vx, P.vz);
    P.walk += dt * (3 + sp * 1.9);
    const amp = Math.min(1, sp / 4);
    // 根据移动方向与朝向关系，决定迈腿方向（倒退时反向）
    const fwd = sp > 0.1 ? (P.vx * Math.sin(P.rot) + P.vz * Math.cos(P.rot)) / sp : 1;
    const sw = Math.sin(P.walk) * amp * (P.sprinting ? 0.95 : 0.7) * (fwd < -0.3 ? -1 : 1);
    m.legL.rotation.x = sw; m.legR.rotation.x = -sw;
    m.body.position.y = Math.abs(Math.cos(P.walk)) * 0.06 * amp;
    m.torso.rotation.x = P.sprinting ? 0.18 : 0.04;
    P.recoil = Math.max(0, P.recoil - dt * (P.cur === 'shotgun' ? 6 : 11));
    P.bloom = Math.max(0, P.bloom - dt * 2.2);
    const pz = P.pose, r = P.recoil, rel = P.reloadT > 0 ? Math.sin(Math.min(1, 1 - P.reloadT / P.reloadDur) * Math.PI) : 0;
    const sw2 = P.swapT > 0 ? P.swapT / 0.35 : 0;
    m.armR.rotation.set(pz[0] + r * 0.18 + rel * 0.5 + sw2 * 0.8, pz[1], 0); m.foreR.rotation.x = pz[2];
    m.armL.rotation.set(pz[3] + r * 0.12 + rel * 0.9 + sw2 * 0.8, pz[4] - rel * 0.3, 0); m.foreL.rotation.x = pz[5] - rel * 0.6;
    const rk = r * r * (P.cur === 'shotgun' ? 1.6 : 1); // 平方：开枪瞬间猛、回位快
    m.gunMount.rotation.x = rel * 0.5 + sw2 * 0.9 - rk * 0.38;
    m.gunMount.position.z = (P.cur === 'pistol' ? 0.58 : 0.4) - rk * 0.16;
    m.torso.rotation.x -= rk * 0.16;
    m.root.position.set(P.x - Math.sin(P.rot) * rk * 0.09, W.groundY(P.x, P.z), P.z - Math.cos(P.rot) * rk * 0.09);
    P.kickA *= Math.exp(-dt * 6.5); // 后坐造成的枪口偏移慢慢回正
    m.root.rotation.y = P.rot + P.kickA * 0.6;
    m.root.updateMatrixWorld(true);

    // 武器
    P.fireCD -= dt; P.swapT = Math.max(0, P.swapT - dt);
    if (P.reloadT > 0) { P.reloadT -= dt; if (P.reloadT <= 0) finishReload(); }
    if (P.autoReload >= 0) { P.autoReload -= dt; if (P.autoReload < 0) startReload(); }
    const firing = S.mouseDown || (TC.on && (TC.fire || TC.tapT > 0));
    if (firing && (st.auto || !P.trig || TC.on)) tryFire(); // 触屏下半自动武器按住即连发（受射速限制）
    P.trig = firing;
    updateLaser();
    // 地面瞄准扇区：宽度 = 当前散布（霰弹是均匀分布，单发按高斯 ±1.6σ 画）
    if (aimCone) {
      const sp = effSpread(), half = (G.ammoStats(st, G.ammoOf(P.cur)).pellets > 1 ? sp : sp * 1.6);
      const len = Math.min(st.range * (G.AMMO[G.ammoOf(P.cur)].range || 1), Math.max(3, Math.hypot(aim.x - P.x, aim.z - P.z) + 1.5));
      aimCone.set(P.x + Math.sin(P.rot) * 0.5, P.z + Math.cos(P.rot) * 0.5, P.rot + P.kickA, half, len, !S.over && !P.use && P.swapT <= 0, P.reloadT > 0 || P.weapons[P.cur].ammo <= 0);
    }
  }

  function muzzlePos(out) {
    P.gun.mounts.muzzle.getWorldPosition(out);
    const l = (P.gun.muzzleLen || 0) * 1.6;
    out.x += Math.sin(P.rot) * l; out.z += Math.cos(P.rot) * l;
    return out;
  }
  const gauss = () => (rand() + rand() + rand() - 1.5) / 1.5;
  function effSpread() {
    const st = P.stats, mv = Math.hypot(P.vx, P.vz), ads = mouse.right || (TC.on && TC.aiming);
    let s = st.spread * (1 + Math.min(1, mv / 4.6) * 1.1 + (P.sprinting ? 0.8 : 0) + P.bloom * 1.2);
    if (ads) s *= mv < 0.6 ? 0.42 : 0.62;
    return s * (G.AMMO[G.ammoOf(P.cur)].spread || 1);
  }
  function tryFire() {
    const ws = P.weapons[P.cur], st = P.stats;
    if (P.fireCD > 0 || P.reloadT > 0 || P.swapT > 0 || P.use) return;
    if (ws.ammo <= 0) { if (!P.trig) { G.Audio.empty(); startReload(); } return; }
    ws.ammo--; P.fireCD = 1 / st.rate;
    if (TC.on) { TC.shots = (TC.shots || 0) + 1; TC.tapT = 0; }
    const spread = effSpread(), sa = G.ammoStats(st, G.ammoOf(P.cur)), a0 = P.rot + P.kickA;
    muzzlePos(muz);
    for (let i = 0; i < sa.pellets; i++) {
      const a = a0 + (sa.pellets > 1 ? (rand() - 0.5) * 2 * spread : gauss() * spread);
      spawnBullet(a, sa, muz);
    }
    // 后坐：枪口往一侧甩一点（连射会累积、停火后回正），散布膨胀
    P.kickA += (rand() < 0.5 ? -1 : 1) * st.recoil * (0.012 + rand() * 0.026) * (mouse.right ? 0.6 : 1);
    P.bloom = Math.min(1.6, P.bloom + st.recoil * 0.4);
    // 手感分三层，全部按镜头距离缩放（镜头越远，同样的世界位移在屏幕上越小）：
    //   ① 角色：身体被顶退一点、枪口上跳（P.recoil 驱动姿势）
    //   ② 镜头：沿射击方向的短促“震一下”（每把枪自己的幅度 / 时长 / 频率），不做大范围晃动
    //   ③ 准星：每枪瞬间张开
    // [顶退距离, 拉远, 震幅, 震动时长(秒), 频率(Hz), 准星张开]
    const FEEL = {
      pistol: [0.16, 0.012, 0.09, 0.07, 28, 16],   // 清脆的一下
      rifle: [0.07, 0.005, 0.05, 0.045, 38, 9],    // 细密的连震
      shotgun: [0.38, 0.03, 0.2, 0.11, 22, 30],    // 沉重的一下
    }[P.cur];
    const ck = S.camDist / 24, sup = st.suppressed ? 0.7 : 1;
    P.recoil = 1;
    S.kickX -= Math.sin(P.rot) * FEEL[0] * ck * sup; S.kickZ -= Math.cos(P.rot) * FEEL[0] * ck * sup;
    S.punch = Math.min(0.05, S.punch + FEEL[1] * sup);
    const J = S.jolt;
    J.t = 0; J.dur = FEEL[3]; J.amp = FEEL[2] * ck * sup; J.f = FEEL[4];
    J.dx = -Math.sin(P.rot); J.dz = -Math.cos(P.rot); J.side = rand() < 0.5 ? -1 : 1;
    J.roll = P.cur === 'shotgun' ? 0.006 : 0.002;
    S.chKick = Math.min(40, S.chKick + FEEL[5]);
    // 枪口硝烟
    const nP = P.cur === 'shotgun' ? 4 : 1;
    for (let i = 0; i < nP; i++) {
      const sp = 1 + rand() * 2;
      part('puff', muz.x, muz.y, muz.z, Math.sin(P.rot) * sp + (rand() - 0.5) * 0.6, 0.4 + rand() * 0.4, Math.cos(P.rot) * sp + (rand() - 0.5) * 0.6, 0.5 + rand() * 0.4, (P.cur === 'shotgun' ? 0.32 : 0.2) * (st.suppressed ? 0.6 : 1));
    }
    muzzleLight.position.copy(muz); muzzleLight.intensity = st.suppressed ? 6 : P.cur === 'shotgun' ? 120 : 70;
    G.FX.muzzle.fire(muz, P.rot, (st.suppressed ? 0.45 : 1) * (0.9 + rand() * 0.35) * (P.cur === 'shotgun' ? 1.8 : P.cur === 'rifle' ? 1.35 : 1.15), P.cur === 'shotgun' ? 0.085 : 0.06);
    G.Audio.shot(P.cur, st.suppressed);
    alertNoise(P.x, P.z, st.noise);
    const rx = Math.cos(P.rot), rz = -Math.sin(P.rot);
    part('shell', muz.x - Math.sin(P.rot) * 0.5, muz.y, muz.z - Math.cos(P.rot) * 0.5, rx * (2 + rand()), 2.5 + rand(), rz * (2 + rand()), 6 + rand() * 2, P.cur === 'shotgun' ? 0.07 : 0.045);
    if (ws.ammo === 0 && S.inv.count(G.ammoOf(P.cur)) > 0) P.autoReload = 0.25;
  }
  // ---------------- 触屏自动瞄准 ----------------
  // 目标：射程 85% 以内、视线不被墙挡住的丧尸 / 掠夺者里最近的；当前目标打折 25%，避免在两个差不多远的敌人之间来回跳
  function losTo(e, d) { return W.raycast(P.x, P.z, (e.x - P.x) / d, (e.z - P.z) / d, d) < 0; }
  function pickTarget(dt) {
    if (P.tgt && P.tgt.dead) P.tgt = null;
    P.tgtT = (P.tgtT || 0) - dt;
    if (P.tgtT > 0) return;
    P.tgtT = 0.12;
    const range = P.stats.range * 0.85;
    let best = null, bs = Infinity;
    const consider = (e) => {
      if (e.dead) return;
      const d = Math.hypot(e.x - P.x, e.z - P.z);
      if (d > range || d < 0.2) return;
      const s = d * (e === P.tgt ? 0.75 : 1);
      if (s < bs && losTo(e, d)) { bs = s; best = e; }
    };
    for (const z of S.zombies) consider(z);
    for (const r of S.raiders) consider(r);
    P.tgt = best;
  }
  // 手动拖动时的吸附：方向 ±6° 内直接对准，6–14° 内拉过去一半
  function assistAim(ax, az) {
    const range = P.stats.range * 0.9;
    let best = null, ba = 0.245;
    const consider = (e) => {
      if (e.dead) return;
      const dx = e.x - P.x, dz = e.z - P.z, d = Math.hypot(dx, dz);
      if (d > range || d < 0.2) return;
      const ang = Math.acos(Math.max(-1, Math.min(1, (dx * ax + dz * az) / d)));
      if (ang < ba && losTo(e, d)) { ba = ang; best = e; }
    };
    for (const z of S.zombies) consider(z);
    for (const r of S.raiders) consider(r);
    if (!best) return [ax, az];
    const d = Math.hypot(best.x - P.x, best.z - P.z), tx = (best.x - P.x) / d, tz = (best.z - P.z) / d;
    const k = ba < 0.105 ? 1 : 0.5, x = ax + (tx - ax) * k, z = az + (tz - az) * k, l = Math.hypot(x, z) || 1;
    return [x / l, z / l];
  }
  // 地上的锁定圈：有可打的目标就显示（暗），开火时变亮并轻微脉动
  let tgtRing = null;
  function updateTgtRing(dt, shooting) {
    if (!tgtRing) {
      tgtRing = new T.Mesh(new T.RingGeometry(0.58, 0.72, 36), new T.MeshBasicMaterial({ color: hdr('#ff5040', 2.2), transparent: true, opacity: 0.5, depthWrite: false, blending: T.AdditiveBlending }));
      tgtRing.rotation.x = -Math.PI / 2; tgtRing.renderOrder = 3; scene.add(tgtRing);
    }
    const t = P.tgt;
    tgtRing.visible = !!t && !S.over && !TC.manual;
    if (!tgtRing.visible) return;
    const s = (t.r || 0.42) / 0.42 * (shooting ? 1 + Math.sin(S.time * 18) * 0.06 : 1);
    tgtRing.position.set(t.x, W.groundY(t.x, t.z) + 0.06, t.z); tgtRing.scale.setScalar(s);
    tgtRing.material.opacity = shooting ? 0.95 : 0.4;
  }
  function startReload() {
    const ws = P.weapons[P.cur], st = P.stats, ammoId = G.ammoOf(P.cur);
    if (P.reloadT > 0 || ws.ammo >= st.mag || P.use) return;
    if (S.inv.count(ammoId) <= 0) { G.UI.toast(`没有 <b>${G.ITEMS[ammoId].name}</b> 了！去搜刮或在工作台制作`, '#d9443a'); return; }
    P.reloadT = P.reloadDur = st.reload; G.Audio.reload();
  }
  function finishReload() {
    const ws = P.weapons[P.cur], st = P.stats;
    ws.ammo += S.inv.remove(G.ammoOf(P.cur), st.mag - ws.ammo);
    P.reloadT = 0;
  }
  // T：切换弹种（把弹匣里剩下的退回背包，再装新弹种）
  function cycleAmmo() {
    if (S.over || P.use) return;
    const ws = P.weapons[P.cur], list = G.CAL[P.cur], cur = G.ammoOf(P.cur);
    const i = list.indexOf(cur);
    let nx = null;
    for (let k = 1; k <= list.length; k++) { const c = list[(i + k) % list.length]; if (c !== cur && S.inv.count(c) > 0) { nx = c; break; } }
    if (!nx) { G.UI.toast('没有其他弹种可换', '#9fb4c0'); return; }
    if (ws.ammo > 0) { giveItem(cur, ws.ammo, true); ws.ammo = 0; }
    ws.ammoType = nx; P.reloadT = 0;
    G.UI.toast('换装 <b>' + G.ITEMS[nx].name + '</b>（穿透 ' + G.AMMO[nx].pen + ' 级）', G.RAR[G.ITEMS[nx].rarity || 0]);
    startReload();
  }
  G.cycleAmmo = cycleAmmo;
  function switchWeapon(w) {
    if (w === P.cur || S.over) return;
    P.cur = w; P.reloadT = 0; P.swapT = 0.35; P.autoReload = -1; equipGun(); G.Audio.swap();
  }

  // 激光指示器
  function updateLaser() {
    const aimLine = TC.on && TC.aiming && !P.stats.laser;
    if ((!P.stats.laser && !aimLine) || S.over) { laser.visible = laserDot.visible = false; return; }
    laser.material.color.set(aimLine ? '#fff4d6' : '#ff2a1a').multiplyScalar(aimLine ? 1 : 3);
    laser.material.opacity = aimLine ? 0.28 : 0.75;
    muzzlePos(muz);
    const dx = Math.sin(P.rot), dz = Math.cos(P.rot), range = P.stats.range;
    let L = range;
    const wt = W.raycast(P.x, P.z, dx, dz, range); if (wt >= 0) L = wt;
    for (const z of S.zombies) { if (z.dead) continue; const t = W.segCircle(P.x, P.z, dx, dz, L, z.x, z.z, z.r); if (t >= 0 && t < L) L = t; }
    const startOff = Math.hypot(muz.x - P.x, muz.z - P.z);
    const len = Math.max(0.1, L - startOff);
    laser.visible = true; laserDot.visible = !aimLine;
    laser.position.set(muz.x + dx * len / 2, muz.y, muz.z + dz * len / 2); laser.rotation.set(0, P.rot, 0); laser.scale.z = len;
    laserDot.position.set(muz.x + dx * len, muz.y, muz.z + dz * len);
  }

  // ---------------- 子弹 ----------------
  const tracerGeo = new T.BoxGeometry(0.085, 0.085, 1);
  const tracerMat = new T.MeshBasicMaterial({ color: hdr('#ffd890', 9), transparent: true, opacity: 0.95, blending: T.AdditiveBlending, depthWrite: false });
  const tracerPool = [];
  function spawnBullet(a, st, from) {
    const dx = Math.sin(a), dz = Math.cos(a);
    let mesh = tracerPool.pop();
    if (!mesh) { mesh = new T.Mesh(tracerGeo, tracerMat); scene.add(mesh); }
    mesh.visible = true; mesh.rotation.set(0, a, 0);
    S.bullets.push({
      x: P.x + dx * 0.3, z: P.z + dz * 0.3, y: from.y, dx, dz, speed: st.speed * (0.92 + rand() * 0.16),
      left: st.range * (0.9 + rand() * 0.2), trav: 0, dmg: st.dmg, crit: st.crit, knock: st.knock, pen: st.pen || 1, mesh, dead: false,
      vis: Math.hypot(from.x - P.x, from.z - P.z),
    });
  }
  function updateBullets(dt) {
    for (let i = S.bullets.length - 1; i >= 0; i--) {
      const b = S.bullets[i];
      if (b.dead) { b.mesh.visible = false; tracerPool.push(b.mesh); S.bullets.splice(i, 1); continue; }
      let step = b.speed * dt, end = false;
      if (step >= b.left) { step = b.left; end = true; }
      let best = Infinity, hitZ = null;
      for (const z of S.zombies) {
        if (z.dead) continue;
        const t = W.segCircle(b.x, b.z, b.dx, b.dz, step, z.x, z.z, z.r + 0.08);
        if (t >= 0 && t < best) { best = t; hitZ = z; }
      }
      let hitR = null;
      for (const r of S.raiders) {
        if (r.dead) continue;
        const t = W.segCircle(b.x, b.z, b.dx, b.dz, step, r.x, r.z, r.r + 0.08);
        if (t >= 0 && t < best) { best = t; hitR = r; hitZ = null; }
      }
      const wt = W.raycast(b.x, b.z, b.dx, b.dz, step);
      if (wt >= 0 && wt < best) {
        best = wt; hitZ = null; hitR = null; end = true;
        const hx = b.x + b.dx * wt, hz = b.z + b.dz * wt;
        for (let k = 0; k < 6; k++) part('spark', hx, b.y, hz, -b.dx * (3 + rand() * 4) + (rand() - 0.5) * 5, rand() * 4, -b.dz * (3 + rand() * 4) + (rand() - 0.5) * 5, 0.18 + rand() * 0.2, 0.04);
        part('dust', hx, b.y, hz, -b.dx * 1.5, 1, -b.dz * 1.5, 0.5, 0.08);
        part('kick', hx - b.dx * 0.1, b.y, hz - b.dz * 0.1, -b.dx * 1.6, 0.4, -b.dz * 1.6, 0.6, 0.22);
        impactLight(hx - b.dx * 0.3, b.y, hz - b.dz * 0.3, 6);
      }
      if (hitZ) { damageZombie(hitZ, b, best); end = true; hitFeedback(hitZ.dead); }
      if (hitR) { G.Raid.damage(hitR, b, best); end = true; hitFeedback(hitR.dead); }
      const adv = best === Infinity ? step : best;
      b.x += b.dx * adv; b.z += b.dz * adv; b.left -= adv; b.trav += adv;
      const tl = Math.min(2.8, Math.max(0.05, b.trav - b.vis + 0.3));
      b.mesh.position.set(b.x - b.dx * tl / 2, b.y, b.z - b.dz * tl / 2); b.mesh.scale.z = tl;
      if (end) b.dead = true;
    }
  }

  // ---------------- 丧尸 ----------------
  function spawnZombie(type, x, z, state) {
    const def = G.ZTYPES[type], m = G.Models.zombie(type);
    scene.add(m.root);
    const hpMul = 1 + (S.day - 1) * 0.1;
    S.zombies.push({
      m, type, def, x, z, rot: rand() * 6.28, hp: def.hp * hpMul, maxHp: def.hp * hpMul, r: def.r,
      speed: def.speed * (0.88 + rand() * 0.24), state: state || 'idle', wanderT: 0, wdx: 0, wdz: 0, wmove: false,
      atkCD: 0.5, atk: 0, hitT: 0, flashed: false, phase: rand() * 10, dead: false, deathT: 0, kx: 0, kz: 0,
      groanT: 2 + rand() * 8, stuckT: 0,
    });
  }
  function alertNoise(x, z, r, fromRaider) {
    if (!fromRaider && G.Raid) G.Raid.hear(x, z, r);
    for (const zb of S.zombies) {
      if (zb.dead || zb.state === 'chase') continue;
      if (Math.hypot(zb.x - x, zb.z - z) < r) zb.state = 'chase';
    }
  }
  // 命中反馈：准星上的 X 标记 + 清脆的“咔”声 + 极短的顿帧（击杀时更大、变红）
  function hitFeedback(kill) {
    S.hitT = 0.12; S.hitKind = kill ? 'kill' : S.hitMarkT > 0.2 && S.hitKind === 'kill' ? 'kill' : 'hit';
    S.hitMarkT = kill ? 0.42 : Math.max(S.hitMarkT, 0.22);
    G.Audio.hitTick(kill);
    S.hitStop = Math.max(S.hitStop, kill ? 0.03 : P.cur === 'rifle' ? 0.007 : 0.016);
  }
  function damageZombie(z, b, t) {
    const crit = rand() < b.crit;
    const dmg = b.dmg * (crit ? 2 : 1) * (0.9 + rand() * 0.2);
    z.hp -= dmg; z.hitT = 0.12; z.state = 'chase'; z.flinch = Math.min(1.6, (z.flinch || 0) + (crit ? 1.4 : 1.0)); z.stag = z.type === 'brute' ? 0.08 : 0.2;
    if (crit) S.hitStop = Math.max(S.hitStop, 0.035);
    const kb = z.type === 'brute' ? 0.25 : 1;
    z.kx += b.dx * b.knock * kb * 2.6; z.kz += b.dz * b.knock * kb * 2.6;
    const hx = b.x + b.dx * t, hz = b.z + b.dz * t;
    blood(hx, b.y, hz, crit ? 11 : 6, b.dx, b.dz);
    part('kick', hx, b.y, hz, b.dx * 2.2, 0.5, b.dz * 2.2, 0.35, 0.18); // 血雾
    if (rand() < 0.25) decal(z.x + b.dx * 0.8, z.z + b.dz * 0.8, 0.3 + rand() * 0.3);
    G.UI.dmgNum(hx, 2.1 * z.def.scale, hz, dmg, crit ? 'crit' : '');
    S.hitT = 0.1;
    G.Audio.hit();
    if (z.hp <= 0) killZombie(z, b);
  }
  function killZombie(z, b) {
    z.dead = true; z.deathT = 0; S.kills++; z.landed = false;
    G.Audio.kill();
    // 面朝开枪者，顺着子弹方向向后倒；击杀顿帧 + 震屏
    z.rot = Math.atan2(-b.dx, -b.dz);
    const big = z.type === 'brute';
    z.kx += b.dx * (big ? 1.5 : 4); z.kz += b.dz * (big ? 1.5 : 4);
    S.hitStop = Math.max(S.hitStop, big ? 0.09 : 0.055);
    S.shake = Math.max(S.shake, big ? 0.4 : 0.2);
    for (let i = 0; i < (big ? 12 : 6); i++) part('flesh', z.x, 1.2, z.z, b.dx * 3 + (rand() - 0.5) * 5, 2 + rand() * 3, b.dz * 3 + (rand() - 0.5) * 5, 4 + rand() * 2, 0.07 + rand() * 0.09);
    blood(z.x, 1.2 * z.def.scale, z.z, big ? 14 : 9, b.dx, b.dz);
    const table = z.type === 'brute' ? 'brute' : 'zombie';
    if (z.type === 'brute' || rand() < 0.55) {
      for (const [id, n] of G.rollLoot(table)) dropPickup(id, n, z.x + (rand() - 0.5) * 1.2, z.z + (rand() - 0.5) * 1.2, 0.4);
    }
    for (const mm of z.m.mats) mm.emissive.setRGB(0, 0, 0);
  }
  function hurtPlayer(d, src) {
    if (S.over) return;
    P.hp -= d; P.lastHurt = S.time;
    G.UI.hurt(); S.shake = Math.max(S.shake, 0.45); G.Audio.hurt(); G.Post.hurt(src && src.type === 'brute' ? 1 : 0.7);
    blood(P.x, 1.3, P.z, 6);
    if (rand() < 0.5) decal(P.x, P.z, 0.4);
    if (P.use) { P.use = null; G.UI.toast('受到攻击，动作被打断', '#d9443a'); }
    if (src) {
      const dx = P.x - src.x, dz = P.z - src.z, l = Math.hypot(dx, dz) || 1;
      const f = src.type === 'brute' ? 9 : 4;
      P.vx += (dx / l) * f; P.vz += (dz / l) * f;
    }
    if (P.hp <= 0) gameOver();
  }
  const lerpAng = (a, b, t) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * Math.min(1, t); };
  function updateZombies(dt) {
    const night = G.isNight();
    const det = (night ? 26 : 15) + (P.sprinting ? 6 : 0);
    for (let i = S.zombies.length - 1; i >= 0; i--) {
      const z = S.zombies[i], m = z.m;
      if (z.dead) {
        z.deathT += dt;
        // 尸体顺着冲量滑一小段
        z.x += z.kx * dt; z.z += z.kz * dt; const kd0 = Math.exp(-dt * 6); z.kx *= kd0; z.kz *= kd0;
        W.resolve(z, z.r * 0.6);
        const k = Math.min(1, z.deathT / 0.45);
        // 倒地后小幅回弹
        const bounce = z.deathT > 0.45 ? Math.sin(Math.min(1, (z.deathT - 0.45) / 0.22) * Math.PI) * 0.14 : 0;
        m.root.rotation.x = -k * k * 1.5 + bounce;
        m.root.rotation.y = z.rot;
        if (!z.landed && k >= 1) {
          z.landed = true;
          const big = z.type === 'brute', s = z.def.scale;
          const fx = Math.sin(z.rot), fz = Math.cos(z.rot);
          for (let j = 0; j < (big ? 7 : 4); j++) part('kick', z.x - fx * 1.0 * s + (rand() - 0.5) * 1.2, 0.2, z.z - fz * 1.0 * s + (rand() - 0.5) * 1.2, (rand() - 0.5) * 2.2, 0.5 + rand() * 0.6, (rand() - 0.5) * 2.2, 0.9 + rand() * 0.5, big ? 0.55 : 0.4);
          if (big) S.shake = Math.max(S.shake, 0.35);
          decal(z.x - fx * 0.7 * s, z.z - fz * 0.7 * s, big ? 1.6 : 1.0, 3.5); // 血泊慢慢洇开
        }
        let y = W.groundY(z.x, z.z) + k * 0.15 * z.def.scale;
        m.root.position.x = z.x; m.root.position.z = z.z;
        if (z.deathT > 3) y -= (z.deathT - 3) * 0.5;
        m.root.position.y = y;
        m.legL.rotation.x *= 0.9; m.legR.rotation.x *= 0.9;
        if (z.deathT > 5) {
          scene.remove(m.root); for (const mm of m.mats) mm.dispose();
          S.zombies.splice(i, 1);
        }
        continue;
      }
      // 目标：默认玩家；附近有掠夺者且更近（或被它打过）就去咬掠夺者
      let tx = P.x, tz = P.z, tgtR = null;
      const pdist = Math.hypot(P.x - z.x, P.z - z.z);
      for (const r of S.raiders) {
        if (r.dead) continue;
        const rd = Math.hypot(r.x - z.x, r.z - z.z);
        if ((rd < 12 && rd < pdist) || (z.aggro === r && rd < 30)) { tx = r.x; tz = r.z; tgtR = r; break; }
      }
      const dx = tx - z.x, dz = tz - z.z, d = Math.hypot(dx, dz) || 0.001;
      if (z.state !== 'chase' && d < det && !S.over) z.state = 'chase';
      if (z.state === 'chase' && ((d > 65 && !night) || S.over)) z.state = 'idle';
      if (d > 95 && z.state !== 'chase') { scene.remove(m.root); for (const mm of m.mats) mm.dispose(); S.zombies.splice(i, 1); continue; }

      let mx = 0, mz = 0, spd = 0;
      if (z.state === 'chase') {
        let dir = null;
        if (d > 2.2 && !tgtR) dir = W.flowDir(z.x, z.z);
        if (dir) { mx = dir[0]; mz = dir[1]; } else { mx = dx / d; mz = dz / d; }
        spd = z.speed * (night ? 1.12 : 1);
      } else {
        z.wanderT -= dt;
        if (z.wanderT <= 0) { z.wanderT = 3 + rand() * 5; const a = rand() * 6.28; z.wdx = Math.cos(a); z.wdz = Math.sin(a); z.wmove = rand() < 0.6; }
        if (z.wmove) { mx = z.wdx; mz = z.wdz; spd = z.speed * 0.35; }
      }
      // 攻击
      z.atkCD -= dt; z.atk = Math.max(0, z.atk - dt * 3);
      const reach = z.r + P.r + 0.35;
      if (d < reach + 0.15 && (!S.over || tgtR)) {
        spd *= 0.2;
        if (z.atkCD <= 0) {
          z.atkCD = z.def.atkRate; z.atk = 1;
          const dmg = z.def.dmg * (1 + (S.day - 1) * 0.06);
          if (tgtR) G.Raid.melee(tgtR, dmg * 1.4, z); else hurtPlayer(G.meleeArmor(P, dmg), z);
        }
      }
      // 群体分离
      for (const o of S.zombies) {
        if (o === z || o.dead) continue;
        const ox = z.x - o.x, oz = z.z - o.z, dd = ox * ox + oz * oz, rr = z.r + o.r;
        if (dd < rr * rr && dd > 1e-6) { const dl = Math.sqrt(dd), push = (rr - dl) * 0.5; z.x += (ox / dl) * push; z.z += (oz / dl) * push; }
      }
      const ox = z.x, oz = z.z;
      const stg = z.stag > 0 ? 0.3 : 1; // 中弹硬直：短暂减速
      z.x += (mx * spd * stg + z.kx) * dt; z.z += (mz * spd * stg + z.kz) * dt;
      const kd = Math.exp(-dt * 8); z.kx *= kd; z.kz *= kd;
      // 不与玩家重叠
      const pdx = z.x - P.x, pdz = z.z - P.z, pd = Math.hypot(pdx, pdz), mn = z.r + P.r;
      if (pd < mn && pd > 0.001) { z.x = P.x + (pdx / pd) * mn; z.z = P.z + (pdz / pd) * mn; }
      W.resolve(z, z.r);
      const moved = Math.hypot(z.x - ox, z.z - oz) / dt;
      // 朝向
      const tr = z.state === 'chase' ? Math.atan2(dx, dz) : (spd > 0 ? Math.atan2(mx, mz) : z.rot);
      z.rot = lerpAng(z.rot, tr, dt * 6);
      // 动画
      z.phase += dt * (1.5 + moved * 2.4);
      const amp = Math.min(1, moved / 2);
      const sw = Math.sin(z.phase) * amp * 0.7;
      m.legL.rotation.x = sw; m.legR.rotation.x = -sw;
      m.body.position.y = Math.abs(Math.cos(z.phase)) * 0.05;
      const lean = z.type === 'runner' ? 0.42 : 0.16;
      z.flinch = (z.flinch || 0) * Math.exp(-dt * 9); z.stag = Math.max(0, (z.stag || 0) - dt);
      m.torso.rotation.x = lean * (z.state === 'chase' ? 1 : 0.5) + z.atk * 0.35 - z.flinch * 0.55; // 中弹后仰
      if (z.state === 'chase' || z.atk > 0) {
        const base = z.type === 'runner' ? -0.9 : -1.4;
        m.armL.rotation.x = base + Math.sin(z.phase * 0.5) * 0.18 - z.atk * 0.7 + (z.type === 'runner' ? sw * 1.2 : 0);
        m.armR.rotation.x = base + Math.sin(z.phase * 0.5 + 2) * 0.18 - z.atk * 0.7 - (z.type === 'runner' ? sw * 1.2 : 0);
      } else {
        m.armL.rotation.x = -0.25 - sw * 0.6; m.armR.rotation.x = -0.25 + sw * 0.6;
      }
      m.root.rotation.z = Math.sin(z.phase * 0.5) * 0.06;
      m.root.position.set(z.x, W.groundY(z.x, z.z), z.z);
      m.root.rotation.y = z.rot;
      // 受击闪烁
      if (z.hitT > 0) {
        z.hitT -= dt; const f = Math.max(0, z.hitT / 0.12);
        for (const mm of m.mats) mm.emissive.setRGB(f * 1.3, f * f * 1.0, f * f * 0.8);
        z.flashed = true;
      } else if (z.flashed) { for (const mm of m.mats) mm.emissive.setRGB(0, 0, 0); z.flashed = false; }
      // 低吼
      z.groanT -= dt;
      if (z.groanT <= 0) { z.groanT = 5 + rand() * 10; if (d < 26) G.Audio.groan(d, z.type); }
    }
  }

  // ---------------- 刷怪 ----------------
  function pickType(night) {
    const wr = 10 + S.day * 4 + (night ? 12 : 0);
    const wb = (S.day >= 2 || night) ? 1.5 + S.day * 1.2 + (night ? 2.5 : 0) : 0;
    const r = rand() * (70 + wr + wb);
    return r < 70 ? 'walker' : r < 70 + wr ? 'runner' : 'brute';
  }
  function spawnPos() {
    for (let i = 0; i < 25; i++) {
      const a = rand() * Math.PI * 2, r = 34 + rand() * 20;
      const x = P.x + Math.cos(a) * r, z = P.z + Math.sin(a) * r;
      if (x < W.B.minX + 2 || x > W.B.maxX - 2 || z < W.B.minZ + 2 || z > W.B.maxZ - 2) continue;
      if (W.isWater(x, z, 1) || W.cellBlocked(x, z)) continue;
      if (x > W.base.minX - 3 && x < W.base.maxX + 3 && z > W.base.minZ - 3 && z < W.base.maxZ + 3) continue;
      return { x, z };
    }
    return null;
  }
  function director(dt) {
    S.spawnT -= dt;
    if (S.spawnT > 0) return;
    const night = G.isNight();
    let alive = 0; for (const z of S.zombies) if (!z.dead) alive++;
    const cap = Math.min(40, (night ? 13 : 5) + S.day * (night ? 4 : 2));
    S.spawnT = (night ? 1.5 : 4.2) / (1 + (S.day - 1) * 0.15);
    if (alive >= cap) return;
    const pos = spawnPos(); if (!pos) return;
    const n = night && rand() < 0.4 ? 3 : 1;
    for (let i = 0; i < n; i++) spawnZombie(pickType(night), pos.x + (rand() - 0.5) * 3, pos.z + (rand() - 0.5) * 3, night ? 'chase' : 'idle');
  }

  // ---------------- 物品 / 掉落 ----------------
  function itemTag(id, n) {
    const it = G.ITEMS[id];
    return `<span style="color:${G.RAR[it.rarity || 0]}">${it.name}</span>${n > 1 ? ' ×' + n : ''}`;
  }
  function giveItem(id, n, silent) {
    const left = S.inv.add(id, n);
    if (!silent && n - left > 0) G.UI.toast('+ ' + itemTag(id, n - left), G.RAR[G.ITEMS[id].rarity || 0]);
    if (left > 0) { dropPickup(id, left, P.x + (rand() - 0.5), P.z + (rand() - 0.5), 3); G.UI.toast('背包已满，物品掉在了地上', '#d9443a'); }
    return left;
  }
  const pulseGeo = new T.RingGeometry(0.42, 0.5, 28).rotateX(-Math.PI / 2);
  function dropPickup(id, n, x, z, cd) {
    const mesh = G.Models.pickup(id);
    mesh.position.set(x, W.groundY(x, z), z); scene.add(mesh);
    // 稀有掉落：按稀有度着色的光柱 + 扩散光圈
    const rar = G.ITEMS[id].rarity || 0;
    if (rar >= 1) {
      mesh.add(G.FX.pillar(G.RAR[rar], 1 + rar * 0.9));
      const pr = new T.Mesh(pulseGeo, new T.MeshBasicMaterial({ color: hdr(G.RAR[rar], 2), transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending }));
      pr.position.y = 0.05; mesh.add(pr); mesh.userData.pulse = pr;
    }
    S.pickups.push({ id, n, x, z, mesh, t: rand() * 6, life: 160, cd: cd || 0 });
  }
  let fullToastT = 0;
  function updatePickups(dt) {
    fullToastT -= dt;
    for (let i = S.pickups.length - 1; i >= 0; i--) {
      const p = S.pickups[i];
      p.t += dt; p.life -= dt;
      const inner = p.mesh.userData.inner;
      inner.position.y = 0.15 + Math.sin(p.t * 3) * 0.08; inner.rotation.y += dt * 1.5;
      const pu = p.mesh.userData.pulse;
      if (pu) { const k = (p.t * 0.7) % 1; pu.scale.setScalar(0.4 + k * 1.6); pu.material.opacity = (1 - k) * 0.7; }
      if (p.cd > 0) p.cd -= dt;
      else if (!S.over && Math.hypot(p.x - P.x, p.z - P.z) < 1.5) {
        const left = S.inv.add(p.id, p.n);
        if (left < p.n) { G.UI.toast('+ ' + itemTag(p.id, p.n - left), G.RAR[G.ITEMS[p.id].rarity || 0]); G.Audio.pickup(); }
        if (left === 0) { scene.remove(p.mesh); S.pickups.splice(i, 1); continue; }
        p.n = left;
        if (fullToastT <= 0) { G.UI.toast('背包已满！按 Tab 整理或丢弃物品', '#d9443a'); fullToastT = 4; }
      }
      if (p.life <= 0) { scene.remove(p.mesh); S.pickups.splice(i, 1); }
    }
  }
  function applyEffect(id) {
    const d = G.ITEMS[id], out = [];
    if (d.heal) { P.hp = Math.min(P.maxHp, P.hp + d.heal); out.push(`生命 +${d.heal}`); }
    if (d.hunger) { P.hunger = Math.min(100, P.hunger + d.hunger); out.push(`饱食 +${d.hunger}`); }
    if (d.thirst) { P.thirst = Math.min(100, P.thirst + d.thirst); out.push(`水分 +${d.thirst}`); }
    G.UI.toast(`使用 ${itemTag(id, 1)}：${out.join('，')}`, '#6fd46f');
    if (d.cat === 'food') G.Audio.eat(); else G.Audio.craft();
    G.UI.dmgNum(P.x, 2.3, P.z, out[0] || '', 'info');
  }
  G.useItemNow = function (i) {
    const s = S.inv.slots[i]; if (!s) return;
    const d = G.ITEMS[s.id];
    if (d.cat !== 'med' && d.cat !== 'food') return;
    if (d.heal && !d.hunger && P.hp >= P.maxHp) { G.UI.toast('生命值已满'); return; }
    S.inv.removeAt(i, 1); applyEffect(s.id);
  };
  function quickHeal() {
    if (P.use) return;
    if (P.hp >= P.maxHp) { G.UI.toast('生命值已满'); return; }
    const miss = P.maxHp - P.hp, hasK = S.inv.count('medkit') > 0, hasB = S.inv.count('bandage') > 0;
    const id = (miss >= 45 && hasK) ? 'medkit' : hasB ? 'bandage' : hasK ? 'medkit' : null;
    if (!id) { G.UI.toast('没有医疗物品！', '#d9443a'); return; }
    P.reloadT = 0;
    P.use = { kind: 'item', id, t: 0, dur: G.ITEMS[id].useTime, label: '正在使用 ' + G.ITEMS[id].name + '…' };
  }
  G.dropItem = function (i, n) {
    const s = S.inv.slots[i]; if (!s) return;
    const id = s.id, k = S.inv.removeAt(i, n);
    dropPickup(id, k, P.x + Math.sin(P.rot) * 1.4, P.z + Math.cos(P.rot) * 1.4, 4);
  };
  G.equipAttach = function (wid, idx) {
    const s = S.inv.slots[idx]; if (!s) return;
    const it = G.ITEMS[s.id];
    if (it.cat !== 'attach' || !it.fits.includes(wid)) return;
    const ws = P.weapons[wid], old = ws.attach[it.slot];
    S.inv.removeAt(idx, 1); ws.attach[it.slot] = s.id;
    if (old) giveItem(old, 1, true);
    G.Audio.craft();
    G.UI.toast(`${G.WEAPONS[wid].name} 装上了 ${itemTag(s.id, 1)}`, G.RAR[it.rarity]);
    equipGun();
  };
  G.unequipAttach = function (wid, slot) {
    const ws = P.weapons[wid], id = ws.attach[slot]; if (!id) return;
    if (S.inv.free() <= 0) { G.UI.toast('背包已满，无法卸下配件', '#d9443a'); return; }
    ws.attach[slot] = null; S.inv.add(id, 1); G.Audio.ui(); equipGun();
  };
  G.upgradeWeapon = function (wid) {
    const ws = P.weapons[wid];
    if (ws.level >= G.UPG.max || !S.inv.pay(G.UPG.cost(ws.level))) return;
    ws.level++; G.Audio.upgrade(); equipGun();
    G.UI.toast(`${G.WEAPONS[wid].name} 升级到 <b>Lv.${ws.level}</b>`, '#e8a33a');
  };
  G.craft = function (i, n) {
    const r = G.RECIPES[i]; let made = 0;
    for (let k = 0; k < n; k++) { if (!S.inv.pay(r.cost)) break; giveItem(r.out, r.n, true); made++; }
    if (made) { G.Audio.craft(); G.UI.toast(`制作完成：${itemTag(r.out, r.n * made)}`, '#6fd46f'); }
  };
  G.upgradePack = function () {
    const nx = G.PACK[S.packLv + 1]; if (!nx || !S.inv.pay(nx.cost)) return;
    S.packLv++; S.inv.resize(nx.cap); G.Audio.upgrade(); equipGun();
    G.UI.toast(`背包扩容到 <b>${nx.cap}</b> 格`, '#e8a33a');
  };

  // ---------------- 互动 ----------------
  const RIVER = { type: 'river' };
  function labelOf(it) {
    switch (it.type) {
      case 'crate': return it.opened ? null : [it.rare ? '搜刮 军用物资箱' : '搜刮 补给箱'];
      case 'plot': {
        const n = it.crops.filter((c) => c.grown).length, nm = { pumpkin: '南瓜', cabbage: '卷心菜', tomato: '番茄' }[it.kind];
        return n ? [`收获 ${nm}（${n}）`] : [`${nm} 生长中…`, true];
      }
      case 'bench': return ['使用 工作台（升级 · 制作 · 扩容）'];
      case 'tower': return it.cd > 0 ? [`储水塔 蓄水中… ${Math.ceil(it.cd)}s`, true] : ['饮用 储水塔（水分 +60）'];
      case 'river': return P.drinkCD > 0 ? null : ['饮用 河水（水分 +20）'];
    }
    return null;
  }
  function findFocus() {
    let best = null, bd = Infinity, lbl = null;
    for (const it of W.interact) {
      const d = Math.hypot(it.x - P.x, it.z - P.z);
      if (d < it.r && d < bd) { const l = labelOf(it); if (l) { best = it; bd = d; lbl = l; } }
    }
    if (!best) {
      for (let a = 0; a < 8; a++) {
        if (W.isWater(P.x + Math.cos(a * 0.785) * 1.6, P.z + Math.sin(a * 0.785) * 1.6)) { const l = labelOf(RIVER); if (l) { best = RIVER; lbl = l; } break; }
      }
    }
    S.focus = best; S.focusDim = lbl ? !!lbl[1] : false;
    G.UI.prompt(P.use ? null : lbl ? lbl[0] : null, S.focusDim);
  }
  function interact() {
    const it = S.focus; if (!it || S.focusDim || P.use) return;
    if (it.type === 'crate') { P.reloadT = 0; P.use = { kind: 'loot', target: it, t: 0, dur: it.rare ? 1.6 : 1.1, label: '搜刮中…' }; G.Audio.loot(); }
    else if (it.type === 'plot') {
      const c = it.crops.find((c) => c.grown); if (!c) return;
      c.grown = false; c.t = 75; c.mesh.scale.setScalar(0.15);
      giveItem(it.kind === 'pumpkin' ? 'pumpkin' : 'veg', 1); G.Audio.pickup();
      for (let i = 0; i < 5; i++) part('dust', c.x, 0.5, c.z, (rand() - 0.5) * 2, 2, (rand() - 0.5) * 2, 0.6, 0.06);
    } else if (it.type === 'bench') G.UI.open('bench');
    else if (it.type === 'tower') { it.cd = 100; P.thirst = Math.min(100, P.thirst + 60); G.UI.toast('喝了个饱：水分 +60', '#4fb0e8'); G.Audio.eat(); }
    else if (it.type === 'river') { P.drinkCD = 1.5; P.thirst = Math.min(100, P.thirst + 20); G.UI.toast('捧起河水喝了几口：水分 +20', '#4fb0e8'); G.Audio.eat(); }
  }
  function openCrate(c) {
    c.opened = true; c.t = 180;
    c.mesh.userData.lid.rotation.x = -1.9; c.mesh.userData.marker.visible = false;
    const loot = G.rollLoot(c.rare ? 'mil' : 'crate');
    for (const [id, n] of loot) {
      const left = S.inv.add(id, n);
      if (n - left > 0) G.UI.toast('+ ' + itemTag(id, n - left), G.RAR[G.ITEMS[id].rarity || 0]);
      if (left > 0) dropPickup(id, left, c.x + (rand() - 0.5) * 2, c.z + (rand() - 0.5) * 2, 1);
    }
    G.Audio.pickup();
  }
  function updateUse(dt) {
    if (!P.use) return;
    const u = P.use; u.t += dt;
    if (u.kind === 'loot' && Math.hypot(u.target.x - P.x, u.target.z - P.z) > u.target.r + 0.8) { P.use = null; return; }
    if (u.t >= u.dur) {
      P.use = null;
      if (u.kind === 'loot') openCrate(u.target);
      else if (S.inv.remove(u.id, 1)) applyEffect(u.id);
    }
  }

  // ---------------- 世界动态 ----------------
  function updateWorld(dt, dl) {
    W.waterTime.value += dt;
    const boost = 0.25 + (1 - dl) * 2.0; // 夜里火光是主光
    for (const f of W.fires) {
      const fl = 0.85 + Math.sin(S.time * 13 + f.x) * 0.08 + rand() * 0.12;
      if (f.light) f.light.intensity = f.base * fl * boost;
      if (f.mesh) { // shader 火焰：绕 Y 转向镜头，再向后仰（法线朝上指向镜头），避免俯视时被压扁
        f.mesh.material.uniforms.uI.value = fl * (0.85 + (1 - dl) * 0.3);
        f.mesh.rotation.set(-0.55, Math.atan2(camera.position.x - f.x, camera.position.z - f.z), 0, 'YXZ');
      }
      if (f.mesh && rand() < dt * 4 && Math.abs(f.x - P.x) < 50) part('ember', f.x, (f.y || 0.95) + 0.25, f.z, (rand() - 0.5), 1.5 + rand(), (rand() - 0.5), 1.2, 0.04);
    }
    for (const s of W.smokes) {
      s.t -= dt;
      if (s.t <= 0) { s.t = 0.3; if (Math.hypot(s.x - P.x, s.z - P.z) < 60) part('smoke', s.x, s.y, s.z, 0.35 + rand() * 0.3, 1.1 + rand() * 0.3, (rand() - 0.5) * 0.3, 4, 0.55); }
    }
    for (const c of W.crates) {
      const mk = c.mesh.userData.marker;
      if (!c.opened) { mk.position.y = 1.4 + Math.sin(S.time * 3 + c.x) * 0.12; mk.rotation.y += dt * 2; }
      else {
        c.t -= dt;
        if (c.t <= 0 && Math.hypot(c.x - P.x, c.z - P.z) > 28) { c.opened = false; c.mesh.userData.lid.rotation.x = 0; mk.visible = true; }
      }
    }
    for (const p of W.plots) for (const c of p.crops) {
      if (c.grown) continue;
      c.t -= dt; c.mesh.scale.setScalar(0.15 + 0.85 * Math.max(0, 1 - c.t / 75));
      if (c.t <= 0) { c.grown = true; c.mesh.scale.setScalar(1); }
    }
    if (W.tower.cd > 0) W.tower.cd -= dt;
    P.drinkCD = Math.max(0, P.drinkCD - dt);
    muzzleLight.intensity *= Math.exp(-dt * 40);
    for (const l of impactLights) l.intensity *= Math.exp(-dt * 30);
  }

  function survival(dt) {
    const sprintMul = P.sprinting ? 1.6 : 1;
    P.hunger = Math.max(0, P.hunger - dt * (100 / 420) * sprintMul);
    P.thirst = Math.max(0, P.thirst - dt * (100 / 320) * sprintMul);
    if (P.hunger <= 0) { P.hp -= 1.2 * dt; }
    if (P.thirst <= 0) { P.hp -= 1.6 * dt; }
    if (P.hunger > 40 && P.thirst > 40 && S.time - P.lastHurt > 6) P.hp = Math.min(P.maxHp, P.hp + 0.8 * dt);
    if ((P.hunger <= 0 || P.thirst <= 0) && !S.starveWarned) { S.starveWarned = true; G.UI.toast(P.hunger <= 0 ? '你饿坏了，正在流失生命！' : '你渴坏了，正在流失生命！', '#d9443a'); }
    if (P.hunger > 5 && P.thirst > 5) S.starveWarned = false;
    if (P.hp <= 0 && !S.over) gameOver();
  }

  // ---------------- 光照 / 镜头 ----------------
  const C_DAY = new T.Color('#9aa9ae'), C_DUSK = new T.Color('#46525e'), C_NIGHT = new T.Color('#121b24');
  const SUN_DAY = new T.Color('#ffe4bd'), SUN_DUSK = new T.Color('#ffc59a'), MOON = new T.Color('#9fb6e0');
  const tmpC = new T.Color();
  const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  // 环境光（IBL）：程序化天穹 → PMREM。金属、积水、湿地面有天空反射，背光面也有柔和的天光，
  // 比单个半球光更有层次。随时间段变色，只在亮度变化明显时重新生成（几毫秒）。
  let pmrem, envRT = null, envKey = '';
  const envU = { uTop: { value: new T.Color() }, uHor: { value: new T.Color() }, uBot: { value: new T.Color() }, uSun: { value: new T.Color() }, uSunDir: { value: new T.Vector3(0, 1, 0) } };
  const envScene = new T.Scene();
  function initEnv() {
    pmrem = new T.PMREMGenerator(renderer);
    envScene.add(new T.Mesh(new T.SphereGeometry(10, 32, 16), new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, uniforms: envU,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uTop, uHor, uBot, uSun, uSunDir; varying vec3 vD;
        void main(){
          vec3 d = normalize(vD); float y = d.y;
          vec3 c = y > 0.0 ? mix(uHor, uTop, pow(y, 0.6)) : mix(uHor, uBot, pow(-y, 0.4));
          float s = max(dot(d, uSunDir), 0.0);
          c += uSun * (pow(s, 64.0) * 5.0 + pow(s, 5.0) * 0.35);
          gl_FragColor = vec4(c, 1.0);
        }`,
    })));
  }
  const ENV = {
    // 白天（参考图 1）：偏蓝的天光让阴影带青色，和暖色阳光对比；黄昏 / 夜晚（参考图 2）：冷灰蓝、亮度足够看清场景
    day: [[0.2, 0.28, 0.42], [0.3, 0.33, 0.35], [0.09, 0.085, 0.07]],
    dusk: [[0.15, 0.18, 0.26], [0.24, 0.25, 0.28], [0.05, 0.05, 0.058]],
    night: [[0.035, 0.05, 0.085], [0.045, 0.058, 0.08], [0.01, 0.011, 0.014]],
  };
  const lerp3 = (out, a, b, t) => out.setRGB(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
  function updateEnv(dl, dusk, sunDir) {
    const key = Math.round(dl * 16) + ':' + Math.round(dusk * 8) + ':' + Math.round(Math.atan2(sunDir.x, sunDir.y) * 4);
    if (key === envKey || !pmrem) return; envKey = key;
    const t = [0, 1, 2].map((i) => { const c = new T.Color(); lerp3(c, ENV.night[i], ENV.day[i], dl); const d = new T.Color(); lerp3(d, ENV.night[i], ENV.dusk[i], Math.min(1, dl * 2)); return c.lerp(d, dusk * 0.75); });
    envU.uTop.value.copy(t[0]); envU.uHor.value.copy(t[1]); envU.uBot.value.copy(t[2]);
    envU.uSunDir.value.copy(sunDir); envU.uSun.value.copy(sun.color).multiplyScalar(dl * 0.6);
    const rt = pmrem.fromScene(envScene, 0, 0.1, 50);
    scene.environment = rt.texture; if (envRT) envRT.dispose(); envRT = rt;
  }
  const sunDir = new T.Vector3(), MOON_POS = new T.Vector3(-26, 50, -18), dayPos = new T.Vector3();
  function updateLighting(dt) {
    const dl = daylight(), h = G.hour();
    const dusk = Math.max(0, 1 - Math.abs(dl - 0.5) * 2);
    tmpC.copy(C_NIGHT).lerp(C_DAY, dl).lerp(C_DUSK, dusk * 0.6);
    scene.background.copy(tmpC); scene.fog.color.copy(tmpC);
    const fo = (S.camDist || 29) * (FOVK - 1); // 镜头拉远了，雾的起点跟着往后推
    scene.fog.near = 30 + dl * 20 + fo; scene.fog.far = 85 + dl * 40 + fo;
    // 太阳弧线：早晚贴近地平线（长影子 + 金色），正午最高；夜里换成西北方向的冷色月光
    const ang = ((h - 6) / 12) * Math.PI, elev = Math.max(0, Math.sin(ang));
    dayPos.set(Math.cos(ang) * 52, 11 + 47 * elev, 22);
    const sk = ss(0.05, 0.5, dl);
    sunDir.copy(MOON_POS).lerp(dayPos, sk).normalize();
    const gold = (1 - ss(0.2, 0.65, elev)) * sk;
    // 主光/补光比拉开：阴影才有体积；补光主要交给 IBL 天光，半球光只留一点
    sun.intensity = 0.38 + dl * 2.6; // 夜里月光压暗：夜景交给火光
    sun.color.copy(MOON).lerp(SUN_DAY, dl).lerp(SUN_DUSK, Math.max(dusk * 0.5, gold * 0.5));
    hemi.intensity = (0.3 + dl * 0.5) * 0.45;
    hemi.color.set(dl > 0.3 ? '#b4cbe0' : '#7286b0');
    hemi.groundColor.set(dl > 0.3 ? '#4a4434' : '#2a2a30');
    renderer.toneMappingExposure = G.Post.exposure = 1.05 + (1 - dl) * 0.45;
    G.Post.setDaylight(dl, dusk);
    W.cloudStr.value = dl * 0.5;
    const cx = P ? camLook.x : 0, cz = P ? camLook.z : 0;
    sun.position.set(cx + sunDir.x * 60, sunDir.y * 60, cz + sunDir.z * 60);
    sun.target.position.set(cx, 0, cz);
    if (P) { // 踩草：玩家 + 最近的 3 只丧尸
      const near = S.zombies.filter((z) => Math.abs(z.x - P.x) < 18 && Math.abs(z.z - P.z) < 18).slice(0, 3);
      G.Grass.update(cx, cz - 3, [[P.x, P.z, 1.1], ...near.map((z) => [z.x, z.z, 0.9])]);
    } else G.Grass.update(cx, cz);
    updateEnv(dl, Math.max(dusk, gold * 0.6), sunDir);
    if (P) {
      const fx = Math.sin(P.rot), fz = Math.cos(P.rot);
      flash.intensity = P.flashOn && !S.over ? (1 - dl) * 75 : 0;
      flash.position.set(P.x + fx * 0.9, 1.7, P.z + fz * 0.9); // 灯源放到身前，不再把自己照成一团高光
      flash.target.position.set(P.x + fx * 12, 0, P.z + fz * 12);
    }
    return dl;
  }
  function updateCamera(dt) {
    const view = P.stats.view * (mouse.right ? 1.08 : 1) * (TC.on ? 1.12 : 1);
    const lead = mouse.right ? 0.45 : 0.28, maxL = mouse.right ? 9 : 5;
    let lx = (aim.x - P.x) * lead, lz = (aim.z - P.z) * lead;
    const ll = Math.hypot(lx, lz); if (ll > maxL) { lx *= maxL / ll; lz *= maxL / ll; }
    camLook.lerp(tv.set(P.x + lx, 0, P.z + lz), 1 - Math.exp(-dt * 6));
    S.camView = (S.camView || 1) + (view - (S.camView || 1)) * (1 - Math.exp(-dt * 4));
    // 视角档位（Z 键 / 触屏“视角”）：拉近时镜头放低、更有立体感；拉远时更接近正俯视、看得更全
    S.zoomCur += (VIEWS[S.viewIdx].zoom - S.zoomCur) * (1 - Math.exp(-dt * 5));
    const zt = Math.min(1, Math.max(0, (S.zoomCur - 0.86) / 0.44));
    const elev = 0.74 + 0.2 * zt; // 俯角放低一点（约 42°–54°）：能看到墙和人的侧面，更像桌上的沙盘 S.camDist = 27.5 * S.camView * S.zoomCur;
    S.punch *= Math.exp(-dt * 28);
    const dist = S.camDist * (1 + S.punch) * FOVK;
    G.Post.focus = dist;
    // 后坐冲量：很硬的弹簧，约 40ms 回位
    const kd = Math.exp(-dt * 24); S.kickX *= kd; S.kickZ *= kd;
    // 开枪震动：沿射击方向的衰减振荡（cos 开头 = 第一下就是最大位移），整幅画面平移，不转镜头
    const J = S.jolt; let jx = 0, jz = 0, jr = 0;
    if (J.t < J.dur) {
      J.t += dt;
      const k = Math.max(0, 1 - J.t / J.dur), env = k * k, ph = J.t * J.f * Math.PI * 2;
      const a = Math.cos(ph) * env * J.amp, b = Math.sin(ph * 1.3) * env * J.amp * 0.35 * J.side;
      jx = J.dx * a - J.dz * b; jz = J.dz * a + J.dx * b; jr = Math.cos(ph) * env * J.roll * J.side;
    }
    // 其他震屏（挨打 / 击杀 / 巨尸落地）：同样改成短而快
    S.shake = Math.max(0, S.shake - dt * 4);
    const tr = Math.min(1, S.shake) ** 2, t = S.time * 60;
    const sa = 0.55 * S.camDist / 24;
    jx += (Math.sin(t * 1.13) + Math.sin(t * 2.71 + 1.3) * 0.5) * 0.67 * tr * sa;
    jz += (Math.sin(t * 1.37 + 2.1) + Math.sin(t * 2.19 + 0.4) * 0.5) * 0.67 * tr * sa;
    camera.position.set(camLook.x + S.kickX + jx, dist * Math.sin(elev), camLook.z + dist * Math.cos(elev) + S.kickZ + jz);
    tv2.set(camLook.x + S.kickX * 0.6 + jx, 0, camLook.z + S.kickZ * 0.6 + jz);
    camera.lookAt(tv2);
    camera.rotateZ(jr + Math.sin(t * 0.9 + 0.7) * tr * 0.01);
  }
  // 三档视角：近景 52° / 标准 58° / 远景 63°（俯角随缩放连续变化）。标准档按参考图 3：镜头高、俯得陡，画面横向约 30 米
  // 镜头 FOV 从 36° 改成 20°，同样的取景要拉远 FOVK 倍；S.camDist 仍是"旧 36° 镜头下的距离"，震屏 / 后坐这些手感参数都按它算，不用重调
  const FOV = 20, FOVK = 1.12 * Math.tan(T.MathUtils.degToRad(18)) / Math.tan(T.MathUtils.degToRad(FOV / 2)); // 1.12：比原来多看一圈，人物小一点更像沙盘
  const VIEWS = [{ zoom: 0.86, name: '近景' }, { zoom: 1.06, name: '标准' }, { zoom: 1.3, name: '远景' }];
  S.viewIdx = 1;
  try { const sv = localStorage.getItem('zs_view'), v = sv === null ? -1 : +sv; if (v >= 0 && v < 3) S.viewIdx = v; } catch (e) { /* 无痕模式等 */ }
  S.zoomCur = VIEWS[S.viewIdx].zoom;
  function cycleView() {
    S.viewIdx = (S.viewIdx + 1) % VIEWS.length;
    try { localStorage.setItem('zs_view', S.viewIdx); } catch (e) { /* 忽略 */ }
    G.UI.toast('视角：' + VIEWS[S.viewIdx].name, '#9fb4c0'); G.Audio.ui();
  }
  function updateCut() {
    tv.set(P.x, 1.0, P.z).project(camera);
    const bw = renderer.domElement.width, bh = renderer.domElement.height;
    G.cutU.uCut.value.set((tv.x * 0.5 + 0.5) * bw, (tv.y * 0.5 + 0.5) * bh, bh * 0.12);
  }

  // ---------------- 主循环 ----------------
  let last = performance.now(), mmT = 0, flowT = 0, lastCell = -1, titleA = 0;
  function update(dt) {
    S.time += dt;
    const prevH = G.hour();
    S.tod += dt / DAY_LEN;
    if (S.tod >= 1) { S.tod -= 1; S.day++; G.UI.banner(`第 ${S.day} 天`, '天亮了。尸群退回阴影里——抓紧时间搜刮物资'); }
    const h = G.hour();
    if (prevH < 20 && h >= 20) { G.UI.banner('夜幕降临', '尸潮正在逼近，守住你的营地！', true); G.Audio.night(); }
    if (prevH < 18 && h >= 18) G.UI.toast('天快黑了，尽快返回基地', '#e8a33a');

    updatePlayer(dt);
    // 跑动扬尘：每一步脚下一小团土
    const mv = Math.hypot(P.vx, P.vz);
    if (mv > 2.5) {
      P.stepT = (P.stepT || 0) - dt * mv;
      if (P.stepT <= 0) {
        P.stepT = 1.45;
        const side = (P.stepSide = -(P.stepSide || 1)) * 0.18, cx = Math.cos(P.rot), cz = -Math.sin(P.rot);
        part('kick', P.x + cx * side, 0.08, P.z + cz * side, -P.vx * 0.12 + (rand() - 0.5) * 0.4, 0.35, -P.vz * 0.12 + (rand() - 0.5) * 0.4, 0.55, P.sprinting ? 0.24 : 0.15);
      }
    }
    updateUse(dt);
    updateBullets(dt);
    updateZombies(dt);
    G.Raid.update(dt);
    updateParts(dt);
    updateDecals(dt);
    updatePickups(dt);
    director(dt);
    G.Raid.director(dt, spawnPos);
    survival(dt);
    findFocus();
    flowT -= dt;
    const cell = W.cellOf(P.x, P.z);
    if (flowT <= 0 && cell !== lastCell) { W.computeFlow(P.x, P.z); lastCell = cell; flowT = 0.25; }
    updateCamera(dt);
    const dl = updateLighting(dt);
    updateWorld(dt, dl);
    updateCut();
    S.hitT = Math.max(0, S.hitT - dt);
    S.chKick *= Math.exp(-dt * 12); S.hitMarkT = Math.max(0, S.hitMarkT - dt);
    G.UI.crosshair(mouse.x, mouse.y, 6 + effSpread() * 150 + S.chKick, S.hitT > 0, S.hitMarkT, S.hitKind);
    G.UI.hud(dt);
    mmT -= dt; if (mmT <= 0) { mmT = 0.08; G.UI.minimap(); }
  }
  function loop(now) {
    requestAnimationFrame(loop);
    const rdt = Math.min(0.05, (now - last) / 1000); last = now;
    let dt = rdt;
    // 顿帧：击杀 / 暴击时世界几乎停住几十毫秒
    if (S.hitStop > 0) { S.hitStop -= rdt; dt = rdt * 0.06; }
    if (S.running && !S.paused) {
      if (!S.over) update(dt);
      else {
        // 死亡后世界继续运转
        S.time += dt; updateZombies(dt); G.Raid.update(dt); updateParts(dt); updateDecals(dt);
        const dl = updateLighting(dt); updateWorld(dt, dl); updateCamera(dt);
        P.m.root.rotation.x = Math.max(P.m.root.rotation.x - dt * 3, -1.45);
      }
      G.UI.updateNums(dt, camera);
    } else if (!S.running) {
      titleA += dt * 0.04;
      camera.position.set(Math.cos(titleA) * 42 * FOVK, 30 * FOVK, Math.sin(titleA) * 42 * FOVK);
      G.Post.focus = 51.6 * FOVK;
      camera.lookAt(0, 0, 0);
      camLook.set(0, 0, 0);
      const dl = updateLighting(dt); updateWorld(dt, dl);
      G.cutU.uCut.value.set(-9999, -9999, 1);
    }
    if (!S.paused) {
      const dl = daylight();
      fxCtx.dt = dt; fxCtx.dl = dl; fxCtx.camera = camera; fxCtx.center.copy(camLook);
      const fl = fxCtx.flash;
      fl.i = flash.intensity / 75; fl.x = flash.position.x; fl.y = flash.position.y; fl.z = flash.position.z;
      fl.tx = flash.target.position.x; fl.ty = flash.target.position.y; fl.tz = flash.target.position.z;
      G.FX.update(fxCtx);
      if (S.running) G.Post.setHealth(S.over ? 0 : P.hp / P.maxHp);
    }
    G.UI.tick(rdt);
    G.Post.render(scene, camera, rdt);
  }
  const fxCtx = { dt: 0, dl: 1, camera: null, center: new T.Vector3(), flash: { i: 0, x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 } };

  function gameOver() {
    if (S.over) return;
    S.over = true; P.hp = 0; P.use = null;
    if (TC.on) { TC.reset(); TC.show(false); }
    laser.visible = laserDot.visible = false;
    G.UI.prompt(null);
    blood(P.x, 1, P.z, 20); decal(P.x, P.z, 1.5);
    const h = G.hour(), hh = Math.floor(h), mm = Math.floor((h - hh) * 60);
    const lv = G.WORDER.map((w) => `${G.WEAPONS[w].name} Lv.${P.weapons[w].level}`).join(' · ');
    setTimeout(() => G.UI.gameOver(`坚持到 第<b>${S.day}</b>天 ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}<br>击杀丧尸 <b>${S.kills}</b> 只<br><span style="font-size:13px;color:#a39d8b">${lv}</span>`), 1800);
  }

  G.start = function () {
    G.Audio.init();
    document.getElementById('screen-start').classList.add('hidden');
    document.getElementById('hud').classList.remove('hidden');
    document.body.classList.add('playing'); G.UI.showCrosshair(true);
    S.running = true; last = performance.now();
    camLook.set(P.x, 0, P.z);
    if (TC.on) { TC.goFullscreen(); TC.show(true); }
    G.UI.banner('第 1 天', TC.on ? '左边拖动移动，推到外圈冲刺 · 按住右下开火键自动瞄准，拖动可手动瞄准' : 'WASD 移动 · 鼠标瞄准射击 · 去搜刮带光标的补给箱');
    setTimeout(() => G.UI.toast(`背包里有一个 <span style="color:#4a90e2">消音器</span> 和 <span style="color:#5cb85c">红点瞄准镜</span>，${TC.on ? '点“背包”' : '按 Tab'} 装上试试`, '#e8a33a'), 2500);
    setTimeout(() => G.UI.toast('基地里的 <b style="color:#4fb0e8">工作台</b> 可以升级枪械、制作弹药', '#e8a33a'), 6000);
  };
  G.touchAction = function (k) {
    if (!S.running || S.over) return;
    const pauseOpen = !document.getElementById('screen-pause').classList.contains('hidden');
    if (k === 'pause') { if (G.UI.cur) G.UI.close(); else togglePause(); return; }
    if (pauseOpen) return;
    if (k === 'bag') { if (G.UI.cur === 'bag') G.UI.close(); else G.UI.open('bag'); return; }
    if (G.UI.cur) return;
    if (k === 'reload') startReload();
    else if (k === 'heal') quickHeal();
    else if (k === 'interact') interact();
    else if (k === 'flash') { P.flashOn = !P.flashOn; G.Audio.ui(); }
    else if (k === 'view') cycleView();
    else if (k === 'ammo') cycleAmmo();
    else if (k[0] === 'w') switchWeapon(G.WORDER[+k[1]]);
  };
  function togglePause(v) {
    S.paused = v === undefined ? !S.paused : v;
    if (TC.on) TC.reset();
    document.getElementById('screen-pause').classList.toggle('hidden', !S.paused);
    document.body.classList.toggle('playing', !S.paused); G.UI.showCrosshair(!S.paused);
    S.mouseDown = false;
  }

  function bindEvents() {
    addEventListener('resize', () => { if (!renderer) return; renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); G.Post.resize(); });
    addEventListener('keydown', (e) => {
      if (e.code === 'Tab') e.preventDefault();
      if (!S.running || S.over) return;
      keys[e.code] = true;
      if (e.repeat) return;
      const pauseOpen = !document.getElementById('screen-pause').classList.contains('hidden');
      if (e.code === 'Escape') { if (G.UI.cur) G.UI.close(); else togglePause(); return; }
      if (pauseOpen) return;
      if (e.code === 'Tab' || e.code === 'KeyB' || e.code === 'KeyI') { if (G.UI.cur === 'bag') G.UI.close(); else G.UI.open('bag'); return; }
      if (G.UI.cur) { if (e.code === 'KeyE' && G.UI.cur === 'bench') G.UI.close(); return; }
      if (e.code === 'Digit1') switchWeapon('pistol');
      else if (e.code === 'Digit2') switchWeapon('rifle');
      else if (e.code === 'Digit3') switchWeapon('shotgun');
      else if (e.code === 'KeyR') startReload();
      else if (e.code === 'KeyE') interact();
      else if (e.code === 'KeyQ') quickHeal();
      else if (e.code === 'KeyF') { P.flashOn = !P.flashOn; G.Audio.ui(); }
      else if (e.code === 'KeyZ') cycleView();
      else if (e.code === 'KeyT') cycleAmmo();
      else if (e.code === 'KeyH') G.UI.toggleHints();
      else if (e.code === 'KeyM') G.UI.toggleMap();
    });
    addEventListener('keyup', (e) => { keys[e.code] = false; });
    addEventListener('blur', () => { for (const k in keys) keys[k] = false; S.mouseDown = false; mouse.right = false; });
    addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
    const cv = document.getElementById('game');
    cv.addEventListener('mousedown', (e) => {
      G.Audio.init();
      if (!S.running || S.paused || S.over) return;
      if (e.button === 0) S.mouseDown = true;
      if (e.button === 2) mouse.right = true;
    });
    addEventListener('mouseup', (e) => { if (e.button === 0) S.mouseDown = false; if (e.button === 2) mouse.right = false; });
    addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('wheel', (e) => {
      if (!S.running || S.paused || S.over) return;
      const i = G.WORDER.indexOf(P.cur), n = G.WORDER.length;
      switchWeapon(G.WORDER[(i + (e.deltaY > 0 ? 1 : -1) + n) % n]);
    }, { passive: true });
    document.getElementById('btn-start').onclick = () => { try { G.start(); } catch (e) { console.error(e); showFatal('开始游戏出错：' + (e && e.message || e)); } };
    document.getElementById('btn-resume').onclick = () => togglePause(false);
    document.getElementById('btn-restart').onclick = () => location.reload();
    document.getElementById('btn-restart2').onclick = () => location.reload();
  }

  if (!window.THREE) {
    document.body.innerHTML = '<div style="color:#eee;padding:40px;font-size:18px">无法加载 Three.js（需要联网访问 CDN）。请检查网络后刷新。</div>';
    return;
  }
  // 启动出错时把原因直接显示在屏幕上（否则只是“点开始没反应”，玩家无从反馈）
  function showFatal(msg) {
    let el = document.getElementById('fatal-msg');
    if (!el) { el = document.createElement('div'); el.id = 'fatal-msg'; el.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;padding:10px 14px;border-radius:8px;background:rgba(120,20,15,.92);color:#fff;font:13px/1.5 monospace;white-space:pre-wrap;pointer-events:auto'; document.body.appendChild(el); }
    el.textContent += (el.textContent ? '\n' : '出错了（请截图反馈）：\n') + msg;
  }
  function boot() {
    try { init(); } catch (e) {
      console.error(e); showFatal(String(e && e.stack || e).split('\n').slice(0, 3).join('\n'));
      try { bindEvents(); } catch (_) {}
    }
    const cv0 = document.getElementById('game');
    if (renderer) cv0.addEventListener('webglcontextlost', (e) => { e.preventDefault(); showFatal('WebGL 上下文丢失（显卡驱动重置）。请刷新页面；如果反复出现，在地址后加 ?nopost 关闭后期效果。'); });
  }
  // 先等 forma 素材（GLB，js/assets.js）加载完再建世界；加载失败或超时时直接用程序模型，不会卡住
  (G.Assets ? G.Assets.ready : Promise.resolve()).then(boot, boot);
})(window.G);
