const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load-ts.cjs')();
const { practice } = load('src/lib/auction/examples.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { prepareSave } = load('src/lib/auction/storage.ts');
const { limits,region,classifyTax } = load('src/lib/auction/rules.ts');
const { validateAuctionCaseV2 } = load('src/lib/auction-distribution-v2.ts');
const v = value => ({value,status:'verified',source:'test'});
const sum = xs => xs.reduce((n,x)=>n+x,0n);
function run(data) {
  const result = reviewDistribution(data);
  assert.ok(result.draft,JSON.stringify([result.issues,result.reviews.flatMap(r=>r.issues)]));
  const {rows,distributed,payouts,remainder} = result.draft;
  assert.equal(sum(payouts.map(p=>p.amount)), distributed);
  assert.equal(distributed + remainder + result.cost, result.proceeds);
  assert.equal(sum(rows.map(r=>r.initial)), distributed);
  assert.equal(sum(rows.map(r=>r.afterAbsorption)), distributed);
  assert.ok(rows.every(p=> p.paid >= 0n && p.unpaid >= 0n && p.claim === p.unpaid + p.paid));
  return result.draft;
}
const cases = [
  [1,[3000000,70000000,5000000,2000000,20000000]],
  [2,[2000000,13000000,5000000,0]],
  [3,[25000000,5000000,13333333,6666667]],
  [4,[4000000,388000000,8000000,0]],
  [5,[500000,11500000,3000000]],
  [6,[3000000,11250000,750000]],
  ['6b',[2812500,6000000,6000000,187500]],
  [7,[9600000,1400000,1000000]],
];
for (const [n,expected] of cases) test('V3 practice '+n+' actual inputs, no sample flag or dependency on creditor order',()=>{
  const data = practice(n);
  delete data.rules.sample;
  data.caseNumber = '';
  const draft = run(data);
  assert.deepEqual(draft.rows.map(r=>r.paid),expected.map(BigInt));
  data.creditors.reverse();
  const sorted = d => d.payouts.sort((a,b)=>a.name.localeCompare(b.name));
  assert.deepEqual(sorted(run(data)),sorted(draft));
});
test('seizure moves only the shortfall, never the secured payment',()=>{
  const data=practice(2);
  const d=run(data);
  assert.deepEqual(d.rows.map(r=>r.initial),[3000000n,13000000n,4000000n,0n]);
  assert.deepEqual(d.movements.map(m=>[m.kind,m.amount]),[['압류선착',1000000n]]);
  data.creditors[2].claims[0].facts.seizureDate.value='2020-12-01';
  assert.equal(reviewDistribution(data).draft,undefined);
});
test('Ⅴ-4: relative small tenant threshold, three deductions then one substitution',()=>{
  const data=practice(4);
  const d=run(data);
  assert.deepEqual(d.rows.map(r=>r.initial),[8000000n,360000000n,32000000n,0n]);
  assert.deepEqual(d.movements.map(m=>m.amount),[4000000n,32000000n,8000000n,4000000n]);
  assert.equal(d.payouts.find(p=>p.name==='임차인 갑').amount,12000000n);
  assert.equal(d.payouts.find(p=>p.name==='고양세무서').amount,0n);
  data.creditors[0].claims[0].facts.statutoryDate.value='2023-08-05';
  assert.equal(run(data).movements.some(m=>m.kind==='대신 변제'),false);
});
test('local property tax substitution limited to unpaid housing deposit, commercial excluded',()=>{
  const data=practice(4);
  const tax=data.creditors[0].claims[0];
  tax.kind='localTax';tax.facts.taxItem.value='재산세';
  data.creditors.splice(1,1);
  data.salePrice='150000000';
  const d=run(data);
  assert.equal(d.movements[0].amount,2000000n);
  assert.equal(d.payouts.find(p=>p.name==='임차인 갑').amount,140000000n);
  data.buildingType='commercial';
  const c=data.creditors[1].claims[0];
  c.kind='commercialTenant';
  c.facts.businessApplicationDate=c.facts.moveInDate; delete c.facts.moveInDate;
  c.facts.monthlyRent=v('0');c.facts.fixedDateIssuer=v('고양세무서');
  assert.equal(run(data).movements.length,0);
});
test('title transfer: local tax cannot displace prior mortgage, national exception is capped',()=>{
  const data=practice(7);
  const tax=data.creditors[1].claims[0];
  tax.kind='localTax';tax.facts.taxItem.value='재산세';
  assert.deepEqual(run(data).rows.map(r=>r.paid),[10000000n,2000000n,0n]);
  data.creditors.pop();
  tax.kind='nationalTax';tax.facts.taxItem.value='소득세';tax.facts.propertyTax.value='no';
  data.rules.previousLimit='800000';data.salePrice='10000000';
  assert.deepEqual(run(data).rows.map(r=>r.paid),[800000n,9200000n,0n]);
  data.rules.previousAcquired='2020-10-01';
  assert.equal(run(data).rows[0].paid,10000000n);
});
test('wages split once, subrogated and direct payments reconcile, title needed for delay',()=>{
  const data=practice(7);
  data.creditors=[data.creditors[2]];
  const c=data.creditors[0].claims[0];
  c.claimedPrincipal='';data.creditors[0].name='근로자';
  c.facts.otherWages=v('1000000');c.facts.delayDamages=v('200000');c.facts.subrogatedAmount.value='1000000';
  assert.equal(reviewDistribution(data).draft,undefined);
  c.facts.delayTitle=v('yes');
  assert.deepEqual(run(data).payouts.map(p=>p.amount),[1000000n,3200000n]);
  c.facts.subrogatedAmount.value='4000000';
  assert.equal(reviewDistribution(data).draft,undefined);
});
test('deposit increases require their own evidence, date and amount; no double counting',()=>{
  const data=practice(4);data.creditors=[data.creditors[2]];
  const c=data.creditors[0].claims[0]; c.claimedPrincipal='';
  c.events.push({id:'e',kind:'depositIncrease',amount:'10000000',date:'2024-01-01',note:'증액',source:''});
  assert.equal(reviewDistribution(data).draft,undefined);
  c.events[0].source='계약서';
  assert.deepEqual(run(data).rows.map(r=>[r.date,r.paid]),[['2023-08-06',140000000n],['2024-01-01',10000000n]]);
});
test('multiple attachments: take junior share first, then use original claim weights',()=>{
  const d=run(practice('6b'));
  assert.match(d.movements[0].from,/현대카드/);
  assert.deepEqual(d.movements.map(m=>m.amount).sort(),[1500000n,562500n,937500n]);
});
test('region rules, dates, property tax classification and unsupported periods',()=>{
  assert.equal(region('경기도 고양시 덕양구'),'goyang');
  assert.equal(region('광주시'),'');
  assert.equal(limits('goyang','2020-10-05',true).threshold,100000000n);
  assert.equal(limits('goyang','2023-02-20',true).limit,43000000n);
  assert.equal(limits('goyang','2023-02-21',true).limit,48000000n);
  assert.equal(limits('seoul','2019-04-02',false).scope,900000000n);
  assert.equal(limits('seoul','2017-01-01',true),undefined);
  assert.equal(classifyTax('localTax','재산세'),'candidate');
  assert.equal(classifyTax('nationalTax','재산세'),'unknown');
});
test('a missing legal basis, conflicting priority or unsupported compound cycle blocks the draft',()=>{
  for (const mutate of [
    d=>{d.rules.source='';},
    d=>{d.rules.approval='';},
    d=>{d.creditors[0].claims[0].facts.taxItem.value='소득세';},
    d=>{d.creditors[1].claims[0].facts.registrationDate.value='2017-01-01';},
    d=>{const other=structuredClone(d.creditors[0]);other.id='extra';d.creditors.push(other);},
  ]) {
    const data=practice(4); mutate(data);assert.equal(reviewDistribution(data).draft,undefined);
  }
});
test('v3 preparation rejects malformed input and recomputes snapshots, including unfinished drafts',()=>{
  const input=practice(4);
  const stored=prepareSave({version:3,input,snapshot:{draft:{distributed:'1'}}});
  assert.equal(stored.snapshot.draft.distributed,'400000000');
  assert.ok(JSON.stringify(stored).includes('대신 변제'));
  input.rules.source='';
  assert.equal(prepareSave({version:3,input}).snapshot.draft,null);
  input.rules.sample='invalid';
  assert.equal(validateAuctionCaseV2(input),false);
  assert.equal(prepareSave({version:3,input}),undefined);
});

test('previous holder arrears use strict dates and exclude later items',()=>{
  const data=practice(7);
  data.creditors.pop();
  const tax=data.creditors[1].claims[0];
  tax.facts.taxItem=v('소득세');tax.facts.propertyTax=v('no');
  data.rules.arrears=['2020-09-04','2020-09-05','2020-09-06'].map(date=>({date,amount:'100000',source:'증빙'}));
  assert.equal(run(data).rows[0].claim,100000n);
  data.rules.arrears[1].source='';
  assert.equal(reviewDistribution(data).draft,undefined);
  data.rules.arrears[0].date='2020-02-31';
  assert.equal(validateAuctionCaseV2(data),false);
});

test('V3 POST and PATCH keep version scope, derive result, and validate facts',async()=>{
  const { NextRequest }=require('next/server');
  const calls=[];
  const use=require('./load-ts.cjs')({
    '@/lib/auth':{getUserIdFromRequest:async()=>42},
    '@/lib/db':{
      transaction:work=>work(async(sql,args)=>{
        if(sql.includes('FOR UPDATE'))return {rows:[{revision:String(load('src/lib/auction/standards.ts').baseline.revision)}]};
        calls.push({sql,args});return {rows:[],rowCount:1};
      }),
      query:async (sql,args)=>{calls.push({sql,args});return {rows:[{id:5}],rowCount:1};}},
  });
  const create=use('src/app/api/auction-distributions/route.ts').POST;
  const update=use('src/app/api/auction-distributions/[id]/route.ts').PATCH;
  const data={version:3,catalogRevision:load('src/lib/auction/standards.ts').baseline.revision,input:practice(7),snapshot:{draft:{distributed:'1'}}};
  const req=method=>new NextRequest('http://localhost/api/auction-distributions',{method,body:JSON.stringify(data)});
  assert.equal((await create(req('POST'))).status,200);
  assert.equal(JSON.parse(calls[0].args[4]).snapshot.draft.distributed,'12000000');
  assert.equal((await update(req('PATCH'),{params:Promise.resolve({id:'5'})})).status,200);
  assert.deepEqual(calls[1].args.slice(-3),['5',42,'3']);
  data.input.rules.date='bad';
  assert.equal((await create(req('POST'))).status,400);
  assert.equal(calls.length,2);
});
