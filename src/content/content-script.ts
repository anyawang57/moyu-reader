import type { Bookmark, Novel, UserSettings } from '../shared/types';
import { getSettings, saveSettings } from '../shared/storage';
import stylesCss from './styles.css?raw';

const BAR_ID = 'novel-dock-bar';
const TRIGGER_ID = 'novel-dock-trigger';
const BODY_ID = 'novel-dock-body';
const MEMO_ID = 'novel-dock-memo';
const TITLE_ID = 'novel-dock-title';
const SELECT_ID = 'novel-dock-select';
const CHAPTER_ID = 'novel-dock-chapter';
const SEARCH_ID = 'novel-dock-search';
const PAGE_ID = 'novel-dock-page';
const META_ID = 'novel-dock-meta';
const BOOKMARKS_ID = 'novel-dock-bookmarks';

let refreshFromStorageBound = false;
let currentSettings: UserSettings | null = null;
let autoTurning = false;
let hideTimer: ReturnType<typeof setTimeout> | null = null;
let memoSaveTimer: ReturnType<typeof setTimeout> | null = null;
let suppressStorageSync = false;
let pendingTextScrollAnchor: 'top' | 'bottom' | null = null;
let panelMode: 'reader' | 'memo' = 'memo';
let manualMemoOverride = false;
const pageCache = new Map<string, string[]>();
const chapterCache = new Map<string, Array<{ title: string; pageIndex: number }>>();

function splitIntoPages(text: string): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const paragraphs = normalized.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const pages: string[] = [];
  let buffer = '';
  const pageSize = 1200;
  paragraphs.forEach((p) => {
    const next = buffer ? `${buffer}\n\n${p}` : p;
    if (next.length <= pageSize) {
      buffer = next;
      return;
    }
    if (buffer) pages.push(buffer);
    if (p.length <= pageSize) {
      buffer = p;
      return;
    }
    for (let i = 0; i < p.length; i += pageSize) {
      const chunk = p.slice(i, i + pageSize);
      if (chunk.length === pageSize) pages.push(chunk);
      else buffer = chunk;
    }
  });
  if (buffer) pages.push(buffer);
  return pages;
}

function extractChapters(pages: string[]): Array<{ title: string; pageIndex: number }> {
  const chapters: Array<{ title: string; pageIndex: number }> = [];
  const chapterRegex = /第[零一二三四五六七八九十百千万0-9]+[章回节卷部篇].*/g;
  pages.forEach((page, pageIndex) => {
    page.split('\n').forEach((line) => {
      const clean = line.trim();
      if (!clean || clean.length > 40) return;
      if (chapterRegex.test(clean)) chapters.push({ title: clean, pageIndex });
      chapterRegex.lastIndex = 0;
    });
  });
  if (chapters.length === 0) return [{ title: '开始阅读', pageIndex: 0 }];
  return chapters.filter((item, idx) => idx === 0 || item.title !== chapters[idx - 1]?.title || item.pageIndex !== chapters[idx - 1]?.pageIndex);
}

function getNovelPages(novel: Novel): string[] {
  if (novel.format !== 'text') return [];
  const cached = pageCache.get(novel.id);
  if (cached) return cached;
  const pages = splitIntoPages(novel.content);
  pageCache.set(novel.id, pages);
  return pages;
}

function getNovelChapters(novel: Novel): Array<{ title: string; pageIndex: number }> {
  if (novel.format !== 'text') return [{ title: 'PDF 原文', pageIndex: 0 }];
  const cached = chapterCache.get(novel.id);
  if (cached) return cached;
  const chapters = extractChapters(getNovelPages(novel));
  chapterCache.set(novel.id, chapters);
  return chapters;
}

function clearNovelCaches(novels: Novel[]): void {
  const keepIds = new Set(novels.map((n) => n.id));
  for (const key of pageCache.keys()) {
    if (!keepIds.has(key)) pageCache.delete(key);
  }
  for (const key of chapterCache.keys()) {
    if (!keepIds.has(key)) chapterCache.delete(key);
  }
}

function injectStyles(): void {
  if (document.getElementById('novel-dock-styles')) return;
  const style = document.createElement('style');
  style.id = 'novel-dock-styles';
  style.textContent = stylesCss;
  (document.head || document.documentElement).appendChild(style);
}

function ensureBar(): void {
  if (document.getElementById(BAR_ID)) return;
  const trigger = document.createElement('div');
  trigger.id = TRIGGER_ID;
  document.body.appendChild(trigger);

  const bar = document.createElement('div');
  bar.id = BAR_ID;
  bar.innerHTML = `
    <div class="novel-dock-header">
      <strong id="${TITLE_ID}">工作便签</strong>
      <div class="novel-dock-actions">
        <button type="button" id="novel-dock-min">自动</button>
        <button type="button" id="novel-dock-close">×</button>
        <a href="#" id="novel-dock-manage">管理</a>
      </div>
    </div>
    <div id="${BODY_ID}" class="novel-dock-body">
      <div class="novel-dock-row" id="novel-row-title">
        <select id="${SELECT_ID}"></select>
      </div>
      <div class="novel-dock-row" id="novel-row-chapter">
        <select id="${CHAPTER_ID}"></select>
      </div>
      <div class="novel-dock-row novel-search-row" id="novel-row-search">
        <input id="${SEARCH_ID}" type="text" placeholder="搜索当前小说..." />
        <button type="button" id="novel-dock-search-btn">搜索</button>
      </div>
      <div class="novel-dock-page-wrap">
        <div id="${PAGE_ID}" class="novel-dock-page"></div>
      </div>
      <div class="novel-dock-row novel-dock-bottom" id="novel-row-pager">
        <button type="button" id="novel-dock-prev">上一页</button>
        <span id="${META_ID}">0 / 0</span>
        <button type="button" id="novel-dock-next">下一页</button>
      </div>
      <div class="novel-dock-row bookmark-row" id="novel-row-bookmark">
        <button type="button" id="novel-dock-add-bookmark">加书签</button>
        <div id="${BOOKMARKS_ID}" class="novel-dock-bookmarks"></div>
      </div>
    </div>
    <div id="${MEMO_ID}" class="novel-dock-memo hidden"></div>
  `;
  document.body.appendChild(bar);

  const minBtn = document.getElementById('novel-dock-min') as HTMLButtonElement;
  const closeBtn = document.getElementById('novel-dock-close') as HTMLButtonElement;
  const manageLink = document.getElementById('novel-dock-manage') as HTMLAnchorElement;
  const prevBtn = document.getElementById('novel-dock-prev') as HTMLButtonElement;
  const nextBtn = document.getElementById('novel-dock-next') as HTMLButtonElement;
  const select = document.getElementById(SELECT_ID) as HTMLSelectElement;
  const chapterSelect = document.getElementById(CHAPTER_ID) as HTMLSelectElement;
  const searchInput = document.getElementById(SEARCH_ID) as HTMLInputElement;
  const searchBtn = document.getElementById('novel-dock-search-btn') as HTMLButtonElement;
  const bookmarkBtn = document.getElementById('novel-dock-add-bookmark') as HTMLButtonElement;
  const pageEl = document.getElementById(PAGE_ID) as HTMLDivElement;
  const memoEl = document.getElementById(MEMO_ID) as HTMLDivElement;

  minBtn.addEventListener('click', () => {
    if (currentSettings?.hoverToShow) return;
    if (manualMemoOverride) {
      manualMemoOverride = false;
      setPanelMode('reader');
    } else {
      manualMemoOverride = true;
      setPanelMode('memo');
    }
    updateMinButton();
  });

  closeBtn.addEventListener('click', async () => {
    await saveSettings({ enabled: false });
    const root = document.getElementById(BAR_ID);
    if (root) root.style.display = 'none';
  });

  manageLink.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.sendMessage({ type: 'openOptions' });
  });

  prevBtn.addEventListener('click', async () => {
    if (!currentSettings?.readerState.novelId) return;
    const pageIndex = Math.max(0, currentSettings.readerState.pageIndex - 1);
    pendingTextScrollAnchor = 'bottom';
    await updateReaderState(currentSettings.readerState.novelId, pageIndex, currentSettings.readerState.searchQuery);
  });

  nextBtn.addEventListener('click', async () => {
    if (!currentSettings?.readerState.novelId) return;
    const novel = currentSettings.novels.find((n) => n.id === currentSettings.readerState.novelId);
    if (!novel) return;
    const pages = getNovelPages(novel);
    const pageIndex = Math.min(Math.max(0, pages.length - 1), currentSettings.readerState.pageIndex + 1);
    pendingTextScrollAnchor = 'top';
    await updateReaderState(currentSettings.readerState.novelId, pageIndex, currentSettings.readerState.searchQuery);
  });

  select.addEventListener('change', async () => {
    const novelId = select.value || null;
    if (!novelId) return;
    const remembered = currentSettings?.readingProgress?.[novelId];
    pendingTextScrollAnchor = 'top';
    await updateReaderState(novelId, Math.max(0, remembered ?? 0), '');
  });

  chapterSelect.addEventListener('change', async () => {
    if (!currentSettings?.readerState.novelId) return;
    const targetPage = Number(chapterSelect.value || 0);
    pendingTextScrollAnchor = 'top';
    await updateReaderState(currentSettings.readerState.novelId, targetPage, currentSettings.readerState.searchQuery);
  });

  searchBtn.addEventListener('click', async () => {
    if (!currentSettings?.readerState.novelId) return;
    const query = searchInput.value.trim();
    const pageIndex = findFirstMatchPage(currentSettings, query);
    pendingTextScrollAnchor = 'top';
    await updateReaderState(currentSettings.readerState.novelId, pageIndex, query);
  });

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') searchBtn.click();
  });

  bookmarkBtn.addEventListener('click', async () => {
    if (!currentSettings?.readerState.novelId) return;
    const existingCount = currentSettings.bookmarks.filter(
      (x) => x.novelId === currentSettings?.readerState.novelId
    ).length;
    if (existingCount >= 10) {
      alert('一本小说最多支持 10 个书签，请先删除后再添加。');
      return;
    }
    const note = prompt('书签备注（可选）') ?? '';
    const bookmark: Bookmark = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      novelId: currentSettings.readerState.novelId,
      pageIndex: currentSettings.readerState.pageIndex,
      note: note.trim(),
      createdAt: Date.now()
    };
    await saveSettings({ bookmarks: [bookmark, ...currentSettings.bookmarks] });
  });

  memoEl.addEventListener('input', (e) => {
    const target = e.target as HTMLInputElement | null;
    if (!target || !target.classList.contains('memo-line-input')) return;
    scheduleMemoSave(memoEl);
  });

  memoEl.addEventListener('keydown', (e) => {
    const target = e.target as HTMLInputElement | null;
    if (!target || !target.classList.contains('memo-line-input')) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      const rows = Array.from(memoEl.querySelectorAll<HTMLInputElement>('.memo-line-input'));
      const index = rows.indexOf(target);
      const wrapper = createMemoLineElement(index + 1, '');
      const parent = target.closest('.memo-line');
      parent?.insertAdjacentElement('afterend', wrapper);
      refreshMemoLineNumbers(memoEl);
      setTimeout(() => {
        const next = memoEl.querySelectorAll<HTMLInputElement>('.memo-line-input')[index + 1];
        next?.focus();
      }, 0);
      scheduleMemoSave(memoEl);
    } else if (e.key === 'Backspace' && target.value === '') {
      const rows = Array.from(memoEl.querySelectorAll<HTMLInputElement>('.memo-line-input'));
      const index = rows.indexOf(target);
      if (index > 0) {
        e.preventDefault();
        target.closest('.memo-line')?.remove();
        refreshMemoLineNumbers(memoEl);
        setTimeout(() => {
          const prev = memoEl.querySelectorAll<HTMLInputElement>('.memo-line-input')[index - 1];
          prev?.focus();
        }, 0);
        scheduleMemoSave(memoEl);
      }
    }
  });

  memoEl.addEventListener('click', (e) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const row = target.closest('.memo-line') as HTMLElement | null;
    if (!row) return;
    const rows = Array.from(memoEl.querySelectorAll<HTMLElement>('.memo-line'));
    const index = rows.indexOf(row);
    if (index < 0) return;
    const lines = collectMemoLines(memoEl);

    if (target.classList.contains('memo-add-btn')) {
      if (lines.length >= 30) return;
      lines.splice(index + 1, 0, '');
      applyMemoLines(lines, index + 1);
      return;
    }

    if (target.classList.contains('memo-del-btn')) {
      if (lines.length <= 1) {
        applyMemoLines([''], 0);
        return;
      }
      lines.splice(index, 1);
      applyMemoLines(lines, Math.max(0, index - 1));
    }
  });

  memoEl.addEventListener('focusout', () => {
    scheduleMemoSave(memoEl, 120);
  });

  trigger.addEventListener('mouseenter', () => {
    const root = document.getElementById(BAR_ID);
    if (!root) return;
    if (hideTimer) clearTimeout(hideTimer);
    root.classList.remove('stealth-hidden');
    setPanelMode('reader');
  });

  bar.addEventListener('mouseenter', () => {
    if (hideTimer) clearTimeout(hideTimer);
    if (!currentSettings?.hoverToShow) {
      setPanelMode(manualMemoOverride ? 'memo' : 'reader');
      updateMinButton();
    }
  });
  bar.addEventListener('mouseleave', () => {
    if (currentSettings?.hoverToShow) {
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        bar.classList.add('stealth-hidden');
      }, 80);
      return;
    }
    setPanelMode('memo');
    updateMinButton();
  });

  // 鼠标在插件区域时，滚轮优先滚动插件，不穿透到网页。
  bar.addEventListener(
    'wheel',
    (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const scrollHost =
        target.closest('.novel-dock-page, .memo-lines, .novel-dock-bookmarks') ||
        (document.getElementById(PAGE_ID) as HTMLElement | null);
      if (!scrollHost) return;
      const delta = e.deltaY;
      if (Math.abs(delta) < 0.5) return;

      if (scrollHost.classList.contains('novel-dock-page') && currentSettings?.readerState.novelId && !autoTurning) {
        const novel = currentSettings.novels.find((n) => n.id === currentSettings?.readerState.novelId);
        if (novel && novel.format === 'text') {
          const atBottom = scrollHost.scrollTop >= scrollHost.scrollHeight - scrollHost.clientHeight - 4;
          const atTop = scrollHost.scrollTop <= 2;
          const pages = getNovelPages(novel);
          if (delta > 0 && atBottom && currentSettings.readerState.pageIndex < pages.length - 1) {
            autoTurning = true;
            const next = currentSettings.readerState.pageIndex + 1;
            pendingTextScrollAnchor = 'top';
            updateReaderState(currentSettings.readerState.novelId, next, currentSettings.readerState.searchQuery).finally(() => {
              setTimeout(() => {
                autoTurning = false;
              }, 180);
            });
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          if (delta < 0 && atTop && currentSettings.readerState.pageIndex > 0) {
            autoTurning = true;
            const prev = currentSettings.readerState.pageIndex - 1;
            pendingTextScrollAnchor = 'bottom';
            updateReaderState(currentSettings.readerState.novelId, prev, currentSettings.readerState.searchQuery).finally(() => {
              setTimeout(() => {
                autoTurning = false;
              }, 180);
            });
            e.preventDefault();
            e.stopPropagation();
            return;
          }
        }
      }

      scrollHost.scrollTop += delta;
      e.preventDefault();
      e.stopPropagation();
    },
    { passive: false }
  );
}

function setPanelMode(mode: 'reader' | 'memo'): void {
  panelMode = mode;
  const body = document.getElementById(BODY_ID);
  const memo = document.getElementById(MEMO_ID);
  if (!body || !memo) return;
  if (mode === 'reader') {
    body.classList.remove('hidden');
    memo.classList.add('hidden');
  } else {
    body.classList.add('hidden');
    memo.classList.remove('hidden');
  }
}

function updateMinButton(): void {
  const minBtn = document.getElementById('novel-dock-min') as HTMLButtonElement | null;
  if (!minBtn) return;
  minBtn.textContent = manualMemoOverride ? '固定' : '自动';
  minBtn.title = manualMemoOverride ? '固定便签模式（点击切回自动）' : '自动模式（点击固定为便签）';
}

function collectMemoLines(memoEl: HTMLElement): string[] {
  const rows = Array.from(memoEl.querySelectorAll<HTMLInputElement>('.memo-line-input'));
  const lines = rows.map((row) => row.value).slice(0, 30);
  return lines.length > 0 ? lines : [''];
}

function refreshMemoLineNumbers(memoEl: HTMLElement): void {
  const rows = Array.from(memoEl.querySelectorAll<HTMLElement>('.memo-line'));
  rows.forEach((row, idx) => {
    const no = row.querySelector<HTMLElement>('.memo-no');
    if (no) no.textContent = `${idx + 1}`;
  });
}

function createMemoLineElement(index: number, value: string): HTMLDivElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'memo-line';
  const no = document.createElement('span');
  no.className = 'memo-no';
  no.textContent = `${index + 1}`;
  const input = document.createElement('input');
  input.className = 'memo-line-input';
  input.type = 'text';
  input.value = value;
  const actions = document.createElement('div');
  actions.className = 'memo-actions';
  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'memo-add-btn';
  addBtn.textContent = '+';
  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'memo-del-btn';
  delBtn.textContent = '-';
  actions.append(addBtn, delBtn);
  wrapper.append(no, input, actions);
  return wrapper;
}

function scheduleMemoSave(memoEl: HTMLElement, delay = 220): void {
  if (memoSaveTimer) clearTimeout(memoSaveTimer);
  memoSaveTimer = setTimeout(() => {
    const lines = collectMemoLines(memoEl);
    suppressStorageSync = true;
    if (currentSettings) currentSettings.memoLines = lines;
    saveSettings({ memoLines: lines }).finally(() => {
      setTimeout(() => {
        suppressStorageSync = false;
      }, 120);
    });
  }, delay);
}

function applyMemoLines(lines: string[], focusIndex?: number): void {
  const memoLines = (lines.length > 0 ? lines : ['']).slice(0, 30);
  if (memoSaveTimer) clearTimeout(memoSaveTimer);
  suppressStorageSync = true;
  if (currentSettings) {
    currentSettings.memoLines = memoLines;
    renderMemo(currentSettings);
  }
  saveSettings({ memoLines }).finally(() => {
    setTimeout(() => {
      suppressStorageSync = false;
    }, 120);
  });
  if (typeof focusIndex === 'number') {
    setTimeout(() => {
      const memoEl = document.getElementById(MEMO_ID) as HTMLElement | null;
      if (!memoEl) return;
      const input = memoEl.querySelectorAll<HTMLInputElement>('.memo-line-input')[focusIndex];
      input?.focus();
    }, 0);
  }
}

async function updateReaderState(novelId: string, pageIndex: number, searchQuery: string): Promise<void> {
  const baseProgress = currentSettings?.readingProgress ?? {};
  await saveSettings({
    readingProgress: {
      ...baseProgress,
      [novelId]: pageIndex
    },
    readerState: { novelId, pageIndex, searchQuery }
  });
}

function applyLayout(settings: UserSettings): void {
  const root = document.getElementById(BAR_ID);
  const trigger = document.getElementById(TRIGGER_ID);
  if (!root) return;
  root.style.display = settings.enabled ? '' : 'none';
  root.setAttribute('data-dock', settings.dockPosition);
  root.setAttribute('data-theme', settings.theme);
  root.setAttribute('data-hover-mode', settings.hoverToShow ? 'on' : 'off');
  root.setAttribute('data-show-title-selector', settings.showNovelSelector ? 'on' : 'off');
  root.setAttribute('data-show-chapter-selector', settings.showChapterSelector ? 'on' : 'off');
  root.setAttribute('data-show-search', settings.showSearchBar ? 'on' : 'off');
  root.setAttribute('data-show-bookmarks', settings.showBookmarks ? 'on' : 'off');
  root.setAttribute('data-show-pager', settings.showPagerButtons ? 'on' : 'off');
  root.setAttribute('data-window-size', settings.windowSize);
  root.setAttribute('data-text-size', settings.textSize);
  const titleEl = document.getElementById(TITLE_ID);
  const minBtn = document.getElementById('novel-dock-min') as HTMLButtonElement | null;
  if (titleEl) {
    titleEl.textContent = '工作便签';
    titleEl.style.display = settings.camouflageHeader ? '' : 'none';
  }
  if (minBtn) {
    minBtn.style.display = settings.hoverToShow ? 'none' : '';
  }

  if (trigger) {
    trigger.style.display = settings.enabled && settings.hoverToShow ? '' : 'none';
    trigger.setAttribute('data-dock', settings.dockPosition);
  }
  if (settings.hoverToShow) {
    manualMemoOverride = false;
    updateMinButton();
    setPanelMode('reader');
    const activeEl = document.activeElement;
    const interacting = root.matches(':hover') || (activeEl ? root.contains(activeEl) : false);
    if (!interacting) {
      root.classList.add('stealth-hidden');
    }
  } else {
    root.classList.remove('stealth-hidden');
    const inPanel = root.matches(':hover');
    setPanelMode(inPanel ? (manualMemoOverride ? 'memo' : 'reader') : 'memo');
    updateMinButton();
  }
}

function renderMemo(settings: UserSettings): void {
  const memoEl = document.getElementById(MEMO_ID) as HTMLDivElement | null;
  if (!memoEl) return;
  const lines = (settings.memoLines && settings.memoLines.length > 0 ? settings.memoLines : ['']).slice(0, 30);
  memoEl.innerHTML = `<div class="memo-lines"></div>`;
  const box = memoEl.querySelector('.memo-lines');
  if (!box) return;
  lines.forEach((line, idx) => {
    box.appendChild(createMemoLineElement(idx, line));
  });
}

function findFirstMatchPage(settings: UserSettings, query: string): number {
  if (!query) return settings.readerState.pageIndex;
  const novel = settings.novels.find((n) => n.id === settings.readerState.novelId);
  if (!novel) return 0;
  if (novel.format !== 'text') return 0;
  const q = query.toLowerCase();
  const pages = getNovelPages(novel);
  const idx = pages.findIndex((p) => p.toLowerCase().includes(q));
  return idx >= 0 ? idx : settings.readerState.pageIndex;
}

function renderBookmarks(settings: UserSettings, novel: Novel): void {
  const box = document.getElementById(BOOKMARKS_ID) as HTMLDivElement | null;
  if (!box) return;
  const items = settings.bookmarks
    .filter((x) => x.novelId === novel.id)
    .slice(0, 10);
  if (items.length === 0) {
    box.innerHTML = '<span class="bookmark-empty">暂无书签</span>';
    return;
  }
  box.innerHTML = '';
  items.forEach((bm) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bookmark-item';
    btn.textContent = bm.note ? `${bm.note} (P${bm.pageIndex + 1})` : `第 ${bm.pageIndex + 1} 页`;
    btn.title = '点击跳转，右键删除';
    btn.addEventListener('click', async () => {
      await updateReaderState(novel.id, bm.pageIndex, settings.readerState.searchQuery);
    });
    btn.addEventListener('contextmenu', async (e) => {
      e.preventDefault();
      const left = settings.bookmarks.filter((x) => x.id !== bm.id);
      await saveSettings({ bookmarks: left });
    });
    box.appendChild(btn);
  });
}

function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function renderPageContent(novel: Novel, pageIndex: number, query: string): string {
  const raw = getNovelPages(novel)[pageIndex] ?? '';
  if (!query) return escapeHtml(raw);
  const escaped = escapeHtml(raw);
  const escapedQ = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const reg = new RegExp(escapedQ, 'ig');
  return escaped.replace(reg, (m) => `<mark>${m}</mark>`);
}

function renderReader(settings: UserSettings): void {
  const select = document.getElementById(SELECT_ID) as HTMLSelectElement | null;
  const chapterSelect = document.getElementById(CHAPTER_ID) as HTMLSelectElement | null;
  const searchInput = document.getElementById(SEARCH_ID) as HTMLInputElement | null;
  const pageEl = document.getElementById(PAGE_ID) as HTMLDivElement | null;
  const metaEl = document.getElementById(META_ID) as HTMLSpanElement | null;
  if (!select || !chapterSelect || !searchInput || !pageEl || !metaEl) return;

  select.innerHTML = '';
  settings.novels.forEach((novel) => {
    const opt = document.createElement('option');
    opt.value = novel.id;
    opt.textContent = novel.title;
    select.appendChild(opt);
  });

  if (settings.novels.length === 0) {
    select.innerHTML = '<option value="">暂无小说，请先上传 TXT</option>';
    chapterSelect.innerHTML = '<option value="">暂无目录</option>';
    searchInput.value = '';
    pageEl.textContent = '请点击右上角“管理”，在设置页上传小说文件。';
    metaEl.textContent = '0 / 0';
    const box = document.getElementById(BOOKMARKS_ID);
    if (box) box.innerHTML = '<span class="bookmark-empty">暂无书签</span>';
    return;
  }

  let selectedNovel: Novel | undefined = settings.novels.find((n) => n.id === settings.readerState.novelId);
  if (!selectedNovel) selectedNovel = settings.novels[0];
  if (!selectedNovel) return;

  select.value = selectedNovel.id;
  searchInput.value = settings.readerState.searchQuery || '';

  const pages = getNovelPages(selectedNovel);
  const maxPageIndex = Math.max(0, pages.length - 1);
  const pageIndex = Math.max(0, Math.min(settings.readerState.pageIndex, maxPageIndex));
  if (selectedNovel.format === 'pdf') {
    pageEl.innerHTML = 'PDF 加载中...';
    const key = selectedNovel.pdfBlobKey;
    if (!key) {
      pageEl.textContent = '未找到 PDF 数据，请重新上传该文件。';
    } else {
      chrome.runtime.sendMessage({ type: 'getPdfDataUrl', key }, (resp: { ok?: boolean; dataUrl?: string } | undefined) => {
        if (!resp?.ok || !resp.dataUrl) {
          pageEl.textContent = 'PDF 数据不可用，请重新上传该文件。';
          return;
        }
        const zoom = Math.max(50, Math.min(250, settings.pdfZoomPercent || 120));
        pageEl.innerHTML = `<iframe class="novel-pdf-frame" src="${resp.dataUrl}#toolbar=0&navpanes=0&scrollbar=1&zoom=${zoom}"></iframe>`;
      });
    }
    metaEl.textContent = 'PDF 原文模式';
  } else {
    pageEl.innerHTML = renderPageContent(selectedNovel, pageIndex, settings.readerState.searchQuery);
    metaEl.textContent = `${pageIndex + 1} / ${pages.length}`;
    if (pendingTextScrollAnchor === 'bottom') {
      pageEl.scrollTop = pageEl.scrollHeight;
    } else if (pendingTextScrollAnchor === 'top') {
      pageEl.scrollTop = 0;
    }
    pendingTextScrollAnchor = null;
  }

  chapterSelect.innerHTML = '';
  getNovelChapters(selectedNovel).forEach((c) => {
    const opt = document.createElement('option');
    opt.value = String(c.pageIndex);
    opt.textContent = c.title;
    chapterSelect.appendChild(opt);
  });
  const currentChapter = getNovelChapters(selectedNovel)
    .filter((c) => c.pageIndex <= pageIndex)
    .slice(-1)[0];
  chapterSelect.value = String(currentChapter?.pageIndex ?? 0);

  renderBookmarks(settings, selectedNovel);
}

async function syncFromStorage(): Promise<void> {
  if (suppressStorageSync) return;
  const settings = await getSettings();
  currentSettings = settings;
  clearNovelCaches(settings.novels);
  applyLayout(settings);
  renderReader(settings);
  const activeEl = document.activeElement as HTMLElement | null;
  const editingMemo = !!activeEl && activeEl.classList.contains('memo-line-input');
  if (!editingMemo) {
    renderMemo(settings);
  }
}

async function init(): Promise<void> {
  injectStyles();
  ensureBar();
  await syncFromStorage();

  if (!refreshFromStorageBound) {
    refreshFromStorageBound = true;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes['novel-dock-settings']) syncFromStorage();
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
