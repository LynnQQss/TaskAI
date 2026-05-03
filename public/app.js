/* TaskAI — client state + PRD sort/filter + AI preview */

const STORAGE_KEY = 'taskai-v1';

/** @typedef {{ id: string, title: string, priority: 'P0'|'P1'|'P2'|'P3', dueDate: string|null, completed: boolean, completedAt: number|null, parentId: string|null, createdAt: number, updatedAt: number }} Task */

function now() {
  return Date.now();
}

function loadTasks() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    const list = Array.isArray(arr) ? arr.map(normalizeTask).filter(Boolean) : [];
    return repairOrphans(list);
  } catch {
    return [];
  }
}

/** @param {Task[]} list */
function repairOrphans(list) {
  const ids = new Set(list.map((t) => t.id));
  return list.map((t) => {
    if (t.parentId && !ids.has(t.parentId)) {
      return { ...t, parentId: null };
    }
    return t;
  });
}

/** @param {any} t */
function normalizeTask(t) {
  if (!t || typeof t.title !== 'string') return null;
  const id = typeof t.id === 'string' ? t.id : crypto.randomUUID();
  const priority = ['P0', 'P1', 'P2', 'P3'].includes(t.priority) ? t.priority : 'P2';
  return {
    id,
    title: t.title.trim(),
    priority,
    dueDate: t.dueDate == null || t.dueDate === '' ? null : String(t.dueDate),
    completed: Boolean(t.completed),
    completedAt: typeof t.completedAt === 'number' ? t.completedAt : null,
    parentId: typeof t.parentId === 'string' ? t.parentId : null,
    createdAt: typeof t.createdAt === 'number' ? t.createdAt : now(),
    updatedAt: typeof t.updatedAt === 'number' ? t.updatedAt : now(),
  };
}

/** @param {Task[]} tasks */
function saveTasks(tasks) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
}

const PRIORITY_RANK = { P0: 0, P1: 1, P2: 2, P3: 3 };

/** @param {Task} a @param {Task} b */
function compareTasks(a, b) {
  if (a.completed !== b.completed) return a.completed ? 1 : -1;
  const pr = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  if (pr !== 0) return pr;
  const da = a.dueDate ? new Date(a.dueDate + 'T12:00:00').getTime() : Infinity;
  const db = b.dueDate ? new Date(b.dueDate + 'T12:00:00').getTime() : Infinity;
  if (da !== db) return da - db;
  return a.createdAt - b.createdAt;
}

/** @param {Task[]} tasks */
function sortTasks(tasks) {
  return [...tasks].sort(compareTasks);
}

/** @type {Task[]} */
let tasks = sortTasks(repairOrphans(loadTasks()));

/** @type {'all'|'active'|'completed'} */
let filterMode = 'all';

let searchQuery = '';

/** @type {{ title: string, priority: string, hint: string, selected: boolean }[]} */
let aiDraft = [];
let aiSourceText = '';

const el = {
  taskInput: /** @type {HTMLInputElement} */ (document.getElementById('task-input')),
  prioritySelect: /** @type {HTMLSelectElement} */ (document.getElementById('priority-select')),
  dueDate: /** @type {HTMLInputElement} */ (document.getElementById('due-date')),
  btnAdd: document.getElementById('btn-add'),
  btnAi: document.getElementById('btn-ai'),
  aiStatus: document.getElementById('ai-status'),
  aiPreviewWrap: document.getElementById('ai-preview-wrap'),
  aiPreviewGrid: document.getElementById('ai-preview-grid'),
  aiMockBadge: document.getElementById('ai-mock-badge'),
  aiClear: document.getElementById('ai-clear'),
  aiAdopt: document.getElementById('ai-adopt'),
  taskList: document.getElementById('task-list'),
  emptyState: document.getElementById('empty-state'),
  listCount: document.getElementById('list-count'),
  searchInput: /** @type {HTMLInputElement} */ (document.getElementById('search-input')),
  statTotal: document.getElementById('stat-total'),
  statDone: document.getElementById('stat-done'),
  statPending: document.getElementById('stat-pending'),
  statDueHint: document.getElementById('stat-due-hint'),
  statRingTotal: document.getElementById('stat-ring-total'),
  statRingDone: document.getElementById('stat-ring-done'),
  statRingPending: document.getElementById('stat-ring-pending'),
  statPctTotal: document.getElementById('stat-pct-total'),
  statPctDone: document.getElementById('stat-pct-done'),
  statPctPending: document.getElementById('stat-pct-pending'),
  editModal: document.getElementById('edit-modal'),
  editTitle: /** @type {HTMLInputElement} */ (document.getElementById('edit-input-title')),
  editPriority: /** @type {HTMLSelectElement} */ (document.getElementById('edit-priority')),
  editDue: /** @type {HTMLInputElement} */ (document.getElementById('edit-due')),
  editCancel: document.getElementById('edit-cancel'),
  editSave: document.getElementById('edit-save'),
  toast: document.getElementById('toast'),
};

/** @type {string|null} */
let editingId = null;

function toast(msg, isError = false) {
  if (!el.toast) return;
  el.toast.textContent = msg;
  el.toast.classList.remove('hidden', 'bg-slate-800', 'bg-red-600');
  el.toast.classList.add(isError ? 'bg-red-600' : 'bg-slate-800');
  el.toast.classList.remove('pointer-events-none');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    el.toast.classList.add('hidden', 'pointer-events-none');
  }, 3200);
}

/** @param {Task} t */
function matchesFilter(t) {
  if (filterMode === 'all') return true;
  if (filterMode === 'active') return !t.completed;
  return t.completed;
}

/** @param {Task} t */
function matchesSearch(t) {
  const q = searchQuery.trim().toLowerCase();
  if (!q) return true;
  return t.title.toLowerCase().includes(q);
}

/** @returns {Task[]} */
function visibleRoots() {
  const roots = tasks.filter((t) => !t.parentId);
  return sortTasks(roots).filter((root) => {
    const children = tasks.filter((t) => t.parentId === root.id);
    const q = searchQuery.trim().toLowerCase();
    const rootHit = !q || root.title.toLowerCase().includes(q);
    const anyChildHit = children.some((c) => !q || c.title.toLowerCase().includes(q));
    if (q && !rootHit && !anyChildHit) return false;
    if (filterMode === 'all') return true;
    return matchesFilter(root) || children.some(matchesFilter);
  });
}

/** @param {Task} root @returns {Task[]} */
function visibleChildrenForRoot(root) {
  const q = searchQuery.trim().toLowerCase();
  const rootHit = !q || root.title.toLowerCase().includes(q);
  return sortTasks(tasks.filter((t) => t.parentId === root.id)).filter((child) => {
    if (!matchesFilter(child)) return false;
    if (!q) return true;
    if (rootHit) return true;
    return child.title.toLowerCase().includes(q);
  });
}

function priorityBadgeClass(p) {
  switch (p) {
    case 'P0':
      return 'bg-red-50 text-red-700 border-red-100';
    case 'P1':
      return 'bg-tertiary/10 text-tertiary border-orange-100';
    case 'P2':
      return 'bg-primary/10 text-primary border-blue-100';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

function priorityLabel(p) {
  const map = { P0: 'P0 紧急', P1: 'P1 重要', P2: 'P2 普通', P3: 'P3 低' };
  return map[p] || p;
}

function formatDue(due) {
  if (!due) return '—';
  const d = new Date(due + 'T12:00:00');
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const cmp = new Date(d);
  cmp.setHours(0, 0, 0, 0);
  const diff = Math.round((cmp - today) / 86400000);
  if (diff === 0) return '今天截止';
  if (diff === 1) return '明天截止';
  if (diff === -1) return '昨天';
  return due;
}

function setRing(circleEl, pctEl, fraction) {
  const c = 176 * (1 - Math.min(1, Math.max(0, fraction)));
  if (circleEl) circleEl.setAttribute('stroke-dashoffset', String(c));
  if (pctEl) pctEl.textContent = `${Math.round(fraction * 100)}%`;
}

function renderStats() {
  const total = tasks.length;
  const done = tasks.filter((t) => t.completed).length;
  const pending = total - done;
  if (el.statTotal) el.statTotal.textContent = String(total);
  if (el.statDone) el.statDone.textContent = String(done);
  if (el.statPending) el.statPending.textContent = String(pending);

  const todayStr = new Date().toISOString().slice(0, 10);
  const dueToday = tasks.filter((t) => !t.completed && t.dueDate === todayStr).length;
  if (el.statDueHint) {
    el.statDueHint.innerHTML =
      dueToday > 0
        ? `<span class="material-symbols-outlined text-[14px] mr-1">event</span>今日到期 ${dueToday} 条`
        : `<span class="material-symbols-outlined text-[14px] mr-1">schedule</span>今日无到期`;
  }

  setRing(el.statRingTotal, el.statPctTotal, total ? done / total : 0);
  setRing(el.statRingDone, el.statPctDone, total ? done / total : 0);
  setRing(el.statRingPending, el.statPctPending, total ? pending / total : 0);
}

/** @param {Task} t @param {{ child?: boolean }} opts */
function taskRowHtml(t, opts = {}) {
  const isChild = Boolean(opts.child);
  const done = t.completed;
  const badge = priorityBadgeClass(t.priority);
  const due = formatDue(t.dueDate);
  const metaDone = `<span class="text-emerald-600 text-label-md flex items-center"><span class="material-symbols-outlined text-[14px] mr-1">done_all</span>已完成</span>`;
  const metaActive = isChild
    ? `<span class="text-slate-400 text-label-md flex items-center gap-1 flex-wrap"><span class="material-symbols-outlined text-[14px]">subdirectory_arrow_right</span><span>子任务</span>${t.dueDate ? `<span class="text-slate-300">·</span><span class="material-symbols-outlined text-[14px]">calendar_today</span><span>${due}</span>` : ''}</span>`
    : `<span class="text-slate-400 text-label-md flex items-center"><span class="material-symbols-outlined text-[14px] mr-1">calendar_today</span>${due}</span>`;

  const indent = isChild
    ? 'mr-md ml-4 pl-4 border-l-2 border-blue-200/80 bg-slate-50/60 rounded-r-lg'
    : '';

  return `
<div class="p-md hover:bg-slate-50 transition-colors group flex items-start gap-md ${indent}" data-id="${t.id}" data-row="${isChild ? 'child' : 'root'}">
  <div class="pt-0.5">
    <input type="checkbox" class="task-check w-5 h-5 rounded border-slate-300 text-primary focus:ring-primary/20" data-id="${t.id}" ${done ? 'checked' : ''} aria-label="完成 ${escapeAttr(t.title)}"/>
  </div>
  <div class="flex-1 min-w-0">
    <h4 class="font-body-base ${done ? 'text-slate-400 line-through' : isChild ? 'text-slate-700' : 'text-slate-800'}">${escapeHtml(t.title)}</h4>
    <div class="flex flex-wrap items-center gap-gutter mt-1">
      <span class="px-2 py-0.5 rounded text-label-md font-label-md border ${badge}">${priorityLabel(t.priority)}</span>
      ${done ? metaDone : metaActive}
    </div>
  </div>
  <div class="flex items-center gap-1 shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
    <button type="button" class="task-edit p-2 text-slate-400 hover:text-blue-600 transition-colors rounded-lg hover:bg-white" data-id="${t.id}" aria-label="编辑">
      <span class="material-symbols-outlined">edit</span>
    </button>
    <button type="button" class="task-del p-2 text-slate-400 hover:text-red-600 transition-colors rounded-lg hover:bg-white" data-id="${t.id}" aria-label="删除">
      <span class="material-symbols-outlined">delete</span>
    </button>
  </div>
</div>`;
}

function renderTaskList() {
  const roots = visibleRoots();
  if (!el.taskList || !el.emptyState || !el.listCount) return;

  let rowCount = 0;
  const blocks = roots.map((root) => {
    const kids = visibleChildrenForRoot(root);
    rowCount += 1 + kids.length;
    let html = taskRowHtml(root, { child: false });
    for (const c of kids) {
      html += taskRowHtml(c, { child: true });
    }
    return html;
  });

  el.listCount.textContent = `${rowCount} 条`;

  if (roots.length === 0) {
    el.taskList.innerHTML = '';
    el.emptyState.classList.remove('hidden');
    const title = el.emptyState.querySelector('p.font-medium');
    const hint = el.emptyState.querySelector('p.text-label-md');
    if (tasks.length === 0) {
      if (title) title.textContent = '还没有任务';
      if (hint) hint.textContent = '试试点击下方示例，或使用 AI 拆解';
    } else {
      if (title) title.textContent = '没有符合筛选的任务';
      if (hint)
        hint.textContent =
          filterMode === 'active'
            ? '切换到「全部」或「已完成」查看其它任务'
            : searchQuery.trim()
              ? '尝试清空搜索或更换关键词'
              : '更改筛选条件试试';
    }
    return;
  }
  el.emptyState.classList.add('hidden');

  el.taskList.innerHTML = blocks.join('');

  el.taskList.querySelectorAll('.task-check').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      const id = /** @type {HTMLInputElement} */ (e.target).dataset.id;
      if (id) toggleComplete(id);
    });
  });
  el.taskList.querySelectorAll('.task-del').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      if (id && confirm('确定删除此任务？')) removeTask(id);
    });
  });
  el.taskList.querySelectorAll('.task-edit').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      if (id) openEdit(id);
    });
  });
}

function escapeHtml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(s) {
  return escapeHtml(s).replace(/'/g, '&#39;');
}

function renderAiPreview() {
  if (!el.aiPreviewWrap || !el.aiPreviewGrid) return;
  if (aiDraft.length === 0) {
    el.aiPreviewWrap.classList.add('hidden');
    el.aiPreviewGrid.innerHTML = '';
    return;
  }
  el.aiPreviewWrap.classList.remove('hidden');
  el.aiPreviewGrid.innerHTML = aiDraft
    .map(
      (row, i) => `
<div class="bg-white/70 p-md rounded-lg border border-blue-100 backdrop-blur-sm space-y-2" data-ai-idx="${i}">
  <label class="flex items-start gap-2 cursor-pointer">
    <input type="checkbox" class="ai-row-check mt-1 rounded border-slate-300 text-primary" data-ai-idx="${i}" ${row.selected ? 'checked' : ''}/>
    <div class="flex-1 min-w-0 space-y-2">
      <input type="text" value="${escapeAttr(row.title)}" class="ai-row-title w-full border border-slate-200 rounded-lg p-2 text-body-base text-slate-800" data-ai-idx="${i}"/>
      <div class="flex flex-wrap gap-2 items-center">
        <select class="ai-row-priority border-slate-200 rounded-lg text-label-md py-1 pl-2 pr-6" data-ai-idx="${i}">
          ${['P0', 'P1', 'P2', 'P3'].map((p) => `<option value="${p}" ${row.priority === p ? 'selected' : ''}>${priorityLabel(/** @type {'P0'} */ (p))}</option>`).join('')}
        </select>
        <span class="text-xs text-slate-500">${escapeHtml(row.hint || '')}</span>
      </div>
    </div>
  </label>
</div>`
    )
    .join('');

  el.aiPreviewGrid.querySelectorAll('.ai-row-check').forEach((c) => {
    c.addEventListener('change', (e) => {
      const idx = Number(/** @type {HTMLInputElement} */ (e.target).dataset.aiIdx);
      if (!Number.isNaN(idx) && aiDraft[idx]) aiDraft[idx].selected = /** @type {HTMLInputElement} */ (e.target).checked;
    });
  });
  const syncRow = (idx) => {
    const t = el.aiPreviewGrid.querySelector(`.ai-row-title[data-ai-idx="${idx}"]`);
    const p = el.aiPreviewGrid.querySelector(`.ai-row-priority[data-ai-idx="${idx}"]`);
    if (aiDraft[idx] && t) aiDraft[idx].title = /** @type {HTMLInputElement} */ (t).value;
    if (aiDraft[idx] && p) aiDraft[idx].priority = /** @type {HTMLSelectElement} */ (p).value;
  };
  el.aiPreviewGrid.querySelectorAll('.ai-row-title').forEach((inp) => {
    inp.addEventListener('input', () => syncRow(Number(/** @type {HTMLInputElement} */ (inp).dataset.aiIdx)));
  });
  el.aiPreviewGrid.querySelectorAll('.ai-row-priority').forEach((sel) => {
    sel.addEventListener('change', () => syncRow(Number(/** @type {HTMLSelectElement} */ (sel).dataset.aiIdx)));
  });
}

function persistAndRender() {
  tasks = sortTasks(repairOrphans(tasks));
  saveTasks(tasks);
  renderStats();
  renderTaskList();
}

function addTask(title, priority, dueDate, parentId = null) {
  const t = title.trim();
  if (!t) {
    toast('请输入任务标题', true);
    return;
  }
  const ts = now();
  tasks.push({
    id: crypto.randomUUID(),
    title: t,
    priority: /** @type {'P0'} */ (priority),
    dueDate: dueDate || null,
    completed: false,
    completedAt: null,
    parentId,
    createdAt: ts,
    updatedAt: ts,
  });
  persistAndRender();
}

function removeTask(id) {
  tasks = tasks.filter((t) => t.id !== id && t.parentId !== id);
  persistAndRender();
}

function toggleComplete(id) {
  const t = tasks.find((x) => x.id === id);
  if (!t) return;
  const nextDone = !t.completed;
  const ts = now();

  if (!t.parentId) {
    t.completed = nextDone;
    t.completedAt = nextDone ? ts : null;
    t.updatedAt = ts;
    const children = tasks.filter((c) => c.parentId === id);
    for (const c of children) {
      c.completed = nextDone;
      c.completedAt = nextDone ? ts : null;
      c.updatedAt = ts;
    }
  } else {
    t.completed = nextDone;
    t.completedAt = nextDone ? ts : null;
    t.updatedAt = ts;
    if (!nextDone && t.parentId) {
      const p = tasks.find((x) => x.id === t.parentId);
      if (p?.completed) {
        p.completed = false;
        p.completedAt = null;
        p.updatedAt = ts;
      }
    }
  }

  persistAndRender();
}

function openEdit(id) {
  const t = tasks.find((x) => x.id === id);
  if (!t || !el.editModal) return;
  editingId = id;
  el.editTitle.value = t.title;
  el.editPriority.value = t.priority;
  el.editDue.value = t.dueDate || '';
  el.editModal.classList.remove('hidden');
  el.editModal.classList.add('flex');
  el.editModal.setAttribute('aria-hidden', 'false');
  el.editTitle.focus();
}

function closeEdit() {
  editingId = null;
  if (!el.editModal) return;
  el.editModal.classList.add('hidden');
  el.editModal.classList.remove('flex');
  el.editModal.setAttribute('aria-hidden', 'true');
}

function saveEdit() {
  if (!editingId) return;
  const t = tasks.find((x) => x.id === editingId);
  if (!t) return;
  const title = el.editTitle.value.trim();
  if (!title) {
    toast('标题不能为空', true);
    return;
  }
  t.title = title;
  t.priority = /** @type {'P0'} */ (el.editPriority.value);
  t.dueDate = el.editDue.value || null;
  t.updatedAt = now();
  closeEdit();
  persistAndRender();
}

function updateFilterTabs() {
  document.querySelectorAll('.filter-tab').forEach((btn) => {
    const mode = /** @type {HTMLElement} */ (btn).dataset.filter;
    const on = mode === filterMode;
    btn.setAttribute('aria-selected', on ? 'true' : 'false');
    btn.classList.toggle('bg-white', on);
    btn.classList.toggle('text-blue-600', on);
    btn.classList.toggle('shadow-sm', on);
    btn.classList.toggle('text-slate-600', !on);
  });
}

function updateSidebarNav() {
  const raw = (location.hash || '#tasks').replace(/^#/, '');
  const map = {
    tasks: 'dashboard',
    'panel-list': 'tasks',
    'panel-stats': 'analytics',
    'panel-ai': 'ai',
    'ai-decompose-anchor': 'ai',
  };
  const activeKey = map[raw] || 'dashboard';
  document.querySelectorAll('.sidebar-nav').forEach((link) => {
    const key = link.getAttribute('data-nav');
    const on = key === activeKey;
    link.classList.toggle('bg-blue-50', on);
    link.classList.toggle('text-blue-600', on);
    link.classList.toggle('font-semibold', on);
    link.classList.toggle('text-slate-600', !on);
    link.classList.toggle('hover:bg-slate-50', !on);
    if (on) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

async function runAi() {
  const text = el.taskInput.value.trim();
  if (!text) {
    toast('请先输入要拆解的任务描述', true);
    return;
  }
  aiSourceText = text;
  el.btnAi.disabled = true;
  el.aiStatus.classList.remove('hidden');
  el.aiStatus.textContent = '正在拆解…';
  el.aiMockBadge.classList.add('hidden');

  try {
    const res = await fetch('/api/ai/decompose', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '请求失败');
    const raw = Array.isArray(data.tasks) ? data.tasks : [];
    aiDraft = raw.map((x) => ({
      title: String(x.title || '').trim(),
      priority: ['P0', 'P1', 'P2', 'P3'].includes(x.priority) ? x.priority : 'P2',
      hint: String(x.hint || ''),
      selected: true,
    })).filter((x) => x.title.length > 0);

    if (data.mock) el.aiMockBadge.classList.remove('hidden');
    if (data.warning) toast(data.warning);
    renderAiPreview();
    el.aiStatus.textContent = '';
    el.aiStatus.classList.add('hidden');
  } catch (e) {
    console.error(e);
    toast('AI 拆解失败，请稍后重试', true);
    el.aiStatus.textContent = '';
    el.aiStatus.classList.add('hidden');
  } finally {
    el.btnAi.disabled = false;
  }
}

function clearAi() {
  aiDraft = [];
  aiSourceText = '';
  renderAiPreview();
}

function adoptAi() {
  if (aiDraft.length === 0) return;
  const selected = aiDraft.filter((r) => r.selected);
  if (selected.length === 0) {
    toast('请至少勾选一条子任务', true);
    return;
  }
  const parentTitle = aiSourceText.trim().slice(0, 120);
  const ts = now();
  const parentId = crypto.randomUUID();
  tasks.push({
    id: parentId,
    title: parentTitle || '已规划任务',
    priority: /** @type {'P2'} */ (el.prioritySelect.value),
    dueDate: el.dueDate.value || null,
    completed: false,
    completedAt: null,
    parentId: null,
    createdAt: ts,
    updatedAt: ts,
  });

  for (const row of selected) {
    tasks.push({
      id: crypto.randomUUID(),
      title: row.title.trim(),
      priority: /** @type {'P0'} */ (row.priority),
      dueDate: null,
      completed: false,
      completedAt: null,
      parentId,
      createdAt: now(),
      updatedAt: now(),
    });
  }

  clearAi();
  el.taskInput.value = '';
  toast(`已添加 1 个父任务与 ${selected.length} 个子任务`);
  persistAndRender();
}

function bind() {
  el.btnAdd.addEventListener('click', () => {
    addTask(el.taskInput.value, el.prioritySelect.value, el.dueDate.value || null, null);
    el.taskInput.value = '';
  });

  el.taskInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      el.btnAdd.click();
    }
  });

  el.btnAi.addEventListener('click', () => runAi());
  el.aiClear.addEventListener('click', () => clearAi());
  el.aiAdopt.addEventListener('click', () => adoptAi());

  document.querySelectorAll('.filter-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = /** @type {HTMLElement} */ (btn).dataset.filter;
      if (mode === 'all' || mode === 'active' || mode === 'completed') {
        filterMode = mode;
        updateFilterTabs();
        renderTaskList();
      }
    });
  });

  el.searchInput.addEventListener('input', () => {
    searchQuery = el.searchInput.value;
    renderTaskList();
  });

  window.addEventListener('hashchange', () => updateSidebarNav());
  document.querySelectorAll('.sidebar-nav').forEach((link) => {
    link.addEventListener('click', () => {
      requestAnimationFrame(() => updateSidebarNav());
    });
  });

  el.editCancel.addEventListener('click', () => closeEdit());
  el.editSave.addEventListener('click', () => saveEdit());
  el.editModal.addEventListener('click', (e) => {
    if (e.target === el.editModal) closeEdit();
  });

  document.querySelectorAll('.sample-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const s = chip.getAttribute('data-sample');
      if (s) el.taskInput.value = s;
      el.taskInput.focus();
    });
  });
}

updateFilterTabs();
bind();
updateSidebarNav();
persistAndRender();
