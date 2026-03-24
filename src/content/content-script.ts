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
let pageTurnCooldown = false;
let suppressScrollSync = false;
let scrollSaveTimer: ReturnType<typeof setTimeout> | null = null;
let hideTimer: ReturnType<typeof setTimeout> | null = null;
let memoSaveTimer: ReturnType<typeof setTimeout> | null = null;
let suppressStorageSync = false;
let pendingTextScrollAnchor: 'top' | 'bottom' | null = null;
let pendingScrollCharOffset: number | null = null;
let panelMode: 'reader' | 'memo' = 'memo';
let manualMemoOverride = false;
let lastSearchQuery = '';
let searchMatchIndex = 0;
// Lines-per-page / chars-per-line are the source of truth; caches invalidated when either changes.
let currentCharsPerLine = 9;
let currentLinesPerPage = 20;
let pageSizeObserver: ResizeObserver | null = null;
const pageCache = new Map<string, string[]>();
const chapterCache = new Map<string, Array<{ title: string; pageIndex: number }>>();

function getFontMetrics(settings: UserSettings): { fontSize: number; lineHeight: number } {
  const fontSize = settings.textSize === 'small' ? 13 : settings.textSize === 'large' ? 19 : 16;
  return { fontSize, lineHeight: fontSize * 1.6 };
}

// Split text into pages sized to the visible area.
// Works line-by-line so explicit \n breaks (common in Chinese novel TXT files)
// are counted correctly — each \n forces a visual line break in pre-wrap rendering.
function splitIntoPages(text: string): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const cpl = Math.max(1, currentCharsPerLine);
  const lpp = Math.max(1, currentLinesPerPage);

  const lines = normalized.split('\n');
  const pages: string[] = [];
  let buf: string[] = [];
  let usedLines = 0;

  for (const line of lines) {
    const visualCost = line.length === 0 ? 1 : Math.max(1, Math.ceil(line.length / cpl));

    if (usedLines + visualCost > lpp && buf.length > 0) {
      pages.push(buf.join('\n'));
      buf = [];
      usedLines = 0;
    }

    if (visualCost <= lpp) {
      buf.push(line);
      usedLines += visualCost;
    } else {
      const chunkChars = cpl * lpp;
      for (let i = 0; i < line.length; i += chunkChars) {
        const chunk = line.slice(i, i + chunkChars);
        if (i + chunkChars < line.length) {
          pages.push(chunk);
        } else {
          buf = [chunk];
          usedLines = Math.max(1, Math.ceil(chunk.length / cpl));
        }
      }
    }
  }
  if (buf.length > 0) pages.push(buf.join('\n'));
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

function pageIndexToCharOffset(pages: string[], pageIndex: number): number {
  let offset = 0;
  const idx = Math.min(pageIndex, pages.length - 1);
  for (let i = 0; i < idx; i++) offset += pages[i].length + 1;
  return offset;
}

function charOffsetToPageIndex(pages: string[], charOffset: number): number {
  let pos = 0;
  for (let i = 0; i < pages.length; i++) {
    if (charOffset <= pos + pages[i].length) return i;
    pos += pages[i].length + 1;
  }
  return Math.max(0, pages.length - 1);
}

function getFirstVisibleCharOffset(
  pageEl: HTMLElement, pages: string[], settings: UserSettings
): number {
  if (settings.pageMode !== 'scroll') {
    return pageIndexToCharOffset(pages, settings.readerState.pageIndex);
  }
  const blocks = Array.from(pageEl.querySelectorAll<HTMLElement>('.page-block'));
  const viewTop = pageEl.scrollTop;
  const { lineHeight } = getFontMetrics(settings);
  const cpl = Math.max(1, currentCharsPerLine);

  for (const block of blocks) {
    const blockBottom = block.offsetTop + block.offsetHeight;
    if (blockBottom <= viewTop) continue;
    const pidx = parseInt(block.dataset.pidx ?? '', 10);
    if (isNaN(pidx) || pidx >= pages.length) continue;

    const pageStart = pageIndexToCharOffset(pages, pidx);
    const scrollInto = Math.max(0, viewTop - block.offsetTop);
    if (scrollInto <= 0) return pageStart;

    const visualLinesScrolled = Math.floor(scrollInto / lineHeight);
    const textLines = pages[pidx].split('\n');
    let vl = 0;
    let cp = 0;
    for (const tl of textLines) {
      const cost = tl.length === 0 ? 1 : Math.max(1, Math.ceil(tl.length / cpl));
      if (vl + cost > visualLinesScrolled) {
        cp += Math.min((visualLinesScrolled - vl) * cpl, tl.length);
        break;
      }
      vl += cost;
      cp += tl.length + 1;
    }
    return pageStart + Math.min(cp, pages[pidx].length);
  }
  return pageIndexToCharOffset(pages, settings.readerState.pageIndex);
}

function scrollToCharOffset(
  pageEl: HTMLElement, pages: string[], charOffset: number, settings: UserSettings
): void {
  const pageIdx = charOffsetToPageIndex(pages, charOffset);
  const block = pageEl.querySelector(`.page-block[data-pidx="${pageIdx}"]`) as HTMLElement | null;
  if (!block) return;

  const pageStart = pageIndexToCharOffset(pages, pageIdx);
  const charsInto = charOffset - pageStart;
  if (charsInto <= 0) {
    pageEl.scrollTop = block.offsetTop;
    return;
  }

  const { lineHeight } = getFontMetrics(settings);
  const cpl = Math.max(1, currentCharsPerLine);
  const textLines = pages[pageIdx].split('\n');
  let vl = 0;
  let cp = 0;
  for (const tl of textLines) {
    if (cp + tl.length >= charsInto) {
      vl += Math.floor((charsInto - cp) / cpl);
      break;
    }
    vl += tl.length === 0 ? 1 : Math.max(1, Math.ceil(tl.length / cpl));
    cp += tl.length + 1;
  }
  pageEl.scrollTop = block.offsetTop + vl * lineHeight;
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

  prevBtn.addEventListener('click', () => { turnPageLocal(-1); });
  nextBtn.addEventListener('click', () => { turnPageLocal(1); });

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
    if (!query) return;
    const matches = findAllMatchPages(currentSettings, query);
    if (matches.length === 0) return;
    if (query !== lastSearchQuery) {
      lastSearchQuery = query;
      searchMatchIndex = 0;
    } else {
      searchMatchIndex = (searchMatchIndex + 1) % matches.length;
    }
    const pageIndex = matches[searchMatchIndex];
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
    const novel = currentSettings.novels.find((n) => n.id === currentSettings!.readerState.novelId);
    const pages = novel ? getNovelPages(novel) : [];
    const pageEl_ = document.getElementById(PAGE_ID) as HTMLElement | null;
    const charOffset = (pages.length && pageEl_)
      ? getFirstVisibleCharOffset(pageEl_, pages, currentSettings)
      : undefined;
    const bookmark: Bookmark = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      novelId: currentSettings.readerState.novelId,
      pageIndex: currentSettings.readerState.pageIndex,
      charOffset,
      note: note.trim(),
      createdAt: Date.now()
    };
    await saveSettings({ bookmarks: [bookmark, ...currentSettings.bookmarks] });
  });

  pageEl.addEventListener('scroll', () => {
    if (suppressScrollSync) return;
    if (!currentSettings || currentSettings.pageMode !== 'scroll') return;
    if (!currentSettings.readerState.novelId) return;

    const novel = currentSettings.novels.find((n) => n.id === currentSettings!.readerState.novelId);
    if (!novel || novel.format !== 'text') return;

    const blocks = Array.from(pageEl.querySelectorAll<HTMLElement>('.page-block'));
    if (!blocks.length) return;

    const viewMid = pageEl.scrollTop + pageEl.clientHeight / 2;
    let visibleIdx = currentSettings.readerState.pageIndex;
    let visibleBlock: HTMLElement | null = null;

    for (const block of blocks) {
      const top = block.offsetTop;
      if (viewMid >= top && viewMid < top + block.offsetHeight) {
        visibleIdx = parseInt(block.dataset.pidx ?? '', 10);
        visibleBlock = block;
        break;
      }
    }

    if (isNaN(visibleIdx) || visibleIdx === currentSettings.readerState.pageIndex) return;

    const pages = getNovelPages(novel);

    currentSettings.readerState.pageIndex = visibleIdx;
    currentSettings.readingProgress[novel.id] = visibleIdx;

    const metaEl = document.getElementById(META_ID);
    if (metaEl) metaEl.textContent = `${visibleIdx + 1} / ${pages.length}`;

    const chapSel = document.getElementById(CHAPTER_ID) as HTMLSelectElement | null;
    if (chapSel) {
      const cur = getNovelChapters(novel).filter((c) => c.pageIndex <= visibleIdx).slice(-1)[0];
      chapSel.value = String(cur?.pageIndex ?? 0);
    }

    const firstIdx = parseInt(blocks[0].dataset.pidx ?? '', 10);
    const lastIdx = parseInt(blocks[blocks.length - 1].dataset.pidx ?? '', 10);
    const needRefill = (visibleIdx - firstIdx <= 1 && firstIdx > 0) ||
                       (lastIdx - visibleIdx <= 1 && lastIdx < pages.length - 1);

    if (needRefill) {
      const scrollOffset = visibleBlock ? pageEl.scrollTop - visibleBlock.offsetTop : 0;
      suppressScrollSync = true;
      renderScrollBuffer(pageEl, currentSettings, visibleIdx);
      const newBlock = pageEl.querySelector(`.page-block[data-pidx="${visibleIdx}"]`) as HTMLElement | null;
      if (newBlock) pageEl.scrollTop = newBlock.offsetTop + scrollOffset;
      requestAnimationFrame(() => { suppressScrollSync = false; });
    }

    if (scrollSaveTimer) clearTimeout(scrollSaveTimer);
    scrollSaveTimer = setTimeout(() => {
      suppressStorageSync = true;
      saveSettings({
        readingProgress: { ...currentSettings!.readingProgress, [novel.id]: visibleIdx },
        readerState: { novelId: novel.id, pageIndex: visibleIdx, searchQuery: currentSettings!.readerState.searchQuery }
      }).finally(() => setTimeout(() => { suppressStorageSync = false; }, 120));
    }, 300);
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
      if (Math.abs(e.deltaY) < 0.5) return;

      if (
        scrollHost.classList.contains('novel-dock-page') &&
        currentSettings?.readerState.novelId &&
        currentSettings.pageMode === 'scroll'
      ) {
        e.preventDefault();
        e.stopPropagation();
        const sh = scrollHost as HTMLElement;
        let dy = e.deltaY;
        if (e.deltaMode === 1) dy *= parseFloat(getComputedStyle(sh).lineHeight) || 26;
        else if (e.deltaMode === 2) dy *= sh.clientHeight;
        sh.scrollTop += dy;
        return;
      }

      // memo-lines / bookmarks / pdf — native scroll, just stop background leak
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

function turnPageLocal(direction: 1 | -1): boolean {
  if (!currentSettings?.readerState.novelId || pageTurnCooldown) return false;
  const novel = currentSettings.novels.find((n) => n.id === currentSettings!.readerState.novelId);
  if (!novel || novel.format !== 'text') return false;
  const pages = getNovelPages(novel);
  const newIndex = currentSettings.readerState.pageIndex + direction;
  if (newIndex < 0 || newIndex >= pages.length) return false;

  currentSettings.readerState.pageIndex = newIndex;
  currentSettings.readingProgress[novel.id] = newIndex;
  pendingTextScrollAnchor = direction > 0 ? 'top' : 'bottom';
  renderReader(currentSettings);

  pageTurnCooldown = true;
  setTimeout(() => { pageTurnCooldown = false; }, 200);

  suppressStorageSync = true;
  const novelId = novel.id;
  const searchQuery = currentSettings.readerState.searchQuery;
  const baseProgress = { ...currentSettings.readingProgress };
  saveSettings({
    readingProgress: { ...baseProgress, [novelId]: newIndex },
    readerState: { novelId, pageIndex: newIndex, searchQuery }
  }).finally(() => {
    setTimeout(() => { suppressStorageSync = false; }, 120);
  });
  return true;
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
  root.setAttribute('data-show-pager', settings.pageMode === 'buttons' ? 'on' : 'off');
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

function findAllMatchPages(settings: UserSettings, query: string): number[] {
  if (!query) return [];
  const novel = settings.novels.find((n) => n.id === settings.readerState.novelId);
  if (!novel || novel.format !== 'text') return [];
  const q = query.toLowerCase();
  const pages = getNovelPages(novel);
  return pages.reduce<number[]>((acc, page, idx) => {
    if (page.toLowerCase().includes(q)) acc.push(idx);
    return acc;
  }, []);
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
  const pages = getNovelPages(novel);

  const needsMigration = pages.length > 0 && items.some((b) => b.charOffset == null);
  if (needsMigration) {
    let changed = false;
    for (const bm of settings.bookmarks) {
      if (bm.charOffset == null && bm.novelId === novel.id) {
        bm.charOffset = pageIndexToCharOffset(pages, bm.pageIndex);
        changed = true;
      }
    }
    if (changed) {
      suppressStorageSync = true;
      saveSettings({ bookmarks: settings.bookmarks }).finally(() =>
        setTimeout(() => { suppressStorageSync = false; }, 120)
      );
    }
  }

  items.forEach((bm) => {
    const resolvedIdx = (bm.charOffset != null && pages.length)
      ? charOffsetToPageIndex(pages, bm.charOffset)
      : bm.pageIndex;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bookmark-item';
    btn.textContent = bm.note ? `${bm.note} (P${resolvedIdx + 1})` : `第 ${resolvedIdx + 1} 页`;
    btn.title = '点击跳转，右键删除';
    btn.addEventListener('click', async () => {
      pendingTextScrollAnchor = 'top';
      pendingScrollCharOffset = bm.charOffset ?? null;
      await updateReaderState(novel.id, resolvedIdx, settings.readerState.searchQuery);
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

const SCROLL_BUFFER = 5;

function renderScrollBuffer(pageEl: HTMLElement, settings: UserSettings, centerIdx: number): void {
  const novel = settings.novels.find((n) => n.id === settings.readerState.novelId);
  if (!novel || novel.format !== 'text') return;
  const pages = getNovelPages(novel);
  const query = settings.readerState.searchQuery;
  const startIdx = Math.max(0, centerIdx - SCROLL_BUFFER);
  const endIdx = Math.min(pages.length - 1, centerIdx + SCROLL_BUFFER);

  let html = '';
  for (let i = startIdx; i <= endIdx; i++) {
    const cls = i === centerIdx ? ' page-block-active' : '';
    html += `<div class="page-block${cls}" data-pidx="${i}">${renderPageContent(novel, i, query)}</div>`;
  }
  pageEl.innerHTML = html;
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
  } else if (settings.pageMode === 'scroll') {
    renderScrollBuffer(pageEl, settings, pageIndex);
    metaEl.textContent = `${pageIndex + 1} / ${pages.length}`;

    suppressScrollSync = true;
    if (pendingScrollCharOffset != null) {
      scrollToCharOffset(pageEl, pages, pendingScrollCharOffset, settings);
    } else {
      const activeBlock = pageEl.querySelector('.page-block-active') as HTMLElement | null;
      if (activeBlock) {
        if (pendingTextScrollAnchor === 'bottom') {
          pageEl.scrollTop = activeBlock.offsetTop + activeBlock.offsetHeight - pageEl.clientHeight;
        } else {
          pageEl.scrollTop = activeBlock.offsetTop;
        }
      }
    }
    requestAnimationFrame(() => { suppressScrollSync = false; });
    pendingScrollCharOffset = null;
    pendingTextScrollAnchor = null;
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
  const chapters = getNovelChapters(selectedNovel);
  chapters.forEach((c) => {
    const opt = document.createElement('option');
    opt.value = String(c.pageIndex);
    opt.textContent = c.title;
    chapterSelect.appendChild(opt);
  });
  const currentChapter = chapters
    .filter((c) => c.pageIndex <= pageIndex)
    .slice(-1)[0];
  chapterSelect.value = String(currentChapter?.pageIndex ?? 0);

  renderBookmarks(settings, selectedNovel);
}

function updatePageSize(settings: UserSettings): boolean {
  const pageEl = document.getElementById(PAGE_ID) as HTMLElement | null;
  if (!pageEl) return false;
  const h = pageEl.clientHeight;
  const w = pageEl.clientWidth;
  if (!h || !w) return false;

  const pad = 8; // CSS padding: 8px — subtract from both sides
  const textH = h - pad * 2;
  const textW = w - pad * 2;
  if (textH <= 0 || textW <= 0) return false;

  const { fontSize, lineHeight } = getFontMetrics(settings);
  const newCpl = Math.max(1, Math.floor(textW / fontSize));
  const newLpp = Math.max(1, Math.floor(textH / lineHeight));

  if (newCpl !== currentCharsPerLine || newLpp !== currentLinesPerPage) {
    const offsets = new Map<string, number>();
    for (const novel of settings.novels) {
      if (novel.format !== 'text') continue;
      const oldPages = pageCache.get(novel.id);
      if (!oldPages) continue;
      const idx = settings.readingProgress[novel.id] ?? 0;
      offsets.set(novel.id, pageIndexToCharOffset(oldPages, idx));
    }

    currentCharsPerLine = newCpl;
    currentLinesPerPage = newLpp;
    pageCache.clear();
    chapterCache.clear();

    for (const [novelId, charOff] of offsets) {
      const novel = settings.novels.find((n) => n.id === novelId);
      if (!novel) continue;
      const newPages = getNovelPages(novel);
      const newIdx = charOffsetToPageIndex(newPages, charOff);
      settings.readingProgress[novelId] = newIdx;
      if (settings.readerState.novelId === novelId) {
        settings.readerState.pageIndex = newIdx;
      }
    }

    return true;
  }
  return false;
}

function attachPageSizeObserver(settings: UserSettings): void {
  const pageEl = document.getElementById(PAGE_ID) as HTMLElement | null;
  if (!pageEl || !window.ResizeObserver) return;
  if (pageSizeObserver) pageSizeObserver.disconnect();
  pageSizeObserver = new ResizeObserver(() => {
    const s = currentSettings ?? settings;
    if (updatePageSize(s)) renderReader(s);
  });
  pageSizeObserver.observe(pageEl);
}

async function syncFromStorage(): Promise<void> {
  if (suppressStorageSync) return;
  const settings = await getSettings();
  currentSettings = settings;
  clearNovelCaches(settings.novels);
  applyLayout(settings);
  // Measure page area now (forces synchronous reflow after applyLayout sets data attributes)
  updatePageSize(settings);
  renderReader(settings);
  const activeEl = document.activeElement as HTMLElement | null;
  const editingMemo = !!activeEl && activeEl.classList.contains('memo-line-input');
  if (!editingMemo) {
    renderMemo(settings);
  }
  // RAF fallback: re-measure after first paint in case initial clientHeight was 0 or stale
  requestAnimationFrame(() => {
    if (updatePageSize(settings)) renderReader(settings);
  });
  attachPageSizeObserver(settings);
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
