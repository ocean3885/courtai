// Fixed, reproducible portfolio. One case = one distinct unified input.
// Expectations use fixture-specific priority orders, not the engine's ranks.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { right, scenario } = require('./auction-c1-audit.cjs');
const load = require('./load-ts.cjs')();
const { prepareCaseForReview } = load('src/lib/auction/prepare.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { intakeSave } = load('src/lib/auction/intake.ts');
const { baseline } = load('src/lib/auction/standards.ts');
const { prepareSave } = load('src/lib/auction/storage.ts');
const { supportedClaimKinds } = load('src/lib/auction/guides.ts');
const M = 1000000n,
  C = 30n * M;
const min = (a, b) => (a < b ? a : b);
const sum = (xs) => xs.reduce((a, b) => a + b, 0n);
const general = (n) => right('general', {}, { claimedPrincipal: String(n) });
const bank = (date) => right('mortgage', date ? { registrationDate: date } : {});
const tax = () => right('nationalTax');
const charge = () => right('publicCharge', { dueDate: '2020-01-01' });
const house = () => right('housingTenant');
const attach = () => right('provisional', { registrationDate: '2023-05-01' });
const wage = () => right('wage');
const property = () => right('localTax');
const key = (i) => JSON.stringify(['c' + i, 'q']);
const json = (x) => JSON.stringify(x, (_, v) => (typeof v === 'bigint' ? String(v) : v));
const seen = new Set();

// Exact two-way split. The earlier fixture receives a won on an exact half.
function pair(f, a, b) {
  const budget = min(f, a + b);
  const first = (2n * budget * a + a + b) / (2n * (a + b));
  return [first, budget - first];
}
function ranked(f, limits) {
  return limits.map((n) => {
    const got = min(f, n);
    f -= got;
    return got;
  });
}
function run(data) {
  const r = reviewDistribution(prepareCaseForReview(data));
  assert.ok(r.draft, [...r.issues, ...r.reviews.flatMap((q) => q.issues)].join(' / '));
  return r.draft;
}
function check(claims, f, expected, { sub = 0n, movement, shuffle = false, cost = 0n, other = 0n } = {}) {
  const data = scenario(claims, {
    salePrice: String(f + cost - other),
    otherProceeds: String(other),
    enforcementCost: String(cost),
    housingValue: String(f),
  });
  const signature = json(data);
  assert.ok(!seen.has(signature), '중복 입력');
  seen.add(signature);
  const d = run(data);
  assert.equal(d.distributed, sum(expected));
  assert.equal(d.remainder, f - sum(expected));
  assert.equal(sum(d.payouts.map((p) => p.amount)) + d.deposit, d.distributed);
  const amounts = claims.map((_, i) => sum(d.rows.filter((p) => p.claimKey === key(i)).map((p) => p.paid)));
  assert.deepEqual(amounts, expected);
  const deposit = sum(expected.filter((_, i) => claims[i].kind === 'provisional'));
  assert.equal(d.deposit, deposit);
  assert.equal(sum(d.rows.map((p) => p.substitute ?? 0n)), sub);
  if (movement)
    assert.ok(
      d.movements.some((m) => m.kind === movement),
      movement,
    );
  const recipients = new Map(d.payouts.map((p) => [p.name, p.amount]));
  for (const [i, q] of claims.entries()) {
    const adjustment = q.kind === 'localTax' ? -sub : q.kind === 'housingTenant' ? sub : 0n;
    assert.equal(recipients.get('채권자' + i) ?? 0n, q.kind === 'provisional' ? 0n : expected[i] + adjustment);
  }
  assert.ok(d.rows.every((p) => p.paid >= 0n && p.unpaid >= 0n && p.paid + p.unpaid === p.claim));
  const saved = prepareSave(intakeSave(data, baseline.revision));
  assert.deepEqual(saved.snapshot.draft, JSON.parse(json(d)));
  assert.equal(json(data), signature);
  if (claims.length > 1) assert.deepEqual(run({ ...data, creditors: [...data.creditors].reverse() }), d);
  if (shuffle) {
    const creditors = [...data.creditors];
    for (let i = 1; i < creditors.length; i++) {
      creditors.push(creditors.shift());
      assert.deepEqual(run({ ...data, creditors }), d);
    }
  }
  return d;
}

function batch(label, count, execute) {
  test(label + ' ' + count + '건', () => {
    const failures = [];
    for (let i = 0; i < count; i++) {
      const size = seen.size;
      try {
        execute(i);
        assert.equal(seen.size, size + 1);
      } catch (e) {
        failures.push('#' + (i + 1) + ' ' + e.message.slice(0, 260));
      }
    }
    assert.equal(failures.length, 0, failures.length + '건 실패\n' + failures.slice(0, 6).join('\n'));
  });
}

const standaloneKinds = supportedClaimKinds.filter((k) => k !== 'pledgeSubrogation');
batch('권리 11종 단독', 110, (i) => {
  const kind = standaloneKinds[i % standaloneKinds.length];
  const f = [1n, 9999n, M, 11n * M, 22n * M, 25n * M, C - 1n, C, C + 1n, 100n * M][Math.floor(i / standaloneKinds.length)];
  check([right(kind)], f, [min(C, f)]);
});

batch('근저당권부 질권·대위권 연계', 10, (i) => {
  const f = [1n, 9999n, M, 11n * M, 22n * M, 25n * M, C - 1n, C, C + 1n, 100n * M][i];
  const data = scenario(
    [right('mortgage', { partialTransfer: 'yes' }), right('pledgeSubrogation')],
    { salePrice: String(f), housingValue: String(f) },
  );
  const signature = json(data);
  assert.ok(!seen.has(signature), '중복 입력');
  seen.add(signature);
  const d = run(data);
  const expected = min(C, f);
  assert.equal(d.distributed, expected);
  assert.equal(d.payouts.find((p) => p.name === '채권자1')?.amount, expected);
  const saved = prepareSave(intakeSave(data, baseline.revision));
  assert.deepEqual(saved.snapshot.draft, JSON.parse(json(d)));
});

const mixed = [
  () => [wage(), bank(), tax(), attach()],
  () => [wage(), property(), bank(), general(C)],
  () => [bank(), tax(), right('publicCharge'), general(C)],
  () => [right('jeonse'), tax(), attach()],
  () => [wage(), tax(), bank('2023-01-01'), attach()],
  () => [wage(), charge(), bank(), attach()],
  () => [property(), bank(), tax(), right('publicCharge'), attach()],
  () => [bank('2020-01-01'), bank(), tax(), general(C)],
  () => [wage(), right('jeonse'), bank('2022-01-01'), tax(), general(C)],
  () => [wage(), house(), bank(), tax(), attach()],
];
batch('복합 경합', 300, (i) => {
  const k = i % mixed.length,
    claims = mixed[k]();
  // In the last fixture both equal first-ranking claims are fully funded.
  const f = (k === 9 ? 60n * M : 1n) + BigInt(Math.floor(i / 10)) * 4500001n + BigInt(i);
  check(
    claims,
    f,
    ranked(
      f,
      claims.map(() => C),
    ),
    { cost: 100000n + BigInt(i), other: 977n },
  );
});

batch('안분과 순환 흡수', 200, (i) => {
  const n = BigInt(i);
  if (i < 100) {
    const a = M + n * 32971n,
      b = 45n * M - n * 1107n,
      f = 1n + n * 415559n;
    check([general(a), general(b)], f, pair(f, a, b));
  } else {
    // Charge beats mortgage, mortgage beats tax, tax beats charge.
    // Each takes the next one's initial share up to its own shortfall.
    if (i >= 150) {
      // Ratio 1:2:3 with an exact whole-won initial apportionment.
      const unit = (n - 149n) * 299999n;
      const amounts = [15n * M, C, 45n * M];
      const initial = [unit, 2n * unit, 3n * unit];
      const publicDebt = right(
        'publicCharge',
        { dueDate: '2020-01-01', chargePrincipal: String(amounts[0]) },
        { claimedPrincipal: String(amounts[0]) },
      );
      const taxDebt = right(
        'nationalTax',
        { taxPrincipal: String(amounts[2]), collectionAmount: String(amounts[2]) },
        { claimedPrincipal: String(amounts[2]) },
      );
      const take = initial.map((v, j) => min(amounts[j] - v, initial[(j + 1) % 3]));
      check(
        [publicDebt, bank(), taxDebt],
        6n * unit,
        initial.map((v, j) => v + take[j] - take[(j + 2) % 3]),
        { movement: '흡수' },
      );
      return;
    }
    const f = (n - 99n) * 870001n;
    const initial = [0n, 1n, 2n].map((j) => f / 3n + (j < f % 3n ? 1n : 0n));
    const take = initial.map((v, j) => min(C - v, initial[(j + 1) % 3]));
    const expected = initial.map((v, j) => v + take[j] - take[(j + 2) % 3]);
    check([charge(), bank(), tax()], f, expected, { movement: '흡수' });
  }
});

batch('조세와 대신 변제', 150, (i) => {
  const n = BigInt(i % 50);
  if (i < 100) {
    const f = 2n + n * 1200001n;
    const first = { seizureKind: 'first', seizureDate: '2023-04-01' };
    const join = { seizureKind: 'join', seizureDate: '2023-05-01' };
    const national = right('nationalTax', i < 50 ? first : join);
    const local = right('localTax', { taxItem: '취득세', propertyTax: undefined, ...(i < 50 ? join : first) });
    const paid = ranked(f, [C, C]);
    check([national, local], f, i < 50 ? paid : paid.reverse(), { movement: '압류선착' });
  } else {
    const f = 2n + n * 1199999n,
      small = f / 2n,
      paid = min(C, f - small);
    check([property(), house(), bank()], f, [paid, small, 0n], { sub: min(paid, C - small), movement: '대신 변제' });
  }
});

batch('임차인 최우선변제', 100, (i) => {
  const f = 3n + BigInt(i) * 575759n;
  const residential = i % 2 === 0;
  const small = min(f / 2n, residential ? C : 22n * M);
  const [secured, balance] = ranked(f - small, [C, C - small]);
  const d = check([bank(), residential ? house() : right('commercialTenant')], f, [secured, small + balance]);
  assert.equal(sum(d.rows.filter((p) => p.kind === 'small').map((p) => p.paid)), small);
});

batch('재원 경계와 원 단위', 100, (i) => {
  const n = BigInt(Math.floor(i / 10)),
    a = 10000000000n + n,
    b = 11000000000n + n * 3n;
  const f = [0n, 1n, 2n, 3n, a - 1n, a, a + 1n, a + b - 1n, a + b, a + b + 1n][i % 10];
  check([general(a), general(b)], f, pair(f, a, b), { cost: 1000n + n, other: 17n });
});

batch('채권자 순서 변경', 50, (i) => {
  const n = BigInt(i);
  const f = 30n * M + n * 512377n;
  if (i % 5 === 1) {
    const small = f / 2n,
      paid = f - small;
    return check([property(), house(), bank()], f, [paid, small, 0n], {
      sub: C - small,
      movement: '대신 변제',
      shuffle: true,
    });
  }
  if (i % 5 === 2) {
    const fund = 3n * (f / 3n);
    return check([charge(), bank(), tax()], fund, [fund / 3n, fund / 3n, fund / 3n], { movement: '흡수', shuffle: true });
  }
  if (i % 5 === 3) {
    const fund = 3n * C + f;
    return check([wage(), house(), bank(), tax(), attach()], fund, [C, C, C, C, f - C], { shuffle: true });
  }
  if (i % 5 === 4) {
    const fund = C + f;
    return check([bank('2020-01-01'), bank(), tax(), attach()], fund, [C, C, f - C, 0n], { shuffle: true });
  }
  const a = M + n * 123n,
    b = C + n * 41n;
  const shares = pair(f - C, a, b);
  check([bank(), general(a), general(b)], f, [C, ...shares], { shuffle: true });
});
