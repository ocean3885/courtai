const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NextRequest } = require('next/server');
const load = require('./load-ts.cjs');
const {
  calculateAuctionDistribution, emptyAuctionCase, emptyAuctionCreditor,
  formatPercent, validateAuctionCaseData,
} = load()('src/lib/auction-distribution.ts');
const {
  emptyAuctionCaseV2, emptyAuctionCreditorV2, emptyAuctionClaimV2,
  validateAuctionCaseV2,
} = load()('src/lib/auction-distribution-v2.ts');

function creditor(id, name, principal, priority, change = {}) {
  return {
    ...emptyAuctionCreditor(id), name, principal, priority: String(priority),
    participation: 'included', participationBasis: 'demand',
    participationReason: '종기 내 배당요구', demandDate: '2026-10-01',
    priorityReason: `${priority}순위 확인`, priorityConfirmed: true,
    ...change,
  };
}

function auctionCase(creditors, change = {}) {
  return {
    ...emptyAuctionCase(), court: '서울중앙지방법원', caseNumber: '2026타경1',
    salePrice: '101', otherProceeds: '0', enforcementCost: '1',
    demandDeadline: '2026-10-31', creditors, ...change,
  };
}

test('higher priority is satisfied first; equal rank is apportioned in whole won', () => {
  const data = auctionCase([
    creditor('a', '선순위', '25', 1),
    creditor('b', '동순위 A', '50', 2),
    creditor('c', '동순위 B', '50', 2),
    creditor('d', '후순위', '10', 3),
  ]);
  const result = calculateAuctionDistribution(data);
  assert.deepEqual(result.errors, []);
  assert.equal(result.available, 100n);
  assert.deepEqual(result.rows.map(row => row.paid), [25n, 38n, 37n, 0n]);
  assert.equal(result.distributed + result.remainder, result.available);
  assert(result.rows.every(row => row.paid + row.unpaid === row.claim && row.paid <= row.claim));
  assert.equal(formatPercent(38n, 50n), '76 %');
  assert.equal(formatPercent(54185673n,86518010n), '62.63 %');
  assert.equal(formatPercent(1n,20000n), '0.01 %');
  assert.equal(formatPercent(1n,1n), '100 %');
});

test('expenses, other proceeds, exclusions, and unallocated remainder stay separate', () => {
  const data = auctionCase([
    creditor('a', '배당 대상', '25', 1, { interest: '3', costs: '2' }),
    creditor('b', '제외 대상', '1000', 1, { participation: 'excluded', participationReason: '배당 참가 대상 아님' }),
  ], { salePrice: '100', otherProceeds: '20', enforcementCost: '10' });
  const result = calculateAuctionDistribution(data);
  assert.deepEqual(result.errors, []);
  assert.equal(result.proceeds, 120n);
  assert.equal(result.available, 110n);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].claim, 30n);
  assert.equal(result.distributed, 30n);
  assert.equal(result.remainder, 80n);
});

test('late demand and unconfirmed priority block the draft calculation', () => {
  const data = auctionCase([creditor('a', '채권자', '100', 1, {
    demandDate: '2026-11-01', priorityConfirmed: false,
  })]);
  const result = calculateAuctionDistribution(data);
  assert(result.errors.some(message => message.includes('종기보다 늦습니다')));
  assert(result.errors.some(message => message.includes('순위 확인')));
  assert.deepEqual(result.rows, []);
  assert.equal(result.distributed, 0n);
});

test('integer arithmetic handles large amounts and validates malformed saved inputs', () => {
  const data = auctionCase([
    creditor('a', 'A', '999999999999999', 1),
    creditor('b', 'B', '999999999999999', 1),
  ], { salePrice: '999999999999999', enforcementCost: '0' });
  assert(validateAuctionCaseData(data));
  const result = calculateAuctionDistribution(data);
  assert.equal(result.distributed, 999999999999999n);
  assert.equal(result.rows[0].paid + result.rows[1].paid, result.distributed);
  assert(!validateAuctionCaseData({ ...data, creditors: [data.creditors[0], { ...data.creditors[1], id: 'a' }] }));
  assert(!validateAuctionCaseData({ ...data, salePrice: '-1' }));
  assert(!validateAuctionCaseData({ ...data, demandDeadline: '2026-02-30' }));
});

const request = (url, method = 'GET', body) => new NextRequest(`http://localhost${url}`, {
  method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
});

test('auction case API requires authentication and scopes records to the owner', async () => {
  let userId = null;
  const calls = [];
  const routeLoad = load({
    '@/lib/auth': { getUserIdFromRequest: async () => userId },
    '@/lib/db': { query: async (sql, params) => { calls.push({ sql, params }); return { rows: [], rowCount: 0 }; } },
  });
  const list = routeLoad('src/app/api/auction-distributions/route.ts');
  const item = routeLoad('src/app/api/auction-distributions/[id]/route.ts');
  assert.equal((await list.GET(request('/api/auction-distributions'))).status, 401);
  assert.equal((await list.POST(request('/api/auction-distributions', 'POST', auctionCase([])))).status, 401);
  assert.equal((await item.DELETE(request('/api/auction-distributions/1', 'DELETE'), { params: Promise.resolve({ id: '1' }) })).status, 401);
  userId = 7;
  assert.equal((await list.GET(request('/api/auction-distributions'))).status, 200);
  assert.match(calls.at(-1).sql, /data->>'version' AS version/);
  assert.deepEqual(calls.at(-1).params, [7]);
  assert.equal((await item.GET(request('/api/auction-distributions/1'), { params: Promise.resolve({ id: '1' }) })).status, 404);
  assert.deepEqual(calls.at(-1).params, ['1', 7]);
  assert.equal((await item.PATCH(request('/api/auction-distributions/0', 'PATCH', auctionCase([])), { params: Promise.resolve({ id: '0' }) })).status, 404);
});

test('auction case API saves drafts and rejects invalid input', async () => {
  const calls = [];
  const routeLoad = load({
    '@/lib/auth': { getUserIdFromRequest: async () => 7 },
    '@/lib/db': { query: async (sql, params) => {
      calls.push({ sql, params });
      return sql.includes('RETURNING id') ? { rows: [{ id: 9 }] } : { rows: [], rowCount: 1 };
    } },
  });
  const list = routeLoad('src/app/api/auction-distributions/route.ts');
  const item = routeLoad('src/app/api/auction-distributions/[id]/route.ts');
  const draft = auctionCase([]);
  assert.equal((await list.POST(request('/api/auction-distributions', 'POST', draft))).status, 200);
  assert.equal(calls[0].params[0], 7);
  assert.deepEqual(JSON.parse(calls[0].params[4]), draft);
  assert.equal((await item.PATCH(request('/api/auction-distributions/9', 'PATCH', draft), { params: Promise.resolve({ id: '9' }) })).status, 200);
  assert.deepEqual(calls[1].params.slice(-3), ['9', 7, '1']);
  assert.equal((await list.POST(request('/api/auction-distributions', 'POST', { ...draft, salePrice: 'bad' }))).status, 400);
  assert.equal(calls.length, 2);
});

test('v2 stores separate claims and preserves unverified fact provenance', () => {
  const data = emptyAuctionCaseV2();
  const creditor = emptyAuctionCreditorV2('creditor-1');
  const tenant = emptyAuctionClaimV2('claim-1', 'housingTenant');
  tenant.facts.depositAmount = { value: '150000000', status: 'unknown', source: '임대차계약서' };
  tenant.facts.moveInDate = { value: '2026-01-15', status: 'verified', source: '주민등록표' };
  tenant.events.push({ id: 'increase-1', kind: 'depositIncrease', amount: '10000000', date: '2026-03-01', note: '증액', source: '변경 계약서' });
  const tax = emptyAuctionClaimV2('claim-2', 'nationalTax');
  tax.facts.statutoryDate = { value: '2026-02-01', status: 'verified', source: '교부청구서' };
  creditor.claims.push(tenant, tax);
  data.creditors.push(creditor);

  assert(validateAuctionCaseV2(data));
  assert.equal(data.creditors[0].claims.length, 2);
  assert.equal(data.creditors[0].claims[0].facts.depositAmount.status, 'unknown');
  assert(!validateAuctionCaseV2({ ...data, creditors: [{ ...creditor, claims: [{ ...tenant, facts: { statutoryDate: tax.facts.statutoryDate } }] }] }));
  assert(!validateAuctionCaseV2({ ...data, creditors: [{ ...creditor, claims: [{ ...tenant, facts: { depositAmount: { value: '-1', status: 'verified', source: '' } } }] }] }));
  assert(!validateAuctionCaseV2({ ...data, creditors: [{ ...creditor, claims: [{ ...tenant, events: [{ ...tenant.events[0], date: '2026-02-30' }] }] }] }));
  assert(!validateAuctionCaseV2({ ...data, creditors: [{ ...creditor, claims: [{ ...tenant, events: [{ ...tenant.events[0], kind: 'taxPeriod' }] }] }] }));
});

test('v2 API saves the detailed draft without converting v1 records', async () => {
  const calls = [];
  const routeLoad = load({
    '@/lib/auth': { getUserIdFromRequest: async () => 7 },
    '@/lib/db': { query: async (sql, params) => {
      calls.push({ sql, params });
      return sql.includes('RETURNING id') ? { rows: [{ id: 12 }] } : { rows: [], rowCount: 1 };
    } },
  });
  const list = routeLoad('src/app/api/auction-distributions/route.ts');
  const item = routeLoad('src/app/api/auction-distributions/[id]/route.ts');
  const draft = emptyAuctionCaseV2();
  draft.caseNumber = '2026타경42';
  const creditor = emptyAuctionCreditorV2('c1');
  creditor.name = '은행';
  creditor.claims.push(emptyAuctionClaimV2('claim1', 'mortgage'));
  draft.creditors.push(creditor);

  assert.equal((await list.POST(request('/api/auction-distributions', 'POST', draft))).status, 200);
  assert.deepEqual(JSON.parse(calls[0].params[4]), draft);
  assert.equal((await item.PATCH(request('/api/auction-distributions/12', 'PATCH', draft), { params: Promise.resolve({ id: '12' }) })).status, 200);
  assert.deepEqual(calls[1].params.slice(-3), ['12', 7, '2']);
  assert.match(calls[1].sql, /data->>'version' = \$7/);
  assert.equal((await list.POST(request('/api/auction-distributions', 'POST', { ...draft, version: 3 }))).status, 400);
  assert.equal(calls.length, 2);
});
