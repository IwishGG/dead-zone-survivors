// ===================== 后期管线（微缩模型风格） =====================
// 参考 Cinderwatch（MIT）的做法：画面先在约一半分辨率下渲染，再清晰地放大，整体像一块被灯火照亮的微缩沙盘。
//   场景(半分辨率 HDR + 深度) → 氛围：屏幕空间 AO + 贴地薄雾（被火光照亮）
//   → 景深：按深度的移轴虚化（对焦在玩家附近）→ Bloom（Kawase）
//   → 合成：曝光 / 分离色调 / 胶片曲线 / 降饱和 / 暗部冷色提亮 / 暗角 / 8x8 有序抖动量化
//   → 放大：保持像素边缘清晰的"锐利双线性"放大 + 胶片颗粒
(function (G) {
  const T = THREE;
  const Post = (G.Post = { enabled: false, exposure: 1.1, time: 0, tilt: 1, lights: [], focus: 40, texel: 2 });
  // 调色 + 氛围参数：setDaylight 在白天 / 黄昏 / 夜晚之间插值
  const LOOKS = {
    day: { sat: 0.82, shadow: [0.88, 0.98, 1.1], high: [1.03, 1.0, 0.95], lift: [0.012, 0.016, 0.026], bloom: [0.28, 0.4], ao: 1.0, dof: 1.0, vig: 0.5, mist: [2.6, 2.8, 3.1], mistD: 0.2 },
    dusk: { sat: 0.86, shadow: [0.84, 0.95, 1.16], high: [1.1, 0.98, 0.86], lift: [0.012, 0.016, 0.032], bloom: [0.34, 0.5], ao: 1.0, dof: 1.0, vig: 0.55, mist: [0.8, 0.9, 1.2], mistD: 0.32 },
    night: { sat: 0.92, shadow: [0.8, 0.94, 1.2], high: [1.1, 1.0, 0.88], lift: [0.010, 0.016, 0.034], bloom: [0.4, 0.6], ao: 0.9, dof: 1.0, vig: 0.58, mist: [0.05, 0.08, 0.14], mistD: 0.42 },
  };
  const NL = 10; // 参与照亮薄雾的点光源数

  const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const BAYER = `
float bayer2(vec2 a){ a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); }
float bayer4(vec2 a){ return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a){ return bayer4(0.5 * a) * 0.25 + bayer2(a); }
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
`;
  // 线性视深：透视深度缓冲 → 到相机平面的距离（米）
  const LIN = 'float linz(float d){ float z = d * 2.0 - 1.0; return 2.0 * uNF.x * uNF.y / (uNF.y + uNF.x - z * (uNF.y - uNF.x)); }';

  let r, qScene, qCam, quad, M = {}, RT = {}, downs = [], ups = [], hiSpec;
  const lightPos = [], lightCol = [], ivp = new T.Matrix4(), camDir = new T.Vector3(), camPos = new T.Vector3(), dither = new T.Vector2(), sub = new T.Vector2();
  for (let i = 0; i < NL; i++) { lightPos.push(new T.Vector3()); lightCol.push(new T.Vector3()); }

  const mat = (frag, uniforms) => new T.ShaderMaterial({ vertexShader: VS, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
  function pass(m, out) { quad.material = m; r.setRenderTarget(out); r.render(qScene, qCam); }

  Post.init = function (renderer) {
    r = renderer;
    try { return initPost(); } catch (e) { console.error('后期初始化失败，改用普通渲染：', e); Post.enabled = false; return false; }
  };
  function initPost() {
    if (!r.capabilities.isWebGL2 || /[?&]nopost\b/.test(location.search)) return false;
    Post.hdrType = r.extensions.has('EXT_color_buffer_half_float') || r.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType;
    hiSpec = !G.lowSpec;
    qScene = new T.Scene(); qCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const g = new T.BufferGeometry(); // 一个盖满屏幕的大三角形
    g.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    g.setAttribute('uv', new T.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    quad = new T.Mesh(g); quad.frustumCulled = false; qScene.add(quad);

    // ---- 氛围：AO + 贴地薄雾 ----
    M.atmo = mat(`
precision highp float; varying vec2 vUv;
uniform sampler2D tColor, tDepth; uniform mat4 uInvVP; uniform vec3 uCamPos, uCamDir; uniform vec2 uPx, uNF, uDither, uWind;
uniform float uPxScale; uniform vec4 uAO; uniform vec3 uLightPos[${NL}], uLightCol[${NL}]; uniform vec3 uMistAmb; uniform vec4 uMist;
${BAYER}
vec3 wpos(vec2 uv, float d){ vec4 p = uInvVP * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y); }
void main(){
  vec3 col = texture2D(tColor, vUv).rgb;
  if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0); // 单个坏像素会被 bloom 扩成一团白光
  float d = texture2D(tDepth, vUv).x;
  if (d < 0.99999) {
    vec3 P = wpos(vUv, d);
    if (uAO.w > 0.5) {
      float dr = texture2D(tDepth, vUv + vec2(uPx.x, 0.0)).x, dl = texture2D(tDepth, vUv - vec2(uPx.x, 0.0)).x;
      float du = texture2D(tDepth, vUv + vec2(0.0, uPx.y)).x, dd = texture2D(tDepth, vUv - vec2(0.0, uPx.y)).x;
      vec3 ddx = abs(dr - d) < abs(d - dl) ? wpos(vUv + vec2(uPx.x, 0.0), dr) - P : P - wpos(vUv - vec2(uPx.x, 0.0), dl);
      vec3 ddy = abs(du - d) < abs(d - dd) ? wpos(vUv + vec2(0.0, uPx.y), du) - P : P - wpos(vUv - vec2(0.0, uPx.y), dd);
      vec3 N = normalize(cross(ddx, ddy)); if (dot(N, uCamDir) > 0.0) N = -N;
      float vz = max(dot(P - uCamPos, uCamDir), 0.1), rpx = uAO.y * uPxScale / vz; // 世界半径 → 像素半径
      float occ = 0.0, ang = bayer4(gl_FragCoord.xy + uDither) * 6.2831853;
      for (int i = 0; i < 10; i++) {
        float fi = (float(i) + 0.5) / 10.0, a = ang + float(i) * 2.39996;
        vec2 suv = vUv + vec2(cos(a), sin(a)) * rpx * sqrt(fi) * uPx;
        vec3 V = wpos(suv, texture2D(tDepth, suv).x) - P;
        float vv = dot(V, V);
        occ += max(0.0, dot(V, N) - 0.035) / (vv + 0.03) * step(vv, uAO.z);
      }
      col *= clamp(1.0 - occ * uAO.x * 0.1, 0.0, 1.0);
    }
    // 贴地薄雾：两层噪声随风漂，雾本身被附近的火光照亮
    float n = vn(P.xz * 0.16 + uWind) * 0.65 + vn(P.xz * 0.47 - uWind * 1.7) * 0.35;
    float tau = min(uMist.z * exp(-(max(P.y, -1.0) - uMist.x) / uMist.y), 1.25) * smoothstep(0.42, 0.9, n);
    float f = 1.0 - exp(-tau);
    vec3 L = uMistAmb; vec3 Pm = P + vec3(0.0, 0.35, 0.0);
    for (int i = 0; i < ${NL}; i++) { vec3 dv = uLightPos[i] - Pm; L += uLightCol[i] / (dot(dv, dv) + 2.0); }
    col = mix(col, L * uMist.w, f);
  }
  gl_FragColor = vec4(col, 1.0);
}`, {
      tColor: { value: null }, tDepth: { value: null }, uInvVP: { value: ivp }, uCamPos: { value: camPos }, uCamDir: { value: camDir },
      uPx: { value: new T.Vector2() }, uNF: { value: new T.Vector2(1, 300) }, uDither: { value: dither }, uWind: { value: new T.Vector2() },
      uPxScale: { value: 1 }, uAO: { value: new T.Vector4(1.0, 0.9, 0.8, hiSpec ? 1 : 0) },
      uLightPos: { value: lightPos }, uLightCol: { value: lightCol }, uMistAmb: { value: new T.Vector3() }, uMist: { value: new T.Vector4(-0.45, 0.45, 0.4, 0.1) },
    });

    // ---- 景深：按线性深度的移轴虚化，对焦在玩家附近 ----
    M.dof = mat(`
precision highp float; varying vec2 vUv;
uniform sampler2D tColor, tDepth; uniform vec2 uPx, uNF, uDither; uniform vec4 uDof; // x 对焦距离 y 远处起虚 z 远处渐变 w 最大半径(像素)
uniform vec3 uNear; // x 近处起虚 y 近处渐变 z 近处强度
${BAYER}
${LIN}
float cocAt(float d){ float z = linz(d) - uDof.x;
  return z > 0.0 ? clamp((z - uDof.y) / uDof.z, 0.0, 1.0) * uDof.w : clamp((-z - uNear.x) / uNear.y, 0.0, 1.0) * uDof.w * uNear.z; }
void main(){
  float dc = texture2D(tDepth, vUv).x, cc = cocAt(dc);
  vec3 col = texture2D(tColor, vUv).rgb; float tot = 1.0;
  if (cc < 0.25) { // 清晰像素：只有被前景的虚化盖住时才需要采样
    float near = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7853982; vec2 o = vec2(cos(a), sin(a)) * uPx * uDof.w * (mod(float(i), 2.0) < 0.5 ? 0.95 : 0.5);
      float sd = texture2D(tDepth, vUv + o).x; if (sd < dc) near = max(near, cocAt(sd));
    }
    if (near < 0.5) { gl_FragColor = vec4(col, 1.0); return; }
  }
  float rad = 0.75, ang = bayer4(gl_FragCoord.xy + uDither) * 6.2831853;
  for (int i = 0; i < 40; i++) {
    ang += 2.39996323;
    vec2 tc = vUv + vec2(cos(ang), sin(ang)) * uPx * rad;
    float sd = texture2D(tDepth, tc).x, sc = cocAt(sd);
    if (sd > dc) sc = clamp(sc, 0.0, cc * 2.0); // 背后的东西不往清晰的前景上糊
    float m = smoothstep(rad - 0.5, rad + 0.5, sc);
    col += mix(col / tot, texture2D(tColor, tc).rgb, m); tot += 1.0;
    rad += 1.35 / rad; if (rad > uDof.w) break;
  }
  gl_FragColor = vec4(col / tot, 1.0);
}`, { tColor: { value: null }, tDepth: { value: null }, uPx: { value: new T.Vector2() }, uNF: { value: new T.Vector2(1, 300) }, uDither: { value: dither }, uDof: { value: new T.Vector4() }, uNear: { value: new T.Vector3() } });

    // ---- Bloom ----
    M.pre = mat(`
precision highp float; varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform vec2 uThr;
void main(){
  vec3 c = texture2D(tSrc, vUv + uTexel * vec2(-0.5, -0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, -0.5)).rgb
         + texture2D(tSrc, vUv + uTexel * vec2(-0.5, 0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, 0.5)).rgb;
  c *= 0.25; float l = max(c.r, max(c.g, c.b));
  c *= smoothstep(uThr.x, uThr.x + uThr.y, l);
  gl_FragColor = vec4(min(c, vec3(24.0)), 1.0);
}`, { tSrc: { value: null }, uTexel: { value: new T.Vector2() }, uThr: { value: new T.Vector2(1.0, 1.6) } });
    M.down = mat(`
precision highp float; varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel;
void main(){
  vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
  c += texture2D(tSrc, vUv + vec2(-1.0, -1.0) * uTexel).rgb + texture2D(tSrc, vUv + vec2(1.0, -1.0) * uTexel).rgb;
  c += texture2D(tSrc, vUv + vec2(-1.0, 1.0) * uTexel).rgb + texture2D(tSrc, vUv + vec2(1.0, 1.0) * uTexel).rgb;
  gl_FragColor = vec4(c / 8.0, 1.0);
}`, { tSrc: { value: null }, uTexel: { value: new T.Vector2() } });
    M.up = mat(`
precision highp float; varying vec2 vUv; uniform sampler2D tSmall, tCur; uniform vec2 uTexel;
vec3 s(vec2 o){ return texture2D(tSmall, vUv + o * uTexel).rgb; }
void main(){
  vec3 c = s(vec2(-2.0, 0.0)) + s(vec2(2.0, 0.0)) + s(vec2(0.0, -2.0)) + s(vec2(0.0, 2.0));
  c += (s(vec2(-1.0, 1.0)) + s(vec2(1.0, 1.0)) + s(vec2(-1.0, -1.0)) + s(vec2(1.0, -1.0))) * 2.0;
  gl_FragColor = vec4(c / 12.0 + texture2D(tCur, vUv).rgb, 1.0);
}`, { tSmall: { value: null }, tCur: { value: null }, uTexel: { value: new T.Vector2() } });

    // ---- 合成 + 抖动量化 ----
    M.comp = mat(`
precision highp float; varying vec2 vUv;
uniform sampler2D tColor, tBloomA, tBloomB; uniform vec2 uBloom; uniform float uExp, uSat, uVig, uLevels, uCA, uLow, uBeat, uAspect, uFade, uDbg;
uniform vec3 uShadow, uHigh, uLift; uniform vec2 uDither;
${BAYER}
vec3 filmic(vec3 x){ x = max(x, 0.0); return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main(){
  vec3 c = texture2D(tColor, vUv).rgb;
  if (uCA > 0.001) { vec2 dir = (vUv - 0.5) * uCA * 0.018; c.r = texture2D(tColor, vUv + dir).r; c.b = texture2D(tColor, vUv - dir).b; } // 受击色差
  vec3 bA = texture2D(tBloomA, vUv).rgb, bB = texture2D(tBloomB, vUv).rgb;
  c += bA * uBloom.x + bB * uBloom.y;
  c *= uExp;
  float l0 = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c *= mix(uShadow, uHigh, smoothstep(0.02, 0.9, l0)); // 暗部偏石板蓝，亮部偏暖
  vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0) / max(uAspect, 1.0) * vec2(1.0, 0.92);
  float vig = smoothstep(0.9, 0.3, length(q) * 1.25);
  c *= mix(1.0 - uVig - uLow * 0.2, 1.0, vig);
  c = filmic(c);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSat * (1.0 - uLow * 0.65)); // 低血量：世界褪色
  c += uLift * (1.0 - smoothstep(0.0, 0.3, l)) * mix(0.55, 1.0, vig); // 暗部提一点冷色，黑里还看得清形状
  c = mix(c, vec3(0.32, 0.015, 0.015), (1.0 - vig) * uLow * (0.3 + 0.4 * uBeat)); // 低血量：边缘随心跳泛红
  c = pow(c, vec3(1.0 / 2.2)) * uFade;
  float b = bayer8(gl_FragCoord.xy + uDither);
  c = floor(c * uLevels + b) / uLevels; // 有序抖动量化：微缩 / 像素感的关键
  if (uDbg > 0.5) c = pow(bA + bB, vec3(1.0 / 2.2));
  gl_FragColor = vec4(c, 1.0);
}`, {
      tColor: { value: null }, tBloomA: { value: null }, tBloomB: { value: null }, uBloom: { value: new T.Vector2(0.3, 0.45) },
      uExp: { value: 1 }, uSat: { value: 0.9 }, uVig: { value: 0.55 }, uLevels: { value: hiSpec ? 30 : 26 }, uCA: { value: 0 }, uLow: { value: 0 }, uBeat: { value: 0 },
      uAspect: { value: 1 }, uFade: { value: 1 }, uDbg: { value: 0 },
      uShadow: { value: new T.Vector3(1, 1, 1) }, uHigh: { value: new T.Vector3(1, 1, 1) }, uLift: { value: new T.Vector3() }, uDither: { value: dither },
    });

    // ---- 放大到屏幕：像素块之间只在边上过渡一个屏幕像素，既清楚又不闪 ----
    M.out = mat(`
precision highp float; varying vec2 vUv;
uniform sampler2D tColor; uniform vec2 uTex, uOut, uSub; uniform float uGrain, uSeed;
${BAYER}
void main(){
  vec2 texel = vUv * uTex + uSub, scale = max(uOut / uTex, vec2(1.0));
  vec2 tf = floor(texel), f = texel - tf, region = 0.5 - 0.5 / scale, cen = f - 0.5;
  vec2 off = (cen - clamp(cen, -region, region)) * scale + 0.5;
  vec3 c = texture2D(tColor, (tf + off) / uTex).rgb;
  float g = hash12(gl_FragCoord.xy + uSeed) - 0.5;
  c += g * uGrain * (0.35 + 0.65 * (1.0 - dot(c, vec3(0.333))));
  gl_FragColor = vec4(c, 1.0);
}`, { tColor: { value: null }, uTex: { value: new T.Vector2() }, uOut: { value: new T.Vector2() }, uSub: { value: sub }, uGrain: { value: 0.035 }, uSeed: { value: 0 } });

    r.toneMapping = T.NoToneMapping;
    Post.enabled = true;
    Post.resize();
    return true;
  };

  // 内部分辨率：每个"画面像素"至少 2 个屏幕像素，总像素不超过 ~69 万，高度不超过 620
  Post.resize = function () {
    if (!Post.enabled) return;
    const v = r.getDrawingBufferSize(new T.Vector2()), dw = v.x, dh = v.y;
    let texel = Math.max(2, Math.sqrt(dw * dh / 690000), Math.min(dw, dh) / 620);
    if (G.lowSpec) texel *= 1.12;
    let ih = Math.max(Math.round(dh / texel), Math.min(dh, 220)), iw = Math.max(8, Math.round(dw * ih / dh));
    if (iw > 1500) { ih = Math.round(ih * 1500 / iw); iw = 1500; }
    Post.iw = iw; Post.ih = ih; Post.dw = dw; Post.dh = dh; Post.texel = dh / ih;
    for (const k in RT) { RT[k].dispose(); if (RT[k].depthTexture) RT[k].depthTexture.dispose(); }
    downs.forEach((t) => t.dispose()); ups.forEach((t) => t.dispose()); downs = []; ups = [];
    const HF = Post.hdrType, NE = T.NearestFilter, LI = T.LinearFilter;
    const mk = (w, h, type, filter, depth) => {
      const t = new T.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { type, minFilter: filter, magFilter: filter, depthBuffer: !!depth, stencilBuffer: false, generateMipmaps: false });
      if (depth) { t.depthTexture = new T.DepthTexture(t.width, t.height); t.depthTexture.type = T.UnsignedIntType; t.depthTexture.minFilter = t.depthTexture.magFilter = NE; }
      return t;
    };
    RT.scene = mk(iw, ih, HF, NE, true);
    RT.atmo = mk(iw, ih, HF, NE, false);
    RT.dof = mk(iw, ih, HF, LI, false);
    RT.fin = mk(iw, ih, T.UnsignedByteType, LI, false);
    let w = iw >> 1, h = ih >> 1;
    for (let i = 0; i < 4; i++) { downs.push(mk(w, h, HF, LI)); ups.push(mk(w, h, HF, LI)); w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); }
    M.comp.uniforms.uAspect.value = dw / dh;
    M.out.uniforms.uTex.value.set(iw, ih); M.out.uniforms.uOut.value.set(dw, dh);
  };

  const cur = {}, tmp = {};
  function mixLook(a, b, t, out) {
    for (const k in a) out[k] = Array.isArray(a[k]) ? a[k].map((v, i) => v + (b[k][i] - v) * t) : a[k] + (b[k] - a[k]) * t;
    return out;
  }
  // dl：日照 0..1；dusk：黄昏权重 0..1
  Post.setDaylight = function (dl, dusk) {
    if (!Post.enabled) return;
    mixLook(LOOKS.night, LOOKS.day, dl, tmp);
    mixLook(tmp, LOOKS.dusk, dusk * 0.7, cur);
    const u = M.comp.uniforms;
    u.uSat.value = cur.sat; u.uShadow.value.fromArray(cur.shadow); u.uHigh.value.fromArray(cur.high); u.uLift.value.fromArray(cur.lift);
    u.uBloom.value.fromArray(cur.bloom); u.uVig.value = cur.vig;
    M.atmo.uniforms.uAO.value.x = cur.ao; M.atmo.uniforms.uMistAmb.value.fromArray(cur.mist); M.atmo.uniforms.uMist.value.z = cur.mistD;
    Post.dofK = cur.dof;
  };

  let ca = 0, low = 0, lowTarget = 0;
  Post.hurt = function (k) { ca = Math.min(1.6, ca + (k || 1)); };
  Post.setHealth = function (f) { lowTarget = Math.max(0, Math.min(1, (0.35 - f) / 0.25)); };

  const _c = new T.Color();
  function feedLights(camera) {
    // 离镜头焦点最近、最亮的 NL 盏点光源去照亮薄雾
    const ls = Post.lights.filter((l) => l && l.visible !== false && l.intensity > 0.01);
    if (ls.length > NL) { const p = camera.position; ls.sort((a, b) => a.position.distanceToSquared(p) / (a.intensity + 1) - b.position.distanceToSquared(p) / (b.intensity + 1)); }
    for (let i = 0; i < NL; i++) {
      const l = ls[i];
      if (!l) { lightCol[i].set(0, 0, 0); lightPos[i].set(0, -999, 0); continue; }
      l.getWorldPosition(lightPos[i]); _c.copy(l.color).multiplyScalar(l.intensity * 0.22); lightCol[i].set(_c.r, _c.g, _c.b);
    }
  }

  // 后期管线出错（驱动 / 显卡不支持某个特性）时自动退回普通渲染，保证游戏能玩
  Post.render = function (scene, camera, dt) {
    if (!Post.enabled) { r.render(scene, camera); return; }
    try { renderPost(scene, camera, dt); } catch (e) {
      console.error('后期渲染出错，已关闭：', e); Post.enabled = false;
      try { r.setRenderTarget(null); } catch (_) {}
      r.render(scene, camera);
    }
  };
  function renderPost(scene, camera, dt) {
    dt = dt || 0; Post.time += dt;
    ca *= Math.exp(-dt * 7);
    low += (lowTarget - low) * (1 - Math.exp(-dt * 3));
    const iw = Post.iw, ih = Post.ih;
    dither.set(0, 0); // 固定的抖动图案（随时间变会闪）
    r.setRenderTarget(RT.scene); r.render(scene, camera);

    // 氛围
    const a = M.atmo.uniforms;
    a.tColor.value = RT.scene.texture; a.tDepth.value = RT.scene.depthTexture;
    a.uPx.value.set(1 / iw, 1 / ih); a.uNF.value.set(camera.near, camera.far);
    ivp.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    camera.getWorldPosition(camPos); camera.getWorldDirection(camDir);
    a.uPxScale.value = ih / (2 * Math.tan(T.MathUtils.degToRad(camera.fov) / 2));
    a.uWind.value.set(Post.time * 0.05, Post.time * 0.021);
    feedLights(camera);
    pass(M.atmo, RT.atmo);

    // 景深（焦点 = 镜头到玩家的距离）
    const d = M.dof.uniforms, F = Post.focus, k = (Post.dofK == null ? 1 : Post.dofK) * Post.tilt;
    d.tColor.value = RT.atmo.texture; d.tDepth.value = RT.scene.depthTexture; d.uPx.value.set(1 / iw, 1 / ih); d.uNF.value.set(camera.near, camera.far);
    d.uDof.value.set(F, F * 0.035, F * 0.16, k > 0.05 ? Math.max(2, Math.min(ih, iw * 1.6) * 0.0145) * k : 0.6);
    d.uNear.value.set(F * 0.05, F * 0.12, 0.7);
    pass(M.dof, RT.dof);

    // Bloom：阈值 → 4 级 Kawase
    M.pre.uniforms.tSrc.value = RT.dof.texture; M.pre.uniforms.uTexel.value.set(1 / iw, 1 / ih); pass(M.pre, downs[0]);
    for (let i = 1; i < downs.length; i++) {
      M.down.uniforms.tSrc.value = downs[i - 1].texture; M.down.uniforms.uTexel.value.set(1 / downs[i - 1].width, 1 / downs[i - 1].height); pass(M.down, downs[i]);
    }
    let small = downs[downs.length - 1];
    for (let i = downs.length - 2; i >= 1; i--) {
      M.up.uniforms.tSmall.value = small.texture; M.up.uniforms.tCur.value = downs[i].texture; M.up.uniforms.uTexel.value.set(1 / small.width, 1 / small.height);
      pass(M.up, ups[i]); small = ups[i];
    }

    // 合成
    const c = M.comp.uniforms;
    c.tColor.value = RT.dof.texture; c.tBloomA.value = downs[0].texture; c.tBloomB.value = small.texture;
    c.uExp.value = Post.exposure; c.uCA.value = ca; c.uLow.value = low; c.uFade.value = 1; c.uDbg.value = Post.debug === 2 ? 1 : 0;
    const bpm = 70 + low * 50, ph = (Post.time * bpm / 60) % 1;
    c.uBeat.value = Math.exp(-((ph - 0.05) ** 2) * 400) + 0.6 * Math.exp(-((ph - 0.22) ** 2) * 400);
    pass(M.comp, RT.fin);

    // 放大 + 颗粒
    const o = M.out.uniforms;
    o.tColor.value = RT.fin.texture; o.uGrain.value = G.lowSpec ? 0.025 : 0.035; o.uSeed.value = (Post.time * 60 % 1000) * 7.13;
    pass(M.out, null);
  };
})(window.G);
