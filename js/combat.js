// ===================== 战斗系统：弹种 / 护甲 / 负重 / 掠夺者势力 / 瞄准扇区 =====================
// 设计参考“撤离射击”类玩法（只借机制，不借角色/美术/名字）：
//   · 弹种：同口径有标准弹与穿甲弹（霰弹是鹿弹 / 独头弹），按 T 切换，换弹时把旧弹退回背包；
//   · 穿透 vs 护甲等级：穿透 ≥ 护甲 → 全伤；低于护甲 → 伤害按差值打折，护甲吃耐久，耐久归零就失效；
//   · 头盔：被命中时一定概率打到头部（暴击），头盔挡住就不暴击；
//   · 负重：所有物品都有重量，超重降低移速、超太多不能冲刺；
//   · 掠夺者：会开枪的人类敌人，成小队巡逻，跟玩家和丧尸都敌对；
//   · 瞄准扇区：地面上一个淡淡的扇形，宽度 = 当前散布（移动 / 连射变宽，右键瞄准、站定收窄）。
(function (G) {
  const T = THREE;
  const S_ = (inner) => `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;

  // ---------------- 弹种 ----------------
  G.AMMO = {
    ammo_9mm: { cal: 'pistol', tag: 'FMJ', short: '标准弹', pen: 1, dmg: 1 },
    ammo_9mm_ap: { cal: 'pistol', tag: 'AP', short: '穿甲弹', pen: 3, dmg: 0.88 },
    ammo_556: { cal: 'rifle', tag: 'FMJ', short: '标准弹', pen: 2, dmg: 1 },
    ammo_556_ap: { cal: 'rifle', tag: 'AP', short: '穿甲弹', pen: 4, dmg: 0.9 },
    ammo_12g: { cal: 'shotgun', tag: 'BUCK', short: '鹿弹', pen: 1, dmg: 1 },
    ammo_12g_slug: { cal: 'shotgun', tag: 'SLUG', short: '独头弹', pen: 3, dmg: 6.2, pellets: 1, spread: 0.28, range: 1.7 },
  };
  G.CAL = { pistol: ['ammo_9mm', 'ammo_9mm_ap'], rifle: ['ammo_556', 'ammo_556_ap'], shotgun: ['ammo_12g', 'ammo_12g_slug'] };
  Object.assign(G.ITEMS, {
    ammo_9mm_ap: { name: '9mm 穿甲弹', cat: 'ammo', stack: 120, rarity: 1, desc: '钢芯弹头，穿透 3 级。伤害略低，但能打穿防弹衣。' },
    ammo_556_ap: { name: '5.56mm 穿甲弹', cat: 'ammo', stack: 150, rarity: 2, desc: '穿透 4 级，能打穿重型护甲。' },
    ammo_12g_slug: { name: '12号 独头弹', cat: 'ammo', stack: 40, rarity: 1, desc: '单发大铅弹：射程远、穿透 3 级，命中一发顶一整把鹿弹。' },
  });
  for (const id in G.AMMO) {
    const a = G.AMMO[id], it = G.ITEMS[id];
    it.pen = a.pen;
    if (!/穿透/.test(it.desc)) it.desc += ` 穿透 ${a.pen} 级。`;
  }
  G.ICONS.ammo_9mm_ap = G.ICONS.ammo_9mm.replace(/#a8683a/g, '#26282b');
  G.ICONS.ammo_556_ap = G.ICONS.ammo_556.replace(/#8d8f94/g, '#26282b');
  G.ICONS.ammo_12g_slug = G.ICONS.ammo_12g.replace(/#b8322a/g, '#2f6fb0');
  G.ammoOf = (w) => { const ws = G.S.player.weapons[w]; return (ws && ws.ammoType) || G.WEAPONS[w].ammo; };
  // 按弹种修正后的射击参数
  G.ammoStats = function (st, ammoId) {
    const a = G.AMMO[ammoId] || { pen: 1, dmg: 1 };
    return Object.assign({}, st, {
      dmg: st.dmg * a.dmg, pen: a.pen, pellets: a.pellets || st.pellets,
      spread: st.spread * (a.spread || 1), range: st.range * (a.range || 1), knock: st.knock * (a.pellets ? 2.5 : 1),
    });
  };

  // ---------------- 护甲 ----------------
  const helmSVG = (c) => S_(`<path d="M5 21q0-14 11-14t11 14z" fill="${c}"/><rect x="3" y="20" width="26" height="4" rx="2" fill="${c}" opacity=".85"/><path d="M9 14q7-5 14 0" stroke="#fff" stroke-opacity=".25" fill="none" stroke-width="1.5"/>`);
  const vestSVG = (c) => S_(`<path d="M9 5h4l3 4 3-4h4l3 6v16H6V11z" fill="${c}"/><rect x="9" y="15" width="5" height="5" rx="1" fill="#000" opacity=".25"/><rect x="18" y="15" width="5" height="5" rx="1" fill="#000" opacity=".25"/>`);
  G.GEAR = {
    helm_1: { name: '工地安全帽', slot: 'helm', lvl: 1, dur: 30, wt: 0.6, rarity: 0, color: '#e0a83a', desc: '聊胜于无，能挡住丧尸的抓挠和手枪弹的擦伤。' },
    helm_2: { name: '军用钢盔', slot: 'helm', lvl: 2, dur: 45, wt: 1.3, rarity: 1, color: '#5d6b48', desc: '老式钢盔，能挡住大部分手枪弹。' },
    helm_3: { name: '防弹头盔', slot: 'helm', lvl: 3, dur: 60, wt: 1.9, rarity: 2, color: '#3a3f45', desc: '芳纶复合头盔，步枪标准弹也很难打穿。' },
    vest_1: { name: '防刺背心', slot: 'armor', lvl: 1, dur: 50, wt: 2.4, rarity: 0, color: '#6b6a5a', desc: '挡得住撕咬，挡不住大部分子弹。' },
    vest_2: { name: '警用防弹衣', slot: 'armor', lvl: 2, dur: 70, wt: 4.6, rarity: 1, color: '#2f3a4a', desc: '软质防弹衣，手枪弹和鹿弹基本打不穿。' },
    vest_3: { name: '重型战术背心', slot: 'armor', lvl: 3, dur: 95, wt: 7.5, rarity: 2, color: '#3d4a3a', desc: '插板背心，能扛住步枪标准弹，但很重。' },
  };
  G.GEAR_SLOTS = { helm: '头盔', armor: '护甲' };
  for (const id in G.GEAR) {
    const g = G.GEAR[id];
    G.ITEMS[id] = Object.assign({ cat: 'gear', stack: 1 }, g, { desc: g.desc + `（防护 ${g.lvl} 级 · 耐久 ${g.dur} · ${g.wt}kg）` });
    G.ICONS[id] = g.slot === 'helm' ? helmSVG(g.color) : vestSVG(g.color);
  }

  // 子弹打到护甲：返回实际伤害，并扣耐久。gear = { id, dur }
  G.armorHit = function (gear, dmg, pen) {
    if (!gear || gear.dur <= 0) return { dmg, blocked: false };
    const lvl = G.GEAR[gear.id].lvl, diff = lvl - pen;
    const mult = diff < 0 ? 1 : diff === 0 ? 0.75 : diff === 1 ? 0.42 : 0.22;
    gear.dur = Math.max(0, gear.dur - dmg * (diff < 0 ? 0.25 : 0.55));
    return { dmg: dmg * mult, blocked: mult < 1 };
  };
  // 近战（丧尸抓咬）：护甲按等级减伤
  G.meleeArmor = function (P, dmg) {
    const a = P.gear && P.gear.armor;
    if (!a || a.dur <= 0) return dmg;
    const lvl = G.GEAR[a.id].lvl;
    a.dur = Math.max(0, a.dur - dmg * 0.4);
    return dmg * (1 - lvl * 0.13);
  };

  // ---------------- 负重 ----------------
  const WT = { ammo: 0.012, med: 0.15, food: 0.45, mat: 0.15, attach: 0.3 };
  const WT_ID = { medkit: 0.6, water: 0.6, pumpkin: 1.2, veg: 0.3, scrap: 0.05, parts: 0.1, ammo_12g: 0.04, ammo_12g_slug: 0.045 };
  const GUN_WT = { pistol: 0.8, rifle: 2.9, shotgun: 3.1 };
  G.itemWt = (id) => (id in WT_ID ? WT_ID[id] : G.ITEMS[id].wt || WT[G.ITEMS[id].cat] || 0.2);
  G.carryWeight = function () {
    const S = G.S, P = S.player;
    let w = 0;
    for (const s of S.inv.slots) if (s) w += G.itemWt(s.id) * s.n;
    for (const k in P.gear) if (P.gear[k]) w += G.GEAR[P.gear[k].id].wt;
    for (const wid of G.WORDER) {
      w += GUN_WT[wid] + P.weapons[wid].ammo * G.itemWt(G.ammoOf(wid));
      for (const sl in P.weapons[wid].attach) if (P.weapons[wid].attach[sl]) w += 0.3;
    }
    return w;
  };
  G.carryCap = () => 32 + G.S.packLv * 6;
  // 移速系数：超重后线性变慢，最多降到 55%
  G.weightMul = function (w, cap) { const r = w / cap; return r <= 1 ? 1 : Math.max(0.55, 1 - (r - 1) * 0.9); };

  // ---------------- 装备 / 卸下护甲 ----------------
  G.equipGear = function (i) {
    const S = G.S, P = S.player, s = S.inv.slots[i]; if (!s) return;
    const g = G.GEAR[s.id]; if (!g) return;
    const old = P.gear[g.slot];
    S.inv.slots[i] = old ? { id: old.id, n: 1, dur: old.dur } : null;
    P.gear[g.slot] = { id: s.id, dur: s.dur === undefined ? g.dur : s.dur };
    G.Audio.swap(); G.onGear && G.onGear();
  };
  G.unequipGear = function (slot) {
    const S = G.S, P = S.player, cur = P.gear[slot]; if (!cur) return;
    const k = S.inv.slots.findIndex((x) => !x);
    if (k < 0) { G.UI.toast('背包满了，卸不下来', '#d9443a'); return; }
    S.inv.slots[k] = { id: cur.id, n: 1, dur: cur.dur }; P.gear[slot] = null;
    G.Audio.swap(); G.onGear && G.onGear();
  };

  // ---------------- 掉落表 / 配方扩展 ----------------
  G.LOOT.crate.items.push(['ammo_9mm_ap', 8, 16, 5], ['ammo_12g_slug', 3, 6, 4], ['helm_1', 1, 1, 3], ['vest_1', 1, 1, 3], ['helm_2', 1, 1, 1.2], ['vest_2', 1, 1, 1]);
  G.LOOT.mil.items.push(['ammo_556_ap', 15, 30, 10], ['ammo_9mm_ap', 15, 25, 6], ['ammo_12g_slug', 4, 8, 6], ['helm_2', 1, 1, 6], ['vest_2', 1, 1, 5], ['helm_3', 1, 1, 2], ['vest_3', 1, 1, 1.6]);
  G.LOOT.brute.items.push(['vest_2', 1, 1, 4], ['helm_2', 1, 1, 4]);
  G.LOOT.raider = { rolls: [2, 3], items: [['ammo_9mm', 10, 20, 14], ['ammo_556', 15, 30, 14], ['ammo_12g', 4, 8, 10], ['ammo_9mm_ap', 6, 12, 7], ['ammo_556_ap', 8, 16, 6], ['ammo_12g_slug', 3, 6, 5], ['bandage', 1, 2, 12], ['medkit', 1, 1, 5], ['food_can', 1, 1, 6], ['water', 1, 1, 6], ['parts', 1, 2, 10], ['ATT', 1, 1, 6]] };
  G.RECIPES.splice(3, 0, { out: 'ammo_9mm_ap', n: 16, cost: { scrap: 8, parts: 1 } }, { out: 'ammo_556_ap', n: 20, cost: { scrap: 12, parts: 2 } }, { out: 'ammo_12g_slug', n: 6, cost: { scrap: 10, parts: 1 } });

  // =====================================================================
  //                        瞄准扇区（地面扇形）
  // =====================================================================
  G.AimCone = function (scene) {
    const seg = 24, pos = [], uv = [];
    for (let i = 0; i < seg; i++) {
      const a = i / seg * 2 - 1, b = (i + 1) / seg * 2 - 1;
      pos.push(0, 0, 0, b, 0, 1, a, 0, 1); uv.push(0, 0, b, 1, a, 1);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    const u = { uHalf: { value: 0.05 }, uLen: { value: 10 }, uCol: { value: new T.Color('#fff2d6') }, uA: { value: 0.16 } };
    const m = new T.ShaderMaterial({
      uniforms: u, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      vertexShader: `uniform float uHalf, uLen; varying vec2 vU;
        void main(){ vU = uv; vec3 p = vec3(position.x * tan(uHalf) * position.z * uLen, 0.0, position.z * uLen);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform vec3 uCol; uniform float uA; varying vec2 vU;
        void main(){
          float edge = smoothstep(0.75, 1.0, abs(vU.x));               // 两条边更亮
          float along = smoothstep(0.0, 0.12, vU.y) * (1.0 - smoothstep(0.7, 1.0, vU.y));
          gl_FragColor = vec4(uCol * (0.35 + edge * 1.2) * along * uA, 1.0);
        }`,
    });
    const mesh = new T.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 3; scene.add(mesh);
    return {
      mesh,
      set(x, z, rot, half, len, vis, red) {
        mesh.visible = vis; if (!vis) return;
        mesh.position.set(x, 0.07, z); mesh.rotation.set(0, rot, 0);
        u.uHalf.value = Math.min(0.6, Math.max(0.006, half)); u.uLen.value = len;
        u.uCol.value.set(red ? '#ff8a6a' : '#fff2d6'); u.uA.value = red ? 0.3 : 0.24;
      },
    };
  };

  // =====================================================================
  //                          掠夺者（人类敌对势力）
  // =====================================================================
  // 武器参数（敌人版，比玩家弱一些、更不准）
  const RW = {
    pistol: { dmg: 10, rate: 2.8, burst: [2, 3], spread: 0.19, range: 26, speed: 80, pen: 1, mag: 12, reload: 1.7, want: 11, pellets: 1 },
    rifle: { dmg: 8, rate: 7, burst: [3, 5], spread: 0.21, range: 32, speed: 100, pen: 2, mag: 30, reload: 2.5, want: 15, pellets: 1 },
    shotgun: { dmg: 5.5, rate: 1.0, burst: [1, 2], spread: 0.2, range: 15, speed: 70, pen: 1, mag: 6, reload: 2.9, want: 6.5, pellets: 6 },
  };
  G.RAIDER_HP = 95;

  G.Raiders = function (core) {
    const { S, scene, W, part, blood, decal, hurtPlayer, damageZombie, dropPickup, rand, hdr, impactLight } = core;
    const R = (S.raiders = []);
    const EB = (S.ebullets = []);
    const tracerGeo = new T.BoxGeometry(0.05, 0.05, 1);
    const tracerMat = new T.MeshBasicMaterial({ color: hdr('#ff9a6a', 6), transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false });
    const pool = [];
    const gauss = () => (rand() + rand() + rand() - 1.5) / 1.5;
    const lerpAng = (a, b, t) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * Math.min(1, t); };
    const los = (ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, d = Math.hypot(dx, dz) || 1e-3; return W.raycast(ax, az, dx / d, dz / d, d) < 0; };

    function spawn(x, z, o) {
      o = o || {};
      const gun = o.gun || ['pistol', 'rifle', 'rifle', 'shotgun'][(rand() * 4) | 0];
      const day = S.day;
      const armorLvl = o.armor !== undefined ? o.armor : (rand() < 0.35 + day * 0.08 ? (rand() < 0.25 + day * 0.05 ? 2 : 1) : 0);
      const helm = rand() < 0.25 + day * 0.06;
      const m = G.Models.raider(gun, armorLvl, helm);
      scene.add(m.root);
      const wp = RW[gun];
      R.push({
        m, gun, wp, x, z, rot: rand() * 6.28, r: 0.42, hp: G.RAIDER_HP * (1 + (day - 1) * 0.08), maxHp: G.RAIDER_HP * (1 + (day - 1) * 0.08),
        armor: armorLvl ? { id: 'vest_' + armorLvl, dur: G.GEAR['vest_' + armorLvl].dur } : null,
        helm: helm ? { id: rand() < 0.6 ? 'helm_1' : 'helm_2', dur: 40 } : null,
        home: { x, z }, state: 'patrol', tgt: null, seeT: 0, scanT: rand() * 0.3, fireCD: 0.5, burst: 0, pauseT: 0, mag: wp.mag, reloadT: 0,
        strafe: rand() < 0.5 ? 1 : -1, strafeT: 1 + rand() * 2, wanderT: 0, wdx: 0, wdz: 0, phase: rand() * 6, hitT: 0, flashed: false,
        dead: false, deathT: 0, kx: 0, kz: 0, search: null, fleeT: 0, recoil: 0, barkT: 3 + rand() * 6, squad: o.squad,
      });
      return R[R.length - 1];
    }

    // 枪声：附近的掠夺者会过去查看
    function hear(x, z, radius) {
      for (const r of R) {
        if (r.dead || r.state === 'combat') continue;
        if (Math.hypot(r.x - x, r.z - z) < radius * 1.3) { r.state = 'search'; r.search = { x: x + (rand() - 0.5) * 6, z: z + (rand() - 0.5) * 6 }; }
      }
    }

    function fire(r, tx, tz, tvx, tvz) {
      const wp = r.wp, d = Math.hypot(tx - r.x, tz - r.z);
      // 简单提前量（只算一半，让玩家横移有意义）
      const lead = d / wp.speed * 0.5;
      const ax = tx + tvx * lead, az = tz + tvz * lead;
      const base = Math.atan2(ax - r.x, az - r.z);
      const moving = Math.hypot(r.vx || 0, r.vz || 0) > 0.5;
      const spread = wp.spread * (moving ? 1.4 : 1) * (S.player && S.player.sprinting && r.tgt === 'player' ? 1.3 : 1);
      const mx = r.x + Math.sin(r.rot) * 0.9, mz = r.z + Math.cos(r.rot) * 0.9;
      for (let i = 0; i < wp.pellets; i++) {
        const a = base + (wp.pellets > 1 ? (rand() - 0.5) * 2 * spread : gauss() * spread);
        let mesh = pool.pop(); if (!mesh) { mesh = new T.Mesh(tracerGeo, tracerMat); scene.add(mesh); }
        mesh.visible = true; mesh.rotation.set(0, a, 0);
        EB.push({ x: mx, z: mz, y: 1.25, dx: Math.sin(a), dz: Math.cos(a), speed: wp.speed * (0.92 + rand() * 0.16), left: wp.range * 1.15, trav: 0, dmg: wp.dmg, pen: wp.pen, mesh, src: r, dead: false });
      }
      r.mag--; r.recoil = 1;
      G.FX.muzzle.fire({ x: mx, y: 1.25, z: mz }, r.rot, r.gun === 'shotgun' ? 1.3 : 0.9, 0.055);
      core.muzzleFlash(mx, 1.25, mz);
      part('puff', mx, 1.25, mz, Math.sin(r.rot) * 1.5, 0.5, Math.cos(r.rot) * 1.5, 0.5, 0.2);
      const pd = S.player ? Math.hypot(S.player.x - r.x, S.player.z - r.z) : 99;
      G.Audio.shot(r.gun, false, Math.min(1, 14 / Math.max(6, pd)));
      core.alertNoise(r.x, r.z, 22); // 枪声也会引来丧尸
    }

    function hitPlayerBy(b) {
      const P = S.player;
      const head = rand() < 0.18;
      let dmg = b.dmg * (0.9 + rand() * 0.2), blocked = false;
      if (head) {
        const h = G.armorHit(P.gear.helm, dmg * 1.6, b.pen); dmg = h.dmg; blocked = h.blocked;
      } else {
        const h = G.armorHit(P.gear.armor, dmg, b.pen); dmg = h.dmg; blocked = h.blocked;
      }
      if (blocked) { G.UI.toast(head ? '头盔挡住了一发子弹' : '护甲吸收了冲击', '#9fb4c0'); G.Audio.hit(); }
      hurtPlayer(dmg, { x: b.x - b.dx, z: b.z - b.dz, type: 'raider' });
    }

    // 玩家子弹打中掠夺者
    function damage(r, b, t) {
      const head = rand() < (b.crit || 0.08) + 0.04;
      let dmg = b.dmg * (0.9 + rand() * 0.2), kind = '';
      const pen = b.pen || 1;
      if (head) {
        if (r.helm && r.helm.dur > 0) { const h = G.armorHit(r.helm, dmg * 1.8, pen); dmg = h.dmg; kind = h.blocked ? 'armor' : 'crit'; }
        else { dmg *= 2; kind = 'crit'; }
      } else if (r.armor) {
        const h = G.armorHit(r.armor, dmg, pen); dmg = h.dmg; if (h.blocked) kind = 'armor';
        if (r.armor.dur <= 0 && !r.armorBroke) { r.armorBroke = true; G.UI.dmgNum(r.x, 2.6, r.z, '护甲破碎', 'info'); }
      }
      r.hp -= dmg; r.hitT = 0.12;
      r.kx += b.dx * (b.knock || 0.6) * 0.6; r.kz += b.dz * (b.knock || 0.6) * 0.6;
      if (r.state !== 'combat') { r.state = 'combat'; r.tgt = 'player'; r.seeT = 0.4; }
      const hx = b.x + b.dx * t, hz = b.z + b.dz * t;
      if (kind === 'armor') { for (let k = 0; k < 4; k++) part('spark', hx, 1.2, hz, -b.dx * 3 + (rand() - 0.5) * 4, rand() * 3, -b.dz * 3 + (rand() - 0.5) * 4, 0.15, 0.035); }
      else blood(hx, 1.2, hz, kind === 'crit' ? 6 : 3, b.dx, b.dz);
      G.UI.dmgNum(hx, 2.3, hz, dmg, kind);
      S.hitT = 0.1; G.Audio.hit();
      if (kind === 'crit') S.hitStop = Math.max(S.hitStop, 0.035);
      if (r.hp <= 0) kill(r, b);
      else if (r.hp < r.maxHp * 0.3 && rand() < 0.35 && r.state !== 'flee') { r.state = 'flee'; r.fleeT = 3 + rand() * 2; }
    }
    function melee(r, dmg, z) {
      if (r.dead) return;
      const d = G.armorHit(r.armor, dmg, 1).dmg;
      r.hp -= d; r.hitT = 0.12; blood(r.x, 1.2, r.z, 3);
      if (r.state !== 'flee') { r.state = 'combat'; r.tgt = z; }
      if (r.hp <= 0) kill(r, { dx: r.x - z.x, dz: r.z - z.z });
    }
    function kill(r, b) {
      r.dead = true; r.deathT = 0;
      const l = Math.hypot(b.dx, b.dz) || 1;
      r.rot = Math.atan2(-b.dx / l, -b.dz / l); r.kx += b.dx / l * 3; r.kz += b.dz / l * 3;
      if (b.mesh) { S.kills++; S.raiderKills = (S.raiderKills || 0) + 1; S.hitStop = Math.max(S.hitStop, 0.06); S.shake = Math.max(S.shake, 0.2); }
      G.Audio.kill();
      blood(r.x, 1.2, r.z, 9, b.dx / l, b.dz / l);
      const drops = G.rollLoot('raider');
      drops.push([G.WEAPONS[r.gun].ammo, 6 + ((rand() * 10) | 0)]);
      if (r.armor && r.armor.dur > 8 && rand() < 0.5) drops.push([r.armor.id, 1]);
      if (r.helm && rand() < 0.45) drops.push([r.helm.id, 1]);
      for (const [id, n] of drops) dropPickup(id, n, r.x + (rand() - 0.5) * 1.4, r.z + (rand() - 0.5) * 1.4, 0.4);
      for (const mm of r.m.mats) mm.emissive.setRGB(0, 0, 0);
    }

    function pickTarget(r) {
      const P = S.player;
      let best = null, bd = Infinity;
      if (P && !S.over) {
        const d = Math.hypot(P.x - r.x, P.z - r.z);
        const sight = (G.isNight() ? (P.flashOn ? 30 : 16) : 30);
        if (d < sight && los(r.x, r.z, P.x, P.z)) { best = 'player'; bd = d * 0.85; } // 更想打玩家
      }
      for (const z of S.zombies) {
        if (z.dead) continue;
        const d = Math.hypot(z.x - r.x, z.z - r.z);
        if (d < 18 && d < bd && los(r.x, r.z, z.x, z.z)) { best = z; bd = d; }
      }
      return best;
    }

    function update(dt) {
      const P = S.player;
      for (let i = R.length - 1; i >= 0; i--) {
        const r = R[i], m = r.m;
        if (r.dead) {
          r.deathT += dt;
          r.x += r.kx * dt; r.z += r.kz * dt; const kd = Math.exp(-dt * 6); r.kx *= kd; r.kz *= kd;
          W.resolve(r, r.r * 0.6);
          const k = Math.min(1, r.deathT / 0.45);
          m.root.rotation.x = -k * k * 1.5; m.root.rotation.y = r.rot;
          if (!r.landed && k >= 1) { r.landed = true; decal(r.x - Math.sin(r.rot) * 0.7, r.z - Math.cos(r.rot) * 0.7, 1.0, 3.5); }
          let y = W.groundY(r.x, r.z) + k * 0.15; if (r.deathT > 5) y -= (r.deathT - 5) * 0.5;
          m.root.position.set(r.x, y, r.z);
          if (r.deathT > 7) { scene.remove(m.root); for (const mm of m.mats) mm.dispose(); R.splice(i, 1); }
          continue;
        }
        if (P && Math.hypot(P.x - r.x, P.z - r.z) > 110) { scene.remove(m.root); R.splice(i, 1); continue; }
        // ---- 感知 ----
        r.scanT -= dt;
        if (r.scanT <= 0) {
          r.scanT = 0.25 + rand() * 0.15;
          const t = pickTarget(r);
          if (t) { if (r.state !== 'flee') { if (r.tgt !== t) r.seeT = Math.min(r.seeT, 0.2); r.state = 'combat'; } r.tgt = t; r.visible = true; }
          else { r.visible = false; if (r.state === 'combat') { const tp = r.tgt === 'player' ? P : r.tgt; if (tp && !tp.dead) r.search = { x: tp.x, z: tp.z }; r.state = 'search'; r.searchT = 8; } }
        }
        const tgt = r.tgt === 'player' ? P : r.tgt;
        if (tgt && tgt !== P && tgt.dead) { r.tgt = null; r.state = 'patrol'; }
        r.seeT = r.visible ? r.seeT + dt : Math.max(0, r.seeT - dt);
        // ---- 移动意图 ----
        let mx = 0, mz = 0, spd = 0, face = null;
        if (r.state === 'combat' && tgt) {
          const dx = tgt.x - r.x, dz = tgt.z - r.z, d = Math.hypot(dx, dz) || 1e-3, ux = dx / d, uz = dz / d;
          face = Math.atan2(dx, dz);
          const want = tgt === P ? r.wp.want : Math.min(r.wp.want, 8);
          let fwd = d > want + 3 ? 1 : d < want - 3 ? -1 : 0;
          if (!r.visible) fwd = 1;
          r.strafeT -= dt; if (r.strafeT <= 0) { r.strafeT = 1.2 + rand() * 2; r.strafe = rand() < 0.5 ? 1 : -1; if (rand() < 0.25) r.strafe = 0; }
          mx = ux * fwd + -uz * r.strafe * 0.8; mz = uz * fwd + ux * r.strafe * 0.8;
          const l = Math.hypot(mx, mz); if (l > 0) { mx /= l; mz /= l; }
          spd = r.reloadT > 0 ? 2.2 : 3.1;
          if (!r.visible && tgt === P) { const fd = W.flowDir(r.x, r.z); if (fd) { mx = fd[0]; mz = fd[1]; } }
          // ---- 射击 ----
          r.fireCD -= dt; r.pauseT -= dt;
          if (r.reloadT > 0) { r.reloadT -= dt; if (r.reloadT <= 0) r.mag = r.wp.mag; }
          else if (r.mag <= 0) r.reloadT = r.wp.reload;
          else if (r.visible && r.seeT > 0.85 && d < r.wp.range && r.pauseT <= 0 && r.fireCD <= 0) {
            const aimErr = Math.abs(lerpAng(r.rot, face, 1) - r.rot);
            if (aimErr < 0.25) {
              if (r.burst <= 0) r.burst = r.wp.burst[0] + ((rand() * (r.wp.burst[1] - r.wp.burst[0] + 1)) | 0);
              fire(r, tgt.x, tgt.z, tgt === P ? P.vx : 0, tgt === P ? P.vz : 0);
              r.fireCD = 1 / r.wp.rate; r.burst--;
              if (r.burst <= 0) r.pauseT = 1.0 + rand() * 1.2;
            }
          }
        } else if (r.state === 'flee' && tgt) {
          r.fleeT -= dt;
          const dx = r.x - tgt.x, dz = r.z - tgt.z, d = Math.hypot(dx, dz) || 1;
          mx = dx / d; mz = dz / d; spd = 4.6; face = Math.atan2(mx, mz);
          if (r.fleeT <= 0) r.state = 'combat';
        } else if (r.state === 'search' && r.search) {
          const dx = r.search.x - r.x, dz = r.search.z - r.z, d = Math.hypot(dx, dz);
          r.searchT = (r.searchT || 8) - dt;
          if (d < 1.5 || r.searchT <= 0) { r.state = 'patrol'; r.search = null; }
          else { mx = dx / d; mz = dz / d; spd = 3.2; face = Math.atan2(mx, mz); }
        } else {
          // 巡逻：在据点附近慢慢转悠
          r.wanderT -= dt;
          if (r.wanderT <= 0) {
            r.wanderT = 2.5 + rand() * 4;
            const hx = r.home.x - r.x, hz = r.home.z - r.z, hd = Math.hypot(hx, hz);
            const a = hd > 10 ? Math.atan2(hx, hz) + (rand() - 0.5) : rand() * 6.28;
            r.wdx = Math.sin(a); r.wdz = Math.cos(a); r.wmove = rand() < 0.65;
          }
          if (r.wmove) { mx = r.wdx; mz = r.wdz; spd = 1.5; face = Math.atan2(mx, mz); }
        }
        // ---- 运动 / 碰撞 ----
        const ox = r.x, oz = r.z;
        r.vx = mx * spd; r.vz = mz * spd;
        r.x += (r.vx + r.kx) * dt; r.z += (r.vz + r.kz) * dt;
        const kd = Math.exp(-dt * 8); r.kx *= kd; r.kz *= kd;
        for (const o of R) { if (o === r || o.dead) continue; const ex = r.x - o.x, ez = r.z - o.z, dd = Math.hypot(ex, ez), mn = r.r + o.r; if (dd < mn && dd > 1e-4) { r.x += ex / dd * (mn - dd) * 0.5; r.z += ez / dd * (mn - dd) * 0.5; } }
        for (const o of S.zombies) { if (o.dead) continue; const ex = r.x - o.x, ez = r.z - o.z, dd = Math.hypot(ex, ez), mn = r.r + o.r; if (dd < mn && dd > 1e-4) { r.x += ex / dd * (mn - dd) * 0.5; r.z += ez / dd * (mn - dd) * 0.5; } }
        if (P) { const ex = r.x - P.x, ez = r.z - P.z, dd = Math.hypot(ex, ez), mn = r.r + P.r; if (dd < mn && dd > 1e-4) { r.x = P.x + ex / dd * mn; r.z = P.z + ez / dd * mn; } }
        W.resolve(r, r.r);
        if (face !== null) r.rot = lerpAng(r.rot, face, dt * (r.state === 'combat' ? 7 : 4));
        // ---- 动画 ----
        const moved = Math.hypot(r.x - ox, r.z - oz) / Math.max(dt, 1e-4);
        r.phase += dt * (3 + moved * 1.9);
        const amp = Math.min(1, moved / 3.5);
        const fwdDot = moved > 0.1 ? ((r.x - ox) * Math.sin(r.rot) + (r.z - oz) * Math.cos(r.rot)) / (moved * dt) : 1;
        const sw = Math.sin(r.phase) * amp * 0.7 * (fwdDot < -0.3 ? -1 : 1);
        m.legL.rotation.x = sw; m.legR.rotation.x = -sw;
        m.body.position.y = Math.abs(Math.cos(r.phase)) * 0.05 * amp;
        r.recoil = Math.max(0, r.recoil - dt * 9);
        const pz = m.pose, rl = r.reloadT > 0 ? Math.sin(Math.min(1, 1 - r.reloadT / r.wp.reload) * Math.PI) : 0;
        const relax = r.state === 'patrol' ? 0.6 : 0;
        m.armR.rotation.set(pz[0] + r.recoil * 0.18 + rl * 0.5 + relax, pz[1], 0); m.foreR.rotation.x = pz[2];
        m.armL.rotation.set(pz[3] + r.recoil * 0.12 + rl * 0.9 + relax, pz[4], 0); m.foreL.rotation.x = pz[5] - rl * 0.6;
        m.gunMount.rotation.x = rl * 0.5 + relax * 0.6 - r.recoil * 0.12;
        m.root.position.set(r.x, W.groundY(r.x, r.z), r.z); m.root.rotation.y = r.rot;
        if (r.hitT > 0) { r.hitT -= dt; const f = Math.max(0, r.hitT / 0.12); for (const mm of m.mats) mm.emissive.setRGB(f * 0.9, f * 0.15, f * 0.1); r.flashed = true; }
        else if (r.flashed) { for (const mm of m.mats) mm.emissive.setRGB(0, 0, 0); r.flashed = false; }
        // 喊话（头顶飘字），提醒玩家这是会开枪的人
        r.barkT -= dt;
        if (r.barkT <= 0) {
          r.barkT = 6 + rand() * 8;
          if (P && Math.hypot(P.x - r.x, P.z - r.z) < 24) {
            const lines = r.state === 'combat' ? ['在那边！', '压制他！', '别让他跑了！', '换弹，掩护我！'] : r.state === 'flee' ? ['撤！撤！', '我中弹了！'] : r.state === 'search' ? ['刚才有枪声…', '过去看看'] : ['这片归我们了', '盯紧点'];
            G.UI.dmgNum(r.x, 2.9, r.z, lines[(rand() * lines.length) | 0], 'bark');
          }
        }
      }
      updateBullets(dt);
    }

    function updateBullets(dt) {
      const P = S.player;
      for (let i = EB.length - 1; i >= 0; i--) {
        const b = EB[i];
        if (b.dead) { b.mesh.visible = false; pool.push(b.mesh); EB.splice(i, 1); continue; }
        let step = b.speed * dt, end = false;
        if (step >= b.left) { step = b.left; end = true; }
        let best = Infinity, hit = null;
        if (P && !S.over) { const t = W.segCircle(b.x, b.z, b.dx, b.dz, step, P.x, P.z, P.r + 0.06); if (t >= 0) { best = t; hit = 'player'; } }
        for (const z of S.zombies) { if (z.dead) continue; const t = W.segCircle(b.x, b.z, b.dx, b.dz, step, z.x, z.z, z.r + 0.05); if (t >= 0 && t < best) { best = t; hit = z; } }
        const wt = W.raycast(b.x, b.z, b.dx, b.dz, step);
        if (wt >= 0 && wt < best) {
          best = wt; hit = null; end = true;
          const hx = b.x + b.dx * wt, hz = b.z + b.dz * wt;
          for (let k = 0; k < 4; k++) part('spark', hx, b.y, hz, -b.dx * 3 + (rand() - 0.5) * 4, rand() * 3, -b.dz * 3 + (rand() - 0.5) * 4, 0.15, 0.035);
          impactLight(hx - b.dx * 0.3, b.y, hz - b.dz * 0.3, 4);
        }
        if (hit === 'player') { hitPlayerBy(b); end = true; }
        else if (hit) { damageZombie(hit, { x: b.x, z: b.z, y: b.y, dx: b.dx, dz: b.dz, dmg: b.dmg, crit: 0, knock: 0.4 }, best); hit.state = 'chase'; hit.aggro = b.src; end = true; }
        const adv = best === Infinity ? step : best;
        b.x += b.dx * adv; b.z += b.dz * adv; b.left -= adv; b.trav += adv;
        const tl = Math.min(1.6, Math.max(0.05, b.trav));
        b.mesh.position.set(b.x - b.dx * tl / 2, b.y, b.z - b.dz * tl / 2); b.mesh.scale.z = tl;
        if (end) b.dead = true;
      }
    }

    // ---- 刷新：小队出现在玩家视野外，守一个据点 ----
    let spawnT = 25;
    function squad(x, z, n) {
      const id = Math.random();
      for (let k = 0; k < n; k++) {
        const a = rand() * 6.28, rr = 1 + rand() * 2.5;
        const px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr;
        if (W.cellBlocked(px, pz) || W.isWater(px, pz, 1)) continue;
        spawn(px, pz, { squad: id });
      }
    }
    function director(dt, spawnPos) {
      spawnT -= dt; if (spawnT > 0) return;
      spawnT = 40 + rand() * 35;
      let alive = 0; for (const r of R) if (!r.dead) alive++;
      const cap = Math.min(9, 3 + S.day);
      if (alive >= cap) return;
      const p = spawnPos(); if (!p) return;
      squad(p.x, p.z, 2 + (rand() < 0.4 ? 1 : 0));
    }

    return { spawn, squad, update, damage, melee, hear, director, list: R };
  };
})(window.G);
