const { test } = require('node:test');
const assert = require('node:assert/strict');
const { allocateParts } = require('./load-ts.cjs')()('src/lib/distribution-engine.ts');
const part = (id, kind, amount, date, opts = {}) => ({
  id,
  source: id,
  name: id,
  kind,
  amount: BigInt(amount),
  date,
  settlement: kind === 'attachment' ? 'deposit' : 'pay',
  ...opts,
});
const a = part('a', 'attachment', 100, '2023-01-01');
const m = part('m', 'secured', 100, '2023-02-01');
const g = part('g', 'ordinary', 100);
function check(total, parts, expected) {
  const plan = allocateParts(BigInt(total), parts);
  assert.ok(plan.ok, plan.errors?.join());
  assert.equal(plan.payout + plan.deposit + plan.surplus, BigInt(total));
  if (expected) assert.deepEqual(Object.fromEntries(plan.rows.map((r) => [r.id, r.paid])), expected);
  return plan;
}
test('prior attachment keeps its share and mortgage takes only the shortfall from ordinary debt', () => {
  const p = check(130, [a, { ...m, amount: 60n }, g], { a: 50n, m: 60n, g: 20n });
  assert.equal(p.deposit, 50n);
  assert.deepEqual(p.transfers, [{ from: 'g', to: 'm', amount: 30n }]);
  check(150, [a, m, g], { a: 50n, m: 100n, g: 0n });
  check(100, [a, m], { a: 50n, m: 50n });
});
test('a later attachment cannot dilute a senior mortgage', () => {
  check(150, [{ ...a, date: '2023-03-01' }, m, g], { a: 25n, m: 100n, g: 25n });
});
test('junior ordinary debt funds the first shortfall before an intermediate attachment', () => {
  const b = part('b', 'attachment', 100, '2023-03-01');
  const c = part('c', 'secured', 100, '2023-04-01');
  const plan = check(250, [a, b, m, c, g], { a: 50n, b: 50n, m: 100n, c: 50n, g: 0n });
  assert.deepEqual(plan.transfers, [{ from: 'g', to: 'm', amount: 50n }]);
});
test('registration numbers are numeric and missing or identical numbers require review', () => {
  const x = { ...m, receipt: '9' },
    y = { ...m, id: 'y', receipt: '10' };
  check(101, [y, x], { y: 1n, m: 100n });
  for (const other of [m, { ...x, id: 'y' }, { ...a, date: m.date }, part('l', 'lease', 50, m.date)])
    assert.equal(allocateParts(1n, [{ ...x, id: 'x' }, other]).ok, false);
});
test('small amounts first, then midnight lease shares before same day registration', () => {
  const t = part('t', 'lease', 100, m.date, { midnight: true });
  check(51, [m, t, { ...t, id: 'v' }, part('s', 'small', 10)], { s: 10n, t: 21n, v: 20n, m: 0n });
});
test('integer allocation, resource exhaustion, duplicate and negative amounts', () => {
  check(2, [g, { ...g, id: 'h', amount: 51n }], { g: 1n, h: 1n });
  check(0, [m, g], { m: 0n, g: 0n });
  assert.equal(check(312, [a, g, m]).surplus, 12n);
  assert.equal(allocateParts(1n, [a, a]).ok, false);
  assert.equal(allocateParts(1n, [{ ...g, amount: -1n }]).ok, false);
});
test('500 deterministic combinations preserve every won and all individual limits', () => {
  let seed = 387;
  const random = (n) => {
    seed = (seed * 16807) % 2147483647;
    return seed % n;
  };
  for (let i = 0; i < 500; i++) {
    const parts = Array.from({ length: 10 }, (_, k) =>
      part(
        String(k),
        ['secured', 'lease', 'attachment', 'ordinary', 'small'][random(5)],
        random(1000) + 1,
        '2024-01-' + String(k + 1).padStart(2, '0'),
      ),
    );
    const total = random(7000);
    const plan = check(total, parts);
    assert.equal(
      plan.surplus,
      [0n, BigInt(total) - parts.reduce((s, r) => s + r.amount, 0n)].sort((a, b) => Number(b - a))[0],
    );
    for (const r of plan.rows) {
      assert.equal(r.paid + r.unpaid, r.amount);
      assert.ok(r.paid >= 0n && r.unpaid >= 0n);
      for (const [key, field] of [
        ['to', 'received'],
        ['from', 'surrendered'],
      ])
        assert.equal(
          plan.transfers.filter((t) => t[key] === r.id).reduce((s, t) => s + t.amount, 0n),
          r[field],
        );
    }
  }
});
