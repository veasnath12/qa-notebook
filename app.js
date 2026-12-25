const STORAGE_KEY = 'qa_notebook_entries';
const DELETED_KEY = 'qa_notebook_deleted_ids';
const THEME_KEY = 'qa_notebook_theme';
const SIDEBAR_WIDTH_KEY = 'qa_notebook_sidebar_width';

let entries = [];
let activeId = null;
let editingId = null;
let mobileView = 'list';
let activeLevel = '';

const entryList    = document.getElementById('entryList');
const content      = document.getElementById('content');
const editor       = document.getElementById('editor');
const breadcrumb   = document.getElementById('breadcrumb');
const topbarActions = document.getElementById('topbarActions');
const inputQ       = document.getElementById('inputQuestion');
const inputA       = document.getElementById('inputAnswer');
const inputTag     = document.getElementById('inputTag');
const inputLevel   = document.getElementById('inputLevel');
const levelFilter  = document.getElementById('levelFilter');
const searchInput  = document.getElementById('searchInput');
const btnTheme     = document.getElementById('btnTheme');
const btnBackMobile = document.getElementById('btnBackMobile');
const sidebar       = document.querySelector('.sidebar');
const sidebarResizer = document.getElementById('sidebarResizer');

// ── Theme ────────────────────────────────────────────────────────────────────

function loadTheme() {
  const saved = localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  applyTheme(saved);
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  btnTheme.textContent = theme === 'dark' ? '🌙' : '☀️';
  btnTheme.title = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem(THEME_KEY, next);
  applyTheme(next);
}

// ── Sidebar resize ───────────────────────────────────────────────────────────

function loadSidebarWidth() {
  const saved = parseInt(localStorage.getItem(SIDEBAR_WIDTH_KEY), 10);
  if (saved) document.documentElement.style.setProperty('--sidebar-width', saved + 'px');
}

function initSidebarResize() {
  sidebarResizer.addEventListener('mousedown', e => {
    e.preventDefault();
    document.body.classList.add('resizing');
    sidebarResizer.classList.add('dragging');

    const onMove = ev => {
      const width = Math.min(480, Math.max(180, ev.clientX));
      document.documentElement.style.setProperty('--sidebar-width', width + 'px');
    };
    const onUp = () => {
      document.body.classList.remove('resizing');
      sidebarResizer.classList.remove('dragging');
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      localStorage.setItem(SIDEBAR_WIDTH_KEY, sidebar.getBoundingClientRect().width);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

// ── Mobile view ──────────────────────────────────────────────────────────────

function setMobileView(view) {
  mobileView = view;
  document.body.dataset.mobileView = view;
}

function goBackToList() {
  if (editor.style.display !== 'none') {
    document.getElementById('btnCancel').click();
  }
  setMobileView('list');
}

// ── Data ─────────────────────────────────────────────────────────────────────

function load() {
  let fromFile = [];
  let fromStorage = [];
  try { fromFile = window.__QA_ENTRIES__ || []; } catch { fromFile = []; }
  try { fromStorage = JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; } catch { fromStorage = []; }

  // Merge: whichever copy of an entry was updated more recently wins —
  // a genuine local edit should win over a shipped file, but a shipped
  // file update should also win over a stale localStorage snapshot.
  // Local copies saved before levels existed inherit the shipped level.
  const map = new Map();
  fromFile.forEach(e => map.set(e.id, e));
  fromStorage.forEach(e => {
    const existing = map.get(e.id);
    if (!existing || e.updatedAt >= existing.updatedAt) {
      map.set(e.id, { level: existing?.level, ...e });
    }
  });
  loadDeletedIds().forEach(id => map.delete(id));
  entries = Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt);
}

function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
}

function loadDeletedIds() {
  try { return JSON.parse(localStorage.getItem(DELETED_KEY)) || []; } catch { return []; }
}

function markDeleted(id) {
  localStorage.setItem(DELETED_KEY, JSON.stringify([...new Set([...loadDeletedIds(), id])]));
}

function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function fmtDate(ts) {
  const d = new Date(ts);
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
    + ' · ' + d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

function fmtDateShort(ts) {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function renderList(filter = '') {
  const q = filter.toLowerCase();
  const filtered = entries.filter(e =>
    (!activeLevel || e.level === activeLevel) && (
      e.question.toLowerCase().includes(q) ||
      e.answer.toLowerCase().includes(q) ||
      (e.tag || '').toLowerCase().includes(q)
    )
  );

  entryList.innerHTML = '';
  if (!filtered.length) {
    entryList.innerHTML = '<li style="padding:12px;color:var(--text-muted);font-size:12px;text-align:center;">No entries found</li>';
    return;
  }

  filtered
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .forEach(e => {
      const li = document.createElement('li');
      li.className = 'entry-item' + (e.id === activeId ? ' active' : '');
      li.dataset.id = e.id;
      li.innerHTML = `
        <div class="entry-item-q" data-tooltip="${escHtml(e.question)}">${escHtml(e.question)}</div>
        <div class="entry-item-meta">
          ${e.tag ? `<span class="entry-tag">${escHtml(e.tag)}</span>` : ''}
          <span class="entry-date">${fmtDateShort(e.updatedAt)}</span>
        </div>`;
      li.addEventListener('click', () => selectEntry(e.id));
      entryList.appendChild(li);
    });
}

function setLevelFilter(level) {
  activeLevel = level;
  levelFilter.querySelectorAll('.level-chip').forEach(chip => {
    const isActive = chip.dataset.level === level;
    chip.classList.toggle('active', isActive);
    chip.setAttribute('aria-pressed', isActive);
  });
  renderList(searchInput.value);
}

function renderEmptyState() {
  content.innerHTML = `<div class="empty-state">
    <div class="empty-icon">&#128218;</div>
    <p>No entry selected.</p>
    <p class="muted">Click <strong>+</strong> to start recording.</p>
  </div>`;
}

function selectEntry(id) {
  activeId = id;
  editingId = null;
  hideEditor();
  renderList(searchInput.value);
  const e = entries.find(x => x.id === id);
  if (!e) return;
  breadcrumb.textContent = truncate(e.question, 60);
  topbarActions.style.display = 'flex';
  content.innerHTML = `
    <div class="view-entry">
      <div class="view-date">${fmtDate(e.updatedAt)}</div>
      <div class="view-block question">
        <div class="view-block-label">Question</div>
        <div class="view-block-body">${escHtml(e.question)}</div>
      </div>
      <div class="view-block answer">
        <div class="view-block-label">Answer</div>
        <div class="view-block-body md-body">${renderMarkdown(e.answer)}</div>
      </div>
      ${e.tag ? `<div class="view-tag-row"><span class="view-tag">${escHtml(e.tag)}</span></div>` : ''}
    </div>`;
  setMobileView('detail');
}

function showEditor(entry = null) {
  if (entry) {
    inputQ.value   = entry.question;
    inputA.value   = entry.answer;
    inputTag.value = entry.tag || '';
    inputLevel.value = entry.level || '';
    editingId      = entry.id;
  } else {
    inputQ.value = inputA.value = inputTag.value = inputLevel.value = '';
    editingId = null;
  }
  editor.style.display = 'flex';
  inputQ.focus();
  setMobileView('detail');
}

function hideEditor() {
  editor.style.display = 'none';
  editingId = null;
}

function saveEntry() {
  const q = inputQ.value.trim();
  const a = inputA.value.trim();
  if (!q || !a) {
    highlight(q ? inputA : inputQ);
    return;
  }
  const tag = inputTag.value.trim();
  const level = inputLevel.value;
  const now = Date.now();

  if (editingId) {
    const idx = entries.findIndex(x => x.id === editingId);
    if (idx !== -1) {
      entries[idx] = { ...entries[idx], question: q, answer: a, tag, level, updatedAt: now };
      save();
      selectEntry(editingId);
      renderList(searchInput.value);
    }
  } else {
    const entry = { id: genId(), question: q, answer: a, tag, level, createdAt: now, updatedAt: now };
    entries.unshift(entry);
    save();
    selectEntry(entry.id);
    renderList(searchInput.value);
  }
  hideEditor();
}

function deleteEntry(id) {
  if (!confirm('Delete this entry?')) return;
  entries = entries.filter(e => e.id !== id);
  markDeleted(id);
  save();
  activeId = null;
  topbarActions.style.display = 'none';
  breadcrumb.textContent = 'Select or create an entry';
  renderEmptyState();
  renderList(searchInput.value);
  setMobileView('list');
}

function highlight(el) {
  el.style.borderColor = 'var(--danger)';
  el.focus();
  setTimeout(() => el.style.borderColor = '', 1200);
}

function escHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function truncate(s, n) {
  return s.length > n ? s.slice(0, n) + '…' : s;
}

// ── Markdown renderer ─────────────────────────────────────────────────────────

function copyCode(btn) {
  const code = btn.closest('.md-code-block').querySelector('code').textContent;
  navigator.clipboard.writeText(code).then(() => {
    btn.textContent = 'Copied!';
    setTimeout(() => { btn.textContent = 'Copy'; }, 1600);
  });
}

function inlineMarkup(text) {
  return text
    .replace(/`([^`]+)`/g, '<code class="md-icode">$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
    .replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
}

function renderTable(lines) {
  const parseCells = line =>
    line.replace(/^\||\|$/g, '').split('|').map(c => c.trim());

  const headers = parseCells(lines[0]);
  const body    = lines.slice(2).filter(l => /\|/.test(l));

  const thead = '<tr>' + headers.map(h => `<th>${inlineMarkup(escHtml(h))}</th>`).join('') + '</tr>';
  const tbody = body.map(row => {
    const cells = parseCells(row);
    return '<tr>' + cells.map(c => `<td>${inlineMarkup(escHtml(c))}</td>`).join('') + '</tr>';
  }).join('');

  return `<div class="md-table-wrap"><table class="md-table"><thead>${thead}</thead><tbody>${tbody}</tbody></table></div>`;
}

const LIST_ITEM_RE = /^(\s*)([-*+]|\d+[.)]) (.*)$/;

function renderTextAndLists(lines) {
  const segments = [];
  lines.forEach(line => {
    const last = segments[segments.length - 1];
    const m = line.match(LIST_ITEM_RE);
    if (m) {
      const item = {
        indent: m[1].replace(/\t/g, '    ').length,
        ordered: /\d/.test(m[2]),
        start: parseInt(m[2], 10),
        lines: [m[3]],
      };
      if (last && last.items) last.items.push(item);
      else segments.push({ items: [item] });
    } else if (last && last.items && /^\s/.test(line)) {
      last.items[last.items.length - 1].lines.push(line.trim());
    } else if (last && last.text) {
      last.text.push(line);
    } else {
      segments.push({ text: [line] });
    }
  });
  return segments.map(s => s.items
    ? renderListItems(s.items)
    : `<p class="md-p">${renderLines(s.text)}</p>`
  ).join('');
}

function renderLines(lines) {
  return lines.map(l => inlineMarkup(escHtml(l))).join('<br>');
}

function renderListItems(items) {
  let html = '';
  let i = 0;
  while (i < items.length) {
    const { indent, ordered, start } = items[i];
    let lis = '';
    while (i < items.length && items[i].indent <= indent && items[i].ordered === ordered) {
      const item = items[i++];
      const childStart = i;
      while (i < items.length && items[i].indent > indent) i++;
      lis += `<li>${renderLines(item.lines)}${renderListItems(items.slice(childStart, i))}</li>`;
    }
    html += ordered
      ? `<ol class="md-list"${start !== 1 ? ` start="${start}"` : ''}>${lis}</ol>`
      : `<ul class="md-list">${lis}</ul>`;
  }
  return html;
}

function renderMarkdown(raw) {
  if (!raw) return '';

  // 1. Pull out fenced code blocks before any escaping
  const blocks = [];
  let text = raw.replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    const i = blocks.length;
    blocks.push({ lang: lang.trim(), code: code.replace(/\n$/, '') });
    return `\n\n\x00BLK${i}\x00\n\n`;
  });

  // 2. Split into paragraph-level chunks on blank lines
  const chunks = text.split(/\n{2,}/);

  const html = chunks.map(chunk => {
    chunk = chunk.trim();
    if (!chunk) return '';

    // Restore a standalone code block placeholder
    const soloMatch = chunk.match(/^\x00BLK(\d+)\x00$/);
    if (soloMatch) return renderCodeBlock(blocks[+soloMatch[1]]);

    const lines = chunk.split('\n');

    // Heading
    const headMatch = lines[0].match(/^(#{1,4}) (.+)/);
    if (headMatch && lines.length === 1) {
      const lvl = headMatch[1].length;
      return `<h${lvl} class="md-h md-h${lvl}">${inlineMarkup(escHtml(headMatch[2]))}</h${lvl}>`;
    }

    // Horizontal rule
    if (/^[-*]{3,}$/.test(lines[0]) && lines.length === 1)
      return '<hr class="md-hr">';

    // Table
    if (lines.length >= 2 && /\|/.test(lines[0]) && /^\|?[-| :]+\|?$/.test(lines[1]))
      return renderTable(lines);

    return renderTextAndLists(lines);
  }).join('');

  return html;
}

function renderCodeBlock({ lang, code }) {
  const label = lang || 'text';
  return `<div class="md-code-block">
    <div class="md-code-header">
      <span class="md-code-lang">${escHtml(label)}</span>
      <button class="md-copy-btn" onclick="copyCode(this)">Copy</button>
    </div>
    <pre><code>${escHtml(code)}</code></pre>
  </div>`;
}

document.getElementById('btnNew').addEventListener('click', () => {
  activeId = null;
  editingId = null;
  renderList(searchInput.value);
  topbarActions.style.display = 'none';
  breadcrumb.textContent = 'New Entry';
  content.innerHTML = '';
  showEditor();
});

document.getElementById('btnEdit').addEventListener('click', () => {
  const e = entries.find(x => x.id === activeId);
  if (e) showEditor(e);
});

document.getElementById('btnDelete').addEventListener('click', () => {
  if (activeId) deleteEntry(activeId);
});

document.getElementById('btnSave').addEventListener('click', saveEntry);

document.getElementById('btnCancel').addEventListener('click', () => {
  hideEditor();
  if (activeId) {
    selectEntry(activeId);
  } else {
    breadcrumb.textContent = 'Select or create an entry';
    topbarActions.style.display = 'none';
    renderEmptyState();
    setMobileView('list');
  }
});

searchInput.addEventListener('input', () => renderList(searchInput.value));

levelFilter.addEventListener('click', e => {
  const chip = e.target.closest('.level-chip');
  if (chip) setLevelFilter(chip.dataset.level);
});

btnTheme.addEventListener('click', toggleTheme);
btnBackMobile.addEventListener('click', goBackToList);

document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    if (editor.style.display !== 'none') saveEntry();
  }
  if (e.key === 'Escape' && editor.style.display !== 'none') {
    document.getElementById('btnCancel').click();
  }
});

loadTheme();
loadSidebarWidth();
initSidebarResize();
load();
renderList();
setMobileView('list');
