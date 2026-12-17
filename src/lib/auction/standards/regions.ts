import { blankEntry, type Entry } from './model';
export const zones = [
  ['', '주소에서 분류'],
  ['seoul', '서울'],
  ['dense', '과밀억제권역 (서울 제외)'],
  ['busan', '부산 (군 제외)'],
  ['metro', '기타 광역시 (군·과밀 제외)'],
  ['goyang', '고양'],
  ['sejong', '세종'],
  ['yongin', '용인'],
  ['gimpo', '김포'],
  ['hwaseong', '화성'],
  ['ansan', '안산'],
  ['gwangju', '경기 광주'],
  ['paju', '파주'],
  ['icheon', '이천'],
  ['pyeongtaek', '평택'],
  ['other', '그 밖의 지역'],
];

// 주택, 상가, 2021년 5월 11일 이전 주택 지역 번호
export function regionEntries() {
  const entries: Entry[] = [];
  const classes: Record<string, string[]> = {
    seoul: ['1', '1'],
    dense: ['2', '2'],
    busan: ['3', '2'],
    metro: ['3', '3'],
    goyang: ['2', '2'],
    sejong: ['2', '4'],
    yongin: ['2', '3'],
    gimpo: ['2', '3', '3'],
    hwaseong: ['2', '4', '3'],
    ansan: ['3', '3'],
    gwangju: ['3', '3'],
    paju: ['3', '4', '4'],
    icheon: ['3', '5', '4'],
    pyeongtaek: ['3', '5', '4'],
    other: ['4', '5'],
  };
  for (const [key, [housing, commercial, old]] of Object.entries(classes)) {
    if (old)
      entries.push({ ...blankEntry('region'), key, housing: old, commercial, since: '2018-09-18', until: '2021-05-10' });
    entries.push({ ...blankEntry('region'), key, housing, commercial, since: old ? '2021-05-11' : '2018-09-18' });
  }
  return entries;
}
