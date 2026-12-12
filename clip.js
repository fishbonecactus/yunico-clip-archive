const PER = 12, DAY = 864e5;
const PERIODS = {"24h": DAY, "7d": 7*DAY, "30d": 30*DAY, "3m": 91*DAY, "6m": 182*DAY, "1y": 365*DAY};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const catName = c => (c || "기타").replace(/_/g, " ");
const mq = matchMedia("(max-width:720px)");
// 검색용: 소문자 + 공백 제거, 초성 추출
const norm = s => String(s).toLowerCase().replace(/\s+/g, "");
const CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
const cho = s => [...s].map(ch => { const c = ch.charCodeAt(0) - 0xAC00; return c >= 0 && c < 11172 ? CHO[Math.floor(c / 588)] : ch; }).join("");

let clips = [], view = [];
const st = {q: "", sort: "latest", period: "all", cat: "", page: 1};

function dropdown(root, items, onPick, searchable) {
  let cur = items[0][0];
  root.innerHTML = `<button type="button" class="dd-btn" aria-haspopup="listbox" aria-expanded="false"><span></span></button><div class="dd-menu" hidden>${searchable ? '<input class="dd-q" type="search" placeholder="카테고리 찾기" aria-label="카테고리 찾기" autocomplete="off">' : ""}<ul role="listbox"></ul></div>`;
  const btn = root.firstChild, menu = root.lastChild, ul = menu.querySelector("ul"), q = menu.querySelector("input");
  const label = () => btn.firstChild.textContent = (items.find(i => i[0] === cur) || items[0])[1];
  const draw = () => {
    const k = q ? q.value.trim().toLowerCase() : "";
    ul.innerHTML = items.filter(i => !k || i[1].toLowerCase().includes(k))
      .map(([v, l, n]) => `<li role="option" tabindex="0" data-v="${esc(v)}" title="${esc(l)}" aria-selected="${v === cur}"><span class="lb">${esc(l)}</span>${n != null ? `<small>${n}</small>` : ""}</li>`).join("")
      || `<li class="none">결과 없음</li>`;
  };
  const open = o => {
    menu.hidden = !o; btn.setAttribute("aria-expanded", o); root.classList.toggle("open", o);
    if (!o) return;
    if (q) q.value = "";
    draw();
    const a = ul.querySelector("[aria-selected=true]");
    a && a.scrollIntoView({block: "nearest"});
    (q || a)?.focus({preventScroll: true});
  };
  btn.onclick = () => open(menu.hidden);
  ul.onclick = e => {
    const li = e.target.closest("li[data-v]");
    if (!li) return;
    cur = li.dataset.v; label(); open(false); btn.focus(); onPick(cur);
  };
  ul.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.target.click(); } };
  if (q) q.oninput = draw;
  root.addEventListener("keydown", e => { if (e.key === "Escape") { open(false); btn.focus(); } });
  document.addEventListener("click", e => { if (!root.contains(e.target)) open(false); });
  label();
  return {set(v) { cur = v; label(); }};
}
const ddPeriod = dropdown($("#period"), [["all","전체 기간"],["24h","24시간"],["7d","7일"],["30d","30일"],["3m","3개월"],["6m","6개월"],["1y","1년"]], v => { st.period = v; update(true); });
let ddCat;

// 날짜 문자열은 KST 기준. "YYYY-MM-DD HH:MM:SS"는 Safari에서 파싱 실패하므로 ISO로 변환
const toTs = s => s ? new Date(s.replace(" ", "T") + "+09:00").getTime() : 0;
const dotDate = s => (s || "").slice(0, 10).replace(/-/g, ".");
const fmtDur = n => {
  n = Math.round(Number(n) || 0);
  const h = Math.floor(n / 3600), m = Math.floor(n % 3600 / 60), s = n % 60;
  return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0");
};

async function load() {
  try {
    const res = await fetch("./data/clip.json", {cache: "no-cache"});
    if (!res.ok) throw new Error(res.status);
    clips = (await res.json()).map(c => ({
      ...c, _t: toTs(c.date),
      _s: norm(`${c.title || ""} ${dotDate(c.date)} ${catName(c.category)}`),
      _c: cho(norm(c.title || ""))
    }));
    readURL(); buildCats(); sync(); update();
  } catch (e) {
    console.error(e);
    $("#list").innerHTML = `<p class="empty">클립 데이터를 불러오지 못했습니다. 잠시 후 새로고침해 주세요.</p>`;
  }
}

function buildCats() {
  const n = {};
  clips.forEach(c => { if (c.category) n[c.category] = (n[c.category] || 0) + 1; });
  const items = [["", "전체 카테고리"], ...Object.entries(n)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko")).map(([k, v]) => [k, catName(k), v])];
  if (!n[st.cat]) st.cat = "";
  ddCat = dropdown($("#cat"), items, v => { st.cat = v; update(true); }, true);
  ddCat.set(st.cat);
}

function update(resetPage) {
  if (resetPage) st.page = 1;
  const q = norm(st.q), jamo = /^[ㄱ-ㅎ]+$/.test(q), lim = PERIODS[st.period], now = Date.now();
  view = clips.filter(c => (!q || c._s.includes(q) || (jamo && c._c.includes(q))) && (!lim || now - c._t <= lim) && (!st.cat || c.category === st.cat));
  view.sort(st.sort === "views" ? (a, b) => (b.views || 0) - (a.views || 0) || b._t - a._t : (a, b) => b._t - a._t);
  const pages = Math.max(1, Math.ceil(view.length / PER));
  st.page = Math.min(st.page, pages);
  render(pages); sync();
}

// 썸네일이 없는 영상(성인 제한 등): 대문과 같은 그라데이션 + 💦
const PH = `<div class="ph" role="img" aria-label="썸네일 없음">💦</div>`;
const placeholder = () => { const d = document.createElement("div"); d.innerHTML = PH; return d.firstChild; };

function render(pages) {
  const list = $("#list");
  if (!view.length) {
    list.innerHTML = `<div class="empty">조건에 맞는 클립이 없습니다.<br><button id="reset">필터 초기화</button></div>`;
  } else {
    list.innerHTML = view.slice((st.page - 1) * PER, st.page * PER).map(c => `
      <a class="card" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">
        <div class="thumb">${c.thumbnail ? `<img src="${esc(c.thumbnail)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : PH}
          ${c.duration ? `<span class="dur">${fmtDur(c.duration)}</span>` : ""}</div>
        <h3 title="${esc(c.title)}">${esc(c.title) || "제목 없음"}</h3>
        <div class="meta"><span>${dotDate(c.date)}</span><span>조회 ${Number(c.views || 0).toLocaleString()}</span><span class="cat" title="${esc(catName(c.category))}">${esc(catName(c.category))}</span></div>
      </a>`).join("");
  }
  pager(pages);
  document.querySelectorAll(".seg button").forEach(b => b.setAttribute("aria-pressed", b.dataset.sort === st.sort));
}

function pager(pages) {
  const el = $("#pager");
  if (pages <= 1) { el.innerHTML = ""; return; }
  const g = mq.matches ? 5 : 10, start = Math.floor((st.page - 1) / g) * g + 1, end = Math.min(pages, start + g - 1);
  const b = (l, n, x = "") => `<button data-page="${n}" ${x}>${l}</button>`;
  let h = start > 1 ? b("‹", start - 1, `aria-label="이전 ${g}페이지"`) : "";
  for (let i = start; i <= end; i++) h += b(i, i, i === st.page ? 'aria-current="page"' : "");
  if (end < pages) h += b("›", end + 1, `aria-label="다음 ${g}페이지"`);
  el.innerHTML = h;
}

// URL 쿼리로 상태 저장/복원 (공유·뒤로가기 대응)
function sync() {
  const u = new URLSearchParams();
  if (st.q) u.set("q", st.q);
  if (st.sort !== "latest") u.set("sort", st.sort);
  if (st.period !== "all") u.set("period", st.period);
  if (st.cat) u.set("cat", st.cat);
  if (st.page > 1) u.set("page", st.page);
  history.replaceState(null, "", u.size ? "?" + u : location.pathname);
}
function readURL() {
  const u = new URLSearchParams(location.search);
  st.q = u.get("q") || ""; st.sort = u.get("sort") === "views" ? "views" : "latest";
  st.period = PERIODS[u.get("period")] ? u.get("period") : "all";
  st.cat = u.get("cat") || ""; st.page = Math.max(1, parseInt(u.get("page")) || 1);
  $("#search").value = st.q; ddPeriod.set(st.period);
}

let timer;
$("#search").addEventListener("input", e => { clearTimeout(timer); timer = setTimeout(() => { st.q = e.target.value; update(true); }, 120); });
document.addEventListener("click", e => {
  const t = e.target.closest("[data-sort],[data-page],#reset,#theme,#random");
  if (!t) return;
  if (t.id === "random") {
    if (view.length) window.open(view[Math.floor(Math.random() * view.length)].url, "_blank", "noopener,noreferrer");
    return;
  }
  if (t.id === "theme") {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch (_) {}
    return;
  }
  if (t.id === "reset") Object.assign(st, {q: "", period: "all", cat: ""}), $("#search").value = "", ddPeriod.set("all"), ddCat.set("");
  else if (t.dataset.sort) st.sort = t.dataset.sort;
  else if (t.dataset.page) { st.page = +t.dataset.page; update(); scrollTo({top: 0, behavior: "smooth"}); return; }
  update(true);
});
$("#list").addEventListener("error", e => { if (e.target.tagName === "IMG") e.target.replaceWith(placeholder()); }, true);

const helpWrap = document.querySelector(".help-wrap"), helpBtn = $("#help");
const setHelp = o => { helpWrap.classList.toggle("open", o); helpBtn.setAttribute("aria-expanded", o); };
// 마우스 기기: hover로만 열림(클릭 무반응). 터치 기기만 탭으로 열고 닫음
helpBtn.addEventListener("click", () => { if (matchMedia("(hover:none)").matches) setHelp(!helpWrap.classList.contains("open")); });
document.addEventListener("click", e => { if (!helpWrap.contains(e.target)) setHelp(false); });
document.addEventListener("keydown", e => { if (e.key === "Escape") setHelp(false); });
mq.addEventListener("change", () => { if (clips.length) update(); });
document.addEventListener("keydown", e => {
  if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
    e.preventDefault(); $("#search").focus();
  }
});

load();
