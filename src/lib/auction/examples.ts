import { exampleNames, lessonNumber, newRules, type Example } from './rules';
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
  if (number === 128) return practicePropertyTaxPools(number);
  if (number === 129) return practiceAttachmentPool(number);
  if (number === 130) return practiceGuarantorJointPools(number);
  if (number === 131) return practiceMultiTaxSharedGeneralPools(number);
  const data = exampleCase(number === 1 ? 1 : 3);
  delete data.exampleNumber;
  const source = '연습 사례 ' + lessonNumber(number) + ' · 연습용 가정 포함';
  data.editor = 'unified';
  data.rules = { ...newRules(), source, date:'2025-06-10', approval:'2025-04-10',sample:number };
  data.caseNumber = '사례 ' + lessonNumber(number) + ' · ' + exampleNames[number];
  data.salePaymentDate = '2025-05-10';
  data.distributionDate = '2025-06-10';
  data.ownerName = '현 소유자';
  const verified = (value:string) => ({value,status:'verified' as const,source});
  for (const creditor of data.creditors) for (const claim of creditor.claims) {
    for (const fact of Object.values(claim.facts)) {
      if (fact?.source.startsWith('연습용 입력')) fact.source = source;
    }
    if (claim.kind === 'mortgage') {
      delete claim.facts.requestLimit;
      Object.assign(claim.facts, {
        mortgageType: verified('maximum'),
        contractInterest: verified('0'),
        delayInterest: verified('0'),
        penalty: verified('0'),
        extinguished: verified('yes'),
        statementFiled: verified('yes'),
      });
      claim.laterStatementDate = '2024-12-20';
      claim.laterStatementAmount = claim.claimedPrincipal;
      claim.amountAsOf = '2025-06-10';
      if (number === 1) {
        Object.assign(claim.facts, {
          scope: verified('principal'),
          requestedPrincipal: verified(claim.claimedPrincipal),
        });
      } else {
        data.auctionType = 'security';
        data.applicantName = '신한은행';
        claim.participationRoute = 'auction';
        claim.auctionApplicationDate = '2024-10-04';
        Object.assign(claim.facts, {
          ownAuction: verified('yes'),
          scope: verified('principal'),
          requestedPrincipal: verified(claim.claimedPrincipal),
        });
      }
    }
    if (claim.kind === 'nationalTax' || claim.kind === 'localTax') {
      claim.facts.seizureKind = verified(claim.facts.seizureDate?.value ? 'first' : 'none');
      Object.assign(claim.facts, {
        taxpayer: verified(data.ownerName),
        taxScope: verified('current'),
        securedTax: verified('no'),
      });
      if (claim.kind === 'nationalTax' && claim.facts.taxItem?.value === '일반 국세')
        claim.facts.taxItem = verified('소득세');
    }
    if (claim.kind === 'publicCharge') {
      claim.facts.agency = verified(creditor.name);
    }
    if (claim.kind === 'provisional') {
      delete claim.facts.ordinaryDebt;
      claim.claimedInterest = '0';
      claim.claimedCosts = '0';
      Object.assign(claim.facts, {
        ordinaryRight: verified('yes'),
        underlyingRight: verified(number === 1 ? '카드대금' : '구상금'),
        convertedToExecution: verified('no'),
        reported: verified('yes'),
        paymentProof: verified('yes'),
      });
      if (number === 1) {
        Object.assign(claim.facts, {
          demandFiled: verified('yes'),
          titleObtainedDate: verified('2025-01-08'),
        });
      } else {
        claim.participationRoute = 'registration';
        claim.auctionApplicationDate = '';
        Object.assign(claim.facts, {
          titleObtainedDate: verified('2024-09-20'),
          titleAttached: verified('yes'),
        });
      }
    }
    if (claim.kind === 'housingTenant') {
      delete claim.facts.smallThreshold;
      delete claim.facts.smallLimit;
      delete claim.facts.uniformLimits;
      Object.assign(claim.facts, {
        priorLease: verified('no'),
        corporate: verified('no'),
      });
    }
  }
  if (number === 1 || number === 3) {
    data.court = '의정부지방법원 고양지원';
    data.auctionDivision = '경매1계';
    const bankClaim = data.creditors[0]?.claims[0];
    if (bankClaim?.kind === 'mortgage') {
      bankClaim.facts.maximumAmount = verified(number === 1 ? '84000000' : '24000000');
    }
    return data;
  }
  const tenant = data.creditors[3];
  data.creditors = [];
  data.salePrice = String(({101:10000,102:6000,103:15000,104:10000,105:20000,108:8000,109:8000,110:9000,111:5000,112:2000,119:23000,120:10000,121:10000,122:10000,123:8000,124:1500,125:9000,126:7000,127:25000,2:2000,4:40000,5:1500,6:1500,'6b':1500,7:1200})[number]*10000);
  data.applicantName = '신한은행';
  data.auctionType = 'security';
  function insert(name:string, kind:ClaimKindV2, amount:number, entries:Record<string,string>) {
    const id = 'p' + data.creditors.length;
    const claim = emptyAuctionClaimV2(id,kind);
    claim.claimedPrincipal = String(amount*10000);
    for (const [key,value] of Object.entries(entries)) claim.facts[key] = verified(value);
    data.creditors.push({id,name,claims:[claim]});
    return claim;
  }
  function bank(date:string, maximum:number, debt=maximum, delay=0) {
    const amount = String(debt*10000);
    const delayAmt = String(delay*10000);
    const total = String((debt + delay)*10000);
    const c = insert('신한은행','mortgage',debt,{
      registrationDate:date, mortgageType:'maximum', maximumAmount:String(maximum*10000),
      securedPrincipal:amount, contractInterest:'0', delayInterest:delayAmt, penalty:'0',
      ownAuction:'yes', extinguished:'yes', statementFiled:'yes', partialTransfer:'no',
      scope: delay > 0 ? 'both' : 'principal', requestedPrincipal:amount,
      ...(debt + delay > maximum ? { sameDebtor:'yes', thirdOwner:'no', excessClaimed:'no' } : {}),
    });
    if (delay > 0) {
      c.claimedInterest = delayAmt;
      c.claimedCosts = '0';
    }
    c.laterStatementDate = '2024-12-20';
    c.laterStatementAmount = total;
    c.amountAsOf = '2025-06-10';
    c.auctionApplicationDate = '2024-10-04';
    c.participationRoute = 'auction';
  }
  function tax(amount:number,date:string,seizureDate:string,local=false,property=false) {
    insert(local ? '파주시' : '고양세무서',local ? 'localTax' : 'nationalTax',amount,{
      taxPrincipal:String(amount*10000),surcharge:'0',collectionAmount:String(amount*10000),collectionRequestDate:'2024-12-20',
      statutoryDate:date,seizureDate,seizureKind:local ? 'join' : 'first',taxpayer:data.ownerName,
      taxScope:data.ownershipTransferDate ? 'changed' : 'current', securedTax:'no',
      propertyTax:property ? 'yes':'no',taxItem:property ? '종합부동산세' : local ? '지방소득세' : '소득세',
    });
  }
  function attachment(amount:number,date:string,late=false) {
    const c = insert(late ? '현대카드':'서울보증보험','provisional',amount,{
      faceAmount:String(amount*10000), registrationDate:date, ordinaryRight:'yes',
      underlyingRight:late ? '카드대금' : '구상금', convertedToExecution:'no', reported:'yes',
      titleObtainedDate:'2024-12-10', titleSubmittedDate:'2024-12-24', titleAttached:'yes', paymentProof:'yes',
      ...(late ? { demandFiled:'yes' } : {}),
    });
    c.claimedInterest = '0';
    c.claimedCosts = '0';
    c.participationRoute = late ? 'demand' : 'registration';
    if (late) c.demandDate = '2024-12-24';
  }
  const demand = {participationRoute:'demand', demandDate:'2024-12-20'} as const;
  function renter(name:string, amount:number, shop=false) {
    const c = insert(name,shop?'commercialTenant':'housingTenant',amount,{
      deliveryDate:'2022-03-01', [shop?'businessApplicationDate':'moveInDate']:'2022-03-01',
      possessionMaintained:'yes', registrationMaintained:'yes', rentArrears:'0',
      fixedDate:'2022-03-02', depositAmount:String(amount*10000),
      priorLease:'no',
      ...(shop ? {monthlyRent:'500000',fixedDateIssuer:'세무서'} : {corporate:'no'}),
    });
    return Object.assign(c,demand);
  }
  if (number === 101 || number === 102 || number === 103 || number === 104 || number === 105 ||
      number === 110 || number === 111 || number === 112 || number === 119 || number === 120 ||
      number === 121 || number === 123 || number === 124 || number === 125 || number === 127) {
    data.court = '전주지방법원';
    data.auctionDivision = '경매1계';
    data.location = '전북특별자치도 전주시';
    data.rules.zone = 'other';
  } else if (number === 108 || number === 109 || number === 122 || number === 126 ||
      number === 2 || number === 4 || number === 5 || number === 6 || number === '6b' || number === 7) {
    data.court = '의정부지방법원 고양지원';
    data.auctionDivision = '경매1계';
  }
  if (number === 101 || number === 120) {
    bank('2021-01-05', 8400, 7000);
    const other = insert('우리은행','mortgage',5000,{
      registrationDate:number===101?'2022-01-05':'2021-01-05', mortgageType:'maximum',
      maximumAmount:'60000000',
      securedPrincipal:'50000000', contractInterest:'0', delayInterest:'0', penalty:'0',
      ownAuction:'no', extinguished:'yes', statementFiled:'yes', partialTransfer:'no',
    });
    other.laterStatementDate = '2024-12-20';
    other.laterStatementAmount = '50000000';
    other.amountAsOf = '2025-06-10';
    other.participationRoute = 'registration';
  } else if (number === 102) {
    data.auctionType='compulsory';
    data.applicantName='채권자 갑';
    const general = (name:string,n:number) => {
      const c = insert(name,'general',n,{
        titleType:'판결', titleObtainedDate:'2024-09-01', executoryCopy:'yes',
        ordinaryRight:'yes', principalOnly:'no', limited:'no',
      });
      c.claimedInterest = '0';
      c.claimedCosts = '0';
      return c;
    };
    Object.assign(general('채권자 갑',6000),{participationRoute:'auction',auctionApplicationDate:'2024-10-04'});
    Object.assign(general('채권자 을',4000),demand);
  } else if (number === 103) {
    const c = insert('신한은행','mortgage',10000,{
      registrationDate:'2022-01-05', mortgageType:'maximum', maximumAmount:'120000000',
      securedPrincipal:'100000000', contractInterest:'0', delayInterest:'30000000', penalty:'0',
      ownAuction:'yes', extinguished:'yes', statementFiled:'yes', partialTransfer:'no',
      scope:'both', requestedPrincipal:'100000000',
      sameDebtor:'yes', thirdOwner:'no', excessClaimed:'no',
    });
    c.claimedInterest = '30000000';
    c.claimedCosts = '0';
    c.laterStatementDate = '2024-12-20';
    c.laterStatementAmount = '130000000';
    c.amountAsOf = '2025-06-10';
    c.auctionApplicationDate = '2024-10-04';
    c.participationRoute = 'auction';
  } else if (number === 104) {
    data.enforcementCost='2000000';
    bank('2022-01-05',8400,7000);
  } else if (number === 105 || number === 119) {
    bank('2023-01-05', 9600, 8000);
    const c=renter('임차인 갑',16000);
    if(number===119){
      c.claimedPrincipal='190000000';
      c.events.push({id:'increase',kind:'depositIncrease',amount:'30000000',date:'2024-01-05',note:'증액분 확정일자',source});
    }
  } else if (number === 108) {
    bank('2023-05-01',7200,6000);
    for(const name of ['임차인 갑','임차인 을']){
      const c=renter(name,3000);
      c.facts.fixedDate={value:'',status:'notApplicable',source};
    }
  } else if (number === 109) {
    data.buildingType='commercial';
    bank('2023-01-05',7200,6000);
    renter('상가 임차인',5000,true);
  } else if (number === 110) {
    bank('2022-01-05',7200,6000);
    Object.assign(insert('전세권자','jeonse',5000,{registrationDate:'2021-01-05',depositAmount:'50000000',
      survivesSale:'no',alsoTenant:'no',residential:'yes',propertyScope:'건물 전체'}),demand);
  } else if (number === 111) {
    bank('2022-01-05',4800,4000);
    const wage = insert('근로자 갑','wage',1500,{employerName:data.ownerName,employerProperty:'yes',workerProof:'yes',
      lastThreeMonths:'6000000',lastThreeYearsRetirement:'3000000',injuryCompensation:'0',
      otherWages:'6000000',delayDamages:'0',subrogatedAmount:'0'});
    wage.claimedInterest = '0';
    wage.claimedCosts = '0';
    wage.evidenceType = '체불 임금등·사업주 확인서';
    wage.evidenceDate = '2024-12-01';
    wage.evidenceSubmittedDate = '2024-12-20';
    Object.assign(wage, demand);
  } else if (number === 112) {
    data.applicantName='채권자 갑';
    data.auctionType='compulsory';
    Object.assign(insert('채권자 갑','general',1000,{titleType:'집행력 있는 정본',titleObtainedDate:'2023-12-01',
      executoryCopy:'yes',ordinaryRight:'yes',principalOnly:'no',limited:'no'}),
      {participationRoute:'auction',auctionApplicationDate:'2024-10-04'});
    insert('가압류권자','provisional',1000,{registrationDate:'2022-01-05',ordinaryRight:'yes',underlyingRight:'대여금',
      convertedToExecution:'no',faceAmount:'10000000',reported:'yes',paymentProof:'no'});
    for (const creditor of data.creditors) {
      creditor.claims[0].claimedInterest='0';
      creditor.claims[0].claimedCosts='0';
    }
  } else if (number === 2) {
    attachment(600,'2020-11-05'); tax(500,'2020-10-05','2020-12-05');
    tax(300,'2020-08-05','2021-02-05',true); bank('2020-09-05',1560,1300);
  } else if (number === 4) {
    tax(1200,'2024-11-05','2020-09-05',false,true); bank('2020-10-05',60000,54000);
    const c = tenant.claims[0];
    c.claimedPrincipal = '140000000'; c.facts.depositAmount = verified(c.claimedPrincipal);
    c.facts.fixedDate = verified('2023-08-05'); data.creditors.push(tenant);
  } else if (number === 5) {
    insert('국민건강보험공단','publicCharge',200,{agency:'국민건강보험공단',dueDate:'2020-10-05',chargePrincipal:'2000000',
      surcharge:'0',collectionRequestDate:'2024-12-20',hasPreference:'yes',legalBasis:'건강보험료'});
    bank('2020-12-05',1200,1000,300); tax(600,'2024-11-05','2020-11-05');
  } else if (number === 6 || number === '6b') {
    attachment(500,'2020-11-05');
    if (number === 6) {
      data.creditors[0].claims[0].claimedPrincipal = '6000000';
      data.creditors[0].claims[0].facts.titleObtainedDate = verified('2025-02-01');
      data.creditors[0].claims[0].facts.titleSubmittedDate = verified('2025-02-05');
      delete data.creditors[0].claims[0].facts.titleAttached;
      bank('2020-12-05',1200,1000,300); tax(300,'2024-11-05','2021-01-05');
    } else {
      bank('2020-12-05',720,600); tax(600,'2024-11-05','2021-01-05'); attachment(300,'2024-12-05',true);
    }
  } else if (number === 121) {
    insert('가등기권자','securityRegistration',6000,{
      registrationDate:'2021-06-01',isSecurity:'yes',reportDate:'2024-12-20',securedAmount:'60000000',
    });
    Object.assign(insert('신한은행','mortgage',7000,{
      registrationDate:'2022-03-01',mortgageType:'maximum',maximumAmount:'80000000',
      securedPrincipal:'70000000',contractInterest:'0',delayInterest:'0',penalty:'0',
      ownAuction:'no',extinguished:'yes',statementFiled:'yes',partialTransfer:'no',
    }),{laterStatementDate:'2024-12-20',amountAsOf:'2025-06-10'});
  } else if (number === 122) {
    insert('임차인 갑','housingTenant',8000,{
      depositAmount:'80000000',rentArrears:'0',deliveryDate:'2020-03-01',moveInDate:'2020-03-01',fixedDate:'2020-03-05',
      possessionMaintained:'no',registrationMaintained:'no',priorLease:'no',corporate:'no',
      leaseRegistrationDate:'2024-06-01',leaseExtinguished:'yes',preservedUntilRegistration:'yes',
    });
    Object.assign(insert('신한은행','mortgage',7000,{
      registrationDate:'2023-05-01',mortgageType:'maximum',maximumAmount:'80000000',
      securedPrincipal:'70000000',contractInterest:'0',delayInterest:'0',penalty:'0',
      ownAuction:'no',extinguished:'yes',statementFiled:'yes',partialTransfer:'no',
    }),{laterStatementDate:'2024-12-20',amountAsOf:'2025-06-10'});
  } else if (number === 123) {
    Object.assign(insert('국민은행','mortgage',10000,{
      registrationDate:'2021-05-01',mortgageType:'maximum',maximumAmount:'120000000',
      securedPrincipal:'100000000',contractInterest:'0',delayInterest:'0',penalty:'0',
      ownAuction:'no',extinguished:'yes',statementFiled:'yes',partialTransfer:'yes',
    }),{laterStatementDate:'2024-12-20',amountAsOf:'2025-06-10'});
    insert('보증기관','pledgeSubrogation',4000,{
      parentClaimId:'p0:p0',subType:'partialSubrogation',registrationDate:'2023-04-01',
      subrogatedAmount:'40000000',subrogatedDate:'2023-03-20',priorityAgreement:'no',derivativeSeizure:'no',
    }).claimedPrincipal='';
  } else if (number === 124) {
    data.applicantName = '캐피탈 저당';
    const ord = insert('캐피탈 저당', 'mortgage', 1300, {
      registrationDate: '2021-05-10', mortgageType: 'ordinary', registeredPrincipal: '10000000',
      interestRegistered: 'no', securedPrincipal: '13000000', contractInterest: '2000000',
      delayInterest: '0', penalty: '0', ownAuction: 'yes', extinguished: 'yes',
      statementFiled: 'yes', partialTransfer: 'no', jointMortgage: 'no',
      scope: 'interest', requestedPrincipal: '13000000',
    });
    ord.claimedInterest = '2000000';
    ord.claimedCosts = '0';
    ord.laterStatementDate = '2024-12-20';
    ord.laterStatementAmount = '15000000';
    ord.amountAsOf = '2025-06-10';
    ord.participationRoute = 'auction';
    ord.auctionApplicationDate = '2024-10-04';
    insert('국민건강보험공단', 'publicCharge', 800, {
      agency: '국민건강보험공단', legalBasis: '건강·연금보험료', hasPreference: 'yes',
      dueDate: '2024-06-10', chargePrincipal: '8000000', surcharge: '0',
      collectionRequestDate: '2024-12-20',
    });
    data.distributionNotes = '건강·요양보험 4,500,000원(2024.01.~2024.05.), 국민연금 3,500,000원(2024.01.~2024.05.)';
  } else if (number === 125) {
    data.auctionType = 'compulsory';
    data.applicantName = '신청채권자';
    data.debtorName = data.ownerName;
    const m = insert('신한은행', 'mortgage', 6500, {
      registrationDate: '2021-06-01', mortgageType: 'maximum', maximumAmount: '75000000',
      securedPrincipal: '65000000', contractInterest: '5000000', delayInterest: '0', penalty: '0',
      ownAuction: 'no', extinguished: 'yes', statementFiled: 'yes', partialTransfer: 'no', jointMortgage: 'no',
    });
    m.claimedInterest = '5000000';
    m.claimedCosts = '0';
    m.laterStatementDate = '2024-12-20';
    m.laterStatementAmount = '70000000';
    m.amountAsOf = '2025-06-10';
    m.participationRoute = 'registration';
    const g = insert('신청채권자', 'general', 1000, {
      titleType: '확정판결', titleObtainedDate: '2024-09-01', executoryCopy: 'yes',
      ordinaryRight: 'yes', principalOnly: 'no', limited: 'no',
    });
    g.claimedInterest = '0';
    g.claimedCosts = '0';
    g.participationRoute = 'auction';
    g.auctionApplicationDate = '2024-10-04';
    data.distributionNotes =
      '2025.05.20. 서민금융진흥원, 잉여금 채권가압류, 12,000,000원 통지 접수\n배당기일 지급 전 잉여금 공탁 여부를 확인하세요.';
  } else if (number === 126) {
    insert('파주시', 'localTax', 500, {
      taxItem: '재산세', propertyTax: 'yes', taxPrincipal: '5000000', surcharge: '0',
      collectionAmount: '5000000', statutoryDate: '2024-08-01', seizureKind: 'none',
      collectionRequestDate: '2024-12-20', taxpayer: data.ownerName, taxScope: 'current', securedTax: 'no',
    });
    bank('2021-05-01', 2000, 1500);
    data.surplusRecipients = [
      { id: 's1', name: '한정상속인 갑', shareNumerator: '3', shareDenominator: '5', role: '한정상속인(잉여금)' },
      { id: 's2', name: '한정상속인 을', shareNumerator: '2', shareDenominator: '5', role: '한정상속인(잉여금)' },
    ];
  } else if (number === 127) {
    const regs = [
      { id: 'p0-1', date: '2020-05-04', receipt: '101', principal: 9000, max: 10000, own: true },
      { id: 'p0-2', date: '2020-05-04', receipt: '102', principal: 8000, max: 9000, own: false },
      { id: 'p0-3', date: '2021-03-10', receipt: '', principal: 10000, max: 11000, own: false },
      { id: 'p0-4', date: '2022-06-15', receipt: '', principal: 5000, max: 6000, own: false },
    ];
    const claims = regs.map((r) => {
      const amount = String(r.principal * 10000);
      const claim = emptyAuctionClaimV2(r.id, 'mortgage');
      claim.claimedPrincipal = amount;
      claim.claimedInterest = '0';
      claim.claimedCosts = '0';
      claim.laterStatementDate = '2024-12-20';
      claim.laterStatementAmount = amount;
      claim.amountAsOf = '2025-06-10';
      claim.participationRoute = r.own ? 'auction' : 'registration';
      if (r.own) claim.auctionApplicationDate = '2024-10-04';
      const fields: Record<string, string> = {
        registrationDate: r.date,
        ...(r.receipt ? { registrationReceipt: r.receipt } : {}),
        mortgageType: 'maximum',
        maximumAmount: String(r.max * 10000),
        securedPrincipal: amount,
        contractInterest: '0',
        delayInterest: '0',
        penalty: '0',
        ownAuction: r.own ? 'yes' : 'no',
        extinguished: 'yes',
        statementFiled: 'yes',
        partialTransfer: 'no',
        jointMortgage: 'no',
        ...(r.own ? { scope: 'principal', requestedPrincipal: amount } : {}),
      };
      for (const [k, v] of Object.entries(fields)) claim.facts[k] = verified(v);
      return claim;
    });
    data.creditors.push({ id: 'p0', name: '신한은행', claims });
  } else {
    data.previousOwnerName = '전 소유자'; data.ownershipTransferDate = '2020-11-05';
    data.rules.previousAcquired = '2018-01-02';
    bank('2020-09-05',1000,900,300); tax(200,'2024-11-05','2020-12-05',false,true);
    const wage = insert('근로복지공단','wage',300,{ employerName:data.ownerName,employerProperty:'yes',workerProof:'yes',
      lastThreeMonths:'3000000',lastThreeYearsRetirement:'0',injuryCompensation:'0',otherWages:'0',delayDamages:'0',
      subrogatedAmount:'3000000',subrogatedBy:'근로복지공단',agencyProof:'yes',paymentDate:'2024-11-20' });
    wage.claimedInterest = '0';
    wage.claimedCosts = '0';
    wage.evidenceType = '체불 임금등·사업주 확인서';
    wage.evidenceDate = '2024-12-01';
    wage.evidenceSubmittedDate = '2024-12-05';
    wage.participationRoute = 'demand';
    wage.demandDate = '2024-12-05';
  }
  if (number === 121 || number === 122 || number === 123) {
    // Exercise assumption: the sole mortgagee filed for the outstanding principal.
    const applicant = data.creditors.find(c => c.claims[0].kind === 'mortgage')!;
    const mortgage = applicant.claims[0];
    data.applicantName = applicant.name;
    mortgage.participationRoute = 'auction';
    mortgage.auctionApplicationDate = '2024-10-04';
    mortgage.laterStatementAmount = mortgage.claimedPrincipal;
    Object.assign(mortgage.facts, {
      ownAuction: verified('yes'), scope: verified('principal'),
      requestedPrincipal: verified(mortgage.claimedPrincipal),
    });
  }
  return data;
}

function practicePropertyTaxPools(number: 128) {
  const data = emptyGuidedCase();
  const source = '법원표 사례 10 검산용 · 절차 일자·신청 범위 일부 가정';
  const ownerName = '현 소유자';
  const bank = '전주농업협동조합';
  const filed = '2026-03-01';
  const distributionDate = '2026-12-23';
  const amounts = [
    { sale: 125790000, interest: 152660, cost: 2503520, receipt: '11440' },
    { sale: 144210000, interest: 174595, cost: 2583111, receipt: '11441' },
    { sale: 83200000, interest: 77764, cost: 2503519, receipt: '11442' },
    { sale: 70020000, interest: 29736, cost: 2431164, receipt: '11444' },
  ];
  const total = (key: 'sale' | 'interest' | 'cost') => String(amounts.reduce((sum, item) => sum + item[key], 0));
  function facts(values: Record<string, string>): AuctionClaimV2['facts'] {
    return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value, status: 'verified', source }]));
  }
  const pools = amounts.map((item, index) => ({
    id: 'property-' + (index + 1), label: '목록 ' + (index + 1),
    salePrice: String(item.sale), otherProceeds: String(item.interest), enforcementCost: String(item.cost),
    ratio: '', recipient: ownerName, recipientRole: '소유자',
  }));
  const tax: AuctionClaimV2 = {
    ...emptyAuctionClaimV2('tax', 'localTax'),
    claimedPrincipal: '6576100',
    poolLinks: pools.map(pool => ({ poolId: pool.id })),
    poolTaxMode: 'ratio',
    facts: facts({
      taxItem: '재산세', propertyTax: 'yes', taxPrincipal: '6576100', surcharge: '0',
      taxpayer: ownerName, taxScope: 'current', securedTax: 'no', seizureKind: 'none',
      statutoryDate: '2025-08-01', collectionRequestDate: filed, collectionAmount: '6576100',
    }),
  };
  Object.assign(data, {
    editor: 'unified', rules: { ...newRules(), source, date: distributionDate, approval: '2026-04-01', sample: number },
    caseNumber: '사례 ' + lessonNumber(number) + ' · 2025타경616',
    court: '전주지방법원', auctionDivision: '경매1계',
    location: '전북특별자치도 전주시', buildingType: 'other', coOwned: 'no', ownerName,
    auctionType: 'security', applicantName: bank,
    firstRegistrationDate: '2026-01-10', demandDeadline: '2026-03-31', salePaymentDate: '2026-05-10', distributionDate,
    salePrice: total('sale'), otherProceeds: total('interest'), enforcementCost: total('cost'),
    fundDetails: ['0', '0', total('interest'), '0'],
    distributionNotes: '검산용 예시. 목록 3의 집행비용 2,503,519원은 확인값이며, 목록 1·2·4의 집행비용은 법원표에서 역산한 가정값입니다. 절차 일자와 경매신청 범위는 시험 입력입니다.',
    distributionPools: { mode: 'manual', pools },
  } satisfies Partial<typeof data>);
  data.creditors = [
    { id: 'tax-office', name: '전주시 덕진구', claims: [tax] },
    ...pools.map((pool, index) => {
      const ownAuction = index === 0;
      const claim: AuctionClaimV2 = {
        ...emptyAuctionClaimV2('mortgage-' + (index + 1), 'mortgage'),
        debtKey: '별도 계약 ' + (index + 1),
        claimedPrincipal: '180000000', claimedInterest: '33528375', claimedCosts: '0', amountAsOf: distributionDate,
        laterStatementAmount: '213528375', laterStatementDate: filed,
        participationRoute: ownAuction ? 'auction' : 'registration',
        auctionApplicationDate: ownAuction ? '2026-01-05' : '',
        poolLinks: [{ poolId: pool.id }],
        facts: facts({
          mortgageType: 'maximum', registrationDate: '2015-01-29', registrationReceipt: amounts[index].receipt,
          maximumAmount: '216000000', securedPrincipal: '180000000', contractInterest: '33528375',
          delayInterest: '0', penalty: '0', extinguished: 'yes', statementFiled: 'yes',
          ownAuction: ownAuction ? 'yes' : 'no', partialTransfer: 'no', jointMortgage: 'no',
          ...(ownAuction ? { scope: 'interest', requestedPrincipal: '180000000' } : {}),
        }),
      };
      return { id: pool.id, name: bank, claims: [claim] };
    }),
  ];
  return data;
}

function practiceAttachmentPool(number: 129) {
  const data = emptyGuidedCase();
  const source = '연습 사례 ' + lessonNumber(number) + ' · 연습용 가정 포함';
  const ownerName = '현 소유자';
  const distributionDate = '2026-12-23';
  function facts(values: Record<string, string>): AuctionClaimV2['facts'] {
    return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value, status: 'verified', source }]));
  }
  return {
    ...data,
    editor: 'unified',
    rules: { ...newRules(), source, date: distributionDate, approval: '2026-04-01', sample: number },
    caseNumber: '사례 ' + lessonNumber(number) + ' · 형식적 경매',
    court: '의정부지방법원 고양지원', auctionDivision: '경매1계',
    auctionType: 'formal', applicantName: '신청인 갑', location: '경기도 파주시', buildingType: 'other', coOwned: 'no', ownerName,
    firstRegistrationDate: '2026-01-10', demandDeadline: '2026-03-31', salePaymentDate: '2026-05-10', distributionDate,
    salePrice: '13246000', otherProceeds: '11506', enforcementCost: '1919578',
    fundDetails: ['0', '0', '11506', '0'],
    distributionNotes: '연습용 가정: 물건별 매각대금은 예시 입력이며, 매각대금이자·집행비용·당해세 전액을 목록 1에 배정했습니다. 물건별 배당표는 각 재원 안에서 순위를 따로 산정합니다.',
    distributionPools: { mode: 'manual', pools: [
      { id: 'listed', label: '목록 1', salePrice: '6478168', otherProceeds: '11506', enforcementCost: '1919578',
        ratio: '', recipient: ownerName, recipientRole: '소유자' },
      { id: 'remaining', label: '그 밖의 목록', salePrice: '6767832', otherProceeds: '0', enforcementCost: '0',
        ratio: '', recipient: '신청인 갑', recipientRole: '신청인' },
    ] },
    creditors: [
      { id: 'local-office', name: '파주시', claims: [{
        ...emptyAuctionClaimV2('tax', 'localTax'),
        claimedPrincipal: '20210',
        poolLinks: [{ poolId: 'listed' }],
        facts: facts({
          taxItem: '재산세', propertyTax: 'yes', taxpayer: ownerName, taxScope: 'current', securedTax: 'no',
          seizureKind: 'none', statutoryDate: '2025-08-01', taxPrincipal: '20210', surcharge: '0',
          collectionRequestDate: '2026-03-01', collectionAmount: '20210',
        }),
      }] },
      { id: 'attachment-holder', name: '저축은행', claims: [{
        ...emptyAuctionClaimV2('attachment', 'provisional'),
        claimedPrincipal: '27669386', claimedInterest: '0', claimedCosts: '0',
        attachmentCaseNumber: '고양지원 2025카단00001',
        poolLinks: [{ poolId: 'listed' }],
        facts: facts({
          registrationDate: '2025-12-01', faceAmount: '27669386', ordinaryRight: 'yes',
          underlyingRight: '대여금', convertedToExecution: 'no', reported: 'yes', paymentProof: 'no',
        }),
      }] },
    ],
  } satisfies typeof data;
}

function practiceGuarantorJointPools(number: 130) {
  const data = emptyGuidedCase();
  const source = '연습 사례 ' + lessonNumber(number) + ' · 연습용 가정 포함';
  const distributionDate = '2026-06-10';
  function facts(values: Record<string, string>): AuctionClaimV2['facts'] {
    return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value, status: 'verified', source }]));
  }
  return {
    ...data,
    editor: 'unified',
    rules: { ...newRules(), source, date: distributionDate, approval: '2026-04-20', sample: number },
    caseNumber: '사례 ' + lessonNumber(number) + ' · 물상보증인 공동저당',
    court: '수원지방법원', auctionDivision: '경매1계',
    auctionType: 'security', applicantName: '우리은행', location: '경기도 수원시', buildingType: 'other', coOwned: 'no',
    ownerName: '김철수', debtorName: '김철수',
    firstRegistrationDate: '2026-01-10', demandDeadline: '2026-03-31', salePaymentDate: '2026-05-10', distributionDate,
    salePrice: '200000000', otherProceeds: '0', enforcementCost: '0',
    distributionNotes: '채무자 김철수 소유 물건 1과 물상보증인 이영희 소유 물건 2의 일괄매각 공동저당 사례입니다. 대법원 93다25417 판례에 따라 채무자 소유 물건에서 먼저 충당하고 부족분만 물상보증인 소유 물건에서 배당합니다.',
    distributionPools: {
      mode: 'ratio',
      jointConfirmed: true,
      pools: [
        { id: 'p1', label: '물건 1', ratio: '100000000', salePrice: '', otherProceeds: '', enforcementCost: '',
          recipient: '김철수', recipientRole: '소유자', ownerType: 'debtor' },
        { id: 'p2', label: '물건 2', ratio: '100000000', salePrice: '', otherProceeds: '', enforcementCost: '',
          recipient: '이영희', recipientRole: '물상보증인', ownerType: 'guarantor' },
      ],
    },
    creditors: [
      { id: 'woori', name: '우리은행', claims: [{
        ...emptyAuctionClaimV2('m1', 'mortgage'),
        claimedPrincipal: '60000000', claimedInterest: '0', claimedCosts: '0',
        participationRoute: 'auction', auctionApplicationDate: '2026-01-05',
        laterStatementDate: '2026-03-20', laterStatementAmount: '60000000', amountAsOf: distributionDate,
        poolLinks: [
          { poolId: 'p1', registrationDate: '2022-03-10', registrationReceipt: '101' },
          { poolId: 'p2', registrationDate: '2022-03-10', registrationReceipt: '201' },
        ],
        facts: facts({
          registrationDate: '2022-03-10', mortgageType: 'maximum', maximumAmount: '72000000',
          securedPrincipal: '60000000', contractInterest: '0', delayInterest: '0', penalty: '0',
          scope: 'principal', requestedPrincipal: '60000000',
          jointMortgage: 'yes', ownAuction: 'yes', extinguished: 'yes', statementFiled: 'yes', partialTransfer: 'no',
        }),
      }] },
      { id: 'kb', name: '국민은행', claims: [{
        ...emptyAuctionClaimV2('m2', 'mortgage'),
        claimedPrincipal: '70000000', claimedInterest: '0', claimedCosts: '0',
        participationRoute: 'registration',
        laterStatementDate: '2026-03-20', laterStatementAmount: '70000000', amountAsOf: distributionDate,
        poolLinks: [
          { poolId: 'p1', registrationDate: '2023-05-15', registrationReceipt: '102' },
          { poolId: 'p2', registrationDate: '2023-05-15', registrationReceipt: '202' },
        ],
        facts: facts({
          registrationDate: '2023-05-15', mortgageType: 'maximum', maximumAmount: '84000000',
          securedPrincipal: '70000000', contractInterest: '0', delayInterest: '0', penalty: '0',
          jointMortgage: 'yes', ownAuction: 'no', extinguished: 'yes', statementFiled: 'yes', partialTransfer: 'no',
        }),
      }] },
    ],
  } satisfies typeof data;
}

function practiceMultiTaxSharedGeneralPools(number: 131) {
  const data = emptyGuidedCase();
  const source = '연습 사례 ' + lessonNumber(number) + ' · 연습용 가정 포함';
  const distributionDate = '2026-06-10';
  function facts(values: Record<string, string>): AuctionClaimV2['facts'] {
    return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { value, status: 'verified', source }]));
  }
  return {
    ...data,
    editor: 'unified',
    rules: { ...newRules(), source, date: distributionDate, approval: '2026-04-20', sample: number },
    caseNumber: '사례 ' + lessonNumber(number) + ' · 다물건 공통채권',
    court: '수원지방법원', auctionDivision: '경매1계',
    auctionType: 'compulsory', applicantName: '대한상사', location: '경기도 용인시', buildingType: 'other', coOwned: 'no',
    ownerName: '박민수', debtorName: '박민수',
    firstRegistrationDate: '2026-01-10', demandDeadline: '2026-03-31', salePaymentDate: '2026-05-10', distributionDate,
    salePrice: '100000000', otherProceeds: '0', enforcementCost: '0',
    distributionNotes: '일괄매각(감정가 6:4) 사건에서 복수 당해세 2건과 공통 일반채권(대한상사 2,900만 원)을 물건별 잔여 재원 비율로 안분하고, 물건 1 단독 후행 가압류(서울캐피탈·공탁)와의 안분 부족분을 물건 2 잉여금에서 재배분해 이중배당과 부당 잉여금을 방지합니다.',
    distributionPools: {
      mode: 'ratio',
      pools: [
        { id: 'p1', label: '물건 1', ratio: '60000000', salePrice: '', otherProceeds: '', enforcementCost: '',
          recipient: '박민수', recipientRole: '소유자', ownerType: 'debtor' },
        { id: 'p2', label: '물건 2', ratio: '40000000', salePrice: '', otherProceeds: '', enforcementCost: '',
          recipient: '박민수', recipientRole: '소유자', ownerType: 'debtor' },
      ],
    },
    creditors: [
      { id: 'yongin-city', name: '용인시', claims: [{
        ...emptyAuctionClaimV2('t1', 'localTax'),
        claimedPrincipal: '2000000',
        poolLinks: [{ poolId: 'p1' }, { poolId: 'p2' }],
        poolTaxMode: 'ratio',
        facts: facts({
          taxItem: '재산세', propertyTax: 'yes', taxpayer: '박민수', taxScope: 'current', securedTax: 'no',
          seizureKind: 'none', statutoryDate: '2025-07-01', taxPrincipal: '2000000', surcharge: '0',
          collectionRequestDate: '2026-03-10', collectionAmount: '2000000',
        }),
      }] },
      { id: 'yongin-tax', name: '용인세무서', claims: [{
        ...emptyAuctionClaimV2('t2', 'nationalTax'),
        claimedPrincipal: '3000000',
        poolLinks: [{ poolId: 'p1' }, { poolId: 'p2' }],
        poolTaxMode: 'ratio',
        facts: facts({
          taxItem: '종합부동산세', propertyTax: 'yes', taxpayer: '박민수', taxScope: 'current', securedTax: 'no',
          seizureKind: 'none', statutoryDate: '2025-12-01', taxPrincipal: '3000000', surcharge: '0',
          collectionRequestDate: '2026-03-10', collectionAmount: '3000000',
        }),
      }] },
      { id: 'shinhan', name: '신한은행', claims: [{
        ...emptyAuctionClaimV2('m1', 'mortgage'),
        claimedPrincipal: '37000000', claimedInterest: '0', claimedCosts: '0',
        participationRoute: 'registration',
        laterStatementDate: '2026-03-20', laterStatementAmount: '37000000', amountAsOf: distributionDate,
        poolLinks: [{ poolId: 'p1' }],
        facts: facts({
          registrationDate: '2023-03-01', mortgageType: 'maximum', maximumAmount: '45000000',
          securedPrincipal: '37000000', contractInterest: '0', delayInterest: '0', penalty: '0',
          ownAuction: 'no', extinguished: 'yes', statementFiled: 'yes', partialTransfer: 'no',
        }),
      }] },
      { id: 'seoul-cap', name: '서울캐피탈', claims: [{
        ...emptyAuctionClaimV2('g1', 'provisional'),
        claimedPrincipal: '20000000', claimedInterest: '0', claimedCosts: '0',
        participationRoute: 'registration',
        poolLinks: [{ poolId: 'p1', registrationDate: '2025-10-10' }],
        facts: facts({
          registrationDate: '2025-10-10',
          ordinaryRight: 'yes',
          underlyingRight: '대여금',
          convertedToExecution: 'no',
          faceAmount: '20000000',
          reported: 'yes',
          paymentProof: 'no',
        }),
      }] },
      { id: 'daehan', name: '대한상사', claims: [{
        ...emptyAuctionClaimV2('g2', 'general'),
        claimedPrincipal: '29000000', claimedInterest: '0', claimedCosts: '0',
        participationRoute: 'auction', auctionApplicationDate: '2026-01-05',
        poolLinks: [{ poolId: 'p1' }, { poolId: 'p2' }],
        facts: facts({
          titleType: '집행력 있는 정본', titleObtainedDate: '2025-09-01',
          executoryCopy: 'yes', ordinaryRight: 'yes', principalOnly: 'no', limited: 'no',
        }),
      }] },
    ],
  } satisfies typeof data;
}
