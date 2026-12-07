// ===================== 程序化 3D 模型：角色 / 丧尸 / 枪械 / 配件 / 场景道具 =====================
(function (G) {
  const T = THREE;
  const M = (G.Models = {});
  const P = (G.Props = {});

  // ---------- 材质 ----------
  const mcache = new Map();
  function mat(color, o) {
    const key = color + JSON.stringify(o || {});
    let m = mcache.get(key);
    if (!m) { m = new T.MeshStandardMaterial(Object.assign({ color, roughness: 0.8, metalness: 0.05, flatShading: false }, o)); mcache.set(key, m); }
    return m;
  }
  // 场景材质：高于角色头顶、遮挡玩家的部分会被“镂空”，保证俯视角始终看得见角色
  G.cutU = { uCut: { value: new T.Vector3(-9999, -9999, 1) }, uCutY: { value: 2.2 } };
  const wcache = new Map();
  // 场景材质。o 里除了 MeshStandardMaterial 参数外还可以有：
  //   surf: 'wood' | 'bark' | 'stone' | 'plaster' | 'fabric' | 'foliage'；rust: 0–1；
  //   sway:[幅度, 高度]、dry、tip:[r,g,b]（植被）；moss（岩石）。着色见 surface.js
  const SURF_KEYS = ['surf', 'rust', 'sway', 'dry', 'tip', 'moss'];
  function wmat(color, o) {
    const key = color + JSON.stringify(o || {});
    let m = wcache.get(key);
    if (!m) {
      const rest = Object.assign({}, o), so = {};
      for (const k of SURF_KEYS) if (k in rest) { so[k] = rest[k]; delete rest[k]; }
      m = new T.MeshStandardMaterial(Object.assign({ color, roughness: 0.88, metalness: 0.02, flatShading: false }, rest));
      G.Surf.patch(m, so); wcache.set(key, m);
    }
    return m;
  }
  // 常用表面预设
  const WOOD = { surf: 'wood' }, BARK = { surf: 'bark' }, STONE = { surf: 'stone' }, FABRIC = { surf: 'fabric' };
  M.mat = mat; M.wmat = wmat;

  // ---------- 几何辅助 ----------
  const geos = new Map();
  function gc(key, fn) { let x = geos.get(key); if (!x) { x = fn(); geos.set(key, x); } return x; }
  function mk(geo, m, p, x, y, z) {
    const me = new T.Mesh(geo, m);
    me.position.set(x || 0, y || 0, z || 0); me.castShadow = true; me.receiveShadow = true;
    if (p) p.add(me); return me;
  }
  // 倒角盒：每条棱切一道 45° 小斜面，法线在斜面上平滑过渡 → 棱边接住高光，整体像微缩模型 / 玩具。
  // 做法同 three 的 RoundedBoxGeometry（3×3 分段，把内圈顶点推到面上、外圈推到圆角上），每个盒子 108 个三角形。
  function roundedBox(w, h, d) {
    const r = Math.min(0.07, Math.min(w, h, d) * 0.2);
    if (r < 0.012) return new T.BoxGeometry(w, h, d);
    const g = new T.BoxGeometry(1, 1, 1, 3, 3, 3).toNonIndexed();
    const pa = g.attributes.position.array, na = g.attributes.normal.array;
    const bx = w / 2 - r, by = h / 2 - r, bz = d / 2 - r, hs = 0.5 / 3, n = new T.Vector3();
    for (let i = 0; i < pa.length; i += 3) {
      const x = pa[i], y = pa[i + 1], z = pa[i + 2];
      n.set(x - Math.sign(x) * hs, y - Math.sign(y) * hs, z - Math.sign(z) * hs).normalize();
      pa[i] = bx * Math.sign(x) + n.x * r; pa[i + 1] = by * Math.sign(y) + n.y * r; pa[i + 2] = bz * Math.sign(z) + n.z * r;
      na[i] = n.x; na[i + 1] = n.y; na[i + 2] = n.z;
    }
    g.deleteAttribute('uv'); g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
  function box(p, w, h, d, m, x, y, z) { return mk(gc('b' + w + ',' + h + ',' + d, () => roundedBox(w, h, d)), m, p, x, y, z); }
  function dome(p, r, m, x, y, z) { return mk(gc('d' + r, () => new T.SphereGeometry(r, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2)), m, p, x, y, z); }
  function cyl(p, rt, rb, h, seg, m, x, y, z) { return mk(gc('c' + rt + ',' + rb + ',' + h + ',' + seg, () => new T.CylinderGeometry(rt, rb, h, seg)), m, p, x, y, z); }
  function cylZ(p, r, len, seg, m, x, y, z) { const c = cyl(p, r, r, len, seg, m, x, y, z); c.rotation.x = Math.PI / 2; return c; }
  function cylX(p, r, len, seg, m, x, y, z) { const c = cyl(p, r, r, len, seg, m, x, y, z); c.rotation.z = Math.PI / 2; return c; }
  function sph(p, r, m, x, y, z, ws, hs) { return mk(gc('s' + r + ',' + (ws || 8) + ',' + (hs || 6), () => new T.SphereGeometry(r, ws || 8, hs || 6)), m, p, x, y, z); }
  // 圆润的灌木团：1 级细分 + 球面法线（软体积），区别于岩石的硬切面
  function blob(p, r, m, x, y, z) { return mk(gc('bl' + r, () => { const g = new T.IcosahedronGeometry(r, 1); const a = g.attributes.position, n = g.attributes.normal, v = new T.Vector3(); for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).normalize(); n.setXYZ(i, v.x, v.y, v.z); } return g; }), m, p, x, y, z); }
  function ico(p, r, m, x, y, z) { return mk(gc('i' + r, () => new T.IcosahedronGeometry(r, 0)), m, p, x, y, z); }
  function grp(p, x, y, z, ry) { const g = new T.Group(); g.position.set(x || 0, y || 0, z || 0); if (ry) g.rotation.y = ry; if (p) p.add(g); return g; }
  M.h = { box, cyl, cylZ, cylX, sph, ico, grp, dome };

  // ---------- forma 素材（GLB，由 js/assets.js 预加载）----------
  // 有 GLB 就用它的网格，没有（加载失败 / 地址带 ?procmodels）就走原来的程序模型。
  // GLB 里每个部件一个网格、一个材质名；材质按名字换成游戏自己的 mat / wmat。
  const glbParts = (name) => (G.Assets ? G.Assets.get(name) : null);
  const r2 = (v) => Math.round(v * 100) / 100;
  const hexOf = (c) => '#' + new T.Color().setRGB(c[0], c[1], c[2]).getHexString(); // GLB 颜色是线性的，转回 sRGB 十六进制
  function glbInto(parent, parts, matFor) {
    const by = {};
    for (const pt of parts) { const me = mk(pt.geo, matFor(pt.mat), parent); me.name = pt.name; by[pt.name] = me; }
    return by;
  }
  const glbMat = (mi) => mat(hexOf(mi.color), { metalness: r2(mi.metal), roughness: r2(mi.rough) });

  // =====================================================================
  //                              人形骨架
  // =====================================================================
  function humanoid(o) {
    const w = o.w || 1;
    const root = new T.Group(); root.rotation.order = 'YXZ';
    const body = grp(root);
    const legs = [];
    for (const s of [-1, 1]) {
      const leg = grp(body, s * 0.13 * w, 0.9, 0);
      box(leg, 0.19, 0.48, 0.21, o.pants, 0, -0.24, 0);
      box(leg, 0.17, 0.4, 0.19, o.pants, 0, -0.64, 0);
      box(leg, 0.2, 0.12, 0.3, o.boots, 0, -0.85, 0.04);
      legs.push(leg);
    }
    const torso = grp(body, 0, 0.9, 0); torso.rotation.order = 'YXZ';
    box(torso, 0.44 * w, 0.2, 0.25, o.pants, 0, 0.06, 0);
    box(torso, 0.52 * w, 0.52, 0.3, o.shirt, 0, 0.42, 0);
    const head = grp(torso, 0, 0.72, 0);
    box(head, 0.12, 0.1, 0.12, o.skin, 0, 0.04, 0);
    box(head, 0.28, 0.3, 0.28, o.skin, 0, 0.22, 0.01);
    const arms = [], fores = [];
    for (const s of [-1, 1]) {
      const arm = grp(torso, s * (0.27 * w + 0.07), 0.62, 0); arm.rotation.order = 'YXZ';
      box(arm, 0.14, 0.34, 0.15, o.sleeve || o.shirt, 0, -0.15, 0);
      const fore = grp(arm, 0, -0.32, 0);
      box(fore, 0.12, 0.28, 0.13, o.fore || o.skin, 0, -0.13, 0);
      box(fore, 0.12, 0.1, 0.12, o.hand || o.skin, 0, -0.3, 0);
      arms.push(arm); fores.push(fore);
    }
    return { root, body, legL: legs[0], legR: legs[1], torso, head, armL: arms[0], armR: arms[1], foreL: fores[0], foreR: fores[1] };
  }

  // ---------- 玩家：幸存者 ----------
  M.player = function () {
    const jacket = mat('#4d5434'), gloves = mat('#2b2620');
    const h = humanoid({ skin: mat('#c4946c'), shirt: jacket, sleeve: jacket, fore: jacket, hand: gloves, pants: mat('#3b3a31'), boots: mat('#241d16') });
    const vest = mat('#2d3127'), pouch = mat('#3c402f');
    box(h.torso, 0.56, 0.36, 0.34, vest, 0, 0.44, 0);
    box(h.torso, 0.12, 0.13, 0.07, pouch, -0.14, 0.34, 0.19);
    box(h.torso, 0.12, 0.13, 0.07, pouch, 0.14, 0.34, 0.19);
    box(h.torso, 0.06, 0.4, 0.36, mat('#7a2e24'), 0.2, 0.46, 0).rotation.z = 0.5; // 斜挎带
    // 头盔 / 头巾 / 护目镜
    const helm = mat('#4f6a3c', { roughness: 0.55 });
    dome(h.head, 0.215, helm, 0, 0.32, 0.005);
    cyl(h.head, 0.235, 0.235, 0.035, 14, helm, 0, 0.325, 0.005); // 帽檐
    h.head.scale.setScalar(1.42); h.head.position.y = 0.7;
    box(h.head, 0.3, 0.09, 0.06, mat('#6e2a20'), 0, 0.12, 0.14);
    box(h.head, 0.26, 0.06, 0.04, mat('#1a1c1e', { metalness: 0.5, roughness: 0.3 }), 0, 0.27, 0.15);
    // 背包
    const bp = grp(h.torso, 0, 0.42, -0.26);
    box(bp, 0.46, 0.52, 0.22, mat('#5b4a33'));
    box(bp, 0.36, 0.2, 0.07, mat('#4a3c29'), 0, -0.12, -0.13);
    const roll = cyl(bp, 0.09, 0.09, 0.5, 8, mat('#6d6b4c'), 0, 0.33, 0); roll.rotation.z = Math.PI / 2;
    h.backpack = bp;
    h.gunMount = grp(h.torso, 0.05, 0.47, 0.4);
    // 持枪姿态
    h.armR.rotation.set(-1.25, -0.28, 0); h.foreR.rotation.x = -0.35;
    h.armL.rotation.set(-1.32, 0.5, 0); h.foreL.rotation.x = -0.2;
    return h;
  };

  // ---------- 丧尸 ----------
  const ZSKIN = ['#7f8f68', '#8c9a73', '#6d7b5a', '#9a9a7a', '#7a8a72'];
  const ZSHIRT = ['#5a4a3a', '#3d4a5c', '#6b3b3b', '#4a4a42', '#706650', '#2f3a2f', '#7a7a70'];
  const ZPANTS = ['#3a3a40', '#4a4030', '#2d2d2d', '#50483a', '#2f3b4f'];
  const pick = (a) => a[(Math.random() * a.length) | 0];
  M.zombie = function (type) {
    const sk = type === 'brute' ? '#6f7a58' : type === 'runner' ? '#a0a283' : pick(ZSKIN);
    const skin = new T.MeshStandardMaterial({ color: sk, roughness: 0.9 });
    const shirt = new T.MeshStandardMaterial({ color: type === 'brute' ? '#3a3328' : pick(ZSHIRT), roughness: 0.95 });
    const pants = new T.MeshStandardMaterial({ color: pick(ZPANTS), roughness: 0.95 });
    const w = type === 'brute' ? 1.3 : type === 'runner' ? 0.85 : 1;
    const torn = Math.random() < 0.5;
    const h = humanoid({ skin, shirt, sleeve: shirt, fore: torn ? skin : shirt, hand: skin, pants, boots: mat('#2a2520'), w });
    const blood = mat('#4a0b0b', { roughness: 0.6 });
    box(h.torso, 0.22, 0.2, 0.02, blood, 0.08 * (Math.random() < 0.5 ? 1 : -1), 0.38 + Math.random() * 0.15, 0.155);
    box(h.torso, 0.15, 0.25, 0.02, blood, -0.1, 0.45, -0.155);
    box(h.head, 0.07, 0.045, 0.02, mat('#f2e46a', { emissive: '#e0c840', emissiveIntensity: 2 }), -0.07, 0.25, 0.155);
    box(h.head, 0.07, 0.045, 0.02, mat('#f2e46a', { emissive: '#e0c840', emissiveIntensity: 2 }), 0.07, 0.25, 0.155);
    box(h.head, 0.18, 0.07, 0.03, mat('#2a0e0e'), 0, 0.12, 0.15);
    if (Math.random() < 0.6) box(h.head, 0.29, 0.07, 0.29, mat(pick(['#2a2420', '#4a3a2a', '#777'])), 0, 0.39, 0);
    if (type === 'brute') {
      box(h.torso, 0.62, 0.36, 0.42, shirt, 0, 0.3, 0.04);
      box(h.torso, 0.7, 0.16, 0.36, skin, 0, 0.66, 0);
      h.armL.scale.set(1.5, 1.15, 1.5); h.armR.scale.set(1.5, 1.15, 1.5);
    }
    h.root.scale.setScalar(G.ZTYPES[type].scale);
    h.head.rotation.z = (Math.random() - 0.5) * 0.5;
    h.head.scale.setScalar(1.28);
    h.mats = [skin, shirt, pants];
    return h;
  };

  // ---------- 掠夺者：会开枪的人类敌人 ----------
  // 识别特征：黑色头套 + 红臂章 + 深色夹克；有护甲时穿背心，有头盔时戴圆盔
  M.raider = function (gun, armorLvl, helm) {
    const coat = new T.MeshStandardMaterial({ color: pick(['#5a2e2a', '#3c3f46', '#4a3a2c', '#2f3b33']), roughness: 0.85 });
    const pants = new T.MeshStandardMaterial({ color: pick(['#2e3035', '#3a3428', '#262a2e']), roughness: 0.9 });
    const dark = mat('#1b1c1f'), red = mat('#b8302a', { emissive: '#5a0a08', emissiveIntensity: 0.6 });
    const h = humanoid({ skin: mat('#c49a72'), shirt: coat, sleeve: coat, fore: coat, hand: dark, pants, boots: mat('#1d1a17') });
    box(h.head, 0.3, 0.27, 0.3, dark, 0, 0.23, 0.005);             // 头套
    box(h.head, 0.22, 0.05, 0.02, mat('#c49a72'), 0, 0.27, 0.156); // 眼部开口
    box(h.armL, 0.16, 0.08, 0.17, red, 0, -0.08, 0);                // 红臂章
    box(h.armR, 0.16, 0.08, 0.17, red, 0, -0.08, 0);
    if (armorLvl) {
      box(h.torso, 0.56, 0.38, 0.34, mat(armorLvl >= 2 ? '#3d4a3a' : '#55544a'), 0, 0.44, 0);
      box(h.torso, 0.14, 0.12, 0.06, mat('#2a2d28'), -0.13, 0.36, 0.19); box(h.torso, 0.14, 0.12, 0.06, mat('#2a2d28'), 0.13, 0.36, 0.19);
    }
    if (helm) { dome(h.head, 0.2, mat('#3a3f36', { roughness: 0.5 }), 0, 0.33, 0); cyl(h.head, 0.22, 0.22, 0.03, 14, mat('#3a3f36', { roughness: 0.5 }), 0, 0.335, 0); }
    h.head.scale.setScalar(1.42); h.head.position.y = 0.7;
    h.gunMount = grp(h.torso, 0.06, 0.47, 0.4);
    const g = M.buildGun(gun, {}); g.group.scale.setScalar(1.6); h.gunMount.add(g.group);
    if (gun === 'pistol') { h.gunMount.position.set(0, 0.55, 0.58); h.pose = [-1.48, -0.32, -0.05, -1.48, 0.42, -0.05]; }
    else h.pose = [-1.2, -0.22, -0.5, -1.36, 0.55, -0.15];
    h.mats = [coat, pants];
    return h;
  };

  // =====================================================================
  //                                枪械
  // =====================================================================
  const GM = {
    blk: mat('#1e1f22', { roughness: 0.6, metalness: 0.4 }),
    mtl: mat('#3d4148', { roughness: 0.35, metalness: 0.75 }),
    dk: mat('#2a2c30', { roughness: 0.5, metalness: 0.55 }),
    olv: mat('#4b513b', { roughness: 0.75 }),
    wood: mat('#7a4a26', { roughness: 0.7 }),
    wood2: mat('#55331a', { roughness: 0.8 }),
    red: mat('#ff2a2a', { emissive: '#ff2020', emissiveIntensity: 3 }),
    glass: mat('#5fd3ff', { emissive: '#2aa8ff', emissiveIntensity: 1.2, metalness: 0.2, roughness: 0.1 }),
    orange: mat('#e07a1f'),
    shell: mat('#b8322a'),
    brass: mat('#c9a03e', { metalness: 0.8, roughness: 0.3 }),
  };
  // 各枪的挂点（GLB 和程序模型共用；GLB 按同样的原点和尺寸建模）
  const GUN_MOUNTS = {
    pistol: { muzzle: [0, 0.083, 0.19], optic: [0, 0.107, 0.04], mag: [0, -0.11, -0.03], under: [0, 0.005, 0.12] },
    rifle: { muzzle: [0, 0.065, 0.7], optic: [0, 0.118, 0.1], mag: [0, -0.02, 0.14], under: [0, 0.027, 0.38] },
    shotgun: { muzzle: [0, 0.088, 0.72], optic: [0, 0.103, 0.06], mag: [0, 0.015, 0.1], under: [0, 0.018, 0.36] },
  };
  // GLB 材质名 → 枪械材质
  const GUN_MAT = { gun_polymer: GM.blk, gun_metal: GM.mtl, gun_dark: GM.dk, gun_olive: GM.olv, wood: GM.wood, shell_red: GM.shell, brass: GM.brass };
  M.gun = function (wid) {
    const root = new T.Group(); let defMag = null; let m;
    const parts = glbParts(wid);
    if (parts) {
      // forma 模型：部件 mag 就是默认弹匣（装扩容 / 快拔弹匣时隐藏）
      const by = glbInto(root, parts, (mi) => GUN_MAT[mi.name] || glbMat(mi));
      defMag = by.mag || null; m = GUN_MOUNTS[wid];
    } else if (wid === 'pistol') {
      box(root, 0.05, 0.05, 0.2, GM.blk, 0, 0.035, 0.06);
      box(root, 0.056, 0.048, 0.23, GM.mtl, 0, 0.083, 0.065);
      box(root, 0.058, 0.012, 0.05, GM.dk, 0, 0.11, -0.02);
      box(root, 0.046, 0.14, 0.07, GM.blk, 0, -0.045, -0.015).rotation.x = 0.22;
      box(root, 0.012, 0.035, 0.055, GM.blk, 0, -0.005, 0.045);
      cylZ(root, 0.011, 0.02, 6, GM.dk, 0, 0.083, 0.185);
      defMag = box(root, 0.05, 0.02, 0.075, GM.dk, 0, -0.118, -0.033);
      m = GUN_MOUNTS.pistol;
    } else if (wid === 'rifle') {
      box(root, 0.06, 0.09, 0.34, GM.blk, 0, 0.06, 0.05);
      box(root, 0.066, 0.075, 0.3, GM.olv, 0, 0.065, 0.36);
      box(root, 0.03, 0.014, 0.52, GM.dk, 0, 0.11, 0.2);
      cylZ(root, 0.013, 0.2, 6, GM.mtl, 0, 0.065, 0.6);
      box(root, 0.012, 0.05, 0.02, GM.blk, 0, 0.12, 0.47);
      box(root, 0.045, 0.06, 0.22, GM.olv, 0, 0.045, -0.2);
      box(root, 0.05, 0.13, 0.06, GM.olv, 0, 0.02, -0.31);
      box(root, 0.04, 0.11, 0.05, GM.blk, 0, -0.04, -0.01).rotation.x = 0.35;
      box(root, 0.01, 0.03, 0.05, GM.dk, 0, 0.01, 0.05);
      defMag = grp(root, 0, -0.02, 0.14);
      box(defMag, 0.045, 0.16, 0.07, GM.dk, 0, -0.07, 0.01).rotation.x = -0.18;
      m = GUN_MOUNTS.rifle;
    } else {
      box(root, 0.064, 0.085, 0.26, GM.blk, 0, 0.06, 0.04);
      cylZ(root, 0.018, 0.56, 8, GM.mtl, 0, 0.088, 0.44);
      cylZ(root, 0.015, 0.44, 8, GM.dk, 0, 0.05, 0.38);
      box(root, 0.07, 0.06, 0.17, GM.wood, 0, 0.048, 0.36);
      box(root, 0.054, 0.1, 0.26, GM.wood, 0, 0.035, -0.22);
      box(root, 0.058, 0.13, 0.05, GM.wood2, 0, 0.02, -0.36);
      box(root, 0.044, 0.1, 0.05, GM.wood, 0, -0.035, -0.04).rotation.x = 0.4;
      for (let i = 0; i < 4; i++) box(root, 0.012, 0.024, 0.024, GM.shell, -0.037, 0.06, -0.03 + i * 0.03);
      m = GUN_MOUNTS.shotgun;
    }
    const mounts = {};
    for (const k in m) mounts[k] = grp(root, m[k][0], m[k][1], m[k][2]);
    if (wid === 'pistol') mounts.mag.rotation.x = 0.22;
    return { group: root, mounts, defMag };
  };

  // ---------- 配件模型 ----------
  M.attachment = function (aid, wid) {
    const a = new T.Group(); let len = 0, m;
    switch (aid) {
      case 'att_suppressor':
        cylZ(a, 0.027, 0.2, 10, GM.blk, 0, 0, 0.1); cylZ(a, 0.029, 0.02, 10, GM.dk, 0, 0, 0.01); cylZ(a, 0.029, 0.015, 10, GM.dk, 0, 0, 0.19); len = 0.2; break;
      case 'att_comp':
        cylZ(a, 0.022, 0.075, 8, GM.mtl, 0, 0, 0.037);
        box(a, 0.05, 0.008, 0.012, GM.blk, 0, 0, 0.03); box(a, 0.05, 0.008, 0.012, GM.blk, 0, 0, 0.055); len = 0.075; break;
      case 'att_choke':
        cylZ(a, 0.027, 0.06, 10, GM.mtl, 0, 0, 0.03); cylZ(a, 0.031, 0.015, 10, GM.orange, 0, 0, 0.058); len = 0.066; break;
      case 'att_reddot':
        box(a, 0.032, 0.012, 0.05, GM.dk, 0, 0.006, 0);
        box(a, 0.04, 0.046, 0.032, GM.blk, 0, 0.034, 0.004);
        box(a, 0.026, 0.026, 0.006, GM.red, 0, 0.036, 0.022); break;
      case 'att_holo':
        box(a, 0.036, 0.014, 0.075, GM.dk, 0, 0.007, 0);
        box(a, 0.008, 0.052, 0.05, GM.blk, -0.023, 0.04, 0.012); box(a, 0.008, 0.052, 0.05, GM.blk, 0.023, 0.04, 0.012);
        box(a, 0.054, 0.009, 0.05, GM.blk, 0, 0.066, 0.012);
        box(a, 0.038, 0.044, 0.004, GM.glass, 0, 0.04, 0.03); break;
      case 'att_scope':
        box(a, 0.03, 0.03, 0.02, GM.dk, 0, 0.015, -0.05); box(a, 0.03, 0.03, 0.02, GM.dk, 0, 0.015, 0.05);
        cylZ(a, 0.022, 0.22, 10, GM.blk, 0, 0.048, 0);
        cylZ(a, 0.032, 0.06, 10, GM.blk, 0, 0.048, 0.13); cylZ(a, 0.028, 0.045, 10, GM.blk, 0, 0.048, -0.12);
        cylZ(a, 0.028, 0.004, 10, GM.glass, 0, 0.048, 0.162);
        cyl(a, 0.013, 0.013, 0.025, 8, GM.dk, 0, 0.078, 0); break;
      case 'att_extmag':
        if (wid === 'pistol') box(a, 0.044, 0.1, 0.064, GM.dk, 0, -0.04, 0);
        else if (wid === 'rifle') box(a, 0.046, 0.27, 0.072, GM.dk, 0, -0.12, 0.025).rotation.x = -0.24;
        else box(a, 0.05, 0.17, 0.08, GM.dk, 0, -0.085, 0);
        break;
      case 'att_quickmag':
        if (wid === 'pistol') { box(a, 0.05, 0.03, 0.075, GM.dk, 0, -0.012, 0); box(a, 0.03, 0.025, 0.02, GM.orange, 0, -0.04, -0.02); }
        else if (wid === 'rifle') { box(a, 0.045, 0.16, 0.07, GM.dk, 0, -0.07, 0.01).rotation.x = -0.18; box(a, 0.035, 0.03, 0.02, GM.orange, 0, -0.16, 0.035); }
        else { box(a, 0.05, 0.1, 0.08, GM.dk, 0, -0.05, 0); box(a, 0.035, 0.03, 0.02, GM.orange, 0, -0.11, 0.03); }
        break;
      case 'att_drum':
        box(a, 0.04, 0.05, 0.05, GM.dk, 0, -0.02, 0);
        cylX(a, 0.085, 0.075, 14, GM.dk, 0, -0.1, 0.02); cylX(a, 0.03, 0.08, 8, GM.mtl, 0, -0.1, 0.02); break;
      case 'att_grip':
        box(a, 0.034, 0.012, 0.06, GM.dk, 0, -0.006, 0);
        box(a, 0.032, 0.11, 0.042, GM.blk, 0, -0.065, 0).rotation.x = 0.1; break;
      case 'att_laser':
        box(a, 0.03, 0.012, 0.05, GM.dk, 0, -0.006, 0);
        box(a, 0.034, 0.032, 0.08, GM.blk, 0, -0.03, 0.005);
        box(a, 0.014, 0.014, 0.006, GM.red, 0, -0.03, 0.047); break;
    }
    a.userData.len = len;
    return a;
  };

  M.buildGun = function (wid, attach) {
    const r = M.gun(wid);
    r.muzzleLen = 0;
    for (const slot in attach) {
      const id = attach[slot]; if (!id) continue;
      const a = M.attachment(id, wid);
      r.mounts[slot].add(a);
      if (slot === 'muzzle') r.muzzleLen = a.userData.len;
      if (slot === 'mag' && r.defMag) r.defMag.visible = false;
    }
    return r;
  };

  // =====================================================================
  //                         掉落物 / 箱子 / 作物
  // =====================================================================
  const ringGeo = new T.RingGeometry(0.34, 0.5, 28); ringGeo.rotateX(-Math.PI / 2);
  M.pickup = function (id) {
    const it = G.ITEMS[id]; const g = new T.Group(); const inner = grp(g); const c = it.cat;
    if (c === 'ammo') {
      box(inner, 0.38, 0.22, 0.26, mat(id === 'ammo_12g_slug' ? '#2f5a8a' : id === 'ammo_12g' ? '#8a2a22' : /_ap$/.test(id) ? '#26282b' : '#3f4a2c'), 0, 0.11, 0);
      box(inner, 0.39, 0.05, 0.27, GM.brass, 0, 0.2, 0);
    } else if (c === 'med') {
      box(inner, 0.36, 0.24, 0.28, mat('#e6e6e6'), 0, 0.12, 0);
      box(inner, 0.2, 0.02, 0.06, mat('#c62828'), 0, 0.245, 0); box(inner, 0.06, 0.02, 0.2, mat('#c62828'), 0, 0.245, 0);
    } else if (c === 'food') {
      if (id === 'water') { cyl(inner, 0.09, 0.09, 0.34, 8, mat('#79b8e8', { transparent: true, opacity: 0.85 }), 0, 0.17, 0); cyl(inner, 0.04, 0.04, 0.06, 6, mat('#2f6fb0'), 0, 0.37, 0); }
      else if (id === 'pumpkin') { const s = sph(inner, 0.22, mat('#d9731f'), 0, 0.16, 0); s.scale.y = 0.72; }
      else if (id === 'veg') ico(inner, 0.2, mat('#7fae3e'), 0, 0.18, 0);
      else { cyl(inner, 0.13, 0.13, 0.24, 10, mat('#9aa0a6', { metalness: 0.6, roughness: 0.4 }), 0, 0.12, 0); cyl(inner, 0.135, 0.135, 0.12, 10, mat('#b5462e'), 0, 0.12, 0); }
    } else if (c === 'gear') {
      const gm = mat(it.color, { roughness: 0.55 });
      if (it.slot === 'helm') { dome(inner, 0.2, gm, 0, 0.06, 0); cyl(inner, 0.22, 0.22, 0.03, 14, gm, 0, 0.065, 0); }
      else { box(inner, 0.46, 0.12, 0.38, gm, 0, 0.06, 0); box(inner, 0.14, 0.05, 0.1, mat('#2a2d28'), -0.1, 0.13, 0.08); box(inner, 0.14, 0.05, 0.1, mat('#2a2d28'), 0.1, 0.13, 0.08); }
    } else if (c === 'mat') {
      if (id === 'parts') { cyl(inner, 0.17, 0.17, 0.08, 8, GM.mtl, 0, 0.1, 0); cyl(inner, 0.07, 0.07, 0.1, 6, GM.blk, 0, 0.1, 0); }
      else { ico(inner, 0.17, mat('#7d8288', { metalness: 0.6, roughness: 0.5 }), 0, 0.15, 0); box(inner, 0.3, 0.04, 0.1, mat('#6b4a32'), 0.05, 0.1, 0.05).rotation.y = 0.6; }
    } else {
      box(inner, 0.34, 0.2, 0.26, mat('#26282b', { metalness: 0.4, roughness: 0.5 }), 0, 0.1, 0);
      box(inner, 0.35, 0.04, 0.27, mat(G.RAR[it.rarity], { emissive: G.RAR[it.rarity], emissiveIntensity: 1.2 }), 0, 0.15, 0);
    }
    const ring = new T.Mesh(ringGeo, new T.MeshBasicMaterial({ color: G.RAR[it.rarity || 0], transparent: true, opacity: 0.65, depthWrite: false }));
    ring.position.y = 0.04; g.add(ring);
    g.userData.inner = inner;
    return g;
  };

  M.crate = function (rare) {
    const parts = glbParts(rare ? 'crate_rare' : 'crate');
    if (parts) {
      // forma 模型：部件 lid 挂到铰链（后上沿 0, 0.6, -0.38）上，开箱时转动铰链
      const g = new T.Group(), lid = grp(g, 0, 0.6, -0.38);
      const by = glbInto(g, parts, glbMat);
      lid.add(by.lid); by.lid.position.set(0, -0.6, 0.38);
      g.userData.lid = lid; g.userData.marker = crateMarker(g, rare);
      return g;
    }
    const g = new T.Group();
    const body = rare ? mat('#45512f') : mat('#7a5a34');
    const band = rare ? mat('#2a3020') : mat('#4a4f55', { metalness: 0.6, roughness: 0.4 });
    box(g, 1.1, 0.6, 0.76, body, 0, 0.3, 0);
    box(g, 1.13, 0.08, 0.79, band, 0, 0.12, 0); box(g, 1.13, 0.08, 0.79, band, 0, 0.48, 0);
    if (rare) { box(g, 0.34, 0.14, 0.01, mat('#c8c090'), 0, 0.3, 0.385); box(g, 0.08, 0.14, 0.01, mat('#c8c090'), 0.3, 0.3, 0.385); }
    else { box(g, 0.08, 0.6, 0.79, mat('#5e4426'), -0.38, 0.3, 0); box(g, 0.08, 0.6, 0.79, mat('#5e4426'), 0.38, 0.3, 0); }
    const lid = grp(g, 0, 0.6, -0.38);
    box(lid, 1.14, 0.1, 0.78, body, 0, 0.05, 0.39);
    g.userData.lid = lid; g.userData.marker = crateMarker(g, rare);
    return g;
  };
  // 箱子上方悬浮的提示标记
  function crateMarker(g, rare) {
    const marker = new T.Mesh(gc('oct', () => new T.OctahedronGeometry(0.16, 0)),
      new T.MeshBasicMaterial({ color: new T.Color(rare ? '#7fd0ff' : '#ffc04a').multiplyScalar(2.2) }));
    marker.position.y = 1.4; g.add(marker);
    return marker;
  }

  M.crop = function (kind) {
    const g = new T.Group();
    if (kind === 'pumpkin') {
      const s = sph(g, 0.3, mat('#d9731f'), 0, 0.2, 0, 10, 7); s.scale.y = 0.72;
      cyl(g, 0.03, 0.04, 0.12, 5, mat('#5b7a2a'), 0, 0.42, 0);
      box(g, 0.3, 0.02, 0.2, mat('#4d7a2a'), 0.2, 0.05, 0.1).rotation.y = 0.8;
    } else if (kind === 'cabbage') {
      ico(g, 0.22, mat('#8dbb4a'), 0, 0.2, 0);
      for (let i = 0; i < 4; i++) { const l = box(g, 0.24, 0.03, 0.16, mat('#5d8a25'), Math.cos(i * 1.57) * 0.2, 0.08, Math.sin(i * 1.57) * 0.2); l.rotation.y = -i * 1.57; l.rotation.z = 0.4; }
    } else {
      box(g, 0.04, 0.9, 0.04, mat('#6b5236'), 0, 0.45, 0);
      ico(g, 0.2, mat('#4d7a2a'), 0, 0.5, 0);
      for (let i = 0; i < 3; i++) sph(g, 0.08, mat('#d83b2b'), Math.cos(i * 2.1) * 0.15, 0.35 + i * 0.12, Math.sin(i * 2.1) * 0.15, 6, 5);
    }
    return g;
  };

  // =====================================================================
  //                              场景道具（静态）
  // =====================================================================
  // 风格化松树（参考图 3）：一层层“裙边”树冠，每层底缘是一圈下垂的叶瓣。
  // 法线不用几何面法线，而是从树冠中心向外的“球面法线”——整层像一团软软的体积，顶面亮、底面暗。
  function scallopTier(r, h) {
    const n = 9, pos = [], nor = [], c = new T.Vector3(0, -h * 0.55, 0), t = new T.Vector3();
    const rim = [];
    for (let i = 0; i < n * 2; i++) {
      const a = (i / (n * 2)) * Math.PI * 2, tip = i % 2 === 0;
      const rr = tip ? r : r * 0.8, y = tip ? -h * 0.16 : h * 0.06;
      rim.push(new T.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr));
    }
    const apex = new T.Vector3(0, h, 0), under = new T.Vector3(0, h * 0.18, 0);
    const push = (v) => { pos.push(v.x, v.y, v.z); t.copy(v).sub(c).normalize(); nor.push(t.x, t.y, t.z); };
    for (let i = 0; i < rim.length; i++) {
      const a = rim[i], b = rim[(i + 1) % rim.length];
      push(apex); push(b); push(a);           // 外侧
      push(under); push(a); push(b);          // 底面（略向上凹）
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
  const PINE_TIERS = [[1.15, 1.8, 1.5], [1.95, 1.5, 1.45], [2.7, 1.18, 1.35], [3.4, 0.86, 1.2], [4.0, 0.52, 1.05]];
  P.pine = (p, x, z, s, rnd) => {
    const g = grp(p, x, 0, z, rnd() * 6.28); g.scale.set(s, s * (0.9 + rnd() * 0.25), s);
    cyl(g, 0.12, 0.19, 1.4, 6, wmat('#5a3e2a', BARK), 0, 0.7, 0);
    const gm = wmat(['#4a6a2a', '#53722e', '#456428', '#5a7832', '#4d6c2b'][(rnd() * 5) | 0], { surf: 'foliage', sway: [0.08, 5.2], dry: 0.3, tip: [1.2, 1.18, 0.8] });
    PINE_TIERS.forEach(([y, r, h], i) => {
      const tier = mk(gc('pt' + i, () => scallopTier(r, h)), gm, g, 0, y, 0);
      tier.rotation.y = rnd() * 6.28;
    });
  };
  P.deadTree = (p, x, z, s, rnd) => {
    const g = grp(p, x, 0, z, rnd() * 6.28); g.scale.setScalar(s);
    const m = wmat('#4f463c', BARK);
    cyl(g, 0.12, 0.22, 3.2, 5, m, 0, 1.6, 0).rotation.z = (rnd() - 0.5) * 0.2;
    for (let i = 0; i < 3; i++) {
      const b = cyl(g, 0.04, 0.08, 1.3, 4, m, 0, 1.6 + i * 0.6, 0);
      b.rotation.z = (i % 2 ? 1 : -1) * (0.7 + rnd() * 0.4); b.rotation.y = rnd() * 6; b.position.x = (i % 2 ? -0.4 : 0.4);
    }
  };
  P.rock = (p, x, z, s, rnd) => {
    const r = ico(p, 0.7, wmat(['#6d6a63', '#5e5c57', '#7a776e'][(rnd() * 3) | 0], STONE), x, 0.25 * s, z);
    r.scale.set(s * (0.8 + rnd() * 0.6), s * (0.5 + rnd() * 0.4), s * (0.8 + rnd() * 0.6)); r.rotation.set(rnd(), rnd() * 6, rnd());
  };
  P.bush = (p, x, z, s, rnd) => {
    const m = wmat(['#4a6230', '#557036', '#42592c'][(rnd() * 3) | 0], { surf: 'foliage', sway: [0.045, 0.9], dry: 0.7 });
    for (let i = 0; i < 3; i++) { const b = blob(p, 0.45 * s, m, x + (rnd() - 0.5) * s, 0.3 * s, z + (rnd() - 0.5) * s); b.scale.y = 0.75; b.rotation.y = rnd() * 6; }
  };
  P.grass = (p, x, z, rnd) => {
    const m = wmat(['#56623a', '#626c42', '#4b5733', '#6c6e45'][(rnd() * 4) | 0], { surf: 'foliage', sway: [0.09, 0.45], tip: [1.55, 1.35, 0.75] });
    for (let i = 0; i < 3; i++) {
      const b = cyl(p, 0, 0.05, 0.45, 3, m, x + (rnd() - 0.5) * 0.3, 0.2, z + (rnd() - 0.5) * 0.3);
      b.rotation.set((rnd() - 0.5) * 0.6, rnd() * 6, (rnd() - 0.5) * 0.6); b.castShadow = false;
    }
  };
  P.fence = (p, x1, z1, x2, z2, rnd) => {
    const dx = x2 - x1, dz = z2 - z1, L = Math.hypot(dx, dz);
    const g = grp(p, x1, 0, z1, Math.atan2(dx, dz));
    const wood = wmat('#6b5236', WOOD), wood2 = wmat('#5a4430', WOOD);
    const n = Math.max(1, Math.round(L / 2.2));
    for (let i = 0; i <= n; i++) box(g, 0.16, 1.55, 0.16, wood2, 0, 0.77, i * L / n).rotation.z = (rnd() - 0.5) * 0.1;
    for (const y of [0.45, 1.05]) box(g, 0.07, 0.17, L, wood, 0.07, y + (rnd() - 0.5) * 0.06, L / 2);
    for (let i = 0; i < L / 0.5; i++) if (rnd() < 0.35) box(g, 0.05, 1.1 + rnd() * 0.3, 0.12, wood, -0.05, 0.6, i * 0.5);
  };
  P.metalWall = (p, x1, z1, x2, z2, rnd) => {
    const dx = x2 - x1, dz = z2 - z1, L = Math.hypot(dx, dz);
    const g = grp(p, x1, 0, z1, Math.atan2(dx, dz));
    const cols = ['#6a6e70', '#7a6a5a', '#5e6466', '#8a5a3a', '#6e7468'];
    const n = Math.ceil(L / 1.2);
    for (let i = 0; i < n; i++) {
      const h = 2.2 + rnd() * 0.5;
      box(g, 0.08, h, 1.22, wmat(cols[(rnd() * cols.length) | 0], { metalness: 0.4, roughness: 0.6, rust: 0.6 }), 0, h / 2, i * L / n + 0.6).rotation.x = (rnd() - 0.5) * 0.05;
    }
    for (let i = 0; i <= n; i += 2) box(g, 0.14, 2.9, 0.14, wmat('#3a3a3a', { metalness: 0.4, rust: 0.5 }), -0.1, 1.45, i * L / n);
  };
  P.sandbags = (p, x, z, rot, len, rnd) => {
    const g = grp(p, x, 0, z, rot); const m = wmat('#8a7a58', FABRIC), m2 = wmat('#7a6c4c', FABRIC);
    for (let row = 0; row < 3; row++) {
      const off = row % 2 ? 0.3 : 0;
      for (let i = 0; i * 0.6 + off < len; i++) {
        const b = box(g, 0.36, 0.24, 0.58, rnd() < 0.5 ? m : m2, 0, 0.12 + row * 0.23, i * 0.6 + off + 0.3);
        b.rotation.y = (rnd() - 0.5) * 0.15;
      }
    }
  };
  P.cropBed = (p, x, z, w, d, kind, rnd) => {
    const g = grp(p, x, 0, z);
    const wood = wmat('#6b5236', WOOD);
    box(g, w, 0.4, 0.12, wood, 0, 0.2, -d / 2); box(g, w, 0.4, 0.12, wood, 0, 0.2, d / 2);
    box(g, 0.12, 0.4, d, wood, -w / 2, 0.2, 0); box(g, 0.12, 0.4, d, wood, w / 2, 0.2, 0);
    box(g, w - 0.12, 0.34, d - 0.12, wmat('#3e2f20'), 0, 0.17, 0);
    for (let i = 0; i < 3; i++) box(g, w - 0.4, 0.06, 0.25, wmat('#4d3a26', WOOD), 0, 0.36, -d / 3 + i * d / 3).castShadow = false;
    const leaf = wmat(kind === 'tomato' ? '#3f6a26' : '#4d7a2a', { surf: 'foliage', sway: [0.03, 0.5], dry: 0 });
    for (let i = 0; i < 10; i++) {
      const l = box(g, 0.3, 0.03, 0.18, leaf, (rnd() - 0.5) * (w - 0.6), 0.4, (rnd() - 0.5) * (d - 0.6));
      l.rotation.set(0, rnd() * 6, (rnd() - 0.5) * 0.5);
    }
  };
  P.furnace = (p, x, z, rot) => {
    const g = grp(p, x, 0, z, rot);
    const st = wmat('#6a6560', { surf: 'stone', moss: 0 }), st2 = wmat('#57524d', { surf: 'stone', moss: 0 });
    box(g, 1.7, 1.2, 1.4, st, 0, 0.6, 0);
    box(g, 1.8, 0.15, 1.5, st2, 0, 1.27, 0);
    box(g, 1.4, 0.5, 1.2, st, 0, 1.6, 0);
    box(g, 0.7, 0.5, 0.05, wmat('#ff7a20', { emissive: '#ff5a10', emissiveIntensity: 2.5 }), 0, 0.55, 0.69);
    box(g, 0.9, 0.08, 0.1, wmat('#2a2a2a', { metalness: 0.6 }), 0, 0.85, 0.72);
    cyl(g, 0.22, 0.26, 2.2, 8, wmat('#3a3634', { metalness: 0.5 }), 0.3, 2.9, -0.2);
    for (let i = 0; i < 6; i++) box(g, 0.4, 0.12, 0.4, st2, -1.2 + (i % 2) * 0.1, 0.06 + i * 0.13, 0.4 - (i % 3) * 0.3).rotation.y = i;
  };
  P.workbench = (p, x, z, rot) => {
    const g = grp(p, x, 0, z, rot);
    const w = wmat('#7a5a3a', WOOD), w2 = wmat('#5a4028', WOOD), mt = wmat('#4a4e54', { metalness: 0.6, roughness: 0.4 });
    box(g, 2.6, 0.12, 1.1, w, 0, 0.95, 0);
    for (const sx of [-1.2, 1.2]) for (const sz of [-0.45, 0.45]) box(g, 0.12, 0.95, 0.12, w2, sx, 0.47, sz);
    box(g, 2.4, 0.06, 0.9, w2, 0, 0.3, 0);
    box(g, 2.6, 1.4, 0.08, w2, 0, 1.7, -0.55);
    box(g, 0.3, 0.25, 0.3, mt, -0.9, 1.13, 0.2);
    box(g, 0.5, 0.08, 0.12, mt, -0.9, 1.3, 0.2);
    box(g, 0.6, 0.06, 0.18, wmat('#2a2c30', { metalness: 0.5 }), 0.3, 1.04, 0.1).rotation.y = 0.3;
    box(g, 0.35, 0.18, 0.25, wmat('#b8321e'), 0.9, 1.1, 0);
    for (let i = 0; i < 5; i++) box(g, 0.05, 0.4, 0.04, mt, -0.9 + i * 0.4, 1.9, -0.5);
    box(g, 0.8, 0.05, 0.05, wmat('#2a2c30'), 0.6, 1.55, -0.49);
    box(g, 0.6, 0.25, 0.06, wmat('#1e1f22'), -0.4, 1.4, -0.49);
  };
  P.tent = (p, x, z, rot, color) => {
    const g = grp(p, x, 0, z, rot);
    const t = cyl(g, 1.3, 1.3, 3.2, 3, wmat(color, FABRIC), 0, 0.65, 0); t.rotation.set(-Math.PI / 2, 0, 0);
    box(g, 0.06, 0.06, 3.4, wmat('#3a3a3a'), 0, 1.95, 0);
    box(g, 0.9, 0.9, 0.02, wmat('#1a1a16'), 0, 0.45, 1.59);
  };
  P.waterTower = (p, x, z) => {
    const g = grp(p, x, 0, z);
    const lg = wmat('#5a4a3a', WOOD);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const l = box(g, 0.2, 4.2, 0.2, lg, sx * 1.1, 2.1, sz * 1.1); l.rotation.z = -sx * 0.06; l.rotation.x = sz * 0.06; }
    box(g, 2.6, 0.14, 2.6, wmat('#6b5236', WOOD), 0, 4.2, 0);
    cyl(g, 1.35, 1.35, 2.2, 12, wmat('#3e5a6a', { metalness: 0.4, roughness: 0.6, rust: 0.5 }), 0, 5.4, 0);
    cyl(g, 0.0, 1.45, 0.7, 12, wmat('#2e4450', { metalness: 0.4 }), 0, 6.85, 0);
    cyl(g, 0.08, 0.08, 4.2, 5, wmat('#2a2a2a'), 1.25, 2.1, 0.6);
    cyl(g, 0.45, 0.45, 0.9, 10, wmat('#2f4f7a', { metalness: 0.3, rust: 0.4 }), 1.6, 0.45, 1.4);
  };
  P.barrel = (p, x, z, color, tilt, rust) => {
    const g = grp(p, x, 0, z);
    const m = wmat(color, { metalness: 0.3, roughness: 0.7, rust: rust === undefined ? 0.45 : rust });
    const b = cyl(g, 0.34, 0.34, 0.95, 10, m, 0, 0.475, 0);
    cyl(g, 0.355, 0.355, 0.05, 10, wmat('#2a2a2a'), 0, 0.3, 0); cyl(g, 0.355, 0.355, 0.05, 10, wmat('#2a2a2a'), 0, 0.68, 0);
    if (tilt) { g.rotation.z = Math.PI / 2; g.position.y = 0.34; }
    return b;
  };
  P.generator = (p, x, z, rot) => {
    const g = grp(p, x, 0, z, rot);
    box(g, 1.6, 0.9, 0.9, wmat('#c8a020', { metalness: 0.3, rust: 0.3 }), 0, 0.55, 0);
    box(g, 1.7, 0.1, 1.0, wmat('#2a2a2a'), 0, 0.05, 0);
    box(g, 0.6, 0.4, 0.05, wmat('#2a2a2a'), 0.3, 0.6, 0.46);
    cyl(g, 0.06, 0.06, 0.6, 6, wmat('#2a2a2a'), -0.6, 1.2, 0);
  };
  P.car = (p, x, z, rot, color, rnd) => {
    const g = grp(p, x, 0, z, rot);
    const body = wmat(color, { metalness: 0.35, roughness: 0.6, rust: 0.45 }), dark = wmat('#15171a', { metalness: 0.5, roughness: 0.2 });
    box(g, 1.9, 0.7, 4.3, body, 0, 0.7, 0);
    box(g, 1.72, 0.62, 2.2, body, 0, 1.36, -0.25);
    box(g, 1.74, 0.46, 2.0, dark, 0, 1.38, -0.25);
    box(g, 1.6, 0.05, 1.2, wmat('#2a2a2a'), 0, 1.69, -0.25);
    box(g, 1.92, 0.25, 0.12, wmat('#333'), 0, 0.5, 2.18); box(g, 1.92, 0.25, 0.12, wmat('#333'), 0, 0.5, -2.18);
    box(g, 0.3, 0.14, 0.05, wmat('#ffe9a0', { emissive: '#000' }), 0.65, 0.78, 2.16); box(g, 0.3, 0.14, 0.05, wmat('#ffe9a0'), -0.65, 0.78, 2.16);
    for (let i = 0; i < 4; i++) { rnd(); rnd(); rnd(); rnd(); } // 原来的锈斑贴片已由锈蚀 shader 取代；保留随机数消耗，场景布局不变
    const wm = wmat('#1a1a1a');
    for (const sx of [-0.88, 0.88]) for (const sz of [-1.35, 1.35]) { if (rnd() < 0.15) continue; cylX(g, 0.36, 0.26, 10, wm, sx, 0.36, sz); }
    if (rnd() < 0.5) g.rotation.z = (rnd() - 0.5) * 0.08;
  };
  P.excavator = (p, x, z, rot) => {
    const g = grp(p, x, 0, z, rot);
    const red = wmat('#b5321e', { roughness: 0.6, metalness: 0.2, rust: 0.35 }), dk = wmat('#2a2a2a', { metalness: 0.4, rust: 0.4 }), gl = wmat('#1a2228', { metalness: 0.4, roughness: 0.2 });
    box(g, 0.7, 0.8, 4.2, dk, -1.3, 0.4, 0); box(g, 0.7, 0.8, 4.2, dk, 1.3, 0.4, 0);
    box(g, 2.0, 0.4, 2.6, dk, 0, 0.9, 0);
    const up = grp(g, 0, 1.1, 0, 0.5);
    box(up, 2.8, 1.2, 3.0, red, 0, 0.6, -0.3);
    box(up, 1.2, 1.4, 1.3, red, -0.75, 1.9, 0.5);
    box(up, 1.0, 1.0, 1.32, gl, -0.75, 2.0, 0.5);
    box(up, 2.6, 0.6, 0.8, wmat('#3a3a3a'), 0, 0.5, -1.9);
    const boom = grp(up, 0.5, 1.2, 1.0); boom.rotation.x = -0.55;
    box(boom, 0.5, 0.6, 4.2, red, 0, 0, 2.0);
    const stick = grp(boom, 0, 0, 4.0); stick.rotation.x = 1.5;
    box(stick, 0.4, 0.5, 3.0, red, 0, 0, 1.4);
    const bucket = grp(stick, 0, 0, 2.9); bucket.rotation.x = 0.6;
    box(bucket, 1.2, 0.8, 0.7, dk, 0, 0, 0.3);
  };
  P.boat = (p, x, z, rot) => {
    const g = grp(p, x, -0.3, z, rot);
    const hull = wmat('#7a6a50', WOOD), in2 = wmat('#5a4a36', WOOD);
    box(g, 1.6, 0.6, 3.6, hull, 0, 0.3, 0);
    const bow = cyl(g, 0, 0.82, 1.2, 3, hull, 0, 0.3, 2.3); bow.rotation.x = Math.PI / 2; bow.rotation.y = Math.PI / 6; bow.scale.set(1, 1, 0.55);
    box(g, 1.3, 0.1, 3.2, in2, 0, 0.55, 0);
    box(g, 1.3, 0.08, 0.3, hull, 0, 0.7, 0.4);
    box(g, 0.4, 0.5, 0.4, wmat('#2a2a2a'), 0, 0.7, -1.8);
  };
  P.dock = (p, x0, x1, z0, z1, rnd) => {
    const w = wmat('#6b5236', WOOD), w2 = wmat('#55402a', WOOD);
    for (let x = x0; x < x1; x += 0.5) box(p, 0.46, 0.08, z1 - z0 + (rnd() - 0.5) * 0.3, rnd() < 0.5 ? w : w2, x + 0.25, 0.26, (z0 + z1) / 2);
    for (let x = x0; x <= x1; x += 2.5) { box(p, 0.22, 1.6, 0.22, w2, x, -0.5, z0); box(p, 0.22, 1.6, 0.22, w2, x, -0.5, z1); }
  };
  P.rubble = (p, x, z, n, rnd, color) => {
    for (let i = 0; i < n; i++) {
      const s = 0.2 + rnd() * 0.5;
      const b = box(p, s, s * 0.6, s * (0.6 + rnd()), wmat(color || ['#6e6a62', '#7d756a', '#5a554e'][(rnd() * 3) | 0], { surf: 'stone', moss: 0.4 }), x + (rnd() - 0.5) * 2, s * 0.25, z + (rnd() - 0.5) * 2);
      b.rotation.set(rnd(), rnd() * 6, rnd());
    }
  };
  P.tire = (p, x, z, rnd) => {
    const t = mk(gc('tor', () => new T.TorusGeometry(0.32, 0.13, 6, 10)), wmat('#1c1c1c'), p, x, 0.13, z);
    t.rotation.x = Math.PI / 2; t.rotation.z = rnd() * 6;
  };
  P.table = (p, x, z, rot) => {
    const g = grp(p, x, 0, z, rot); const w = wmat('#6e5236', WOOD);
    box(g, 2.0, 0.08, 0.9, w, 0, 0.78, 0);
    for (const sx of [-0.85, 0.85]) box(g, 0.08, 0.78, 0.8, wmat('#5a4430', WOOD), sx, 0.39, 0);
    box(g, 2.0, 0.06, 0.3, w, 0, 0.45, 0.75); box(g, 2.0, 0.06, 0.3, w, 0, 0.45, -0.75);
    box(g, 0.2, 0.25, 0.2, wmat('#9aa0a6', { metalness: 0.6 }), 0.4, 0.95, 0.1);
  };
  P.stackCrates = (p, x, z, rot, rnd) => {
    const g = grp(p, x, 0, z, rot);
    const m = [wmat('#7a5a34', WOOD), wmat('#6a4e2e', WOOD), wmat('#45512f', WOOD)];
    box(g, 1.0, 0.8, 1.0, m[0], 0, 0.4, 0); box(g, 1.0, 0.8, 1.0, m[1], 1.05, 0.4, 0.1); box(g, 0.9, 0.7, 0.9, m[2], 0.4, 1.15, 0.05).rotation.y = 0.3;
    if (rnd() < 0.5) box(g, 0.8, 0.6, 0.8, m[0], -0.1, 0.3, 1.05);
  };
  P.shelf = (p, x, z, rot) => {
    const g = grp(p, x, 0, z, rot); const m = wmat('#4a4e54', { metalness: 0.5 });
    for (const sx of [-0.9, 0.9]) box(g, 0.08, 2.0, 0.5, m, sx, 1.0, 0);
    for (let i = 0; i < 4; i++) box(g, 1.9, 0.05, 0.5, m, 0, 0.2 + i * 0.55, 0);
    box(g, 0.3, 0.3, 0.3, wmat('#9a7a4a'), -0.4, 0.95, 0); box(g, 0.4, 0.2, 0.3, wmat('#7a3a2a'), 0.3, 1.5, 0);
  };
  P.streetLamp = (p, x, z, rot) => {
    const g = grp(p, x, 0, z, rot); const m = wmat('#3a3d40', { metalness: 0.5, rust: 0.4 });
    cyl(g, 0.08, 0.12, 5.5, 6, m, 0, 2.75, 0);
    box(g, 0.1, 0.1, 1.4, m, 0, 5.45, 0.65);
    box(g, 0.3, 0.12, 0.5, m, 0, 5.38, 1.3);
  };
  P.fireBarrel = (p, x, z) => {
    P.barrel(p, x, z, '#5a3a24', false, 0.8);
    cyl(p, 0.3, 0.3, 0.05, 10, wmat('#ff6a10', { emissive: '#ff4a00', emissiveIntensity: 2 }), x, 0.92, z);
  };
  // 门口火把：木桩 + 铁笼火盆（火焰由 world.js 放在 y≈2.05）
  P.torch = (p, x, z) => {
    const g = grp(p, x, 0, z, 0); const wood = wmat('#4a3424'), iron = wmat('#2e2a26', { metalness: 0.6, rust: 0.5 });
    cyl(g, 0.07, 0.1, 1.9, 6, wood, 0, 0.95, 0);
    cyl(g, 0.22, 0.13, 0.22, 8, iron, 0, 1.98, 0);
    cyl(g, 0.18, 0.18, 0.04, 8, wmat('#ff6a10', { emissive: '#ff4a00', emissiveIntensity: 2.4 }), 0, 2.07, 0);
  };
  // ---------- forma 素材版场景道具：有 GLB 就替换上面的程序模型 ----------
  // GLB 材质名 → wmat 参数（颜色取 GLB 里的，和程序模型用的是同一套颜色）
  const PROP_SURF = {
    wood: WOOD, wood_dark: WOOD,
    metal: { metalness: 0.6, roughness: 0.4 },
    metal_dark: { metalness: 0.5, rust: 0.45 },
    metal_black: { metalness: 0.5 },
    paint_yellow: { metalness: 0.3, rust: 0.3 },
    tank_metal: { metalness: 0.4, roughness: 0.6, rust: 0.5 },
    tank_roof: { metalness: 0.4, rust: 0.3 },
    blue_paint: { metalness: 0.3, rust: 0.4 },
    glass_dark: { metalness: 0.5, roughness: 0.2 },
    taillight: { emissive: '#3a0505' },
    lamp: { emissive: '#ffcf80', emissiveIntensity: 1.6 },
  };
  // over：按材质名覆盖参数（可带 color）；没列出的材质名用 PROP_SURF，再没有就用 GLB 自带的金属度 / 粗糙度
  function propMat(mi, over) {
    const o = Object.assign({}, (over && over[mi.name]) || PROP_SURF[mi.name] || { metalness: r2(mi.metal), roughness: r2(mi.rough) });
    const c = o.color || hexOf(mi.color); delete o.color;
    return wmat(c, o);
  }
  // 用 GLB 版替换 P[key]；GLB 没加载时调用原来的程序模型
  function withGlb(key, file, fn) {
    const proc = P[key];
    P[key] = function () { const parts = glbParts(file); return parts ? fn(parts, ...arguments) : proc.apply(this, arguments); };
  }
  withGlb('barrel', 'barrel', (parts, p, x, z, color, tilt, rust) => {
    const g = grp(p, x, 0, z);
    const by = glbInto(g, parts, (mi) => propMat(mi, { paint: { color, metalness: 0.3, roughness: 0.7, rust: rust === undefined ? 0.45 : rust }, metal_dark: {} }));
    if (tilt) { g.rotation.z = Math.PI / 2; g.position.y = 0.34; }
    return by.drum;
  });
  withGlb('generator', 'generator', (parts, p, x, z, rot) => { glbInto(grp(p, x, 0, z, rot), parts, (mi) => propMat(mi)); });
  withGlb('car', 'car', (parts, p, x, z, rot, color, rnd) => {
    const g = grp(p, x, 0, z, rot);
    const by = glbInto(g, parts, (mi) => propMat(mi, { paint: { color, metalness: 0.35, roughness: 0.6, rust: 0.45 } }));
    // 随机数的消耗次数和顺序与程序模型完全一致，场景里其他东西的位置不会变
    for (let i = 0; i < 16; i++) rnd();
    for (const w of ['wheel_rr', 'wheel_fr', 'wheel_rl', 'wheel_fl']) if (rnd() < 0.15) g.remove(by[w]); // 对应原来 (sx, sz) 的循环顺序
    if (rnd() < 0.5) g.rotation.z = (rnd() - 0.5) * 0.08;
  });
  withGlb('waterTower', 'water_tower', (parts, p, x, z) => { glbInto(grp(p, x, 0, z), parts, (mi) => propMat(mi)); });
  withGlb('workbench', 'workbench', (parts, p, x, z, rot) => { glbInto(grp(p, x, 0, z, rot), parts, (mi) => propMat(mi)); });
  withGlb('streetLamp', 'street_lamp', (parts, p, x, z, rot) => { glbInto(grp(p, x, 0, z, rot), parts, (mi) => propMat(mi)); });

  // 火焰改为 fx.js 里的黑体色阶 shader 片（每帧由 game.js 转向镜头）
  M.flames = () => G.FX.flame();
})(window.G);
