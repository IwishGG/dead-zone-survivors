// ===================== 背包 =====================
(function (G) {
  class Inventory {
    constructor(cap) { this.cap = cap; this.slots = new Array(cap).fill(null); }
    stackOf(id) { return G.ITEMS[id].stack || 1; }
    add(id, n) {
      const st = this.stackOf(id);
      for (const s of this.slots) {
        if (n <= 0) break;
        if (s && s.id === id && s.n < st) { const k = Math.min(n, st - s.n); s.n += k; n -= k; }
      }
      for (let i = 0; i < this.cap && n > 0; i++) {
        if (!this.slots[i]) { const k = Math.min(n, st); this.slots[i] = { id, n: k }; n -= k; }
      }
      return n; // 放不下的剩余数量
    }
    count(id) { let c = 0; for (const s of this.slots) if (s && s.id === id) c += s.n; return c; }
    remove(id, n) {
      let got = 0;
      for (let i = this.cap - 1; i >= 0 && got < n; i--) {
        const s = this.slots[i];
        if (s && s.id === id) { const k = Math.min(s.n, n - got); s.n -= k; got += k; if (s.n <= 0) this.slots[i] = null; }
      }
      return got;
    }
    removeAt(i, n) {
      const s = this.slots[i]; if (!s) return 0;
      const k = Math.min(n, s.n); s.n -= k; if (s.n <= 0) this.slots[i] = null; return k;
    }
    has(cost) { for (const k in cost) if (this.count(k) < cost[k]) return false; return true; }
    pay(cost) { if (!this.has(cost)) return false; for (const k in cost) this.remove(k, cost[k]); return true; }
    free() { let n = 0; for (const s of this.slots) if (!s) n++; return n; }
    used() { return this.cap - this.free(); }
    resize(c) { while (this.slots.length < c) this.slots.push(null); this.cap = c; }
    sort() {
      const order = { ammo: 0, med: 1, food: 2, mat: 3, attach: 4, gear: 5 };
      const totals = new Map();
      const worn = this.slots.filter((s) => s && s.dur !== undefined); // 有耐久的护具单独保留，不能合并（否则整理背包=修护甲）
      for (const s of this.slots) if (s && s.dur === undefined) totals.set(s.id, (totals.get(s.id) || 0) + s.n);
      this.slots = new Array(this.cap).fill(null);
      const ids = [...totals.keys()].sort((a, b) => (order[G.ITEMS[a].cat] - order[G.ITEMS[b].cat]) || (a < b ? -1 : 1));
      for (const id of ids) this.add(id, totals.get(id));
      for (const w of worn) { const k = this.slots.findIndex((x) => !x); if (k >= 0) this.slots[k] = w; }
    }
  }
  G.Inventory = Inventory;
})(window.G);
