const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NextRequest } = require('next/server');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const baseLoad = require('./load-ts.cjs')();
const {
  FOOTNOTE_CATEGORIES,
  FOOTNOTE_TAG_LIMIT,
  FOOTNOTE_TITLE_LIMIT,
  FootnoteInputError,
  escapeLikePattern,
  formatFootnoteLibraryRow,
  parseFootnoteLibraryInput,
  parseFootnoteSearchQuery,
} = baseLoad('src/lib/footnote-library-validation.ts');
const { statementTextLimit } = baseLoad('src/app/litigation-costs/caseInput.ts');
const repo = baseLoad('src/app/litigation-costs/footnoteLibraryRepository.ts');

const req = (url, method = 'GET', body) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });

const makeDbRow = (overrides = {}) => ({
  id: 1,
  user_id: 7,
  scope: 'personal',
  category: '변호사보수',
  title: '예비적 병합 시 피고별 소가 흡수 안분',
  content: '주위적 청구와 예비적 청구의 경제적 이익이 동일하므로 다액 기준으로 산정한다.',
  tags: ['예비적청구', '흡수'],
  source_ref: '대법원 2022. 7. 18.자 2021마7326 결정',
  use_count: 3,
  last_used_at: '2026-12-10T01:00:00.000Z',
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-10T01:00:00.000Z',
  ...overrides,
});

test('주석 라이브러리 입력 검증: 정상 입력, 태그 정규화, 필수값·길이 제한을 검증한다', () => {
  const parsed = parseFootnoteLibraryInput({
    title: '  소취하 감액  ',
    content: '  변론 없이 소취하되어 규칙상 한도의 1/2만 산입한다.  ',
    category: '감액·특수사례',
    scope: 'shared',
    tags: ' 소취하, 1/2감액, 소취하 , , 민사소송법 ',
    sourceRef: '  변호사보수의 소송비용 산입에 관한 규칙 제6조  ',
  });
  assert.deepEqual(parsed, {
    title: '소취하 감액',
    content: '변론 없이 소취하되어 규칙상 한도의 1/2만 산입한다.',
    category: '감액·특수사례',
    scope: 'shared',
    tags: ['소취하', '1/2감액', '민사소송법'],
    sourceRef: '변호사보수의 소송비용 산입에 관한 규칙 제6조',
  });

  const defaults = parseFootnoteLibraryInput({ title: '기본값', content: '본문' });
  assert.equal(defaults.category, '기타');
  assert.equal(defaults.scope, 'personal');
  assert.deepEqual(defaults.tags, []);
  assert.equal(defaults.sourceRef, '');

  assert.throws(() => parseFootnoteLibraryInput({ title: '  ', content: '본문' }), FootnoteInputError);
  assert.throws(() => parseFootnoteLibraryInput({ title: '제목', content: '' }), FootnoteInputError);
  assert.throws(
    () => parseFootnoteLibraryInput({ title: '가'.repeat(FOOTNOTE_TITLE_LIMIT + 1), content: '본문' }),
    FootnoteInputError,
  );
  assert.throws(
    () => parseFootnoteLibraryInput({ title: '제목', content: '가'.repeat(statementTextLimit + 1) }),
    FootnoteInputError,
  );
  assert.throws(
    () => parseFootnoteLibraryInput({ title: '제목', content: '본문', category: '없는분류' }),
    FootnoteInputError,
  );
  assert.throws(
    () => parseFootnoteLibraryInput({ title: '제목', content: '본문', scope: 'public' }),
    FootnoteInputError,
  );
  assert.throws(
    () => parseFootnoteLibraryInput({
      title: '제목',
      content: '본문',
      tags: Array.from({ length: FOOTNOTE_TAG_LIMIT + 1 }, (_, i) => `태그${i}`),
    }),
    FootnoteInputError,
  );

  assert.equal(escapeLikePattern('100%_원\\테스트'), '100\\%\\_원\\\\테스트');
  const query = parseFootnoteSearchQuery(new URLSearchParams('q=  2021마7326 &category=본소·반소&scope=shared&sort=latest'));
  assert.deepEqual(query, { q: '2021마7326', category: '본소·반소', scope: 'shared', sort: 'latest' });
  const fallbackQuery = parseFootnoteSearchQuery(new URLSearchParams('category=invalid&scope=all&sort=unknown'));
  assert.deepEqual(fallbackQuery, { q: '', category: undefined, scope: undefined, sort: 'popular' });
});

test('주석 라이브러리 API: 인증·검색·권한(개인/공용)·수정·삭제·사용 기록을 처리한다', async () => {
  let currentUser = null;
  let dbRow = makeDbRow({ user_id: 7, scope: 'personal' });
  const calls = [];

  const loadApi = require('./load-ts.cjs')({
    '@/lib/auth': { getUserFromRequest: async () => currentUser },
    '@/lib/db': {
      query: async (sql, params) => {
        calls.push({ sql, params });
        if (sql.includes('SELECT id, user_id, scope FROM litigation_footnote_library')) {
          return { rows: dbRow ? [{ id: dbRow.id, user_id: dbRow.user_id, scope: dbRow.scope }] : [] };
        }
        if (sql.includes('INSERT INTO __SCHEMA__.litigation_footnote_usage')) {
          return { rows: [{ use_count: 2, last_used_at: '2026-12-26T12:00:00.000Z' }] };
        }
        if (sql.includes('UPDATE') && sql.includes('litigation_footnote_library') && sql.includes('use_count = use_count + 1')) {
          if (!dbRow) return { rows: [] };
          if (dbRow.scope === 'personal' && (params.length < 2 || dbRow.user_id !== params[1])) return { rows: [] };
          return { rows: [{ id: dbRow.id, use_count: dbRow.use_count + 1, last_used_at: '2026-12-13T12:00:00.000Z' }] };
        }
        if (sql.includes('INSERT INTO litigation_footnote_library') || sql.includes('UPDATE litigation_footnote_library')) {
          return {
            rows: [
              makeDbRow({
                id: 9,
                user_id: currentUser.id,
                scope: params[sql.startsWith('\n        INSERT') ? 1 : 0],
                category: params[sql.startsWith('\n        INSERT') ? 2 : 1],
                title: params[sql.startsWith('\n        INSERT') ? 3 : 2],
                content: params[sql.startsWith('\n        INSERT') ? 4 : 3],
                tags: params[sql.startsWith('\n        INSERT') ? 5 : 4],
                source_ref: params[sql.startsWith('\n        INSERT') ? 6 : 5],
              }),
            ],
          };
        }
        if (sql.includes('DELETE FROM litigation_footnote_library')) {
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes("scope = 'shared'") && !sql.includes('user_id =')) {
          return {
            rows: [makeDbRow({ id: 2, user_id: 99, scope: 'shared', title: '공용 주석' })],
          };
        }
        return {
          rows: [
            makeDbRow({ id: 1, user_id: 7, scope: 'personal' }),
            makeDbRow({ id: 2, user_id: 99, scope: 'shared', title: '공용 주석' }),
          ],
        };
      },
    },
  });

  const listRoute = loadApi('src/app/api/litigation-costs/footnotes/route.ts');
  const itemRoute = loadApi('src/app/api/litigation-costs/footnotes/[id]/route.ts');
  const useRoute = loadApi('src/app/api/litigation-costs/footnotes/[id]/use/route.ts');

  // 비로그인: 공용 주석 조회·사용 기록만 허용, 개인 주석 및 쓰기(등록/수정/삭제)는 차단
  const guestListRes = await listRoute.GET(req('/api/litigation-costs/footnotes'));
  assert.equal(guestListRes.status, 200);
  const guestListBody = await guestListRes.json();
  assert.equal(guestListBody.isAuthenticated, false);
  assert.equal(guestListBody.canManageShared, false);
  assert.equal(guestListBody.items.length, 1);
  assert.equal(guestListBody.items[0].scope, 'shared');
  assert.equal(guestListBody.items[0].canEdit, false);

  const guestPersonalRes = await listRoute.GET(req('/api/litigation-costs/footnotes?scope=personal'));
  assert.equal(guestPersonalRes.status, 200);
  const guestPersonalBody = await guestPersonalRes.json();
  assert.deepEqual(guestPersonalBody.items, []);
  assert.equal(guestPersonalBody.isAuthenticated, false);

  assert.equal((await listRoute.POST(req('/api/litigation-costs/footnotes', 'POST', { title: 't', content: 'c' }))).status, 401);
  assert.equal((await itemRoute.PATCH(req('/api/litigation-costs/footnotes/1', 'PATCH', {}), { params: Promise.resolve({ id: '1' }) })).status, 401);
  assert.equal((await itemRoute.DELETE(req('/api/litigation-costs/footnotes/1', 'DELETE'), { params: Promise.resolve({ id: '1' }) })).status, 401);

  // 비로그인 사용 기록: 개인 주석은 404, 공용 주석은 200
  dbRow = makeDbRow({ id: 1, user_id: 7, scope: 'personal' });
  assert.equal((await useRoute.POST(req('/api/litigation-costs/footnotes/1/use', 'POST'), { params: Promise.resolve({ id: '1' }) })).status, 404);
  dbRow = makeDbRow({ id: 2, user_id: 99, scope: 'shared', use_count: 3 });
  const guestUseRes = await useRoute.POST(req('/api/litigation-costs/footnotes/2/use', 'POST'), { params: Promise.resolve({ id: '2' }) });
  assert.equal(guestUseRes.status, 200);
  assert.equal((await guestUseRes.json()).useCount, 4);
  dbRow = makeDbRow({ id: 1, user_id: 7, scope: 'personal' });

  // 일반 사용자 조회 + 검색/정렬
  currentUser = { id: 7, username: 'lawyer', role: 'USER' };
  const listRes = await listRoute.GET(req('/api/litigation-costs/footnotes?q=100%25&category=%EB%B3%80%ED%98%B8%EC%82%AC%EB%B3%B4%EC%88%98&sort=recent'));
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.equal(listBody.canManageShared, false);
  assert.equal(listBody.items[0].canEdit, true);
  assert.equal(listBody.items[1].canEdit, false);
  assert.match(calls.at(-1).sql, /LEFT JOIN __SCHEMA__\.litigation_footnote_usage/);
  assert.match(calls.at(-1).sql, /ORDER BY u\.last_used_at DESC NULLS LAST/);
  assert.match(calls.at(-1).sql, /LIMIT 500/);
  assert.deepEqual(calls.at(-1).params, [7, '변호사보수', '%100\\%%']);

  // 일반 사용자 공용 등록 시 403, 개인 등록 성공
  const deniedShared = await listRoute.POST(req('/api/litigation-costs/footnotes', 'POST', {
    title: '공용 시도', content: '본문', scope: 'shared',
  }));
  assert.equal(deniedShared.status, 403);

  const createdPersonal = await listRoute.POST(req('/api/litigation-costs/footnotes', 'POST', {
    title: '개인 주석', content: '본문', category: FOOTNOTE_CATEGORIES[0], tags: ['태그1'],
  }));
  assert.equal(createdPersonal.status, 200);
  assert.equal((await createdPersonal.json()).item.scope, 'personal');

  // 타인 개인 주석 수정·삭제 차단 (404)
  dbRow = makeDbRow({ id: 5, user_id: 99, scope: 'personal' });
  assert.equal((await itemRoute.PATCH(req('/api/litigation-costs/footnotes/5', 'PATCH', { title: 't', content: 'c' }), { params: Promise.resolve({ id: '5' }) })).status, 404);
  assert.equal((await itemRoute.DELETE(req('/api/litigation-costs/footnotes/5', 'DELETE'), { params: Promise.resolve({ id: '5' }) })).status, 404);

  // 일반 사용자 공용 주석 수정·삭제 403
  dbRow = makeDbRow({ id: 2, user_id: 99, scope: 'shared' });
  assert.equal((await itemRoute.PATCH(req('/api/litigation-costs/footnotes/2', 'PATCH', { title: 't', content: 'c' }), { params: Promise.resolve({ id: '2' }) })).status, 403);
  assert.equal((await itemRoute.DELETE(req('/api/litigation-costs/footnotes/2', 'DELETE'), { params: Promise.resolve({ id: '2' }) })).status, 403);

  // 관리자 공용 등록·수정·삭제 허용
  currentUser = { id: 1, username: 'admin', role: 'ADMIN' };
  const adminCreate = await listRoute.POST(req('/api/litigation-costs/footnotes', 'POST', {
    title: '공용 주석', content: '공용 본문', scope: 'shared',
  }));
  assert.equal(adminCreate.status, 200);
  const adminPatch = await itemRoute.PATCH(req('/api/litigation-costs/footnotes/2', 'PATCH', {
    title: '수정된 공용', content: '수정 본문', scope: 'shared',
  }), { params: Promise.resolve({ id: '2' }) });
  assert.equal(adminPatch.status, 200);
  const adminDel = await itemRoute.DELETE(req('/api/litigation-costs/footnotes/2', 'DELETE'), { params: Promise.resolve({ id: '2' }) });
  assert.equal(adminDel.status, 200);

  // 사용 기록 업데이트 (공용 주석은 일반 사용자도 카운트 + 개인 usage UPSERT)
  currentUser = { id: 7, username: 'lawyer', role: 'USER' };
  const useRes = await useRoute.POST(req('/api/litigation-costs/footnotes/2/use', 'POST'), { params: Promise.resolve({ id: '2' }) });
  assert.equal(useRes.status, 200);
  const useBody = await useRes.json();
  assert.equal(useBody.useCount, 4);
  assert.equal(useBody.myUseCount, 2);
  assert.equal(useBody.myLastUsedAt, '2026-12-26T12:00:00.000Z');
  assert.ok(calls.some(c => c.sql.includes('INSERT INTO __SCHEMA__.litigation_footnote_usage')));
  assert.equal((await useRoute.POST(req('/api/litigation-costs/footnotes/0/use', 'POST'), { params: Promise.resolve({ id: '0' }) })).status, 404);
});

test('주석 라이브러리 API: usage 테이블 미적용(42P01) 환경에서도 목록·사용 기록이 안전하게 폴백한다', async () => {
  const loadFallbackApi = require('./load-ts.cjs')({
    '@/lib/auth': { getUserFromRequest: async () => ({ id: 7, username: 'lawyer', role: 'USER' }) },
    '@/lib/db': {
      query: async (sql) => {
        if (sql.includes('litigation_footnote_usage')) {
          const err = new Error('relation does not exist');
          err.code = '42P01';
          throw err;
        }
        if (sql.includes('UPDATE') && sql.includes('use_count = use_count + 1')) {
          return { rows: [{ id: 2, use_count: 5, last_used_at: '2026-12-26T12:00:00.000Z' }] };
        }
        return { rows: [makeDbRow({ id: 2, user_id: 99, scope: 'shared', use_count: 4 })] };
      },
    },
  });
  const listRes = await loadFallbackApi('src/app/api/litigation-costs/footnotes/route.ts').GET(req('/api/litigation-costs/footnotes'));
  assert.equal(listRes.status, 200);
  const listBody = await listRes.json();
  assert.equal(listBody.items[0].myUseCount, 0);

  const useRes = await loadFallbackApi('src/app/api/litigation-costs/footnotes/[id]/use/route.ts').POST(
    req('/api/litigation-costs/footnotes/2/use', 'POST'),
    { params: Promise.resolve({ id: '2' }) },
  );
  assert.equal(useRes.status, 200);
  const useBody = await useRes.json();
  assert.equal(useBody.myUseCount, 5);
});

test('주석 라이브러리 클라이언트 repository: 조회·등록·수정·삭제·사용기록 및 401 오류 메시지를 검증한다', async () => {
  const sampleItem = formatFootnoteLibraryRow(makeDbRow({ id: 3, user_id: 7 }), { id: 7, role: 'USER' });

  const unauthFetch = async () => new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
  await assert.rejects(() => repo.listFootnoteLibrary({}, unauthFetch), /로그인 후 주석 라이브러리를 사용할 수 있습니다/);
  assert.equal(await repo.recordFootnoteUse(3, unauthFetch), null);

  let requestedUrl = '';
  const listResult = await repo.listFootnoteLibrary(
    { q: '예비적', category: '본소·반소', scope: 'shared', sort: 'latest' },
    async url => {
      requestedUrl = url;
      return new Response(JSON.stringify({ items: [sampleItem], canManageShared: false }), { status: 200 });
    },
  );
  assert.match(requestedUrl, /category=%EB%B3%B8%EC%86%8C%C2%B7%EB%B0%98%EC%86%8C/);
  assert.match(requestedUrl, /scope=shared/);
  assert.match(requestedUrl, /sort=latest/);
  assert.equal(listResult.items.length, 1);

  const created = await repo.createFootnoteLibraryItem(
    { title: '제목', content: '본문', category: '기타', scope: 'personal', tags: [], sourceRef: '' },
    async () => new Response(JSON.stringify({ item: sampleItem, message: '저장됨' }), { status: 200 }),
  );
  assert.equal(created.item.id, 3);

  const updated = await repo.updateFootnoteLibraryItem(
    3,
    { title: '수정', content: '본문', category: '기타', scope: 'personal', tags: [], sourceRef: '' },
    async () => new Response(JSON.stringify({ item: { ...sampleItem, title: '수정' }, message: '수정됨' }), { status: 200 }),
  );
  assert.equal(updated.item.title, '수정');

  const deleted = await repo.deleteFootnoteLibraryItem(
    3,
    async () => new Response(JSON.stringify({ id: 3, message: '삭제됨' }), { status: 200 }),
  );
  assert.equal(deleted.id, 3);

  const used = await repo.recordFootnoteUse(
    3,
    async () => new Response(JSON.stringify({ id: 3, useCount: 4, lastUsedAt: '2026-12-13T12:00:00.000Z' }), { status: 200 }),
  );
  assert.equal(used.useCount, 4);
});

test('CostReview 화면에 라이브러리에서 찾기 버튼과 라이브러리 모달/저장 버튼이 연동된다', () => {
  const CostReview = baseLoad('src/app/litigation-costs/CostReview.tsx').CostReview;
  const FootnoteLibraryModal = baseLoad('src/app/litigation-costs/FootnoteLibraryModal.tsx').FootnoteLibraryModal;

  const parties = [
    { id: 'a', name: '김원고', group: '신청인' },
    { id: 'b', name: '이피고', group: '피신청인' },
  ];
  const stages = [{
    id: 'first',
    level: '1심',
    number: '2026가합100',
    value: '30000000',
    mainValueTarget: '신청인측',
    members: { a: {}, b: {} },
    costs: [{ id: 'c1', payer: 'a', kind: '인지대', paid: '100000', refund: '0', ids: ['a'], shared: false, method: '' }],
    rules: [{ id: 'r1', left: ['a'], right: ['b'], mode: '2측 전부 부담', n: '1', d: '1', scope: '1심 비용' }],
  }];

  const reviewMarkup = renderToStaticMarkup(React.createElement(CostReview, {
    parties,
    stages,
    applicationCosts: [],
    label: p => p.name,
    onGoToExpense() {},
    onGoToOrders() {},
    onGoToApplication() {},
    onGoToApplicationBasis() {},
    statementNotes: { overrides: {}, customFootnotes: [] },
    onStatementNotesChange() {},
  }));
  assert.match(reviewMarkup, /주석 추가/);
  assert.match(reviewMarkup, /라이브러리에서 찾기/);

  const modalBrowseMarkup = renderToStaticMarkup(React.createElement(FootnoteLibraryModal, {
    initialView: { mode: 'browse' },
    existingTexts: [],
    canInsertMore: true,
    onInsert() {},
    onClose() {},
  }));
  assert.match(modalBrowseMarkup, /aria-label="주석 라이브러리"/);
  assert.match(modalBrowseMarkup, /aria-label="주석 검색"/);
  assert.match(modalBrowseMarkup, /\+ 새 주석 등록/);
  assert.match(modalBrowseMarkup, /#137975/);
  assert.match(modalBrowseMarkup, /#e5f2f1/);
  assert.match(modalBrowseMarkup, />초기화</);
  assert.match(modalBrowseMarkup, /<footer/);

  // 비로그인 빈 목록에서는 '+ 새 주석 등록' 버튼 및 안내 문구가 노출되지 않음
  repo.setCachedFootnoteLibrary({ items: [], canManageShared: false, isAuthenticated: false });
  const guestEmptyMarkup = renderToStaticMarkup(React.createElement(FootnoteLibraryModal, {
    initialView: { mode: 'browse' },
    existingTexts: [],
    canInsertMore: true,
    isGuest: true,
    onInsert() {},
    onClose() {},
  }));
  assert.doesNotMatch(guestEmptyMarkup, /\+ 새 주석 등록/);
  assert.doesNotMatch(guestEmptyMarkup, /role="tablist"/);
  assert.match(guestEmptyMarkup, /로그인하면 개인 주석을 등록·관리/);

  // 로그인 유저: 내 주석 0건이면 공용 주석 탭이 기본으로 열리고 4개 탭과 '내 주석으로 복사' 버튼이 표시됨
  const sharedSample = formatFootnoteLibraryRow(
    makeDbRow({ id: 20, user_id: 1, scope: 'shared', title: '공용 샘플', use_count: 10, my_use_count: 2, my_last_used_at: '2026-12-26T11:00:00.000Z' }),
    { id: 7, role: 'USER' },
  );
  repo.setCachedFootnoteLibrary({ items: [sharedSample], canManageShared: false, isAuthenticated: true });
  const authSharedMarkup = renderToStaticMarkup(React.createElement(FootnoteLibraryModal, {
    initialView: { mode: 'browse' },
    existingTexts: [],
    canInsertMore: true,
    onInsert() {},
    onClose() {},
  }));
  assert.match(authSharedMarkup, /role="tablist"/);
  assert.match(authSharedMarkup, /내 주석 \(0\)/);
  assert.match(authSharedMarkup, /공용 주석 \(1\)/);
  assert.match(authSharedMarkup, /최근 사용 \(1\)/);
  assert.match(authSharedMarkup, /자주 사용 \(1\)/);
  assert.match(authSharedMarkup, /내 사용 2회/);
  assert.match(authSharedMarkup, /내 주석으로 복사/);

  // 비로그인 유저: 공용 주석 카드에 '내 주석으로 복사' 미노출, 전체 '사용 N회' 표기
  repo.setCachedFootnoteLibrary({ items: [sharedSample], canManageShared: false, isAuthenticated: false });
  const guestSharedMarkup = renderToStaticMarkup(React.createElement(FootnoteLibraryModal, {
    initialView: { mode: 'browse' },
    existingTexts: [],
    canInsertMore: true,
    isGuest: true,
    onInsert() {},
    onClose() {},
  }));
  assert.doesNotMatch(guestSharedMarkup, /내 주석으로 복사/);
  assert.match(guestSharedMarkup, /사용 10회/);
  repo.clearFootnoteLibraryCache();

  const modalCreateMarkup = renderToStaticMarkup(React.createElement(FootnoteLibraryModal, {
    initialView: { mode: 'create', content: '새로 축적할 주석 내용', autoInsert: true },
    existingTexts: [],
    canInsertMore: true,
    onInsert() {},
    onClose() {},
  }));
  assert.match(modalCreateMarkup, /새 라이브러리 주석 등록/);
  assert.match(modalCreateMarkup, /새로 축적할 주석 내용/);
  assert.match(modalCreateMarkup, /저장 후 이 사건 주석에도 바로 추가/);

  // 운영자 캐시 상태에서 등록 폼을 열면 공유 범위 기본값이 shared(전체 공용 주석)로 선택됨
  repo.setCachedFootnoteLibrary({ items: [], canManageShared: true, isAuthenticated: true });
  const adminCreateMarkup = renderToStaticMarkup(React.createElement(FootnoteLibraryModal, {
    initialView: { mode: 'create', content: '운영자 공용 주석', autoInsert: false },
    existingTexts: [],
    canInsertMore: true,
    onInsert() {},
    onClose() {},
  }));
  assert.match(adminCreateMarkup, /<option value="shared" selected="">전체 공용 주석<\/option>/);
  repo.clearFootnoteLibraryCache();
});

test('filterAndSortFootnotes 및 loadAllFootnoteLibrary 캐시/401 초기화를 검증한다', async () => {
  const items = [
    formatFootnoteLibraryRow(makeDbRow({
      id: 1,
      user_id: 7,
      scope: 'personal',
      category: '변호사보수',
      title: 'A 보수',
      content: '착수금 기준',
      tags: ['보수'],
      source_ref: '대법원 2020마1',
      use_count: 1,
      last_used_at: '2026-12-10T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    }), { id: 7, role: 'USER' }),
    formatFootnoteLibraryRow(makeDbRow({
      id: 2,
      user_id: 1,
      scope: 'shared',
      category: '기타',
      title: 'B 공통',
      content: '인지대 환급',
      tags: ['환급', '공통'],
      source_ref: '민사소송법 제110조',
      use_count: 5,
      last_used_at: '2026-12-05T00:00:00.000Z',
      updated_at: '2026-12-02T00:00:00.000Z',
    }), { id: 7, role: 'USER' }),
    formatFootnoteLibraryRow(makeDbRow({
      id: 3,
      user_id: 1,
      scope: 'shared',
      category: '변호사보수',
      title: 'C 최신',
      content: '성공보수',
      tags: ['약정'],
      source_ref: '2022마999',
      use_count: 0,
      last_used_at: null,
      updated_at: '2026-12-15T00:00:00.000Z',
    }), { id: 7, role: 'USER' }),
  ];

  // 정렬 검증
  assert.deepEqual(repo.filterAndSortFootnotes(items, { sort: 'popular' }).map(i => i.id), [2, 1, 3]);
  assert.deepEqual(repo.filterAndSortFootnotes(items, { sort: 'recent' }).map(i => i.id), [1, 2, 3]);
  assert.deepEqual(repo.filterAndSortFootnotes(items, { sort: 'latest' }).map(i => i.id), [3, 2, 1]);

  // 필터 검증 (scope, category, q: 제목·본문·출처·태그)
  assert.deepEqual(repo.filterAndSortFootnotes(items, { scope: 'personal' }).map(i => i.id), [1]);
  assert.deepEqual(repo.filterAndSortFootnotes(items, { category: '변호사보수', sort: 'popular' }).map(i => i.id), [1, 3]);
  assert.deepEqual(repo.filterAndSortFootnotes(items, { q: '환급' }).map(i => i.id), [2]);
  assert.deepEqual(repo.filterAndSortFootnotes(items, { q: '2022마999' }).map(i => i.id), [3]);
  assert.deepEqual(repo.filterAndSortFootnotes(items, { q: '보수', scope: 'shared', sort: 'latest' }).map(i => i.id), [3]);

  // 개인 사용 기록 기준 필터링·정렬 검증 (공용·개인 혼합)
  const mixedUsage = [
    formatFootnoteLibraryRow(makeDbRow({
      id: 11, user_id: 7, scope: 'personal', use_count: 1, last_used_at: '2026-12-20T00:00:00.000Z',
      my_use_count: 1, my_last_used_at: '2026-12-20T00:00:00.000Z',
    }), { id: 7, role: 'USER' }),
    formatFootnoteLibraryRow(makeDbRow({
      id: 12, user_id: 1, scope: 'shared', use_count: 99, last_used_at: '2026-12-26T00:00:00.000Z',
      my_use_count: 0, my_last_used_at: null,
    }), { id: 7, role: 'USER' }),
    formatFootnoteLibraryRow(makeDbRow({
      id: 13, user_id: 1, scope: 'shared', use_count: 4, last_used_at: '2026-12-18T00:00:00.000Z',
      my_use_count: 3, my_last_used_at: '2026-12-18T00:00:00.000Z',
    }), { id: 7, role: 'USER' }),
  ];
  assert.deepEqual(
    repo.filterAndSortFootnotes(mixedUsage, { sort: 'recent', onlyUsed: true, usePersonalUsage: true }).map(i => i.id),
    [11, 13],
  );
  assert.deepEqual(
    repo.filterAndSortFootnotes(mixedUsage, { sort: 'popular', onlyUsed: true, usePersonalUsage: true }).map(i => i.id),
    [13, 11],
  );

  // 캐시 히트 검증
  repo.clearFootnoteLibraryCache();
  let fetchCount = 0;
  const okFetch = async () => {
    fetchCount++;
    return new Response(JSON.stringify({ items, canManageShared: true }), { status: 200 });
  };
  const first = await repo.loadAllFootnoteLibrary({}, okFetch);
  const second = await repo.loadAllFootnoteLibrary({}, okFetch);
  assert.equal(fetchCount, 1);
  assert.equal(first.items.length, 3);
  assert.equal(second.canManageShared, true);
  assert.ok(repo.getCachedFootnoteLibrary());

  // 401 오류 시 캐시 초기화 검증
  const unauthFetch = async () => new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 });
  await assert.rejects(() => repo.loadAllFootnoteLibrary({ force: true }, unauthFetch), /로그인 후/);
  assert.equal(repo.getCachedFootnoteLibrary(), null);

  // 주석 삽입 문자열에 근거 규정 첨부 및 중복 방지 검증
  assert.equal(
    repo.formatFootnoteInsertText({ content: '다액 기준으로 산정한다.', sourceRef: '대법원 2022. 7. 18.자 2021마7326 결정' }),
    '다액 기준으로 산정한다(대법원 2022. 7. 18.자 2021마7326 결정).',
  );
  assert.equal(
    repo.formatFootnoteInsertText({ content: '다액 기준으로 산정함', sourceRef: '민사소송법 제110조' }),
    '다액 기준으로 산정함(민사소송법 제110조)',
  );
  assert.equal(
    repo.formatFootnoteInsertText({ content: '민사소송법 제110조에 따라 산정한다.', sourceRef: '민사소송법 제110조' }),
    '민사소송법 제110조에 따라 산정한다.',
  );
  assert.equal(
    repo.formatFootnoteInsertText({ content: '근거 없는 주석', sourceRef: '   ' }),
    '근거 없는 주석',
  );
});
