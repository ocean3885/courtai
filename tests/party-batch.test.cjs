const test = require('node:test');
const assert = require('node:assert/strict');
const { pasteParties } = require('./load-ts.cjs')()('src/app/litigation-costs/partyBatch.ts');

function setup() {
  const parties = [{ id: 'a', group: '신청인', name: '' }, { id: 'b', group: '피신청인', name: '김나' },
    { id: 'c', group: '신청인', name: '' }];
  const stages = [{ level: '1심', members: {
    a: { number: '1', numberIsDefault: true, value: '12500' }, c: { number: '9', numberIsDefault: false },
  } }, { level: '항소심', members: { b: { number: '4' } } }];
  let next = 0;
  const paste = text => pasteParties(parties, stages, parties[0], text, () => 'new' + next++);
  return { parties, stages, paste };
}

test('엑셀 이름·번호 두 열은 같은 구분에만 적용하고 1심 소가와 상급심을 보존한다', () => {
  const { parties, stages, paste } = setup();
  const result = paste('가\t7\r\n나\t9\r\n다\t13\r\n');
  assert.deepEqual(result.parties.map(p => p.name), ['가', '김나', '나', '다']);
  assert.equal(result.stages[0].members.a.value, '12500');
  assert.equal(result.stages[0].members.a.number, '7');
  assert.equal(result.stages[0].members[result.last].number, '13');
  assert.equal(result.stages[1], stages[1]);
  assert.equal(parties[0].name, '');
});

test('번호 충돌, 잘못된 열, 기존 이름 충돌은 일괄 입력 전부 취소', () => {
  const { parties, stages, paste } = setup();
  for (const text of ['가\t2\n나\t5', '가\n나\t1\t2', '가\n나\t비고', '가\n\n나']) assert.ok(paste(text).error);
  parties[2].name = '기존';
  assert.ok(paste('가\n나').error);
  assert.equal(parties[0].name, '');
  assert.equal(stages[0].members.a.number, '1');
});

test('신청외 양측 구분과 1심 미포함 사건을 보존한다', () => {
  const parties = ['신청인측', '피신청인측'].map(side => ({ id: side, group: '신청외', side, name: '' }));
  const paste = text => pasteParties(parties, [], parties[0], text, () => 'new');
  assert.ok(paste('가\t1').error);
  const result = paste('가\n나');
  assert.equal(result.parties[1].name, '');
  assert.equal(result.parties[2].side, '신청인측');
  assert.deepEqual(result.stages, []);
});
