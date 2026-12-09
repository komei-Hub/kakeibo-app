'use strict';
// 家の出費メモ（プロトタイプ）
// 記録はこの端末のブラウザの中（localStorage）だけに保存する。サーバーには送らない。

// ---------- 初期セット ----------
const KEY = 'kakeibo.v1';
const CATS = ['食費', '日用品', '外食', '光熱・通信', '交通', '子ども・教育', '医療', 'レジャー', 'その他'];
const FIXED_CATS = ['住宅', '保険', '積立・貯金', 'その他'];
const PAYS = ['カード', 'PayPay', '楽天ペイ', 'Suica', '現金', 'その他'];
const COLORS = ['#2f6f5e', '#5b8fd4', '#e0a03a', '#c8594f', '#8a6bbf', '#4fa8a0', '#d07fa8', '#8c9a3c', '#9aa0a6', '#3d4f7a', '#b9783f', '#6b7d8f', '#a3b86c'];

// ---------- 保存と読み込み ----------
function emptyDb() {
  return { version: 1, entries: [], fixed: [], usage: { cat: {}, pay: {} }, lastPay: 'PayPay', onboarded: false };
}
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (isValidDb(d)) return d;
  } catch (e) { /* 壊れていたら空から始める */ }
  return emptyDb();
}
function isValidDb(d) {
  return d && d.version === 1 && Array.isArray(d.entries) && Array.isArray(d.fixed) && d.usage && typeof d.usage === 'object';
}
function save() { localStorage.setItem(KEY, JSON.stringify(db)); }

let db = load();

// ---------- 小さな道具 ----------
const pad = n => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const thisMonth = () => todayStr().slice(0, 7);
const addMonth = (m, k) => { let [y, mo] = m.split('-').map(Number); mo += k; while (mo > 12) { mo -= 12; y++; } while (mo < 1) { mo += 12; y--; } return `${y}-${pad(mo)}`; };
const monthLabel = m => { const [y, mo] = m.split('-'); return `${y}年${Number(mo)}月`; };
const dayLabel = s => { const [, mo, d] = s.split('-'); return `${Number(mo)}/${Number(d)}`; };
const yen = n => '¥' + Number(n).toLocaleString('ja-JP');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = sel => document.querySelector(sel);

// 使った回数が多い順（同じなら初期セットの順）
function byUsage(list, counts) {
  return list.map((x, i) => [x, i]).sort((a, b) => ((counts[b[0]] || 0) - (counts[a[0]] || 0)) || (a[1] - b[1])).map(a => a[0]);
}
// 並び順は開いたときに1回だけ決める（記録のたびに札が動くと押し間違えるため）
let catOrder = byUsage(CATS, db.usage.cat);
let payOrder = byUsage(PAYS, db.usage.pay);

// ---------- 月ごとの記録（変動費＋固定費） ----------
function fixedActive(f, m) { return f.startMonth <= m && (!f.endMonth || m <= f.endMonth); }
function itemsForMonth(m) {
  const vars = db.entries.filter(e => e.date.slice(0, 7) === m).map(e => ({ kind: 'var', ...e }));
  const fixed = m <= thisMonth()
    ? db.fixed.filter(f => fixedActive(f, m)).map(f => ({ kind: 'fixed', id: f.id, date: m + '-01', amount: f.amount, category: f.category, name: f.name, createdAt: 0 }))
    : [];
  return [...vars, ...fixed].sort((a, b) => (b.date.localeCompare(a.date)) || ((b.createdAt || 0) - (a.createdAt || 0)));
}
const sum = items => items.reduce((s, x) => s + x.amount, 0);

// ---------- 画面の状態 ----------
const ui = {
  tab: 'input',
  input: { amount: '', cat: catOrder[0], pay: payOrder.includes(db.lastPay) ? db.lastPay : payOrder[0], date: todayStr() },
  listMonth: thisMonth(), listFilter: 'all',
  sumMonth: thisMonth(), sumMode: 'all',
  settingsPage: 'menu', // menu | fixed | fixedEdit
  fixedEditId: null,
  onb: 0,
};

// ---------- 描画 ----------
function render() {
  const view = $('#view');
  document.body.classList.toggle('onboarding', !db.onboarded);
  if (!db.onboarded) { view.innerHTML = renderOnboarding(); return; }
  document.querySelectorAll('#tabbar button').forEach(b => b.classList.toggle('on', b.dataset.tab === ui.tab));
  const r = { input: renderInput, list: renderList, summary: renderSummary, settings: renderSettings }[ui.tab];
  view.innerHTML = r();
}

function monthNav(m, action) {
  const canNext = m < thisMonth();
  return `<div class="monthnav">
    <button data-act="${action}" data-d="-1" aria-label="前の月">◀</button>
    <b>${monthLabel(m)}</b>
    <button data-act="${action}" data-d="1" aria-label="次の月" ${canNext ? '' : 'disabled'}>▶</button>
  </div>`;
}

// S0 初回案内（3枚）
const ONB = [
  { pic: '🏠', h: '家のための出費だけ', p: '食費や日用品など、家のために払ったお金だけを記録します。<br>自分の買い物は記録しなくて大丈夫です。' },
  { pic: '🔒', h: '記録はこのスマホの中だけ', p: '家族にも見られません。<br>見せたいときは、自分で画面を見せればOK。' },
  { pic: '📲', h: 'ホーム画面に追加すると便利', p: 'アプリのように、すぐ開けるようになります。', how: true },
];
function renderOnboarding() {
  const s = ONB[ui.onb], last = ui.onb === ONB.length - 1;
  return `<div class="onb">
    <button class="skip" data-act="onb-done">スキップ</button>
    <div class="pic">${s.pic}</div>
    <h3>${s.h}</h3>
    <p>${s.p}</p>
    ${s.how ? `<div class="how"><b>iPhone（Safari）</b><br>下の共有ボタン（□に↑）→「ホーム画面に追加」<br><br><b>Android（Chrome）</b><br>右上の︙ →「ホーム画面に追加」または「アプリをインストール」</div>` : ''}
    <div class="dots">${ONB.map((_, i) => `<span class="${i === ui.onb ? 'on' : ''}"></span>`).join('')}</div>
    <button class="btn fill" data-act="${last ? 'onb-done' : 'onb-next'}">${last ? 'はじめる' : 'つぎへ'}</button>
  </div>`;
}

// S1 入力
function renderInput() {
  const st = ui.input;
  const total = sum(itemsForMonth(thisMonth()));
  const amt = Number(st.amount || 0);
  return `
    <div class="month-total"><span class="muted small">${monthLabel(thisMonth())}の合計</span><b>${yen(total)}</b></div>
    <div class="amount ${amt ? '' : 'zero'}">${amt.toLocaleString('ja-JP')}<small>円</small></div>
    <div class="label">分類（よく使う順）</div>
    <div class="chips">${catOrder.map(c => `<button class="chip ${c === st.cat ? 'on' : ''}" data-act="in-cat" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    <div class="label">支払い方法</div>
    <div class="chips">${payOrder.map(p => `<button class="chip ${p === st.pay ? 'on' : ''}" data-act="in-pay" data-v="${esc(p)}">${esc(p)}</button>`).join('')}</div>
    <div class="daterow"><span class="muted small">日付</span>
      <input type="date" id="in-date" value="${st.date}" max="${todayStr()}">
      ${st.date === todayStr() ? '<span class="muted small">今日</span>' : ''}</div>
    <div class="keypad">
      ${['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0'].map(k => `<button data-act="key" data-v="${k}">${k}</button>`).join('')}
      <button data-act="key" data-v="del" aria-label="1文字消す">⌫</button>
    </div>
    <button class="btn fill record" data-act="record" ${amt ? '' : 'disabled'}>記録する</button>`;
}

// S2 記録一覧
function renderList() {
  const items = itemsForMonth(ui.listMonth);
  const catsHere = [...new Set(items.filter(i => i.kind === 'var').map(i => i.category))];
  const filters = [['all', 'すべて'], ['fixed', '固定費'], ...catOrder.filter(c => catsHere.includes(c)).map(c => [c, c])];
  if (!filters.some(f => f[0] === ui.listFilter)) ui.listFilter = 'all';
  const shown = items.filter(i => ui.listFilter === 'all' || (ui.listFilter === 'fixed' ? i.kind === 'fixed' : (i.kind === 'var' && i.category === ui.listFilter)));
  return `
    ${monthNav(ui.listMonth, 'list-month')}
    <div class="chips">${filters.map(([k, l]) => `<button class="chip ${k === ui.listFilter ? 'on' : ''}" data-act="list-filter" data-v="${esc(k)}">${esc(l)}</button>`).join('')}</div>
    <div class="count">${shown.length}件　${yen(sum(shown))}</div>
    ${shown.length ? shown.map(i => i.kind === 'var'
      ? `<button class="row" data-act="edit-entry" data-id="${i.id}"><span class="dot" style="background:${colorFor('var', i.category)}"></span>
          <span class="grow">${esc(i.category)}<span class="small muted">${dayLabel(i.date)}・${esc(i.pay)}</span></span><b>${yen(i.amount)}</b></button>`
      : `<button class="row" data-act="edit-fixed" data-id="${i.id}"><span class="dot" style="background:${colorFor('fixed', i.category)}"></span>
          <span class="grow">${esc(i.name)}<span class="tag">固定</span><span class="small muted">${dayLabel(i.date)}・毎月自動</span></span><b>${yen(i.amount)}</b></button>`
    ).join('') : `<div class="empty">この月の記録はまだありません</div>`}`;
}

// 分類ごとの色（変動費と固定費で別の色）
function colorFor(kind, cat) {
  const i = kind === 'var' ? CATS.indexOf(cat) : CATS.length + FIXED_CATS.indexOf(cat);
  return COLORS[(i < 0 ? COLORS.length - 1 : i) % COLORS.length];
}

// S4 まとめ
function renderSummary() {
  const items = itemsForMonth(ui.sumMonth);
  const varTotal = sum(items.filter(i => i.kind === 'var'));
  const fixTotal = sum(items.filter(i => i.kind === 'fixed'));
  const target = items.filter(i => ui.sumMode === 'all' || (ui.sumMode === 'var' ? i.kind === 'var' : i.kind === 'fixed'));
  const groups = {};
  target.forEach(i => {
    const k = i.kind + '|' + i.category;
    groups[k] = groups[k] || { kind: i.kind, cat: i.category, amount: 0 };
    groups[k].amount += i.amount;
  });
  const rows = Object.values(groups).sort((a, b) => b.amount - a.amount);
  const total = sum(target);
  // 円グラフ（SVG の円の線を分類ごとに区切って描く）
  const R = 70, C = 2 * Math.PI * R;
  let offset = 0;
  const arcs = rows.map(g => {
    const len = total ? (g.amount / total) * C : 0;
    const a = `<circle r="${R}" cx="100" cy="100" fill="none" stroke="${colorFor(g.kind, g.cat)}" stroke-width="28" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-offset}"></circle>`;
    offset += len;
    return a;
  }).join('');
  const label = { all: '合計', var: '変動費', fixed: '固定費' }[ui.sumMode];
  return `
    ${monthNav(ui.sumMonth, 'sum-month')}
    <div class="seg">${[['all', 'すべて'], ['var', '変動費'], ['fixed', '固定費']].map(([k, l]) => `<button class="${k === ui.sumMode ? 'on' : ''}" data-act="sum-mode" data-v="${k}">${l}</button>`).join('')}</div>
    <div class="donut">
      <svg viewBox="0 0 200 200"><circle r="${R}" cx="100" cy="100" fill="none" stroke="var(--soft)" stroke-width="28"></circle>${arcs}</svg>
      <div class="center"><span class="muted small">${label}</span><b>${yen(total)}</b></div>
    </div>
    ${ui.sumMode === 'all' ? `<div class="split"><div><span class="muted small">固定費</span><br><b>${yen(fixTotal)}</b></div><div><span class="muted small">変動費</span><br><b>${yen(varTotal)}</b></div></div>` : ''}
    ${rows.length ? rows.map(g => `<div class="row"><span class="dot" style="background:${colorFor(g.kind, g.cat)}"></span>
        <span class="grow">${esc(g.cat)}${g.kind === 'fixed' ? '<span class="tag">固定</span>' : ''}</span>
        <span class="muted small">${total ? Math.round(g.amount / total * 100) : 0}%</span><b>${yen(g.amount)}</b></div>`).join('')
      : `<div class="empty">この月の記録はまだありません</div>`}`;
}

// S5 設定・S6 固定費の一覧・S7 固定費の編集
function renderSettings() {
  if (ui.settingsPage === 'fixed') return renderFixedList();
  if (ui.settingsPage === 'fixedEdit') return renderFixedEdit();
  const active = db.fixed.filter(f => fixedActive(f, thisMonth()));
  return `
    <h2 class="title">設定</h2>
    <div class="menu">
      <button data-act="go-fixed"><span>固定費<br><span class="small muted">${active.length}件・毎月 ${yen(sum(active))}</span></span><span class="muted">›</span></button>
    </div>
    <div class="menu">
      <button data-act="export"><span>バックアップを書き出す</span><span class="muted">›</span></button>
      <label><span>バックアップを読み込む</span><span class="muted">›</span><input type="file" id="import-file" accept="application/json,.json" hidden></label>
    </div>
    <p class="note">記録はこのスマホの中だけに保存されています。機種変更の前や、ときどき、バックアップを書き出しておくと安心です。</p>
    <div class="menu">
      <button data-act="show-onb"><span>使い方の案内をもう一度見る</span><span class="muted">›</span></button>
    </div>`;
}

function renderFixedList() {
  const cur = thisMonth();
  // 金額変更や再開で引き継がれた古い項目は一覧に出さない（過去の月の計上には使う）
  const list = db.fixed.filter(f => !f.supersededBy);
  const active = db.fixed.filter(f => fixedActive(f, cur));
  return `
    <button class="back" data-act="go-settings">‹ 設定</button>
    <h2 class="title">固定費</h2>
    <p class="note">毎月同じ金額の出費です。登録しておくと、毎月1日に自動で計上されます（住宅ローン、保険、積立、貯金など）。</p>
    ${list.map(f => {
      const stopped = f.endMonth && f.endMonth < cur;
      const ending = f.endMonth && f.endMonth >= cur;
      return `<button class="row" data-act="edit-fixed" data-id="${f.id}"><span class="dot" style="background:${colorFor('fixed', f.category)}"></span>
        <span class="grow">${esc(f.name)}${stopped ? '<span class="tag">停止中</span>' : ''}<span class="small muted">${esc(f.category)}${ending ? `・${monthLabel(f.endMonth)}まで` : ''}</span></span><b>${yen(f.amount)}</b></button>`;
    }).join('') || '<div class="empty">まだ登録されていません</div>'}
    <div class="count" style="margin:10px 0">今月の固定費　${yen(sum(active))}</div>
    <button class="btn fill" data-act="new-fixed">＋ 固定費を追加</button>`;
}

function renderFixedEdit() {
  const f = db.fixed.find(x => x.id === ui.fixedEditId) || { name: '', amount: '', category: FIXED_CATS[0], startMonth: thisMonth() };
  const isNew = !ui.fixedEditId;
  const stopped = f.endMonth && f.endMonth < thisMonth();
  return `
    <button class="back" data-act="go-fixed">‹ 固定費</button>
    <h2 class="title">${isNew ? '固定費を追加' : '固定費を編集'}</h2>
    <div class="field"><div class="label">名前</div><input type="text" id="fx-name" value="${esc(f.name)}" placeholder="例：住宅ローン" maxlength="20"></div>
    <div class="field"><div class="label">毎月の金額（円）</div><input type="number" id="fx-amount" inputmode="numeric" min="1" value="${f.amount}" placeholder="例：65000"></div>
    <div class="field"><div class="label">分類</div><div class="chips wrap">${FIXED_CATS.map(c => `<button class="chip ${c === f.category ? 'on' : ''}" data-act="fx-cat" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>
    ${isNew ? `<div class="field"><div class="label">いつから</div><input type="month" id="fx-start" value="${f.startMonth}"></div>` : `<p class="note">${monthLabel(f.startMonth)}から計上${f.endMonth ? `・${monthLabel(f.endMonth)}まで` : ''}</p>`}
    <button class="btn fill" data-act="fx-save">保存する</button>
    ${isNew ? '' : (stopped || f.endMonth
      ? `<button class="btn" data-act="fx-resume">計上を再開する</button>`
      : `<button class="btn" data-act="fx-stop">来月から止める</button>`)}
    ${isNew ? '' : `<button class="btn danger" data-act="fx-delete">削除する</button>`}`;
}

// S3 記録の編集（下から出るシート）
function openEntrySheet(id) {
  const e = db.entries.find(x => x.id === id);
  if (!e) return;
  const sheet = { ...e };
  const draw = () => {
    $('#overlay').innerHTML = `<div class="sheet">
      <div class="sheet-head"><b>記録を編集</b><button data-act="sheet-close" class="muted">閉じる ✕</button></div>
      <div class="field"><div class="label">金額（円）</div><input type="number" id="ed-amount" inputmode="numeric" min="1" value="${sheet.amount}"></div>
      <div class="field"><div class="label">分類</div><div class="chips wrap">${CATS.map(c => `<button class="chip ${c === sheet.category ? 'on' : ''}" data-sheet="cat" data-v="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>
      <div class="field"><div class="label">支払い方法</div><div class="chips wrap">${PAYS.map(p => `<button class="chip ${p === sheet.pay ? 'on' : ''}" data-sheet="pay" data-v="${esc(p)}">${esc(p)}</button>`).join('')}</div></div>
      <div class="field"><div class="label">日付</div><input type="date" id="ed-date" value="${sheet.date}" max="${todayStr()}"></div>
      <button class="btn fill" data-sheet="save">保存する</button>
      <button class="btn danger" data-sheet="delete">削除する</button>
    </div>`;
  };
  $('#overlay').onclick = ev => {
    if (ev.target.id === 'overlay' || ev.target.closest('[data-act=sheet-close]')) return closeSheet();
    const b = ev.target.closest('[data-sheet]');
    if (!b) return;
    sheet.amount = Number($('#ed-amount').value) || sheet.amount;
    sheet.date = $('#ed-date').value || sheet.date;
    const a = b.dataset.sheet;
    if (a === 'cat') { sheet.category = b.dataset.v; draw(); }
    else if (a === 'pay') { sheet.pay = b.dataset.v; draw(); }
    else if (a === 'save') {
      const amt = Math.floor(Number($('#ed-amount').value));
      if (!(amt > 0)) return toast('金額を入れてください');
      Object.assign(e, { amount: amt, category: sheet.category, pay: sheet.pay, date: sheet.date });
      save(); closeSheet(); toast('保存しました'); render();
    } else if (a === 'delete') {
      if (!confirm('この記録を削除しますか？')) return;
      db.entries = db.entries.filter(x => x.id !== id);
      save(); closeSheet(); toast('削除しました'); render();
    }
  };
  draw();
  $('#overlay').classList.add('open');
}
function closeSheet() { $('#overlay').classList.remove('open'); $('#overlay').innerHTML = ''; }

// ---------- 「記録しました」の表示 ----------
let toastTimer;
function toast(msg, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button id="undo">取り消す</button>' : ''}`;
  t.classList.add('show');
  if (undo) $('#undo').onclick = () => { undo(); t.classList.remove('show'); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), undo ? 4000 : 2000);
}

// ---------- 操作 ----------
const actions = {
  'onb-next': () => { ui.onb++; },
  'onb-done': () => { db.onboarded = true; ui.onb = 0; ui.tab = 'input'; save(); },
  'show-onb': () => { db.onboarded = false; ui.onb = 0; save(); },

  'key': b => {
    const st = ui.input, v = b.dataset.v;
    if (v === 'del') st.amount = st.amount.slice(0, -1);
    else if (!(st.amount === '' && (v === '0' || v === '00')) && (st.amount + v).length <= 7) st.amount += v;
  },
  'in-cat': b => { ui.input.cat = b.dataset.v; },
  'in-pay': b => { ui.input.pay = b.dataset.v; },
  'record': () => {
    const st = ui.input, amt = Number(st.amount);
    if (!amt) return;
    const e = { id: uid(), date: st.date || todayStr(), amount: amt, category: st.cat, pay: st.pay, createdAt: Date.now() };
    db.entries.push(e);
    db.usage.cat[st.cat] = (db.usage.cat[st.cat] || 0) + 1;
    db.usage.pay[st.pay] = (db.usage.pay[st.pay] || 0) + 1;
    db.lastPay = st.pay;
    save();
    st.amount = ''; st.date = todayStr(); st.cat = catOrder[0];
    toast(`記録しました　${e.category} ${yen(amt)}`, () => {
      db.entries = db.entries.filter(x => x.id !== e.id);
      db.usage.cat[e.category]--; db.usage.pay[e.pay]--;
      save(); render();
    });
  },

  'list-month': b => { ui.listMonth = addMonth(ui.listMonth, Number(b.dataset.d)); },
  'list-filter': b => { ui.listFilter = b.dataset.v; },
  'edit-entry': b => { openEntrySheet(b.dataset.id); return false; },
  'edit-fixed': b => {
    // 古い月の固定費を押したときは、いま使っている最新の項目を開く
    let f = db.fixed.find(x => x.id === b.dataset.id);
    while (f && f.supersededBy) f = db.fixed.find(x => x.id === f.supersededBy) || null;
    if (!f) return false;
    ui.tab = 'settings'; ui.settingsPage = 'fixedEdit'; ui.fixedEditId = f.id;
  },

  'sum-month': b => { ui.sumMonth = addMonth(ui.sumMonth, Number(b.dataset.d)); },
  'sum-mode': b => { ui.sumMode = b.dataset.v; },

  'go-settings': () => { ui.settingsPage = 'menu'; },
  'go-fixed': () => { ui.settingsPage = 'fixed'; },
  'new-fixed': () => { ui.settingsPage = 'fixedEdit'; ui.fixedEditId = null; },
  'fx-cat': b => {
    // 入力中の値を残したまま分類だけ変える
    document.querySelectorAll('[data-act=fx-cat]').forEach(x => x.classList.toggle('on', x === b));
    return false;
  },
  'fx-save': () => {
    const name = $('#fx-name').value.trim();
    const amount = Math.floor(Number($('#fx-amount').value));
    const cur = document.querySelector('[data-act=fx-cat].on');
    const category = cur ? cur.dataset.v : FIXED_CATS[0];
    if (!name) { toast('名前を入れてください'); return false; }
    if (!(amount > 0)) { toast('金額を入れてください'); return false; }
    if (!ui.fixedEditId) {
      const startMonth = ($('#fx-start') && $('#fx-start').value) || thisMonth();
      db.fixed.push({ id: uid(), name, amount, category, startMonth });
    } else {
      const f = db.fixed.find(x => x.id === ui.fixedEditId);
      const now = thisMonth();
      if (f.amount !== amount && f.startMonth < now) {
        // 金額が変わったら、先月までは古い金額のまま残し、今月から新しい金額にする
        const nf = { id: uid(), name, amount, category, startMonth: now, prevId: f.id };
        if (f.endMonth) nf.endMonth = f.endMonth;
        f.endMonth = addMonth(now, -1);
        f.supersededBy = nf.id;
        f.name = name; f.category = category;
        db.fixed.push(nf);
      } else {
        Object.assign(f, { name, amount, category });
      }
    }
    save(); ui.settingsPage = 'fixed'; toast('保存しました');
  },
  'fx-stop': () => {
    const f = db.fixed.find(x => x.id === ui.fixedEditId);
    f.endMonth = thisMonth();
    save(); ui.settingsPage = 'fixed'; toast(`${monthLabel(thisMonth())}まで計上します`);
  },
  'fx-resume': () => {
    const f = db.fixed.find(x => x.id === ui.fixedEditId);
    const now = thisMonth();
    if (f.endMonth >= now) { delete f.endMonth; }
    else {
      // 止めていた月をさかのぼって計上しないよう、今月から新しく始める
      const nf = { id: uid(), name: f.name, amount: f.amount, category: f.category, startMonth: now, prevId: f.id };
      f.supersededBy = nf.id;
      db.fixed.push(nf);
    }
    save(); ui.settingsPage = 'fixed'; toast('再開しました');
  },
  'fx-delete': () => {
    if (!confirm('この固定費を削除しますか？\n過去の月の記録からも消えます。止めるだけなら「来月から止める」を使ってください。')) return false;
    // 金額変更でつながっている古い項目もまとめて消す
    const ids = new Set([ui.fixedEditId]);
    let changed = true;
    while (changed) {
      changed = false;
      db.fixed.forEach(f => { if ((ids.has(f.supersededBy) || ids.has(f.prevId)) && !ids.has(f.id)) { ids.add(f.id); changed = true; } });
    }
    db.fixed = db.fixed.filter(f => !ids.has(f.id));
    save(); ui.settingsPage = 'fixed'; toast('削除しました');
  },

  'export': () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `kakeibo-backup-${todayStr().replace(/-/g, '')}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('バックアップを書き出しました');
    return false;
  },
};

document.addEventListener('click', ev => {
  const tabBtn = ev.target.closest('#tabbar button');
  if (tabBtn) {
    ui.tab = tabBtn.dataset.tab;
    if (ui.tab === 'settings') ui.settingsPage = 'menu';
    render(); $('#view').scrollTop = 0; return;
  }
  const b = ev.target.closest('#view [data-act]');
  if (!b || b.disabled) return;
  const fn = actions[b.dataset.act];
  if (!fn) return;
  if (fn(b) !== false) render();
});

document.addEventListener('change', ev => {
  if (ev.target.id === 'in-date') { ui.input.date = ev.target.value || todayStr(); render(); }
  if (ev.target.id === 'import-file') { importBackup(ev.target.files[0]); ev.target.value = ''; }
});

function importBackup(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    let d;
    try { d = JSON.parse(r.result); } catch (e) { return toast('このファイルは読み込めません'); }
    if (!isValidDb(d)) return toast('このアプリのバックアップではないようです');
    if (!confirm(`バックアップを読み込みますか？\n今の記録は消えて、バックアップの内容（記録${d.entries.length}件、固定費${d.fixed.length}件）に置き換わります。`)) return;
    db = d; db.onboarded = true; save();
    catOrder = byUsage(CATS, db.usage.cat); payOrder = byUsage(PAYS, db.usage.pay);
    ui.input.cat = catOrder[0]; ui.input.pay = payOrder.includes(db.lastPay) ? db.lastPay : payOrder[0];
    toast('読み込みました'); render();
  };
  r.readAsText(file);
}

// 日付が変わったら（夜中に開きっぱなしだった場合など）今日に戻す
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && ui.input.amount === '') { ui.input.date = todayStr(); render(); }
});

// ---------- ホーム画面アプリとして動かす準備 ----------
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
// ブラウザが勝手に記録を消さないようにお願いする（対応しているブラウザのみ）
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

render();
