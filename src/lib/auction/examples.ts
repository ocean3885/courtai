import { exampleNames, newRules, type Example } from './rules';
import { emptyGuidedCase, emptyAuctionClaimV2, type AuctionClaimV2, type ClaimKindV2 } from '../auction-distribution-v2';

export function exampleCase(number: 1 | 3) {
  const data = emptyGuidedCase();
  data.exampleNumber = number;
  const first = number === 1;
  Object.assign(data, {
    caseNumber: first ? '사례 1 · 기본 순위' : '사례 3 · 소액임차인과 가압류',
    firstRegistrationDate: '2024-10-05', demandDeadline: '2025-01-05',
    coOwned: 'no', buildingType: 'housing', location: '경기도 고양시',
    salePrice: first ? '100000000' : '50000000',
    auctionType: first ? 'security' : 'compulsory', applicantName: first ? '신한은행' : '서울보증보험',
  });
  function append(name: string, kind: ClaimKindV2, amount: string, fields: Record<string,string>, patch: Partial<AuctionClaimV2> = {}) {
    const id = String(data.creditors.length + 1);
    const claim = { ...emptyAuctionClaimV2('claim-' + id, kind), claimedPrincipal: amount, ...patch };
    for (const [key,value] of Object.entries(fields)) {
      claim.facts[key] = { value, status: value ? 'verified' : 'notApplicable', source: '연습용 입력 · 사례 ' + number + ' (일부 가정)' };
    }
    data.creditors.push({ id, name, claims: [claim] });
  }
  const auction = { participationRoute: 'auction', auctionApplicationDate: '2024-10-04' } as const;
  const demand = { participationRoute: 'demand', demandDate: '2024-12-20' } as const;
  const bank = first ? '70000000' : '20000000';
  append('신한은행','mortgage',bank, {
    registrationDate: first ? '2020-12-05' : '2020-10-05', maximumAmount: bank, securedPrincipal: bank,
    securedInterest: '0', ownAuction: first ? 'yes' : 'no', partialTransfer: 'no', ...(first ? { requestLimit: bank } : {}),
  }, first ? auction : { participationRoute: 'registration' });
  append('고양세무서','nationalTax','5000000', {
    statutoryDate: first ? '2024-08-01' : '2020-10-05', propertyTax: 'no', taxItem: '일반 국세',
    taxPrincipal: '5000000', surcharge: '0', collectionAmount: '5000000',
    seizureDate: first ? '2020-11-05' : '2020-12-05', collectionRequestDate: '2024-12-20',
  });
  if (first) {
    append('파주시','localTax','3000000', {
      statutoryDate: '2024-11-01', seizureDate: '', propertyTax: 'yes', taxItem: '재산세', taxPrincipal: '3000000',
      surcharge: '0', collectionAmount: '3000000', collectionRequestDate: '2024-12-20',
    });
    append('국민건강보험공단','publicCharge','2000000', {
      dueDate: '2024-07-31', hasPreference: 'yes', chargePrincipal: '2000000', surcharge: '0',
      collectionRequestDate: '2024-12-20', legalBasis: '건강보험료',
    });
    append('국민카드','provisional','30000000', {
      registrationDate: '2024-11-05', ordinaryDebt: 'yes', faceAmount: '30000000', titleSubmittedDate: '2025-01-09',
    }, demand);
    // Separate the new tax period from the timely claim, even for the same authority.
    const later = structuredClone(data.creditors[2].claims[0]);
    later.id = 'later-tax';
    later.facts.statutoryDate.value = '2025-05-01';
    later.facts.collectionRequestDate.value = '2025-05-15';
    data.creditors[2].claims.push(later);
  } else {
    append('서울보증보험','provisional','10000000', {
      registrationDate: '2020-09-05', faceAmount: '10000000', ordinaryDebt: 'yes',
      convertedToExecution: 'yes', titleSubmittedDate: '2024-10-04',
    }, auction);
    append('임차인 갑','housingTenant','30000000', {
      deliveryDate: '2023-08-05', moveInDate: '2023-08-05', depositAmount: '30000000', rentArrears: '0',
      possessionMaintained: 'yes', registrationMaintained: 'yes', fixedDate: '',
      smallThreshold: '100000000', smallLimit: '34000000', uniformLimits: 'yes',
    }, demand);
  }
  return data;
}


export function practice(number: Example) {
  const data = exampleCase(number === 1 ? 1 : 3);
  delete data.exampleNumber;
  const source = '배당 길라잡이 사례 ' + number + ' · 연습용 가정 포함';
  data.rules = { ...newRules(), source, date:'2025-06-10', approval:'2025-04-10',sample:number };
  data.caseNumber = '사례 ' + number + ' · ' + exampleNames[number];
  data.distributionDate = '2025-06-10';
  const verified = (value:string) => ({value,status:'verified' as const,source});
  for (const creditor of data.creditors) for (const claim of creditor.claims) {
    if (claim.kind === 'nationalTax' || claim.kind === 'localTax')
      claim.facts.seizureKind = verified(claim.facts.seizureDate?.value ? 'first' : 'none');
  }
  if (number === 3) data.housingValue = data.salePrice;
  if (number === 1 || number === 3) return data;
  const tenant = data.creditors[3];
  data.creditors = [];
  data.salePrice = String(({2:2000,4:40000,5:1500,6:1500,'6b':1500,7:1200})[number]*10000);
  data.applicantName = '신한은행';
  data.auctionType = 'security';
  data.ownerName = '현 소유자';
  function insert(name:string, kind:ClaimKindV2, amount:number, entries:Record<string,string>) {
    const id = 'p' + data.creditors.length;
    const claim = emptyAuctionClaimV2(id,kind);
    claim.claimedPrincipal = String(amount*10000);
    for (const [key,value] of Object.entries(entries)) claim.facts[key] = verified(value);
    data.creditors.push({id,name,claims:[claim]});
    return claim;
  }
  function bank(date:string, maximum:number, debt=maximum) {
    const amount = String(debt*10000);
    const c = insert('신한은행','mortgage',debt,{ registrationDate:date, maximumAmount:String(maximum*10000),
      securedPrincipal:amount, securedInterest:'0', ownAuction:'yes', partialTransfer:'no', requestLimit:amount });
    c.auctionApplicationDate = '2024-10-04'; c.participationRoute = 'auction';
  }
  function tax(amount:number,date:string,seizureDate:string,local=false,property=false) {
    insert(local ? '파주시' : '고양세무서',local ? 'localTax' : 'nationalTax',amount,{
      taxPrincipal:String(amount*10000),surcharge:'0',collectionAmount:String(amount*10000),collectionRequestDate:'2024-12-20',
      statutoryDate:date,seizureDate,seizureKind:local ? 'join' : 'first',taxpayer:data.ownerName,
      propertyTax:property ? 'yes':'no',taxItem:property ? '종합부동산세' : local ? '지방소득세' : '소득세',
    });
  }
  function attachment(amount:number,date:string,late=false) {
    const c = insert(late ? '현대카드':'서울보증보험','provisional',amount,{
      faceAmount:String(amount*10000), registrationDate:date, ordinaryDebt:'yes', titleSubmittedDate:'2024-12-24',
    });
    if (late) c.demandDate = '2024-12-24';
  }
  if (number === 2) {
    attachment(600,'2020-11-05'); tax(500,'2020-10-05','2020-12-05');
    tax(300,'2020-08-05','2021-02-05',true); bank('2020-09-05',1300);
  } else if (number === 4) {
    data.housingValue = data.salePrice;
    tax(1200,'2024-11-05','2020-09-05',false,true); bank('2020-10-05',60000,54000);
    const c = tenant.claims[0];
    c.claimedPrincipal = '140000000'; c.facts.depositAmount = verified(c.claimedPrincipal);
    c.facts.fixedDate = verified('2023-08-05'); data.creditors.push(tenant);
  } else if (number === 5) {
    insert('국민건강보험공단','publicCharge',200,{dueDate:'2020-10-05',chargePrincipal:'2000000',
      surcharge:'0',collectionRequestDate:'2024-12-20',hasPreference:'yes',legalBasis:'건강보험료'});
    bank('2020-12-05',1200,1300); tax(600,'2024-11-05','2020-11-05');
  } else if (number === 6 || number === '6b') {
    attachment(500,'2020-11-05');
    if (number === 6) {
      data.creditors[0].claims[0].claimedPrincipal = '6000000';
      data.creditors[0].claims[0].facts.titleSubmittedDate = verified('2025-02-05');
      bank('2020-12-05',1200,1300); tax(300,'2024-11-05','2021-01-05');
    } else {
      bank('2020-12-05',600); tax(600,'2024-11-05','2021-01-05'); attachment(300,'2024-12-05',true);
    }
  } else {
    data.previousOwnerName = '전 소유자'; data.ownershipTransferDate = '2020-11-05';
    data.rules.previousAcquired = '2018-01-02';
    bank('2020-09-05',1000,1200); tax(200,'2024-11-05','2020-12-05',false,true);
    insert('근로복지공단','wage',300,{ employerName:data.ownerName,employerConfirmed:'yes',wageEvidence:'yes',
      lastThreeMonths:'3000000',lastThreeYearsRetirement:'0',injuryCompensation:'0',otherWages:'0',delayDamages:'0',
      subrogatedAmount:'3000000',subrogatedBy:'근로복지공단' }).demandDate = '2024-12-05';
  }
  return data;
}
