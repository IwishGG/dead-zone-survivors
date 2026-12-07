// ===================== 世界：地形 / 河流 / 基地 / 城镇 / 森林 / 碰撞 / 寻路 =====================
(function (G) {
  const T = THREE;
  const H = G.Models.h, P = G.Props, wmat = G.Models.wmat;
  const W = (G.World = { colliders: [], interact: [], fires: [], smokes: [], crates: [], plots: [], buildings: [], cars: [] });

  W.B = { minX: -70, maxX: 95, minZ: -95, maxZ: 95 };
  W.base = { minX: -24, maxX: 24, minZ: -18, maxZ: 18 };
  W.riverX = (z) => -60 + 5 * Math.sin(z * 0.035) + 2 * Math.sin(z * 0.11 + 1);
  W.RH = 9;
  W.dock = { minX: -57, maxX: -46.5, minZ: -6, maxZ: -2 };
  const inDock = (x, z) => x > W.dock.minX && x < W.dock.maxX && z > W.dock.minZ && z < W.dock.maxZ;
  W.isWater = (x, z, m) => {
    if (inDock(x, z)) return false;
    return Math.abs(x - W.riverX(z)) < W.RH + 0.3 + (m || 0);
  };
  W.groundY = (x, z) => {
    if (inDock(x, z)) return 0.3;
    const dw = Math.abs(x - W.riverX(z));
    if (dw < W.RH + 1.2) { const t = Math.min(1, (W.RH + 1.2 - dw) / 3); return -1.6 * t * t * (3 - 2 * t); }
    return 0;
  };

  function mulberry(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  // 值噪声
  function hash(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
  function vnoise(x, z) {
    const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
    const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
    const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  const fbm = (x, z) => vnoise(x, z) * 0.55 + vnoise(x * 2.1, z * 2.1) * 0.3 + vnoise(x * 4.3, z * 4.3) * 0.15;
  W.fbm = fbm;

  // ---------------- 碰撞（空间哈希） ----------------
  const CS = 8, cells = new Map();
  let stamp = 1;
  const ck = (ix, iz) => ix * 73856 + iz;
  function insert(c) {
    const minX = c.t ? c.minX : c.x - c.r, maxX = c.t ? c.maxX : c.x + c.r;
    const minZ = c.t ? c.minZ : c.z - c.r, maxZ = c.t ? c.maxZ : c.z + c.r;
    for (let ix = Math.floor(minX / CS); ix <= Math.floor(maxX / CS); ix++)
      for (let iz = Math.floor(minZ / CS); iz <= Math.floor(maxZ / CS); iz++) {
        const k = ck(ix, iz); let a = cells.get(k); if (!a) { a = []; cells.set(k, a); } a.push(c);
      }
    W.colliders.push(c);
  }
  function addBox(minX, maxX, minZ, maxZ, bullets) { const c = { t: 1, minX, maxX, minZ, maxZ, b: bullets !== false, _s: 0 }; insert(c); return c; }
  function addCircle(x, z, r, bullets) { const c = { t: 0, x, z, r, b: bullets !== false, _s: 0 }; insert(c); return c; }
  W.addCircle = addCircle; W.addBox = addBox;
  W.query = function (minX, maxX, minZ, maxZ, cb) {
    stamp++;
    for (let ix = Math.floor(minX / CS); ix <= Math.floor(maxX / CS); ix++)
      for (let iz = Math.floor(minZ / CS); iz <= Math.floor(maxZ / CS); iz++) {
        const a = cells.get(ck(ix, iz)); if (!a) continue;
        for (const c of a) { if (c._s === stamp) continue; c._s = stamp; cb(c); }
      }
  };
  W.resolve = function (o, r) {
    W.query(o.x - r, o.x + r, o.z - r, o.z + r, (c) => {
      if (c.t === 0) {
        const dx = o.x - c.x, dz = o.z - c.z, d2 = dx * dx + dz * dz, mn = r + c.r;
        if (d2 < mn * mn) { const d = Math.sqrt(d2) || 0.001; o.x += (dx / d) * (mn - d); o.z += (dz / d) * (mn - d); }
      } else {
        const qx = Math.max(c.minX, Math.min(o.x, c.maxX)), qz = Math.max(c.minZ, Math.min(o.z, c.maxZ));
        const dx = o.x - qx, dz = o.z - qz, d2 = dx * dx + dz * dz;
        if (d2 < r * r) {
          if (d2 > 1e-8) { const d = Math.sqrt(d2); o.x += (dx / d) * (r - d); o.z += (dz / d) * (r - d); }
          else {
            const pl = o.x - c.minX, pr = c.maxX - o.x, pt = o.z - c.minZ, pb = c.maxZ - o.z, m = Math.min(pl, pr, pt, pb);
            if (m === pl) o.x = c.minX - r; else if (m === pr) o.x = c.maxX + r; else if (m === pt) o.z = c.minZ - r; else o.z = c.maxZ + r;
          }
        }
      }
    });
    if (W.isWater(o.x, o.z)) {
      const rx = W.riverX(o.z), side = o.x > rx ? 1 : -1;
      o.x = rx + side * (W.RH + 0.31);
    }
    o.x = Math.max(W.B.minX, Math.min(W.B.maxX, o.x));
    o.z = Math.max(W.B.minZ, Math.min(W.B.maxZ, o.z));
  };
  function segCircle(x, z, dx, dz, L, cx, cz, r) {
    const fx = x - cx, fz = z - cz, b = fx * dx + fz * dz, c = fx * fx + fz * fz - r * r;
    if (c < 0) return 0;
    const disc = b * b - c; if (disc < 0) return -1;
    const t = -b - Math.sqrt(disc); return t >= 0 && t <= L ? t : -1;
  }
  function segBox(x, z, dx, dz, L, c) {
    let t0 = 0, t1 = L;
    if (Math.abs(dx) < 1e-9) { if (x < c.minX || x > c.maxX) return -1; }
    else { let a = (c.minX - x) / dx, b = (c.maxX - x) / dx; if (a > b) { const s = a; a = b; b = s; } t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) return -1; }
    if (Math.abs(dz) < 1e-9) { if (z < c.minZ || z > c.maxZ) return -1; }
    else { let a = (c.minZ - z) / dz, b = (c.maxZ - z) / dz; if (a > b) { const s = a; a = b; b = s; } t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) return -1; }
    return t0;
  }
  W.segCircle = segCircle;
  W.raycast = function (x, z, dx, dz, L) {
    let best = -1;
    const ex = x + dx * L, ez = z + dz * L;
    W.query(Math.min(x, ex), Math.max(x, ex), Math.min(z, ez), Math.max(z, ez), (c) => {
      if (!c.b) return;
      const t = c.t ? segBox(x, z, dx, dz, L, c) : segCircle(x, z, dx, dz, L, c.x, c.z, c.r);
      if (t >= 0 && (best < 0 || t < best)) best = t;
    });
    return best;
  };

  // ---------------- 流场寻路（BFS） ----------------
  const FF = { cs: 1, x0: -60, z0: -96, nx: 156, nz: 192 };
  FF.n = FF.nx * FF.nz;
  FF.block = new Uint8Array(FF.n); FF.dist = new Uint16Array(FF.n); FF.q = new Int32Array(FF.n);
  const INF = 65535;
  W.cellOf = (x, z) => {
    const ix = Math.floor((x - FF.x0) / FF.cs), iz = Math.floor((z - FF.z0) / FF.cs);
    if (ix < 0 || iz < 0 || ix >= FF.nx || iz >= FF.nz) return -1;
    return iz * FF.nx + ix;
  };
  W.cellBlocked = (x, z) => { const c = W.cellOf(x, z); return c < 0 || FF.block[c] === 1; };
  function buildFlow() {
    for (let iz = 0; iz < FF.nz; iz++) for (let ix = 0; ix < FF.nx; ix++) {
      const cx = FF.x0 + (ix + 0.5) * FF.cs, cz = FF.z0 + (iz + 0.5) * FF.cs;
      let b = W.isWater(cx, cz, 0.5) || cx < W.B.minX || cx > W.B.maxX || cz < W.B.minZ || cz > W.B.maxZ;
      if (!b) {
        const e = 0.5;
        W.query(cx - 1, cx + 1, cz - 1, cz + 1, (c) => {
          if (b) return;
          if (c.t === 0) { if (Math.hypot(cx - c.x, cz - c.z) < c.r + e) b = true; }
          else if (cx > c.minX - e && cx < c.maxX + e && cz > c.minZ - e && cz < c.maxZ + e) b = true;
        });
      }
      FF.block[iz * FF.nx + ix] = b ? 1 : 0;
    }
  }
  const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  W.computeFlow = function (px, pz) {
    const s = W.cellOf(px, pz); if (s < 0) return;
    const { nx, nz, block, dist, q } = FF;
    dist.fill(INF); dist[s] = 0;
    let h = 0, t = 0; q[t++] = s;
    while (h < t) {
      const c = q[h++], cx = c % nx, cz = (c / nx) | 0, nd = dist[c] + 1;
      for (const [dx, dz] of N8) {
        const x = cx + dx, z = cz + dz;
        if (x < 0 || z < 0 || x >= nx || z >= nz) continue;
        const n = z * nx + x;
        if (block[n] || dist[n] !== INF) continue;
        if (dx && dz && (block[cz * nx + x] || block[z * nx + cx])) continue;
        dist[n] = nd; q[t++] = n;
      }
    }
  };
  W.flowDir = function (x, z) {
    const c = W.cellOf(x, z); if (c < 0) return null;
    const { nx, nz, block, dist } = FF;
    const cx = c % nx, cz = (c / nx) | 0;
    if (dist[c] === INF) {
      // 被挤进了不可走格（贴墙）：找附近最近的可达格
      let best = INF, bx = 0, bz = 0;
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
        const X = cx + dx, Z = cz + dz;
        if (X < 0 || Z < 0 || X >= nx || Z >= nz) continue;
        const d = dist[Z * nx + X];
        if (d < best || (d === best && Math.abs(dx) + Math.abs(dz) < Math.abs(bx) + Math.abs(bz))) { best = d; bx = dx; bz = dz; }
      }
      if (best === INF) return null;
      const tx = FF.x0 + (cx + bx + 0.5) * FF.cs - x, tz = FF.z0 + (cz + bz + 0.5) * FF.cs - z;
      const l = Math.hypot(tx, tz) || 1;
      return [tx / l, tz / l];
    }
    let best = dist[c], bx = 0, bz = 0;
    for (const [dx, dz] of N8) {
      const X = cx + dx, Z = cz + dz;
      if (X < 0 || Z < 0 || X >= nx || Z >= nz) continue;
      if (dx && dz && (block[cz * nx + X] || block[Z * nx + cx])) continue;
      const d = dist[Z * nx + X];
      if (d < best) { best = d; bx = dx; bz = dz; }
    }
    if (!bx && !bz) return null;
    const tx = FF.x0 + (cx + bx + 0.5) * FF.cs - x, tz = FF.z0 + (cz + bz + 0.5) * FF.cs - z;
    const l = Math.hypot(tx, tz) || 1;
    return [tx / l, tz / l];
  };

  // ---------------- 地面 ----------------
  const C = (h) => new T.Color(h);
  const COL = {
    // 参考图 3：草地偏黄绿、土路偏红棕
    g1: C('#4a5f2a'), g2: C('#5a6c31'), g3: C('#3e5226'), dry: C('#76724a'),
    dirt: C('#7d5c42'), dirt2: C('#6e4f38'), road: C('#3b3c3e'), road2: C('#46474a'), gravel: C('#6a6458'),
    walk: C('#7d7a72'), mud: C('#4e3b2b'), bed: C('#2e3328'), sand: C('#8a7558'),
  };
  const tmpG = new T.Color();
  const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  function groundColor(x, z, c) {
    const n = fbm(x * 0.05, z * 0.05), n2 = vnoise(x * 0.4, z * 0.4);
    const mixN2 = (a, b) => tmpG.copy(a).lerp(b, ss(0.25, 0.75, n2)); // 平滑过渡，避免 0.5 处硬切成斑块
    c.copy(COL.g1).lerp(COL.g2, n);
    c.lerp(COL.g3, 0.5 * ss(0.6, 0.85, n2));
    if (n > 0.66) c.lerp(COL.dry, (n - 0.66) * 2.5);
    // 基地泥地
    const bx = Math.max(0, Math.abs(x) - 22), bz = Math.max(0, Math.abs(z) - 16);
    const bd = Math.hypot(bx, bz) + (n2 - 0.5) * 3;
    if (bd < 3) c.lerp(mixN2(COL.dirt2, COL.dirt), Math.min(1, (3 - bd) / 2));
    // 小径
    const trail = (d, w) => { if (d < w) c.lerp(COL.dirt2, Math.min(1, (w - d) / 0.8) * 0.85); };
    if (z < -16) trail(Math.abs(x - 3 * Math.sin(z * 0.08)), 1.8);
    if (z > 16) trail(Math.abs(x + 4 * Math.sin(z * 0.07)), 1.8);
    if (x < -22 && x > -50) trail(Math.abs(z + 4 + 2 * Math.sin(x * 0.2)), 1.8);
    // 东向土路
    if (x > 22 && x < 52 && Math.abs(z) < 3.4) c.lerp(COL.dirt, 0.9);
    // 主干道
    const rd = Math.abs(x - 55);
    if (rd < 5) { c.copy(mixN2(COL.road, COL.road2)); if (vnoise(x * 1.3, z * 1.3) > 0.82) c.lerp(COL.g3, 0.6); }
    else if (rd < 6) c.copy(COL.gravel);
    else if (rd < 8.5 && Math.abs(z) > 5) c.lerp(COL.walk, 0.8);
    // 河岸
    const dw = Math.abs(x - W.riverX(z));
    if (dw < W.RH + 3.5) c.lerp(mixN2(COL.sand, COL.mud),Math.min(1, (W.RH + 3.5 - dw) / 2.5));
    if (dw < W.RH) c.copy(COL.bed);
    return c;
  }
  // 地表类型（逐顶点，给 shader 用）：x = 沥青，y = 裸土 / 泥地，z = 有车辙的土路
  function groundSurf(x, z) {
    const n2 = vnoise(x * 0.4, z * 0.4);
    const rd = Math.abs(x - 55);
    const asph = 1 - ss(4.7, 5.3, rd);
    let soil = 0;
    const bx = Math.max(0, Math.abs(x) - 22), bz = Math.max(0, Math.abs(z) - 16);
    const bd = Math.hypot(bx, bz) + (n2 - 0.5) * 3;
    if (bd < 3) soil = Math.max(soil, Math.min(1, (3 - bd) / 2));
    const trail = (d, w) => { if (d < w) soil = Math.max(soil, Math.min(1, (w - d) / 0.8) * 0.85); };
    if (z < -16) trail(Math.abs(x - 3 * Math.sin(z * 0.08)), 1.8);
    if (z > 16) trail(Math.abs(x + 4 * Math.sin(z * 0.07)), 1.8);
    if (x < -22 && x > -50) trail(Math.abs(z + 4 + 2 * Math.sin(x * 0.2)), 1.8);
    let ruts = 0;
    if (x > 22 && x < 52 && Math.abs(z) < 3.4) { soil = Math.max(soil, 0.9); ruts = 1 - ss(2.6, 3.4, Math.abs(z)); }
    if (rd >= 5 && rd < 6) soil = Math.max(soil, 0.6);
    const walk = rd >= 6 && rd < 8.5 && Math.abs(z) > 5 ? 0.85 : 0;
    const dw = Math.abs(x - W.riverX(z));
    if (dw < W.RH + 3.5) soil = Math.max(soil, Math.min(1, (W.RH + 3.5 - dw) / 2.5));
    return [asph, soil, ruts, walk];
  }
  W.groundSurf = groundSurf; W.noise = (x, z) => vnoise(x, z);
  function buildGround(scene) {
    const S = 340, N = 170;
    const geo = new T.PlaneGeometry(S, S, N, N); geo.rotateX(-Math.PI / 2); geo.translate(15, 0, 0);
    const pos = geo.attributes.position, cols = new Float32Array(pos.count * 3), surf = new Float32Array(pos.count * 4), c = new T.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const dw = Math.abs(x - W.riverX(z));
      let y;
      if (dw < W.RH + 1.2) { const t = Math.min(1, (W.RH + 1.2 - dw) / 3); y = -1.6 * t * t * (3 - 2 * t); }
      else y = (vnoise(x * 0.5, z * 0.5) - 0.5) * 0.08;
      pos.setY(i, y);
      groundColor(x, z, c);
      cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
      const sf = groundSurf(x, z); surf.set(sf, i * 4);
    }
    geo.setAttribute('color', new T.BufferAttribute(cols, 3));
    geo.setAttribute('aSurf', new T.BufferAttribute(surf, 4));
    geo.computeVertexNormals();
    const gmat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, flatShading: true });
    // 程序化地表（世界坐标，无贴图）。改编自 glsl-studies：
    //   urban/01 沥青骨料 + 裂缝灌缝沥青、urban/04 积水 + 油膜薄膜干涉、granular/03 碎石、terrain 的土壤细节；导数凹凸。
    gmat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = W.waterTime; sh.uniforms.uCloud = W.cloudStr;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vGW; varying vec4 vSurf; attribute vec4 aSurf;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGW = (modelMatrix * vec4(transformed, 1.0)).xz; vSurf = aSurf;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec2 vGW; varying vec4 vSurf; uniform float uTime, uCloud;
          ${G.FX.GLSL}
          float gh(vec2 p){ return hh(p); }
          float gn(vec2 p){ return vn(p); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 gp = vGW;
          float gAsph = vSurf.x, gSoil = vSurf.y * (1.0 - vSurf.x), gGrass = (1.0 - vSurf.x) * (1.0 - vSurf.y) * (1.0 - vSurf.w), gWalk = vSurf.w;
          float gH = 0.0, gRough = 1.0, gWater = 0.0, gOil = 0.0;
          {
            // 土壤：多层明暗 + 碎石
            float d = gn(gp * 0.9) * 0.45 + gn(gp * 3.3) * 0.33 + gn(gp * 9.7) * 0.22;
            vec2 cell = floor(gp * 5.0), fc = fract(gp * 5.0) - 0.5;
            float peb = step(0.9, gh(cell)) * (1.0 - smoothstep(0.12, 0.32, length(fc + (vec2(gh(cell + 3.1), gh(cell + 7.7)) - 0.5) * 0.4)));
            diffuseColor.rgb *= 0.9 + d * 0.18;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.25, 1.22, 1.15), peb * 0.6 * (1.0 - gAsph));
            gH += (d * 0.03 + peb * 0.006) * (1.0 - gAsph);
            // 草地：顺着风向的草丛明暗
            vec2 bq = vec2(gp.x * 7.0 + gp.y * 2.6, gp.y * 1.8 - gp.x * 0.7);
            float bfade = 1.0 - smoothstep(0.4, 1.2, fwidth(bq.x) + fwidth(bq.y));
            float blade = gn(bq) * 0.6 + gn(bq * 2.7 + 5.0) * 0.4;
            diffuseColor.rgb *= mix(1.0, 0.93 + 0.14 * blade, gGrass * bfade);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.86, 0.7), gGrass * smoothstep(0.62, 0.78, gn(gp * 0.7 + 3.0)) * 0.6);
            gH += blade * 0.012 * gGrass * bfade;
          }
          if (gAsph > 0.01) {
            // 沥青：黑色结合料 + 浅色碎石骨料 + 裂缝网 + 灌缝沥青条 + 补丁 + 轮迹磨光带
            vec2 aq = gp * 9.0;
            float afade = 1.0 - smoothstep(0.12, 0.5, fwidth(aq.x) + fwidth(aq.y));
            float ag = gn(aq) * 0.65 + gn(aq * 2.3 + 7.0) * 0.35;
            vec3 c = diffuseColor.rgb * 0.8 * (0.9 + 0.2 * gn(gp * 1.7));
            c = mix(c, c * 1.5, smoothstep(0.62, 0.78, ag) * afade * 0.6);
            c = mix(c, c * 0.72, (1.0 - smoothstep(0.22, 0.38, ag)) * afade * 0.5);
            float cn = fbm(gp * 0.32), cn2 = fbm(gp * 0.75 + 17.0);
            float crack = max((1.0 - smoothstep(0.0, 0.006 + fwidth(cn) * 0.8, abs(cn - 0.5))) * smoothstep(0.3, 0.45, gn(gp * 0.15 + 2.0)),
                              (1.0 - smoothstep(0.0, 0.005 + fwidth(cn2) * 0.8, abs(cn2 - 0.5))) * step(0.6, gn(gp * 0.2 + 4.0)));
            float tar = (1.0 - smoothstep(0.01, 0.018 + fwidth(cn), abs(cn - 0.5))) * smoothstep(0.55, 0.65, gn(gp * 0.12 + 8.0));
            vec2 pq = (gp + vec2(0.0, 1.7)) / vec2(2.6, 4.2);
            vec2 pc = floor(pq), pf = fract(pq);
            float patchM = step(0.86, gh(pc + 31.0)) * step(0.12, min(min(pf.x, 1.0 - pf.x), min(pf.y, 1.0 - pf.y)));
            c = mix(c, c * 0.72, patchM);
            float lane = abs(abs(gp.x - 55.0) - 2.4);
            float polish = exp(-lane * lane / 0.18);
            c *= 1.0 - 0.12 * polish;
            c = mix(c, c * 0.42, tar * 0.85);
            c = mix(c, vec3(0.012, 0.013, 0.015), crack * 0.6);
            diffuseColor.rgb = mix(diffuseColor.rgb, c, gAsph);
            gRough = mix(gRough, mix(0.86 - polish * 0.18, 0.28, tar), gAsph);
            gH += (ag * afade * 0.004 - crack * 0.012 + tar * 0.004 + patchM * 0.002) * gAsph;
          }
          if (gWalk > 0.01) {
            // 人行道：1.25m 方砖 + 灌浆缝（缝里长草）+ 每块色差 + 油渍水痕 + 个别砖块裂开
            vec2 wq = gp / 1.25, wf = fract(wq), wc = floor(wq);
            float jd = min(min(wf.x, 1.0 - wf.x), min(wf.y, 1.0 - wf.y));
            float joint = 1.0 - smoothstep(0.012, 0.03 + fwidth(wq.x) * 1.5, jd);
            float tone = 0.86 + 0.22 * gh(wc + 51.0);
            vec3 c = diffuseColor.rgb * tone * (0.9 + 0.2 * gn(gp * 3.0));
            c *= 1.0 - 0.28 * smoothstep(0.6, 0.82, fbm(gp * 0.6 + 21.0));
            float wn = fbm(gp * 1.3 + wc * 3.7);
            float wcrack = (1.0 - smoothstep(0.0, 0.012 + fwidth(wn) * 1.2, abs(wn - 0.5))) * step(0.86, gh(wc + 9.0));
            c = mix(c, c * 0.45, max(wcrack, joint * 0.55));
            c = mix(c, vec3(0.13, 0.17, 0.07), joint * step(0.5, gn(gp * 2.0 + 3.0)) * 0.6);
            diffuseColor.rgb = mix(diffuseColor.rgb, c, gWalk);
            gRough = mix(gRough, 0.92, gWalk);
            gH += (-joint * 0.008 - wcrack * 0.004 + (tone - 0.97) * 0.004) * gWalk;
          }
          {
            // 车辙：东边土路上两道压实、更容易积水的轮沟
            float rz = abs(gp.y) - 0.95;
            float rut = exp(-rz * rz / 0.05) * vSurf.z;
            diffuseColor.rgb *= 1.0 - 0.25 * rut;
            gH -= rut * 0.05;
            // 积水：沥青和泥地更容易积水；外圈湿痕，水面像镜子；部分路面积水浮着油膜
            float pn = fbm(gp * 0.11 + 5.0) + gn(gp * 0.6) * 0.08 + rut * 0.08;
            float thr = mix(0.82, 0.745, max(gAsph, gSoil * 0.85));
            float wet = smoothstep(thr - 0.07, thr, pn);
            gWater = smoothstep(thr, thr + 0.008 + fwidth(pn), pn) * (1.0 - gGrass);
            diffuseColor.rgb *= 1.0 - 0.42 * wet;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.55 + vec3(0.035, 0.045, 0.06), gWater);
            gRough = mix(gRough, 0.45, wet * 0.6);
            gRough = mix(gRough, 0.03, gWater);
            gOil = gWater * gAsph * smoothstep(0.62, 0.82, gn(gp * 0.35 + 9.0)) * 0.55;
            gH *= 1.0 - gWater;
          }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = gRough;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          {
            vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
            vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
            float det = dot(dpx, r1);
            vec3 grad = sign(det) * (dFdx(gH) * r1 + dFdy(gH) * r2);
            normal = normalize(abs(det) * normal - grad);
            // 水面是平的（不跟随地形小面），反射才干净
            normal = normalize(mix(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), gWater));
          }`)
        // 云影：只压直射光（白天），慢慢飘过；油膜：薄膜干涉给积水的反射染上彩虹色
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          {
            vec2 cp = gp * 0.022 + vec2(uTime * 0.012, uTime * 0.005);
            float cn = gn(cp) * 0.6 + gn(cp * 2.3 + 4.0) * 0.4;
            float sh = smoothstep(0.48, 0.66, cn) * uCloud;
            reflectedLight.directDiffuse *= 1.0 - sh;
            float th = fbm(gp * 1.6 + uTime * 0.015) * 2.4;
            vec3 irid = 0.5 + 0.5 * cos(6.2831 * (th + vec3(0.0, 0.33, 0.67)));
            // 水面反射的天空压暗一些（周围建筑/树挡掉一部分天空），俯视下不会糊成一片灰雾
            reflectedLight.indirectSpecular *= 1.0 - 0.25 * gWater;
            reflectedLight.indirectSpecular *= mix(vec3(1.0), irid * 1.4, gOil);
            reflectedLight.directSpecular *= mix(vec3(1.0), irid * 1.4, gOil);
          }`);
    };
    const m = new T.Mesh(geo, gmat);
    m.receiveShadow = true; scene.add(m);
  }
  W.waterTime = { value: 0 };
  W.cloudStr = { value: 0.45 }; // 云影强度，由日照驱动（game.js updateLighting）
  function buildWater(scene) {
    const geo = new T.PlaneGeometry(60, 340, 40, 200); geo.rotateX(-Math.PI / 2); geo.translate(-62, -0.3, 0);
    const m = new T.MeshStandardMaterial({ color: '#2c4c52', roughness: 0.12, metalness: 0.2, transparent: true, opacity: 0.88, flatShading: true });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = W.waterTime;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 wp0 = modelMatrix * vec4(position, 1.0);
         transformed.y += sin(wp0.x * 0.7 + uTime * 1.3) * 0.06 + sin(wp0.z * 0.45 - uTime * 1.7) * 0.07 + sin((wp0.x + wp0.z) * 1.4 + uTime * 2.3) * 0.03;`);
    };
    const mesh = new T.Mesh(geo, m); mesh.receiveShadow = true; scene.add(mesh);
  }

  // ---------------- 合并静态网格（大幅减少 draw call） ----------------
  function mergeStatic(root, scene) {
    root.updateMatrixWorld(true);
    const buckets = new Map(), nonIdx = new Map();
    const v = new T.Vector3(), n = new T.Vector3(), nm = new T.Matrix3(), wp = new T.Vector3();
    root.traverse((o) => {
      if (!o.isMesh) return;
      wp.setFromMatrixPosition(o.matrixWorld);
      const key = o.material.uuid + '|' + Math.floor(wp.x / 45) + ',' + Math.floor(wp.z / 45) + '|' + (o.castShadow ? 1 : 0);
      let b = buckets.get(key);
      if (!b) { b = { mat: o.material, cast: o.castShadow, list: [], count: 0 }; buckets.set(key, b); }
      let geo = nonIdx.get(o.geometry.uuid);
      if (!geo) { geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry; nonIdx.set(o.geometry.uuid, geo); }
      // 每个物体的“长轴”（世界方向）和随机种子：木纹 / 树皮沿长轴走，种子让每块板、每丛草颜色略有不同
      if (!geo.boundingBox) geo.computeBoundingBox();
      const bs = geo.boundingBox.getSize(v), ex = [0, 1, 2].map((k) => bs.getComponent(k) * new T.Vector3().setFromMatrixColumn(o.matrixWorld, k).length());
      const ai = ex[0] > ex[1] ? (ex[0] > ex[2] ? 0 : 2) : (ex[1] > ex[2] ? 1 : 2);
      const axis = new T.Vector3().setFromMatrixColumn(o.matrixWorld, ai).normalize();
      const seed = (Math.sin(wp.x * 12.9898 + wp.z * 78.233 + wp.y * 37.719) * 43758.5453) % 1;
      b.list.push({ geo, m: o.matrixWorld.clone(), axis, seed: Math.abs(seed) }); b.count += geo.attributes.position.count;
    });
    for (const b of buckets.values()) {
      const pos = new Float32Array(b.count * 3), nor = new Float32Array(b.count * 3), axs = new Float32Array(b.count * 3), sd = new Float32Array(b.count); let off = 0;
      for (const it of b.list) {
        const pa = it.geo.attributes.position, na = it.geo.attributes.normal; nm.getNormalMatrix(it.m);
        for (let i = 0; i < pa.count; i++, off++) {
          v.fromBufferAttribute(pa, i).applyMatrix4(it.m); pos[off * 3] = v.x; pos[off * 3 + 1] = v.y; pos[off * 3 + 2] = v.z;
          n.fromBufferAttribute(na, i).applyMatrix3(nm).normalize(); nor[off * 3] = n.x; nor[off * 3 + 1] = n.y; nor[off * 3 + 2] = n.z;
          axs[off * 3] = it.axis.x; axs[off * 3 + 1] = it.axis.y; axs[off * 3 + 2] = it.axis.z; sd[off] = it.seed;
        }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3));
      g.setAttribute('aAxis', new T.BufferAttribute(axs, 3)); g.setAttribute('aSeed', new T.BufferAttribute(sd, 1));
      g.computeBoundingSphere();
      const mesh = new T.Mesh(g, b.mat); mesh.castShadow = b.cast; mesh.receiveShadow = true; scene.add(mesh);
    }
  }

  // ---------------- 建筑（无顶废墟，可进入） ----------------
  function building(root, cx, cz, w, d, h, door, rnd) {
    const wm = wmat(['#7d756a', '#8a7f6e', '#6f6a63', '#7a6a5a', '#8b8478', '#6a5d52'][(rnd() * 6) | 0], { surf: 'plaster' });
    const trim = wmat('#4d4842', { surf: 'plaster' }), dark = wmat('#1c1d1f');
    H.box(root, w, 0.08, d, wmat(['#5a544c', '#4e4a44', '#5c5040'][(rnd() * 3) | 0], { surf: 'stone', moss: 0.3 }), cx, 0.04, cz).castShadow = false;
    const t = 0.4, x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const walls = [['N', x0, z0, x1, z0], ['S', x0, z1, x1, z1], ['W', x0, z0, x0, z1], ['E', x1, z0, x1, z1]];
    for (const [side, ax, az, bx, bz] of walls) {
      const horiz = az === bz, L = horiz ? bx - ax : bz - az;
      const segs = [];
      if (side === door) { const gap = 2.8, mid = L / 2 + (rnd() - 0.5) * (L - 7); segs.push([0, mid - gap / 2], [mid + gap / 2, L]); }
      else if (rnd() < 0.3) { const gap = 1.8, mid = 2 + rnd() * (L - 4); segs.push([0, mid - gap / 2], [mid + gap / 2, L]); P.rubble(root, horiz ? ax + mid : ax, horiz ? az : az + mid, 5, rnd); }
      else segs.push([0, L]);
      for (const [s0, s1] of segs) {
        let s = s0;
        while (s < s1 - 0.05) {
          const e = Math.min(s1, s + 1.6 + rnd() * 2.4);
          const hh = h * (0.5 + rnd() * 0.5), len = e - s, mid = (s + e) / 2;
          const px = horiz ? ax + mid : ax, pz = horiz ? az : az + mid;
          H.box(root, horiz ? len : t, hh, horiz ? t : len, wm, px, hh / 2, pz);
          H.box(root, horiz ? len : t + 0.06, 0.12, horiz ? t + 0.06 : len, trim, px, Math.min(hh, 0.9) - 0.1, pz);
          if (hh > 2.3 && len > 1.6 && rnd() < 0.6) H.box(root, horiz ? Math.min(1.2, len * 0.6) : t + 0.04, 0.85, horiz ? t + 0.04 : Math.min(1.2, len * 0.6), dark, px, 1.7, pz);
          addBox(px - (horiz ? len / 2 : t / 2), px + (horiz ? len / 2 : t / 2), pz - (horiz ? t / 2 : len / 2), pz + (horiz ? t / 2 : len / 2));
          s = e;
        }
      }
    }
    // 室内
    for (let i = 0; i < 3; i++) P.rubble(root, cx + (rnd() - 0.5) * (w - 3), cz + (rnd() - 0.5) * (d - 3), 4, rnd);
    if (rnd() < 0.7) {
      const sx = cx + (rnd() < 0.5 ? -1 : 1) * (w / 2 - 0.8), sz = cz + (rnd() - 0.5) * (d - 4);
      P.shelf(root, sx, sz, Math.PI / 2); addBox(sx - 0.3, sx + 0.3, sz - 1, sz + 1);
    }
    if (rnd() < 0.6) { const tx = cx + (rnd() - 0.5) * 3, tz = cz + (rnd() - 0.5) * 2; P.table(root, tx, tz, rnd() * 3); addCircle(tx, tz, 0.9, false); }
    W.buildings.push({ cx, cz, w, d });
  }

  // =====================================================================
  //                               构建世界
  // =====================================================================
  W.build = function (scene) {
    const rnd = mulberry(20240611);
    const root = new T.Group();
    buildGround(scene); buildWater(scene);

    const crateSpots = [];
    const addCrate = (x, z, rare) => crateSpots.push({ x, z, rare: !!rare, rot: rnd() * 6 });

    // ===== 基地围栏 =====
    const fenceSeg = (x1, z1, x2, z2) => {
      P.fence(root, x1, z1, x2, z2, rnd);
      addBox(Math.min(x1, x2) - 0.2, Math.max(x1, x2) + 0.2, Math.min(z1, z2) - 0.2, Math.max(z1, z2) + 0.2, false);
    };
    const wallSeg = (x1, z1, x2, z2) => {
      P.metalWall(root, x1, z1, x2, z2, rnd);
      addBox(Math.min(x1, x2) - 0.25, Math.max(x1, x2) + 0.25, Math.min(z1, z2) - 0.25, Math.max(z1, z2) + 0.25, true);
    };
    const B = W.base;
    fenceSeg(B.minX, B.minZ, -3, B.minZ); fenceSeg(3, B.minZ, B.maxX - 0.3, B.minZ);
    fenceSeg(B.minX, B.maxZ, -3, B.maxZ); fenceSeg(3, B.maxZ, B.maxX - 0.3, B.maxZ);
    fenceSeg(B.minX, B.minZ, B.minX, -3); fenceSeg(B.minX, 3, B.minX, B.maxZ);
    wallSeg(B.maxX, B.minZ, B.maxX, -3.2); wallSeg(B.maxX, 3.2, B.maxX, B.maxZ);
    // 门口沙袋
    P.sandbags(root, -6.5, -20.5, Math.PI / 2, 3, rnd); addBox(-6.7, -3.6, -20.9, -20.1, false);
    P.sandbags(root, 3.5, -20.5, Math.PI / 2, 3, rnd); addBox(3.3, 6.4, -20.9, -20.1, false);
    P.sandbags(root, -6.5, 20.5, Math.PI / 2, 3, rnd); addBox(-6.7, -3.6, 20.1, 20.9, false);
    P.sandbags(root, 26.5, 3.5, 0, 3, rnd); addBox(26.1, 26.9, 3.3, 6.5, false);
    P.sandbags(root, 26.5, -6.5, 0, 3, rnd); addBox(26.1, 26.9, -6.7, -3.5, false);

    // 门口火把：每个门两根，只有一根带点光源（灯放在门中间，省灯）
    const torchPair = (ax, az, bx, bz) => {
      const lx = (ax + bx) / 2, lz = (az + bz) / 2;
      P.torch(root, ax, az); addCircle(ax, az, 0.18);
      P.torch(root, bx, bz); addCircle(bx, bz, 0.18);
      W.fires.push({ x: ax, y: 2.08, z: az, lx, lz, base: 13, kind: 'torch', flames: true, fs: 0.7 });
      W.fires.push({ x: bx, y: 2.08, z: bz, base: 0, kind: 'torch', flames: true, fs: 0.7, light: false });
    };
    torchPair(-3.6, B.minZ - 0.7, 3.6, B.minZ - 0.7);
    torchPair(-3.6, B.maxZ + 0.7, 3.6, B.maxZ + 0.7);
    torchPair(B.minX - 0.7, -3.6, B.minX - 0.7, 3.6);
    torchPair(B.maxX + 0.8, -3.8, B.maxX + 0.8, 3.8);

    // ===== 菜地 =====
    const kinds = ['pumpkin', 'pumpkin', 'cabbage', 'pumpkin', 'tomato', 'cabbage'];
    let ki = 0;
    for (const px of [-17.5, -10.5]) for (const pz of [-11, -3.5, 4]) {
      const kind = kinds[ki++];
      P.cropBed(root, px, pz, 5, 5, kind, rnd);
      addBox(px - 2.55, px + 2.55, pz - 2.55, pz + 2.55, false);
      const crops = [];
      for (const ox of [-1.2, 1.2]) for (const oz of [-1.2, 1.2]) crops.push({ x: px + ox, z: pz + oz, grown: true, t: 0 });
      const plot = { type: 'plot', x: px, z: pz, r: 4.2, kind, crops };
      W.plots.push(plot); W.interact.push(plot);
    }
    // ===== 熔炉 / 工作台 / 储水塔 / 帐篷 =====
    const furnace = (x, z, rot) => {
      P.furnace(root, x, z, rot); addBox(x - 0.95, x + 0.95, z - 0.8, z + 0.8);
      const fx = x + Math.sin(rot) * 0.9, fz = z + Math.cos(rot) * 0.9;
      W.fires.push({ x: fx, y: 1.0, z: fz, base: 14, kind: 'furnace' });
      W.smokes.push({ x: x + Math.cos(rot) * 0.3 - Math.sin(rot) * 0.2, y: 4.1, z: z - Math.sin(rot) * 0.3 - Math.cos(rot) * 0.2, t: 0 });
    };
    furnace(-3, -9, 0); furnace(-3, 8, Math.PI);
    P.workbench(root, 9, -10, 0); addBox(7.6, 10.4, -10.7, -9.4);
    W.bench = { type: 'bench', x: 9, z: -9, r: 2.8 }; W.interact.push(W.bench);
    P.stackCrates(root, 12.5, -11, 0.2, rnd); addBox(11.9, 14.3, -11.7, -10.2);
    P.waterTower(root, 17, -11); for (const sx of [-1, 1]) for (const sz of [-1, 1]) addCircle(17 + sx * 1.1, -11 + sz * 1.1, 0.25, false);
    addCircle(18.6, -9.6, 0.5);
    W.tower = { type: 'tower', x: 17, z: -11, r: 3.2, cd: 0 }; W.interact.push(W.tower);
    P.tent(root, 15, 11, 0.25, '#5a5f3e'); addCircle(15, 11, 1.6);
    P.tent(root, 6, 13, -0.15, '#7a6a48'); addCircle(6, 13, 1.6);
    P.generator(root, 20, 4, Math.PI / 2); addBox(19.5, 20.5, 3.2, 4.8);
    P.table(root, 1, -1, 0.1); addCircle(1, -1, 1.0, false);
    P.barrel(root, 21, 9, '#2f4f7a'); addCircle(21, 9, 0.38);
    P.barrel(root, 21.9, 9.6, '#3e5a3a'); addCircle(21.9, 9.6, 0.38);
    P.barrel(root, -21.5, 14, '#7a4a2a'); addCircle(-21.5, 14, 0.38);
    P.barrel(root, -6, -15, '#2f4f7a', true);
    const fireBarrel = (x, z) => { P.fireBarrel(root, x, z); addCircle(x, z, 0.4); W.fires.push({ x, y: 0.95, z, base: 18, kind: 'barrel', flames: true }); };
    fireBarrel(5, -15.5); fireBarrel(-5, 15.5); fireBarrel(21.3, -1.2);
    P.stackCrates(root, -21.5, -15.5, 0, rnd); addBox(-22, -19.5, -16.2, -14.7);
    // 基地内补给箱
    addCrate(12.2, 6.8, false);

    // ===== 码头 / 挖掘机 =====
    P.dock(root, W.dock.minX, W.dock.maxX, W.dock.minZ, W.dock.maxZ, rnd);
    P.boat(root, -62, 6, 0.3);
    P.excavator(root, -38, 12, -2.0); addCircle(-38, 12, 2.6);
    P.barrel(root, -44, -8, '#7a4a2a'); addCircle(-44, -8, 0.38);
    P.barrel(root, -43.2, -8.6, '#3e5a3a', true);
    fireBarrel(-44, -1.5);
    addCrate(-55, -4, false);
    P.tire(root, -40, -6, rnd); P.tire(root, -40.5, -5.3, rnd);

    // ===== 城镇 =====
    for (let z = -94; z < 95; z += 7) H.box(root, 0.2, 0.02, 3, wmat('#c8a640', { surf: 'paint' }), 55, 0.03, z).castShadow = false;
    const bdefs = [
      [37, -40, 14, 12, 'E'], [38, -70, 12, 11, 'E'], [37, 40, 14, 12, 'E'], [38, 72, 12, 12, 'E'], [37, -15, 11, 10, 'E'],
      [75, -62, 16, 14, 'W'], [74, -25, 14, 12, 'W'], [76, 15, 16, 14, 'W'], [74, 52, 14, 12, 'W'], [78, 84, 14, 10, 'W'], [76, -88, 14, 10, 'W'],
    ];
    bdefs.forEach(([x, z, w, d, door], i) => {
      building(root, x, z, w, d, 3.6, door, rnd);
      addCrate(x + (rnd() - 0.5) * (w - 4), z + (rnd() - 0.5) * (d - 4), i % 3 === 1);
    });
    const carCols = ['#7a2e24', '#3d5566', '#8a8070', '#4a5a3a', '#6a5a2a', '#5a3a5a', '#9a9a90'];
    const cars = [[53, -78, 0.15], [57.5, -50, 3.05], [52.5, -22, 0.35], [58, 24, 3.3], [54, 47, -0.2], [57, 70, 2.9], [42, 1.5, 1.6], [52, 88, 0.45], [61, -5, 1.2], [47, -88, 2.3]];
    for (const [x, z, r] of cars) {
      P.car(root, x, z, r, carCols[(rnd() * carCols.length) | 0], rnd);
      const ax = Math.sin(r) * 1.15, az = Math.cos(r) * 1.15;
      addCircle(x + ax, z + az, 1.05); addCircle(x - ax, z - az, 1.05); addCircle(x, z, 1.05);
    }
    for (let i = 0; i < 14; i++) { const z = -90 + i * 13.5; P.streetLamp(root, 48.8, z, 0); addCircle(48.8, z, 0.2); }
    fireBarrel(51, 6);
    addCrate(61.5, 10, true);
    for (let i = 0; i < 40; i++) { const x = 30 + rnd() * 60, z = -90 + rnd() * 180; if (Math.abs(x - 55) < 6) continue; P.rubble(root, x, z, 3, rnd); }
    for (let i = 0; i < 12; i++) { const x = 50 + rnd() * 10, z = -90 + rnd() * 180; P.tire(root, x, z, rnd); }
    for (let i = 0; i < 14; i++) {
      const x = 47 + rnd() * 16, z = -90 + rnd() * 180;
      if (Math.abs(z) < 6) continue;
      P.barrel(root, x, z, ['#7a4a2a', '#2f4f7a', '#3e5a3a'][(rnd() * 3) | 0], rnd() < 0.3); addCircle(x, z, 0.38);
    }

    // ===== 野外补给箱 =====
    [[-30, -45], [-10, -62], [15, -50], [-35, 40], [5, 55], [22, 78], [-22, 82], [-40, -80], [10, -86], [30, 30], [-28, 64], [28, -30], [88, 0], [-12, 30]]
      .forEach(([x, z], i) => addCrate(x, z, i % 4 === 3));
    // 检查点：几个军用箱放在空地
    addCrate(-36, -24, true);

    // ===== 植被 =====
    const nearCrate = (x, z, r) => crateSpots.some((c) => Math.hypot(c.x - x, c.z - z) < r);
    const inBaseZone = (x, z, m) => x > B.minX - m && x < B.maxX + m && z > B.minZ - m && z < B.maxZ + m;
    const onRoad = (x, z) => Math.abs(x - 55) < 9 || (x > 22 && x < 52 && Math.abs(z) < 6);
    const inTown = (x, z) => x > 28 && x < 92 && bdefs.some(([bx, bz, w, d]) => Math.abs(x - bx) < w / 2 + 2.5 && Math.abs(z - bz) < d / 2 + 2.5);
    const nearTrail = (x, z) => (z < -16 && Math.abs(x - 3 * Math.sin(z * 0.08)) < 3) || (z > 16 && Math.abs(x + 4 * Math.sin(z * 0.07)) < 3) || (x < -22 && x > -50 && Math.abs(z + 4 + 2 * Math.sin(x * 0.2)) < 3);
    const dockZone = (x, z) => x < -30 && z > -14 && z < 20;
    let trees = 0;
    for (let i = 0; i < 3200 && trees < 520; i++) {
      const x = -48 + rnd() * 144, z = -98 + rnd() * 196;
      const dw = Math.abs(x - W.riverX(z));
      if (dw < W.RH + 3) continue;
      if (inBaseZone(x, z, 7) || onRoad(x, z) || inTown(x, z) || nearTrail(x, z) || dockZone(x, z) || nearCrate(x, z, 3.5)) continue;
      const edge = Math.abs(z) > 86 || x > 88;
      const dens = fbm(x * 0.035 + 3, z * 0.035);
      if (!edge && dens < 0.47) continue;
      if (x > 28 && x < 88 && !edge && rnd() < 0.85) continue;
      const s = 0.9 + rnd() * 0.7;
      if (rnd() < 0.1) { P.deadTree(root, x, z, s, rnd); addCircle(x, z, 0.25 * s); }
      else { P.pine(root, x, z, s, rnd); addCircle(x, z, 0.3 * s); }
      trees++;
    }
    // 河对岸森林（仅装饰）
    for (let i = 0; i < 260; i++) {
      const z = -110 + rnd() * 220, x = W.riverX(z) - W.RH - 3 - rnd() * 40;
      P.pine(root, x, z, 1 + rnd() * 0.7, rnd);
    }
    for (let i = 0; i < 90; i++) {
      const x = -46 + rnd() * 140, z = -95 + rnd() * 190;
      if (Math.abs(x - W.riverX(z)) < W.RH + 1 || inBaseZone(x, z, 2) || onRoad(x, z) || inTown(x, z) || nearCrate(x, z, 2.5)) continue;
      const s = 0.6 + rnd() * 1.4; P.rock(root, x, z, s, rnd); if (s > 1.1) addCircle(x, z, 0.55 * s);
    }
    for (let i = 0; i < 260; i++) {
      const x = -46 + rnd() * 140, z = -95 + rnd() * 190;
      if (Math.abs(x - W.riverX(z)) < W.RH + 1 || inBaseZone(x, z, 1) || onRoad(x, z) || inTown(x, z)) continue;
      P.bush(root, x, z, 0.7 + rnd() * 0.7, rnd);
    }
    for (let i = 0, nG = G.lowSpec ? 1100 : 2400; i < nG; i++) {
      const x = -48 + rnd() * 144, z = -96 + rnd() * 192;
      if (Math.abs(x - W.riverX(z)) < W.RH + 0.5 || inBaseZone(x, z, 2) || onRoad(x, z) || inTown(x, z)) continue;
      if (vnoise(x * 0.15, z * 0.15) < 0.35) continue;
      P.grass(root, x, z, rnd);
    }
    // 河边芦苇
    for (let i = 0, nR = G.lowSpec ? 140 : 300; i < nR; i++) {
      const z = -95 + rnd() * 190, x = W.riverX(z) + W.RH + 0.6 + rnd() * 2.5;
      if (inDock(x, z)) continue;
      P.grass(root, x, z, rnd);
    }

    mergeStatic(root, scene);

    // ===== 动态物体：补给箱 / 作物 =====
    for (const c of crateSpots) {
      const mesh = G.Models.crate(c.rare);
      mesh.position.set(c.x, 0, c.z); mesh.rotation.y = c.rot; scene.add(mesh);
      addCircle(c.x, c.z, 0.62);
      const cr = { type: 'crate', x: c.x, z: c.z, r: 2.0, rare: c.rare, mesh, opened: false, t: 0 };
      W.crates.push(cr); W.interact.push(cr);
    }
    for (const p of W.plots) for (const c of p.crops) {
      c.mesh = G.Models.crop(p.kind); c.mesh.position.set(c.x, 0.36, c.z); c.mesh.rotation.y = rnd() * 6; scene.add(c.mesh);
    }
    for (const f of W.fires) if (f.flames) { f.mesh = G.Models.flames(); f.mesh.position.set(f.x, (f.y || 0.95) - 0.03, f.z); if (f.fs) f.mesh.scale.multiplyScalar(f.fs); scene.add(f.mesh); }

    buildFlow();
    W.ff = FF;
  };
})(window.G);
