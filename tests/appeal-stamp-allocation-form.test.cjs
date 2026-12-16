const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')({
  react: {
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useRef: value => ({ current: value }),
  },
});

const { AppealStampSection } = load('src/app/litigation-costs/AppealStampSection.tsx');
const { calculateLitigationCosts } = load('src/app/litigation-costs/litigationCalculation.ts');

function expand(node) {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(expand);
  if (typeof node.type === 'function') return expand(node.type(node.props));
  return { ...node, props: { ...node.props, children: expand(node.props.children) } };
}
function nodes(node, predicate) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(n => nodes(n, predicate));
  return [...(predicate(node) ? [node] : []), ...nodes(node.props.children, predicate)];
}
function text(node) {
  if (node == null || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(text).join('');
  return typeof node === 'object' ? text(node.props.children) : String(node);
}
function clickText(root, title) {
  const button = nodes(root, n => n.type === 'button' && text(n) === title)[0];
  assert(button, title);
  button.props.onClick();
}
function enterAmount(root, label, value) {
  const field = nodes(root, n => n.type === 'input' && n.props['aria-label'] === label)[0];
  assert(field, label);
  field.props.onChange({ currentTarget: { value, selectionStart: value.length, setSelectionRange() {} } });
}

function makeLabel(parties) {
  return p => {
    const bucket = parties.filter(q => q.group === p.group);
    return [p.group, bucket.findIndex(q => q.id === p.id) + 1, p.name].filter(Boolean).join(' ');
  };
}

function renderStamp(stage, parties, side, section = 'expense', issues) {
  const label = makeLabel(parties);
  const stampCosts = () => stage.costs.filter(c => c.kind === '인지대');
  return () => expand(AppealStampSection({
    stage,
    stages: [stage],
    parties,
    side,
    label,
    costs: stampCosts(),
    legacy: null,
    section,
    issues,
    onCostsChange: costs => { stage.costs = costs; },
  }));
}

test('안분 기준 소가 미입력 시 본소·반소 인지대 모두 안내와 해당 청구 안분 기준 이동 버튼을 제공한다', () => {
  const parties = [
    { id: 'a', name: 'a', group: '신청인' },
    { id: 'b', name: 'b', group: '피신청인' },
    { id: 'b2', name: 'b2', group: '피신청인' },
  ];
  const stage = {
    id: 'appeal',
    level: '항소심',
    number: '2026나1',
    value: '50000000',
    mainValueTarget: '신청인측',
    useIndividualValues: true,
    allocationByClaim: true,
    appealValues: {
      main: {
        appellantSide: '피고',
        plaintiff: { partyIds: [], amount: '' },
        defendant: { partyIds: ['b', 'b2'], amount: '50000000' },
      },
    },
    counter: '반소',
    appealCounterMode: 'new',
    appealCounterFiling: { plaintiffIds: ['b', 'b2'], defendantIds: ['a'], value: '40000000', number: '2026나2' },
    useCounterIndividualValues: true,
    counterValue: '',
    members: {
      a: { role: '피항소인', number: '1', value: '', counterRole: '반소피고', counterValue: '' },
      b: { role: '항소인', number: '1', value: '', counterRole: '반소원고', counterValue: '' },
      b2: { role: '항소인', number: '2', value: '', counterRole: '반소원고', counterValue: '' },
    },
    costs: [],
    rules: [],
  };
  const render = renderStamp(stage, parties, '피신청인측');
  const root = render();
  assert(text(root).includes('위 ‘본소 비용 안분 기준’에서 당사자별 소가를 입력하거나 배분 기준을 균분으로 변경하세요.'));

  class FakeSection {
    constructor(id) {
      this.id = id;
      this.scrolled = 0;
    }
    scrollIntoView() {
      this.scrolled++;
    }
  }
  const elements = {
    'allocation-appeal-본소': new FakeSection('allocation-appeal-본소'),
    'allocation-appeal-반소': new FakeSection('allocation-appeal-반소'),
  };
  const hadDocument = Object.hasOwn(global, 'document');
  const prevDocument = global.document;
  try {
    global.document = { getElementById: id => elements[id] || null };

    clickText(render(), '본소 비용 안분 기준 설정');
    assert.equal(elements['allocation-appeal-본소'].scrolled, 1);
    assert.equal(elements['allocation-appeal-반소'].scrolled, 0);

    clickText(render(), '반소 비용 안분 기준 설정');
    assert.equal(elements['allocation-appeal-반소'].scrolled, 1);
    assert.equal(elements['allocation-appeal-본소'].scrolled, 1);
  } finally {
    if (hadDocument) global.document = prevDocument; else delete global.document;
  }
});

test('신규 반소 제기 인지대는 안분·균분·직접 비율 전환 및 다수 제기자 해제를 즉시 반영한다', () => {
  const parties = [
    { id: 'a', name: 'a', group: '신청인' },
    { id: 'b', name: 'b', group: '피신청인' },
    { id: 'b2', name: 'b2', group: '피신청인' },
  ];
  const stage = {
    id: 'appeal',
    level: '항소심',
    number: '2026나1',
    value: '50000000',
    mainValueTarget: '신청인측',
    appellantSelection: '신청인측',
    useIndividualValues: true,
    allocationByClaim: true,
    counter: '반소',
    appealCounterMode: 'new',
    appealCounterFiling: { plaintiffIds: ['b', 'b2'], defendantIds: ['a'], value: '40000000', number: '2026나2' },
    useCounterIndividualValues: true,
    counterValue: '',
    counterFeeMode: '합산',
    members: {
      a: { role: '피항소인', number: '1', value: '', counterRole: '반소피고', counterValue: '' },
      b: { role: '피항소인', number: '1', value: '', counterRole: '반소원고', counterValue: '30000000' },
      b2: { role: '피항소인', number: '2', value: '', counterRole: '반소원고', counterValue: '10000000' },
    },
    costs: [],
    rules: [
      {
        id: 'r-counter',
        left: ['a'],
        right: ['b', 'b2'],
        mode: '1측 전부 부담',
        n: '1',
        d: '1',
        scope: '항소심 비용',
        claim: '반소',
        leftMethod: '균분',
        rightMethod: '안분',
      },
    ],
  };
  const render = renderStamp(stage, parties, '피신청인측');
  enterAmount(render(), '납부액 (원)', '200000');
  assert.equal(stage.costs[0].stampEntry, 'counter-filing');
  assert.equal(stage.costs[0].method, '안분');
  assert.deepEqual(
    calculateLitigationCosts(parties, [stage], []).main.lines.map(l => [l.owner, l.amount.n]),
    [['b', 150000n], ['b2', 50000n]]
  );

  clickText(render(), '균분(1/n)');
  assert.equal(stage.costs[0].method, '균분');
  assert.deepEqual(
    calculateLitigationCosts(parties, [stage], []).main.lines.map(l => [l.owner, l.amount.n]),
    [['b', 100000n], ['b2', 100000n]]
  );

  clickText(render(), '직접 비율');
  assert.equal(stage.costs[0].method, '직접 비율');
  enterAmount(render(), '피신청인 1 b 귀속 비율', '1');
  enterAmount(render(), '피신청인 2 b2 귀속 비율', '3');
  assert.deepEqual(
    calculateLitigationCosts(parties, [stage], []).main.lines.map(l => [l.owner, l.amount.n]),
    [['b', 50000n], ['b2', 150000n]]
  );

  clickText(render(), '✓ 피신청인 2 b2');
  assert.deepEqual(stage.costs[0].ids, ['b']);
  assert.equal(stage.costs[0].shared, false);
  assert.deepEqual(
    calculateLitigationCosts(parties, [stage], []).main.lines.map(l => [l.owner, l.amount.n]),
    [['b', 200000n]]
  );
});

test('상고심 합계 인지대는 단독 헤더 배지·다수 인라인 버튼 및 2배 참고 인지액을 카드 내부에 표시한다', () => {
  const parties = [
    { id: 'a', name: 'a', group: '신청인' },
    { id: 'a2', name: 'a2', group: '신청인' },
    { id: 'b', name: 'b', group: '피신청인' },
  ];
  const stage = {
    id: 'cassation',
    level: '상고심',
    number: '2026다1',
    value: '50000000',
    mainValueTarget: '신청인측',
    useIndividualValues: true,
    allocationByClaim: true,
    cassationValues: {
      main: {
        appellantSide: '원고',
        plaintiff: { partyIds: ['a'], amount: '50000000' },
        defendant: { partyIds: [], amount: '' },
      },
    },
    counter: '',
    counterValue: '',
    members: {
      a: { role: '상고인', number: '1', value: '30000000', counterRole: '' },
      a2: { role: '피상고인', number: '2', value: '20000000', counterRole: '' },
      b: { role: '피상고인', number: '1', value: '50000000', counterRole: '' },
    },
    costs: [],
    rules: [],
  };
  const render = renderStamp(stage, parties, '신청인측');
  const singleRoot = render();
  assert.match(text(singleRoot), /비용 귀속자 · 신청인 1 a/);
  assert.equal(nodes(singleRoot, n => n.type === 'button' && text(n) === '균분(1/n)').length, 0);
  assert.match(text(singleRoot), /460,000원/);
  assert.match(text(singleRoot), /414,000원/);

  stage.cassationValues.main.plaintiff.partyIds = ['a', 'a2'];
  const multiRoot = render();
  assert.equal(nodes(multiRoot, n => n.type === 'button' && text(n) === '균분(1/n)').length, 1);
  assert.equal(nodes(multiRoot, n => n.type === 'button' && text(n) === '소가 비율 안분').length, 1);
  assert.match(text(multiRoot), /안분 기준 소가 · 신청인 1 a 30,000,000원 \/ 신청인 2 a2 20,000,000원/);

  enterAmount(multiRoot, '납부액 (원)', '414000');
  clickText(render(), '균분(1/n)');
  assert.equal(stage.costs[0].method, '균분');
  assert.equal(stage.costs[0].stampEntry, 'cassation-total');
});

test('본소·기존 반소 동시 항소 시 카드 내 배분 방식을 유지하고 별도 저장 안분 소가를 전환할 수 있다', () => {
  const parties = [
    { id: 'a', name: 'a', group: '신청인' },
    { id: 'a2', name: 'a2', group: '신청인' },
    { id: 'b', name: 'b', group: '피신청인' },
  ];
  const stage = {
    id: 'appeal',
    level: '항소심',
    number: '2026나1',
    value: '20000000',
    mainValueTarget: '신청인측',
    useIndividualValues: true,
    useCounterIndividualValues: true,
    allocationByClaim: true,
    counter: '반소',
    counterValue: '10000000',
    counterFeeMode: '합산',
    appealValues: {
      main: {
        appellantSide: '원고',
        plaintiff: { partyIds: ['a', 'a2'], amount: '20000000' },
        defendant: { partyIds: [], amount: '' },
      },
      counter: {
        appellantSide: '피고',
        plaintiff: { partyIds: [], amount: '' },
        defendant: { partyIds: ['a', 'a2'], amount: '10000000' },
      },
    },
    members: {
      a: { role: '항소인 겸 피항소인', number: '1', value: '12000000', counterRole: '반소피고', counterValue: '4000000' },
      a2: { role: '항소인 겸 피항소인', number: '2', value: '8000000', counterRole: '반소피고', counterValue: '6000000' },
      b: { role: '항소인 겸 피항소인', number: '1', value: '20000000', counterRole: '반소원고', counterValue: '10000000' },
    },
    costs: [
      {
        id: 'total',
        kind: '인지대',
        claim: '공통',
        stampEntry: 'appeal-total',
        side: '신청인측',
        payer: 'a',
        ids: ['a', 'a2'],
        shared: true,
        method: '안분',
        paid: '1000',
        refund: '0',
        title: '',
        evidence: '',
        stampAllocation: {
          amounts: { main: '600', counter: '400' },
          partyValues: { main: { a: '100', a2: '300' } },
        },
      },
    ],
    rules: [],
  };
  const render = renderStamp(stage, parties, '신청인측');
  const root = render();
  assert.equal(nodes(root, n => n.type === 'input' && n.props['aria-label']?.includes('안분 소가')).length, 0);
  assert.match(text(root), /본소·반소 인지대 배분 방식/);
  assert.match(text(root), /합산 소가 · 본소 20,000,000원 \+ 반소 10,000,000원 = 30,000,000원/);
  assert.match(text(root), /본소 안분 기준 소가 · 신청인 1 a 100원 \/ 신청인 2 a2 300원/);
  assert.match(text(root), /반소 안분 기준 소가 · 신청인 1 a 4,000,000원 \/ 신청인 2 a2 6,000,000원/);

  clickText(root, '위 비용 안분 기준 소가 사용으로 전환');
  assert.deepEqual(stage.costs[0].stampAllocation, { amounts: { main: '600', counter: '400' } });
  assert.match(text(render()), /본소 안분 기준 소가 · 신청인 1 a 12,000,000원 \/ 신청인 2 a2 8,000,000원/);
});

for (const level of ['항소심', '상고심']) {
  test(level + ' 인지대는 단일 접힘 카드에서 빈 입력칸과 입력 금액 요약을 함께 유지한다', () => {
    const parties = [{ id: 'a', group: '신청인', name: '갑' }];
    const stage = {
      id: level, level, costs: [], rules: [], counter: '',
      members: { a: { role: level === '항소심' ? '항소인' : '상고인' } },
      [level === '항소심' ? 'appealValues' : 'cassationValues']: {
        main: { appellantSide: '원고', plaintiff: { partyIds: ['a'], amount: '50000000' },
          defendant: { partyIds: [], amount: '' } },
      },
    };
    const render = renderStamp(stage, parties, '신청인측', 'all', []);
    const panel = () => nodes(render(), n => n.type === 'details' && n.props.className === 'lc-fold')[0];
    const nestedDetails = () => nodes(panel().props.children, n => n.type === 'details' && n.props.className === 'lc-fold');
    assert.equal(nestedDetails().length, 0);
    assert.equal(panel().props['data-incomplete'], undefined);
    assert.match(text(panel().props.children[0]), new RegExp(`인지대 \\(${level}\\).*미입력 \\(선택\\)`));
    assert.doesNotMatch(text(render()), /제외하려면 삭제/);
    assert.deepEqual(stage.costs, []);
    enterAmount(panel(), '납부액 (원)', '1000');
    assert.equal(stage.costs[0].paid, '1000');
    assert.match(text(panel().props.children[0]), new RegExp(`인지대 \\(${level}\\).*1,000원`));
    clickText(panel(), '삭제');
    assert.deepEqual(stage.costs, []);
    assert.match(text(panel().props.children[0]), /미입력 \(선택\)/);
  });
}
