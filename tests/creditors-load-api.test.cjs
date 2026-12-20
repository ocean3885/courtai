const test = require('node:test');
const assert = require('node:assert/strict');
const { NextRequest } = require('next/server');
const baseLoad = require('./load-ts.cjs')();

const { matchesSavedListSearch } = baseLoad('src/app/case-input/utils.ts');

test('GET /api/creditors: summary=1 경량 응답(구형 배열 호환 포함) 및 기본 전체 응답에 direct: true를 사용한다', async () => {
  const calls = [];
  const sampleRows = [
    {
      id: 12,
      title: '서울회생법원 홍길동',
      data: JSON.stringify({
        debtorInfo: { name: '홍길동' },
        creditors: [{ id: 'c1' }, { id: 'c2' }],
      }),
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-10T00:00:00.000Z',
      documents: [],
    },
    {
      id: 11,
      title: '구형 목록',
      data: JSON.stringify([{ id: 'legacy-1' }]),
      created_at: '2026-11-01T00:00:00.000Z',
      updated_at: '2026-11-15T00:00:00.000Z',
      documents: [],
    },
  ];

  const loadApi = require('./load-ts.cjs')({
    '@/lib/auth': { getUserIdFromRequest: async () => 7 },
    '@/lib/db': {
      query: async (sql, params, options) => {
        calls.push({ sql, params, options });
        return { rows: sampleRows };
      },
    },
  });

  const route = loadApi('src/app/api/creditors/route.ts');

  const summaryRes = await route.GET(new NextRequest('http://localhost/api/creditors?summary=1'));
  assert.equal(summaryRes.status, 200);
  const summaries = await summaryRes.json();
  assert.deepEqual(summaries, [
    {
      id: '12',
      title: '서울회생법원 홍길동',
      updated_at: '2026-12-10T00:00:00.000Z',
      debtorName: '홍길동',
      creditorCount: 2,
    },
    {
      id: '11',
      title: '구형 목록',
      updated_at: '2026-11-15T00:00:00.000Z',
      debtorName: '',
      creditorCount: 1,
    },
  ]);
  assert.deepEqual(calls[0].options, { direct: true });
  assert.match(calls[0].sql, /FROM __SCHEMA__\.creditor/);
  assert.doesNotMatch(calls[0].sql, /case_documents/);

  const fullRes = await route.GET(new NextRequest('http://localhost/api/creditors'));
  assert.equal(fullRes.status, 200);
  const fullBody = await fullRes.json();
  assert.equal(fullBody.length, 2);
  assert.equal(fullBody[0].data.debtorInfo.name, '홍길동');
  assert.deepEqual(fullBody[0].documents, []);
  assert.deepEqual(calls[1].options, { direct: true });
  assert.match(calls[1].sql, /case_documents/);
});

test('GET/DELETE /api/creditors/[id]: direct: true 적용 및 비숫자 ID 404 차단', async () => {
  const calls = [];
  const loadApi = require('./load-ts.cjs')({
    '@/lib/auth': { getUserIdFromRequest: async () => 7 },
    '@/lib/db': {
      query: async (sql, params, options) => {
        calls.push({ sql, params, options });
        if (sql.includes('DELETE')) return { rows: [], rowCount: 1 };
        return {
          rows: [{
            id: 12,
            title: '테스트 사건',
            data: JSON.stringify({ debtorInfo: { name: '김철수' }, creditors: [] }),
            updated_at: '2026-12-10T00:00:00.000Z',
          }],
        };
      },
    },
  });

  const route = loadApi('src/app/api/creditors/[id]/route.ts');

  assert.equal((await route.GET(new NextRequest('http://localhost/api/creditors/abc'), { params: Promise.resolve({ id: 'abc' }) })).status, 404);
  assert.equal((await route.DELETE(new NextRequest('http://localhost/api/creditors/0', { method: 'DELETE' }), { params: Promise.resolve({ id: '0' }) })).status, 404);
  assert.equal(calls.length, 0);

  const getRes = await route.GET(new NextRequest('http://localhost/api/creditors/12'), { params: Promise.resolve({ id: '12' }) });
  assert.equal(getRes.status, 200);
  const getBody = await getRes.json();
  assert.equal(getBody.title, '테스트 사건');
  assert.equal(getBody.data.debtorInfo.name, '김철수');
  assert.deepEqual(calls[0].options, { direct: true });
  assert.match(calls[0].sql, /__SCHEMA__\.creditor/);

  const delRes = await route.DELETE(new NextRequest('http://localhost/api/creditors/12', { method: 'DELETE' }), { params: Promise.resolve({ id: '12' }) });
  assert.equal(delRes.status, 200);
  assert.deepEqual(calls[1].options, { direct: true });
  assert.match(calls[1].sql, /__SCHEMA__\.creditor/);
});

test('matchesSavedListSearch: 사건명·채무자명·날짜(ISO/점구분) 검색 및 미일치 판별', () => {
  const item = {
    id: '12',
    title: '서울회생법원 개인회생 신청',
    updated_at: '2026-12-10T09:00:00.000Z',
    debtorName: '홍길동',
    creditorCount: 4,
  };
  assert.equal(matchesSavedListSearch(item, ''), true);
  assert.equal(matchesSavedListSearch(item, '개인회생'), true);
  assert.equal(matchesSavedListSearch(item, '홍길동'), true);
  assert.equal(matchesSavedListSearch(item, '2026-12-10'), true);
  assert.equal(matchesSavedListSearch(item, '2026.12.10'), true);
  assert.equal(matchesSavedListSearch(item, '부산회생'), false);
});
