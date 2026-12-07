// ===================== forma 素材：预加载 GLB 模型（assets/models/*.glb） =====================
// 模型由 Q:\Work\forma-assets 里的 forma 脚本生成，`node build.mjs --game` 会把 GLB 复制到这里，
// 并打包出 assets/models/glb-data.js（base64，index.html 在本文件之前加载它）。
// 只解析 forma 导出的简单 GLB：每个节点一个网格、一个材质，顶点只有 POSITION / NORMAL + 索引，节点没有变换。
// 解析出的部件交给 models.js：材质按名字换成游戏自己的 mat / wmat（木纹、锈蚀、头顶镂空 shader 照常生效）。
// 任何一个模型加载或解析失败就跳过它，models.js 对它自动退回程序模型。
// 地址里加 ?procmodels 可强制全部使用程序模型，方便对比。
(function (G) {
  const T = THREE;
  const NAMES = ['pistol', 'rifle', 'shotgun', 'crate', 'crate_rare', 'barrel', 'generator', 'car', 'water_tower', 'workbench', 'street_lamp'];
  const BASE = 'assets/models/';
  const cache = new Map();
  const A = (G.Assets = { get: (name) => cache.get(name) || null, loaded: () => [...cache.keys()] });

  const COMP = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array };
  const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  // 返回 [{ name, geo, mat: { name, color:[r,g,b,a]（线性）, metal, rough, emissive } }]
  function parse(buf) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('不是 GLB 文件');
    const jlen = dv.getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jlen)));
    const bin = 20 + jlen + 8;
    const acc = (i) => {
      const a = json.accessors[i], bv = json.bufferViews[a.bufferView], Arr = COMP[a.componentType];
      if (!Arr || (bv.byteStride && bv.byteStride !== SIZE[a.type] * Arr.BYTES_PER_ELEMENT)) throw new Error('不支持的顶点格式');
      const off = bin + (bv.byteOffset || 0) + (a.byteOffset || 0);
      return new Arr(buf.slice(off, off + a.count * SIZE[a.type] * Arr.BYTES_PER_ELEMENT));
    };
    const parts = [];
    for (const node of json.nodes || []) {
      if (node.mesh === undefined) continue;
      for (const pr of json.meshes[node.mesh].primitives) {
        const g = new T.BufferGeometry();
        g.setAttribute('position', new T.BufferAttribute(acc(pr.attributes.POSITION), 3));
        if (pr.indices !== undefined) g.setIndex(new T.BufferAttribute(acc(pr.indices), 1));
        if (pr.attributes.NORMAL !== undefined) g.setAttribute('normal', new T.BufferAttribute(acc(pr.attributes.NORMAL), 3));
        else g.computeVertexNormals();
        g.computeBoundingBox(); g.computeBoundingSphere();
        const m = (json.materials && json.materials[pr.material]) || {}, pbr = m.pbrMetallicRoughness || {};
        parts.push({
          name: node.name || '', geo: g,
          mat: { name: m.name || '', color: pbr.baseColorFactor || [1, 1, 1, 1], metal: pbr.metallicFactor ?? 1, rough: pbr.roughnessFactor ?? 1, emissive: m.emissiveFactor || null },
        });
      }
    }
    return parts;
  }
  A.parse = parse;

  // 优先用 assets/models/glb-data.js 里打包好的 base64（Claude artifact 不能托管 .glb，file:// 下 fetch 也不可用），
  // 没有它再去 fetch 同目录下的 .glb
  const fromB64 = (s) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
  const load = (name) => (G.GLB_DATA && G.GLB_DATA[name]
    ? Promise.resolve(fromB64(G.GLB_DATA[name]))
    : fetch(BASE + name + '.glb').then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('HTTP ' + r.status)))))
    .then((buf) => { cache.set(name, parse(buf)); })
    .catch((e) => console.warn('[forma 素材] ' + name + ' 未加载，改用程序模型：', e.message || e));
  // 最多等 8 秒；无论成功与否都 resolve，game.js 等它之后再建世界
  A.ready = /[?&]procmodels\b/.test(location.search)
    ? Promise.resolve()
    : Promise.race([Promise.all(NAMES.map(load)), new Promise((res) => setTimeout(res, 8000))]);
})(window.G);
