const real = Date.now(); const base = Date.parse('2026-11-16T03:00:00Z');
const RD = Date;
globalThis.Date = class extends RD { constructor(...a) { super(...(a.length ? a : [base + (RD.now() - real)])); } static now() { return base + (RD.now() - real); } };
