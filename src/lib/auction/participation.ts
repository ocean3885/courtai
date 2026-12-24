import type { AuctionCaseV2, AuctionClaimV2 } from '../auction-distribution-v2';
import { receiptOrder } from '../unsecured-review';
import { seizureContext } from './seizure';

export function isApplication(c: AuctionClaimV2) {
  if (c.kind === 'mortgage') {
    const own = c.facts.ownAuction;
    return own?.status === 'verified' && own.value === 'yes';
  }
  return (c.kind === 'general' || c.kind === 'provisional') && c.participationRoute === 'auction';
}

// An application belongs to an individual right. Names are only a cross-check.
export function applications(data: AuctionCaseV2) {
  const entries = data.creditors.flatMap((owner) =>
    owner.claims.flatMap((claim, index) => (isApplication(claim) ? [{ owner, claim, index }] : [])),
  );
  const normalize = (name: string) => name.normalize('NFKC').replace(/\s/g, '');
  const listed = data.applicantName
    .split(/[,，;\n]/)
    .map(normalize)
    .filter(Boolean);
  const names = new Set(entries.map(({ owner }) => normalize(owner.name)).filter(Boolean));
  const mismatch =
    data.auctionType !== 'formal' &&
    listed.length > 0 &&
    (listed.some((name) => !names.has(name)) || [...names].some((name) => !listed.includes(name)));
  return { entries, mismatch };
}

export function seniorReferenceForJeonse(data: AuctionCaseV2, c: AuctionClaimV2) {
  if (c.kind !== 'jeonse') return undefined;
  const val = (claim: AuctionClaimV2, key: string) =>
    claim.facts[key]?.status === 'verified' ? claim.facts[key].value.trim() : '';
  const regDate = val(c, 'registrationDate');
  const regReceipt = val(c, 'registrationReceipt');
  const first = data.firstRegistrationDate;
  if (!regDate || !first || regDate >= first) return undefined;
  let earliest: { date: string; label: string; ownerName: string } | undefined;
  for (const owner of data.creditors) {
    for (const other of owner.claims) {
      if (other === c) continue;
      let refDate = '';
      let refReceipt = '';
      let label = '';
      if (other.kind === 'mortgage' && other.facts.extinguished?.value !== 'no') {
        refDate = val(other, 'registrationDate');
        refReceipt = val(other, 'registrationReceipt');
        label = other.facts.mortgageType?.value === 'ordinary' ? '저당권' : '근저당권';
      } else if (other.kind === 'securityRegistration' && val(other, 'isSecurity') === 'yes') {
        refDate = val(other, 'registrationDate');
        refReceipt = val(other, 'registrationReceipt');
        label = '담보가등기';
      } else if (other.kind === 'provisional') {
        refDate = val(other, 'registrationDate');
        refReceipt = val(other, 'registrationReceipt');
        label = '가압류';
      } else if (['nationalTax', 'localTax', 'publicCharge'].includes(other.kind)) {
        refDate = val(other, 'seizureDate');
        label =
          other.kind === 'nationalTax'
            ? '국세 압류'
            : other.kind === 'localTax'
              ? '지방세 압류'
              : '공과금 압류';
      }
      if (!refDate) continue;
      const cmp =
        refDate < regDate
          ? -1
          : refDate === regDate && refReceipt && regReceipt
            ? receiptOrder(refDate, refReceipt, regDate, regReceipt)
            : 1;
      if (cmp === -1 && (!earliest || refDate < earliest.date)) {
        earliest = { date: refDate, label, ownerName: owner.name.trim() };
      }
    }
  }
  return earliest;
}

export function participation(data: AuctionCaseV2, c: AuctionClaimV2) {
  const v = (key: string) => (c.facts[key]?.status === 'verified' ? c.facts[key].value.trim() : '');
  const first = data.firstRegistrationDate;
  const prior = (date: string) => !!date && !!first && date < first;
  const lease = c.kind === 'housingTenant' || c.kind === 'commercialTenant';
  const earlyLease = lease && data.editor === 'unified' && prior(v('leaseRegistrationDate'));
  const seniorRef = data.editor === 'unified' ? seniorReferenceForJeonse(data, c) : undefined;
  const juniorJeonse = Boolean(seniorRef);
  const publicDebt = ['nationalTax', 'localTax', 'publicCharge'].includes(c.kind);
  const application = isApplication(c);
  const converted = c.kind === 'provisional' && v('convertedToExecution') === 'yes';
  const order = receiptOrder(v('registrationDate'), v('registrationReceipt'), first, v('openingReceipt'));
  const secured = c.kind === 'mortgage' || c.kind === 'provisional';
  const registered =
    earlyLease ||
    juniorJeonse ||
    (secured && order === -1) ||
    (c.kind === 'wage' && c.participationRoute === 'registration' && prior(v('registrationDate')));
  const seizure = publicDebt && seizureContext(data, c).split && prior(v('seizureDate'));
  let basis = '배당요구';
  let optional = false;
  if (c.kind === 'pledgeSubrogation') {
    const subType = v('subType');
    basis =
      subType === 'pledge'
        ? '근저당권부 질권 · 원 담보권 배당액에서 한도까지 우선 수령'
        : subType === 'fullSubrogation'
          ? '전부대위 · 원 담보권 배당액 전액 승계'
          : subType === 'partialSubrogation'
            ? '일부대위 · 원 채권자 잔존 채권 충당 후 잔액 수령'
            : '원 담보권 배당액에서 분배';
  }
  else if (c.kind === 'securityRegistration') {
    basis = v('isSecurity') === 'no' ? '소유권이전 보전가등기 (배당 제외 검토)' : '담보가등기 채권신고';
  }
  else if (publicDebt) {
    basis = seizure ? '개시 전 압류 · 체납 증빙 확인' : '교부청구';
    optional = seizure;
  } else if (application) {
    basis = '경매신청';
    optional = true;
  } else if (converted) {
    basis = '가압류 → 본압류 이전';
    optional = true;
  } else if (juniorJeonse) {
    basis = '후순위 전세권 (매각 소멸)';
    optional = true;
  } else if (registered) {
    const reason = lease
      ? '임차권등기'
      : c.kind === 'mortgage'
        ? '담보권 설정'
        : c.kind === 'wage'
          ? '임금 가압류'
          : '가압류';
    basis = '개시결정 전 ' + reason;
    optional = true;
  } else if (secured && !order) basis = '등기 선후 확인';
  else if (c.kind === 'wage' && c.participationRoute === 'registration') basis = '임금 가압류 확인';
  const date = publicDebt ? v('collectionRequestDate') : c.kind === 'securityRegistration' ? v('reportDate') : c.demandDate;
  const label = publicDebt ? '교부청구일' : c.kind === 'securityRegistration' ? '채권신고일' : '배당요구일';
  const deadline = c.kind === 'securityRegistration' ? v('reportDeadline') || data.demandDeadline : data.demandDeadline;
  const late = !!date && !!deadline && date > deadline;
  const timing = !date || !deadline ? '' : date < first ? '개시 전' : late ? '종기 후' : '종기 내';
  const record =
    c.kind === 'pledgeSubrogation' ? '' : label + ' ' + (date || '미입력') + (timing ? ' (' + timing + ')' : '');
  const explanation = application
    ? '신청일 ' + (c.auctionApplicationDate || '미입력')
    : converted
      ? '본압류 이전일 ' + (c.auctionApplicationDate || '미입력')
      : earlyLease
        ? '임차권등기일 ' + v('leaseRegistrationDate')
        : juniorJeonse && seniorRef
          ? '등기일 ' + v('registrationDate') + ' · 선순위 ' + seniorRef.label + '(' + seniorRef.date + ') 이후'
          : c.kind === 'securityRegistration' && v('isSecurity') !== 'no'
          ? v('reportDeadline')
            ? '신고 기한 ' + v('reportDeadline')
            : data.demandDeadline
              ? '신고 기한 ' + data.demandDeadline + ' (종기 적용)'
              : ''
          : '';
  return {
    basis,
    record,
    explanation,
    optional,
    earlyLease,
    juniorJeonse,
    seniorRef,
    application,
    registered,
    publicDebt,
    late,
  };
}
