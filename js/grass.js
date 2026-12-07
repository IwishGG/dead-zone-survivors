// ===================== 草地：跟随镜头的一整片草丛 =====================
// 参考图 3 的“厚草地”。做法：
//   · 一个静态网格里放 N×N 个草丛（每丛 3 片草叶），草丛只记自己在格子里的局部编号；
//   · 顶点着色器把格子原点吸附到镜头附近的世界网格上 → 世界坐标 = 原点 + 编号 × 间距 + 哈希抖动。
//     抖动、朝向、高度都用“世界格子坐标”做哈希，所以镜头移动时草不会游动；
//   · 哪里长草由一张 1m/像素 的遮罩贴图决定（沥青、泥地、人行道、河、房子里都不长），边缘按距离渐隐；
//   · 法线统一朝上（风格化草地的常用做法：整片草亮度一致，不会因为叶片朝向出现碎噪点），根部压暗、叶尖偏黄。
(function (G) {
  const T = THREE;
  const Grass = (G.Grass = {});
  const X0 = -155, Z0 = -170, SZ = 340; // 与地面网格一致

  Grass.build = function (scene) {
    const W = G.World;
    const low = !!G.lowSpec;
    const N = low ? 96 : 136, SP = low ? 0.7 : 0.52; // 每边草丛数、间距（米）→ 覆盖约 67–71m 见方（标准视角画面约 33m 宽）
    // ---- 遮罩：R = 密度，G = 高度系数 ----
    const R = SZ, data = new Uint8Array(R * R * 4);
    const inHouse = (x, z) => W.buildings.some((b) => Math.abs(x - b.cx) < b.w / 2 + 0.6 && Math.abs(z - b.cz) < b.d / 2 + 0.6);
    for (let j = 0; j < R; j++) for (let i = 0; i < R; i++) {
      const x = X0 + i + 0.5, z = Z0 + j + 0.5;
      const sf = W.groundSurf(x, z);
      let d = (1 - sf[0]) * (1 - sf[1]) * (1 - sf[3]);
      if (d > 0.02) {
        if (Math.abs(x - W.riverX(z)) < W.RH + 2.5) d = 0;
        else if (inHouse(x, z)) d = 0;
        else if (W.cellOf(x, z) >= 0 && W.cellBlocked(x, z)) d *= 0.35;
      }
      const n = W.noise(x * 0.09, z * 0.09), n2 = W.noise(x * 0.31 + 7, z * 0.31);
      d *= 0.55 + 0.45 * n;
      const k = (j * R + i) * 4;
      data[k] = Math.round(Math.min(1, d) * 255);
      data[k + 1] = Math.round((0.45 + 0.55 * n2) * 255);
      data[k + 3] = 255;
    }
    const mask = new T.DataTexture(data, R, R, T.RGBAFormat);
    mask.magFilter = mask.minFilter = T.LinearFilter; mask.needsUpdate = true;

    // ---- 几何：N×N 丛 × 3 片叶（每片 1 个三角形）----
    const BL = low ? 4 : 5, cnt = N * N * BL * 3;
    const pos = new Float32Array(cnt * 3), cell = new Float32Array(cnt * 2), bl = new Float32Array(cnt * 2);
    let v = 0;
    for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) for (let b = 0; b < BL; b++) {
      // 局部叶片形状：宽 1、高 1 的三角形（着色器里再按哈希缩放/旋转）
      const tri = [[-0.5, 0], [0.5, 0], [0, 1]];
      for (const [px, py] of tri) {
        pos[v * 3] = px; pos[v * 3 + 1] = py; pos[v * 3 + 2] = 0;
        cell[v * 2] = ix; cell[v * 2 + 1] = iz;
        bl[v * 2] = b; bl[v * 2 + 1] = py;
        v++;
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('aCell', new T.BufferAttribute(cell, 2));
    geo.setAttribute('aBl', new T.BufferAttribute(bl, 2));
    geo.boundingSphere = new T.Sphere(new T.Vector3(), 1e5);

    const U = Grass.u = {
      uOrigin: { value: new T.Vector2() }, uCenter: { value: new T.Vector2() }, uSp: { value: SP }, uHalf: { value: N * SP * 0.5 },
      uMask: { value: mask }, uMaskO: { value: new T.Vector2(X0, Z0) }, uMaskS: { value: SZ },
      uTime: W.waterTime, uPush: { value: [new T.Vector3(0, 0, -1), new T.Vector3(0, 0, -1), new T.Vector3(0, 0, -1), new T.Vector3(0, 0, -1)] },
    };
    const m = new T.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, metalness: 0, side: T.DoubleSide });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec2 aCell, aBl; uniform vec2 uOrigin, uCenter, uMaskO; uniform float uSp, uHalf, uMaskS, uTime; uniform sampler2D uMask; uniform vec3 uPush[4];
          varying float vH; varying vec3 vGCol;
          float gh1(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
        .replace('#include <begin_vertex>', `
          vec2 wc = floor(uOrigin / uSp) + aCell;              // 世界格子坐标（整数）
          float h1 = gh1(wc), h2 = gh1(wc + 17.3), h3 = gh1(wc + aBl.x * 5.7 + 3.1);
          vec2 base = (wc + vec2(h1, h2)) * uSp;               // 丛中心（世界）
          base += (vec2(gh1(wc + aBl.x * 2.3), gh1(wc + aBl.x * 9.1)) - 0.5) * uSp * 0.9;
          vec4 mk = texture2D(uMask, (base - uMaskO) / uMaskS);
          float fade = 1.0 - smoothstep(uHalf * 0.8, uHalf * 0.98, length(base - uCenter));
          float dens = mk.r * fade;
          float alive = step(h3 * 0.92 + 0.04, dens);           // 密度低的地方随机少长几丛
          float hgt = (0.24 + 0.26 * gh1(wc + aBl.x * 1.7)) * (0.55 + 0.6 * mk.g) * alive * smoothstep(0.0, 0.35, dens);
          float ang = h1 * 6.2831 + aBl.x * 2.1;
          vec2 dir = vec2(cos(ang), sin(ang));
          float wdt = 0.19 + 0.09 * h2;
          // 风：大尺度阵风 + 小抖动，叶尖动得多
          float gust = sin(uTime * 1.3 + base.x * 0.25 + base.y * 0.18) * 0.5 + sin(uTime * 2.7 + base.x * 0.9) * 0.2;
          vec2 bend = (vec2(0.55, 0.3) * (0.35 + gust) + (vec2(h2, h1) - 0.5) * 0.6) * position.y * position.y * hgt;
          // 踩踏：玩家 / 丧尸脚边的草向外压倒、变矮（uPush: xy = 位置, z = 半径）
          for (int i = 0; i < 4; i++) {
            vec2 dp = base - uPush[i].xy; float dd = length(dp), pr = uPush[i].z;
            float pk = pr > 0.0 ? 1.0 - smoothstep(pr * 0.4, pr, dd) : 0.0;
            bend += normalize(dp + 1e-4) * pk * 0.5 * position.y * hgt; hgt *= 1.0 - pk * 0.55;
          }
          vec3 transformed = vec3(base.x + dir.x * position.x * wdt + bend.x, position.y * hgt, base.y + dir.y * position.x * wdt + bend.y);
          vH = position.y;
          vGCol = mix(vec3(0.3, 0.42, 0.15), vec3(0.4, 0.48, 0.17), h2) * (0.9 + 0.2 * mk.g);`)
        .replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix * vec4(transformed, 1.0); gl_Position = projectionMatrix * mvPosition;')
        .replace('#include <worldpos_vertex>', 'vec4 worldPosition = vec4(transformed, 1.0);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n varying float vH; varying vec3 vGCol;')
        // 双面渲染时背面会把法线翻成朝下 → 半数草叶发黑；统一用世界“上”方向
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
          normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb = vGCol * mix(0.74, 1.02, smoothstep(0.0, 0.85, vH));          // 根部压暗（自遮挡）
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.35, 1.22, 0.7), smoothstep(0.6, 1.0, vH) * 0.16); // 叶尖略偏黄（远景下太亮会变成闪烁的噪点）`);
    };
    m.customProgramCacheKey = () => 'grass';
    const mesh = new T.Mesh(geo, m);
    mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false;
    // 阴影深度用的材质也要走同样的变换（这里不投影，只接收，所以不需要）
    scene.add(mesh);
    Grass.mesh = mesh;
  };

  // pushers: [[x, z, 半径], ...]（最多 4 个）
  Grass.update = function (cx, cz, pushers) {
    if (!Grass.u) return;
    const u = Grass.u, half = u.uHalf.value;
    for (let i = 0; i < 4; i++) { const p = pushers && pushers[i]; u.uPush.value[i].set(p ? p[0] : 0, p ? p[1] : 0, p ? p[2] : -1); }
    u.uOrigin.value.set(cx - half, cz - half);
    u.uCenter.value.set(cx, cz);
  };
})(window.G);
