// ===================== 游戏数据：物品 / 武器 / 配件 / 掉落 / 配方 =====================
window.G = window.G || {};
(function (G) {
  const S = (inner) => `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
  const bullet = (x, y, h, c1, c2) => `<rect x="${x}" y="${y}" width="5" height="${h}" rx="1" fill="${c1}"/><path d="M${x} ${y}q2.5-7 5 0z" fill="${c2}"/>`;

  G.ICONS = {
    ammo_9mm: S(bullet(8, 14, 11, '#d6ad48', '#a8683a') + bullet(14, 12, 13, '#d6ad48', '#a8683a') + bullet(20, 14, 11, '#d6ad48', '#a8683a')),
    ammo_556: S(bullet(9, 10, 17, '#cfa640', '#8d8f94') + bullet(18, 10, 17, '#cfa640', '#8d8f94')),
    ammo_12g: S('<rect x="7" y="7" width="8" height="17" rx="1.5" fill="#b8322a"/><rect x="7" y="21" width="8" height="5" fill="#d6ad48"/><rect x="17" y="7" width="8" height="17" rx="1.5" fill="#b8322a"/><rect x="17" y="21" width="8" height="5" fill="#d6ad48"/>'),
    bandage: S('<rect x="5" y="10" width="22" height="12" rx="6" fill="#e9e2cf"/><circle cx="11" cy="16" r="4.5" fill="#cfc6ad"/><circle cx="11" cy="16" r="1.6" fill="#a89f86"/><path d="M17 12h8v8h-8z" fill="#d8cfb6"/><path d="M19 14l4 4M23 14l-4 4" stroke="#c0392b" stroke-width="1.2"/>'),
    medkit: S('<rect x="5" y="9" width="22" height="17" rx="2" fill="#e8e8e8"/><rect x="12" y="5" width="8" height="5" rx="1" fill="#9a9a9a"/><rect x="14" y="12" width="4" height="11" fill="#c62828"/><rect x="10.5" y="15.5" width="11" height="4" fill="#c62828"/>'),
    food_can: S('<rect x="8" y="8" width="16" height="18" rx="2" fill="#9aa0a6"/><rect x="8" y="12" width="16" height="10" fill="#b5462e"/><ellipse cx="16" cy="8" rx="8" ry="2" fill="#c3c7cc"/><text x="16" y="20" font-size="6" text-anchor="middle" fill="#f3e3c3" font-weight="bold">MEAT</text>'),
    water: S('<rect x="13" y="3" width="6" height="4" fill="#2f6fb0"/><path d="M11 9q5-3 10 0v17q0 2-2 2h-6q-2 0-2-2z" fill="#79b8e8" opacity=".9"/><rect x="11" y="14" width="10" height="6" fill="#2f6fb0"/>'),
    pumpkin: S('<ellipse cx="16" cy="19" rx="11" ry="8" fill="#d9731f"/><path d="M16 11v16M10 13q-2 6 0 12M22 13q2 6 0 12" stroke="#a9520f" fill="none"/><rect x="15" y="6" width="3" height="6" fill="#5b7a2a"/>'),
    veg: S('<circle cx="16" cy="18" r="9" fill="#7fae3e"/><path d="M16 9q-6 9 0 18M16 9q6 9 0 18" stroke="#5d8a25" fill="none" stroke-width="1.5"/><circle cx="24" cy="10" r="4" fill="#d83b2b"/>'),
    scrap: S('<path d="M5 22l5-11 7 3 4-6 6 9-3 8-9-2z" fill="#8a8f94"/><path d="M10 11l7 3 4-6" stroke="#5f646a" fill="none" stroke-width="1.5"/><circle cx="13" cy="20" r="2" fill="#6b4a32"/>'),
    parts: S('<circle cx="16" cy="16" r="9" fill="none" stroke="#b9bec4" stroke-width="4" stroke-dasharray="3 2.6"/><circle cx="16" cy="16" r="6" fill="#8d939a"/><circle cx="16" cy="16" r="2.2" fill="#2b2e32"/>'),
    muzzle: S('<rect x="4" y="12" width="24" height="8" rx="2" fill="#2b2d30"/><rect x="8" y="12" width="2" height="8" fill="#5a5e63"/><rect x="14" y="12" width="2" height="8" fill="#5a5e63"/><rect x="20" y="12" width="2" height="8" fill="#5a5e63"/>'),
    optic: S('<rect x="6" y="9" width="20" height="9" rx="3" fill="#2b2d30"/><circle cx="24" cy="13.5" r="3" fill="#47c1ff"/><rect x="10" y="18" width="3" height="5" fill="#3a3d41"/><rect x="19" y="18" width="3" height="5" fill="#3a3d41"/><rect x="6" y="22" width="20" height="3" fill="#3a3d41"/>'),
    mag: S('<path d="M11 5h9l3 22h-9z" fill="#2b2d30"/><rect x="13" y="7" width="4" height="3" fill="#d6ad48"/><path d="M14 27h9v2h-9z" fill="#e07a1f"/>'),
    under: S('<rect x="5" y="6" width="22" height="6" fill="#3a3d41"/><path d="M12 12h7l-1 15h-5z" fill="#2b2d30"/>'),
    laser: S('<rect x="5" y="10" width="18" height="10" rx="1" fill="#2b2d30"/><circle cx="23" cy="15" r="2.4" fill="#ff3b30"/><path d="M25 15h6" stroke="#ff3b30" stroke-width="1.2"/>'),
  };

  G.WICONS = {
    pistol: '<svg viewBox="0 0 64 24"><path d="M14 4h36v8H31l-2 3h-4l-3 8h-9l3-10h-2z" fill="currentColor"/></svg>',
    rifle: '<svg viewBox="0 0 64 24"><path d="M1 9l9-2h25V5h5v2h17v3H41v3h-6l-3 3h-3l3 7h-6l-3-7h-4l-2-2H10L1 16z" fill="currentColor"/></svg>',
    shotgun: '<svg viewBox="0 0 64 24"><path d="M1 10l10-2h20V6h32v3H40v2h13v3H38l-3 1h-6l-3 7h-5l2-7H11l-10 3z" fill="currentColor"/></svg>',
  };

  G.RAR = ['#9aa0a6', '#5cb85c', '#4a90e2', '#a55eea', '#f0b429'];
  G.RARN = ['普通', '优良', '稀有', '史诗', '传说'];

  // ---------------- 物品 ----------------
  G.ITEMS = {
    ammo_9mm: { name: '9mm 手枪弹', cat: 'ammo', stack: 120, rarity: 0, desc: '蝰蛇 P9 使用的弹药。' },
    ammo_556: { name: '5.56mm 步枪弹', cat: 'ammo', stack: 150, rarity: 0, desc: '猎鹰 AR 使用的弹药。' },
    ammo_12g: { name: '12号 霰弹', cat: 'ammo', stack: 40, rarity: 0, desc: '屠夫 S12 使用的弹药。' },
    bandage: { name: '绷带', cat: 'med', stack: 8, rarity: 0, heal: 22, useTime: 1.6, desc: '止血包扎，恢复 22 点生命。' },
    medkit: { name: '急救包', cat: 'med', stack: 3, rarity: 1, heal: 65, useTime: 3.0, desc: '完整的急救套装，恢复 65 点生命。' },
    food_can: { name: '肉罐头', cat: 'food', stack: 6, rarity: 0, hunger: 40, useTime: 1.2, desc: '过期但还能吃。恢复 40 饱食度。' },
    pumpkin: { name: '南瓜', cat: 'food', stack: 6, rarity: 0, hunger: 24, thirst: 8, useTime: 1.2, desc: '基地自种。恢复 24 饱食、8 水分。' },
    veg: { name: '新鲜蔬菜', cat: 'food', stack: 6, rarity: 0, hunger: 14, thirst: 14, useTime: 1.0, desc: '基地自种。恢复 14 饱食、14 水分。' },
    water: { name: '瓶装水', cat: 'food', stack: 6, rarity: 0, thirst: 45, useTime: 1.0, desc: '干净的饮用水。恢复 45 水分。' },
    scrap: { name: '废金属', cat: 'mat', stack: 200, rarity: 0, desc: '通用材料，可在工作台升级武器、制作弹药。' },
    parts: { name: '枪械零件', cat: 'mat', stack: 50, rarity: 1, desc: '精密零件，武器升级的关键材料。' },
  };

  // ---------------- 武器 ----------------
  G.WEAPONS = {
    pistol: { name: '蝰蛇 P9', type: '半自动手枪', ammo: 'ammo_9mm', dmg: 26, rate: 5.5, auto: false, mag: 12, reload: 1.25, spread: 0.045, pellets: 1, range: 36, speed: 95, noise: 26, recoil: 0.5, knock: 0.9, desc: '可靠的随身武器，换弹迅速。' },
    rifle: { name: '猎鹰 AR', type: '全自动步枪', ammo: 'ammo_556', dmg: 21, rate: 10, auto: true, mag: 30, reload: 2.1, spread: 0.06, pellets: 1, range: 48, speed: 125, noise: 36, recoil: 0.42, knock: 0.6, desc: '高射速压制火力，尸潮克星。' },
    shotgun: { name: '屠夫 S12', type: '泵动霰弹枪', ammo: 'ammo_12g', dmg: 14, rate: 1.25, auto: false, mag: 6, reload: 2.6, spread: 0.2, pellets: 9, range: 20, speed: 78, noise: 44, recoil: 1.6, knock: 1.3, desc: '近距离毁灭性打击，可击退巨尸。' },
  };
  G.WORDER = ['pistol', 'rifle', 'shotgun'];
  G.SLOTS = { muzzle: '枪口', optic: '瞄具', mag: '弹匣', under: '下挂' };
  G.SLOT_ICON = { muzzle: 'muzzle', optic: 'optic', mag: 'mag', under: 'under' };

  // ---------------- 配件 ----------------
  const ALL = ['pistol', 'rifle', 'shotgun'];
  G.ATTACH = {
    att_suppressor: { name: '消音器', slot: 'muzzle', fits: ['pistol', 'rifle'], rarity: 2, mods: { noise: 0.35, dmg: 0.94, range: 1.1 }, desc: '大幅降低枪声，丧尸更难循声而来。' },
    att_comp: { name: '枪口补偿器', slot: 'muzzle', fits: ['pistol', 'rifle'], rarity: 1, mods: { spread: 0.78, recoil: 0.6 }, desc: '抑制枪口上跳，连射更稳。' },
    att_choke: { name: '收束扼流器', slot: 'muzzle', fits: ['shotgun'], rarity: 1, mods: { spread: 0.6, range: 1.2 }, desc: '收紧霰弹散布，有效射程更远。' },
    att_reddot: { name: '红点瞄准镜', slot: 'optic', fits: ALL, rarity: 1, mods: { spread: 0.85, range: 1.1, crit: 0.04 }, desc: '快速瞄准，小幅提升精度。' },
    att_holo: { name: '全息瞄准镜', slot: 'optic', fits: ALL, rarity: 2, mods: { spread: 0.78, range: 1.2, crit: 0.08 }, desc: '更清晰的分划，提高要害命中率。' },
    att_scope: { name: '4倍战术镜', slot: 'optic', fits: ['rifle'], rarity: 3, mods: { range: 1.6, spread: 0.55, view: 1.25, rate: 0.85, dmg: 1.12, crit: 0.12 }, desc: '扩大视野与射程，适合远程点射。' },
    att_extmag: { name: '扩容弹匣', slot: 'mag', fits: ALL, rarity: 1, mods: { mag: 1.5, reload: 1.1 }, desc: '弹匣容量 +50%，换弹略慢。' },
    att_quickmag: { name: '快拔弹匣', slot: 'mag', fits: ALL, rarity: 2, mods: { reload: 0.62 }, desc: '带拉环的弹匣，换弹速度大幅提升。' },
    att_drum: { name: '弹鼓', slot: 'mag', fits: ['rifle', 'shotgun'], rarity: 3, mods: { mag: 2.5, reload: 1.35, move: 0.93 }, desc: '容量 +150%，但沉重且换弹慢。' },
    att_grip: { name: '垂直握把', slot: 'under', fits: ['rifle', 'shotgun'], rarity: 1, mods: { spread: 0.75, recoil: 0.7 }, desc: '更好地控制后坐力。' },
    att_laser: { name: '激光指示器', slot: 'under', fits: ALL, rarity: 2, mods: { spread: 0.85, crit: 0.05, laser: 1 }, desc: '投射红色激光，指向即命中。' },
  };
  for (const id in G.ATTACH) {
    const a = G.ATTACH[id];
    G.ITEMS[id] = Object.assign({ cat: 'attach', stack: 1 }, a);
  }
  G.iconOf = function (id) {
    if (G.ICONS[id]) return G.ICONS[id];
    const it = G.ITEMS[id];
    if (id === 'att_laser') return G.ICONS.laser;
    if (it && it.cat === 'attach') return G.ICONS[G.SLOT_ICON[it.slot]];
    return '';
  };

  const MODN = { dmg: '伤害', rate: '射速', mag: '弹匣', reload: '换弹时间', spread: '散布', range: '射程', noise: '枪声', recoil: '后坐', view: '视野', move: '移速', crit: '暴击率', laser: '激光' };
  const LOWER_BETTER = { reload: 1, spread: 1, noise: 1, recoil: 1 };
  G.modList = function (mods) {
    const out = [];
    for (const k in mods) {
      if (k === 'laser') { out.push({ t: '激光指引', good: true }); continue; }
      if (k === 'crit') { out.push({ t: `暴击率 +${Math.round(mods[k] * 100)}%`, good: true }); continue; }
      const pct = Math.round((mods[k] - 1) * 100);
      const good = LOWER_BETTER[k] ? pct < 0 : pct > 0;
      out.push({ t: `${MODN[k]} ${pct > 0 ? '+' : ''}${pct}%`, good });
    }
    return out;
  };

  // ---------------- 升级 ----------------
  G.UPG = {
    max: 5,
    cost: (L) => ({ scrap: 18 * L + 12, parts: L }),
    per: { dmg: 0.14, rate: 0.06, mag: 0.12, reload: -0.07, spread: -0.06 },
  };
  G.PACK = [
    { cap: 20 },
    { cap: 28, cost: { scrap: 40, parts: 2 } },
    { cap: 36, cost: { scrap: 80, parts: 5 } },
    { cap: 42, cost: { scrap: 140, parts: 9 } },
  ];

  G.computeStats = function (wid, ws) {
    const b = G.WEAPONS[wid], L = ws.level - 1, U = G.UPG.per;
    const s = {
      dmg: b.dmg * (1 + U.dmg * L), rate: b.rate * (1 + U.rate * L), mag: b.mag * (1 + U.mag * L),
      reload: b.reload * (1 + U.reload * L), spread: b.spread * (1 + U.spread * L), range: b.range,
      noise: b.noise, recoil: b.recoil, crit: 0.08, view: 1, move: 1, laser: false,
      pellets: b.pellets, speed: b.speed, auto: b.auto, knock: b.knock, suppressed: false,
    };
    for (const slot in ws.attach) {
      const id = ws.attach[slot];
      if (!id) continue;
      const m = G.ITEMS[id].mods;
      for (const k in m) {
        if (k === 'crit') s.crit += m[k];
        else if (k === 'laser') s.laser = true;
        else s[k] *= m[k];
      }
      if (id === 'att_suppressor') s.suppressed = true;
    }
    s.mag = Math.max(1, Math.round(s.mag));
    return s;
  };

  // ---------------- 丧尸 ----------------
  G.ZTYPES = {
    walker: { name: '行尸', hp: 70, speed: 1.8, dmg: 9, r: 0.42, atkRate: 1.1, scale: 1 },
    runner: { name: '疾行者', hp: 42, speed: 4.4, dmg: 7, r: 0.38, atkRate: 0.8, scale: 0.95 },
    brute: { name: '巨尸', hp: 420, speed: 1.45, dmg: 25, r: 0.78, atkRate: 1.6, scale: 1.55 },
  };

  // ---------------- 掉落 ----------------
  G.LOOT = {
    crate: { rolls: [2, 4], items: [['ammo_9mm', 12, 24, 22], ['ammo_556', 15, 30, 18], ['ammo_12g', 4, 8, 14], ['bandage', 1, 2, 12], ['medkit', 1, 1, 4], ['food_can', 1, 2, 11], ['water', 1, 2, 11], ['scrap', 6, 15, 22], ['parts', 1, 2, 8], ['ATT', 1, 1, 5]] },
    mil: { rolls: [3, 4], items: [['ammo_556', 25, 45, 20], ['ammo_12g', 6, 12, 15], ['ammo_9mm', 20, 30, 10], ['medkit', 1, 1, 10], ['parts', 2, 4, 16], ['scrap', 8, 16, 10], ['ATT', 1, 1, 24]] },
    zombie: { rolls: [1, 1], items: [['ammo_9mm', 5, 10, 25], ['ammo_556', 6, 14, 18], ['ammo_12g', 2, 4, 14], ['scrap', 2, 6, 28], ['bandage', 1, 1, 6], ['food_can', 1, 1, 4], ['water', 1, 1, 5], ['parts', 1, 1, 4], ['ATT', 1, 1, 1.3]] },
    brute: { rolls: [2, 3], items: [['parts', 1, 3, 25], ['ATT', 1, 1, 22], ['medkit', 1, 1, 10], ['scrap', 10, 18, 25], ['ammo_556', 20, 35, 12], ['ammo_12g', 6, 10, 10]] },
  };
  function pickW(list, wi) {
    let tot = 0; for (const e of list) tot += e[wi];
    let r = Math.random() * tot;
    for (const e of list) { r -= e[wi]; if (r <= 0) return e; }
    return list[list.length - 1];
  }
  G.randomAttach = function () {
    const ids = Object.keys(G.ATTACH);
    const list = ids.map((id) => [id, [10, 10, 5, 2.2, 1][G.ATTACH[id].rarity]]);
    return pickW(list, 1)[0];
  };
  G.rollLoot = function (name) {
    const t = G.LOOT[name];
    const n = t.rolls[0] + Math.floor(Math.random() * (t.rolls[1] - t.rolls[0] + 1));
    const out = [];
    for (let i = 0; i < n; i++) {
      const e = pickW(t.items, 3);
      if (e[0] === 'ATT') out.push([G.randomAttach(), 1]);
      else out.push([e[0], e[1] + Math.floor(Math.random() * (e[2] - e[1] + 1))]);
    }
    return out;
  };

  // ---------------- 制作配方 ----------------
  G.RECIPES = [
    { out: 'ammo_9mm', n: 24, cost: { scrap: 6 } },
    { out: 'ammo_556', n: 30, cost: { scrap: 10 } },
    { out: 'ammo_12g', n: 8, cost: { scrap: 10 } },
    { out: 'bandage', n: 2, cost: { scrap: 5 } },
    { out: 'medkit', n: 1, cost: { scrap: 15, parts: 1 } },
    { out: 'parts', n: 1, cost: { scrap: 22 } },
    { out: 'att_comp', n: 1, cost: { scrap: 35, parts: 3 } },
    { out: 'att_extmag', n: 1, cost: { scrap: 35, parts: 3 } },
    { out: 'att_grip', n: 1, cost: { scrap: 30, parts: 2 } },
  ];
})(window.G);
