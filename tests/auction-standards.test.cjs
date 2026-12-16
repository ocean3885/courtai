const { test } = require('node:test');
const assert = require('node:assert/strict');
const loader = require('./load-ts.cjs');
const load = loader();
const { baseline, blankEntry, classifyTax, entryId, limits, region, revise, taxList } = load('src/lib/auction/standards.ts');
const { practice } = load('src/lib/auction/examples.ts');
const { reviewDistribution } = load('src/lib/auction/review.ts');
const { snapshot } = load('src/lib/auction/storage.ts');
const current = baseline.entries.find(e=>e.kind==='housing' && e.key==='2' && !e.until);
const change = (entry, patch, mode='amend') => ({
  revision:1, mode, target:entryId(entry), entry:{...entry,...patch}, reason:'시행일 검증',
});
function modified(command) {
  const {entries,delta}=revise(baseline,command);
  return {entries,delta,revision:2};
}
const capChange = change(current,{since:'2025-06-10',limit:'10000000'});

test('amendment splits at midnight, preserves the baseline and recalculates case payouts',()=>{
  const revised=modified(capChange);
  assert.equal(revised.delta.closed.until,'2025-06-09');
  assert.equal(current.until,'');
  assert.equal(limits('goyang','2025-06-09',true,revised).limit,48000000n);
  assert.equal(limits('goyang','2025-06-10',true,revised).limit,10000000n);
  const data=practice(3);
  const original=snapshot(data);
  const updated=snapshot(data,revised);
  assert.equal(updated.catalogRevision,2);
  assert.equal(updated.draft.rows[0].paid,'10000000');
  assert.equal(original.draft.rows[0].paid,'25000000');
  data.rules.date='2025-06-09';
  assert.deepEqual(snapshot(data,revised).draft,original.draft);
});

test('opposing security uses the schedule on acquisition even for a later case',()=>{
  const old=baseline.entries.find(e=>e.kind==='housing' && e.key==='2' && e.since==='2018-09-18');
  const revised=modified(change(old,{since:'2020-10-05',threshold:'140000000',limit:'48000000'}));
  const payout=c=>reviewDistribution(practice(4),c).draft.payouts.find(p=>p.name==='임차인 갑').amount;
  assert.equal(payout(baseline),12000000n);
  assert.equal(payout(revised),60000000n);
  assert.deepEqual(limits('goyang','2021-05-11',true,revised),limits('goyang','2021-05-11',true));
});

test('date-sensitive address overrides, separate commercial coverage and missing periods',()=>{
  const area=blankEntry('region');
  const changed=modified(change(area,{key:'경기도 고양시 덕양구',housing:'1',commercial:'4',since:'2024-02-29'},'add'));
  const address='경기도 고양시 덕양구 중앙로';
  assert.equal(region(address,'2024-02-28',changed),'goyang');
  const zone=region(address,'2024-02-29',changed);
  assert.equal(zone,'경기도 고양시 덕양구');
  assert.equal(limits(zone,'2024-02-29',true,changed).threshold,165000000n);
  assert.equal(limits(zone,'2024-02-29',false,changed).scope,540000000n);
  const shop=baseline.entries.find(e=>e.kind==='commercial' && e.key==='2');
  const adjusted=modified(change(shop,{since:'2026-01-01',scope:'610000000'}));
  assert.equal(limits('goyang','2026-01-01',false,adjusted).scope,610000000n);
  const expired=modified(change(current,{until:'2025-06-09'},'edit'));
  assert.equal(reviewDistribution(practice(3),expired).draft,undefined);
});

test('candidate dates, tax type and actual property confirmation remain distinct',()=>{
  const revised=modified(change(blankEntry('nationalTax'),{
    key:'검증용세',since:'2025-06-10',classification:'candidate',
  },'add'));
  assert.equal(classifyTax('nationalTax','검증용세','2025-06-09',revised),'unknown');
  assert.equal(classifyTax('nationalTax','검증용세','2025-06-10',revised),'candidate');
  assert.ok(!taxList(revised,'localTax','2025-06-10').includes('검증용세'));
  const data=practice(4);
  const facts=data.creditors[0].claims[0].facts;
  facts.taxItem.value='검증용세';
  const review=reviewDistribution(data,revised);
  assert.equal(review.draft,undefined);
  assert.match(review.issues.join(' '),/대신 변제/);
  facts.propertyTax.status='unknown';
  assert.equal(reviewDistribution(data,revised).draft,undefined);
  facts.propertyTax={value:'no',status:'verified',source:'test'};
  assert.ok(reviewDistribution(data,revised).draft);
});

test('publishing rejects conflicting intervals, invalid dates, amounts and stale editors',()=>{
  for (const command of [
    {...capChange,mode:'add'}, {...capChange,reason:' '},
    ...[{since:'2025-02-29'},{since:'2023-02-21'},{until:'2024-10-01'},{limit:'-1'},
      {limit:'150000000'},{threshold:'0'},{law:''}].map(p=>change(current,{...capChange.entry,...p})),
    change(blankEntry('region'),{key:'서울시 강동구',since:'2026-01-01',housing:'99',commercial:'1'},'add'),
  ]) assert.throws(()=>revise(baseline,command),err=>err.status===400);
  assert.throws(()=>revise(modified(capChange),capChange),err=>err.status===409);
});

test('admin endpoints reject guests, non-admins and cross-site writes',async()=>{
  let user=null;
  const api=loader({'@/lib/auth':{getUserFromRequest:async()=>user},'@/lib/auction/standards-db':{}})('src/app/api/admin/auction-standards/route.ts');
  const req=new Request('http://localhost/',{headers:{'sec-fetch-site':'cross-site','content-type':'application/json'}});
  for(const method of [api.GET,api.POST]) {
    user=null;
    assert.equal((await method(req)).status,401);
    user={role:'USER'};
    assert.equal((await method(req)).status,403);
  }
  user={role:'ADMIN'};
  assert.equal((await api.POST(req)).status,400);
});

test('server rejects stale saves and overwrites, then recomputes the new copy',async()=>{
  const catalog=modified(capChange);
  let saved;
  const run=async(sql,args)=>{
    if(sql.includes('FOR UPDATE'))return {rows:[{revision:'1'}]};
    saved=JSON.parse(args[4]);
    return {rows:[{id:2}]};
  };
  const {saveDistribution}=loader({'@/lib/db':{},'./standards-db':{withCatalog:f=>f(run,catalog)}})('src/lib/auction/save.ts');
  const body={version:3,input:practice(3),catalogRevision:1,snapshot:{draft:'ignored'}};
  assert.equal((await saveDistribution(body,1)).status,409);
  body.catalogRevision=2;
  assert.equal((await saveDistribution(body,1,'1')).status,409);
  assert.equal(saved,undefined);
  assert.equal((await saveDistribution(body,1)).status,200);
  assert.deepEqual(saved.snapshot,snapshot(body.input,catalog));
});
