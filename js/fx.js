// ===================== 氛围特效 =====================
// 飘落的灰烬 / 尘埃、手电体积光束、掉落物光柱。都是自写 shader，无贴图。
(function (G) {
  const T = THREE;
  const FX = (G.FX = {});
  const uTime = { value: 0 };
  FX.time = uTime;

  // ---------- 灰烬：围绕镜头无限循环的点精灵 ----------
  let ash, ashMat;
  function makeAsh(scene) {
    const N = G.lowSpec ? 260 : 700;
    const pos = new Float32Array(N * 3), seed = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = Math.random() * 70; pos[i * 3 + 1] = Math.random() * 16; pos[i * 3 + 2] = Math.random() * 50;
      seed[i * 4] = Math.random(); seed[i * 4 + 1] = Math.random(); seed[i * 4 + 2] = Math.random(); seed[i * 4 + 3] = Math.random();
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(pos, 3));
    geo.setAttribute('seed', new T.BufferAttribute(seed, 4));
    ashMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime, uCenter: { value: new T.Vector3() }, uPR: { value: 1 }, uColor: { value: new T.Color('#d8d2c6') }, uAlpha: { value: 0.5 }, uFlash: { value: new T.Vector4(0, 0, 0, 0) }, uFlashDir: { value: new T.Vector2(0, 1) } },
      vertexShader: `
        attribute vec4 seed; uniform float uTime, uPR; uniform vec3 uCenter; uniform vec4 uFlash; uniform vec2 uFlashDir;
        varying float vA; varying float vLit;
        void main(){
          vec3 size = vec3(70.0, 16.0, 50.0);
          vec3 vel = vec3(0.35 + seed.x * 0.4, -(0.35 + seed.y * 0.5), 0.15 + seed.z * 0.2);
          vec3 p = position + vel * uTime;
          p.x += sin(uTime * (0.6 + seed.w) + seed.x * 40.0) * 0.6;
          p.z += cos(uTime * (0.5 + seed.z) + seed.y * 40.0) * 0.6;
          vec3 base = uCenter - size * vec3(0.5, 0.0, 0.5);
          p = mod(p - base, size) + base;
          // 手电照到的灰烬会亮起来（夜里特别好看）
          vec2 rel = p.xz - uFlash.xy; float dl = length(rel);
          float cone = smoothstep(0.82, 0.95, dot(rel / max(dl, 1e-3), uFlashDir)) * smoothstep(13.0, 2.0, dl);
          vLit = cone * uFlash.z;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (1.6 + seed.w * 2.2) * uPR * (32.0 / -mv.z) * (1.0 + vLit * 0.6);
          // 两端（顶部生成 / 落地）淡入淡出
          vA = smoothstep(0.0, 1.5, p.y) * smoothstep(16.0, 12.0, p.y) * (0.45 + seed.x * 0.55);
        }`,
      fragmentShader: `
        uniform vec3 uColor; uniform float uAlpha; varying float vA; varying float vLit;
        void main(){
          vec2 c = gl_PointCoord - 0.5; float d = length(c);
          float a = smoothstep(0.5, 0.15, d) * vA * (uAlpha + vLit * 0.8);
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor * (1.0 + vLit * 5.0), a);
        }`,
    });
    ash = new T.Points(geo, ashMat); ash.frustumCulled = false; ash.renderOrder = 5;
    scene.add(ash);
  }

  // ---------- 手电体积光束 ----------
  // 改编自 glsl-studies volumes/07 searchlight：视线与圆锥解析求交，在锥内短步进积分。
  //   双瓣轮廓：一圈柔和外晕 + 明亮内核；Henyey–Greenstein 前向散射（逆着光看更亮）；
  //   随距离平方衰减；落到地面以下的部分截掉；尘埃用世界坐标噪声，转身时不会跟着“游”。
  let beam, beamMat;
  const BEAM_L = 13, BEAM_A = 0.42;
  const cosS = (a) => Math.cos(a).toFixed(5);
  function makeBeam(scene) {
    const K = Math.tan(BEAM_A), N = G.lowSpec ? 6 : 10;
    const geo = new T.ConeGeometry(K * BEAM_L, BEAM_L, 32, 1, true); geo.translate(0, -BEAM_L / 2, 0);
    beamMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.FrontSide,
      uniforms: { uI: { value: 0 }, uColor: { value: new T.Color('#fff0d0') }, uTime,
        uCamL: { value: new T.Vector3() }, uRot: { value: new T.Matrix3() }, uOrigin: { value: new T.Vector3() } },
      vertexShader: `varying vec3 vL; void main(){ vL = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform float uI, uTime; uniform vec3 uColor, uCamL, uOrigin; uniform mat3 uRot; varying vec3 vL;
        ${GLSL_LIB}
        const float K2 = ${(K * K).toFixed(5)}, L = ${BEAM_L.toFixed(1)};
        // HG 相函数（已乘 4π，各向同性时为 1）
        float hg(float mu, float g){ float d = 1.0 + g * g - 2.0 * g * mu; return (1.0 - g * g) / (d * sqrt(d)); }
        void main(){
          // 局部空间：灯在原点，光轴沿 -Y
          vec3 ro = uCamL, rd = normalize(vL - ro);
          float t0 = length(vL - ro);                     // 正面 = 进入点
          float A = rd.x * rd.x + rd.z * rd.z - K2 * rd.y * rd.y;
          float B = ro.x * rd.x + ro.z * rd.z - K2 * ro.y * rd.y;
          float C = ro.x * ro.x + ro.z * ro.z - K2 * ro.y * ro.y;
          A = abs(A) < 1e-5 ? 1e-5 : A;
          float s = sqrt(max(B * B - A * C, 0.0));
          float rHi = max((-B - s) / A, (-B + s) / A);
          float t1 = rHi > t0 + 1e-3 ? rHi : 1e4;          // 离开圆锥侧面
          if (rd.y < 0.0) t1 = min(t1, (-L - ro.y) / rd.y); // 锥底
          else t1 = min(t1, -ro.y / max(rd.y, 1e-5));      // 越过灯头
          vec3 up = vec3(uRot[0].y, uRot[1].y, uRot[2].y);  // 世界“上”在局部空间里的方向
          float gy = dot(up, rd);
          if (gy < 0.0) t1 = min(t1, -(uOrigin.y - 0.02 + dot(up, ro)) / gy); // 地面
          if (t1 <= t0) discard;
          float dt = (t1 - t0) / ${N}.0, j = hh(gl_FragCoord.xy);
          float acc = 0.0;
          for (int i = 0; i < ${N}; i++) {
            vec3 p = ro + rd * (t0 + (float(i) + j) * dt);
            float d = max(length(p), 1e-3), c = -p.y / d;
            float lobe = 0.24 * smoothstep(${cosS(BEAM_A)}, ${cosS(0.3)}, c) + 0.76 * smoothstep(${cosS(0.19)}, ${cosS(0.06)}, c);
            float att = smoothstep(0.25, 1.8, d) / (1.0 + d * d * 0.035) * (1.0 - smoothstep(L * 0.6, L, d));
            float ph = hg(dot(p / d, -rd), 0.35);
            vec3 wp = uOrigin + uRot * p;
            float dust = 0.5 + 0.9 * vn(wp.xz * 1.4 + vec2(wp.y * 0.9, -wp.y * 0.6) + uTime * vec2(0.22, 0.15));
            acc += lobe * att * ph * dust;
          }
          gl_FragColor = vec4(uColor * acc * dt * uI, 1.0);
        }`,
    });
    beam = new T.Mesh(geo, beamMat); beam.frustumCulled = false; beam.renderOrder = 6; beam.visible = false;
    scene.add(beam);
  }
  // 手电在地面上的光斑：同样的双瓣轮廓做成 SpotLight 的 cookie（投影贴图）
  FX.flashCookie = (function () {
    const S = 128, c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d'), img = g.createImageData(S, S);
    const ss = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const r = Math.hypot(x + 0.5 - S / 2, y + 0.5 - S / 2) / (S / 2);
      let I = 0.28 * (1 - ss(0.5, 0.98, r)) + 0.72 * (1 - ss(0.1, 0.4, r));
      I *= 1 + 0.05 * Math.sin(r * 46) * (1 - ss(0.25, 0.8, r));   // 反光碗留下的细环纹
      I += 0.1 * Math.exp(-(((r - 0.43) / 0.035) ** 2));          // 内核边缘一圈稍亮
      const o = (y * S + x) * 4;
      img.data[o] = Math.min(255, I * 255); img.data[o + 1] = Math.min(255, I * (0.97 - 0.04 * r) * 255); img.data[o + 2] = Math.min(255, I * (0.9 - 0.12 * r) * 255); img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return new T.CanvasTexture(c);
  })();

  // ---------- 掉落物光柱（按稀有度着色，HDR 进 Bloom） ----------
  const pillarGeo = new T.CylinderGeometry(0.1, 0.32, 3.2, 14, 1, true); pillarGeo.translate(0, 1.6, 0);
  const pillarMats = {};
  FX.pillarMat = function (hex, strength) {
    const key = hex + strength;
    if (pillarMats[key]) return pillarMats[key];
    return (pillarMats[key] = new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
      uniforms: { uTime, uColor: { value: new T.Color(hex).multiplyScalar(strength) } },
      vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV;
        void main(){ vY = position.y / 3.2; vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uTime; uniform vec3 uColor; varying float vY; varying vec3 vN; varying vec3 vV;
        void main(){
          float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);
          float a = (1.0 - vY) * (1.0 - vY) * edge * (0.75 + 0.25 * sin(uTime * 3.0 - vY * 8.0));
          gl_FragColor = vec4(uColor * a * 0.55, 1.0);
        }`,
    }));
  };
  FX.pillar = function (hex, strength) {
    const m = new T.Mesh(pillarGeo, FX.pillarMat(hex, strength));
    m.renderOrder = 6; m.frustumCulled = false;
    return m;
  };

  // ======================================================================
  // 以下三组效果的着色函数改编自 glsl-studies（MIT，github.com/gokayfem/glsl-studies）：
  //   Hoskins 无 sin 哈希、逐层旋转 fbm、muzzle flash 研究的黑体火焰色阶 / 射流 / 火花线段，
  //   volumes/14 soot_flame 的“火焰边缘更亮”轮廓。
  // ======================================================================
  const GLSL_LIB = `
    float hh(vec2 v){ vec3 p = fract(v.xyx * vec3(.1031, .1030, .0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
    float vn(vec2 p){ vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hh(i), hh(i + vec2(1.0, 0.0)), f.x), mix(hh(i + vec2(0.0, 1.0)), hh(i + 1.0), f.x), f.y); }
    float fbm(vec2 p){ mat2 m = mat2(1.73, 1.12, -1.12, 1.73); float v = 0.0, w = 0.53;
      for (int i = 0; i < 4; i++) { v += w * vn(p); p = m * p + vec2(9.4, 17.1); w *= 0.5; } return v; }
    vec3 blackbody(float t){ t = clamp(t, 0.0, 1.0);
      vec3 c = mix(vec3(0.50, 0.07, 0.006), vec3(1.85, 0.48, 0.035), smoothstep(0.0, 0.34, t));
      c = mix(c, vec3(3.40, 1.75, 0.32), smoothstep(0.28, 0.68, t));
      return mix(c, vec3(5.20, 4.00, 2.20), smoothstep(0.62, 1.0, t)); }`;
  FX.GLSL = GLSL_LIB; // 场景材质（锈蚀）也用这套噪声
  const VS_UV = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
  const addMat = (uniforms, frag) => new T.ShaderMaterial({ uniforms, vertexShader: VS_UV, fragmentShader: frag, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide });

  // ---------- 1. 火焰：面向镜头的 shader 片 ----------
  // 黑体色阶 + 噪声细丝 + 边缘更亮的“火焰壳” + 底部白热核心 + 顶端碎成火舌
  const flameGeo = new T.PlaneGeometry(1.0, 1.6).translate(0, 0.62, 0);
  FX.flame = function () {
    const m = new T.Mesh(flameGeo, addMat({ uTime, uSeed: { value: Math.random() * 10 }, uI: { value: 1 } }, `
      uniform float uTime, uSeed, uI; varying vec2 vUv;
      ${GLSL_LIB}
      void main(){
        float h = clamp(vUv.y, 0.0, 1.0), x = vUv.x - 0.5, t = uTime; // 插值可能略小于 0，pow(负数) = NaN
        float n1 = fbm(vec2(x * 2.6, h * 1.8 - t * 1.7) + uSeed * 7.0);
        float n2 = fbm(vec2(x * 5.2, h * 3.6 - t * 2.9) + n1 * 0.9 + uSeed * 3.0);
        x += (n1 - 0.5) * 0.24 * h + sin(t * 2.7 + uSeed * 6.0 + h * 3.0) * 0.035 * h;
        float width = mix(0.27, 0.03, pow(h, 0.85));
        float r = abs(x) / width;
        float flame = smoothstep(0.0, 0.3, 1.0 - r + 1.15 * (n2 - 0.5));
        flame *= smoothstep(0.0, 0.07, h) * (1.0 - smoothstep(0.42, 0.95, h + 0.38 * (0.5 - n2)));
        float e = (r - 0.62 - 0.3 * (n2 - 0.5)) / 0.3;
        float shell = 0.5 + 1.1 * exp(-e * e);          // 边缘那层更亮
        float temp = flame * (1.0 - h * 1.05) * (0.45 + 0.65 * n2);
        vec3 col = blackbody(temp) * flame * shell * 0.07;   // 夜间曝光 ×1.5 + Bloom，这里要压得很低
        float hc = h - 0.08;
        col += vec3(5.2, 4.0, 2.2) * exp(-(x * x) / 0.006 - hc * hc / 0.008) * 0.02;
        gl_FragColor = vec4(col * uI, 1.0);
      }`));
    m.renderOrder = 7; m.frustumCulled = false; m.scale.setScalar(1.3);
    return m;
  };

  // ---------- 2. 枪口火焰：射流核心 + 星芒 ----------
  const jetGeo = new T.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const starGeo = new T.PlaneGeometry(1, 1);
  const muzU = { uT: { value: 1 }, uSeed: { value: 0 }, uI: { value: 1 } };
  const jet = new T.Mesh(jetGeo, addMat(muzU, `
    uniform float uT, uSeed, uI; varying vec2 vUv;
    ${GLSL_LIB}
    void main(){
      float x = (vUv.x - 0.5) * 2.0, d = vUv.y;
      float n = vn(vec2(x * 3.0 + uSeed * 13.0, d * 6.0 - uSeed * 7.0));
      float jetR = mix(0.55, 0.1, d);
      float rr = (x + (n - 0.5) * 0.3 * d) / jetR;
      float core = exp(-rr * rr * 2.5);
      float shear = exp(-rr * rr * 0.6) * 0.35 * (0.6 + 0.8 * n);
      float cm = max(cos(d * 18.0 - uSeed * 6.0), 0.0);
      float mach = 0.7 + 0.5 * cm * cm;                 // 激波菱形节律
      float fade = smoothstep(0.0, 0.05, d) * (1.0 - smoothstep(0.55, 1.0, d));
      float life = 1.0 - uT;
      float temp = clamp((core * mach * 1.1 + shear * 0.5) * (1.1 - d * 0.6) * (0.4 + 0.6 * life), 0.0, 1.0);
      vec3 col = blackbody(temp) * (core * mach + shear) * fade;
      gl_FragColor = vec4(col * uI * life, 1.0);
    }`));
  const star = new T.Mesh(starGeo, addMat(muzU, `
    uniform float uT, uSeed, uI; varying vec2 vUv;
    void main(){
      vec2 p = (vUv - 0.5) * 2.0; float r = length(p);
      float a = atan(p.y, p.x) + uSeed * 6.2831853;
      float rays = pow(abs(cos(a * 3.0)), 12.0) * exp(-r * 4.0);
      rays += pow(abs(cos(a * 5.0 + 1.0)), 20.0) * exp(-r * 6.0) * 0.6;
      float core = exp(-r * r * 30.0), glow = exp(-r * 3.5) * 0.25;
      vec3 col = vec3(5.2, 4.0, 2.2) * core * 2.0 + vec3(3.4, 1.75, 0.32) * (rays * 1.6 + glow);
      float life = 1.0 - uT;
      gl_FragColor = vec4(col * life * life * uI * (1.0 - smoothstep(0.7, 1.0, r)), 1.0);
    }`));
  const muzGroup = new T.Group(); muzGroup.add(jet, star); muzGroup.visible = false;
  jet.renderOrder = star.renderOrder = 8; jet.frustumCulled = star.frustumCulled = false;
  const muz = { age: 1, life: 0.06, pos: new T.Vector3(), dir: new T.Vector3(), scale: 1 };
  FX.muzzle = {
    group: muzGroup,
    // pos：枪口世界坐标；rot：朝向（绕 Y）；scale：大小；life：持续秒数
    fire(pos, rot, scale, life) {
      muz.pos.copy(pos); muz.dir.set(Math.sin(rot), 0, Math.cos(rot)); muz.scale = scale; muz.life = life; muz.age = 0;
      muzU.uSeed.value = Math.random(); muzU.uI.value = 0.18 + Math.random() * 0.08; // 夜间曝光 ×2.5，HDR 值不用太高
      muzGroup.visible = true;
    },
  };

  // ---------- 3. 火花 / 火星：抛物线拉丝 ----------
  // 横向高斯核心 + 指数光晕；沿长度从橙红（尾）到白热（头）
  FX.streakGeo = new T.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const streakFrag = `
    uniform float uHot, uI; varying vec2 vUv;
    void main(){
      float x = (vUv.x - 0.5) * 2.0, s = vUv.y;
      float core = exp(-x * x * 9.0), halo = exp(-abs(x) * 3.0) * 0.3;
      float along = smoothstep(0.0, 0.45, s) * (1.0 - smoothstep(0.88, 1.0, s));
      vec3 c = mix(vec3(3.0, 0.78, 0.08), vec3(4.8, 3.6, 1.9), clamp(s * 0.75 * uHot + core * 0.25, 0.0, 1.0));
      gl_FragColor = vec4(c * (core * 1.1 + halo) * along * uI, 1.0);
    }`;
  FX.sparkMat = addMat({ uHot: { value: 1 }, uI: { value: 0.3 } }, streakFrag);
  FX.emberMat = addMat({ uHot: { value: 0.25 }, uI: { value: 0.12 } }, streakFrag);
  const sx = new T.Vector3(), sy = new T.Vector3(), sz = new T.Vector3(), sm = new T.Matrix4();
  // 轴向公告板：长轴沿 dir，宽度方向始终朝着镜头
  function axial(mesh, bx, by, bz, dx, dy, dz, len, width, camPos) {
    sy.set(dx, dy, dz);
    sz.set(camPos.x - bx, camPos.y - by, camPos.z - bz).normalize();
    sx.crossVectors(sy, sz); if (sx.lengthSq() < 1e-8) sx.set(1, 0, 0); sx.normalize();
    sz.crossVectors(sx, sy);
    sm.makeBasis(sx, sy, sz); mesh.quaternion.setFromRotationMatrix(sm);
    mesh.position.set(bx, by, bz); mesh.scale.set(width, len, 1);
  }
  // 头部在 (hx,hy,hz)，速度 (vx,vy,vz)；尾巴向后拖 len
  FX.orientStreak = function (mesh, hx, hy, hz, vx, vy, vz, len, width, camPos) {
    const sp = Math.hypot(vx, vy, vz) || 1, dx = vx / sp, dy = vy / sp, dz = vz / sp;
    axial(mesh, hx - dx * len, hy - dy * len, hz - dz * len, dx, dy, dz, len, width, camPos);
  };

  FX.init = function (scene, renderer) {
    makeAsh(scene); makeBeam(scene); scene.add(muzGroup);
    ashMat.uniforms.uPR.value = renderer.getPixelRatio();
  };

  const tv = new T.Vector3(), down = new T.Vector3(0, -1, 0);
  // ctx: { dt, center(Vector3), dl, flash: {on, x, y, z, tx, ty, tz, i} }
  FX.update = function (ctx) {
    uTime.value += ctx.dt;
    // 枪口火焰：射流沿枪管方向，星芒正对镜头
    if (muzGroup.visible) {
      muz.age += ctx.dt / muz.life;
      if (muz.age >= 1) muzGroup.visible = false;
      else {
        muzU.uT.value = muz.age;
        const s = muz.scale, cp = ctx.camera.position;
        axial(jet, muz.pos.x, muz.pos.y, muz.pos.z, muz.dir.x, 0, muz.dir.z, 1.15 * s * (0.85 + muz.age * 0.4), 0.55 * s, cp);
        star.position.copy(muz.pos); star.quaternion.copy(ctx.camera.quaternion);
        star.scale.setScalar(1.1 * s * (1 + muz.age * 0.3));
      }
    }
    const dl = ctx.dl;
    ashMat.uniforms.uCenter.value.copy(ctx.center);
    // 白天：暖灰灰烬；夜里：冷色、更淡（靠手电点亮）
    ashMat.uniforms.uColor.value.setRGB(0.85 - (1 - dl) * 0.55, 0.82 - (1 - dl) * 0.5, 0.78 - (1 - dl) * 0.38);
    ashMat.uniforms.uAlpha.value = 0.14 + dl * 0.18;
    const f = ctx.flash;
    if (f && f.i > 0.01) {
      beam.visible = true;
      beam.position.set(f.x, f.y, f.z);
      tv.set(f.tx - f.x, f.ty - f.y, f.tz - f.z).normalize();
      beam.quaternion.setFromUnitVectors(down, tv);
      beam.updateMatrixWorld();
      const bu = beamMat.uniforms;
      bu.uCamL.value.copy(ctx.camera.position); beam.worldToLocal(bu.uCamL.value);
      bu.uRot.value.setFromMatrix4(beam.matrixWorld); bu.uOrigin.value.copy(beam.position);
      bu.uI.value = f.i * 0.07;
      const fl = Math.hypot(tv.x, tv.z) || 1;
      ashMat.uniforms.uFlash.value.set(f.x, f.z, f.i, 0);
      ashMat.uniforms.uFlashDir.value.set(tv.x / fl, tv.z / fl);
    } else {
      beam.visible = false;
      ashMat.uniforms.uFlash.value.z = 0;
    }
  };
  FX.resize = function (renderer) { if (ashMat) ashMat.uniforms.uPR.value = renderer.getPixelRatio(); };
})(window.G);
