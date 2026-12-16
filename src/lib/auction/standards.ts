// Data only. Priority, substitution and apportionment remain in the calculator.
export const categories = {
  housing:'주택 보호 기준', commercial:'상가 보호 기준', region:'지역 분류',
  nationalTax:'국세', localTax:'지방세',
};
export type Category = keyof typeof categories;
export type TaxKind = 'nationalTax'|'localTax';
export type Entry = {
  kind: Category; key: string; since: string; until: string; law: string;
  threshold: string; limit: string; scope: string; housing: string; commercial: string;
  classification: 'candidate'|'ordinary';
};
export type Catalog = { revision:number; entries: Entry[] };
export type Change = { legacySource?:string; revision:number; mode:'add'|'amend'|'edit'; target:string; entry:Entry; reason:string };
export type Delta = { before:Entry|null; after:Entry; closed:Entry|null };
export type History = { revision:number; delta:Delta|null; reason:string; actor_name:string; recorded_at:string };
export const zones = [
  ['','주소에서 분류'], ['seoul','서울'], ['dense','과밀억제권역 (서울 제외)'], ['busan','부산 (군 제외)'],
  ['metro','기타 광역시 (군·과밀 제외)'], ['goyang','고양'], ['sejong','세종'], ['yongin','용인'],
  ['gimpo','김포'], ['hwaseong','화성'], ['ansan','안산'], ['gwangju','경기 광주'],
  ['paju','파주'], ['icheon','이천'], ['pyeongtaek','평택'], ['other','그 밖의 지역'],
];
export const laws = {
  housing:'주택임대차보호법 시행령 제10조·제11조',
  commercial:'상가건물 임대차보호법 시행령 제2조·제6조·제7조',
  region:'주택·상가건물 임대차보호법 시행령 지역 구분',
  nationalTax:'국세기본법 제35조', localTax:'지방세기본법 제71조',
};
export const firstDate = '0001-01-01'; // Baseline with no recorded commencement date
export function blankEntry(kind:Category):Entry {
  return {kind,key:'',since:'',until:'',law:laws[kind],threshold:'',limit:'',scope:'',
    housing:'',commercial:'',classification:'ordinary'};
}
export const entryId = (e:Entry) => JSON.stringify([e.kind,e.key,e.since]);
export function keyLabel(e:Entry) {
  if (e.kind==='region') return zones.find(([id])=>id===e.key)?.[1] || e.key;
  return ['housing','commercial'].includes(e.kind) ? '제'+e.key+'지역' : e.key;
}
export const active = (e:Entry,date:string) => !!date && e.since<=date && (!e.until || date<=e.until);
export function previousDay(date:string) {
  const d=new Date(date+'T00:00:00Z');
  d.setUTCDate(d.getUTCDate()-1);
  return d.toISOString().slice(0,10);
}
export function validDate(s:string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || s<firstDate) return false;
  const d = new Date(s+'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().startsWith(s+'T');
}

function seed():Catalog {
  const entries:Entry[]=[];
  const won = (n:number) => String(n * 10000);
  function bands(kind:'housing'|'commercial',since:string,until:string,rows:number[][]) {
    rows.forEach(([a,b,c],i)=>entries.push({...blankEntry(kind),key:String(i+1),since,until,
      threshold:won(a),limit:won(b),scope:c?won(c):''}));
  }
  bands('housing','2018-09-18','2021-05-10',[[11000,3700],[10000,3400],[6000,2000],[5000,1700]]);
  bands('housing','2021-05-11','2023-02-20',[[15000,5000],[13000,4300],[7000,2300],[6000,2000]]);
  bands('housing','2023-02-21','',[[16500,5500],[14500,4800],[8500,2800],[7500,2500]]);
  bands('commercial','2019-04-02','',[[6500,2200,90000],[5500,1900,69000],[3800,1300,54000],[3000,1000,54000],[3000,1000,37000]]);
  const classes: Record<string,string[]> = {
    seoul:['1','1'],dense:['2','2'],busan:['3','2'],metro:['3','3'],goyang:['2','2'],
    sejong:['2','4'],yongin:['2','3'],gimpo:['2','3','3'],hwaseong:['2','4','3'],
    ansan:['3','3'],gwangju:['3','3'],paju:['3','4','4'],icheon:['3','5','4'],pyeongtaek:['3','5','4'],other:['4','5'],
  };
  for (const [key,[housing,commercial,old]] of Object.entries(classes)) {
    if (old) entries.push({...blankEntry('region'),key,housing:old,commercial,since:'2018-09-18',until:'2021-05-10'});
    entries.push({...blankEntry('region'),key,housing,commercial,since:old?'2021-05-11':'2018-09-18'});
  }
  function taxes(kind:TaxKind,candidates:string[],ordinary:string[]) {
    for (const key of [...candidates,...ordinary]) entries.push({...blankEntry(kind),key,since:firstDate,
      classification:candidates.includes(key)?'candidate':'ordinary'});
  }
  taxes('nationalTax',['상속세','증여세','종합부동산세'],['소득세','법인세','부가가치세','일반 국세']);
  taxes('localTax',['재산세','지역자원시설세(소방분)','지방교육세(재산세분)'],['취득세','지방소득세','주민세','일반 지방세']);
  return {revision:1,entries};
}
export const baseline = seed();
export const catalogLabel = (catalog:Catalog) => '경매배당 기준표 v'+catalog.revision;

export function region(address:string, date='9999-12-31', catalog:Catalog=baseline) {
  const s = address.trim().replace(/\s+/g,' ');
  const match = catalog.entries.filter(e=>e.kind==='region' && !zones.some(([key])=>key===e.key)
    && active(e,date) && (s===e.key || s.startsWith(e.key+' '))).sort((a,b)=>b.key.length-a.key.length)[0];
  if (match) return match.key;
  if (/^서울(특별시|시|\s|$)/.test(s)) return 'seoul';
  if (/^부산(광역시|시|\s|$)/.test(s) && !s.includes('기장군')) return 'busan';
  if (/^광주광역시/.test(s)) return 'metro';
  if (/^(울산|대구|대전)광역시/.test(s) && !/군(\s|$)/.test(s)) return 'metro';
  if (/^세종/.test(s)) return 'sejong';
  const city = s.replace(/^(경기도|경기)\s+/,'');
  if (/^(수원|성남|의정부|안양|부천|광명|과천|구리|하남|군포|의왕)시/.test(city)) return 'dense';
  if (/^광주시/.test(city) && city === s) return '';
  return zones.slice(5,-1).find(([,label]) => city.startsWith(label.replace('경기 ','') + '시'))?.[0] || '';
}

export function limits(zone:string, date:string, house:boolean, catalog:Catalog=baseline) {
  if (!zone || !date) return;
  const kind = house ? 'housing' : 'commercial';
  const area = catalog.entries.find(e=>e.kind==='region' && e.key===zone && active(e,date));
  const row = catalog.entries.find(e=>e.kind===kind && e.key===area?.[kind] && active(e,date));
  if (!row || !area) return;
  return {since:row.since, threshold:BigInt(row.threshold),limit:BigInt(row.limit),scope:BigInt(row.scope || 0),
    band:row.key,law:row.law,zone:keyLabel(area),areaSince:area.since};
}
export function taxList(catalog:Catalog, kind:TaxKind, date:string) {
  return catalog.entries.filter(e=>e.kind===kind && active(e,date)).map(e=>e.key);
}
export function taxEntry(kind:TaxKind,item:string,date:string,catalog:Catalog) {
  const key=kind==='nationalTax' && item.trim()==='종부세' ? '종합부동산세' : item.trim();
  return catalog.entries.find(e=>e.kind===kind && e.key===key && active(e,date));
}
export function classifyTax(kind:TaxKind,item:string,date='9999-12-31',catalog:Catalog=baseline) {
  return taxEntry(kind,item,date,catalog)?.classification || 'unknown';
}

export class StandardError extends Error {
  constructor(message:string,readonly status=400) { super(message); }
}
function checkEntry(raw:unknown):Entry {
  if (!raw || typeof raw!=='object' || Array.isArray(raw)) throw new StandardError('기준값을 입력하세요.');
  const source = raw as Record<string,unknown>;
  if (typeof source.kind!=='string' || !Object.hasOwn(categories,source.kind)) throw new StandardError('잘못된 기준 종류입니다.');
  const entry = blankEntry(source.kind as Category);
  for (const key of Object.keys(entry)) {
    const s = source[key];
    if (typeof s !== 'string' || s.length>300 || /[\u0000-\u001f]/.test(s)) throw new StandardError('입력 형식과 길이를 확인하세요.');
    Object.assign(entry,{[key]:s.trim()});
  }
  const e = entry;
  e.key=e.key.replace(/\s+/g,' ');
  if (!e.key || e.key.length>80 || !e.law) throw new StandardError('대상과 근거 법령을 입력하세요.');
  if (!validDate(e.since) || (e.until && (!validDate(e.until) || e.until<e.since))) throw new StandardError('시행일과 종료일을 확인하세요.');
  if (!['candidate','ordinary'].includes(e.classification)) throw new StandardError('당해세 분류를 확인하세요.');
  if (e.kind==='housing' || e.kind==='commercial') {
    const shop=e.kind==='commercial';
    const amounts=shop?[e.threshold,e.limit,e.scope]:[e.threshold,e.limit];
    if (!/^[1-9]\d?$/.test(e.key) || amounts.some(s=>! /^[1-9]\d{0,14}$/.test(s))) throw new StandardError('지역 번호는 1~99, 금액은 15자리 이내의 양의 정수로 입력하세요.');
    if (BigInt(e.limit)>BigInt(e.threshold) || (shop && BigInt(e.threshold)>BigInt(e.scope))) throw new StandardError('최우선변제액은 소액 상한 이내, 소액 상한은 상가 적용 상한 이내여야 합니다.');
    if (!shop) e.scope='';
  } else if (e.kind==='region') {
    if (![e.housing,e.commercial].every(s=>/^[1-9]\d?$/.test(s))) throw new StandardError('주택과 상가의 지역 번호를 지정하세요.');
    if (!zones.some(([id])=>id===e.key) && !/[가-힣]/.test(e.key)) throw new StandardError('새 지역은 한글 주소로 입력하세요.');
  } else if (e.kind==='nationalTax' && e.key==='종부세') e.key='종합부동산세';
  return e;
}

// Copying a schedule cuts only that interval. Ordinary inserts and corrections
// cannot truncate any other interval, even through a stale admin tab.
export function revise(catalog:Catalog, change:Change) {
  if (!change || !['edit','add','amend'].includes(change.mode) || typeof change.reason!=='string'
      || !change.reason.trim() || change.reason.length>500 || change.reason.includes('\0')) throw new StandardError('변경 사유를 500자 이내로 입력하세요.');
  if (catalog.revision!==change.revision) throw new StandardError('다른 관리자가 먼저 변경했습니다. 새로고침 후 다시 시도하세요.',409);
  const entry = checkEntry(change.entry);
  const previous = change.mode==='add' ? null : catalog.entries.find(e=>entryId(e)===change.target) || null;
  if (change.mode!=='add' && (!previous || previous.kind!==entry.kind || previous.key!==entry.key)) throw new StandardError('변경 대상을 다시 선택하세요.');
  if (entry.since===firstDate && previous?.since!==firstDate) throw new StandardError('실제 시행일을 지정하세요.');
  let closed:Entry|null=null;
  if (previous && change.mode==='amend') {
    if (entry.since<=previous.since || (previous.until && entry.since>previous.until)) throw new StandardError('원본 적용 기간 안에서 더 늦은 시행일을 지정하세요.');
    closed={...previous,until:previousDay(entry.since)};
  }
  const entries=catalog.entries.filter(e=>e!==previous);
  if (closed) entries.push(closed);
  if (entries.some(e=>e.kind===entry.kind && e.key===entry.key && (!entry.until || e.since<=entry.until) && (!e.until || entry.since<=e.until)))
    throw new StandardError('같은 기준의 적용 기간이 겹칩니다. 시행일을 확인하거나 기존 기준을 복사하세요.');
  if (entry.kind==='region' && (['housing','commercial'] as const).some(k=>!entries.some(e=>e.kind===k && e.key===entry[k])))
    throw new StandardError('존재하는 주택·상가 지역 번호를 선택하세요.');
  entries.push(entry);
  return {entries,delta:{before:previous,after:entry,closed}};
}
