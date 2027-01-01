import { html } from './html.js';
import { NUTRIENTS, NUTRIENT, fmt, KEYS } from './nutrients.js';
import { FOODS, FOOD_BY_ID, STANDARD_RECIPES, ROLES, GROUPS, ALLERGENS, candidates } from './catalog.js';
import { averageOfDays, recipePerServing, sum } from './nutrition.js';
import { ageOn, bandIndex, canChooseHigh, canMenstruate, requirements } from './requirements.js';
import { judge, goalOf } from './status.js';
import { COURSES, courseState } from './course.js';
import { recommend } from './recommend.js';
import { DIET_SNACK_MAX, PLAN_MEALS, makePlan, makeWeek, planMisses, planTotal } from './plan.js';
import { isBought, memoText, shoppingList } from './shopping.js';
import { buddy } from './mascot.js';
import { radar, radarLegend, shortName } from './radar.js';
import { isReplaced, okCount, richFoods, totalsByDate, weeklyShortages, withPlan } from './review.js';
import { buildIndex, search } from './search.js';
import { MEALS, backupText, eatsOk, exportData, isEmpty, onChange, open, parseImport, put, remove, replaceAll, restoreBackup, saveKv, state } from './store.js';
import { IN_APP, native } from './native.js';
import { CameraError, DOWNLOAD, judgePhoto, loadPhoto, readLabel } from './camera.js';
import { amountText, compute, editRecord, history, makeRecord, newId, refKey, resolve } from './records.js';

const $ = (sel, root = document) => root.querySelector(sel);
const view = $('#view');
const sheet = $('#sheet');
const TAGLINE = ['ごはんと買い物が、', '栄養ごと決まる。'];
const NOTE = '健康な18歳以上の方向けの目安です。妊娠中・授乳中や治療中の方は、医師や管理栄養士の指示を優先してください。';

// ---- 日付 ----
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const today = () => iso(new Date());
const shift = (s, n) => { const [y, m, d] = s.split('-').map(Number); return iso(new Date(y, m - 1, d + n)); };
const dateLabel = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return `${m}月${d}日（${'日月火水木金土'[new Date(y, m - 1, d).getDay()]}）`;
};
const mealName = (m) => MEALS.find(([k]) => k === m)[1];

// ---- 画面の状態 ----
const ui = { date: today(), mode: 'day', query: '', draft: null, dirty: false };
let lastToday = today();
const person = (date) => { const p = state.profile; return { ...p, age: Math.max(18, ageOn(p.birthYear, p.birthMonth, date)), course: state.settings.course }; };
const reqFor = (date) => requirements(person(date), state.settings.overrides);
/** いまのコース。選んだコースが使えないときは健康管理になり、reason に理由が入る。 */
const courseNow = (course = state.settings.course) => { const p = person(today()); return courseState({ ...p, course }, bandIndex(p.age)); };
const recordsOn = (date) => state.records.filter((r) => r.date === date);

let toastTimer;
function toast(message, action) {
  const t = $('#toast');
  t.innerHTML = html`<span>${message}</span>${action && html`<button type="button">${action.label}</button>`}`;
  t.classList.add('show');
  if (action) $('button', t).onclick = () => { t.classList.remove('show'); action.run(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), action ? 6000 : 2600);
}
const guard = (fn) => async (...a) => {
  try { await fn(...a); } catch (e) { console.error(e); toast(e.message || 'うまくいきませんでした。もう一度お試しください'); }
};

// ---- 今日 ----
const LEVEL_CLASS = { low: 'low', near: 'near', ok: 'ok', over: 'over' };
function goalText(key, req) {
  const u = NUTRIENT[key].unit;
  if (req.type === 'range') return `${fmt(key, req.min)}〜${fmt(key, req.max)} ${u}`;
  if (req.type === 'max') return `${fmt(key, req.limit)} ${u}未満`;
  return `${fmt(key, req.target)} ${u}`;
}
function diffText(key, req, nv, j) {
  const { unit, digits } = NUTRIENT[key];
  const v = nv.v[key];
  // 画面に出ている数字どうしの差にそろえる。丸めて差が0になるときも、最小の桁を出す
  const r = (x) => Math.round((x + 1e-9) * 10 ** digits);
  const gap = (big, small) => fmt(key, Math.max(1, r(big) - r(small)) / 10 ** digits);
  if (j.level === 'low' || j.level === 'near') return `あと ${gap(goalOf(req), v)} ${unit}`;
  if (j.level === 'over') {
    if (key === 'vitA') return `レチノールが上限 ${fmt(key, req.upper)} ${unit} を超過`;
    const max = req.type === 'max' ? req.limit : req.type === 'range' ? req.max : req.upper;
    return v - max < 10 ** -digits / 2 ? '目標の上限に到達' : `${gap(v, max)} ${unit} 超過`;
  }
  if (req.type === 'max') return `残り ${gap(req.limit, v)} ${unit}`;
  if (req.type === 'range') return '範囲内';
  return `${Math.floor(j.ratio * 100 + 1e-6)}%`;
}
function gauge(key, req, nv) {
  const v = nv.v[key];
  // 右端の位置。範囲の項目は、目標の帯が見えるように上限より少し先までとる
  const full = req.type === 'range' ? req.max * 1.25 : req.type === 'max' ? req.limit * 1.25 : req.target * 1.25;
  const pc = (x) => `${Math.min(100, (x / full) * 100).toFixed(1)}%`;
  const from = req.type === 'range' ? req.min : req.type === 'max' ? 0 : req.target;
  const to = req.type === 'range' ? req.max : req.type === 'max' ? req.limit : full;
  return html`<span class="gauge" aria-hidden="true"><i class="zone" style="left:${pc(from)};right:calc(100% - ${pc(to)})"></i><i class="fill" style="width:${pc(v)}"></i></span>`;
}
const partial = html`<span class="partial">一部データなし</span>`;
function statusRow(n, req, nv) {
  const j = judge(n.key, req, nv);
  return html`<li class="stat ${LEVEL_CLASS[j.level]}">
    <span class="stat-name">${n.label}</span><b class="badge">${j.label}</b>
    ${gauge(n.key, req, nv)}
    <span class="stat-num"><b>${fmt(n.key, nv.v[n.key])}</b> / ${goalText(n.key, req)}</span><span class="stat-diff">${diffText(n.key, req, nv, j)}</span>
    ${j.missing && partial}</li>`;
}

// ---- レーダーチャート ----
let charts = new Map(); // 図の番号 → 元の値（項目を押したときの表示に使う）
let chartNo = 0;
const keepChart = (x) => { charts.set(String(++chartNo), x); return chartNo; };
/** 1日の栄養。図・一言・数値の一覧をまとめて出す。plan: 残りの献立も食べたときの栄養（途中の「不足」の代わりに、食べ終えたときの見通しを出す）。 */
function statusBlock(nv, req, { empty = false, plan = null } = {}) {
  const js = NUTRIENTS.map((n) => ({ key: n.key, ...judge(n.key, req[n.key], nv) }));
  const group = (level, title) => { const list = js.filter((j) => j.level === level); return list.length > 0 && html`<p class="sumrow ${level}"><b class="badge">${title}</b><span>${list.map((j) => shortName(j.key)).join('・')}</span></p>`; };
  return html`<div class="radarbox" data-chart="${keepChart({ nv, req })}">${radar(nv, req, { empty, plan })}${radarLegend(false, plan)}
    <ul class="stats readout" aria-live="polite"></ul>
    ${plan ? html`<div class="summary">${!empty && group('over', '取りすぎ')}${planOutlook(plan, req)}</div>` : !empty && html`<div class="summary">${group('low', '不足')}${group('near', 'あと少し')}${group('over', '取りすぎ')}${js.every((j) => j.level === 'ok') && html`<p class="sumrow ok"><b class="badge">達成</b><span>13項目すべてが目安に入っています</span></p>`}</div>`}
    <details class="figures"><summary>数値で見る</summary><ul class="stats ${empty && 'is-empty'}">${NUTRIENTS.map((n) => statusRow(n, req[n.key], nv))}</ul></details></div>`;
}
/** 残りの献立も食べたときに、目安から外れる項目。 */
function planOutlook(nv, req) {
  const misses = planMisses(nv, req);
  return misses.length ? html`<p class="sumrow near"><b class="badge">見通し</b><span>残りも献立どおりでも外れる項目：${misses.slice(0, 4).map((x) => `${shortName(x.key)}（${x.label}）`).join('・')}${misses.length > 4 && `・ほか${misses.length - 4}項目`}</span></p>`
    : html`<p class="sumrow ok"><b class="badge">見通し</b><span>残りも献立どおりなら、13項目すべてが目安に入ります</span></p>`;
}
/** 1品の栄養。1食分の目安（1日の3分の1）と比べる。 */
function dishBlock(nv, open = false) {
  const req = reqFor(today());
  return html`<div class="radarbox" data-chart="${keepChart({ nv, req, dish: true })}">${radar(nv, req, { dish: true })}${radarLegend(true)}
    <details class="figures" ${open && 'open'}><summary>数値で見る</summary>${nutrientTable(nv)}</details></div>`;
}
/** 直近1週間（昨日まで）で不足しがちな栄養素。 */
function weekCard() {
  const base = today();
  const dates = Array.from({ length: 7 }, (_, i) => shift(base, -1 - i));
  const w = weeklyShortages(state.records, dates, reqFor);
  const head = html`<h2>1週間で不足しがち</h2>`;
  if (!w.days) return html`<section class="block"><div class="head">${head}</div><p class="calm">昨日までの1週間の記録がたまると、ここに不足しがちな栄養素が出ます。</p></section>`;
  if (!w.items.length) return html`<section class="block"><div class="head">${head}</div><p class="calm">昨日までの1週間（記録${w.days}日分）で、続けて足りない栄養素はありませんでした。</p></section>`;
  const foods = candidates([], state.settings.exclude);
  const req = reqFor(base);
  return html`<section class="block"><div class="head">${head}</div>
    <p class="lead">昨日までの7日間のうち、記録がある${w.days}日分を見ています。</p>
    <ul class="weeklist">${w.items.map((x) => {
      const rich = richFoods(x.key, foods, req);
      return html`<li><div class="wk-top"><b>${NUTRIENT[x.key].label}</b><span>${w.days}日中 <b>${x.short}日</b> 不足${x.missing && 'かも'}</span></div>
        <div class="wk-bar" role="img" aria-label="平均で目安の${Math.round(x.ratio * 100)}%"><i style="width:${Math.min(100, x.ratio * 100).toFixed(0)}%"></i></div>
        <p>平均で目安の${Math.round(x.ratio * 100)}%${rich.length > 0 && html`。とりやすい食材は${rich.map((f) => f.family).join('、')}`}</p></li>`;
    })}</ul><p class="fine">半分以上の日で目安に届かなかったものを出しています。記録し忘れた食事があると、実際より少なく出ます。</p></section>`;
}
/** 直近1週間の不足は、今日の画面では1行だけにして、詳しくは「ふりかえり」で見せる。 */
function weekLine() {
  const w = weeklyShortages(state.records, Array.from({ length: 7 }, (_, i) => shift(today(), -1 - i)), reqFor);
  return w.items.length > 0 && html`<a class="planlink" href="#/review"><b>1週間で不足しがち</b><span>${w.items.slice(0, 3).map((x) => shortName(x.key)).join('・')}${w.items.length > 3 && `・ほか${w.items.length - 3}項目`}</span></a>`;
}
/** 今日の画面でのひとこと。 */
function dayTalk(nv, req, { empty, isToday, menu, plan }) {
  if (plan) {
    if (empty) return buddy('menu', '今日の献立はできてるよ。食べたら「食べた」を押してね。');
    const ok = okCount(plan.nv, req);
    return buddy('hello', ok === 13 ? '記録できたね。残りも献立どおりなら、栄養がそろうよ。' : `記録できたね。残りも献立どおりなら、13項目のうち${ok}項目が目安に入るよ。`);
  }
  if (empty && isToday && !menu) return buddy('menu', '献立係のかぶまるだよ。これからのごはんを、いっしょに決めよう。');
  if (empty) return isToday ? buddy('hungry', '今日はまだ記録がないよ。食べたものを教えてね。') : buddy('note', 'この日は記録がないよ。思い出したらあとからでも追加できるよ。');
  const js = NUTRIENTS.map((n) => ({ key: n.key, ...judge(n.key, req[n.key], nv) }));
  const over = js.filter((j) => j.level === 'over');
  const short = js.filter((j) => (j.level === 'low' || j.level === 'near') && j.key !== 'energy').sort((a, b) => a.ratio - b.ratio);
  if (over.length) return buddy('worry', `${over.slice(0, 2).map((j) => shortName(j.key)).join('と')}がちょっと多めかも。${isToday ? '次の食事で調整しよう。' : '数日の平均で整えれば大丈夫。'}`);
  if (js.every((j) => j.level === 'ok')) return buddy('happy', '13項目ぜんぶ達成！とってもいいバランスだよ。');
  if (!short.length) return buddy('hello', 'いい調子。カロリーがもう少しあるとちょうどいいよ。');
  const names = short.slice(0, 2).map((j) => shortName(j.key)).join('と');
  return buddy('hello', isToday ? `${short.length > 6 ? '記録できたね。このあとの食事で' : 'いい調子。あとは'}${names}がとれるといいね。` : `この日は${names}が少なめだったみたい。`);
}

// ---- コース ----
/** 今日の画面に出す、コースの進み具合。 */
function courseCard(recs, req) {
  const c = courseNow();
  const nv = sum(recs.map((r) => r.nv));
  const head = html`<div class="head"><h2>${COURSES[c.course].name}コース</h2><a class="mini" href="#/course">コースを変える</a></div>`;
  const bar = (key, goal) => html`<div class="wk-bar course-bar" aria-hidden="true"><i style="width:${Math.min(100, (nv.v[key] / goal) * 100).toFixed(0)}%"></i></div>`;
  if (c.course === 'health') return html`<section class="block course">${head}${c.reason && html`<p class="note">${reasonText(c)}</p>`}</section>`;
  const { target, max } = req.energy;
  const e = nv.v.energy;
  const p = nv.v.protein;
  const left = Math.round(target) - Math.round(e);
  return html`<section class="block course">${head}
    <div class="cgoal"><span>カロリー</span><b>${fmt('energy', e)}<small> / ${fmt('energy', target)}</small></b><em>${left > 0 ? `あと ${left.toLocaleString('ja-JP')} kcal` : e > max ? '目安を超えました' : '目標に届きました'}</em></div>${bar('energy', target)}
    <div class="cgoal"><span>たんぱく質</span><b>${fmt('protein', p)}<small> / ${fmt('protein', req.protein.target)} g</small></b><em>${judge('protein', req.protein, nv).level === 'ok' ? '達成' : diffText('protein', req.protein, nv, judge('protein', req.protein, nv))}</em></div>${bar('protein', req.protein.target)}
    <ul class="bymeal" aria-label="食事ごとのたんぱく質">${MEALS.map(([k, l]) => html`<li><span>${l}</span><b>${fmt('protein', sum(recs.filter((r) => r.meal === k).map((r) => r.nv)).v.protein)}g</b></li>`)}</ul>
    <p class="fine">${c.course === 'diet' ? '食べる量を目標よりさらに減らす必要はありません。' : 'たんぱく質は1食にまとめず、朝・昼・夕に分けてとるのがおすすめです。'}体重が変わったら<a href="#/profile">プロフィール</a>を直すと、目標も変わります。</p></section>`;
}
const reasonText = (c) => (c.reason === 'thin'
  ? `いまの体格（BMI ${c.bmi.toFixed(1)}）は、年齢に合った目標の範囲（${c.low.toFixed(1)}〜${c.high.toFixed(1)}）の下限以下です。これ以上やせると体に負担がかかるため、ダイエットコースは使えません。`
  : '身長が未入力のため、健康管理コースの目標で計算しています。');
function viewCourse() {
  const p = person(today());
  const o = state.settings.overrides;
  const now = courseNow();
  const manual = ['energy', 'protein'].filter((k) => o[k] !== undefined);
  view.innerHTML = html`<header class="topbar"><a href="${ui.courseFrom ?? '#/settings'}" class="back">‹ 戻る</a><h1>コース</h1><span></span></header>
    ${buddy('think', '目的に合うコースを選んでね。目標と、ぼくが作る献立が変わるよ。')}
    ${!p.height && html`<form id="height" class="heightform" novalidate><label class="field"><span>身長（cm）</span><input name="height" inputmode="decimal" autocomplete="off"></label><button class="primary">保存</button>
      <p class="fine">ダイエットと筋トレは、体格に合う目標を計算するために身長が必要です。</p><p class="error" id="err" role="alert"></p></form>`}
    <ul class="courses">${Object.entries(COURSES).map(([key, c]) => {
      const s = courseNow(key);
      const usable = s.course === key;
      const r = requirements({ ...p, course: key }, o);
      const on = now.course === key;
      return html`<li class="${on && 'on'}"><h2>${c.name}${on && html`<span class="kind">いまのコース</span>`}</h2><p>${c.lead}</p>
        ${usable && html`<dl><div><dt>カロリー</dt><dd>${fmt('energy', r.energy.target)} kcal</dd></div><div><dt>たんぱく質</dt><dd>${fmt('protein', r.protein.target)} g</dd></div></dl>`}
        ${key === 'diet' && usable && s.bmi <= s.high && html`<p class="fine">いまの体格（BMI ${s.bmi.toFixed(1)}）は、すでに目標の範囲（${s.low.toFixed(1)}〜${s.high.toFixed(1)}）に入っています。下限に近づくほど、減らすカロリーは小さくなります。</p>`}
        ${key === 'muscle' && usable && s.bmi > s.high && html`<p class="fine">いまの体格（BMI ${s.bmi.toFixed(1)}）では、カロリーは増やさず、たんぱく質だけ多めにします。</p>`}
        ${s.reason === 'thin' && html`<p class="fine">${reasonText(s)}</p>`}
        ${!on && usable && html`<button type="button" class="secondary" data-act="course" data-course="${key}">このコースにする</button>`}</li>`;
    })}</ul>
    ${manual.length > 0 && html`<p class="note">${manual.map((k) => NUTRIENT[k].label).join('と')}は設定で手動にした値を使っているため、コースを変えても変わりません。自動に戻すには<a href="#/settings">設定</a>の「1日の必要量」を開いてください。</p>`}
    <p class="fine">変わるのはカロリー・たんぱく質・脂質・炭水化物の目標です。ビタミンやカルシウムなどは、どのコースも同じです。減らす・増やす割合は、このアプリで決めた目安です。筋肉をつけるには、食事に加えて筋力トレーニングが必要です。</p>
    <p class="note">妊娠中・授乳中の方、腎臓病・糖尿病などで治療中の方、摂食障害のある方は、ダイエット・筋トレコースを使わず、医師や管理栄養士に相談してください。</p>`;
  const form = $('#height');
  if (form) form.onsubmit = guard(async (e) => {
    e.preventDefault();
    const h = parseNum(form.elements.height.value);
    if (!(h >= 100 && h <= 250)) { $('#err').textContent = HEIGHT_ERROR; form.elements.height.focus(); return; }
    await saveKv('profile', { ...state.profile, height: h });
    render(true); toast('身長を保存しました');
  });
}
const HEIGHT_ERROR = '身長は100〜250cmの数字で入れてください。';

function recommendCard(total, req) {
  const own = state.recipes;
  const r = recommend({ candidates: candidates(own, state.settings.exclude), total, req });
  let body;
  if (r.state === 'energyReached') body = html`<p class="calm">今日のカロリーは足りています。足りない栄養素は、明日以降で補えば大丈夫です。</p>`;
  else if (r.state === 'allMet') body = html`<p class="calm">足りない栄養素はありません。</p>`;
  else if (r.state === 'none') body = html`<p class="calm">食塩やカロリーの範囲内で、いま足せるものが見つかりませんでした。明日以降で補えば大丈夫です。</p>`;
  else body = html`<p class="lead">${r.short.map((s) => NUTRIENT[s.key].label).join('・')}を補える、1回分の量です。</p>
    <ul class="rows">${r.items.map((c) => {
      const t = resolve(c.kind, c.id);
      const label = c.kind === 'food' ? servingText(t) : '1人前';
      return html`<li class="row"><button type="button" class="row-main" data-act="pick" data-ref="${refKey(c.kind, c.id)}">
        <span class="row-name">${c.name}</span><span class="row-sub">${label}・${fmt('energy', c.nv.v.energy)} kcal</span>
        <span class="covers">${c.covers.map((x) => html`<em>${NUTRIENT[x.key].label} ${Math.round(x.share * 100)}%</em>`)}</span></button>
        <button type="button" class="plus" data-act="quick-rec" data-ref="${refKey(c.kind, c.id)}" aria-label="${c.name}を記録に追加">＋</button></li>`;
    })}</ul><p class="fine">％は1日の必要量に対する割合です。「生」は加熱する前の重さで、肉・魚・卵などは十分に火を通してください。</p>`;
  return html`<section class="block"><h2>今日のおすすめ</h2>${body}</section>`;
}
const servingText = (t) => (t.unit === 'g' ? `${t.amount}g` : `${amountText(t.amount, t.unit)}（${Number((t.amount * t.units.find(([u]) => u === t.unit)[1]).toFixed(1))}g）`);

/** 今日の献立。まとめて作った献立に今日の分があればそれを、なければ今日作った1日分を使う。 */
function todayMenu() {
  const d = weekDays().find((x) => x.date === today());
  if (d) return { meals: d.meals, done: (m) => dayAdded(d, m), href: '#/week', act: 'week-add', shop: '#/shop/week' };
  if (state.plan?.date === today()) return { meals: planMeals(), done: isAdded, href: '#/plan', act: 'plan-add', shop: '#/shop' };
  return null;
}
/** 献立の品名。ごはんは毎食のように入るので、ほかの品があるときは省く。 */
function dishNames(items) {
  const names = items.map((x) => resolve(x.kind, x.id).name.replace(/（.*）$/, ''));
  const rest = names.filter((n) => n !== 'ごはん');
  return (rest.length ? rest : names).join('、');
}
function menuCard(menu, recs) {
  const next = PLAN_MEALS.find((m) => m !== 'snack' && menu.meals[m].length && !recs.some((r) => r.meal === m)) ?? 'snack';
  return html`<section class="block card"><div class="head"><h2>今日の献立</h2><a class="mini" href="${menu.href}">作り方・引き直す</a></div>
    <ul class="tmenu">${PLAN_MEALS.filter((m) => menu.meals[m].length).map((m) => {
      const items = menu.meals[m], done = menu.done(m), other = !done && isReplaced(recs, menu.meals, m);
      return html`<li><b>${mealName(m)}</b><div><span class="row-name">${dishNames(items)}</span><span class="row-sub">${other ? 'ほかのものを記録ずみ' : html`${fmt('energy', sum(items.map((x) => compute(resolve(x.kind, x.id), x.amount, x.unit))).v.energy)} kcal${!done && mealMinutes(items)}`}</span></div>
        ${done ? html`<span class="done">✓ 食べた</span>` : html`<button type="button" class="ate-btn ${other && 'sub'}" data-act="${menu.act}" data-date="${today()}" data-meal="${m}" aria-label="${mealName(m)}の献立を食べた">食べた</button>`}</li>`;
    })}</ul>
    <div class="pair"><a class="secondary" href="#/add/${next}">ほかのものを食べた</a><a class="secondary" href="${menu.shop}">買い物リスト</a></div></section>`;
}
/** 今日の献立がないとき。献立を作らず、記録だけでも使える。 */
function inviteCard() {
  const days = weekDays();
  const soon = days[0]?.date > today();
  return html`<section class="block card invite"><h2>${soon ? `献立は${dateLabel(days[0].date)}から` : days.length ? '次のごはんを決めよう' : TAGLINE.map((x) => html`<span>${x}</span>`)}</h2>
    <p class="lead">${soon ? '今日の分は、1日分だけ作ることもできます。' : 'あなたの必要量に合わせて1〜7日分の献立を作り、買うものもメモにまとめます。'}</p>
    ${soon ? html`<a class="primary" href="#/plan">今日の分だけ作る</a><a class="secondary" href="#/week">作った献立を見る</a>` : html`<a class="primary" href="#/week">献立を作る</a>`}
    <a class="link" href="#/add/${mealByClock()}">食べたものだけ記録する</a></section>`;
}

function viewToday() {
  const avg = ui.mode === 'avg';
  const recs = recordsOn(ui.date);
  const dates = Array.from({ length: 7 }, (_, i) => shift(ui.date, -i));
  const week = averageOfDays(state.records, dates);
  const nv = avg ? week.total : sum(recs.map((r) => r.nv));
  const req = reqFor(ui.date);
  const isToday = ui.date === today();
  const empty = avg ? week.days === 0 : recs.length === 0;
  const menu = isToday && todayMenu();
  const plan = !avg && menu ? withPlan(recs, menu.meals, menu.done) : null;
  view.innerHTML = html`
    <header class="datebar">
      <button type="button" data-act="day" data-n="-1" aria-label="前の日">‹</button>
      <h1><label>${isToday && html`<small>今日</small>`}${dateLabel(ui.date)}<input type="date" id="date" value="${ui.date}" max="${today()}" aria-label="日付を選ぶ"></label></h1>
      <button type="button" data-act="day" data-n="1" aria-label="次の日" ${isToday && 'disabled'}>›</button>
    </header>
    ${avg ? buddy('note', empty ? '記録がたまると、1週間の平均が見られるよ。' : `${week.days}日分の平均だよ。1日ずつより、こっちが大事。`) : dayTalk(nv, req, { empty, isToday, menu, plan })}
    ${isToday ? (menu ? menuCard(menu, recs) : inviteCard()) : html`<div class="addbar" role="group" aria-label="食事を追加">${MEALS.map(([k, l]) => html`<a href="#/add/${k}"><span aria-hidden="true">＋</span>${l}<span class="sr">を追加</span></a>`)}</div>`}
    <section class="block">
      <div class="head"><h2>${isToday ? '今日' : 'この日'}の栄養</h2>
        <div class="seg" role="group" aria-label="表示の切り替え">
          <button type="button" data-act="mode" data-mode="day" aria-pressed="${!avg}">${isToday ? '今日' : 'この日'}</button>
          <button type="button" data-act="mode" data-mode="avg" aria-pressed="${avg}">7日平均</button></div></div>
      ${avg && html`<p class="lead">${dateLabel(dates[6])}からの7日間のうち、記録がある${week.days}日分の平均です。</p>`}
      ${plan && html`<p class="prog">${!empty && html`いま <b>${okCount(nv, req)}</b> / 13項目 <span aria-hidden="true">→</span> `}献立どおり食べると <b class="to">${okCount(plan.nv, req)}</b> / 13項目</p>`}
      ${statusBlock(nv, req, { empty, plan: plan?.nv })}
      ${!avg && html`<p class="fine">必要量は毎日の習慣に対する目安です。1日だけで判断せず、7日平均も見てください。</p>`}
    </section>
    ${isToday && (courseNow().course !== 'health' || courseNow().reason) && courseCard(recs, req)}
    ${isToday && !empty && !(menu && withPlan(recs, menu.meals, menu.done)) && recommendCard(sum(recs.map((r) => r.nv)), req)}
    <section class="block"><h2>${isToday ? '今日' : 'この日'}食べたもの</h2>
      ${MEALS.map(([k, l]) => {
        const list = recs.filter((r) => r.meal === k);
        return html`<div class="meal"><h3>${l}${list.length > 0 && html`<small>${fmt('energy', sum(list.map((r) => r.nv)).v.energy)} kcal</small>`}<a href="#/add/${k}">追加</a></h3>
          ${list.length > 0 && html`<ul class="rows">${list.map((r) => html`<li class="row"><button type="button" class="row-main" data-act="edit-record" data-id="${r.id}">
            <span class="row-name">${r.name}</span><span class="row-sub">${amountText(r.amount, r.unit)}・${energyText(r.nv)}</span></button></li>`)}</ul>`}</div>`;
      })}
    </section>
    ${isToday && weekLine()}`;
}
const energyText = (nv) => (nv.m.includes('energy') && nv.v.energy === 0 ? 'カロリーのデータなし' : `${fmt('energy', nv.v.energy)} kcal`);

// ---- 食事の追加 ----
let index;
const rebuildIndex = () => {
  index = buildIndex([
    ...state.recipes.map((r) => ({ kind: 'recipe', id: r.id, name: r.name })),
    ...state.products.map((p) => ({ kind: 'product', id: p.id, name: p.name })),
    ...FOODS.map((f) => ({ kind: 'food', id: f.id, name: f.name, alias: f.alias })),
    ...STANDARD_RECIPES.map((r) => ({ kind: 'recipe', id: r.id, name: r.name, alias: r.alias })),
  ]);
};
const KIND = { recipe: '献立', product: '市販品' };
function pickRow(kind, id, amount, unit) {
  const t = resolve(kind, id);
  if (!t) return '';
  const a = amount ?? t.amount;
  const u = amount == null ? t.unit : unit;
  const key = refKey(kind, id);
  const fav = state.settings.favorites.includes(key);
  return html`<li class="row"><button type="button" class="row-main" data-act="pick" data-ref="${key}" data-amount="${a}" data-unit="${u}">
      <span class="row-name">${t.name}${KIND[kind] && html`<span class="kind">${KIND[kind]}</span>`}</span>
      <span class="row-sub">${amountText(a, u)}・${energyText(compute(t, a, u))}</span></button>
    <button type="button" class="star" data-act="fav" data-ref="${key}" aria-pressed="${fav}" aria-label="${t.name}をお気に入りにする">${fav ? '★' : '☆'}</button>
    <button type="button" class="plus" data-act="quick" data-ref="${key}" data-amount="${a}" data-unit="${u}" aria-label="${t.name}を${amountText(a, u)}追加">＋</button></li>`;
}
function addResults() {
  if (ui.query.trim()) {
    const hits = search(index, ui.query);
    return hits.length ? html`<ul class="rows">${hits.map((h) => pickRow(h.kind, h.id))}</ul>`
      : html`<p class="calm">「${ui.query}」は見つかりませんでした。別の呼び方で探すか、市販品として手入力できます。</p>`;
  }
  const hist = history();
  const favs = state.settings.favorites.map((k) => k.split(/:(.*)/s)).filter(([k, id]) => resolve(k, id));
  const last = new Map(hist.map((r) => [refKey(r.kind, r.refId), r]));
  const usable = (r) => resolve(r.kind, r.refId).units.some(([u]) => u === r.unit);
  return html`
    <h2>最近使ったもの</h2>${hist.length ? html`<ul class="rows">${hist.map((r) => (usable(r) ? pickRow(r.kind, r.refId, r.amount, r.unit) : pickRow(r.kind, r.refId)))}</ul>` : html`<p class="calm">記録すると、ここからすぐ追加できるようになります。</p>`}
    <h2>お気に入り</h2>${favs.length ? html`<ul class="rows">${favs.map(([k, id]) => { const r = last.get(refKey(k, id)); return r && usable(r) ? pickRow(k, id, r.amount, r.unit) : pickRow(k, id); })}</ul>` : html`<p class="calm">☆を押したものが、ここに並びます。</p>`}`;
}
function viewAdd(meal) {
  ui.meal = MEALS.some(([k]) => k === meal) ? meal : 'snack';
  rebuildIndex();
  view.innerHTML = html`
    <header class="topbar"><a href="#/today" class="back">‹ 戻る</a><h1>食事の追加</h1><span></span></header>
    ${buddy('eat', `${dateLabel(ui.date)}に食べたものを選んでね。`)}
    <div class="seg wide" role="group" aria-label="食事の区分">${MEALS.map(([k, l]) => html`<button type="button" data-act="meal" data-meal="${k}" aria-pressed="${k === ui.meal}">${l}</button>`)}</div>
    <input type="search" id="q" value="${ui.query}" placeholder="食材・献立の名前で探す" aria-label="食材・献立の名前で探す" autocomplete="off" enterkeyhint="search">
    <div class="pair cam"><button type="button" class="secondary" data-act="camera" data-kind="photo">料理を撮る</button><button type="button" class="secondary" data-act="camera" data-kind="label">栄養成分表示を撮る</button></div>
    <button type="button" class="link" data-act="new-product">見つからない市販品を手入力する</button>
    <section class="block" id="results">${addResults()}</section>`;
}

// ---- シート ----
function openSheet(content) {
  sheet.innerHTML = html`<div class="sheet-body">${content}</div>`;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
const closeSheet = () => sheet.open && sheet.close();
const parseNum = (s) => {
  const t = String(s).normalize('NFKC').replace(/,/g, '').trim();
  return /^\d*\.?\d+$|^\d+\.$/.test(t) ? Number(t) : NaN;
};
const nutrientTable = (nv) => html`<dl class="nutri">${NUTRIENTS.map((n) => {
  const miss = nv.m.includes(n.key);
  return html`<div><dt>${n.label}</dt><dd>${miss && nv.v[n.key] === 0 ? html`<span class="partial">データなし</span>` : html`${fmt(n.key, nv.v[n.key])} ${n.unit}${miss && html` ${partial}`}`}</dd></div>`;
})}</dl>`;

/** 量の入力。target は resolve() の結果か、保存ずみの記録。 */
function amountSheet(target, { amount, unit, meal, record }) {
  openSheet(html`<form data-form="amount" novalidate>
    <h2>${target.name}</h2>${target.food && html`<p class="fine">成分表の食品名: ${target.food.official}</p>`}
    <div class="amount"><button type="button" data-act="step" data-n="-1" aria-label="減らす">−</button>
      <input name="amount" inputmode="decimal" value="${Number(amount.toFixed(3))}" aria-label="量">
      <button type="button" data-act="step" data-n="1" aria-label="増やす">＋</button>
      <select name="unit" aria-label="単位">${target.units.map(([u, g]) => html`<option value="${u}" ${u === unit && 'selected'}>${u}${target.kind === 'food' && u !== 'g' ? `（${g}g）` : ''}</option>`)}</select></div>
    ${target.kind === 'food' && html`<p class="fine">重さは、皮や芯を除いた食べる部分の目安です。</p>`}
    <div class="seg wide" role="group" aria-label="食事の区分">${MEALS.map(([k, l]) => html`<label><input type="radio" name="meal" value="${k}" ${k === meal && 'checked'}><span>${l}</span></label>`)}</div>
    <div id="preview"></div><p class="error" id="err" role="alert"></p>
    <button class="primary">${record ? '変更を保存' : '追加する'}</button>
    ${record ? html`<button type="button" class="danger" data-act="del-record" data-id="${record.id}">この記録を削除</button>`
      : target.product && html`<button type="button" class="link" data-act="edit-product" data-id="${target.id}">この市販品を編集する</button>`}
    <button type="button" class="link" data-act="close">閉じる</button></form>`);
  const form = $('form', sheet);
  const preview = () => {
    const a = parseNum(form.amount.value);
    $('#preview').innerHTML = a > 0 ? dishBlock(compute(target, a, form.unit.value), $('#preview details')?.open) : html``;
  };
  let prevUnit = unit;
  form.unit.onchange = () => {
    // 単位を変えたときは、同じ重さになるように量を直さず、g⇔個の入れ間違いを防ぐため1回分に戻す
    const g = target.units.find(([u]) => u === form.unit.value)[1];
    const a = parseNum(form.amount.value);
    const gPrev = target.units.find(([u]) => u === prevUnit)[1];
    if (a > 0) form.amount.value = form.unit.value === 'g' ? Number((a * gPrev).toFixed(1)) : Math.max(0.5, Math.round(((a * gPrev) / g) * 2) / 2);
    prevUnit = form.unit.value;
    preview();
  };
  form.amount.oninput = preview;
  preview();
  form.onsubmit = guard(async (e) => {
    e.preventDefault();
    const a = parseNum(form.amount.value);
    if (!(a > 0) || a > 100000) { $('#err').textContent = '量は0より大きい数字で入れてください。'; form.amount.focus(); return; }
    const opt = { meal: form.meal.value, amount: a, unit: form.unit.value };
    if (record) {
      await put('records', editRecord(record, opt));
      closeSheet(); render(true); toast('変更しました');
    } else {
      closeSheet();
      await addRecord(target, opt);
    }
  });
}
async function addRecord(target, { meal, amount, unit }) {
  const rec = makeRecord(target, { date: ui.date, meal, amount, unit });
  await put('records', rec);
  navigator.storage?.persist?.().catch(() => {});
  if (location.hash.startsWith('#/add')) refreshResults();
  else render(true);
  toast(`${mealName(meal)}に「${target.name}」を追加しました`, { label: '取り消す', run: guard(async () => {
    await remove('records', rec.id);
    if (location.hash.startsWith('#/add')) refreshResults(); else render(true);
  }) });
}
const refreshResults = () => { const el = $('#results'); if (el) el.innerHTML = addResults(); };
const parseRef = (el) => el.dataset.ref.split(/:(.*)/s);
const mealByClock = () => { const h = new Date().getHours(); return h < 4 ? 'snack' : h < 10 ? 'breakfast' : h < 15 ? 'lunch' : h < 17 ? 'snack' : 'dinner'; };

// ---- カメラ ----
const doubt = ({ values, check }, key) => (values[key] === undefined ? (['energy', 'protein', 'fat', 'carb', 'salt'].includes(key) ? '読めず' : '') : check.includes(key) ? '要確認' : '');
const scanNote = ({ basis, check }) => html`
  <p class="note">読み取りは間違うことがあります。<b>パッケージの数字と見比べて</b>、違うところを直してください。${check.length > 0 && '「要確認」は、とくに読み違いの可能性がある項目です。'}「読めず」の項目と商品名は、手で入れてください。</p>
  <p class="lead">${basis ? `表示の単位: ${basis.text}` : '何グラム・何個あたりの表示かは読み取れませんでした。'}</p>
  ${basis?.grams && !basis.portion ? html`<label class="field short"><span>1食に食べる重さ（g）</span><input name="serving" inputmode="decimal" value="${basis.grams}"></label><p class="fine">重さを変えると、下の値も計算し直します。</p>`
    : html`<p class="fine">下の値を「1食」として保存します。2個食べたときなどは、次の画面で量を変えられます。</p>`}`;
const CAMERA = {
  photo: { title: '料理を撮る', lead: '料理を1品ずつ、真ん中に大きく撮ってください。似ている料理の候補を出します。', limit: '候補は外れることがあり、量は写真からわかりません。選んだあとで、量を合わせてください。' },
  label: { title: '栄養成分表示を撮る', lead: 'パッケージの栄養成分表示を、明るい場所で正面から大きく撮ってください。', limit: '読み取った数字は、保存する前に確認できます。' },
};
let scanning = null; // 解析中に閉じたら、そこでやめる
sheet.addEventListener('close', () => scanning?.abort());
function cameraSheet(kind, error) {
  scanning?.abort();
  const t = CAMERA[kind];
  const input = (label, cls, capture) => html`<label class="${cls} file"><input type="file" accept="image/*" ${capture && 'capture=environment'}><span>${label}</span></label>`;
  openSheet(html`<h2>${t.title}</h2><p class="lead">${t.lead}</p>${error && html`<p class="error" role="alert">${error}</p>`}
    ${input('カメラで撮る', 'primary', true)}${input('写真から選ぶ', 'secondary', false)}
    <p class="fine">写真はこの端末の中だけで解析し、外部に送らず、保存もしません。${t.limit}</p>
    ${!IN_APP && html`<p class="fine">初めて使うときだけ、解析用のデータ（約${DOWNLOAD[kind]}MB）をダウンロードします。Wi-Fiでの利用がおすすめです。</p>`}
    <button type="button" class="link" data-act="close">閉じる</button>`);
  sheet.querySelectorAll('input[type=file]').forEach((el) => { el.onchange = () => el.files[0] && scan(kind, el.files[0]); });
}
async function scan(kind, file) {
  const run = scanning = new AbortController();
  try {
    const photo = await loadPhoto(file);
    if (run.signal.aborted) return;
    if (kind === 'label') return cropSheet(photo, run);
    const wait = waitSheet('料理を調べています');
    const found = await judgePhoto(photo, { onProgress: wait, signal: run.signal });
    if (!run.signal.aborted) foundSheet(found);
  } catch (e) { scanFailed(kind, e, run); }
}
function scanFailed(kind, e, run) {
  if (run.signal.aborted || e.name === 'AbortError') return;
  if (!(e instanceof CameraError)) console.error(e);
  cameraSheet(kind, e instanceof CameraError ? e.message : '解析できませんでした。もう一度お試しください。');
}
function waitSheet(title) {
  openSheet(html`<h2>${title}</h2><p class="lead" id="wait" role="status">準備しています…</p><progress id="bar" max="1"></progress>
    <button type="button" class="link" data-act="close">やめる</button>`);
  return (step, p) => {
    const el = $('#wait');
    if (!el) return;
    const text = step === 'read' ? '文字を読み取っています…' : p < 1 ? '解析用のデータを読み込んでいます…' : '写真を見ています…';
    if (el.textContent !== text) el.textContent = text;
    if (step === 'load' && p >= 1) $('#bar').removeAttribute('value'); else $('#bar').value = p;
  };
}
/** 読み取る範囲を指で囲む。囲まなければ写真全体を読む。 */
function cropSheet(photo, run) {
  openSheet(html`<h2>表示の部分を囲む</h2><p class="lead">栄養成分表示だけを、指でななめになぞって囲んでください。</p>
    <canvas id="crop" aria-label="撮った写真。囲まないときは全体を読み取ります"></canvas>
    <button type="button" class="primary" id="read">全体を読み取る</button><button type="button" class="link" data-act="camera" data-kind="label">撮り直す</button>`);
  const c = $('#crop'), g = c.getContext('2d'), s = Math.min(1, 1000 / Math.max(photo.width, photo.height));
  c.width = Math.round(photo.width * s); c.height = Math.round(photo.height * s);
  let box = null, from = null;
  const draw = () => {
    g.drawImage(photo, 0, 0, c.width, c.height);
    if (!box) return;
    g.fillStyle = 'rgba(0,0,0,.5)';
    g.fillRect(0, 0, c.width, box.y); g.fillRect(0, box.y + box.h, c.width, c.height); g.fillRect(0, box.y, box.x, box.h); g.fillRect(box.x + box.w, box.y, c.width, box.h);
    g.strokeStyle = '#fff'; g.lineWidth = Math.max(2, c.width / 200); g.strokeRect(box.x, box.y, box.w, box.h);
  };
  const point = (e) => { const r = c.getBoundingClientRect(); return [Math.max(0, Math.min(c.width, ((e.clientX - r.left) * c.width) / r.width)), Math.max(0, Math.min(c.height, ((e.clientY - r.top) * c.height) / r.height))]; };
  c.onpointerdown = (e) => { from = point(e); c.setPointerCapture(e.pointerId); };
  c.onpointermove = (e) => {
    if (!from) return;
    const [x, y] = point(e);
    box = { x: Math.min(x, from[0]), y: Math.min(y, from[1]), w: Math.abs(x - from[0]), h: Math.abs(y - from[1]) };
    draw();
  };
  c.onpointerup = c.onpointercancel = () => {
    from = null;
    if (box && (box.w < c.width * 0.08 || box.h < c.height * 0.03)) box = null; // 触れただけのときは全体に戻す
    draw();
    $('#read').textContent = box ? '囲んだところを読み取る' : '全体を読み取る';
  };
  draw();
  $('#read').onclick = async () => {
    const area = box ? { x: box.x / s, y: box.y / s, w: box.w / s, h: box.h / s } : { x: 0, y: 0, w: photo.width, h: photo.height };
    try {
      const r = await readLabel(photo, area, { onProgress: waitSheet('栄養成分表示を読み取っています'), signal: run.signal });
      if (run.signal.aborted) return;
      if (!Object.keys(r.values).length) throw new CameraError('数字を読み取れませんでした。表示を大きく、影が入らないように撮り直すか、囲む範囲を変えてお試しください。');
      productSheet(null, r);
    } catch (e) { scanFailed('label', e, run); }
  };
}
function foundSheet({ refs, food }) {
  const rows = refs.map((k) => resolve(...k.split(/:(.*)/s))).filter(Boolean);
  openSheet(html`<h2>${food ? '近い料理はどれですか？' : '料理を見つけられませんでした'}</h2>
    <p class="lead">${food ? '写真に近い順です。選ぶと、量を決めて記録できます。' : '料理が写っていないかもしれません。いちばん近いものを出しています。'}</p>
    <ul class="rows">${rows.map((t) => html`<li class="row"><button type="button" class="row-main" data-act="pick" data-ref="${refKey(t.kind, t.id)}"><span class="row-name">${t.name}</span><span class="row-sub">${amountText(t.amount, t.unit)}・${fmt('energy', compute(t, t.amount, t.unit).v.energy)} kcal</span></button></li>`)}</ul>
    <button type="button" class="secondary" data-act="camera-name">この中にない（名前で探す）</button>
    <button type="button" class="link" data-act="camera" data-kind="photo">撮り直す</button><button type="button" class="link" data-act="close">閉じる</button>`);
}

function productSheet(product, scan) {
  openSheet(html`<form data-form="product" novalidate>
    <h2>${product ? '市販品を編集' : scan ? '読み取った内容を確認' : '市販品を手入力'}</h2>
    ${scan ? scanNote(scan) : html`<p class="lead">パッケージの「1食あたり」の値を入れてください。書いていない項目は空欄のままにします（0とは区別します）。</p>`}
    <label class="field"><span>商品名</span><input name="name" maxlength="80" value="${product?.name ?? ''}" required></label>
    <div class="grid">${NUTRIENTS.map((n) => html`<label class="field ${scan && doubt(scan, n.key) && 'doubt'}"><span>${n.label}（${n.unit}）${scan && html`<em>${doubt(scan, n.key)}</em>`}</span><input name="${n.key}" inputmode="decimal" value="${product?.values[n.key] ?? scan?.values[n.key] ?? ''}"></label>`)}</div>
    <p class="error" id="err" role="alert"></p><button class="primary">${product ? '変更を保存' : '保存して量を選ぶ'}</button>
    ${product && html`<button type="button" class="danger" data-act="del-product" data-id="${product.id}">この市販品を削除</button>`}
    <button type="button" class="link" data-act="close">閉じる</button></form>`);
  const form = $('form', sheet);
  if (form.serving) {
    // 100gあたりの表示は、食べる重さに直す。手で直した項目は、直した値から計算する
    let last = scan.basis.grams;
    form.serving.onchange = () => {
      const g = parseNum(form.serving.value);
      if (!(g > 0) || g > 5000) { form.serving.value = last; return; }
      for (const n of NUTRIENTS) { const v = parseNum(form.elements[n.key].value); if (v >= 0) form.elements[n.key].value = Number(((v * g) / last).toFixed(3)); }
      last = g;
    };
  }
  form.onsubmit = guard(async (e) => {
    e.preventDefault();
    const name = form.elements.name.value.trim();
    const values = {};
    const fail = (msg, el) => { $('#err').textContent = msg; el.focus(); };
    if (!name) return fail('商品名を入れてください。', form.elements.name);
    for (const n of NUTRIENTS) {
      const raw = form.elements[n.key].value.trim();
      const v = raw === '' ? null : parseNum(raw);
      if (Number.isNaN(v)) return fail(`${n.label}は0以上の数字で入れてください。`, form.elements[n.key]);
      values[n.key] = v;
    }
    if (KEYS.every((k) => values[k] === null)) return fail('栄養素を1つ以上入れてください。', form.elements.energy);
    const p = { id: product?.id ?? newId(), name, values };
    await put('products', p);
    rebuildIndex(); refreshResults();
    if (product) { closeSheet(); toast('変更しました。これまでの記録の数値は変わりません'); } else amountSheet(resolve('product', p.id), { amount: 1, unit: '食', meal: ui.meal });
  });
}

// ---- ふりかえり ----
const shiftMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); return iso(new Date(y, m - 1 + n, 1)).slice(0, 7); };
function viewReview() {
  const now = today();
  ui.reviewDate ??= now;
  ui.month ??= ui.reviewDate.slice(0, 7);
  const totals = totalsByDate(state.records);
  const [y, m] = ui.month.split('-').map(Number);
  const first = new Date(y, m - 1, 1).getDay();
  const count = new Date(y, m, 0).getDate();
  const cells = [...Array(first).fill(null), ...Array.from({ length: count }, (_, i) => `${ui.month}-${String(i + 1).padStart(2, '0')}`)];
  const d = ui.reviewDate;
  const recs = recordsOn(d);
  const nv = totals.get(d);
  const req = reqFor(d);
  const ok = nv ? okCount(nv, req) : 0;
  const inMonth = [...totals.keys()].filter((x) => x.startsWith(ui.month)).length;
  view.innerHTML = html`<header class="topbar"><span></span><h1>ふりかえり</h1><span></span></header>
    ${buddy(!totals.size ? 'note' : ok >= 10 ? 'happy' : 'note', !totals.size ? '食べたものを記録すると、ここで毎日をふりかえれるよ。' : nv ? `${dateLabel(d)}は13項目のうち${ok}項目が目安に入っていたよ。` : `${y}年${m}月は${inMonth}日分の記録があるよ。日付を押してみてね。`)}
    <section class="block"><div class="calhead"><button type="button" data-act="review-month" data-n="-1" aria-label="前の月">‹</button><h2>${y}年${m}月</h2><button type="button" data-act="review-month" data-n="1" aria-label="次の月" ${ui.month >= now.slice(0, 7) && 'disabled'}>›</button></div>
      <div class="cal">${[...'日月火水木金土'].map((w) => html`<span class="dow">${w}</span>`)}${cells.map((c) => {
        if (!c) return html`<span></span>`;
        const t = totals.get(c);
        const n = t ? okCount(t, reqFor(c)) : null;
        return html`<button type="button" data-act="review-day" data-date="${c}" class="${t && `has lv${n >= 10 ? 3 : n >= 6 ? 2 : 1}`} ${c === now && 'is-today'}" aria-pressed="${c === d}" aria-label="${dateLabel(c)}${t ? `、13項目中${n}項目が目安の中` : '、記録なし'}" ${c > now && 'disabled'}><b>${+c.slice(8)}</b><small>${n ?? ''}</small></button>`;
      })}</div><p class="fine">日付の下の数字は、目安に入った項目の数です（13項目中）。</p></section>
    <section class="block"><div class="head"><h2>${dateLabel(d)}</h2><button type="button" class="mini" data-act="review-open">${recs.length ? '記録を直す' : '記録を追加'}</button></div>
      ${nv ? html`${statusBlock(nv, req)}
        <h3 class="ate">食べたもの</h3>${MEALS.map(([k, l]) => { const list = recs.filter((r) => r.meal === k); return list.length > 0 && html`<div class="atemeal"><b>${l}</b><ul>${list.map((r) => html`<li><span>${r.name}</span><small>${amountText(r.amount, r.unit)}・${energyText(r.nv)}</small></li>`)}</ul></div>`; })}`
        : html`<p class="calm">この日の記録はありません。</p>`}</section>
    ${weekCard()}
    <p class="fine">過去の日の判定も、いまのコース・プロフィール・必要量で計算しています。</p>`;
}

// ---- 1日分の献立 ----
const excluded = () => state.settings.exclude;
/** 保存してある献立のうち、いまも使える品だけを返す。 */
const usableMeals = (meals) => Object.fromEntries(PLAN_MEALS.map((m) => [m, (meals[m] ?? []).filter((x) => resolve(x.kind, x.id)?.units.some(([u]) => u === x.unit))]));
const planMeals = () => state.plan && usableMeals(state.plan.meals);
/** いまの設定（必要量・除外・所要時間・コース）で、その日の献立を1日分作る。 */
const planOpts = (more = []) => ({ eats: PLAN_MEALS.filter((m) => state.settings.eats.includes(m) || more.includes(m)), excl: excluded(), maxMinutes: state.settings.planMax, snackMax: courseNow().course === 'diet' ? DIET_SNACK_MAX : undefined });
const buildDay = (date, keep, avoid, more) => makePlan({ req: reqFor(date), ...planOpts(more), keep, avoid });
/** 品が入っている食事。食べない食事は空になっている。 */
const filled = (meals) => PLAN_MEALS.filter((m) => meals[m].length);
const NO_PLAN = '条件に合う献立を作れませんでした。所要時間の上限をのばすか、設定で除外する食材を減らしてください';
async function newPlan(meal) {
  const old = planMeals();
  // 記録ずみの食事は変えない（二重の記録を防ぐ）。すべて記録ずみなら、新しく全部作る
  const done = old ? PLAN_MEALS.filter(isAdded) : [];
  const fixed = !old ? [] : meal ? PLAN_MEALS.filter((m) => m !== meal) : done.length < filled(old).length ? done : [];
  const keep = Object.fromEntries(fixed.map((m) => [m, old[m]]));
  const avoid = old ? PLAN_MEALS.filter((m) => !fixed.includes(m)).flatMap((m) => old[m]).map((x) => x.id) : [];
  const made = buildDay(today(), keep, avoid, meal ? [meal] : []);
  if (!made) { toast(NO_PLAN); return false; }
  const added = Object.fromEntries(fixed.filter((m) => done.includes(m)).map((m) => [m, state.plan.added[m]]));
  await saveKv('plan', { date: today(), meals: made.meals, added });
  // 1日分を食べ終えて次の献立にしたら、買い物のチェックもやり直す
  if (old && done.length === filled(old).length && !meal && state.shop) await saveKv('shop', { ...state.shop, bought: {} });
}
const isAdded = (m) => (state.plan?.added?.[m] ?? []).some((id) => state.records.some((r) => r.id === id && r.date === today()));
/** 献立の食事を date の記録に入れ、{ 食事: [記録の番号] } を返す。 */
async function addMeals(date, all, meals) {
  const added = {};
  const at = Date.now();
  for (const m of meals) {
    added[m] = [];
    for (const x of all[m]) {
      const rec = { ...makeRecord(resolve(x.kind, x.id), { date, meal: m, amount: x.amount, unit: x.unit }), at: at + Object.values(added).flat().length };
      await put('records', rec);
      added[m].push(rec.id);
    }
  }
  navigator.storage?.persist?.().catch(() => {});
  return added;
}
const addedToast = (date, added) => {
  const ids = Object.values(added).flat();
  toast(`${date === today() ? '今日' : dateLabel(date)}の記録に${ids.length}品を追加しました`, { label: '取り消す', run: guard(async () => { for (const id of ids) await remove('records', id); render(true); }) });
};
/** 献立を今日の記録に入れる。二重に入れないよう、記録ずみの食事は飛ばす。 */
async function recordPlan(meals) {
  const all = planMeals();
  const added = await addMeals(today(), all, meals.filter((k) => all[k].length && !isAdded(k)));
  await saveKv('plan', { ...state.plan, added: { ...state.plan.added, ...added } });
  render(true);
  addedToast(today(), added);
}

// ---- 何日分かの献立（1〜7日） ----
/** 献立を作ったときの条件。変わったら「作り直すと反映される」と知らせる。 */
const planTerms = () => JSON.stringify([state.settings.planMax ?? null, courseNow().course, state.settings.exclude, state.settings.overrides, ...(state.settings.eats.length < PLAN_MEALS.length ? [state.settings.eats] : [])]);
const weekDays = () => (state.week?.days ?? []).map((d) => ({ ...d, meals: usableMeals(d.meals) }));
const dayAdded = (d, m) => (d.added?.[m] ?? []).some((id) => state.records.some((r) => r.id === id && r.date === d.date));
/** 決まっている食事（keep）を残して、何日分かを同時に作る。plan: [{ date, keep, avoid }] */
const buildDays = (plan, more) => makeWeek({ days: plan.map((d) => ({ ...d, req: reqFor(d.date) })), ...planOpts(more) });
const idsOf = (meals, only = PLAN_MEALS) => only.flatMap((m) => meals[m]).map((x) => x.id);
/** start から、選んだ日数分を作る。すでに記録した食事と、start より前のこれからの日は、そのまま残す。 */
async function newWeek(start) {
  const old = weekDays();
  const before = [state.week, state.shop];
  // 前に作った分で、まだ食べていない日。材料は買ってあるはずなので、買い物リストには入れない
  const rest = (state.week?.days ?? []).filter((d) => d.date >= today() && d.date < start).map((d) => ({ ...d, had: true }));
  const plan = Array.from({ length: state.settings.days }, (_, i) => {
    const date = shift(start, i);
    const was = old.find((d) => d.date === date);
    const fixed = was ? PLAN_MEALS.filter((m) => dayAdded(was, m)) : [];
    const pickOf = (from) => Object.fromEntries(fixed.map((m) => [m, from[m]]));
    return { date, keep: was ? pickOf(was.meals) : {}, added: was ? pickOf(was.added) : {}, avoid: was ? idsOf(was.meals) : [] };
  });
  const made = buildDays([...rest.map((d) => ({ date: d.date, keep: usableMeals(d.meals) })), ...plan])?.slice(rest.length);
  if (!made) { toast(NO_PLAN); return; }
  const days = [...rest, ...plan.map(({ date, added }, i) => ({ date, meals: made[i], added }))];
  await saveKv('week', { days, terms: planTerms() });
  // 次の分に進んだら、買い物のチェックもやり直す
  if (state.shop && (old[0]?.date !== days[0].date || rest.length)) await saveKv('shop', { ...state.shop, weekBought: {} });
  ui.weekOpen = new Set([start]);
  render();
  if (old.length) toast(`${plan.length}日分を作りました`, { label: '元に戻す', run: guard(async () => { await saveKv('week', before[0]); await saveKv('shop', before[1]); render(true); }) });
}
/** まだ引き直せる食事。記録した食事と、過ぎた日、材料を買ってある前の献立は除く。 */
const openMeals = (d) => filled(d.meals).filter((m) => !dayAdded(d, m));
const redoable = (days) => days.filter((d) => d.date >= today() && !d.had && openMeals(d).length);
/** 引き直す。date がなければ全部の日、meal があればその1食だけ。押しまちがえても元に戻せる。 */
async function redoWeek(date, meal) {
  const before = state.week;
  const days = weekDays();
  const open = new Map((date ? days.filter((d) => d.date === date) : redoable(days)).map((d) => [d.date, PLAN_MEALS.filter((m) => (!meal || m === meal) && !dayAdded(d, m))]).filter(([, m]) => m.length));
  if (!open.size) return;
  // ほかの日の材料を使い回せるように、変えない日も渡す
  const made = buildDays(days.map((d) => (!open.has(d.date) ? { date: d.date, keep: d.meals }
    : { date: d.date, keep: Object.fromEntries(PLAN_MEALS.filter((m) => !open.get(d.date).includes(m)).map((m) => [m, d.meals[m]])), avoid: idsOf(d.meals, open.get(d.date)) })), meal ? [meal] : []);
  if (!made) { toast(NO_PLAN); return; }
  await saveKv('week', { ...before, terms: date ? before.terms : planTerms(), days: before.days.map((x, i) => (open.has(x.date) ? { ...x, meals: made[i], had: false } : x)) });
  render(true);
  redoneToast(date ? `${date === today() ? '今日' : dateLabel(date)}${meal ? `の${mealName(meal)}` : ''}を引き直しました` : `${open.size}日分を引き直しました`, async () => saveKv('week', before));
}
const redoneToast = (text, undo) => toast(text, { label: '元に戻す', run: guard(async () => { await undo(); render(true); }) });
async function recordDay(date, meal) {
  const d = weekDays().find((x) => x.date === date);
  const added = await addMeals(date, d.meals, PLAN_MEALS.filter((m) => (!meal || m === meal) && d.meals[m].length && !dayAdded(d, m)));
  await saveKv('week', { ...state.week, days: state.week.days.map((x) => (x.date === date ? { ...x, added: { ...x.added, ...added } } : x)) });
  render(true);
  addedToast(date, added);
}
/** 昼と夕の主な料理の名前。 */
const mainNames = (meals) => ['lunch', 'dinner'].flatMap((m) => meals[m]).filter((x) => x.kind === 'recipe' && ['main', 'dish'].includes(findRecipe(x.id).role)).map((x) => findRecipe(x.id).name).join('・');
function viewWeek() {
  ui.from = '#/week';
  const days = weekDays();
  const now = today();
  const over = days.length > 0 && days.at(-1).date < now;
  const top = html`<header class="topbar"><span></span><h1>献立</h1><span></span></header>`;
  const more = html`<nav class="more" aria-label="ほかの作り方"><a class="planlink" href="#/recipes"><b>料理を探す・登録する</b><span>作り方を見る、自分の献立を登録する</span></a></nav>`;
  const course = html`<p class="plancourse"><span>${COURSES[courseNow().course].name}コースの目標で作ります</span><a class="mini" href="#/course">変える</a></p>`;
  const make = (label, cls) => html`<div class="weekmake"><button type="button" class="${cls}" data-act="week-new" data-date="${now}">今日から${label}</button><button type="button" class="${cls}" data-act="week-new" data-date="${shift(now, 1)}">明日から${label}</button></div>`;
  if (!days.length || over) {
    view.innerHTML = html`${top}${buddy('menu', over ? '前の献立は終わったよ。次の分を作ろう。' : '何日分にする？買うものもメモにまとめるよ。')}
      <h2 class="tagline">${TAGLINE.map((x) => html`<span>${x}</span>`)}</h2>
      <p class="lead">1日ごとに必要量に合わせ、買う材料の種類が少なくなるように、同じ食材を使い回します。設定で除外した食材は使いません。</p>
      ${daysPicker()}${eatsPicker()}${limitPicker()}${course}${make('作る', 'primary')}${more}<p class="note plan-note">${NOTE}</p>`;
    return;
  }
  ui.weekOpen ??= new Set([days.some((d) => d.date === now) ? now : days[0].date]);
  const rows = days.map((d) => ({ d, nv: planTotal(d.meals), misses: planMisses(planTotal(d.meals), reqFor(d.date)) }));
  const good = rows.filter((r) => !r.misses.length).length;
  view.innerHTML = html`${top}${buddy('menu', good === rows.length ? `${rows.length > 1 ? `${rows.length}日とも、` : ''}13項目すべてが1日の目安に入る献立だよ。` : good ? `${rows.length}日のうち${good}日は、13項目すべてが目安に入ったよ。` : '目安に届かない項目があるよ。食べる時間や所要時間を増やすと、そろいやすくなるよ。')}
    ${redoPanel({ act: 'week-redo', label: redoable(days).length > 0 && '全部引き直す', shop: '#/shop/week',
    hint: '1日だけ・1食だけ変えたいときは、下の献立にある「引き直す」を押してください。「食べた」にした食事は変わりません。', stale: state.week.terms !== planTerms(),
    conds: html`${daysPicker()}${eatsPicker()}${limitPicker()}${course}<p class="fine">日数や始める日を変えるときは、こちらから作ってください。「食べた」にした食事は残ります。明日から作るときは、今日の献立も残ります。</p>${make(`${state.settings.days}日分作る`, 'secondary')}` })}
    ${rows.map(({ d, nv, misses }) => {
      const left = openMeals(d);
      const canAdd = d.date <= now; // まだ来ていない日は、食べた記録にできない
      const name = d.date === now ? '今日' : dateLabel(d.date);
      return html`<details class="weekday" data-day="${d.date}" ${ui.weekOpen.has(d.date) && 'open'}><summary><span><b>${dateLabel(d.date)}${d.date === now && html`<small>今日</small>`}</b><span class="row-sub">${mainNames(d.meals)}</span></span><span class="kcal"><b class="${misses.length ? 'part' : 'full'}">栄養 ${13 - misses.length}/13</b>${fmt('energy', nv.v.energy)} kcal</span></summary>
        ${left.length > 0 && html`<button type="button" class="secondary dayredo" data-act="week-redo" data-date="${d.date}">${REDO}${name}の献立を${left.length < filled(d.meals).length ? '、残りだけ' : '全部'}引き直す</button>`}
        ${misses.length > 0 && html`<p class="fine">目安から外れた項目：${misses.map((x) => `${NUTRIENT[x.key].label}（${x.label}）`).join('、')}</p>`}
        ${filled(d.meals).map((m) => mealBlock(m, d.meals[m], {
          change: !dayAdded(d, m) && redoButton('week-redo', d.date, m, `${name}の${mealName(m)}`),
          foot: dayAdded(d, m) ? html`<p class="done">✓ 食べた</p>` : canAdd && html`<button type="button" class="link" data-act="week-add" data-date="${d.date}" data-meal="${m}">${mealName(m)}の献立を食べた</button>`,
        }))}
        <details class="figures daychart"><summary>この日の栄養チャート</summary>${statusBlock(nv, reqFor(d.date))}</details>
        ${canAdd && left.length > 0 && html`<button type="button" class="primary" data-act="week-add" data-date="${d.date}">${left.length === filled(d.meals).length ? '1日分' : '残り'}をまとめて「食べた」にする</button>`}
      </details>`;
    })}
    ${days.at(-1).date <= shift(now, 1) && html`<section class="block card"><h2>続きを作る</h2><p class="fine">いまの献立は残したまま、${dateLabel(shift(days.at(-1).date, 1))}からの分を足します。買い物リストは、足した分だけになります。</p>${daysPicker()}<button type="button" class="primary" data-act="week-new" data-date="${shift(days.at(-1).date, 1)}">${state.settings.days}日分の続きを作る</button></section>`}
    ${more}
    <p class="fine">重さは食べる部分の目安で、「生」は加熱する前の重さです。ごはんとだしは用意してある前提です。肉・魚・卵などは十分に火を通してください。</p>
    <p class="note">${NOTE}</p>`;
}
const REDO = html`<svg class="redo-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12a7 7 0 1 1-2.200-5.100M19 4v4.500h-4.500"/></svg>`;
/** 献立のすぐ上に出す、引き直しの入口。 */
const redoPanel = ({ act, label, hint, stale, shop, conds }) => html`<section class="redo" aria-label="献立を変える"><h2>好みに合わないときは、引き直せるよ</h2>
  <div class="weekmake">${label && html`<button type="button" class="secondary" data-act="${act}">${REDO}${label}</button>`}<a class="primary" href="${shop}">これで買い物へ</a></div>
  ${label && html`<p class="fine">${hint}</p>`}${stale && html`<p class="note">条件を変えたので、いまの献立とは合っていません。引き直すと、新しい条件になります。</p>`}
  <details class="conds" ${ui.condOpen && 'open'}><summary>条件を変える</summary><div>${conds}</div></details></section>`;
const redoButton = (act, date, meal, name) => html`<button type="button" class="mini" data-act="${act}" ${date && html`data-date="${date}"`} data-meal="${meal}" aria-label="${name}だけ引き直す">${REDO}引き直す</button>`;
/** 1食分の献立の一覧。 */
const mealBlock = (m, items, { change, foot }) => html`<section class="block planmeal"><div class="head"><h2>${m === 'snack' ? mealName(m) : `${mealName(m)}食`}${items.length > 0 && html`<small>${fmt('energy', sum(items.map((x) => compute(resolve(x.kind, x.id), x.amount, x.unit))).v.energy)} kcal${mealMinutes(items)}</small>`}</h2>${change}</div>
  ${items.length ? html`<ul class="rows">${items.map((x) => {
    const t = resolve(x.kind, x.id);
    const inner = html`<span class="row-name">${t.name}</span><span class="row-sub">${x.kind === 'recipe' && html`<span class="time">${findRecipe(x.id).minutes}分</span>`}${planAmount(t, x)}・${energyText(compute(t, x.amount, x.unit))}</span>`;
    return html`<li class="row">${x.kind === 'recipe' ? html`<a class="row-main" href="#/recipe/${x.id}">${inner}</a><span class="go" aria-hidden="true">作り方 ›</span>` : html`<div class="row-main">${inner}</div>`}</li>`;
  })}</ul>${foot}` : html`<p class="calm">合う品が見つかりませんでした。</p>`}</section>`;

// ---- 1日分の献立の画面 ----
const LIMITS = [null, 10, 15, 20, 30, 45];
const daysPicker = () => html`<fieldset class="limit"><legend>何日分</legend><div class="chips even d7" role="group" aria-label="何日分">${[1, 2, 3, 4, 5, 6, 7].map((n) => html`<button type="button" data-act="plan-days" data-n="${n}" aria-pressed="${state.settings.days === n}">${n}日</button>`)}</div></fieldset>`;
const eatsPicker = () => html`<fieldset class="limit"><legend>食べる時間</legend><div class="chips even d4" role="group" aria-label="食べる時間">${MEALS.map(([m, l]) => html`<button type="button" data-act="plan-eats" data-meal="${m}" aria-pressed="${state.settings.eats.includes(m)}">${l}</button>`)}</div>${state.settings.eats.length < PLAN_MEALS.length && html`<p class="fine">食べない分の栄養は、ほかの食事を増やして補います。</p>`}</fieldset>`;
const limitPicker = () => html`<fieldset class="limit"><legend>1品の所要時間の上限</legend><div class="chips" role="group" aria-label="1品の所要時間の上限">${LIMITS.map((m) => html`<button type="button" data-act="plan-limit" data-min="${m ?? ''}" aria-pressed="${(state.settings.planMax ?? null) === m}">${m ? `${m}分` : 'なし'}</button>`)}</div></fieldset>`;
function viewPlan() {
  ui.from = '#/plan';
  const top = html`<header class="topbar"><a href="#/week" class="back">‹ 献立</a><h1>1日分の献立</h1><span></span></header>`;
  const course = html`<p class="plancourse"><span>${COURSES[courseNow().course].name}コースの目標で作ります</span><a class="mini" href="#/course">変える</a></p>`;
  const meals = planMeals();
  if (!meals) {
    view.innerHTML = html`${top}${buddy('cook', 'バランスのいい1日分を考えるよ。作る時間も決められるよ。')}<p class="lead">あなたの1日の必要量に合わせて、選んだ時間の献立をランダムに組み合わせます。設定で除外した食材は使いません。</p>
      ${eatsPicker()}${limitPicker()}${course}<button type="button" class="primary" data-act="plan-new">1日の献立を作る</button><p class="note plan-note">${NOTE}</p>`;
    return;
  }
  const req = reqFor(today());
  const nv = planTotal(meals);
  const misses = planMisses(nv, req);
  const old = state.plan.date !== today();
  const left = filled(meals).filter((m) => !isAdded(m));
  view.innerHTML = html`${top}
    ${old && html`<p class="note">${dateLabel(state.plan.date)}に作った献立です。</p>`}
    ${buddy(misses.length ? 'think' : 'cook', misses.length ? `13項目のうち${13 - misses.length}項目が目安に入ったよ。${misses.map((x) => `${NUTRIENT[x.key].label}（${x.label}）`).join('、')}は届かなかったみたい。` : '13項目すべてが1日の目安に入る組み合わせだよ。')}
    ${redoPanel({ act: 'plan-new', label: left.length > 0 && left.length < filled(meals).length ? '残りを引き直す' : '全部引き直す', shop: '#/shop',
    hint: '1食だけ変えたいときは、下の献立にある「引き直す」を押してください。', conds: html`<p class="fine">選ぶと、すぐに新しい条件で引き直します。</p>${eatsPicker()}${limitPicker()}${course}` })}
    ${filled(meals).map((m) => mealBlock(m, meals[m], {
      change: !isAdded(m) && redoButton('plan-new', null, m, mealName(m)),
      foot: isAdded(m) ? html`<p class="done">✓ 食べた</p>` : html`<button type="button" class="link" data-act="plan-add" data-meal="${m}">${mealName(m)}の献立を食べた</button>`,
    }))}
    ${left.length > 0 && html`<button type="button" class="primary" data-act="plan-add">${left.length === filled(meals).length ? '1日分' : '残り'}をまとめて「食べた」にする</button>`}
    <section class="block planstat"><h2>この献立の1日の合計</h2>${statusBlock(nv, req)}</section>
    <p class="fine">調理の時間は1品ずつ作ったときの合計です。同時に進めれば短くなります。ごはんとだしは用意してある前提です。</p>
    <p class="fine">すでに食べたものは計算に入れていません。重さは食べる部分の目安で、「生」は加熱する前の重さです。肉・魚・卵などは十分に火を通してください。</p>
    <p class="note">${NOTE}</p>`;
}
const shopState = () => ({ people: 1, bought: {}, weekBought: {}, ...state.shop });
const youbi = (date) => dateLabel(date).match(/（(.)）/)[1];
/** 材料が必要な食事。もう記録した食事と、過ぎた日の分は除く。 */
const shopItems = (week) => {
  if (week) return weekDays().filter((d) => d.date >= today() && !d.had).flatMap((d) => PLAN_MEALS.filter((m) => !dayAdded(d, m)).flatMap((m) => d.meals[m].map((x) => ({ ...x, day: youbi(d.date) }))));
  const meals = planMeals();
  return meals ? PLAN_MEALS.filter((m) => !isAdded(m)).flatMap((m) => meals[m]) : [];
};
/** 開いている買い物リスト（1日分か、まとめて作った分）の中身。 */
const shopNow = (week = location.hash === '#/shop/week') => {
  const s = shopState();
  return { week, key: week ? 'weekBought' : 'bought', people: s.people, bought: s[week ? 'weekBought' : 'bought'], list: shoppingList(shopItems(week), findRecipe, s.people) };
};
const shopTalk = ({ list, bought }) => {
  const left = list.filter((s) => s.key !== 'pantry').flatMap((s) => s.items).filter((x) => !isBought(x, bought)).length;
  return left ? `買うものは、あと${left}品だよ。家にあるものもチェックしてね。` : '買うものは全部そろったよ！';
};
const shortDate = (s) => s.split('-').slice(1).map(Number).join('/');
const memoNow = () => {
  const s = shopNow();
  const days = s.week ? weekDays().filter((d) => d.date >= today() && !d.had) : [];
  return memoText(s.list, s.bought, `買い物メモ ${s.week ? days.length > 1 ? `${shortDate(days[0].date)}〜${shortDate(days.at(-1).date)}` : shortDate(days[0].date) : '1日分'}（${s.people}人分）`);
};
const usesText = (uses) => `${uses.slice(0, 3).join('・')}${uses.length > 3 ? `・ほか${uses.length - 3}品` : ''}`;
function viewShop(arg) {
  const week = arg === 'week';
  const back = week ? '#/week' : '#/plan';
  const top = html`<header class="topbar">${week ? html`<span></span>` : html`<a href="${back}" class="back">‹ 戻る</a>`}<h1>${week ? '買い物リスト' : '1日分の買い物'}</h1><span></span></header>`;
  const s = shopNow(week);
  const { list, people, bought } = s;
  if (!list.length) {
    view.innerHTML = html`${top}${buddy('shop', (week ? state.week : state.plan) ? 'この献立で、これから買うものはないよ。' : '献立を決めると、買うものがここに並ぶよ。')}<a class="planlink" href="${back}"><b>${week ? '献立' : '1日分の献立'}</b><span>${week ? '1〜7日分をまとめて作る' : '今日の分だけを自動で決める'}</span></a>
      ${week && shopItems(false).length > 0 && html`<a class="planlink" href="#/shop"><b>1日分の買い物</b><span>1日分だけ作った献立の材料を見る</span></a>`}`;
    return;
  }
  const eaten = week ? [] : PLAN_MEALS.filter(isAdded);
  view.innerHTML = html`${top}${buddy('shop', shopTalk(s))}
    <fieldset class="limit"><legend>何人分</legend><div class="chips" role="group" aria-label="何人分">${[1, 2, 3, 4, 5, 6].map((n) => html`<button type="button" data-act="shop-people" data-n="${n}" aria-pressed="${n === people}">${n}人</button>`)}</div></fieldset>
    <div class="weekmake"><button type="button" class="secondary" data-act="memo-copy">メモをコピー</button>${(IN_APP || navigator.share) && html`<button type="button" class="secondary" data-act="memo-share">メモアプリなどに送る</button>`}</div>
    <p class="fine">${week ? `過ぎた日と記録ずみの食事の材料は除いています。${weekDays().some((d) => d.had && d.date >= today()) ? '前に作った献立の材料も、買ってあるものとして除いています。' : ''}` : eaten.length > 0 && `記録ずみの${eaten.map(mealName).join('・')}の材料は除いています。`}メモには、チェックしていない材料だけが入ります。</p>
    ${list.map((sec) => html`<section class="block"><h2>${sec.name}</h2><ul class="rows shop">${sec.items.map((x) => html`<li class="row"><label class="row-main"><input type="checkbox" data-shop="${x.id}" data-g="${x.grams}" ${isBought(x, bought) && 'checked'}>
      <span class="shop-text"><span class="row-name">${x.name}</span>${x.uses.length > 0 && html`<span class="row-sub">${usesText(x.uses)}</span>`}</span>
      <span class="shop-num">${x.buy && html`<b>${x.buy.text}</b>`}<small>${x.use}使う</small></span></label></li>`)}</ul></section>`)}
    <button type="button" class="link" data-act="shop-clear">チェックをすべて外す</button>
    ${week && html`<p class="fine">（ ）の中は使う曜日です。肉や魚など日持ちしないものは、冷凍するか、2回に分けて買ってください。</p>`}
    <p class="fine">太字はお店で買う量、その下は料理に使う量です。1袋や1パックの量はお店で違うので、使う量に足りるか確かめてください。使う重さは食べる部分の目安で、皮や種、骨は入っていません。ゆで野菜やごはんは、生の野菜や米に直しています。</p>`;
}
/** 1品ずつ順に作ったときの合計時間。 */
const mealMinutes = (list) => { const n = list.reduce((a, x) => a + (x.kind === 'recipe' ? findRecipe(x.id).minutes : 0), 0); return n ? `・調理は計${n}分` : ''; };
function planAmount(t, x) {
  if (x.unit !== 'g' || t.kind !== 'food') return amountText(x.amount, x.unit);
  return x.amount === t.food.serving ? servingText(t) : `${x.amount}g`;
}

// ---- 献立 ----
function viewRecipes() {
  ui.from = '#/recipes';
  const card = (r) => {
    const nv = recipePerServing(r, FOOD_BY_ID);
    return html`<li class="row"><a class="row-main" href="#/recipe/${r.id}"><span class="row-name">${r.name}</span><span class="row-sub">${r.minutes && html`<span class="time">${r.minutes}分</span>`}${fmt('energy', nv.v.energy)} kcal・たんぱく質 ${fmt('protein', nv.v.protein)} g・食塩 ${fmt('salt', nv.v.salt)} g</span></a>
      <button type="button" class="mini" data-act="copy-recipe" data-id="${r.id}" aria-label="${r.name}を複製">複製</button></li>`;
  };
  const filter = (list) => (ui.rq?.trim() ? search(buildIndex(list), ui.rq, 300) : list);
  const body = () => {
    const own = filter(state.recipes);
    const std = filter(STANDARD_RECIPES.filter((r) => !ui.role || r.role === ui.role));
    return html`<section class="block"><h2>自分の献立</h2>${own.length ? html`<ul class="rows">${own.map(card)}</ul>` : html`<p class="calm">${ui.rq ? '見つかりませんでした。' : 'まだありません。新しく登録するか、定番の献立を複製して作れます。'}</p>`}</section>
      <section class="block"><h2>定番の献立<small>${std.length}品</small></h2>
        <div class="chips" role="group" aria-label="種類でしぼる">${[['', 'すべて'], ...Object.entries(ROLES)].map(([k, l]) => html`<button type="button" data-role="${k}" aria-pressed="${k === (ui.role ?? '')}">${l}</button>`)}</div>
        ${std.length ? html`<ul class="rows">${std.map(card)}</ul>` : html`<p class="calm">見つかりませんでした。</p>`}</section>`;
  };
  view.innerHTML = html`<header class="topbar"><a href="#/week" class="back">‹ 献立</a><h1>料理を探す</h1><a href="#/recipe/new">新規登録</a></header>
    ${buddy('cook', '何を作ろうか？作り方と時間ものせてあるよ。')}
    <input type="search" id="rq" value="${ui.rq ?? ''}" placeholder="献立の名前で探す" aria-label="献立の名前で探す" autocomplete="off"><div id="list">${body()}</div>`;
  $('#rq').oninput = (e) => { ui.rq = e.target.value; $('#list').innerHTML = body(); };
  $('#list').onclick = (e) => { const b = e.target.closest('[data-role]'); if (b) { ui.role = b.dataset.role; $('#list').innerHTML = body(); } };
}
const findRecipe = (id) => state.recipes.find((r) => r.id === id) ?? STANDARD_RECIPES.find((r) => r.id === id);

function viewRecipe(id) {
  const src = id === 'new' ? null : findRecipe(id);
  if (id !== 'new' && !src) { location.replace('#/recipes'); return; }
  if (src?.std) return viewStandard(src);
  if (ui.draft?.key !== id) {
    ui.draft = { key: id, id: src?.id ?? newId(), name: src?.name ?? '', servings: String(src?.servings ?? 2), minutes: String(src?.minutes ?? ''), steps: (src?.steps ?? []).join('\n'), items: (src?.items ?? []).map(([f, a, u]) => ({ f, a: String(a), u })) };
    ui.dirty = false;
  }
  const d = ui.draft;
  view.innerHTML = html`<header class="topbar"><a href="#/recipes" class="back">‹ 戻る</a><h1>${src ? '献立の編集' : '献立の登録'}</h1><span></span></header>
    ${buddy('note', '材料を入れると、1人前の栄養を計算するよ。')}
    <form id="recipe" novalidate>
      <label class="field"><span>献立の名前</span><input name="name" maxlength="80" value="${d.name}"></label>
      <label class="field short"><span>人数（この材料で何人前か）</span><input name="servings" inputmode="decimal" value="${d.servings}"></label>
      <h2>材料</h2><ul class="ings" id="ings"></ul>
      <input type="search" id="iq" placeholder="材料を探して追加" aria-label="材料を探して追加" autocomplete="off"><ul class="rows suggest" id="isug"></ul>
      <p class="fine">生の重さで量ったら「生」、調理後なら「ゆで」「焼き」を選びます。揚げ物の油は、衣や材料が吸った量だけを入れてください。</p>
      <h2>作り方</h2><label class="field short"><span>所要時間（分・なくてもよい）</span><input name="minutes" inputmode="numeric" value="${d.minutes}"></label>
      <label class="field"><span>手順（1行に1つ・なくてもよい）</span><textarea name="steps" rows="5" maxlength="4000">${d.steps}</textarea></label>
      <h2>1人前の栄養素</h2><div id="calc"></div>
      <p class="error" id="err" role="alert"></p><button class="primary">保存する</button>
      ${src && html`<button type="button" class="link" data-act="copy-recipe" data-id="${src.id}">複製する</button><button type="button" class="danger" data-act="del-recipe" data-id="${src.id}">この献立を削除</button>`}
    </form>`;
  const form = $('#recipe');
  const build = () => {
    const servings = parseNum(d.servings);
    const items = d.items.map((x) => [x.f, parseNum(x.a), x.u]);
    if (!(servings > 0) || servings > 1000) return { error: '人数は0より大きい数字で入れてください。', at: form.servings };
    if (!items.length) return { error: '材料を1つ以上追加してください。', at: $('#iq') };
    const i = items.findIndex(([, a]) => !(a > 0) || a > 100000);
    if (i >= 0) return { error: `「${FOOD_BY_ID.get(items[i][0]).name}」の量は0より大きい数字で入れてください。`, at: form.querySelectorAll('.ings input')[i] };
    const minutes = d.minutes.trim() === '' ? null : parseNum(d.minutes);
    if (minutes !== null && !(minutes > 0 && minutes <= 1440)) return { error: '所要時間は1〜1440分の数字で入れるか、空欄にしてください。', at: form.minutes };
    const steps = d.steps.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 30);
    return { recipe: { id: d.id, name: d.name.trim(), servings, items, ...(minutes && { minutes }), ...(steps.length && { steps }) } };
  };
  const calc = () => { const b = build(); $('#calc').innerHTML = b.recipe ? dishBlock(recipePerServing(b.recipe, FOOD_BY_ID), $('#calc details')?.open) : html`<p class="calm">${b.error}</p>`; };
  const list = () => {
    $('#ings').innerHTML = d.items.map((x, i) => {
      const f = FOOD_BY_ID.get(x.f);
      return html`<li data-i="${i}"><span class="ing-name">${f.name}</span><input inputmode="decimal" value="${x.a}" aria-label="${f.name}の量">
        <select aria-label="${f.name}の単位">${[...f.units, ['g', 1]].map(([u, g]) => html`<option value="${u}" ${u === x.u && 'selected'}>${u}${u === 'g' ? '' : `（${g}g）`}</option>`)}</select>
        <button type="button" class="del" aria-label="${f.name}を外す">×</button></li>`;
    }).join('');
    calc();
  };
  list();
  const change = () => { ui.dirty = true; calc(); };
  form.elements.name.oninput = (e) => { d.name = e.target.value; ui.dirty = true; };
  form.minutes.oninput = (e) => { d.minutes = e.target.value; ui.dirty = true; };
  form.elements.steps.oninput = (e) => { d.steps = e.target.value; ui.dirty = true; };
  form.servings.oninput = (e) => { d.servings = e.target.value; change(); };
  $('#ings').oninput = (e) => { const x = d.items[e.target.closest('li').dataset.i]; if (e.target.matches('input')) x.a = e.target.value; else x.u = e.target.value; change(); };
  $('#ings').onclick = (e) => { if (!e.target.closest('.del')) return; d.items.splice(e.target.closest('li').dataset.i, 1); ui.dirty = true; list(); };
  const foodIndex = buildIndex(FOODS);
  $('#iq').oninput = (e) => {
    $('#isug').innerHTML = search(foodIndex, e.target.value, 12).map((f) => html`<li class="row"><button type="button" class="row-main" data-food="${f.id}"><span class="row-name">${f.name}</span><span class="row-sub">${GROUPS[f.group]}</span></button></li>`).join('');
  };
  $('#iq').onkeydown = (e) => { if (e.key === 'Enter') e.preventDefault(); };
  $('#isug').onclick = (e) => {
    const b = e.target.closest('[data-food]');
    if (!b) return;
    const t = resolve('food', b.dataset.food);
    d.items.push({ f: t.id, a: String(t.amount), u: t.unit });
    ui.dirty = true; $('#iq').value = ''; $('#isug').innerHTML = ''; list();
    form.querySelector('.ings li:last-child input').focus();
  };
  form.onsubmit = guard(async (e) => {
    e.preventDefault();
    const b = build();
    if (!d.name.trim()) { $('#err').textContent = '献立の名前を入れてください。'; form.elements.name.focus(); return; }
    if (b.error) { $('#err').textContent = b.error; b.at?.focus(); return; }
    await put('recipes', b.recipe);
    ui.dirty = false; ui.draft = null;
    go('#/recipes');
    toast(src ? '保存しました。これまでの記録の数値は変わりません' : '登録しました');
  });
}
function viewStandard(r) {
  view.innerHTML = html`<header class="topbar"><a href="${ui.from ?? '#/recipes'}" class="back">‹ 戻る</a><h1>定番の献立</h1><span></span></header>
    ${buddy('cook', `${r.minutes}分くらいで作れるよ。`)}
    <section class="block"><h2>${r.name}</h2><p class="lead"><span class="time">${r.minutes}分</span>材料は${r.servings}人分</p>
    <ul class="plain">${r.items.map(([id, a, u]) => html`<li><span>${FOOD_BY_ID.get(id).name}</span><span>${amountText(a, u)}</span></li>`)}</ul></section>
    <section class="block"><h2>作り方</h2><ol class="steps">${r.steps.map((x) => html`<li>${x}</li>`)}</ol><p class="fine">時間は目安です。ごはんとだしは用意してある前提で、肉・魚・卵は中まで火が通ったことを確かめてください。</p></section>
    <section class="block"><h2>1人前の栄養素</h2>${dishBlock(recipePerServing(r, FOOD_BY_ID))}</section>
    <button type="button" class="primary" data-act="copy-recipe" data-id="${r.id}">複製して自分用に直す</button>`;
}

// ---- プロフィール ----
function viewProfile() {
  const p = state.profile;
  const first = !p;
  const now = new Date().getFullYear();
  const radio = (name, list, cur) => html`<div class="seg wide">${list.map(([v, l]) => html`<label><input type="radio" name="${name}" value="${v}" ${v === cur && 'checked'}><span>${l}</span></label>`)}</div>`;
  view.innerHTML = html`<header class="topbar">${first ? html`<span></span>` : html`<a href="#/settings" class="back">‹ 戻る</a>`}<h1>${first ? 'はじめに' : 'プロフィール'}</h1><span></span></header>
    ${first ? html`${buddy('shop', 'はじめまして。献立係のかぶまるだよ。毎日のごはん、ぼくにまかせてね。')}
      <section class="block welcome"><h2 class="tagline">${TAGLINE.map((x) => html`<span>${x}</span>`)}</h2>
        <ol><li><b>決める</b>必要量に合わせて、1〜7日分の献立を自動で作ります。</li><li><b>買う</b>材料は、売り場ごとの買い物リストになります。</li><li><b>食べる</b>「食べた」を押すだけで、栄養チャートに入ります。</li></ol></section>
      <h2>あなたに合わせるために教えてください</h2>` : buddy('think', '体重や活動量が変わったら、ここで直してね。')}
    <form id="profile" novalidate>
      <fieldset><legend>生まれた年と月</legend><div class="pair">
        <select name="birthYear" aria-label="生まれた年"><option value="">年</option>${Array.from({ length: 103 }, (_, i) => now - 18 - i).map((y) => html`<option ${y === p?.birthYear && 'selected'} value="${y}">${y}年</option>`)}</select>
        <select name="birthMonth" aria-label="生まれた月"><option value="">月</option>${Array.from({ length: 12 }, (_, i) => i + 1).map((m) => html`<option ${m === p?.birthMonth && 'selected'} value="${m}">${m}月</option>`)}</select></div></fieldset>
      <fieldset><legend>性別（必要量の表が男女別のため）</legend>${radio('sex', [['female', '女性'], ['male', '男性']], p?.sex)}</fieldset>
      <label class="field short"><span>体重（kg）</span><input name="weight" inputmode="decimal" value="${p?.weight ?? ''}"></label>
      <label class="field short"><span>身長（cm・なくてもよい）</span><input name="height" inputmode="decimal" value="${p?.height ?? ''}"></label><p class="fine">ダイエット・筋トレコースを使うときに必要です。</p>
      <fieldset><legend>体を動かす量</legend><div class="choices">${[['low', '低い', '座っている時間がほとんど'], ['normal', 'ふつう', '座り仕事が中心で、通勤・買い物・家事や軽い運動もする'], ['high', '高い', '立ち仕事や移動が多い、または運動の習慣がある']]
        .map(([v, l, h]) => html`<label><input type="radio" name="activity" value="${v}" ${v === p?.activity && 'checked'}><span><b>${l}</b>${h}</span></label>`)}</div><p class="fine" id="act-note"></p></fieldset>
      <label class="check" id="mens"><input type="checkbox" name="menstruating" ${p?.menstruating && 'checked'}><span>月経がある（鉄の必要量が変わります）</span></label>
      <p class="note">${NOTE}</p><p class="error" id="err" role="alert"></p>
      <button class="primary">${first ? '献立を作りに進む' : '保存する'}</button>
      ${first && html`<button type="button" class="link" data-act="import">書き出したファイルを読み込む</button>`}
      <p class="fine">入力した内容はこの端末の中だけに保存され、外部には送られません。</p></form>`;
  const form = $('#profile');
  const age = () => (form.birthYear.value && form.birthMonth.value ? ageOn(+form.birthYear.value, +form.birthMonth.value, today()) : null);
  const sync = () => {
    const a = age();
    $('#mens').hidden = !(form.sex.value === 'female' && (a === null || (bandIndex(a) >= 0 && canMenstruate(a))));
    const noHigh = a !== null && bandIndex(a) >= 0 && !canChooseHigh(a);
    const high = form.querySelector('[value=high]');
    high.disabled = noHigh;
    if (noHigh && high.checked) form.querySelector('[value=normal]').checked = true;
    $('#act-note').textContent = noHigh ? '75歳以上には「高い」の基準がないため、「低い」か「ふつう」から選びます。' : '';
  };
  form.onchange = sync;
  sync();
  form.onsubmit = guard(async (e) => {
    e.preventDefault();
    const fail = (msg, el) => { $('#err').textContent = msg; el?.focus(); };
    const w = parseNum(form.weight.value);
    if (age() === null) return fail('生まれた年と月を選んでください。', form.birthYear);
    if (age() < 18) return fail('このアプリの必要量は18歳以上の方が対象です。18歳未満の方は計算できません。', form.birthYear);
    if (!form.sex.value) return fail('性別を選んでください。', form.querySelector('[name=sex]'));
    if (!(w >= 20 && w <= 300)) return fail('体重は20〜300kgの数字で入れてください。', form.weight);
    const h = form.elements.height.value.trim() === '' ? null : parseNum(form.elements.height.value);
    if (h !== null && !(h >= 100 && h <= 250)) return fail(HEIGHT_ERROR, form.elements.height);
    if (!form.activity.value) return fail('体を動かす量を選んでください。', form.querySelector('[name=activity]'));
    await saveKv('profile', { birthYear: +form.birthYear.value, birthMonth: +form.birthMonth.value, sex: form.sex.value, weight: w, ...(h !== null && { height: h }), activity: form.activity.value, menstruating: !$('#mens').hidden && form.menstruating.checked });
    go(first ? '#/week' : '#/settings');
    if (!first) toast('保存しました');
  });
}

// ---- 設定 ----
function viewSettings() {
  const p = state.profile;
  const { overrides: o, exclude: ex } = state.settings;
  const req = reqFor(today());
  const auto = requirements(person(today()));
  view.innerHTML = html`<header class="topbar"><span></span><h1>設定</h1><span></span></header>
    ${buddy('think', '必要量や苦手な食材は、ここで変えられるよ。')}
    <p class="note">${NOTE}</p>
    <section class="block"><div class="head"><h2>プロフィール</h2><a href="#/profile">変更する</a></div>
      <p>${ageOn(p.birthYear, p.birthMonth, today())}歳・${p.sex === 'male' ? '男性' : '女性'}${p.height ? `・${p.height}cm` : ''}・${p.weight}kg・活動量 ${{ low: '低い', normal: 'ふつう', high: '高い' }[p.activity]}${p.menstruating ? '・月経あり' : ''}</p></section>
    <section class="block"><div class="head"><h2>コース</h2><a href="#/course">変更する</a></div><p>${COURSES[courseNow().course].name}コース</p></section>
    <section class="block"><h2>1日の必要量</h2><p class="lead">プロフィールとコースから自動で決まります。押すと手動で直せます。</p>
      <ul class="rows">${NUTRIENTS.map((n) => html`<li class="row"><button type="button" class="row-main inline" data-act="override" data-key="${n.key}"><span class="row-name">${n.label}${o[n.key] !== undefined && html`<span class="kind">手動</span>`}</span><span class="row-sub">${goalText(n.key, req[n.key])}</span></button></li>`)}</ul>
      <p class="fine">カロリーは中央の値 ${fmt('energy', auto.energy.target)} kcal の±10%を範囲としています（自動計算の場合）。</p></section>
    <section class="block"><h2>献立に使わない食材</h2>
      <p class="lead">選んだ食材と、それを使う料理を、自動で作る献立と「今日のおすすめ」に出しません。</p>
      <div class="chips" role="group" aria-label="アレルギーのまとめ除外">${Object.entries(ALLERGENS).map(([k, l]) => html`<button type="button" data-act="allergen" data-a="${k}" aria-pressed="${ex.allergens.includes(k)}">${l}</button>`)}</div>
      <p class="fine">まとめ除外は、一般的な原材料をもとにした目安です。市販品に含まれるアレルゲンは製品ごとに違うため、必ずパッケージの表示を確認してください。</p>
      <ul class="tags">${ex.foods.map((id) => html`<li>${FOOD_BY_ID.get(id).name}<button type="button" data-act="unexclude" data-id="${id}" aria-label="${FOOD_BY_ID.get(id).name}の除外をやめる">×</button></li>`)}</ul>
      <input type="search" id="xq" placeholder="除外する食材を探す" aria-label="除外する食材を探す" autocomplete="off"><ul class="rows suggest" id="xsug"></ul></section>
    <section class="block"><h2>データの書き出し・読み込み</h2>
      ${IN_APP ? html`<p>記録はこのアプリの中だけにあります。<b>アプリを削除すると、記録も消えます。</b>ときどきファイルに書き出して保管してください。</p>
        <p class="fine">Web版で付けた記録は、Web版の「設定」で書き出したファイルをここで読み込むと移せます。iPhoneのバックアップ（iCloudなど）を使っている場合は、その中にもこのアプリの記録が入ります。</p>`
    : html`<p>記録はこの端末のブラウザの中だけにあります。<b>ブラウザのデータを消すと、記録も消えます。</b>ときどきファイルに書き出して保管してください。</p>`}
      <div class="pair"><button type="button" class="secondary" data-act="export">書き出す</button><button type="button" class="secondary" data-act="import">読み込む</button></div>
      <p class="fine">ファイルには体重や食事の記録が含まれます。保管場所に注意してください。</p></section>
    <section class="block"><h2>出典</h2><ul class="src">
      <li>日本食品標準成分表（八訂）増補2023年から引用<br><a href="https://www.mext.go.jp/a_menu/syokuhinseibun/mext_00001.html" target="_blank" rel="noopener">文部科学省のページを開く</a></li>
      <li>「日本人の食事摂取基準（2025年版）」（厚生労働省）を加工して作成<br><a href="https://www.mhlw.go.jp/stf/newpage_44138.html" target="_blank" rel="noopener">https://www.mhlw.go.jp/stf/newpage_44138.html</a></li></ul>
      <p class="fine">「1個」「大さじ1」などの重さ、1回に食べる量、定番の献立の分量・作り方・所要時間、コースで増減するカロリーの割合は、このアプリで決めた目安です。</p></section>`;
  const foodIndex = buildIndex(FOODS.filter((f) => !ex.foods.includes(f.id)));
  $('#xq').oninput = (e) => {
    $('#xsug').innerHTML = search(foodIndex, e.target.value, 12).map((f) => html`<li class="row"><button type="button" class="row-main" data-act="exclude" data-id="${f.id}"><span class="row-name">${f.name}</span><span class="row-sub">除外する</span></button></li>`).join('');
  };
}
function overrideSheet(key) {
  const n = NUTRIENT[key];
  const cur = state.settings.overrides;
  const { [key]: mine, ...others } = cur;
  const auto = requirements(person(today()), others)[key];
  const now = reqFor(today())[key];
  const both = key === 'fat' || key === 'carb';
  const show = (v) => Number(v.toFixed(n.digits));
  openSheet(html`<form novalidate><h2>${n.label}の必要量</h2>
    <p class="lead">自動計算: ${key === 'energy' ? `${fmt(key, auto.target)} kcal（±10%）` : goalText(key, auto)}</p>
    ${both ? html`<div class="pair"><label class="field"><span>下限（g）</span><input name="min" inputmode="decimal" value="${show(now.min)}"></label><label class="field"><span>上限（g）</span><input name="max" inputmode="decimal" value="${show(now.max)}"></label></div>`
      : html`<label class="field"><span>${n.type === 'max' ? 'この値未満' : '1日の量'}（${n.unit}）</span><input name="val" inputmode="decimal" value="${show(now.target ?? now.limit)}"></label>`}
    ${key === 'energy' && html`<p class="fine">カロリーを直すと、脂質と炭水化物の範囲も合わせて変わります。</p>`}
    <p class="error" id="err" role="alert"></p><button class="primary">保存する</button>
    ${mine !== undefined && html`<button type="button" class="link" id="auto">自動計算に戻す</button>`}<button type="button" class="link" data-act="close">閉じる</button></form>`);
  const form = $('form', sheet);
  const save = async (v) => {
    await saveKv('settings', { ...state.settings, overrides: v === undefined ? others : { ...others, [key]: v } });
    closeSheet(); render(true); toast(v === undefined ? '自動計算に戻しました' : '保存しました');
  };
  if ($('#auto')) $('#auto').onclick = guard(() => save(undefined));
  form.onsubmit = guard(async (e) => {
    e.preventDefault();
    const v = both ? { min: parseNum(form.min.value), max: parseNum(form.max.value) } : parseNum(form.val.value);
    const ok = both ? v.min > 0 && v.max >= v.min : v > 0;
    if (!ok) { $('#err').textContent = both ? '下限は0より大きく、上限は下限以上の数字で入れてください。' : '0より大きい数字で入れてください。'; return; }
    await save(v);
  });
}
const saveExclude = async (patch) => {
  await saveKv('settings', { ...state.settings, exclude: { ...state.settings.exclude, ...patch } });
  render(true);
};
const toggle = (list, x) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

async function exportFile() {
  const text = JSON.stringify(exportData()), file = `栄養ノート_${today()}.json`;
  if (IN_APP) { if (await native('export', { text, file })) toast('ファイルに書き出しました'); return; }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: file });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  toast('ファイルに書き出しました');
}
function importFile() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
  input.onchange = guard(async () => { if (input.files[0]) await confirmImport(await input.files[0].text()); });
  input.click();
}
async function confirmImport(text) {
  const data = parseImport(text);
  const days = new Set(data.records.map((r) => r.date)).size;
  const mine = state.records.length + state.recipes.length + state.products.length;
  openSheet(html`<h2>データを読み込みますか？</h2><p>ファイルの内容: 食事の記録 ${data.records.length}件（${days}日分）、自分の献立 ${data.recipes.length}件、市販品 ${data.products.length}件</p>
    ${(mine > 0 || state.profile) && html`<p><b>いまこの端末にあるデータは、すべて置き換わります</b>（食事の記録 ${state.records.length}件、自分の献立 ${state.recipes.length}件、市販品 ${state.products.length}件）。元には戻せません。</p>`}
    <button type="button" class="primary" id="do-import">読み込む</button><button type="button" class="link" data-act="close">やめる</button>`);
  $('#do-import').onclick = guard(async () => {
    await replaceAll(data);
    closeSheet(); ui.draft = null; ui.date = today();
    go('#/today');
    toast('読み込みました');
  });
}

// ---- 操作 ----
const actions = {
  day: (el) => { ui.date = shift(ui.date, +el.dataset.n); if (ui.date > today()) ui.date = today(); render(true); },
  mode: (el) => { ui.mode = el.dataset.mode; render(true); },
  meal: (el) => { ui.meal = el.dataset.meal; history_.replaceState(null, '', `#/add/${ui.meal}`); view.querySelectorAll('[data-act=meal]').forEach((b) => b.setAttribute('aria-pressed', b === el)); },
  pick: (el) => {
    const t = resolve(...parseRef(el));
    amountSheet(t, { amount: el.dataset.amount ? +el.dataset.amount : t.amount, unit: el.dataset.unit ?? t.unit, meal: location.hash.startsWith('#/add') ? ui.meal : mealByClock() });
  },
  quick: (el) => addRecord(resolve(...parseRef(el)), { meal: ui.meal, amount: +el.dataset.amount, unit: el.dataset.unit }),
  'quick-rec': (el) => { const t = resolve(...parseRef(el)); return addRecord(t, { meal: mealByClock(), amount: t.amount, unit: t.unit }); },
  fav: async (el) => { await saveKv('settings', { ...state.settings, favorites: toggle(state.settings.favorites, el.dataset.ref) }); refreshResults(); },
  'edit-record': (el) => { const r = state.records.find((x) => x.id === el.dataset.id); amountSheet(r, { ...r, record: r }); },
  'del-record': async (el) => {
    const r = state.records.find((x) => x.id === el.dataset.id);
    await remove('records', r.id); closeSheet(); render(true);
    toast(`「${r.name}」を削除しました`, { label: '元に戻す', run: guard(async () => { await put('records', r); render(true); }) });
  },
  step: (el) => {
    const i = sheet.querySelector('[name=amount]');
    const unit = sheet.querySelector('[name=unit]').value;
    const s = unit === 'g' ? 10 : 0.5;
    const v = parseNum(i.value) || 0;
    i.value = Number(Math.max(s, v + s * el.dataset.n).toFixed(2));
    i.dispatchEvent(new Event('input'));
  },
  close: closeSheet,
  'new-product': () => productSheet(null),
  camera: (el) => cameraSheet(el.dataset.kind),
  'camera-name': () => { closeSheet(); $('#q')?.focus(); },
  'edit-product': (el) => productSheet(state.products.find((p) => p.id === el.dataset.id)),
  'del-product': async (el) => {
    const p = state.products.find((x) => x.id === el.dataset.id);
    await remove('products', p.id); rebuildIndex(); closeSheet(); refreshResults();
    toast(`「${p.name}」を削除しました`, { label: '元に戻す', run: guard(async () => { await put('products', p); rebuildIndex(); refreshResults(); }) });
  },
  'copy-recipe': async (el) => {
    if (!leaveOk()) return;
    const r = findRecipe(el.dataset.id);
    const copy = { id: newId(), name: `${r.name}（コピー）`, servings: r.servings, items: r.items.map((x) => [...x]), ...(r.minutes && { minutes: r.minutes }), ...(r.steps && { steps: [...r.steps] }) };
    await put('recipes', copy);
    ui.draft = null; ui.dirty = false;
    go(`#/recipe/${copy.id}`);
    toast('複製しました');
  },
  'del-recipe': async (el) => {
    const r = state.recipes.find((x) => x.id === el.dataset.id);
    await remove('recipes', r.id);
    ui.draft = null; ui.dirty = false; go('#/recipes');
    toast(`「${r.name}」を削除しました`, { label: '元に戻す', run: guard(async () => { await put('recipes', r); render(true); }) });
  },
  'plan-new': async (el) => {
    const { plan, shop } = state;
    const { meal } = el.dataset;
    if (await newPlan(meal) === false) return;
    render(Boolean(plan));
    if (plan) redoneToast(`${meal ? mealName(meal) : '献立'}を引き直しました`, async () => { await saveKv('plan', plan); if (shop) await saveKv('shop', shop); });
  },
  'plan-days': async (el) => { await saveKv('settings', { ...state.settings, days: +el.dataset.n }); render(true); },
  'plan-eats': async (el) => {
    const eats = PLAN_MEALS.filter((m) => toggle(state.settings.eats, el.dataset.meal).includes(m));
    if (!eatsOk(eats)) { toast('1日の栄養をそろえるため、朝・昼・夕のうち2つ以上を選んでください'); return; }
    await saveKv('settings', { ...state.settings, eats });
    if (location.hash === '#/plan' && state.plan && filled(planMeals()).some((m) => !isAdded(m))) await newPlan();
    render(true);
  },
  'plan-limit': async (el) => {
    const max = el.dataset.min ? +el.dataset.min : null;
    await saveKv('settings', { ...state.settings, planMax: max });
    // 作ってある献立は、記録していない食事を新しい上限で組み直す
    if (location.hash === '#/plan' && state.plan && filled(planMeals()).some((m) => !isAdded(m))) await newPlan();
    render(true);
  },
  course: async (el) => {
    const before = courseNow().course;
    await saveKv('settings', { ...state.settings, course: el.dataset.course });
    // 作ってある献立は、記録していない食事を新しい目標で組み直す
    if (before !== courseNow().course && state.plan && filled(planMeals()).some((m) => !isAdded(m))) await newPlan();
    render();
    toast(`${COURSES[el.dataset.course].name}コースにしました`);
  },
  'radar-pick': (el) => {
    const box = el.closest('.radarbox');
    const { nv, req, dish } = charts.get(box.dataset.chart);
    const out = $('.readout', box);
    if (dish || !out) return;
    const same = out.dataset.key === el.dataset.key;
    out.dataset.key = same ? '' : el.dataset.key;
    box.querySelectorAll('.r-item').forEach((g) => g.classList.toggle('picked', !same && g === el));
    out.innerHTML = same ? '' : statusRow(NUTRIENT[el.dataset.key], req[el.dataset.key], nv);
  },
  'week-new': (el) => newWeek(el.dataset.date),
  'week-redo': (el) => redoWeek(el.dataset.date, el.dataset.meal),
  'week-add': (el) => recordDay(el.dataset.date, el.dataset.meal),
  'memo-copy': async () => {
    const text = memoNow();
    if (!text) { toast('買うものは全部そろっています'); return; }
    try { await (IN_APP ? native('copy', { text }) : navigator.clipboard.writeText(text)); } catch { throw new Error('コピーできませんでした。もう一度お試しください'); }
    toast('メモをコピーしました。メモアプリなどに貼り付けられます');
  },
  'memo-share': async () => {
    const text = memoNow();
    if (!text) { toast('買うものは全部そろっています'); return; }
    try { await (IN_APP ? native('share', { text }) : navigator.share({ text })); } catch (e) { if (e.name !== 'AbortError') throw new Error('送れませんでした。「メモをコピー」をお使いください'); }
  },
  'shop-people': async (el) => { await saveKv('shop', { ...shopState(), people: +el.dataset.n }); render(true); },
  'shop-clear': async () => {
    const before = shopState();
    await saveKv('shop', { ...before, [shopNow().key]: {} }); render(true);
    toast('チェックを外しました', { label: '元に戻す', run: guard(async () => { await saveKv('shop', before); render(true); }) });
  },
  'review-day': (el) => { ui.reviewDate = el.dataset.date; render(true); },
  'review-month': (el) => { ui.month = shiftMonth(ui.month, +el.dataset.n); render(true); },
  'review-open': () => { ui.date = ui.reviewDate; ui.mode = 'day'; go('#/today'); },
  'plan-add': (el) => recordPlan(el.dataset.meal ? [el.dataset.meal] : PLAN_MEALS),
  override: (el) => overrideSheet(el.dataset.key),
  allergen: (el) => saveExclude({ allergens: toggle(state.settings.exclude.allergens, el.dataset.a) }),
  exclude: (el) => saveExclude({ foods: [...state.settings.exclude.foods, el.dataset.id] }),
  unexclude: (el) => saveExclude({ foods: state.settings.exclude.foods.filter((x) => x !== el.dataset.id) }),
  'update-now': () => { if (leaveOk()) location.reload(); },
  'update-close': () => { $('#update').innerHTML = ''; },
  export: exportFile,
  import: importFile,
};
const history_ = window.history;
/** 画面を移る。いまと同じURLなら hashchange が起きないので、自分で描き直す。 */
const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };
const leaveOk = () => !ui.dirty || confirm('保存していない変更があります。破棄しますか？');

let busy = false; // 連打で二重に記録しない
document.addEventListener('click', guard(async (e) => {
  const link = e.target.closest('a[href^="#/"]');
  if (link) { if (!leaveOk()) e.preventDefault(); else if (ui.dirty) { ui.dirty = false; ui.draft = null; } return; }
  if (e.target === sheet) return closeSheet();
  const el = e.target.closest('[data-act]');
  if (!el || busy) return;
  busy = true;
  try { await actions[el.dataset.act](el); } finally { busy = false; }
}));
document.addEventListener('input', (e) => { if (e.target.id === 'q') { ui.query = e.target.value; refreshResults(); } });
document.addEventListener('change', (e) => { if (e.target.id === 'date' && e.target.value) { ui.date = e.target.value > today() ? today() : e.target.value; render(true); } });
document.addEventListener('change', guard(async (e) => {
  const { shop: id, g } = e.target.dataset;
  if (!id) return;
  const { key, bought } = shopNow();
  const { [id]: _, ...rest } = bought;
  const saving = saveKv('shop', { ...shopState(), [key]: e.target.checked ? { ...rest, [id]: +g } : rest });
  const talk = $('.buddy p', view); // 描き直さず、ひとことだけ変える
  if (talk) talk.textContent = shopTalk(shopNow());
  await saving;
}));
document.addEventListener('toggle', (e) => { const d = e.target.dataset?.day; if (d) ui.weekOpen[e.target.open ? 'add' : 'delete'](d); if (e.target.matches?.('.conds')) ui.condOpen = e.target.open; }, true);
document.addEventListener('visibilitychange', () => {
  // 日付が変わってから開き直したら、新しい「今日」に進める
  if (document.hidden || today() === lastToday) return;
  if (ui.date === lastToday) ui.date = today();
  lastToday = today();
  if (state.profile && location.hash === '#/today' && !sheet.open) render(true);
});

// ---- 画面の切り替え ----
function render(keepScroll = false) {
  const y = scrollY;
  charts = new Map();
  const [, name = 'today', arg] = location.hash.split('/');
  const page = state.profile ? name : 'profile';
  $('#tabs').hidden = !state.profile;
  const tab = { today: 'today', add: 'today', recipes: 'week', recipe: 'week', plan: 'week', week: 'week', shop: 'shop/week', course: 'week', review: 'review', settings: 'settings', profile: 'settings' }[page];
  document.querySelectorAll('#tabs a').forEach((a) => (a.hash === `#/${tab}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  const views = { today: viewToday, add: viewAdd, recipes: viewRecipes, recipe: viewRecipe, plan: viewPlan, week: viewWeek, shop: viewShop, course: viewCourse, review: viewReview, settings: viewSettings, profile: viewProfile };
  if (!views[page]) { location.replace('#/today'); return; }
  if (page !== 'add') ui.query = '';
  views[page](arg);
  scrollTo(0, keepScroll ? y : 0);
}
addEventListener('hashchange', (e) => {
  const from = new URL(e.oldURL).hash;
  if (location.hash === '#/course' && ['#/today', '#/week', '#/plan', '#/settings'].includes(from)) ui.courseFrom = from; // 開いた画面へ戻れるようにする
  closeSheet(); render();
});

/** iPhoneアプリでは、iOSが画面の保存領域を消しても戻せるように、控えを残す。 */
async function keepBackup() {
  if (isEmpty()) {
    const text = await native('restore');
    if (text) await restoreBackup(text);
  }
  let timer = null;
  const save = () => { clearTimeout(timer); timer = null; native('backup', { text: backupText() }).catch((e) => console.error(e)); };
  onChange(() => { clearTimeout(timer); timer = setTimeout(save, 1000); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && timer) save(); });
}

if (IN_APP) document.documentElement.classList.add('in-app');
open().then(async () => {
  // 控えを読めないときは、空の記録で上書きしないよう、控えに触らず始める
  if (IN_APP) await keepBackup().catch((e) => { console.error(e); toast('記録の控えを読み込めませんでした'); });
  if (!location.hash) location.replace('#/today');
  render();
}).catch((e) => {
  console.error(e);
  view.innerHTML = html`<p class="note">${IN_APP ? '記録を開けませんでした。アプリを閉じて、もう一度開いてください。' : 'この端末のブラウザに記録を保存できませんでした。プライベートブラウズを使っている場合は、通常の画面で開き直してください。'}</p>`;
});
if (!IN_APP && 'serviceWorker' in navigator) {
  const updating = !!navigator.serviceWorker.controller; // 初めて開いたときは知らせない
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // 見落とさないよう、「更新」か「閉じる」を押すまで残す
    if (updating) $('#update').innerHTML = html`<span>アプリが新しくなりました</span><button type="button" class="now" data-act="update-now">更新</button><button type="button" data-act="update-close">閉じる</button>`;
  });
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('オフライン対応を準備できませんでした', e));
}
