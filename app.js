// 화면 계층: 저장소의 상태를 그리고, 조작을 저장소에 전달한다.
(function () {
  'use strict';

  const { createStore, StoreError, KEY, daysInMonth, addMonths, dateOf } = window.MonthStore;
  const $ = (id) => document.getElementById(id);
  const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

  let storage = null;
  try { storage = window.localStorage; } catch (e) { /* 저장소가 null이면 createStore가 안내 문구를 만든다 */ }
  const store = createStore(storage);

  let drawnToday = store.today(); // 화면에 그려진 '오늘'
  let month = drawnToday.slice(0, 7);
  let editing = null;
  let restoring = null; // 불러오기 확인을 기다리는 백업 항목

  /* ---------- 도우미 ---------- */
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    const { data, ...rest } = props;
    Object.assign(node, rest);
    Object.assign(node.dataset, data);
    node.append(...children);
    return node;
  }
  const weekdayOf = (day) => new Date(dateOf(month, day) + 'T00:00:00Z').getUTCDay();
  const monthNumber = () => Number(month.slice(5));

  let toastTimer;
  function toast(message) {
    const box = $('toast');
    box.textContent = message;
    box.showPopover();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.hidePopover(), 5000);
  }
  // 저장소 오류는 onError로 넘기고, 그 밖의 오류는 숨기지 않는다.
  function attempt(action, onError) {
    try {
      action();
      return true;
    } catch (e) {
      if (!(e instanceof StoreError)) throw e;
      onError(e.message);
      return false;
    }
  }

  /* ---------- 그리기 ---------- */
  function checkbox(item, day, key) {
    return el('input', {
      type: 'checkbox',
      checked: item.days.includes(day),
      disabled: dateOf(month, day) > drawnToday,
      ariaLabel: `${item.title}, ${monthNumber()}월 ${day}일`,
      data: { key: `${key}:${item.id}:${day}`, id: item.id, day },
    });
  }
  function streakText(streak) {
    if (!streak) return '';
    return streak.kind === 'current' ? `연속 ${streak.days}일` : `최장 ${streak.days}일`;
  }

  function drawToday(items) {
    const visible = month === drawnToday.slice(0, 7) && items.length > 0;
    $('today').hidden = !visible;
    if (!visible) return;
    const day = Number(drawnToday.slice(8));
    const done = items.filter((i) => i.days.includes(day)).length;
    $('today-title').textContent = `${monthNumber()}월 ${day}일 ${WEEKDAYS[weekdayOf(day)]}요일`;
    $('today-count').textContent = `오늘 ${done}/${items.length}`;
    $('today-list').replaceChildren(...items.map((item) => (
      el('li', {}, el('label', {}, checkbox(item, day, 'today'), el('span', { textContent: item.title })))
    )));
  }

  function drawTable(items) {
    $('sheet').hidden = items.length === 0;
    const days = Array.from({ length: daysInMonth(month) }, (_, i) => i + 1);
    const dayClass = (day) => {
      const names = [];
      if (weekdayOf(day) === 0) names.push('sun');
      if (weekdayOf(day) === 6) names.push('sat');
      if (dateOf(month, day) === drawnToday) names.push('is-today');
      return names.join(' ');
    };
    const head = el('tr', {}, el('th', { scope: 'col', className: 'name', textContent: '할 일' }), ...days.map((day) => (
      el('th', { scope: 'col', className: dayClass(day) },
        el('b', { textContent: day }), el('small', { textContent: WEEKDAYS[weekdayOf(day)] }))
    )));
    const rows = items.map((item) => {
      const { done, total, percent, streak } = store.summary(item);
      const name = el('th', { scope: 'row', className: 'name' },
        el('div', { className: 'name-row' },
          el('span', { className: 'title', textContent: item.title }),
          el('button', { type: 'button', className: 'link', textContent: '수정', ariaLabel: `${item.title} 수정`, data: { key: `edit:${item.id}`, edit: item.id } })),
        el('div', { className: 'stats' },
          el('span', { textContent: `${done}/${total}일 · ${percent}%` }),
          el('span', { className: 'streak', textContent: streakText(streak) })));
      return el('tr', {}, name, ...days.map((day) => {
        const linked = item.days.includes(day) && item.days.includes(day - 1); // 전날과 이어진 체크
        return el('td', { className: `${dayClass(day)}${linked ? ' linked' : ''}` }, checkbox(item, day, 'cell'));
      }));
    });
    $('table').replaceChildren(el('thead', {}, head), el('tbody', {}, ...rows));
  }

  function closeDialogs() {
    $('confirm-dialog').close('no');
    $('edit-dialog').close();
  }
  // 자정이 지났으면 오늘을 갱신하고 true를 돌려준다. 이번 달을 보던 중이면 새 달로 옮긴다.
  function syncDate() {
    const now = store.today();
    if (now === drawnToday) return false;
    if (month === drawnToday.slice(0, 7)) month = now.slice(0, 7);
    drawnToday = now;
    closeDialogs();
    return true;
  }

  // 다시 그려도 초점과 표의 스크롤 위치를 유지한다. 날짜가 바뀌었으면 오늘 열로 옮긴다.
  function render() {
    const dateChanged = syncDate();
    const focusKey = document.activeElement && document.activeElement.dataset.key;
    const scrollLeft = $('sheet').scrollLeft;
    const items = store.itemsOf(month);

    $('month').replaceChildren(el('span', { className: 'year', textContent: `${Number(month.slice(0, 4))}년` }), ` ${monthNumber()}월`);
    $('this-month').disabled = month === drawnToday.slice(0, 7);
    $('load-error').hidden = !store.loadError;
    $('load-error').textContent = store.loadError || '';
    $('empty').hidden = items.length > 0;
    $('import').hidden = store.itemsOf(addMonths(month, -1)).length === 0;
    drawToday(items);
    drawTable(items);

    if (dateChanged) scrollToToday();
    else $('sheet').scrollLeft = scrollLeft;
    if (focusKey) {
      const target = document.querySelector(`[data-key="${CSS.escape(focusKey)}"]`);
      if (target) target.focus({ preventScroll: true });
    }
  }
  // 고정된 항목 열에 가리지 않도록 오늘 열을 남은 폭의 가운데에 둔다. 오늘이 없는 달은 1일부터 보인다.
  function scrollToToday() {
    const sheet = $('sheet');
    const cell = sheet.querySelector('thead .is-today');
    if (!cell) { sheet.scrollLeft = 0; return; }
    const nameWidth = sheet.querySelector('.name').offsetWidth;
    sheet.scrollLeft = cell.offsetLeft - nameWidth - (sheet.clientWidth - nameWidth - cell.offsetWidth) / 2;
  }
  function showMonth(next) {
    syncDate();
    month = next;
    $('add-error').textContent = '';
    render();
    scrollToToday();
  }
  function renderIfDateChanged() {
    if (store.today() !== drawnToday) render();
  }
  // 어제 화면을 보고 한 조작은 저장하지 않고, 새로 그린 화면에서 다시 하게 한다.
  function isStale() {
    if (store.today() === drawnToday) return false;
    render();
    toast('날짜가 바뀌어 화면을 새로 고쳤습니다. 다시 시도해 주세요.');
    return true;
  }

  /* ---------- 조작 ---------- */
  $('prev').addEventListener('click', () => showMonth(addMonths(month, -1)));
  $('next').addEventListener('click', () => showMonth(addMonths(month, 1)));
  $('this-month').addEventListener('click', () => showMonth(store.today().slice(0, 7)));

  document.querySelector('main').addEventListener('change', (e) => {
    const { id, day } = e.target.dataset;
    if (!id || isStale()) return;
    attempt(() => store.setChecked(id, Number(day), e.target.checked), toast);
    render();
  });

  $('add').addEventListener('submit', (e) => {
    e.preventDefault();
    if (isStale()) return;
    const input = $('add-title');
    const firstItem = store.itemsOf(month).length === 0;
    $('add-error').textContent = '';
    if (attempt(() => store.addItem(month, input.value), (m) => { $('add-error').textContent = m; })) input.value = '';
    render();
    if (firstItem) scrollToToday();
    input.focus();
  });

  $('import').addEventListener('click', () => {
    if (isStale()) return;
    let count = 0;
    const ok = attempt(() => { count = store.importPrevious(month); }, toast);
    render();
    if (!ok) return;
    scrollToToday();
    toast(count ? `지난달 항목 ${count}개를 가져왔습니다.` : '새로 가져올 항목이 없습니다.');
  });

  $('table').addEventListener('click', (e) => {
    const id = e.target.dataset.edit;
    const item = id && store.itemsOf(month).find((i) => i.id === id);
    if (!item || isStale()) return;
    editing = item;
    $('edit-title').value = item.title;
    $('edit-error').textContent = '';
    $('edit-dialog').showModal();
    $('edit-title').select();
  });
  // 키보드로 옮겨 간 칸이 고정된 항목 열에 가리면 보이는 곳까지 스크롤한다.
  $('table').addEventListener('focusin', (e) => {
    const cell = e.target.closest('td');
    if (!cell || !e.target.matches(':focus-visible')) return;
    const covered = $('table').querySelector('.name').getBoundingClientRect().right - cell.getBoundingClientRect().left;
    if (covered > 0) $('sheet').scrollLeft -= covered;
  });
  $('edit-cancel').addEventListener('click', () => $('edit-dialog').close());
  $('edit').addEventListener('submit', (e) => {
    e.preventDefault();
    if (isStale()) return;
    const ok = attempt(() => store.renameItem(editing.id, $('edit-title').value), (m) => { $('edit-error').textContent = m; });
    if (!ok) return;
    $('edit-dialog').close();
    render();
  });
  $('edit-delete').addEventListener('click', () => {
    if (isStale()) return;
    const count = editing.days.length;
    $('confirm-text').textContent = `"${editing.title}"${count ? ` 항목과 체크 기록 ${count}일이` : ' 항목이'} 지워지고 되돌릴 수 없습니다.`;
    $('confirm-dialog').returnValue = 'no';
    $('confirm-dialog').showModal();
  });
  $('confirm-dialog').addEventListener('close', () => {
    if ($('confirm-dialog').returnValue !== 'yes' || isStale()) return;
    const ok = attempt(() => store.deleteItem(editing.id), (m) => { $('edit-error').textContent = m; });
    if (!ok) return;
    $('edit-dialog').close();
    render();
    $('add-title').focus();
  });

  /* ---------- 백업 ---------- */
  $('backup-save').addEventListener('click', () => {
    if (store.isEmpty) { toast('아직 백업할 기록이 없습니다.'); return; }
    const url = URL.createObjectURL(new Blob([store.exportBackup()], { type: 'application/json' }));
    el('a', { href: url, download: `한달체크표-백업-${store.today()}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000); // 내려받기가 시작될 시간을 준다
  });
  $('backup-open').addEventListener('click', () => $('backup-file').click());
  $('backup-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    let text;
    try {
      text = await file.text();
    } catch (err) {
      toast('파일을 읽지 못했습니다. 파일이 그대로 있는지 확인해 주세요.');
      return;
    } finally {
      e.target.value = ''; // 같은 파일을 다시 골라도 change가 일어나게 한다
    }
    if (!attempt(() => { restoring = store.readBackup(text); }, toast)) return;
    const days = restoring.reduce((n, i) => n + i.days.length, 0);
    $('restore-text').textContent = `파일에 할 일 ${restoring.length}개와 체크 ${days}일이 있습니다. 지금 기록에 합치며, 지금 있는 기록은 지워지지 않습니다.`;
    $('restore-dialog').returnValue = 'no';
    $('restore-dialog').showModal();
  });
  $('restore-dialog').addEventListener('close', () => {
    if ($('restore-dialog').returnValue !== 'yes') return;
    let added;
    const ok = attempt(() => { added = store.mergeBackup(restoring); }, toast);
    render();
    if (!ok) return;
    scrollToToday();
    toast(added.items || added.days ? `할 일 ${added.items}개와 체크 ${added.days}일을 더했습니다.` : '파일의 기록이 이미 모두 들어 있습니다.');
  });

  /* ---------- 바깥에서 생긴 변화 ---------- */
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY && e.key !== null) return;
    store.load();
    // 열어 둔 창의 내용이 옛것이 되면 닫는다. 그대로 두면 바뀐 이름을 되돌리거나 모르는 기록을 지울 수 있다.
    if ($('edit-dialog').open) {
      const latest = store.itemsOf(month).find((i) => i.id === editing.id);
      if (JSON.stringify(latest) !== JSON.stringify(editing)) {
        closeDialogs();
        toast('다른 탭에서 이 할 일이 바뀌어 수정 창을 닫았습니다.');
      }
    }
    render();
  });
  window.addEventListener('focus', renderIfDateChanged);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) renderIfDateChanged(); });

  showMonth(month);
})();
