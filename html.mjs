// Generates a single self-contained `records.html` from journal records.
// The page is the offline library view: a clickable table of contents on the
// left and collapsible, searchable, sortable category sections on the right.
// No external resources are used; all behaviour is inline and degrades without JS.

const PAGE_TITLE = '日常记录';
const TITLE_LIMIT = 12;
const PREFERRED = ['知识', '生活', '情绪', '待办', '杂事'];

// Warm, natural icons for each category (falls back to a leaf for unclassified).
const CATEGORY_ICONS = {
  '知识': '📚',
  '生活': '🌻',
  '情绪': '🌈',
  '待办': '📝',
  '杂事': '🍂',
};
const categoryIcon = (name) => CATEGORY_ICONS[name] ?? '🍃';

const esc = (value) => String(value)
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function titleOf(text) {
  const first = String(text).split(/\r?\n/).map((line) => line.trim()).find((line) => line.length > 0);
  if (!first) return '未命名';
  // Strip leading list markers / punctuation so the fallback is a short theme-ish
  // fragment, not the raw opening of the note.
  const cleaned = first.replace(/^[\s#*>.\-、。·:：，,【】\[\]（）()]+/, '').trim() || first;
  return cleaned.length > TITLE_LIMIT ? `${cleaned.slice(0, TITLE_LIMIT)}…` : cleaned;
}

function formatLocal(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function orderCategories(names) {
  const present = [...new Set(names)];
  const preferred = PREFERRED.filter((name) => present.includes(name));
  const rest = present
    .filter((name) => !PREFERRED.includes(name) && !name.startsWith('未分类'))
    .sort((left, right) => left.localeCompare(right, 'zh'));
  const unclassified = present
    .filter((name) => name.startsWith('未分类'))
    .sort((left, right) => left.localeCompare(right, 'zh'));
  return [...preferred, ...rest, ...unclassified];
}

// Maps raw store rows into library entries. Decision m01266: the first label is
// the category and the remaining labels join the tags. The title prefers the
// stored AI theme and falls back to a short first-line summary.
export function buildEntries(records) {
  return records.map(({ record, text }) => {
    const labels = Array.isArray(record.labels) ? record.labels : [];
    const tags = [...labels.slice(1), ...(Array.isArray(record.tags) ? record.tags : [])];
    return {
      id: record.id,
      createdAt: record.createdAt,
      category: labels[0] || '未分类',
      tags: [...new Set(tags)],
      title: record.title || titleOf(text),
      body: text,
    };
  });
}

function tagList(tags) {
  return tags.map((tag) => `<span class="tag">#${esc(tag)}</span>`).join('');
}

function previewOf(text) {
  const lines = String(text).split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
  if (!lines.length) return '';
  const preview = lines.slice(0, 2).join(' ');
  return lines.length > 2 ? `${preview} …` : preview;
}

function entryBlock(entry) {
  const tags = entry.tags.length ? ` <span class="tags">${tagList(entry.tags)}</span>` : '';
  const time = entry.createdAt
    ? ` <time datetime="${esc(entry.createdAt)}">${esc(formatLocal(entry.createdAt))}</time>` : '';
  const search = esc(`${entry.title} ${entry.tags.join(' ')}`.toLowerCase());
  return `<details class="note" id="note-${esc(entry.id)}" data-search="${search}" data-time="${esc(entry.createdAt)}">`
    + `<summary>`
    + `<h3>${esc(entry.title)}</h3>`
    + `<div class="meta">${time}${tags}</div>`
    + `<p class="preview">${esc(previewOf(entry.body))}</p>`
    + `</summary>`
    + `<div class="body">${esc(entry.body)}</div>`
    + `</details>`;
}

function sectionBlock(category, list, index) {
  const items = list.map(entryBlock).join('\n');
  return `<details class="cat" id="cat-${index}" data-category="${esc(category)}" open>`
    + `<summary>`
    + `<span class="icon" aria-hidden="true">${categoryIcon(category)}</span>`
    + `<h2>${esc(category)} <span class="count">${list.length}</span></h2>`
    + `<span class="chevron" aria-hidden="true">›</span>`
    + `</summary>`
    + `<div class="cat-body">${items}</div>`
    + `</details>`;
}

function tocBlock(category, list, index) {
  const links = list.map((entry) => `<li><a href="#note-${esc(entry.id)}">${esc(entry.title)}</a></li>`).join('');
  return `<li data-category="${esc(category)}"><a href="#cat-${index}"><span class="icon" aria-hidden="true">${categoryIcon(category)}</span>${esc(category)} <span class="count">${list.length}</span></a>`
    + `<ul>${links}</ul></li>`;
}

const CSS = `
:root { color-scheme: light dark; --bg:#faf5ec; --surface:#fffcf5; --surface-soft:rgba(255,252,245,.86); --fg:#3f3628; --muted:#8c7f6a; --border:#ece2cf; --accent:#c97b3d; --accent-soft:rgba(201,123,61,.12); --on-accent:#fff8ef; --shadow:0 1px 3px rgba(120,90,50,.10); }
@media (prefers-color-scheme: dark) { :root { --bg:#211a12; --surface:#2a2218; --surface-soft:rgba(42,34,24,.84); --fg:#ede4d3; --muted:#a3977f; --border:#3a3023; --accent:#e2a465; --accent-soft:rgba(226,164,101,.16); --on-accent:#241809; --shadow:0 1px 3px rgba(0,0,0,.45); } }
* { box-sizing:border-box; }
html, body { margin:0; padding:0; }
body { background: var(--bg); color:var(--fg); font:15.5px/1.7 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif; }
.scene { position:fixed; inset:0; z-index:0; pointer-events:none; }
.scene svg { width:100%; height:100%; display:block; }
.wrap { position:relative; z-index:1; display:flex; min-height:100vh; }
.toc { width:280px; flex:0 0 280px; padding:24px 20px; border-inline-end:1px solid var(--border); background:var(--surface-soft); backdrop-filter:blur(8px); position:sticky; top:0; height:100vh; overflow:auto; }
.toc h1 { font-size:20px; margin:0 0 4px; display:flex; align-items:center; gap:8px; }
.toc h1::before { content:"📓"; font-size:20px; }
.toc .count { color:var(--muted); margin:0 0 14px; font-size:13px; }
.toc ul { list-style:none; margin:0; padding-inline-start:0; }
.toc li { margin:3px 0; }
.toc li ul { padding-inline-start:13px; margin-inline-start:6px; border-inline-start:1px solid var(--border); }
.toc a { color:inherit; text-decoration:none; display:block; padding:3px 7px; border-radius:6px; }
.toc a:hover { color:var(--accent); background:var(--accent-soft); }
.toc li > a { font-weight:600; }
.toc a .icon { margin-inline-end:5px; }
.toc a .count { font-size:11.5px; background:var(--accent-soft); color:var(--accent); border-radius:999px; padding:0 7px; margin-inline-start:6px; }
.controls { display:flex; flex-direction:column; gap:8px; margin-bottom:16px; }
.controls input, .controls select, .controls button { font:inherit; padding:7px 10px; border:1px solid var(--border); border-radius:8px; background:var(--bg); color:var(--fg); }
.controls button { cursor:pointer; }
.controls button:hover { color:var(--accent); border-color:var(--accent); }
.controls input:focus, .controls select:focus { outline:2px solid var(--accent); outline-offset:1px; border-color:transparent; }
main { flex:1; min-width:0; padding:28px 36px; max-width:960px; }
.cat { margin-bottom:24px; background:var(--surface-soft); backdrop-filter:blur(8px); border:1px solid var(--border); border-radius:14px; box-shadow:var(--shadow); overflow:hidden; }
.cat > summary { cursor:pointer; list-style:none; display:flex; align-items:center; gap:10px; padding:13px 16px; }
.cat > summary::-webkit-details-marker { display:none; }
.cat > summary .icon { font-size:18px; line-height:1; flex:0 0 auto; }
.cat > summary h2 { margin:0; font-size:18px; flex:1; padding-inline-start:12px; border-inline-start:4px solid var(--accent); }
.cat > summary h2 .count { color:var(--accent); background:var(--accent-soft); font-size:12px; font-weight:normal; border-radius:999px; padding:1px 9px; margin-inline-start:6px; }
.cat > summary .chevron { color:var(--muted); font-size:18px; transition:transform .15s ease; flex:0 0 auto; }
.cat[open] > summary .chevron { transform:rotate(90deg); }
.cat-body { padding:2px 16px 16px; }
.note { background:var(--surface-soft); border:1px solid var(--border); border-radius:12px; box-shadow:var(--shadow); padding:14px 16px; margin-bottom:12px; transition:box-shadow .15s ease, border-color .15s ease; }
.note:hover { border-color:var(--accent); }
.note[open] { border-color:var(--accent); box-shadow:0 6px 18px rgba(120,90,50,.14); }
.note summary { cursor:pointer; list-style:none; position:relative; padding-inline-end:24px; }
.note summary::-webkit-details-marker { display:none; }
.note summary::after { content:"›"; position:absolute; right:4px; top:0; font-size:18px; line-height:1.4; color:var(--muted); transition:transform .15s ease; }
.note[open] summary::after { transform:rotate(90deg); }
.note h3 { margin:0; font-size:16px; font-weight:600; line-height:1.5; }
.note .meta { color:var(--muted); font-size:12px; margin:5px 0; }
.tags { display:inline-flex; flex-wrap:wrap; gap:5px; margin-inline-start:6px; vertical-align:middle; }
.tag { background:var(--accent-soft); color:var(--accent); font-size:11.5px; padding:1px 8px; border-radius:999px; }
.note .preview { color:var(--muted); margin:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.note .body { white-space:pre-wrap; overflow-wrap:anywhere; margin-top:12px; padding-top:12px; border-top:1px dashed var(--border); }
mark { background:var(--accent); color:var(--on-accent); padding:0 3px; border-radius:3px; }
#to-top { position:fixed; right:24px; bottom:24px; width:42px; height:42px; border-radius:50%; border:none; background:var(--accent); color:var(--on-accent); font-size:18px; cursor:pointer; opacity:0; pointer-events:none; transition:opacity .2s ease; box-shadow:0 2px 10px rgba(0,0,0,.25); }
#to-top.show { opacity:1; pointer-events:auto; }
@media print { .toc, #to-top, .scene { display:none; } main { max-width:none; padding:0; } .cat, .note { box-shadow:none; border:none; background:none; } .note { padding:12px 0; } .cat-body { padding:0; } }
`;

const SCRIPT = `
(function () {
  var search = document.getElementById('search');
  var sort = document.getElementById('sort');
  var count = document.getElementById('total-count');
  var sections = Array.prototype.slice.call(document.querySelectorAll('main .cat'));
  var total = document.querySelectorAll('main .note').length;

  function noteText(note) {
    var body = note.querySelector('.body');
    return (note.getAttribute('data-search') || '') + ' ' + (body ? body.textContent : '');
  }
  function matches(note, q) { return noteText(note).toLowerCase().indexOf(q) !== -1; }

  function clearMarks() {
    Array.prototype.slice.call(document.querySelectorAll('mark')).forEach(function (m) { m.replaceWith(m.textContent); });
  }
  function markIn(el, q) {
    if (!q || !el) return;
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(function (node) {
      var text = node.nodeValue;
      var lower = text.toLowerCase();
      if (lower.indexOf(q) === -1) return;
      var frag = document.createDocumentFragment();
      var idx = 0, pos;
      while ((pos = lower.indexOf(q, idx)) !== -1) {
        if (pos > idx) frag.appendChild(document.createTextNode(text.slice(idx, pos)));
        var mark = document.createElement('mark');
        mark.textContent = text.slice(pos, pos + q.length);
        frag.appendChild(mark);
        idx = pos + q.length;
      }
      if (idx < text.length) frag.appendChild(document.createTextNode(text.slice(idx)));
      node.parentNode.replaceChild(frag, node);
    });
  }

  function applyFilter() {
    var q = search.value.trim().toLowerCase();
    clearMarks();
    var visible = 0;
    sections.forEach(function (section) {
      var shown = 0;
      section.querySelectorAll('.note').forEach(function (note) {
        var hit = !q || matches(note, q);
        note.hidden = !hit;
        if (hit) {
          shown += 1; visible += 1;
          if (q) { markIn(note.querySelector('h3'), q); markIn(note.querySelector('.preview'), q); }
        }
      });
      section.hidden = shown === 0;
    });
    count.textContent = q ? ('匹配 ' + visible + ' / 共 ' + total + ' 条') : ('共 ' + total + ' 条');
  }

  function sortNotes(section, mode) {
    var body = section.querySelector('.cat-body') || section;
    var notes = Array.prototype.slice.call(section.querySelectorAll('.note'));
    notes.sort(function (a, b) {
      var ta = a.getAttribute('data-time') || '';
      var tb = b.getAttribute('data-time') || '';
      return mode === 'asc' ? ta.localeCompare(tb) : tb.localeCompare(ta);
    });
    notes.forEach(function (n) { body.appendChild(n); });
  }

  function applySort() {
    var mode = sort.value;
    if (mode === 'category') {
      var main = document.querySelector('main');
      sections.sort(function (a, b) {
        return (a.getAttribute('data-category') || '').localeCompare(b.getAttribute('data-category') || '', 'zh');
      }).forEach(function (s) { main.appendChild(s); });
      Array.prototype.slice.call(document.querySelectorAll('#toc-list > li')).sort(function (a, b) {
        return (a.getAttribute('data-category') || '').localeCompare(b.getAttribute('data-category') || '', 'zh');
      }).forEach(function (li) { li.parentNode.appendChild(li); });
      sections.forEach(function (s) { sortNotes(s, 'desc'); });
    } else {
      sections.forEach(function (s) { sortNotes(s, mode); });
    }
  }

  search.addEventListener('input', applyFilter);
  sort.addEventListener('change', applySort);

  var toggle = document.getElementById('toggle-all');
  if (toggle) {
    toggle.addEventListener('click', function () {
      var expanding = toggle.getAttribute('data-open') !== '1';
      sections.forEach(function (s) { s.open = expanding; });
      toggle.setAttribute('data-open', expanding ? '1' : '0');
      toggle.textContent = expanding ? '全部收起' : '全部展开';
    });
  }

  // Opening a category from the table of contents also expands it.
  Array.prototype.slice.call(document.querySelectorAll('#toc-list > li > a')).forEach(function (link) {
    link.addEventListener('click', function () {
      var href = link.getAttribute('href') || '';
      if (href.charAt(0) === '#') {
        var cat = document.getElementById(href.slice(1));
        if (cat && typeof cat.open === 'boolean') cat.open = true;
      }
    });
  });

  var toTop = document.getElementById('to-top');
  if (toTop) {
    function onScroll() { toTop.classList.toggle('show', (window.scrollY || document.documentElement.scrollTop) > 400); }
    window.addEventListener('scroll', onScroll, { passive: true });
    toTop.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });
    onScroll();
  }
})();
`;

export function renderHtml(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const list = groups.get(entry.category) ?? [];
    list.push(entry);
    groups.set(entry.category, list);
  }
  const categories = orderCategories([...groups.keys()]);
  const sections = categories.map((category, index) => sectionBlock(category, groups.get(category), index)).join('\n');
  const toc = categories.map((category, index) => tocBlock(category, groups.get(category), index)).join('\n');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(PAGE_TITLE)}</title>
<style>${CSS}</style>
</head>
<body>
<div class="scene" aria-hidden="true"><svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffe4c4"/><stop offset="0.55" stop-color="#fff1dd"/><stop offset="1" stop-color="#fdf3e4"/></linearGradient><linearGradient id="hillA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfe3b1"/><stop offset="1" stop-color="#b4d49a"/></linearGradient><linearGradient id="hillB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a8cd8c"/><stop offset="1" stop-color="#8cbc75"/></linearGradient></defs><rect width="1440" height="900" fill="url(#sky)"/><circle cx="1184" cy="168" r="64" fill="#ffd98a"/><circle cx="1184" cy="168" r="102" fill="#ffd98a" opacity="0.22"/><g fill="#ffffff" opacity="0.9"><ellipse cx="236" cy="148" rx="82" ry="26"/><ellipse cx="292" cy="128" rx="58" ry="22"/><ellipse cx="352" cy="150" rx="70" ry="24"/><ellipse cx="840" cy="212" rx="66" ry="22"/><ellipse cx="894" cy="196" rx="50" ry="18"/><ellipse cx="952" cy="214" rx="58" ry="20"/></g><g fill="#6f9d5c"><rect x="124" y="512" width="12" height="84" rx="5"/><circle cx="130" cy="492" r="42"/><rect x="304" y="552" width="10" height="66" rx="5"/><circle cx="309" cy="532" r="34"/><rect x="1040" y="534" width="12" height="78" rx="5"/><circle cx="1046" cy="514" r="40"/></g><path d="M0 644 Q 360 524 760 614 T 1440 594 L 1440 900 L 0 900 Z" fill="url(#hillA)"/><path d="M0 724 Q 500 622 960 704 T 1440 682 L 1440 900 L 0 900 Z" fill="url(#hillB)"/><g transform="translate(680, 654)"><path d="M 40 28 Q 76 28 72 2" stroke="#e8a76a" stroke-width="9" fill="none" stroke-linecap="round"/><ellipse cx="0" cy="26" rx="32" ry="26" fill="#f2d7bb"/><circle cx="0" cy="-8" r="23" fill="#f2d7bb"/><path d="M -17 -22 L -24 -46 L -4 -30 Z" fill="#e8a76a"/><path d="M 17 -22 L 24 -46 L 4 -30 Z" fill="#e8a76a"/><path d="M -14 -28 L -19 -41 L -7 -31 Z" fill="#f7b8a0"/><path d="M 14 -28 L 19 -41 L 7 -31 Z" fill="#f7b8a0"/><circle cx="-8" cy="-9" r="2.6" fill="#3a2b22"/><circle cx="8" cy="-9" r="2.6" fill="#3a2b22"/><path d="M -3 -2 L 3 -2 L 0 1 Z" fill="#e8877d"/><path d="M 0 1 Q -3 4 -6 2 M 0 1 Q 3 4 6 2" stroke="#3a2b22" stroke-width="1.4" fill="none" stroke-linecap="round"/><circle cx="-13" cy="-3" r="3" fill="#f7b8a0" opacity="0.7"/><circle cx="13" cy="-3" r="3" fill="#f7b8a0" opacity="0.7"/></g><g fill="#ffffff" opacity="0.95"><circle cx="300" cy="646" r="4"/><circle cx="316" cy="642" r="3.4"/><circle cx="308" cy="658" r="3.4"/><circle cx="966" cy="706" r="4"/><circle cx="982" cy="702" r="3.4"/><circle cx="974" cy="718" r="3.4"/></g></svg></div>
<div class="wrap">
<nav class="toc">
<h1>${esc(PAGE_TITLE)}</h1>
<p class="count" id="total-count">共 ${entries.length} 条</p>
<div class="controls">
<input id="search" type="search" placeholder="搜索标题、标签或正文…" aria-label="搜索">
<select id="sort" aria-label="排序">
<option value="desc">时间倒序</option>
<option value="asc">时间正序</option>
<option value="category">按分类</option>
</select>
<button id="toggle-all" type="button" data-open="1">全部收起</button>
</div>
<ul id="toc-list">${toc}</ul>
</nav>
<main>${sections}</main>
</div>
<button id="to-top" aria-label="返回顶部">↑</button>
<script>${SCRIPT}</script>
</body>
</html>
`;
}

// A compact self-contained index that links to each per-year volume produced by
// splitLibrary. Same offline/no-external guarantees as renderHtml.
export function renderIndex(volumes, total) {
  const list = volumes.map(({ name, year, count }) =>
    `<li><a href="${esc(name)}">${esc(year)}</a><span>${count} 条记录</span></li>`).join('\n');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>日常记录 · 分卷索引</title>
<style>
:root { --bg:#faf5ec; --fg:#3f3628; --muted:#8c7f6a; --accent:#c97b3d; --line:#ece2cf; }
@media (prefers-color-scheme: dark) { :root { --bg:#211a12; --fg:#ede4d3; --muted:#a3977f; --accent:#e2a465; --line:#3a3023; } }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.7 -apple-system, "Segoe UI", "Microsoft YaHei", system-ui, sans-serif; }
main { max-width: 720px; margin: 0 auto; padding: 40px 20px; }
h1 { font-size: 22px; margin: 0 0 4px; }
p.count { color: var(--muted); margin: 0 0 24px; }
ul { list-style: none; padding: 0; margin: 0; }
li { border: 1px solid var(--line); border-radius: 10px; margin: 0 0 12px; }
a { display: block; padding: 14px 18px; color: var(--accent); text-decoration: none; font-weight: 600; }
a:hover { background: rgba(127,127,127,0.06); }
li span { display: block; padding: 0 18px 14px; color: var(--muted); font-size: 14px; }
@media print { body { background: #fff; color: #000; } a { color: #000; } }
</style>
</head>
<body>
<main>
<h1>日常记录 · 分卷索引</h1>
<p class="count">共 ${total} 条 · ${volumes.length} 卷</p>
<ul>
${list}
</ul>
</main>
</body>
</html>
`;
}
