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
  revision:baseline.revision, mode, target:entryId(entry), entry:{...entry,...patch}, reason:'시행일 검증',
});
function modified(command) {
  const {entries,delta}=revise(baseline,command);
  return {entries,delta,revision:baseline.revision+1};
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
  assert.equal(updated.catalogRevision,revised.revision);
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
  const api=loader({'@/lib/auth':{getUserFromRequest:async()=>user}})('src/app/api/admin/auction-standards/route.ts');
  const req=new Request('http://localhost/',{headers:{'sec-fetch-site':'cross-site','content-type':'application/json'}});
  for(const method of [api.GET,api.POST]) {
    user=null;
    assert.equal((await method(req)).status,401);
    user={role:'USER'};
    assert.equal((await method(req)).status,403);
  }
  user={role:'ADMIN'};
  assert.equal((await api.POST(req)).status,405);
  assert.equal((await api.POST(new Request('http://localhost/',{method:'POST'}))).status,405);
  assert.deepEqual(await (await api.GET(req)).json(),{catalog:baseline,readOnly:true});
  assert.deepEqual(await load('src/app/api/auction-standards/route.ts').GET().json(),baseline);
});

test('server rejects stale saves and overwrites, then recomputes the new copy',async()=>{
  const catalog=baseline;
  let saved;
  const run=async(sql,args)=>{
    if(sql.includes('FOR UPDATE'))return {rows:[{revision:'1'}]};
    saved=JSON.parse(args[4]);
    return {rows:[{id:2}]};
  };
  const {saveDistribution}=loader({'@/lib/db':{query:run,transaction:f=>f(run)}})('src/lib/auction/save.ts');
  const body={version:3,input:practice(3),catalogRevision:1,snapshot:{draft:'ignored'}};
  assert.equal((await saveDistribution(body,1)).status,409);
  body.catalogRevision=catalog.revision;
  assert.equal((await saveDistribution(body,1,'1')).status,409);
  assert.equal(saved,undefined);
  assert.equal((await saveDistribution(body,1)).status,200);
  assert.deepEqual(saved.snapshot,snapshot(body.input,catalog));
});

test('코드 기준표에서 기간이 중복되지 않고 각 지역의 개정일 전후에 적용표가 하나씩 존재한다', () => {
  const { active, zones, previousDay } = load('src/lib/auction/standards.ts');
  const dates = new Set();
  for (const row of baseline.entries) {
    const matches = baseline.entries.filter(e => e.kind === row.kind && e.key === row.key && active(e, row.since));
    assert.deepEqual(matches, [row]);
    if (['housing','commercial','region'].includes(row.kind)) {
      dates.add(row.since);
      dates.add(previousDay(row.since));
    }
  }
  for (const [zone] of zones.slice(1)) {
    for (const date of dates) {
      assert.equal(!!limits(zone,date,true),date >= '2018-09-18',zone + date);
      assert.equal(!!limits(zone,date,false),date >= '2019-04-02',zone + date);
    }
  }
  assert.equal(limits('gimpo','2021-05-10',true).limit,20000000n);
  assert.equal(limits('gimpo','2021-05-11',true).limit,43000000n);
  assert.equal(limits('seoul','2023-02-20',true).limit,50000000n);
  assert.equal(limits('seoul','2023-02-21',true).limit,55000000n);
});

test('시행일 미확인 세목은 제외하고 지방세의 세부 항목만 당해세 후보로 분류한다', () => {
  const { taxGroups } = load('src/lib/auction/standards/tax.ts');
  for (const [kind, group] of Object.entries(taxGroups)) {
    for (const item of group.pending) assert.equal(classifyTax(kind,item),'unknown');
  }
  for (const item of ['지역자원시설세','지방교육세']) assert.equal(classifyTax('localTax',item),'unknown');
  for (const item of ['지역자원시설세(소방분)','지방교육세(재산세분)']) assert.equal(classifyTax('localTax',item),'candidate');
});

test('관리자 조회 화면과 입력 화면은 DB 조회 없이 같은 배당 기준을 사용한다', () => {
  const React = require('react');
  const render = require('react-dom/server').renderToStaticMarkup;
  const ui = loader({'@/lib/db':{}, './workspace.css':{}});
  const Admin = ui('src/app/admin/auction-standards/Standards.tsx').default;
  const { useCaseReview } = ui('src/app/auction-distribution/CaseBasis.tsx');
  const admin = render(React.createElement(Admin));
  assert.match(admin, /조회 전용/);
  assert.doesNotMatch(admin, /<input|<button|0001-01-01/);
  const data = practice(3);
  function Check() {
    const review = useCaseReview(data);
    assert.deepEqual(review.catalog,baseline);
    assert.deepEqual(review.result.draft,reviewDistribution(review.prepared,baseline).draft);
    assert.ok(review.result.draft);
    return null;
  }
  render(React.createElement(Check));
});
