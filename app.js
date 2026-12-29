(() => {
  "use strict";

  // ---------- データの準備 ----------
  // データの順番を入れかえても記録がずれないよう、タイトルをIDにする
  // 日常のふしぎ（FUSHIGI）は別のタブで毎日1問。集めた数にはいっしょに数える
  FUSHIGI.forEach(f => { f.cat = "日常のふしぎ"; f.fushigi = true; });
  // ことばの知恵（KOTOBA）も同じように、別のタブで毎日1問
  const ALL = FACTS.concat(FUSHIGI, KOTOBA, ...KOTOBA_ADDED.map(b => b.list));
  KOTOBA.concat(...KOTOBA_ADDED.map(b => b.list)).forEach(f => { f.kotoba = true; });
  const BY_ID = {};
  ALL.forEach(f => { f.id = f.title; BY_ID[f.id] = f; });
  const DATED = {};
  const SEASONAL = {};
  const GENERAL = [];
  for (const f of FACTS) {
    if (f.date) DATED[f.date] = f;
    else if (f.month) (SEASONAL[f.month] ||= []).push(f);
    else GENERAL.push(f);
  }

  const CAT_ICON = {
    "行事": "🎎", "歴史": "🏯", "生き物": "🐾", "人の体": "🫀", "科学": "🔬", "宇宙": "🪐",
    "天気・季節": "🌤️", "算数・数学": "🔢", "ことば": "📝", "社会": "🏛️", "地理": "🗾", "音楽": "🎵",
    "スポーツ": "⚽", "食べ物": "🍙", "自然": "🌿", "おもしろ": "😲", "日常のふしぎ": "🔍",
    "慣用句": "💬", "ことわざ": "🐒", "四字熟語": "🀄", "故事成語": "🐉"
  };
  const WEEK = ["日", "月", "火", "水", "木", "金", "土"];
  const SEASONS = {
    spring: { months: [3, 4, 5], icon: "🌸" },
    summer: { months: [6, 7, 8], icon: "🌻" },
    autumn: { months: [9, 10, 11], icon: "🍁" },
    winter: { months: [12, 1, 2], icon: "⛄" }
  };

  // ---------- 保存（ブラウザ内） ----------
  const STORE_KEY = "mamechishiki-v1";
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY));
      if (s && typeof s === "object") return { read: s.read || {}, favs: s.favs || [], visits: s.visits || [] };
    } catch (e) { /* 使えない環境では保存しない */ }
    return { read: {}, favs: [], visits: [] };
  }
  const state = load();
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* noop */ }
  }

  // ---------- 日付ユーティリティ ----------
  const pad = n => String(n).padStart(2, "0");
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const mmdd = d => `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const TODAY = startOfDay(new Date());

  function seasonOf(month) {
    return Object.keys(SEASONS).find(k => SEASONS[k].months.includes(month));
  }

  // ---------- その日の豆知識を決める ----------
  // 1. その日の記念日があればそれ
  // 2. その月の季節の豆知識を、記念日のない日に均等にちらして全部入れる
  // 3. 残りの日は一般の豆知識を順番に（1年の中では重ならない。年ごとに始まる位置をずらす）
  const scheduleCache = {};
  function buildSchedule(year) {
    if (scheduleCache[year]) return scheduleCache[year];
    const map = {};
    let gen = (year * 37) % GENERAL.length;
    for (let m = 1; m <= 12; m++) {
      const free = [];
      for (let d = new Date(year, m - 1, 1); d.getMonth() === m - 1; d = addDays(d, 1)) {
        const key = mmdd(d);
        if (DATED[key]) map[key] = { fact: DATED[key], kind: "dated" };
        else free.push(key);
      }
      const pool = (SEASONAL[m] || []).slice(0, free.length);
      const seasonAt = new Map(pool.map((f, i) => [Math.floor((i + 0.5) * free.length / pool.length), f]));
      free.forEach((key, i) => {
        if (seasonAt.has(i)) map[key] = { fact: seasonAt.get(i), kind: "season" };
        else map[key] = { fact: GENERAL[gen++ % GENERAL.length], kind: "general" };
      });
    }
    return (scheduleCache[year] = map);
  }
  const entryFor = date => buildSchedule(date.getFullYear())[mmdd(date)];

  // 日常のふしぎ・ことばの知恵は、日付の通し番号から1問を選ぶ（全部出しきるまで同じ問題は出ない）
  // データは話題ごとにならんでいるので、とびとびに選んで似た話題が続かないようにする
  const dayNumber = d => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
  const gcd = (a, b) => b ? gcd(b, a % b) : a;
  function spread(list) {
    let step = 37;
    while (list.length && gcd(step, list.length) !== 1) step++;
    return list.map((_, i) => list[(i * step) % list.length]);
  }
  const fushigiOrder = spread(FUSHIGI);
  const fushigiFor = date => ({ fact: fushigiOrder[dayNumber(date) % fushigiOrder.length], kind: "fushigi" });

  // ことばの知恵の、その日の1問を決める（きょうの豆知識と同じ考え方）
  // 1. その日の記念日に合うことば  2. その月に合うことば（均等にちらす）  3. 残りの日は、いつでものことばを順番に
  // あとから足しても、それまでに出た日の問題が変わらないよう、足した日（from）ごとに区切って考える
  // 足した日からは、いつでものことばは新しいものを先に出し、そのあと、前に出たものを古い順に出す
  function makeEra(from, words, order) {
    const byDate = {}, byMonth = {}, slots = {}, picked = [];
    for (const f of words) {
      if (f.date) byDate[f.date] = f;
      else if (f.month) (byMonth[f.month] ||= []).push(f);
    }
    // 季節のことばを、その月の記念日のない日に均等にちらす
    function slotsOf(y, m) {
      const key = `${y}-${m}`;
      if (slots[key]) return slots[key];
      const free = [];
      for (let d = new Date(y, m - 1, 1); d.getMonth() === m - 1; d = addDays(d, 1)) {
        if (!byDate[mmdd(d)]) free.push(mmdd(d));
      }
      const pool = (byMonth[m] || []).slice(0, free.length);
      return (slots[key] = new Map(pool.map((f, i) => [free[Math.floor((i + 0.5) * free.length / pool.length)], f])));
    }
    const era = { from, words, order, used: 0 };
    era.pick = date => {
      const n = dayNumber(date) - dayNumber(from);
      while (picked.length <= n) {
        const d = addDays(from, picked.length), key = mmdd(d);
        const season = slotsOf(d.getFullYear(), d.getMonth() + 1).get(key);
        picked.push(byDate[key] ? { fact: byDate[key], kind: "dated" }
          : season ? { fact: season, kind: "season" }
          : { fact: order[era.used++ % order.length], kind: "kotoba" });
      }
      return picked[n];
    };
    return era;
  }

  // 最初の107語だけだったころ（2026年まで）は、記念日や季節に関係なく順番に出していた
  const kotobaFirst = spread(KOTOBA);
  const kotobaFirstPick = date => ({ fact: kotobaFirst[dayNumber(date) % kotobaFirst.length], kind: "kotoba" });
  const kotobaEras = [];
  for (const { from, list } of KOTOBA_ADDED) {
    const [y, m, d] = from.split("-").map(Number);
    const start = new Date(y, m - 1, d);
    const prev = kotobaEras[0];
    let old, next;
    if (prev) {
      if (start > prev.from) prev.pick(addDays(start, -1));
      old = prev.order; next = prev.used;
    } else {
      old = kotobaFirst; next = dayNumber(start);
    }
    const rotated = old.map((_, i) => old[(next + i) % old.length]);
    const anytime = f => !f.date && !f.month;
    kotobaEras.unshift(makeEra(start, (prev ? prev.words : KOTOBA).concat(list),
      spread(list.filter(anytime)).concat(rotated.filter(anytime))));
  }
  const kotobaFor = date => {
    const era = kotobaEras.find(e => date >= e.from);
    return era ? era.pick(date) : kotobaFirstPick(date);
  };

  // ---------- 描画 ----------
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function contextChip(entry, date) {
    const f = entry.fact;
    if (entry.kind === "dated") return `📅 ${date.getMonth() + 1}月${date.getDate()}日は「${esc(f.label)}」`;
    if (entry.kind === "fushigi") return date && +date === +TODAY ? "🔍 きょうの日常のふしぎ" : "🔍 日常のふしぎ";
    if (entry.kind === "kotoba") return +date === +TODAY ? "📜 きょうのことば" : "📜 ことばの知恵";
    if (entry.kind === "season") return `${SEASONS[seasonOf(f.month)].icon} ${f.month}月の季節の${f.kotoba ? "ことば" : "豆知識"}`;
    return +date === +TODAY ? "💡 きょうの豆知識" : "💡 豆知識";
  }

  function chipsHTML(entry, date) {
    const f = entry.fact;
    let h = `<div class="chips"><span class="chip">${contextChip(entry, date)}</span>` +
      (entry.kind === "fushigi" ? "" : `<span class="chip cat">${CAT_ICON[f.cat] || "📌"} ${esc(f.cat)}</span>`) + `</div>`;
    if (entry.kind === "dated" && f.approx) h += `<p class="approx-note">※ この日は年によって1日ほど前後することがあります</p>`;
    return h;
  }

  function quizHTML(f) {
    return `
      <div class="quiz-label">○×クイズ</div>
      <p class="quiz-q">${esc(f.quiz.q)}</p>
      <div class="answer-btns">
        <button class="ans-btn o" data-ans="1" aria-label="まる">○</button>
        <button class="ans-btn x" data-ans="0" aria-label="ばつ">×</button>
      </div>
      <button class="skip-btn" data-ans="skip">答えをすぐ見る</button>`;
  }

  function answerHTML(f, rec) {
    const correctMark = f.quiz.a ? "○" : "×";
    let result;
    if (rec.correct === true) result = `<div class="result good">🎉 せいかい！<small>答えは「${correctMark}」</small></div>`;
    else if (rec.correct === false) result = `<div class="result bad">😮 ざんねん…<small>答えは「${correctMark}」</small></div>`;
    else result = `<div class="result neutral">💡 答えは「${correctMark}」<small>${esc(f.quiz.q)}</small></div>`;
    const fav = state.favs.includes(f.id);
    return `
      <div class="reveal">
        ${result}
        <h2 class="fact-title">${esc(f.title)}${f.yomi && f.yomi !== f.title ? `<small class="yomi">${esc(f.yomi)}</small>` : ""}</h2>
        <p class="fact-text">${esc(f.fact)}</p>
        <div class="box explain"><h3>📖 くわしい解説</h3><p>${esc(f.explain)}</p></div>
        ${f.example ? `<div class="box example"><h3>✏️ 使い方の例</h3><p>${esc(f.example)}</p></div>` : ""}
        ${f.think ? `<div class="box think"><h3>🤔 考えてみよう</h3><p>${esc(f.think)}</p></div>` : ""}
        <div class="card-actions">
          <button class="fav-btn ${fav ? "on" : ""}" data-fav>${fav ? "★ お気に入り" : "☆ お気に入りに入れる"}</button>
        </div>
      </div>`;
  }

  function renderCard(el, entry, date) {
    const f = entry.fact;
    const rec = state.read[f.id];
    el.innerHTML = chipsHTML(entry, date) + (rec ? answerHTML(f, rec) : quizHTML(f));
    el.onclick = e => {
      const ans = e.target.closest("[data-ans]");
      if (ans && !state.read[f.id]) {
        const v = ans.dataset.ans;
        state.read[f.id] = { correct: v === "skip" ? null : (v === "1") === f.quiz.a, on: ymd(new Date()) };
        save();
        renderCard(el, entry, date);
        updateStats();
        return;
      }
      const fav = e.target.closest("[data-fav]");
      if (fav) {
        const i = state.favs.indexOf(f.id);
        i >= 0 ? state.favs.splice(i, 1) : state.favs.push(f.id);
        save();
        renderCard(el, entry, date);
      }
    };
  }

  // ---------- 日めくり画面（きょうの豆知識・日常のふしぎ・ことばの知恵） ----------
  function makeDayView(ids, entryOf) {
    const view = {
      current: TODAY,
      render() {
        const d = view.current;
        const isToday = +d === +TODAY;
        $(ids.date).textContent = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日（${WEEK[d.getDay()]}）`;
        $(ids.goToday).hidden = isToday;
        $(ids.next).disabled = isToday;
        $(ids.prev).disabled = d.getFullYear() < TODAY.getFullYear() - 1;

        const season = seasonOf(d.getMonth() + 1);
        document.body.dataset.season = season;
        $("seasonIcon").textContent = SEASONS[season].icon;

        renderCard($(ids.card), entryOf(d), d);
      }
    };
    $(ids.prev).onclick = () => { if (!$(ids.prev).disabled) { view.current = addDays(view.current, -1); view.render(); } };
    $(ids.next).onclick = () => { if (view.current < TODAY) { view.current = addDays(view.current, 1); view.render(); } };
    $(ids.goToday).onclick = () => { view.current = TODAY; view.render(); };
    return view;
  }

  const todayView = makeDayView(
    { date: "dateMain", goToday: "goToday", prev: "prevDay", next: "nextDay", card: "factCard", section: "view-today" }, entryFor);
  const fushigiView = makeDayView(
    { date: "fDateMain", goToday: "fGoToday", prev: "fPrevDay", next: "fNextDay", card: "fushigiCard", section: "view-fushigi" }, fushigiFor);
  const kotobaView = makeDayView(
    { date: "kDateMain", goToday: "kGoToday", prev: "kPrevDay", next: "kNextDay", card: "kotobaCard", section: "view-kotoba" }, kotobaFor);

  document.addEventListener("keydown", e => {
    if ($("modal").hidden) {
      const section = document.querySelector(".view:not([hidden])");
      const move = section.querySelectorAll(".nav-btn");
      if (move.length) {
        if (e.key === "ArrowLeft") move[0].click();
        if (e.key === "ArrowRight") move[1].click();
      }
    }
    if (e.key === "Escape") closeModal();
  });

  // ---------- 連続日数・集めた数 ----------
  function recordVisit() {
    const t = ymd(TODAY);
    if (!state.visits.includes(t)) { state.visits.push(t); state.visits = state.visits.slice(-400); save(); }
  }
  function streak() {
    const set = new Set(state.visits);
    let n = 0, d = TODAY;
    while (set.has(ymd(d))) { n++; d = addDays(d, -1); }
    return n;
  }
  const readCount = () => ALL.filter(f => state.read[f.id]).length;
  function updateStats() {
    $("statCollected").textContent = readCount();
    $("statTotal").textContent = ALL.length;
    $("statStreak").textContent = streak();
  }

  // ---------- 過去の一覧 ----------
  // きょうから前の日へさかのぼって一覧にする（「前の日」ボタンで行ける範囲と同じ：去年の1月1日まで）
  const HISTORY_START = new Date(TODAY.getFullYear() - 1, 0, 1);
  const HISTORY_PAGE = 30;
  let historyShown = HISTORY_PAGE;
  let historyFilter = "all";
  let historySource = "facts";
  const historyEntry = d => (historySource === "fushigi" ? fushigiFor : historySource === "kotoba" ? kotobaFor : entryFor)(d);

  function pastDays() {
    const days = [];
    for (let d = TODAY; d >= HISTORY_START; d = addDays(d, -1)) days.push(d);
    return days;
  }

  function renderHistory() {
    $("historySource").innerHTML = [["facts", "📘 豆知識"], ["fushigi", "🔍 日常のふしぎ"], ["kotoba", "📜 ことばの知恵"]].map(([v, l]) =>
      `<button class="filter ${historySource === v ? "active" : ""}" data-hsource="${v}">${l}</button>`).join("");
    const opts = [["all", "すべて"], ["unread", "まだ読んでない"], ["read", "読んだ"], ["fav", "★ お気に入り"]];
    $("historyFilters").innerHTML = opts.map(([v, l]) =>
      `<button class="filter ${historyFilter === v ? "active" : ""}" data-hfilter="${v}">${l}</button>`).join("");

    let days = pastDays();
    if (historyFilter === "fav") {
      days = days.filter(d => state.favs.includes(historyEntry(d).fact.id));
    } else if (historyFilter !== "all") {
      days = days.filter(d => !!state.read[historyEntry(d).fact.id] === (historyFilter === "read"));
    }
    const shown = days.slice(0, historyShown);
    $("historyMore").hidden = shown.length >= days.length;

    if (!shown.length) {
      $("historyList").innerHTML = `<p class="zempty">${historyFilter === "unread" ? "ぜんぶ読んだよ！すごい！" : historyFilter === "fav" ? "まだお気に入りがないよ。☆ボタンで追加しよう！" : "まだないよ"}</p>`;
      return;
    }

    let html = "", lastMonth = "";
    for (const d of shown) {
      const monthKey = `${d.getFullYear()}年${d.getMonth() + 1}月`;
      if (monthKey !== lastMonth) { html += `<h3 class="hmonth">${monthKey}</h3>`; lastMonth = monthKey; }
      const entry = historyEntry(d);
      const f = entry.fact;
      const rec = state.read[f.id];
      const mark = !rec ? "" : rec.correct === true ? "⭕" : rec.correct === false ? "❌" : "👀";
      const star = state.favs.includes(f.id) ? " ★" : "";
      const ctx = entry.kind === "dated" ? `📅 ${esc(f.label)}` : entry.kind === "season" ? `${SEASONS[seasonOf(f.month)].icon} 季節` : "";
      const isToday = +d === +TODAY;
      html += `<button class="hitem ${rec ? "" : "unread"}" data-day="${ymd(d)}">
        <span class="hdate"><b>${d.getMonth() + 1}/${d.getDate()}</b><small>${isToday ? "きょう" : WEEK[d.getDay()]}</small></span>
        <span class="hbody">
          <span class="zmeta">${CAT_ICON[f.cat] || ""} ${esc(f.cat)}${ctx ? `・${ctx}` : ""} ${mark}${star}</span>
          <span class="ztitle">${rec ? esc(f.title) : `❓ ${esc(f.quiz.q)}`}</span>
        </span>
      </button>`;
    }
    $("historyList").innerHTML = html;
  }
  $("historyFilters").onclick = e => {
    const b = e.target.closest("[data-hfilter]");
    if (b) { historyFilter = b.dataset.hfilter; historyShown = HISTORY_PAGE; renderHistory(); }
  };
  $("historySource").onclick = e => {
    const b = e.target.closest("[data-hsource]");
    if (b) { historySource = b.dataset.hsource; historyShown = HISTORY_PAGE; renderHistory(); }
  };
  $("historyMore").onclick = () => { historyShown += HISTORY_PAGE; renderHistory(); };
  $("historyList").onclick = e => {
    const b = e.target.closest("[data-day]");
    if (!b) return;
    const [y, m, dd] = b.dataset.day.split("-").map(Number);
    const d = new Date(y, m - 1, dd);
    const entry = historyEntry(d);
    openModal(entry.fact, entry, d);
  };

  // ---------- モーダル ----------
  function openModal(f, entry, date) {
    if (!entry) {
      entry = { fact: f, kind: f.fushigi ? "fushigi" : f.date ? "dated" : f.month ? "season" : "general" };
      date = f.fushigi ? null : TODAY;
      if (f.date) date = new Date(TODAY.getFullYear(), +f.date.slice(0, 2) - 1, +f.date.slice(3));
    }
    renderCard($("modalCard"), entry, date);
    $("modal").hidden = false;
  }
  function closeModal() {
    if ($("modal").hidden) return;
    $("modal").hidden = true;
    if (!$("view-history").hidden) renderHistory();
  }
  $("modal").onclick = e => { if (e.target.closest("[data-close]")) closeModal(); };

  // ---------- タブ ----------
  document.querySelectorAll(".tab").forEach(tab => {
    tab.onclick = () => {
      document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t === tab));
      const v = tab.dataset.view;
      $("view-today").hidden = v !== "today";
      $("view-history").hidden = v !== "history";
      $("view-fushigi").hidden = v !== "fushigi";
      $("view-kotoba").hidden = v !== "kotoba";
      if (v === "history") { historyShown = HISTORY_PAGE; renderHistory(); }
      else if (v === "fushigi") fushigiView.render();
      else if (v === "kotoba") kotobaView.render();
      else todayView.render();
    };
  });

  // ---------- 開始 ----------
  recordVisit();
  updateStats();
  todayView.render();
})();
