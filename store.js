// 데이터 계층: 검증, 달성률·연속 일수 계산, 저장. 화면(DOM)에 의존하지 않는다.
(function (root) {
  'use strict';

  const KEY = 'month-check-v1';
  const BACKUP_KEY = KEY + '-backup';

  /* ---------- 날짜: 달은 "YYYY-MM", 날짜는 "YYYY-MM-DD" 문자열 ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const isMonth = (m) => typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
  const daysInMonth = (month) => {
    const [y, m] = month.split('-').map(Number);
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  };
  const addMonths = (month, n) => {
    const [y, m] = month.split('-').map(Number);
    const total = y * 12 + (m - 1) + n;
    return `${String(Math.floor(total / 12)).padStart(4, '0')}-${pad((total % 12) + 1)}`;
  };
  const dateOf = (month, day) => `${month}-${pad(day)}`;

  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

  class StoreError extends Error {
    constructor(code, message) {
      super(message);
      this.code = code;
    }
  }

  function isValidItem(item) {
    if (!item || typeof item.id !== 'string' || !item.id) return false;
    if (typeof item.title !== 'string' || !item.title.trim()) return false;
    if (!isMonth(item.month) || !Array.isArray(item.days)) return false;
    const last = daysInMonth(item.month);
    return item.days.every((d) => Number.isInteger(d) && d >= 1 && d <= last)
      && new Set(item.days).size === item.days.length;
  }
  function parse(raw) {
    const data = JSON.parse(raw);
    const items = data && data.items;
    if (!Array.isArray(items) || !items.every(isValidItem)) throw new Error('shape');
    if (new Set(items.map((i) => i.id)).size !== items.length) throw new Error('duplicate id');
    return items.map(({ id, month, title, days }) => ({ id, month, title, days }));
  }

  /* ---------- 연속 일수 ---------- */
  // day부터 거꾸로 이어진 일수. day가 비어 있으면 그 전날부터 센다.
  function currentStreak(days, day) {
    const checked = new Set(days);
    let d = checked.has(day) ? day : day - 1;
    let count = 0;
    while (checked.has(d)) { count += 1; d -= 1; }
    return count;
  }
  function longestStreak(days) {
    const checked = new Set(days);
    let best = 0;
    for (const day of checked) best = Math.max(best, currentStreak(days, day));
    return best;
  }

  function createStore(storage, options = {}) {
    const getToday = options.today || today;
    let items = [];
    let loadError = null;
    let locked = false; // 원본을 지키지 못하는 상황에서는 저장하지 않는다

    function load() {
      items = [];
      loadError = null;
      locked = false;
      let raw;
      try {
        raw = storage.getItem(KEY);
      } catch (e) {
        locked = true;
        loadError = '브라우저 저장소를 쓸 수 없어 기록을 저장하지 못합니다. 브라우저의 사이트 데이터 설정을 확인해 주세요.';
        return;
      }
      if (raw === null) return;
      try {
        items = parse(raw);
      } catch (e) {
        try {
          storage.setItem(BACKUP_KEY, raw);
          loadError = `저장된 기록을 읽지 못해 빈 표로 시작합니다. 원본은 브라우저 저장소의 "${BACKUP_KEY}"에 보관했습니다.`;
        } catch (e2) {
          locked = true;
          loadError = '저장된 기록을 읽지 못했고 원본을 따로 보관하지도 못했습니다. 원본을 지키기 위해 저장을 막았습니다.';
        }
      }
    }

    // 다른 탭의 변경을 덮어쓰지 않도록 최신 기록을 다시 읽고 고친다.
    // 저장까지 성공해야 상태를 교체하므로, 실패하면 이전 상태가 그대로 남는다.
    function commit(change) {
      load();
      if (locked) throw new StoreError('locked', loadError);
      const next = items.map((i) => ({ ...i, days: [...i.days] }));
      const result = change(next);
      try {
        storage.setItem(KEY, JSON.stringify({ items: next }));
      } catch (e) {
        throw new StoreError('save', '저장하지 못해 이전 상태로 되돌렸습니다. 브라우저 저장 공간을 확인해 주세요.');
      }
      items = next;
      loadError = null;
      return result;
    }

    const find = (list, id) => {
      const item = list.find((i) => i.id === id);
      if (!item) throw new StoreError('missing', '항목을 찾을 수 없습니다. 이미 삭제되었을 수 있습니다.');
      return item;
    };
    const checkMonth = (month) => {
      if (!isMonth(month)) throw new StoreError('month', '알 수 없는 달입니다.');
      return month;
    };
    function cleanTitle(list, month, value, ownId) {
      const title = String(value == null ? '' : value).trim();
      if (!title) throw new StoreError('title', '할 일을 입력해 주세요.');
      if (list.some((i) => i.month === month && i.title === title && i.id !== ownId)) {
        throw new StoreError('duplicate', '이 달에 같은 이름의 할 일이 이미 있습니다.');
      }
      return title;
    }

    const itemsOf = (month) => items.filter((i) => i.month === month);

    const addItem = (month, title) => commit((list) => {
      const item = { id: newId(), month: checkMonth(month), title: cleanTitle(list, month, title), days: [] };
      list.push(item);
      return item;
    });
    const renameItem = (id, title) => commit((list) => {
      const item = find(list, id);
      item.title = cleanTitle(list, item.month, title, id);
      return item;
    });
    const deleteItem = (id) => commit((list) => {
      list.splice(list.indexOf(find(list, id)), 1);
    });
    // 바로 앞 달의 제목만 복사하고, 복사한 개수를 돌려준다.
    const importPrevious = (month) => commit((list) => {
      const from = addMonths(checkMonth(month), -1);
      const existing = new Set(list.filter((i) => i.month === month).map((i) => i.title));
      const copies = list
        .filter((i) => i.month === from && !existing.has(i.title))
        .map((i) => ({ id: newId(), month, title: i.title, days: [] }));
      list.push(...copies);
      return copies.length;
    });
    const setChecked = (id, day, checked) => commit((list) => {
      const item = find(list, id);
      if (!Number.isInteger(day) || day < 1 || day > daysInMonth(item.month)) {
        throw new StoreError('day', '이 달에 없는 날짜입니다.');
      }
      if (dateOf(item.month, day) > getToday()) throw new StoreError('future', '아직 오지 않은 날짜는 체크할 수 없습니다.');
      const others = item.days.filter((d) => d !== day);
      item.days = checked ? [...others, day].sort((a, b) => a - b) : others;
      return item;
    });

    /* ---------- 백업 ---------- */
    const exportBackup = () => JSON.stringify({ app: KEY, exportedOn: getToday(), items }, null, 2);
    // 파일 내용을 검사해 항목 목록을 돌려준다. 이 단계에서는 저장하지 않는다.
    function readBackup(text) {
      try {
        return parse(text);
      } catch (e) {
        throw new StoreError('backup', '한 달 체크표의 백업 파일이 아니거나 내용이 손상되었습니다. 지금 기록은 그대로입니다.');
      }
    }
    // 덮어쓰지 않고 합친다. 달과 제목이 같으면 체크한 날을 모두 남기고, 없는 항목은 새로 만든다.
    const mergeBackup = (backup) => commit((list) => {
      const added = { items: 0, days: 0 };
      for (const { month, title: rawTitle, days } of backup) {
        const title = rawTitle.trim();
        let item = list.find((i) => i.month === month && i.title === title);
        if (!item) {
          item = { id: newId(), month, title, days: [] };
          list.push(item);
          added.items += 1;
        }
        const merged = [...new Set([...item.days, ...days])].sort((a, b) => a - b);
        added.days += merged.length - item.days.length;
        item.days = merged;
      }
      return added;
    });

    // 저장하지 않고 체크 기록에서 매번 계산한다. streak은 미래 달이면 null.
    function summary(item) {
      const now = getToday();
      const thisMonth = now.slice(0, 7);
      const total = daysInMonth(item.month);
      let streak = null;
      if (item.month === thisMonth) streak = { kind: 'current', days: currentStreak(item.days, Number(now.slice(8))) };
      else if (item.month < thisMonth) streak = { kind: 'longest', days: longestStreak(item.days) };
      return { done: item.days.length, total, percent: Math.round((item.days.length / total) * 100), streak };
    }

    load();
    return {
      get loadError() { return loadError; },
      get isEmpty() { return items.length === 0; },
      today: getToday,
      load, itemsOf, summary,
      addItem, renameItem, deleteItem, importPrevious, setChecked,
      exportBackup, readBackup, mergeBackup,
    };
  }

  const api = { createStore, StoreError, KEY, BACKUP_KEY, daysInMonth, addMonths, dateOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MonthStore = api;
})(typeof self !== 'undefined' ? self : this);
