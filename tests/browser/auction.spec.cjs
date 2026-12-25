const { test, expect } = require('@playwright/test');
const load = require('../load-ts.cjs')();
const { prepareSave } = load('src/lib/auction/storage.ts');

const title = '2025타경1001';
const owner = '시험사업주';
const user = { id: 901, username: 'auction-browser', role: 'USER' };

function box(root, label) {
  // The label key stays stable when the visible label includes an input-required marker.
  return root.locator('[data-field-label=' + JSON.stringify(label) + ']');
}

const control = (root, label) => box(root, label).locator('input,select').first();
const yes = (root, label) => box(root, label).getByRole('button', { name: '예', exact: true });

async function signIn(page) {
  let saved;
  const requests = [];
  await page.route('**/api/auth/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path === '/api/auth/login' || path === '/api/auth/me' ? { user } : {} });
  });
  await page.route('**/api/auction-distributions**', async route => {
    const request = route.request();
    requests.push(request.method());
    if (request.method() === 'POST' || request.method() === 'PATCH') {
      const record = prepareSave(request.postDataJSON());
      if (!record) return route.fulfill({ status: 400, json: { error: '저장 형식 오류' } });
      saved = record;
      return route.fulfill({ json: { id: 1 } });
    }
    if (new URL(request.url()).pathname.endsWith('/1')) {
      return route.fulfill({ json: { data: saved } });
    }
    return route.fulfill({ json: saved ? [{
      id: 1, title, court: '', version: '3', editor: 'unified', updated_at: '2025-06-01T00:00:00Z',
    }] : [] });
  });
  await page.goto('/auth/login');
  await page.getByLabel('아이디').fill(user.username);
  await page.getByLabel('비밀번호').fill('local-browser-test');
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: '업무 홈', exact: true })).toBeVisible();
  await page.getByRole('link', { name: '경매배당 열기', exact: true }).click();
  await expect(page).toHaveURL(/\/auction-distribution$/);
  await expect(page.getByRole('button', { name: '저장', exact: true })).toBeEnabled();
  return { requests, saved: () => saved };
}

async function setup(page, { housing = false } = {}) {
  const state = await signIn(page);
  const fields = page.locator('#case-fields');
  for (const [label, value] of Object.entries({
    사건번호: title, '현재 소유자': owner, 매각대금: '50000000',
    '첫 경매개시결정 등기일': '2025-01-01', '배당요구 종기': '2025-03-01', 배당기일: '2025-05-01',
  })) await control(fields, label).fill(value);
  await control(fields, '공유지분 여부').selectOption('no');
  if (housing) {
    await control(fields, '건물 유형').selectOption('housing');
    await control(fields, '소재지 (보호 지역)').selectOption('seoul');
  }
  await page.getByRole('button', { name: /다음: ② 채권 입력/ }).click();
  return state;
}

async function preview(page, entries, recipients = []) {
  await page.getByRole('button', { name: /③ 배당표/ }).first().click();
  await page.getByRole('button', { name: '배당표 미리보기', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '배당표 미리보기' });
  for (const { name, amount } of entries) {
    const table = dialog.getByRole('table', { name: '배당표' }).filter({
      has: page.getByRole('cell', { name, exact: true }),
    });
    await expect(table).toHaveCount(1);
    const names = table.getByRole('row').filter({ hasText: /채\s*권\s*자/ }).getByRole('cell');
    const values = table.getByRole('row').filter({ hasText: /배\s*당\s*액/ }).getByRole('cell');
    const index = (await names.allTextContents()).indexOf(name);
    expect(index).toBeGreaterThan(0);
    await expect(values.nth(index)).toHaveText(amount);
  }
  for (const { name, amount } of recipients) {
    await expect(dialog.locator('.ad-annex-content').filter({
      hasText: new RegExp(name + '\\s+' + amount + '원'),
    })).toHaveCount(1);
  }
  await dialog.getByRole('button', { name: '닫기' }).click();
}

async function saveAndReopen(page, state) {
  const posted = page.waitForResponse(res =>
    res.url().endsWith('/api/auction-distributions') && res.request().method() === 'POST');
  await page.getByRole('button', { name: '저장', exact: true }).click();
  expect((await posted).ok()).toBe(true);
  await expect(page.getByRole('button', { name: '수정 저장', exact: true })).toBeEnabled();
  expect(state.saved()?.snapshot.draft).toBeTruthy();
  await reopen(page);
  expect(state.requests).toContain('POST');
}

async function reopen(page) {
  await page.getByRole('button', { name: '새 사건', exact: true }).click();
  await page.getByRole('button', { name: '불러오기', exact: true }).click();
  const row = page.getByText(title, { exact: true }).last();
  await expect(row).toBeVisible();
  await page.getByRole('button', { name: '불러오기', exact: true }).last().click();
  await expect(page.getByText('사건을 불러왔습니다.', { exact: true })).toBeVisible();
  await expect(control(page.locator('#case-fields'), '사건번호')).toHaveValue(title);
}

test('임금 대지급금의 수령인과 금액을 저장 후에도 보존한다', async ({ page }) => {
  const state = await setup(page);
  await page.getByRole('button', { name: '+ 임금', exact: true }).click();
  const form = page.locator('[data-wage-form]');
  await page.getByLabel('근로자명', { exact: true }).fill('시험근로자');
  await form.getByRole('button', { name: /현재 소유자 이름 사용/ }).click();
  await yes(form, '사업주 소유 재산 확인').click();
  await control(form, '배당요구일').fill('2025-02-01');
  await control(form, '최종 3개월 임금').fill('10000000');
  await control(form, '증빙 종류').fill('확정판결');
  await control(form, '증빙 제출일').fill('2025-02-01');
  await yes(form, '근로자성·체불액·우선변제 범위 소명 확인').click();
  await form.getByLabel('근로복지공단 대지급금 있음').check();
  await control(form, '대지급금 지급액').fill('4000000');
  await control(form, '대지급금 지급일').fill('2025-03-05');
  await yes(form, '최우선분 대지급 및 배당표 확정 전 대위 소명 확인').click();
  const entries = [{ name: '시험근로자', amount: '10,000,000' }];
  const recipients = [{ name: '시험근로자', amount: '6,000,000' }, { name: '근로복지공단', amount: '4,000,000' }];
  await preview(page, entries, recipients);
  await saveAndReopen(page, state);
  await preview(page, entries, recipients);
});

test('전세권 배당요구일을 수정하고 다시 열면 변경된 배당표를 확인할 수 있다', async ({ page }) => {
  const state = await setup(page, { housing: true });
  await page.getByRole('button', { name: '+ 전세권', exact: true }).click();
  await page.getByLabel('전세권자명', { exact: true }).fill('시험전세권자');
  const editor = page.locator('#claim-0');
  await control(editor, '전세권 등기일').fill('2022-04-01');
  await control(editor, '전세금').fill('21000000');
  await control(editor, '배당요구일').fill('2025-02-01');
  const entries = [{ name: '시험전세권자', amount: '21,000,000' }];
  await preview(page, entries);
  await saveAndReopen(page, state);
  await page.getByRole('button', { name: /② 채권 입력/ }).first().click();
  await expect(control(editor, '배당요구일')).toHaveValue('2025-02-01');
  await control(editor, '배당요구일').fill('2025-03-02');
  await page.getByRole('button', { name: /③ 배당표/ }).first().click();
  await expect(page.getByRole('button', { name: '배당표 미리보기' })).toBeDisabled();
  await page.getByRole('button', { name: /② 채권 입력/ }).first().click();
  await control(editor, '배당요구일').fill('2025-03-01');
  const patched = page.waitForResponse(res => res.request().method() === 'PATCH' && res.url().endsWith('/auction-distributions/1'));
  await page.getByRole('button', { name: '수정 저장', exact: true }).click();
  expect((await patched).ok()).toBe(true);
  expect(state.saved().input.creditors[0].claims[0].demandDate).toBe('2025-03-01');
  await expect(page.getByRole('button', { name: '수정 저장', exact: true })).toBeEnabled();
  await reopen(page);
  await preview(page, entries);
});

test('공과금 원금과 가산액을 합산하고 우선권 미확인 시 미리보기를 보류한다', async ({ page }) => {
  const state = await setup(page);
  await page.getByRole('button', { name: '+ 공과금·보험료', exact: true }).click();
  await page.getByLabel('공과금 기관명', { exact: true }).fill('국민건강보험공단');
  const editor = page.locator('#claim-0');
  for (const [label, value] of Object.entries({
    '근거 법률·부과 종류': '국민건강보험료', 납부기한: '2024-11-01',
    원금: '2000000', '가산액 (선택)': '150000', 교부청구일: '2025-02-01',
  })) await control(editor, label).fill(value);
  await page.getByRole('button', { name: /③ 배당표/ }).first().click();
  await expect(page.getByRole('button', { name: '배당표 미리보기' })).toBeDisabled();
  await page.getByRole('button', { name: /② 채권 입력/ }).first().click();
  await editor.getByRole('button', { name: /기관명 사용/ }).click();
  await yes(editor, '우선변제 규정 확인').click();
  const entries = [{ name: '국민건강보험공단', amount: '2,150,000' }];
  await preview(page, entries);
  await saveAndReopen(page, state);
  await preview(page, entries);
});

test('복수 재원에서 채권과 빈 재원의 잉여금을 따로 저장하고 출력한다', async ({ page }) => {
  const state = await setup(page);
  await page.getByRole('button', { name: /① 사건\s*·기준 설정/ }).first().click();
  await page.getByRole('button', { name: '+ 매각물건별 배당 설정', exact: true }).click();
  await page.getByLabel('매각·배분 방식').selectOption('manual');
  for (const [name, sale, recipient] of [['물건 1', '20000000', '시험소유자'], ['물건 2', '30000000', '시험신청인']]) {
    const fund = page.getByRole('group', { name, exact: true });
    await control(fund, '매각대금').fill(sale);
    await control(fund, '집행비용 (선택)').fill('0');
    await fund.getByRole('button', { name: '귀속자 변경' }).click();
    await control(fund, '잉여금 귀속자').fill(recipient);
    await control(fund, '귀속자 표시 (선택)').fill('신청인');
  }
  await page.getByRole('button', { name: /다음: ② 채권 입력/ }).click();
  await page.getByRole('button', { name: '+ 임금', exact: true }).click();
  const form = page.locator('[data-wage-form]');
  await page.getByLabel('근로자명', { exact: true }).fill('시험근로자');
  await page.getByRole('group', { name: '배당 대상 물건' }).getByLabel('물건 1', { exact: true }).check();
  await form.getByRole('button', { name: /현재 소유자 이름 사용/ }).click();
  await yes(form, '사업주 소유 재산 확인').click();
  await control(form, '배당요구일').fill('2025-02-01');
  await control(form, '최종 3개월 임금').fill('10000000');
  await control(form, '증빙 종류').fill('확정판결');
  await control(form, '증빙 제출일').fill('2025-02-01');
  await yes(form, '근로자성·체불액·우선변제 범위 소명 확인').click();
  const entries = [{ name: '시험근로자', amount: '10,000,000' }, { name: '시험신청인', amount: '30,000,000' }];
  await preview(page, entries);
  await saveAndReopen(page, state);
  expect(state.saved().snapshot.pools.map(pool => pool.result.draft.remainder)).toEqual(['10000000','30000000']);
  await preview(page, entries);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByRole('button', { name: /① 사건\s*·기준 설정/ }).first().click();
  await expect(page.locator('#distribution-pools')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('당해세 한 건의 물건별 안분과 확정 부담액을 미리보기에서 확인한다', async ({ page }) => {
  const state = await setup(page);
  await page.getByRole('button', { name: /① 사건\s*·기준 설정/ }).first().click();
  await page.getByRole('button', { name: '+ 매각물건별 배당 설정', exact: true }).click();
  await page.getByLabel('매각·배분 방식').selectOption('manual');
  for (const [name, sale] of [['물건 1', '20000000'], ['물건 2', '30000000']]) {
    const fund = page.getByRole('group', { name, exact: true });
    await control(fund, '매각대금').fill(sale);
    await control(fund, '집행비용 (선택)').fill('0');
    await fund.getByRole('button', { name: '귀속자 변경' }).click();
    await control(fund, '잉여금 귀속자').fill(owner);
    await control(fund, '귀속자 표시 (선택)').fill('소유자');
  }
  await page.getByRole('button', { name: /다음: ② 채권 입력/ }).click();
  await page.getByRole('button', { name: '+ 지방세', exact: true }).click();
  await page.getByLabel('채권자명 또는 기관명', { exact: true }).fill('시험시청');
  const editor = page.locator('#claim-0');
  await control(editor, '지방세 세목').selectOption('재산세');
  await yes(editor, '해당 부동산에 부과된 세금').click();
  await control(editor, '압류 구분').selectOption('none');
  await control(editor, '납세자').fill(owner);
  await control(editor, '법정기일').fill('2024-12-01');
  await control(editor, '본세').fill('1000000');
  await control(editor, '교부청구일').fill('2025-02-01');
  const links = editor.getByRole('group', { name: '배당 대상 물건' });
  await links.getByLabel('물건 1', { exact: true }).check();
  await links.getByLabel('물건 2', { exact: true }).check();
  await control(links, '당해세 배분 방식').selectOption('ratio');
  await page.getByRole('button', { name: /③ 배당표/ }).first().click();
  await expect(page.getByText('이 물건의 당해세 부담액 400,000원')).toBeVisible();
  await expect(page.getByText('이 물건의 당해세 부담액 600,000원')).toBeVisible();
  await page.getByRole('button', { name: /② 채권 입력/ }).first().click();
  await control(links, '당해세 배분 방식').selectOption('manual');
  await control(links, '물건 1 당해세 부담액').fill('450000');
  await control(links, '물건 2 당해세 부담액').fill('550000');
  await page.getByRole('button', { name: /③ 배당표/ }).first().click();
  await page.getByRole('button', { name: '배당표 미리보기', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '배당표 미리보기' });
  await expect(dialog.getByText(/이 물건의 당해세 부담액 · 450,000원/)).toHaveCount(1);
  await expect(dialog.getByText(/이 물건의 당해세 부담액 · 550,000원/)).toHaveCount(1);
  await dialog.getByRole('button', { name: '닫기' }).click();
  await saveAndReopen(page, state);
  expect(state.saved().snapshot.sharedTax.total).toBe('1000000');
});

test('법원표 사례 10을 불러와 물건별 배당표와 HWPX를 확인한다', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: '연습 사례', exact: true }).click();
  await page.getByRole('button', { name: /28 · 개별매각 · 물건별 근저당과 당해세 안분/ }).click();
  const analysis = page.locator('#analysis');
  await expect(analysis.getByText(/목록 1·2·4의 집행비용은 역산한 가정값/)).toBeVisible();
  await expect(analysis.getByText('이 물건의 당해세 부담액 1,284,179원')).toBeVisible();
  await page.getByRole('button', { name: '배당표 미리보기', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '배당표 미리보기' });
  await expect(dialog.getByRole('button', { name: '통합 배당표', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('table', { name: '배당표' })).toHaveCount(2);
  await dialog.getByRole('button', { name: '물건별 배당표', exact: true }).click();
  const tables = dialog.getByRole('table', { name: '배당표' });
  await expect(tables).toHaveCount(4);
  for (const [index, amount] of ['121,476,658', '139,547,071', '79,490,066', '66,543,546'].entries()) {
    const table = tables.filter({ hasText: '목록 ' + (index + 1) + ' · 배당표' });
    await expect(table.getByRole('row').filter({ hasText: /배\s*당\s*액/ }).getByText(amount, { exact: true })).toBeVisible();
  }
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'HWPX 다운로드', exact: true }).click();
  expect((await download).suggestedFilename()).toContain('2025타경616_배당표.hwpx');
});

test('법원표 사례 14를 불러와 가압류 공탁과 신청인 잉여금을 확인한다', async ({ page }) => {
  await signIn(page);
  await page.getByRole('button', { name: '연습 사례', exact: true }).click();
  await page.getByRole('button', { name: /29 · 형식적 경매 · 가압류 공탁과 신청인 잉여금/ }).click();
  const analysis = page.locator('#analysis');
  await expect(analysis.getByText(/파주시에 20,210원을 지급하고 저축은행 몫 4,549,886원은 공탁/)).toBeVisible();
  await expect(analysis.getByText('배당표 각주 · 통지 사항 (배당표 보충 명세 별지 출력)')).toBeVisible();
  await expect(analysis.getByText(/신청인 갑에게 1순위 잉여금/)).toBeVisible();
  await page.getByRole('button', { name: '배당표 미리보기', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '배당표 미리보기' });
  await expect(dialog.getByRole('button', { name: '통합 배당표', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('table', { name: '배당표' })).toHaveCount(1);
  await expect(dialog.locator('.ad-paper').nth(0).locator('.ad-footnotes')).toContainText('매각대금이자·집행비용·당해세 전액을 목록 1에 배정했습니다.');
  await dialog.getByRole('button', { name: '물건별 배당표', exact: true }).click();
  const tables = dialog.getByRole('table', { name: '배당표' });
  await expect(tables).toHaveCount(2);
  await expect(dialog.locator('.ad-paper').nth(0).getByRole('table', { name: '배당표' })).toContainText('목록 1 · 배당표');
  await expect(dialog.locator('.ad-paper').nth(1).getByRole('table', { name: '배당표' })).toContainText('그 밖의 목록 · 배당표');
  await expect(dialog.locator('.ad-paper').nth(1).locator('.ad-footnotes')).toContainText('매각대금이자·집행비용·당해세 전액을 목록 1에 배정했습니다.');
  const listed = tables.filter({ hasText: '목록 1 · 배당표' });
  const rest = tables.filter({ hasText: '그 밖의 목록 · 배당표' });
  const paid = table => table.getByRole('row').filter({ hasText: /배\s*당\s*액/ });
  await expect(listed.getByRole('row').filter({ hasText: '매각대금이자' })).toContainText('11,506');
  await expect(listed).not.toContainText('기타 (미분류)');
  await expect(paid(listed).getByText('20,210', { exact: true })).toBeVisible();
  await expect(paid(listed).getByText('4,549,886', { exact: true })).toBeVisible();
  await expect(listed.getByText(/년 금제/)).toBeVisible();
  await expect(rest.getByText('신청인 갑', { exact: true })).toBeVisible();
  await expect(paid(rest).getByText('6,767,832', { exact: true })).toBeVisible();
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'HWPX 다운로드', exact: true }).click();
  expect((await download).suggestedFilename()).toContain('사례 29 · 형식적 경매_배당표.hwpx');
});
