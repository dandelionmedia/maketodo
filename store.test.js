// 실행: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { createStore, KEY, BACKUP_KEY, daysInMonth, addMonths } = require('./store.js');

function memory(initial) {
  const m = new Map(initial);
  return {
    failOn: null, // 이 키에 저장하면 실패한다. '*'는 모든 키
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem(k, v) {
      if (this.failOn === '*' || this.failOn === k) throw new Error('quota');
      m.set(k, v);
    },
  };
}
function setup(date = '2026-12-26', disk = memory()) {
  const clock = { date };
  return { disk, clock, s: createStore(disk, { today: () => clock.date }) };
}
const code = (c) => (e) => e.code === c;
const titles = (s, month) => s.itemsOf(month).map((i) => i.title);
const checkAll = (s, id, days) => days.forEach((d) => s.setChecked(id, d, true));
const saved = (...items) => JSON.stringify({ items });

test('달의 일수와 연도를 넘는 달 이동', () => {
  assert.equal(daysInMonth('2026-02'), 28);
  assert.equal(daysInMonth('2028-02'), 29);
  assert.equal(daysInMonth('2026-11'), 30);
  assert.equal(daysInMonth('2026-12'), 31);
  assert.equal(addMonths('2027-01', -1), '2026-12');
  assert.equal(addMonths('2026-12', 1), '2027-01');
});

test('제목: 공백을 정리하고, 빈 제목과 같은 달의 중복을 거부한다', () => {
  const { s } = setup();
  const a = s.addItem('2026-12', '  운동 ');
  assert.equal(a.title, '운동');
  assert.throws(() => s.addItem('2026-12', '   '), code('title'));
  assert.throws(() => s.addItem('2026-12', '운동'), code('duplicate'));
  const b = s.addItem('2026-12', '독서');
  assert.throws(() => s.renameItem(b.id, '운동'), code('duplicate'));
  assert.throws(() => s.renameItem(b.id, ''), code('title'));
  s.renameItem(a.id, '운동'); // 자기 이름은 그대로 저장할 수 있다
  s.addItem('2027-01', '운동'); // 다른 달은 같은 이름 가능
  assert.deepEqual(titles(s, '2026-12'), ['운동', '독서']);
});

test('체크와 해제: 같은 값을 다시 저장해도 뒤집히지 않고, 다시 열어도 남는다', () => {
  const { s, disk } = setup();
  const { id } = s.addItem('2026-12', '운동');
  checkAll(s, id, [26, 3, 3]);
  assert.deepEqual(s.itemsOf('2026-12')[0].days, [3, 26]);
  s.setChecked(id, 26, false);
  s.setChecked(id, 26, false);
  assert.deepEqual(setup('2026-12-26', disk).s.itemsOf('2026-12')[0].days, [3]);
});

test('미래 날짜와 없는 날짜는 거부한다', () => {
  const { s, clock } = setup();
  const { id } = s.addItem('2026-12', '운동');
  assert.throws(() => s.setChecked(id, 27, true), code('future'));
  clock.date = '2026-12-27';
  s.setChecked(id, 27, true);
  const nov = s.addItem('2026-11', '운동');
  s.setChecked(nov.id, 30, true);
  for (const day of [31, 0, 1.5]) assert.throws(() => s.setChecked(nov.id, day, true), code('day'));
  const jan = s.addItem('2027-01', '운동');
  assert.throws(() => s.setChecked(jan.id, 1, true), code('future'));
});

test('달성률은 달 전체 일수로 나누어 반올림한다', () => {
  const { s } = setup();
  const item = s.addItem('2026-12', '운동');
  const now = () => s.summary(s.itemsOf('2026-12')[0]);
  assert.deepEqual([now().done, now().total, now().percent], [0, 31, 0]);
  checkAll(s, item.id, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual([now().done, now().total, now().percent], [12, 31, 39]);
});

test('이번 달 연속: 오늘 체크, 오늘 미체크, 중간 끊김', () => {
  const { s } = setup();
  const { id } = s.addItem('2026-12', '운동');
  const streak = () => s.summary(s.itemsOf('2026-12')[0]).streak;
  assert.deepEqual(streak(), { kind: 'current', days: 0 });
  checkAll(s, id, [20, 21, 24, 25]);
  assert.equal(streak().days, 2); // 오늘은 아직 비어 있음
  s.setChecked(id, 26, true);
  assert.equal(streak().days, 3);
  s.setChecked(id, 25, false);
  assert.equal(streak().days, 1);
  s.setChecked(id, 26, false);
  assert.equal(streak().days, 0);
});

test('1일의 연속은 앞 달에서 이어지지 않는다', () => {
  const { s } = setup('2027-01-01');
  const dec = s.addItem('2026-12', '운동');
  checkAll(s, dec.id, [30, 31]);
  const jan = s.addItem('2027-01', '운동');
  const streak = () => s.summary(s.itemsOf('2027-01')[0]).streak.days;
  assert.equal(streak(), 0);
  s.setChecked(jan.id, 1, true);
  assert.equal(streak(), 1);
});

test('지난 달은 최장 연속, 미래 달은 연속 없음', () => {
  const { s } = setup();
  const nov = s.addItem('2026-11', '운동');
  checkAll(s, nov.id, [1, 2, 10, 11, 12, 30]);
  assert.deepEqual(s.summary(s.itemsOf('2026-11')[0]).streak, { kind: 'longest', days: 3 });
  assert.equal(s.summary(s.addItem('2027-01', '운동')).streak, null);
});

test('이번 달 수정과 삭제는 지난달 기록을 바꾸지 않는다', () => {
  const { s } = setup();
  const nov = s.addItem('2026-11', '운동');
  s.setChecked(nov.id, 5, true);
  s.importPrevious('2026-12');
  const before = JSON.stringify(s.itemsOf('2026-11'));
  const dec = s.itemsOf('2026-12')[0];
  s.renameItem(dec.id, '달리기');
  assert.equal(JSON.stringify(s.itemsOf('2026-11')), before);
  s.deleteItem(dec.id);
  assert.equal(JSON.stringify(s.itemsOf('2026-11')), before);
  assert.throws(() => s.deleteItem(dec.id), code('missing'));
});

test('가져오기: 1월은 전년 12월 제목만 복사하고 중복은 건너뛴다', () => {
  const { s } = setup();
  const a = s.addItem('2026-12', '운동');
  s.addItem('2026-12', '독서');
  s.setChecked(a.id, 1, true);
  s.addItem('2027-01', '독서');
  assert.equal(s.importPrevious('2027-01'), 1);
  assert.equal(s.importPrevious('2027-01'), 0);
  assert.deepEqual(titles(s, '2027-01'), ['독서', '운동']);
  assert.ok(s.itemsOf('2027-01').every((i) => i.days.length === 0));
});

test('저장에 실패하면 오류를 내고 상태는 그대로다', () => {
  const { s, disk } = setup();
  const { id } = s.addItem('2026-12', '운동');
  disk.failOn = '*';
  assert.throws(() => s.setChecked(id, 26, true), code('save'));
  assert.throws(() => s.addItem('2026-12', '독서'), code('save'));
  assert.deepEqual(titles(s, '2026-12'), ['운동']);
  assert.deepEqual(s.itemsOf('2026-12')[0].days, []);
});

test('손상되거나 형식이 틀린 데이터는 백업하고 빈 상태로 시작한다', () => {
  const ok = { id: 'a', month: '2026-11', title: '운동', days: [1] };
  const broken = {
    '깨진 JSON': '{',
    '빈 문자열': '',
    '항목 없음': '{}',
    '범위 밖 날짜': saved({ ...ok, days: [31] }),
    '중복된 날짜': saved({ ...ok, days: [1, 1] }),
    '잘못된 달': saved({ ...ok, month: '2026-13' }),
    '중복된 id': saved(ok, ok),
  };
  for (const [name, raw] of Object.entries(broken)) {
    const { s, disk } = setup('2026-12-26', memory([[KEY, raw]]));
    assert.ok(s.loadError, name);
    assert.deepEqual(s.itemsOf('2026-11'), [], name);
    assert.equal(disk.getItem(BACKUP_KEY), raw, name);
    s.addItem('2026-12', '독서');
    assert.equal(s.loadError, null, name);
    assert.equal(disk.getItem(BACKUP_KEY), raw, name);
  }
  assert.equal(setup('2026-12-26', memory([[KEY, saved(ok)]])).s.loadError, null);
});

test('백업에 실패하면 저장을 막고 원본을 지킨다', () => {
  const disk = memory([[KEY, '{']]);
  disk.failOn = BACKUP_KEY;
  const { s } = setup('2026-12-26', disk);
  assert.ok(s.loadError);
  assert.throws(() => s.addItem('2026-12', '운동'), code('locked'));
  assert.equal(disk.getItem(KEY), '{');
});

test('저장소를 쓸 수 없어도 열리고 저장만 거부한다', () => {
  const s = createStore(null, { today: () => '2026-12-26' });
  assert.ok(s.loadError);
  assert.throws(() => s.addItem('2026-12', '운동'), code('locked'));
});

test('두 탭이 번갈아 저장해도 서로의 변경을 지우지 않는다', () => {
  const { s: tab1, disk } = setup();
  const { s: tab2 } = setup('2026-12-26', disk);
  tab1.addItem('2026-12', '운동');
  tab2.addItem('2026-12', '독서');
  tab1.load();
  assert.deepEqual(titles(tab1, '2026-12'), ['운동', '독서']);
});

test('백업: 저장한 파일을 빈 브라우저에서 불러오면 기록이 같다', () => {
  const { s } = setup();
  checkAll(s, s.addItem('2026-12', '운동').id, [1, 2, 26]);
  s.addItem('2026-11', '독서');
  const { s: other } = setup();
  assert.equal(other.isEmpty, true);
  assert.deepEqual(other.mergeBackup(other.readBackup(s.exportBackup())), { items: 2, days: 3 });
  assert.deepEqual(other.itemsOf('2026-12').map((i) => [i.title, i.days]), [['운동', [1, 2, 26]]]);
  assert.deepEqual(titles(other, '2026-11'), ['독서']);
});

test('백업: 합칠 때 지금 기록을 지우지 않고, 다시 불러와도 늘지 않는다', () => {
  const { s } = setup();
  const { id } = s.addItem('2026-12', '운동');
  checkAll(s, id, [1, 2]);
  const old = s.readBackup(s.exportBackup());
  s.setChecked(id, 1, false);
  s.setChecked(id, 26, true);
  s.addItem('2026-12', '독서');
  assert.deepEqual(s.mergeBackup(old), { items: 0, days: 1 });
  assert.deepEqual(s.itemsOf('2026-12').map((i) => [i.id === id, i.title, i.days]), [[true, '운동', [1, 2, 26]], [false, '독서', []]]);
  assert.deepEqual(s.mergeBackup(old), { items: 0, days: 0 });
});

test('백업: 잘못된 파일은 거부하고, 저장에 실패하면 기록은 그대로다', () => {
  const { s, disk } = setup();
  s.addItem('2026-12', '운동');
  const good = s.readBackup(saved({ id: 'x', month: '2026-12', title: '독서', days: [3] }));
  for (const text of ['', '사진', '{}', 'null', saved({ id: 'x', month: '2026-11', title: '독서', days: [31] })]) {
    assert.throws(() => s.readBackup(text), code('backup'));
  }
  disk.failOn = '*';
  assert.throws(() => s.mergeBackup(good), code('save'));
  assert.deepEqual(titles(s, '2026-12'), ['운동']);
});
