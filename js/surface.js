// ===================== 场景表面着色：木纹 / 树皮 / 岩石 / 灰泥墙 / 帆布 / 植被 / 锈蚀 =====================
// 全部在世界坐标里程序化生成（静态网格合并后没有 UV），不使用贴图。技法改编自 glsl-studies（MIT）：
//   wear/12 rust_spread、wear/13 lichen_growth、wear/16 water_staining、minerals/06 granite_grains、
//   construction/04 tongue_and_groove、plants/13 pine_bark_plates、leaves/10 grass_blade、common 的导数凹凸。
// 用法：G.Models.wmat(颜色, { surf: 'wood' | 'bark' | 'stone' | 'plaster' | 'fabric' | 'foliage', rust: 0–1, … })
(function (G) {
  const T = THREE;
  const Surf = (G.Surf = {});
  Surf.bumpK = { value: 1 }; // 全局凹凸强度（调试用）
  // 程序化细节强度：参考图是干净的微缩模型质感，纹理只留一点“暗示”，锈蚀不受影响
  Surf.detail = { value: 0.5 };

  // ---------- 片元：每种表面一段，都写进 diffuseColor / sBump（米）/ sRoughW,sRoughT / sMetW ----------
  const WOOD = `
  { // 木纹：沿板材长轴的年轮线 + 纤维 + 结疤；端面更暗；朝上的面被晒成银灰；贴地一截受潮发暗
    vec3 bt = cross(sAx, sN); float side = length(bt);
    bt = side > 0.2 ? bt / side : vec3(1.0, 0.0, 0.0);
    float al = dot(sP, sAx), ac = dot(sP, bt) + sSeed * 7.0;
    float warp = vn(vec2(al * 0.6, ac * 2.5)) * 2.2 + vn(vec2(al * 2.1, ac * 9.0)) * 0.5;
    float g = ac * 10.0 + warp * 2.4;
    float late = smoothstep(0.6, 0.95, abs(fract(g) - 0.5) * 2.0) * (1.0 - smoothstep(0.35, 1.0, fwidth(g)));
    float fq = ac * 45.0;
    float fiber = (vn(vec2(al * 1.5, fq)) - 0.5) * (1.0 - smoothstep(0.3, 1.0, fwidth(fq)));
    vec3 c = diffuseColor.rgb * (0.84 + 0.32 * hh(vec2(sSeed * 61.0, 3.7)));
    c *= 1.0 - 0.3 * late;
    c *= 1.0 + 0.25 * fiber;
    vec2 kq = vec2(al * 1.4, ac * 5.0), kf = (fract(kq) - 0.5) * vec2(1.0, 2.6);
    float knot = step(0.9, hh(floor(kq) + sSeed * 13.0)) * (1.0 - smoothstep(0.1, 0.28, length(kf)));
    c = mix(c, c * 0.42, knot);
    c *= mix(1.0, 0.7, 1.0 - smoothstep(0.2, 0.5, side));
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    c = mix(c, vec3(l) * vec3(1.05, 1.03, 1.0) * 1.12, 0.38 * smoothstep(0.4, 0.95, sN.y));
    c *= 0.68 + 0.32 * smoothstep(0.0, 0.45, sP.y + (vn(sP.xz * 3.0) - 0.5) * 0.15);
    diffuseColor.rgb = c;
    sBump += (late * 0.5 + fiber * 0.6 - knot * 0.4) * 0.004;
  }`;
  const BARK = `
  { // 树皮：脊状噪声做纵向深沟，块状鳞片，地衣斑；根部更暗
    vec3 bt = cross(sAx, sN); float side = length(bt);
    bt = side > 0.2 ? bt / side : vec3(1.0, 0.0, 0.0);
    float al = dot(sP, sAx), ac = dot(sP, bt) + sSeed * 5.0;
    float n = vn(vec2(ac * 7.0, al * 1.1 + ac * 0.7));
    float fur = 1.0 - abs(2.0 * n - 1.0);
    float plates = vn(vec2(ac * 3.0, al * 2.4));
    vec3 c = diffuseColor.rgb;
    c = mix(c * 0.42, c * 1.22, smoothstep(0.2, 0.75, fur));
    c *= 0.85 + 0.3 * plates;
    float lich = smoothstep(0.6, 0.66, fbm(vec2(ac * 2.2, al * 1.6) + sSeed * 9.0));
    c = mix(c, vec3(0.30, 0.33, 0.22), lich * 0.85);
    c *= 0.72 + 0.28 * smoothstep(0.0, 0.6, sP.y);
    diffuseColor.rgb = c;
    sBump += fur * 0.012 + lich * 0.002;
    sRoughW = 1.0; sRoughT = 0.95;
  }`;
  const STONE = `
  { // 岩石：大块斑驳 + 花岗岩颗粒（远处按 fwidth 淡出）+ 暗色裂纹 + 朝上面的地衣 + 贴地青苔
    vec3 an = abs(sN);
    vec2 q = (an.y > 0.6 ? sP.xz : (an.x > an.z ? sP.zy : sP.xy)) + sSeed * 11.0;
    float m = fbm(q * 1.1);
    float vn2 = fbm(q * 2.3 + 4.0);
    float vein = 1.0 - smoothstep(0.0, 0.03 + fwidth(vn2) * 1.5, abs(vn2 - 0.5));
    vec2 gq = q * 26.0; float gr = hh(floor(gq));
    float gfade = 1.0 - smoothstep(0.4, 1.2, fwidth(gq.x) + fwidth(gq.y));
    vec3 c = diffuseColor.rgb * (0.78 + 0.42 * m);
    c = mix(c, c * 1.45, step(0.86, gr) * gfade * 0.6);
    c = mix(c, c * 0.5, step(gr, 0.1) * gfade * 0.6);
    c *= 1.0 - 0.42 * vein;
    float up = smoothstep(0.15, 0.75, sN.y);
    float lich = smoothstep(0.58, 0.63, fbm(q * 3.1 + 7.0)) * up * uMoss;
    vec3 lcol = mix(vec3(0.33, 0.36, 0.24), vec3(0.55, 0.36, 0.12), step(0.8, hh(floor(q * 4.0) + 2.0)));
    c = mix(c, lcol, lich * 0.8);
    float moss = (1.0 - smoothstep(0.0, 0.5, sP.y + (vn(q * 4.0) - 0.5) * 0.35)) * (1.0 - up * 0.5) * uMoss;
    c = mix(c, vec3(0.12, 0.16, 0.07), moss * 0.6);
    diffuseColor.rgb = c;
    sBump += m * 0.02 - vein * 0.008 + lich * 0.002;
  }`;
  const PLASTER = `
  { // 灰泥墙：顺墙流下的水渍、墙根返潮、剥落处露出砖、细裂纹
    vec3 an = abs(sN);
    vec2 q = an.y > 0.6 ? sP.xz : vec2(an.x > an.z ? sP.z : sP.x, sP.y);
    float m = fbm(q * 0.9 + sSeed * 5.0);
    vec3 c = diffuseColor.rgb * (0.86 + 0.28 * m);
    float vert = 1.0 - smoothstep(0.5, 0.8, an.y);
    float streak = smoothstep(0.55, 0.85, vn(vec2(q.x * 3.2, q.y * 0.25 + sSeed))) * (0.45 + 0.55 * smoothstep(0.6, 2.6, q.y));
    c *= 1.0 - 0.24 * streak * vert;
    float damp = 1.0 - smoothstep(0.0, 0.7 + 0.45 * vn(vec2(q.x * 1.3, 0.0)), sP.y);
    c *= 1.0 - 0.38 * damp;
    float sp = fbm(q * 1.6 + 3.0);
    float spall = smoothstep(0.66, 0.69, sp) * vert;
    vec2 bq = vec2(q.x * 4.0 + floor(q.y * 8.0) * 0.5, q.y * 8.0);
    float mortar = max(smoothstep(0.42, 0.5, abs(fract(bq.x) - 0.5)), smoothstep(0.38, 0.5, abs(fract(bq.y) - 0.5)));
    vec3 brick = mix(vec3(0.34, 0.14, 0.08), vec3(0.45, 0.2, 0.12), hh(floor(bq)));
    brick = mix(brick, vec3(0.40, 0.38, 0.34), mortar);
    c = mix(c, brick, spall);
    c *= 1.0 - 0.32 * smoothstep(0.62, 0.66, sp) * (1.0 - spall) * vert;
    float cq = fbm(q * 1.2 + 9.0);
    float ck = 1.0 - smoothstep(0.0, 0.018 + fwidth(cq), abs(cq - 0.5));
    c *= 1.0 - 0.35 * ck * vert;
    diffuseColor.rgb = c;
    sBump += -spall * 0.015 - ck * 0.004 + m * 0.004 - mortar * spall * 0.004;
  }`;
  const FABRIC = `
  { // 帆布 / 麻袋：粗编织（远处淡出）、污渍、贴地发暗
    vec3 an = abs(sN);
    vec2 q = an.y > 0.6 ? sP.xz : vec2(an.x > an.z ? sP.z : sP.x, sP.y);
    vec2 wq = q * 90.0;
    float wf = 1.0 - smoothstep(0.3, 0.9, fwidth(wq.x) + fwidth(wq.y));
    float weave = (sin(wq.x) * sin(wq.y)) * wf;
    float dirt = fbm(q * 2.0 + sSeed * 4.0);
    vec3 c = diffuseColor.rgb * (0.8 + 0.34 * dirt);
    c *= 1.0 + 0.12 * weave;
    c *= 0.72 + 0.28 * smoothstep(0.0, 0.35, sP.y);
    diffuseColor.rgb = c;
    sBump += weave * 0.0008 + dirt * 0.003;
  }`;
  const FOLIAGE = `
  { // 植被：成片的色相变化、干枯斑块、叶丛明暗、顶端偏黄、朝下的面自遮挡
    float pv = vn(sP.xz * 0.12 + 3.0);
    float dry = smoothstep(0.55, 0.85, vn(sP.xz * 0.05 + 11.0)) * uDry;
    vec3 c = diffuseColor.rgb;
    c *= 0.82 + 0.36 * pv;
    c = mix(c, c * vec3(1.35, 1.15, 0.6), dry * 0.6);
    // 针叶 / 叶簇：两层团块噪声 + 凹凸，让大平面碎成一簇簇
    float cl = vn(sP.xz * 2.4 + sP.y * 1.7) * 0.6 + vn(sP.xz * 6.5 - sP.y * 3.0) * 0.4;
    c *= 0.72 + 0.5 * cl;
    sBump += cl * 0.05;
    float tip = smoothstep(uSway.y * 0.45, uSway.y, sP.y);
    c = mix(c, c * uTip, tip * 0.5);
    c *= 0.7 + 0.3 * smoothstep(-0.6, 0.5, sN.y);
    diffuseColor.rgb = c;
  }`;
  const RUST = `
  { // 锈蚀：有机前沿（一像素抗锯齿）、前沿暗线、翘起的漆皮亮边、锈水流痕、锈区粗糙且失去金属感
    vec2 rq = vec2(sP.x + sP.z * 0.73, sP.y * 1.7 + (sP.z - sP.x) * 0.31);
    float rn = fbm(rq * 1.6);
    float rd2 = fbm(rq * 6.5 + rn * 2.0);
    float rLow = 1.0 - smoothstep(0.0, 1.6, sP.y);
    float rField = rn + rd2 * 0.4 + rLow * 0.3 - (1.2 - uRust * 0.8);
    float rAA = fwidth(rField) * 0.8 + 1e-4;
    float rMask = smoothstep(-rAA, rAA, rField);
    float rFront = exp(-abs(rField) * 45.0);
    vec3 rCol = mix(vec3(0.16, 0.055, 0.02), vec3(0.36, 0.13, 0.04), vn(rq * 14.0));
    rCol = mix(rCol, vec3(0.07, 0.035, 0.02), smoothstep(0.08, 0.4, rField) * 0.6);
    float rDrip = smoothstep(0.55, 0.85, vn(vec2(rq.x * 7.0, sP.y * 0.5))) * (1.0 - smoothstep(0.3, 1.9, sP.y));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, rCol, 0.4), rDrip * uRust * (1.0 - rMask));
    diffuseColor.rgb = mix(diffuseColor.rgb, rCol, rMask);
    diffuseColor.rgb *= 1.0 - 0.5 * rFront;
    float rLift = (rField + 0.035) / 0.012;
    diffuseColor.rgb += exp(-rLift * rLift) * 0.05 * (1.0 - rMask);
    diffuseColor.rgb *= 0.8 + 0.2 * smoothstep(0.0, 0.5, sP.y);
    sBump += (rMask * (0.55 + 0.45 * vn(rq * 26.0)) - rFront * 0.25) * 0.012;
    sRoughW = max(sRoughW, rMask); sRoughT = 0.97; sMetW = max(sMetW, rMask);
  }`;
  const PAINT = `
  { // 路面标线（urban/03）：被车轮磨掉的地方露出沥青，边缘带细碎颗粒
    float wear = fbm(sP.xz * vec2(4.0, 1.6) + sSeed * 7.0) + (vn(sP.xz * 22.0) - 0.5) * 0.18;
    float worn = smoothstep(0.5, 0.56, wear);
    diffuseColor.rgb = mix(diffuseColor.rgb * (0.9 + 0.2 * vn(sP.xz * 6.0)), vec3(0.045, 0.046, 0.05), worn);
    sBump -= worn * 0.002;
    sRoughW = 1.0; sRoughT = mix(0.55, 0.85, worn);
  }`;
  const BODY = { wood: WOOD, bark: BARK, stone: STONE, plaster: PLASTER, fabric: FABRIC, foliage: FOLIAGE, paint: PAINT };

  // ---------- 植被：风（顶点摆动，按离地高度的平方加权；静态网格已合并到世界坐标） ----------
  const SWAY = `
    {
      vec4 wq = modelMatrix * vec4(transformed, 1.0);
      float k = clamp(wq.y / uSway.y, 0.0, 1.4); k *= k;
      float t = uSurfT;
      vec2 w = vec2(sin(t * 1.3 + wq.x * 0.35 + wq.z * 0.21), sin(t * 1.05 + wq.z * 0.31 - wq.x * 0.17))
             + 0.45 * vec2(sin(t * 3.1 + wq.z * 1.3), sin(t * 2.7 + wq.x * 1.1)) + vec2(0.7, 0.3);
      float gust = 0.65 + 0.35 * sin(t * 0.37 + wq.x * 0.04 + wq.z * 0.03);
      transformed.xz += w * uSway.x * k * gust;
    }`;
  // 叶片透光：背光或转离太阳的面也透出一点暖绿
  const TRANSLUCENT = `
    #if NUM_DIR_LIGHTS > 0
    {
      vec3 L = directionalLights[0].direction, V = normalize(vViewPosition);
      float back = pow(max(dot(-V, L), 0.0), 4.0), thru = max(-dot(normal, L), 0.0);
      reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * (thru * 0.22 + back * 0.4) * vec3(0.9, 1.1, 0.5);
    }
    #endif`;

  // ---------- 打补丁 ----------
  // o: { surf, rust, sway:[幅度, 高度], dry, tip:[r,g,b], moss }
  Surf.patch = function (m, o) {
    o = o || {};
    const surf = o.surf || '', rust = o.rust || 0;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uCut = G.cutU.uCut; sh.uniforms.uCutY = G.cutU.uCutY;
      sh.uniforms.uSurfT = G.World.waterTime;
      sh.uniforms.uRust = { value: rust };
      sh.uniforms.uSway = { value: new T.Vector2(...(o.sway || [0, 1])) };
      sh.uniforms.uDry = { value: o.dry === undefined ? 1 : o.dry };
      sh.uniforms.uTip = { value: new T.Vector3(...(o.tip || [1.15, 1.12, 0.8])) };
      sh.uniforms.uMoss = { value: o.moss === undefined ? 1 : o.moss };
      sh.uniforms.uBumpK = Surf.bumpK; sh.uniforms.uDetail = Surf.detail;
      const defs = (surf ? `#define SURF_${surf.toUpperCase()}\n` : '') + (rust ? '#define SURF_RUST\n' : '');
      const head = defs + 'uniform float uSurfT, uRust, uDry, uMoss, uBumpK, uDetail; uniform vec2 uSway; uniform vec3 uTip;\n';
      sh.vertexShader = head + 'attribute vec3 aAxis; attribute float aSeed; varying vec3 vWPos, vAxis; varying float vSeed;\n' + sh.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (surf === 'foliage' ? SWAY : ''))
        .replace('#include <project_vertex>', '#include <project_vertex>\n vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vAxis = aAxis; vSeed = aSeed;');
      let fs = sh.fragmentShader;
      if (surf || rust) {
        const body = (BODY[surf] || '') + `
          diffuseColor.rgb = mix(sBase, diffuseColor.rgb, uDetail); sBump *= uDetail;
          ` + (rust ? RUST : '');
        fs = fs
          .replace('#include <color_fragment>', `#include <color_fragment>
            vec3 sP = vWPos, sN = normalize(cross(dFdx(vWPos), dFdy(vWPos)));
            vec3 sAx = dot(vAxis, vAxis) > 0.25 ? normalize(vAxis) : vec3(0.0, 1.0, 0.0);
            float sSeed = vSeed, sBump = 0.0, sRoughW = 0.0, sRoughT = 0.9, sMetW = 0.0;
            vec3 sBase = diffuseColor.rgb;
            ${body}`)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, sRoughT, sRoughW);')
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = mix(metalnessFactor, 0.06, sMetW);')
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
            { // 导数凹凸：只有一个高度值（米），用屏幕导数求梯度扰动法线
              float hb = sBump * uBumpK;
              vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
              vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
              float det = dot(dpx, r1);
              vec3 grad = sign(det) * (dFdx(hb) * r1 + dFdy(hb) * r2);
              normal = normalize(abs(det) * normal - grad);
            }`);
        if (surf === 'foliage') fs = fs.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + TRANSLUCENT);
        fs = G.FX.GLSL + '\n' + fs;
      }
      // 遮挡镂空：高于角色头顶、挡住玩家的部分按抖动图案镂空
      sh.fragmentShader = head + 'varying vec3 vWPos, vAxis; varying float vSeed; uniform vec3 uCut; uniform float uCutY;\n' + fs.replace('#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        if (vWPos.y > uCutY) {
          float dc = length(gl_FragCoord.xy - uCut.xy);
          if (dc < uCut.z) {
            float tt = dc / uCut.z;
            vec3 hp = fract(vec3(floor(gl_FragCoord.xy * 0.5).xyx) * vec3(0.1031, 0.1030, 0.0973));
            hp += dot(hp, hp.yzx + 33.33);
            if (fract((hp.x + hp.y) * hp.z) > tt * tt * 0.9) discard;
          }
        }`);
    };
    m.customProgramCacheKey = () => 'surf:' + surf + (rust ? ':r' : '');
  };
})(window.G);
