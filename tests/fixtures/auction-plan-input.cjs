// 원본 표에 없는 절차·참가·담보 사실은 비교 실험용 가정이다.
// 배당액·순위·잔여액·비율을 입력으로 사용하지 않는다.
const { right, scenario } = require('../auction-c1-audit.cjs');
const filed = '2026-03-01';
const application = { demandDate: '', participationRoute: 'auction', auctionApplicationDate: '2026-01-05' };
const demand = { participationRoute: 'demand', demandDate: filed };

function planInput(plan) {
  const claims = [];
  const labels = [];
  const row = label => plan.rows.find(r => r.label === label);
  function add(label, kind, fields, patch = {}) {
    const r = row(label);
    labels.push(label);
    claims.push(right(kind, fields, {
      claimedPrincipal: String(r.principal), claimedInterest: String(r.interest),
      claimedCosts: String(r.expense), ...patch,
    }));
  }

  // 이자 전액을 약정이자로 가정. 일반 저당권은 표의 최고액을 등기 원금에 대입한다.
  function mortgage(label, registrationDate, own = true, ordinary = false, pledge = false) {
    const r = row(label);
    const principal = String(r.principal);
    add(label, 'mortgage', {
      registrationDate, mortgageType: ordinary ? 'ordinary' : 'maximum',
      maximumAmount: ordinary ? undefined : String(r.maximum),
      registeredPrincipal: ordinary ? String(r.maximum) : undefined,
      ...(ordinary && r.interest ? { interestRegistered: 'no' } : {}),
      securedPrincipal: principal, contractInterest: String(r.interest), delayInterest: '0', penalty: '0',
      ownAuction: own ? 'yes' : 'no', partialTransfer: pledge ? 'yes' : 'no',
      ...(own && { scope: r.interest ? 'interest' : 'principal', requestedPrincipal: principal }),
      ...(r.total > r.maximum && { sameDebtor: 'yes', thirdOwner: 'no', excessClaimed: 'no' }),
    }, {
      ...(own ? application : { participationRoute: 'registration' }),
      laterStatementDate: filed, laterStatementAmount: String(r.total), amountAsOf: '2026-12-23',
    });
  }

  function tax(label = '당해세', statutoryDate = '2025-08-01', national = false) {
    const property = label === '당해세' || label === '대체분';
    const amount = String(row(label).principal);
    add(label, national ? 'nationalTax' : 'localTax', {
      taxPrincipal: amount, collectionAmount: amount, statutoryDate, collectionRequestDate: filed,
      taxItem: national ? (property ? '종합부동산세' : '소득세') : (property ? '재산세' : '지방소득세'),
      propertyTax: property ? 'yes' : 'no',
    });
  }
  function charge(dueDate) {
    add('공과금', 'publicCharge', {
      dueDate, collectionRequestDate: filed, chargePrincipal: String(row('공과금').principal),
    });
  }
  function attachment(label, registrationDate) {
    add(label, 'provisional', { registrationDate, faceAmount: String(row(label).maximum) });
  }
  function general(label, own = false) {
    add(label, 'general', {
      principalOnly: 'no', interestAllowed: 'yes', calculateInterest: 'no', costAllowed: 'yes',
    }, own ? application : demand);
  }
  function tenant(depositAmount, moveInDate, fixedDate) {
    add('임차인', 'housingTenant', { depositAmount, moveInDate, deliveryDate: moveInDate, fixedDate },
      { ...demand, claimedPrincipal: depositAmount });
  }

  switch (plan.id) {
    case 1:
      mortgage('근저당', '2023-01-06');
      tax('지방세', '2025-08-10');
      tax('국세', '2025-11-02', true);
      charge('2025-09-10');
      attachment('신보', '2025-12-01');
      attachment('서울보증', '2025-12-02');
      attachment('농협은행', '2025-12-03');
      general('농협중앙회');
      general('전북신보');
      break;
    case 2:
      mortgage('선순위', '2012-01-26');
      mortgage('후순위', '2022-10-11', false);
      break;
    case 3: tax(); mortgage('근저당', '2017-12-01'); break;
    case 4: tax(); mortgage('근저당', '2022-08-30'); break;
    case 5: mortgage('근저당', '2015-08-13', false); general('신청인', true); break;
    case 6: mortgage('근저당', '2019-02-27'); break;
    case 7: tax('대체분', '2025-11-21', true); tenant('65000000', '2023-02-01', '2023-01-17'); break;
    case 8: tax(); mortgage('저당', '2024-08-12', true, true); break;
    case 9: {
      // 합산 칸의 수치 검증을 위해 가장 앞선 등기를 대표 입력으로 사용한다.
      const [first] = plan.mortgageRegistrations;
      mortgage('합산', first.date);
      claims[0].facts.registrationReceipt = { value: first.receipt, status: 'verified', source: '배당계획안' };
      break;
    }
    case 10:
      tax();
      // 사용자 확인: 각 목록에 별도 계약으로 설정된 근저당권이다. 이 기본 입력은 단일 재원 가정을 비교한다.
      for (const label of ['목록3', '목록4', '목록1', '목록2']) {
        mortgage(label, '2015-01-29');
        claims.at(-1).facts.jointMortgage = { value: 'no', status: 'verified', source: '사용자 확인' };
      }
      break;
    case 11:
      mortgage('승계인', '2012-12-27', true, false, true);
      // 원담보 한도는 승계인 잔여 한도 대신 질권 행에 적힌 원래 한도를 사용한다.
      claims[0].facts.maximumAmount.value = String(row('질권').maximum);
      add('질권', 'pledgeSubrogation', {
        subType: 'pledge', registrationDate: '2025-10-24',
        securedAmount: String(row('질권').principal), maximumAmount: String(row('질권').maximum),
      });
      tax('대체분', '2025-07-10');
      tenant('80000000', '2018-02-28', '2025-05-23');
      break;
    case 12: mortgage('근저당', '2022-03-29'); break;
    case 13:
      // 합의·기계별 재원은 미지원. 임금 5명과 공단 대지급분의 대응 자료도 없으므로
      // 근로자 5명의 최우선 임금과 당해세만 따로 비교한다.
      for (const label of ['임금 1', '임금 2', '임금 3', '임금 4', '임금 5']) {
        add(label, 'wage', { lastThreeMonths: String(row(label).principal) },
          { ...demand, evidenceSubmittedDate: filed });
      }
      tax();
      break;
    case 14: tax(); attachment('목록1', '2025-12-01'); break;
    case 15: mortgage('근저당', '2023-12-05', false); general('신청인', true); break;
    case 16: break; // 채권 없는 공유물분할
    case 17: mortgage('저당', '2025-03-11', true, true); charge('2026-01-10'); break;
    case 18: tax(); mortgage('저당', '2024-04-26', false, true); break;
    default: throw Error('지원하지 않는 비교 실험 ' + plan.id);
  }
  const funds = [plan.delayAndProcedure, plan.previousDeposit, plan.saleInterest, plan.appealDeposit];
  const data = scenario(claims, {
    caseNumber: '계획안 ' + plan.id, auctionType: plan.procedure === '부동산강제' ? 'compulsory' : 'security',
    location: '전주시', coOwned: [5, 16].includes(plan.id) ? 'yes' : 'no',
    firstRegistrationDate: '2026-01-10', demandDeadline: '2026-03-31',
    salePaymentDate: '2026-05-10', distributionDate: '2026-12-23',
    salePrice: String(plan.sale), fundDetails: funds.map(String),
    otherProceeds: String(funds.reduce((a, b) => a + b)), enforcementCost: String(plan.executionCost),
    ...([15, 17].includes(plan.id) && plan.noteSummary ? { distributionNotes: plan.noteSummary } : {}),
    ...(plan.id === 18
      ? {
          auctionType: 'formal',
          surplusRecipients: [
            { id: 's1', name: '60%', shareNumerator: '3', shareDenominator: '5', role: '한정상속인(잉여금)' },
            { id: 's2', name: '40%', shareNumerator: '2', shareDenominator: '5', role: '한정상속인(잉여금)' },
          ],
        }
      : {}),
  });
  data.rules.zone = 'other';
  data.rules.approval = '2026-04-01';
  data.creditors.forEach((c, i) => { c.name = labels[i] === '대체분' ? '과세관청' : labels[i]; });
  return data;
}

module.exports = { planInput };
