const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const load = require('./load-ts.cjs')();

const { calculateLitigationCosts } = load('src/app/litigation-costs/litigationCalculation.ts');
const { parseLitigationCostCaseData } = load('src/lib/litigation-cost-validation.ts');
const { money } = load('src/app/litigation-costs/costReview.ts');
const { CostReview } = load('src/app/litigation-costs/CostReview.tsx');
const { CostStatementModal } = load('src/app/litigation-costs/CostStatementModal.tsx');
const { CostEditor } = load('src/app/litigation-costs/CostEditor.tsx');
const { BurdenOrderSection } = load('src/app/litigation-costs/BurdenOrderSection.tsx');
const { buildAppliedOrderSummary } = load('src/app/litigation-costs/statementPresentation.ts');

const member = (overrides = {}) => ({ role: '', number: '', value: '', counterRole: '', ...overrides });
const cost = (id, payer, kind, paid, overrides = {}) => ({
  id, payer, kind, paid: String(paid), refund: '0', shared: false, ids: [], method: '균분', evidence: '', title: '', ...overrides,
});
const rule = (id, left, right, scope, mode, overrides = {}) => ({
  id, left, right, scope, mode, n: '1', d: '2', claim: '', leftMethod: '균분', rightMethod: '균분', ...overrides,
});

function verifySampleCase(data, expected) {
  const saved = parseLitigationCostCaseData(JSON.parse(JSON.stringify({ court: '', applicationDate: '', ...data })));
  assert(saved, `${data.caseNumber}: parseLitigationCostCaseData failed`);
  const calc = calculateLitigationCosts(saved.parties, saved.stages, saved.applicationCosts);
  assert.equal(calc.supported, true, `${data.caseNumber}: unsupported`);
  assert.deepEqual(calc.errors, [], `${data.caseNumber}: unexpected errors ${calc.errors.join(', ')}`);

  if (expected.totals) {
    assert.deepEqual(
      { mainApp: calc.mainTotals.applicant, mainResp: calc.mainTotals.respondent, app: calc.applicationTotal },
      expected.totals,
      `${data.caseNumber}: totals mismatch`,
    );
  }
  const actualPayables = calc.settlements.map(s => [s.payer.name, s.receiver.name, money(s.payable)]);
  assert.deepEqual(actualPayables, expected.payables, `${data.caseNumber}: payables mismatch`);

  for (const type of [CostReview, CostStatementModal]) {
    const html = renderToStaticMarkup(React.createElement(type, {
      parties: saved.parties,
      stages: saved.stages,
      applicationCosts: saved.applicationCosts,
      applicationCaseNumber: saved.caseNumber,
      label: p => p.name,
      calculation: calc,
      onClose() {},
      onGoToExpense() {},
      onGoToOrders() {},
      onGoToApplication() {},
      onGoToApplicationBasis() {},
    }));
    for (const [, , amount] of expected.payables) {
      assert(html.includes(amount), `${data.caseNumber} (${type.name}): missing ${amount}`);
    }
  }
  return { saved, calc };
}

test('output_sample #1 (2026카확35081): 비대칭 흡수 소가 + 녹취록 0원(인정액 직접 입력) + 서기료', () => {
  verifySampleCase({
    caseNumber: '2026카확35081',
    parties: [
      { id: 'a1', group: '신청인', name: '박경임' },
      { id: 'a2', group: '신청인', name: '박경순' },
      { id: 'b1', group: '피신청인', name: '박관수' },
      { id: 'b2', group: '피신청인', name: '이보순' },
    ],
    stages: [{
      id: 's1', level: '1심', number: '2024가단5215484', value: '105355798', counter: '', counterValue: '',
      useIndividualValues: true, applicantValueRelation: '합산', opponentValueRelation: '흡수',
      members: {
        a1: member({ role: '원고', value: '52680899' }),
        a2: member({ role: '원고', value: '52680899' }),
        b1: member({ role: '피고', value: '105361798' }),
        b2: member({ role: '피고', value: '57144171' }),
      },
      costs: [
        cost('c1', 'a1', '변호사보수', '6600000', { shared: true, ids: ['a1', 'a2'], method: '안분', opponentMethod: '균분' }),
        cost('c2', 'a1', '인지대', '259000', { shared: true, ids: ['a1', 'a2'], method: '안분', opponentMethod: '균분' }),
        cost('c3', 'a1', '송달료', '156000', { refund: '140867', shared: true, ids: ['a1', 'a2'], method: '균분', opponentMethod: '균분' }),
        cost('c4', 'a1', '기타 비용', '2343000', { title: '감정료', refund: '64900', shared: true, ids: ['a1', 'a2'], method: '균분', opponentMethod: '균분' }),
        cost('c5', 'a1', '기타 비용', '300000', { title: '녹취록', recognized: '0', shared: true, ids: ['a1', 'a2'], method: '균분', opponentMethod: '균분' }),
        cost('c6', 'b1', '변호사보수', '7600000', { side: '피신청인측', shared: true, ids: ['b1', 'b2'], method: '안분', opponentMethod: '균분' }),
      ],
      rules: [rule('r1', ['a1', 'a2'], ['b1', 'b2'], '1심 비용', '비율로 분담', { n: '1', d: '3' })],
    }],
    applicationCosts: [
      cost('ap1', 'a1', '인지대', '900', { shared: true, ids: ['a1', 'a2'], method: '균분' }),
      cost('ap2', 'a1', '송달료', '12327', { shared: true, ids: ['a1', 'a2'], method: '균분', deliveryDetail: { incurred: '12273', mobile: '54' } }),
      cost('ap3', 'a1', '서기료', '220000', { shared: true, ids: ['a1', 'a2'], method: '균분' }),
    ],
  }, {
    totals: { mainApp: 9152233n, mainResp: 7600000n, app: 233227n },
    payables: [
      ['박관수', '박경임', '742,991원'],
      ['이보순', '박경임', '1,118,828원'],
      ['박관수', '박경순', '742,991원'],
      ['이보순', '박경순', '1,118,828원'],
    ],
  });
});

test('output_sample #2 (2026카확37258): 1·2·3심 본소·반소 + 2심 반소 확장 + 3심 각자의 상고', () => {
  verifySampleCase({
    caseNumber: '2026카확37258',
    parties: [
      { id: 'a1', group: '신청인', name: '원고' },
      { id: 'b1', group: '피신청인', name: '피고' },
    ],
    stages: [
      {
        id: 's1', level: '1심', number: '2019가합588180', value: '265872818', counter: '반소', counterNumber: '2019가합588197', counterValue: '626196802', counterFeeMode: '합산',
        mainValueTarget: '신청인측',
        members: { a1: member({ role: '원고' }), b1: member({ role: '피고' }) },
        costs: [
          cost('s1-fa', 'a1', '변호사보수', '9900000', { claim: '공통' }),
          cost('s1-fb', 'b1', '변호사보수', '15360348', { side: '피신청인측', claim: '공통' }),
          cost('s1-sa', 'a1', '인지대', '1006500', { claim: '본소' }),
          cost('s1-sb', 'b1', '인지대', '2303700', { side: '피신청인측', claim: '반소' }),
          cost('s1-da', 'a1', '송달료', '72000', { refund: '43826', claim: '공통' }),
          cost('s1-db', 'b1', '송달료', '72000', { side: '피신청인측', refund: '43396', claim: '공통' }),
          cost('s1-ea', 'a1', '기타 비용', '6600000', { title: '감정료', claim: '공통' }),
        ],
        rules: [],
        orderInput: 'inherit',
      },
      {
        id: 's2', level: '항소심', number: '2024나2032561', value: '265872818', counter: '반소', counterNumber: '2024나2032578', counterValue: '3519345199',
        appealCounterMode: 'prior', counterFeeMode: '합산', mainValueTarget: '신청인측',
        appealValues: {
          main: { appellantSide: '원고', plaintiff: { partyIds: ['a1'], amount: '265872818' }, defendant: { partyIds: [], amount: '' } },
          counter: { appellantSide: '피고', plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: ['a1'], amount: '626196802' } },
        },
        claimExpansions: [{ id: 'exp1', claim: '반소', partyId: 'b1', before: '626196802', after: '3519345199' }],
        members: { a1: member(), b1: member() },
        costs: [
          cost('s2-fa', 'a1', '변호사보수', '27313000', { claim: '공통' }),
          cost('s2-fb', 'b1', '변호사보수', '30000000', { side: '피신청인측', claim: '공통' }),
          cost('s2-sa', 'a1', '인지대', '4891300', { claim: '공통', stampEntry: 'appeal-total', ids: ['a1'] }),
          cost('s2-sb', 'b1', '인지대', '13922500', { side: '피신청인측', claim: '반소', stampEntry: 'expansion', expansionId: 'exp1', ids: ['b1'] }),
          cost('s2-da', 'a1', '송달료', '62400', { refund: '47865', claim: '공통' }),
          cost('s2-db', 'b1', '송달료', '62400', { side: '피신청인측', refund: '47866', claim: '공통' }),
        ],
        rules: [rule('r2', ['a1'], ['b1'], '소송총비용', '비율로 분담', { n: '35', d: '100', claim: '본소와 반소' })],
      },
      {
        id: 's3', level: '상고심', number: '2025다213579', value: '265872818', counter: '반소', counterNumber: '2025다213580', counterValue: '3519345199',
        counterFeeMode: '합산', mainValueTarget: '신청인측',
        cassationValues: {
          main: { appellantSide: '피고', plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: ['b1'], amount: '265872818' } },
          counter: { appellantSide: '양측', plaintiff: { partyIds: ['b1'], amount: '2196366040' }, defendant: { partyIds: ['a1'], amount: '1322979159' } },
        },
        members: { a1: member(), b1: member() },
        costs: [
          cost('s3-fa', 'a1', '변호사보수', '16500000', { claim: '공통' }),
          cost('s3-fb', 'b1', '변호사보수', '30000000', { side: '피신청인측', claim: '공통' }),
          cost('s3-sa', 'a1', '인지대', '9333700', { claim: '공통', stampEntry: 'cassation-total', ids: ['a1'] }),
          cost('s3-sb', 'b1', '인지대', '16511000', { side: '피신청인측', claim: '공통', stampEntry: 'cassation-total', ids: ['b1'] }),
          cost('s3-da', 'a1', '송달료', '44000', { refund: '43886', claim: '공통' }),
        ],
        rules: [rule('r3', ['a1'], ['b1'], '상고심 비용', '각자의 상고로 인한 비용 부담', { claim: '본소와 반소' })],
      },
    ],
    applicationCosts: [
      cost('ap1', 'a1', '인지대', '900'),
      cost('ap2', 'a1', '송달료', '8161', { deliveryDetail: { incurred: '8080', mobile: '81' } }),
      cost('ap3', 'a1', '서류 발급비', '2000', { evidence: '법인등기사항증명서 2통' }),
    ],
  }, {
    totals: { mainApp: 75587323n, mainResp: 107792866n, app: 11061n },
    payables: [['피고', '원고', '11,145,981원']],
  });
});

test('output_sample #3 (2026카확39257): 본소·반소 직접 입력(혼합 소가 383,180,441) + 피신청인 미입력 자동 0원', () => {
  const { calc } = verifySampleCase({
    caseNumber: '2026카확39257',
    parties: [
      { id: 'a1', group: '신청인', name: '원고' },
      { id: 'b1', group: '피신청인', name: '피고' },
    ],
    stages: [
      {
        id: 's1', level: '1심', number: '2021가단5327089', value: '51162390', counter: '반소', counterNumber: '2023가단5449419', counterValue: '382018051',
        counterFeeMode: '직접 입력', counterCombinedValue: '383180441',
        mainValueTarget: '신청인측',
        members: { a1: member({ role: '원고' }), b1: member({ role: '피고' }) },
        costs: [
          cost('s1-fa', 'a1', '변호사보수', '6600000', { claim: '공통' }),
          cost('s1-sa', 'a1', '인지대', '211600', { claim: '본소' }),
          cost('s1-da', 'a1', '송달료', '198000', { refund: '52570', claim: '공통' }),
          cost('s1-ea', 'a1', '기타 비용', '85800', { title: '법원보관금', claim: '공통' }),
        ],
        rules: [rule('r1', ['a1'], ['b1'], '1심 비용', '비율로 분담', { n: '1', d: '2', claim: '본소와 반소' })],
      },
      {
        id: 's2', level: '항소심', number: '2025나10851', value: '50000000', counter: '반소', counterNumber: '2025나10852', counterValue: '379795894',
        appealCounterMode: 'prior', counterFeeMode: '흡수', mainValueTarget: '신청인측',
        members: { a1: member(), b1: member() },
        costs: [cost('s2-fa', 'a1', '변호사보수', '6600000', { claim: '공통' })],
        rules: [rule('r2', ['a1'], ['b1'], '항소심 비용', '2측 전부 부담', { claim: '본소와 반소' })],
      },
    ],
    applicationCosts: [
      cost('ap1', 'a1', '인지대', '900', { application: { opponentIds: [], orderReferences: { a1: { b1: { stageId: 's1', ruleId: 'r1' } } } } }),
      cost('ap2', 'a1', '송달료', '12355', { deliveryDetail: { incurred: '6688', decision: '5640', mobile: '27' }, application: { opponentIds: [], orderReferences: { a1: { b1: { stageId: 's1', ruleId: 'r1' } } } } }),
    ],
  }, {
    totals: { mainApp: 13642830n, mainResp: 0n, app: 13255n },
    payables: [['피고', '원고', '10,128,042원']],
  });
  assert.equal(calc.stageResults[0].value, 383180441n);
  assert.equal(calc.main.expenses.find(e => e.cost.id === 's1-fa').feeLimit, 12231804n);
  assert.equal(calc.settlements[0].respondentAssumedZero, true);
});

test('output_sample #4 (2026카확41008): 1심 청구감축 후 최종 소가 기준 산정', () => {
  verifySampleCase({
    caseNumber: '2026카확41008',
    parties: [
      { id: 'a1', group: '신청인', name: '원고' },
      { id: 'b1', group: '피신청인', name: '피고' },
    ],
    stages: [{
      id: 's1', level: '1심', number: '2025가단108765', value: '162900000', counter: '', counterValue: '',
      members: { a1: member({ role: '원고' }), b1: member({ role: '피고' }) },
      costs: [
        cost('c1', 'a1', '변호사보수', '10000000'),
        cost('c2', 'a1', '인지대', '635900'),
        cost('c3', 'a1', '송달료', '82500', { refund: '74640' }),
      ],
      rules: [rule('r1', ['a1'], ['b1'], '1심 비용', '2측 전부 부담')],
    }],
    applicationCosts: [
      cost('ap1', 'a1', '인지대', '900'),
      cost('ap2', 'a1', '송달료', '6377', { deliveryDetail: { incurred: '6323', mobile: '54' } }),
      cost('ap3', 'a1', '서류 발급비', '1000', { evidence: '법인등기사항증명서 1통' }),
    ],
  }, {
    totals: { mainApp: 10301760n, mainResp: 0n, app: 8277n },
    payables: [['피고', '원고', '10,310,037원']],
  });
});

test('output_sample #5 (2026카확41053): 1심 소액사건 피고 신청 (300만원 이하 30만원)', () => {
  verifySampleCase({
    caseNumber: '2026카확41053',
    parties: [
      { id: 'a1', group: '신청인', name: '피고' },
      { id: 'b1', group: '피신청인', name: '원고' },
    ],
    stages: [{
      id: 's1', level: '1심', number: '2026가소208626', value: '2000000', counter: '', counterValue: '',
      members: { a1: member({ role: '피고' }), b1: member({ role: '원고' }) },
      costs: [cost('c1', 'a1', '변호사보수', '1000000')],
      rules: [rule('r1', ['a1'], ['b1'], '1심 비용', '2측 전부 부담')],
    }],
    applicationCosts: [
      cost('ap1', 'a1', '인지대', '900'),
      cost('ap2', 'a1', '송달료', '11695', { deliveryDetail: { incurred: '6028', decision: '5640', mobile: '27' } }),
    ],
  }, {
    totals: { mainApp: 300000n, mainResp: 0n, app: 12595n },
    payables: [['원고', '피고', '312,595원']],
  });
});

test('output_sample #6 (2026카확41061): 1·2심 피고 신청 변호사보수', () => {
  verifySampleCase({
    caseNumber: '2026카확41061',
    parties: [
      { id: 'a1', group: '신청인', name: '피고' },
      { id: 'b1', group: '피신청인', name: '원고' },
    ],
    stages: [
      {
        id: 's1', level: '1심', number: '2023가단5474965', value: '154110828', counter: '', counterValue: '',
        members: { a1: member({ role: '피고' }), b1: member({ role: '원고' }) },
        costs: [cost('s1-f', 'a1', '변호사보수', '10000000')],
        rules: [rule('r1', ['a1'], ['b1'], '1심 비용', '2측 전부 부담')],
      },
      {
        id: 's2', level: '항소심', number: '2025나6145', value: '154110828', counter: '', counterValue: '',
        members: { a1: member(), b1: member() },
        costs: [cost('s2-f', 'a1', '변호사보수', '10000000')],
        rules: [rule('r2', ['a1'], ['b1'], '항소심 비용', '2측 전부 부담')],
      },
    ],
    applicationCosts: [
      cost('ap1', 'a1', '인지대', '900'),
      cost('ap2', 'a1', '송달료', '12967', { deliveryDetail: { incurred: '7300', decision: '5640', mobile: '27' } }),
      cost('ap3', 'a1', '서류 발급비', '1000', { evidence: '법인등기사항증명서 1통' }),
    ],
  }, {
    totals: { mainApp: 18964432n, mainResp: 0n, app: 14867n },
    payables: [['원고', '피고', '18,979,299원']],
  });
});

test('output_sample #7 (2026카확21762): 일부 항소 + 항소심 신규 예비적 반소 + 1심 분리확정 피고', () => {
  verifySampleCase({
    caseNumber: '2026카확21762',
    parties: [
      { id: 'a1', group: '신청인', name: '원고' },
      { id: 'b1', group: '피신청인', name: '이종현' },
      { id: 'b2', group: '피신청인', name: '이종민' },
      { id: 'b3', group: '피신청인', name: '수원새마을금고' },
    ],
    stages: [
      {
        id: 's1', level: '1심', number: '2025가단509106', value: '414141226', counter: '', counterValue: '',
        useIndividualValues: true, opponentValueRelation: '기타',
        members: {
          a1: member({ role: '원고' }),
          b1: member({ role: '피고', value: '207070613' }),
          b2: member({ role: '피고', value: '207070613' }),
          b3: member({ role: '피고', value: '186800000' }),
        },
        costs: [
          cost('s1-fa', 'a1', '변호사보수', '15000000', { opponentMethod: '안분' }),
          cost('s1-sa', 'a1', '인지대', '1540300', { opponentMethod: '안분' }),
          cost('s1-da', 'a1', '송달료', '249762', { refund: '153422', opponentMethod: '균분' }),
          cost('s1-fb', 'b1', '변호사보수', '5500000', { side: '피신청인측', shared: true, ids: ['b1', 'b2'], method: '균분', opponentMethod: '균분' }),
        ],
        rules: [rule('r1', ['a1'], ['b1', 'b2', 'b3'], '1심 비용', '2측 전부 부담')],
      },
      {
        id: 's2', level: '항소심', number: '2025나13442', value: '414141226', counter: '반소', counterNumber: '2026나20675', counterValue: '482420000',
        appealCounterMode: 'new', counterFeeMode: '합산', mainValueTarget: '신청인측',
        useIndividualValues: true, useCounterIndividualValues: true,
        appealValues: { main: { appellantSide: '피고', plaintiff: { partyIds: [], amount: '' }, defendant: { partyIds: ['b1', 'b2'], amount: '414141226' } } },
        appealCounterFiling: { plaintiffIds: ['b1', 'b2'], defendantIds: ['a1'], value: '482420000', number: '2026나20675' },
        members: {
          a1: member(),
          b1: member({ value: '207070613', counterValue: '241210000' }),
          b2: member({ value: '207070613', counterValue: '241210000' }),
        },
        costs: [
          cost('s2-fa', 'a1', '변호사보수', '20000000', { claim: '공통', claimSplit: '소가 비율', opponentMethod: '균분' }),
          cost('s2-fb', 'b1', '변호사보수', '20000000', { side: '피신청인측', claim: '공통', claimSplit: '소가 비율', shared: true, ids: ['b1', 'b2'], method: '균분', opponentMethod: '균분' }),
          cost('s2-sb1', 'b1', '인지대', '2310400', { side: '피신청인측', claim: '본소', stampEntry: 'appeal', shared: true, ids: ['b1', 'b2'], method: '균분', opponentMethod: '균분' }),
          cost('s2-sb2', 'b1', '인지대', '2679200', { side: '피신청인측', claim: '반소', stampEntry: 'counter-filing', shared: true, ids: ['b1', 'b2'], method: '균분', opponentMethod: '균분' }),
          cost('s2-db', 'b1', '송달료', '132000', { side: '피신청인측', refund: '120370', claim: '공통', claimSplit: '균분', shared: true, ids: ['b1', 'b2'], method: '균분', opponentMethod: '균분' }),
        ],
        rules: [rule('r2', ['a1'], ['b1', 'b2'], '소송총비용', '비율로 분담', { n: '2', d: '5', claim: '본소와 반소' })],
      },
    ],
    applicationCosts: [
      cost('ap1', 'a1', '인지대', '900'),
      cost('ap2', 'a1', '송달료', '16742', { deliveryDetail: { incurred: '16691', mobile: '51' } }),
    ],
  }, {
    totals: { mainApp: 29560858n, mainResp: 25884036n, app: 17642n },
    payables: [
      ['이종현', '원고', '2,372,172원'],
      ['이종민', '원고', '2,372,172원'],
      ['수원새마을금고', '원고', '4,415,233원'],
    ],
  });
});

test('output_sample #8 (2026카확21190): 신청외 당사자(1심만) + 본소/반소 상이 주문 + 피신청인 미입력 자동 0원', () => {
  verifySampleCase({
    caseNumber: '2026카확21190',
    parties: [
      { id: 'a1', group: '신청인', name: '김수경' },
      { id: 'a2', group: '신청인', name: '김한희' },
      { id: 'a3', group: '신청외', side: '신청인측', name: '김일훈' },
      { id: 'b1', group: '피신청인', name: '김두남' },
    ],
    stages: [
      {
        id: 's1', level: '1심', number: '2024가단229647', value: '225079800', counter: '반소', counterNumber: '2025가단204847', counterValue: '78289999', counterFeeMode: '합산',
        mainValueTarget: '신청인측',
        useIndividualValues: true, useCounterIndividualValues: true,
        members: {
          a1: member({ role: '원고', value: '96462800', counterValue: '96462800' }),
          a2: member({ role: '원고', value: '64308500', counterValue: '64308500' }),
          a3: member({ role: '원고', value: '64308500', counterValue: '64308500' }),
          b1: member({ role: '피고' }),
        },
        costs: [
          cost('s1-fa', 'a1', '변호사보수', '5500000', { claim: '공통', claimSplit: '소가 비율', shared: true, ids: ['a1', 'a2', 'a3'], method: '안분' }),
        ],
        rules: [
          rule('r1m', ['a1', 'a2', 'a3'], ['b1'], '1심 비용', '1측 전부 부담', { claim: '본소' }),
          rule('r1c', ['a1', 'a2', 'a3'], ['b1'], '1심 비용', '2측 전부 부담', { claim: '반소' }),
        ],
      },
      {
        id: 's2', level: '항소심', number: '2025나864', value: '160771300', counter: '반소', counterNumber: '2025나865', counterValue: '55921428',
        appealCounterMode: 'prior', counterFeeMode: '합산', mainValueTarget: '신청인측',
        useIndividualValues: true, useCounterIndividualValues: true,
        members: {
          a1: member({ value: '96462800', counterValue: '96462800' }),
          a2: member({ value: '64308500', counterValue: '64308500' }),
          b1: member(),
        },
        costs: [
          cost('s2-fa', 'a1', '변호사보수', '6600000', { claim: '공통', claimSplit: '소가 비율', shared: true, ids: ['a1', 'a2'], method: '안분' }),
        ],
        rules: [
          rule('r2m', ['a1', 'a2'], ['b1'], '항소심 비용', '1측 전부 부담', { claim: '본소' }),
          rule('r2c', ['a1', 'a2'], ['b1'], '항소심 비용', '2측 전부 부담', { claim: '반소' }),
        ],
      },
    ],
    applicationCosts: [
      cost('ap1', 'a1', '인지대', '900', { shared: true, ids: ['a1', 'a2'], method: '균분', application: { opponentIds: [], orderReferences: { a1: { b1: { stageId: 's2', ruleId: 'r2c' } }, a2: { b1: { stageId: 's2', ruleId: 'r2c' } } } } }),
      cost('ap2', 'a1', '송달료', '11229', { shared: true, ids: ['a1', 'a2'], method: '균분', deliveryDetail: { incurred: '5572', decision: '5640', mobile: '17' }, application: { opponentIds: [], orderReferences: { a1: { b1: { stageId: 's2', ruleId: 'r2c' } }, a2: { b1: { stageId: 's2', ruleId: 'r2c' } } } } }),
    ],
  }, {
    totals: { mainApp: 12100000n, mainResp: 0n, app: 12129n },
    payables: [
      ['김두남', '김수경', '1,636,316원'],
      ['김두남', '김한희', '1,092,898원'],
    ],
  });
});

test('output_sample #9 (2026카확1714): 1·2·3심 본소·반소 + 1·2차 감정료·증인여비 + 항소심 소송총비용 신청비용 자동 적용', () => {
  verifySampleCase({
    caseNumber: '2026카확1714',
    parties: [
      { id: 'a1', group: '신청인', name: '원고' },
      { id: 'b1', group: '피신청인', name: '피고' },
    ],
    stages: [
      {
        id: 's1', level: '1심', number: '2021가합104224', value: '843528680', counter: '반소', counterNumber: '2024가합100308', counterValue: '396242161', counterFeeMode: '합산',
        mainValueTarget: '신청인측',
        members: { a1: member({ role: '원고' }), b1: member({ role: '피고' }) },
        costs: [
          cost('s1-fa', 'a1', '변호사보수', '17100000', { claim: '공통' }),
          cost('s1-fb', 'b1', '변호사보수', '20000000', { side: '피신청인측', claim: '공통' }),
          cost('s1-sa', 'a1', '인지대', '3086100', { claim: '본소' }),
          cost('s1-sb', 'b1', '인지대', '1475900', { side: '피신청인측', claim: '반소' }),
          cost('s1-da', 'a1', '송달료', '76500', { refund: '40908', claim: '공통' }),
          cost('s1-db', 'b1', '송달료', '78000', { side: '피신청인측', refund: '41712', claim: '공통' }),
          cost('s1-e1', 'a1', '기타 비용', '7750000', { title: '1차 감정료', claim: '공통' }),
          cost('s1-e2', 'a1', '기타 비용', '29700000', { title: '2차 감정료', claim: '공통' }),
        ],
        rules: [],
        orderInput: 'inherit',
      },
      {
        id: 's2', level: '항소심', number: '2024나15801', value: '843528680', counter: '반소', counterNumber: '2024나15818', counterValue: '396242161',
        appealCounterMode: 'prior', counterFeeMode: '합산', mainValueTarget: '신청인측',
        members: { a1: member(), b1: member() },
        costs: [
          cost('s2-fa', 'a1', '변호사보수', '16500000', { claim: '공통' }),
          cost('s2-fb', 'b1', '변호사보수', '20000000', { side: '피신청인측', claim: '공통' }),
          cost('s2-sa', 'a1', '인지대', '3421500', { claim: '공통' }),
          cost('s2-sb', 'b1', '인지대', '3421500', { side: '피신청인측', claim: '공통' }),
          cost('s2-da', 'a1', '송달료', '41600', { refund: '12409', claim: '공통' }),
          cost('s2-db', 'b1', '송달료', '83922', { side: '피신청인측', refund: '25036', claim: '공통' }),
          cost('s2-w', 'b1', '기타 비용', '74000', { side: '피신청인측', title: '증인여비', claim: '공통' }),
        ],
        rules: [rule('r2', ['a1'], ['b1'], '소송총비용', '비율로 분담', { n: '40', d: '100', claim: '본소와 반소' })],
      },
      {
        id: 's3', level: '상고심', number: '2025다220397', value: '361935408', counter: '반소', counterNumber: '2025다220398', counterValue: '359487097',
        counterFeeMode: '합산', mainValueTarget: '신청인측',
        members: { a1: member(), b1: member() },
        costs: [cost('s3-fa', 'a1', '변호사보수', '14300000', { claim: '공통' })],
        rules: [rule('r3', ['a1'], ['b1'], '상고심 비용', '2측 전부 부담', { claim: '본소와 반소' })],
      },
    ],
    applicationCosts: [
      cost('ap1', 'a1', '인지대', '900'),
      cost('ap2', 'a1', '송달료', '11575', { deliveryDetail: { incurred: '5918', decision: '5640', mobile: '17' } }),
    ],
  }, {
    totals: { mainApp: 91921237n, mainResp: 39264282n, app: 12475n },
    payables: [['피고', '원고', '45,174,514원']],
  });
});

test('output_sample #10 (2026카확1724): 2심 단독 본소·반소 흡수', () => {
  verifySampleCase({
    caseNumber: '2026카확1724',
    parties: [
      { id: 'a1', group: '신청인', name: '원고 승계인' },
      { id: 'b1', group: '피신청인', name: '피고' },
    ],
    stages: [{
      id: 's2', level: '항소심', number: '2025나203223', value: '29868027', counter: '반소', counterNumber: '2025나203224', counterValue: '29868027',
      appealCounterMode: 'prior', counterFeeMode: '흡수', mainValueTarget: '신청인측',
      members: { a1: member(), b1: member() },
      costs: [cost('s2-f', 'a1', '변호사보수', '3690500', { claim: '공통' })],
      rules: [rule('r2', ['a1'], ['b1'], '항소심 비용', '2측 전부 부담', { claim: '본소와 반소' })],
    }],
    applicationCosts: [
      cost('ap1', 'a1', '인지대', '900'),
      cost('ap2', 'a1', '송달료', '11219', { deliveryDetail: { incurred: '5562', decision: '5640', mobile: '17' } }),
    ],
  }, {
    totals: { mainApp: 2789442n, mainResp: 0n, app: 12119n },
    payables: [['피고', '원고 승계인', '2,801,561원']],
  });
});

test('output_sample #11 (2026카확3891): 1·2·3심 상고심 항소 이후 총비용 1건 입력 + 1심 50:50 유지 + 신청외 피고 2명', () => {
  const { saved, calc } = verifySampleCase({
    caseNumber: '2026카확3891',
    parties: [
      { id: 'a1', group: '신청인', name: '피고1' },
      { id: 'a2', group: '신청외', side: '신청인측', name: '피고2' },
      { id: 'a3', group: '신청외', side: '신청인측', name: '피고3' },
      { id: 'b1', group: '피신청인', name: '원고' },
    ],
    stages: [
      {
        id: 's1', level: '1심', number: '2022가소100299', value: '3396760', counter: '', counterValue: '',
        members: { a1: member({ role: '피고' }), a2: member({ role: '피고' }), a3: member({ role: '피고' }), b1: member({ role: '원고' }) },
        costs: [
          cost('s1-sb', 'b1', '인지대', '15200', { side: '피신청인측', opponentMethod: '균분' }),
          cost('s1-db', 'b1', '송달료', '156000', { side: '피신청인측', refund: '25304', opponentMethod: '균분' }),
          cost('s1-eb', 'b1', '기타 비용', '150000', { side: '피신청인측', title: '출석비용', opponentMethod: '균분' }),
        ],
        rules: [rule('r1', ['a1', 'a2', 'a3'], ['b1'], '1심 비용', '비율로 분담', { n: '1', d: '2' })],
      },
      {
        id: 's2', level: '항소심', number: '2023나53539, 2025나57416', value: '1698380', counter: '', counterValue: '',
        members: { a1: member(), b1: member() },
        costs: [cost('s2-fa', 'a1', '변호사보수', '300000')],
        rules: [],
        orderInput: 'inherit',
      },
      {
        id: 's3', level: '상고심', number: '2024다256864', value: '1301620', counter: '', counterValue: '',
        members: { a1: member(), b1: member() },
        costs: [cost('s3-fa', 'a1', '변호사보수', '300000')],
        rules: [rule('r3', ['a1'], ['b1'], '항소 이후 총비용', '2측 전부 부담')],
      },
    ],
    applicationCosts: [
      cost('ap1', 'a1', '인지대', '900'),
      cost('ap2', 'a1', '송달료', '61', { deliveryDetail: { incurred: '27', mobile: '34' } }),
    ],
  }, {
    totals: { mainApp: 600000n, mainResp: 295896n, app: 961n },
    payables: [['원고', '피고1', '551,645원']],
  });

  // 적용 부담주문 요약: 1심 주문은 유지되고 항소심·상고심은 상고심 '항소 이후 총비용' 1행으로 통합
  const summaryRows = buildAppliedOrderSummary(saved.stages, saved.parties, p => p.name);
  assert.equal(summaryRows.length, 2);
  assert.equal(summaryRows[0].target, '1심');
  assert.equal(summaryRows[0].orderSource, '1심 주문');
  assert.equal(summaryRows[0].orderScope, undefined);
  assert.equal(summaryRows[1].target, '항소심 · 상고심');
  assert.equal(summaryRows[1].orderSource, '상고심 주문');
  assert.equal(summaryRows[1].orderScope, '항소 이후 총비용');

  // 확정신청비용도 상고심 '항소 이후 총비용' 주문을 자동 적용
  assert.equal(calc.application.lines.length, 2);
  assert(calc.application.lines[0].basis.includes('항소 이후 총비용'));

  // '항소 이후 총비용'은 1심에 적용되지 않음 (1심 주문 생략 시 오류 차단)
  const omittedFirst = structuredClone(saved);
  omittedFirst.stages[0].rules = [];
  omittedFirst.stages[0].orderInput = 'inherit';
  const omittedFirstCalc = calculateLitigationCosts(omittedFirst.parties, omittedFirst.stages, omittedFirst.applicationCosts);
  assert(omittedFirstCalc.errors.length > 0, '항소 이후 총비용이 1심까지 덮어써서는 안 됩니다');

  // BurdenOrderSection UI: 상고심에만 '항소 이후 총비용 (항소심·상고심)' 옵션 노출
  const cassationHtml = renderToStaticMarkup(React.createElement(BurdenOrderSection, {
    stages: saved.stages, parties: saved.parties, label: p => p.name, onUpdateStageRules() {}, stageId: 's3', showSummary: false,
  }));
  assert(cassationHtml.includes('항소 이후 총비용 (항소심·상고심)'));
  assert(cassationHtml.includes('항소심·상고심 비용에 적용합니다 (1심 주문은 유지)'));

  const firstHtml = renderToStaticMarkup(React.createElement(BurdenOrderSection, {
    stages: saved.stages, parties: saved.parties, label: p => p.name, onUpdateStageRules() {}, stageId: 's1', showSummary: false,
  }));
  assert(!firstHtml.includes('항소 이후 총비용 (항소심·상고심)'));
});

test('output_sample #12 (2026카확20080): 심급에 감축 후 소가 + 보수 카드에 감축 전 소가·재량감액(1/2) 자동 산출', () => {
  const { saved, calc } = verifySampleCase({
    caseNumber: '2026카확20080',
    parties: [
      { id: 'a1', group: '신청인', name: '피고' },
      { id: 'b1', group: '피신청인', name: '원고' },
    ],
    stages: [
      {
        id: 's1', level: '1심', number: '2021가합530313', value: '2834727', counter: '', counterValue: '',
        members: { a1: member({ role: '피고' }), b1: member({ role: '원고' }) },
        costs: [cost('s1-f', 'a1', '변호사보수', '4180000', { feeReduction: { beforeValue: '105016806' } })],
        rules: [rule('r1', ['a1'], ['b1'], '1심 비용', '2측 전부 부담')],
      },
      {
        id: 's2', level: '항소심', number: '2024나2051043', value: '2834727', counter: '', counterValue: '',
        members: { a1: member(), b1: member() },
        costs: [cost('s2-f', 'a1', '변호사보수', '4620000', { feeReduction: { beforeValue: '105016806', discretionaryRate: { n: '1', d: '2' } } })],
        rules: [rule('r2', ['a1'], ['b1'], '항소심 비용', '2측 전부 부담')],
      },
    ],
    applicationCosts: [
      cost('ap1', 'a1', '인지대', '900'),
      cost('ap2', 'a1', '송달료', '16821', { deliveryDetail: { incurred: '11166', decision: '5640', mobile: '15' } }),
    ],
  }, {
    totals: { mainApp: 7830336n, mainResp: 0n, app: 17721n },
    payables: [['원고', '피고', '7,848,057원']],
  });

  // 1심·2심 감축 한도 및 재량감액 비고 자동 생성 검증
  assert.equal(calc.main.expenses.find(e => e.cost.id === 's1-f').feeLimit, 7300672n);
  assert.equal(calc.main.expenses.find(e => e.cost.id === 's2-f').feeLimit, 3650336n);
  const viewHtml = renderToStaticMarkup(React.createElement(CostReview, {
    parties: saved.parties, stages: saved.stages, applicationCosts: saved.applicationCosts,
    applicationCaseNumber: saved.caseNumber, label: p => p.name, calculation: calc,
    onGoToExpense() {}, onGoToOrders() {}, onGoToApplication() {}, onGoToApplicationBasis() {},
  }));
  assert(viewHtml.includes('청구감축 전 한도 7,600,672원'));
  assert(viewHtml.includes('감축 후 한도 300,000원 = 7,300,672원'));
  assert(viewHtml.includes('재량감액(1/2) 적용 시 3,650,336원'));

  // 감축 전 소가가 감축 후 소가 이하이면 오류 차단
  const invalidBefore = structuredClone(saved);
  invalidBefore.stages[0].costs[0].feeReduction = { beforeValue: '2834727' };
  const invalidCalc = calculateLitigationCosts(invalidBefore.parties, invalidBefore.stages, invalidBefore.applicationCosts);
  assert(invalidCalc.errors.some(e => e.includes('감축 전 소가는 현재 심급 소가(감축 후)보다 커야 합니다')));

  // 재량감액 단독(전부 취하 등, 감축 전 소가 없이 1/2)도 정상 산출
  const withdrawOnly = structuredClone(saved);
  withdrawOnly.stages = [{
    ...withdrawOnly.stages[0],
    value: '105016806',
    costs: [cost('w-f', 'a1', '변호사보수', '5000000', { feeReduction: { discretionaryRate: { n: '1', d: '2' } } })],
  }];
  const withdrawCalc = calculateLitigationCosts(withdrawOnly.parties, withdrawOnly.stages, []);
  assert.deepEqual(withdrawCalc.errors, []);
  assert.equal(withdrawCalc.main.expenses[0].feeLimit, 3800336n);
  assert.equal(withdrawCalc.main.expenses[0].recognized, 3800336n);
});

test('CostEditor UI는 변호사보수의 감축·인정액 조정과 비보수 인정액 입력을 기본 접고 값 입력 시 펼친다', () => {
  const parties = [
    { id: 'a1', group: '신청인', name: '원고' },
    { id: 'b1', group: '피신청인', name: '피고' },
  ];
  const stage = {
    id: 's1', level: '1심', number: '', value: '2834727', counter: '', counterValue: '',
    members: { a1: member({ role: '원고' }), b1: member({ role: '피고' }) },
    costs: [],
    rules: [],
  };

  const collapsedFeeHtml = renderToStaticMarkup(React.createElement(CostEditor, {
    cost: cost('c1', 'a1', '변호사보수', '4620000'),
    stage, parties, stages: [stage], label: p => p.name, update() {},
  }));
  assert.match(collapsedFeeHtml, /<details class="pt-0\.5"><summary[^>]*>감축 · 인정액 조정<\/summary>/);
  assert.doesNotMatch(collapsedFeeHtml, /<details open=""[^>]*><summary[^>]*>감축 · 인정액 조정/);

  const openFeeHtml = renderToStaticMarkup(React.createElement(CostEditor, {
    cost: cost('c1', 'a1', '변호사보수', '4620000', { feeReduction: { beforeValue: '105016806', discretionaryRate: { n: '1', d: '2' } } }),
    stage, parties, stages: [stage], label: p => p.name, update() {},
  }));
  assert.match(openFeeHtml, /<details open=""[^>]*><summary[^>]*>감축 · 인정액 조정 · 감축 전 105,016,806원 · 재량감액 1\/2<\/summary>/);
  assert.match(openFeeHtml, /감축 전 소가 \(원\)/);
  assert.match(openFeeHtml, /재량감액 \(1\/2\) 적용 한도: <strong>3,650,336원<\/strong>/);

  const openOtherHtml = renderToStaticMarkup(React.createElement(CostEditor, {
    cost: cost('c2', 'a1', '기타 비용', '300000', { title: '녹취록', recognized: '0' }),
    stage, parties, stages: [stage], label: p => p.name, update() {},
  }));
  assert.match(openOtherHtml, /<details open=""[^>]*><summary[^>]*>인정액 직접 입력 · 0원<\/summary>/);
});
