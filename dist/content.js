(function() {
  "use strict";
  const DEFAULT_SETTINGS = {
    enabled: true,
    hoverToShow: false,
    dockPosition: "right",
    theme: "light",
    windowSize: "medium",
    textSize: "medium",
    pdfZoomPercent: 120,
    showNovelSelector: false,
    showChapterSelector: false,
    showSearchBar: false,
    showBookmarks: false,
    showPagerButtons: false,
    camouflageHeader: true,
    novels: [],
    bookmarks: [],
    memoLines: [""],
    readingProgress: {},
    readerState: {
      novelId: null,
      pageIndex: 0,
      searchQuery: ""
    }
  };
  const STORAGE_KEY = "novel-dock-settings";
  const MAX_NOVELS = 10;
  const MAX_BOOKMARKS_PER_NOVEL = 10;
  function normalizeBookmarks(bookmarksRaw, validNovelIds) {
    if (!Array.isArray(bookmarksRaw)) return [];
    const grouped = /* @__PURE__ */ new Map();
    for (const item of bookmarksRaw) {
      const bm = item;
      const novelId = typeof bm.novelId === "string" ? bm.novelId : "";
      if (!novelId || !validNovelIds.has(novelId)) continue;
      const list = grouped.get(novelId) ?? [];
      if (list.length >= MAX_BOOKMARKS_PER_NOVEL) continue;
      list.push({
        id: String(bm.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`),
        novelId,
        pageIndex: typeof bm.pageIndex === "number" && bm.pageIndex >= 0 ? bm.pageIndex : 0,
        note: typeof bm.note === "string" ? bm.note : "",
        createdAt: typeof bm.createdAt === "number" ? bm.createdAt : Date.now()
      });
      grouped.set(novelId, list);
    }
    return Array.from(grouped.values()).flat();
  }
  async function getSettings() {
    return new Promise((resolve) => {
      chrome.storage.local.get(STORAGE_KEY, (result) => {
        const raw = result[STORAGE_KEY];
        if (!raw || typeof raw !== "object") {
          resolve({ ...DEFAULT_SETTINGS });
          return;
        }
        const novels = Array.isArray(raw.novels) ? raw.novels.map((novelRaw) => {
          const n = novelRaw && typeof novelRaw === "object" ? novelRaw : {};
          return {
            ...n,
            id: typeof n.id === "string" ? n.id : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            title: typeof n.title === "string" ? n.title : "未命名文档",
            format: n.format === "pdf" ? "pdf" : "text",
            content: typeof n.content === "string" ? n.content : "",
            pdfBlobKey: typeof n.pdfBlobKey === "string" ? n.pdfBlobKey : void 0,
            uploadedAt: typeof n.uploadedAt === "number" ? n.uploadedAt : Date.now()
          };
        }).slice(0, MAX_NOVELS) : [];
        const validNovelIds = new Set(novels.map((n) => n.id));
        const merged = {
          enabled: typeof raw.enabled === "boolean" ? raw.enabled : DEFAULT_SETTINGS.enabled,
          hoverToShow: typeof raw.hoverToShow === "boolean" ? raw.hoverToShow : DEFAULT_SETTINGS.hoverToShow,
          dockPosition: ["top", "bottom", "left", "right"].includes(raw.dockPosition) ? raw.dockPosition : DEFAULT_SETTINGS.dockPosition,
          theme: raw.theme === "dark" ? "dark" : "light",
          windowSize: raw.windowSize === "small" || raw.windowSize === "medium" || raw.windowSize === "large" ? raw.windowSize : DEFAULT_SETTINGS.windowSize,
          textSize: raw.textSize === "small" || raw.textSize === "medium" || raw.textSize === "large" ? raw.textSize : DEFAULT_SETTINGS.textSize,
          pdfZoomPercent: typeof raw.pdfZoomPercent === "number" && raw.pdfZoomPercent >= 50 && raw.pdfZoomPercent <= 250 ? raw.pdfZoomPercent : DEFAULT_SETTINGS.pdfZoomPercent,
          showNovelSelector: typeof raw.showNovelSelector === "boolean" ? raw.showNovelSelector : DEFAULT_SETTINGS.showNovelSelector,
          showChapterSelector: typeof raw.showChapterSelector === "boolean" ? raw.showChapterSelector : DEFAULT_SETTINGS.showChapterSelector,
          showSearchBar: typeof raw.showSearchBar === "boolean" ? raw.showSearchBar : DEFAULT_SETTINGS.showSearchBar,
          showBookmarks: typeof raw.showBookmarks === "boolean" ? raw.showBookmarks : DEFAULT_SETTINGS.showBookmarks,
          showPagerButtons: typeof raw.showPagerButtons === "boolean" ? raw.showPagerButtons : DEFAULT_SETTINGS.showPagerButtons,
          camouflageHeader: typeof raw.camouflageHeader === "boolean" ? raw.camouflageHeader : DEFAULT_SETTINGS.camouflageHeader,
          novels,
          bookmarks: normalizeBookmarks(raw.bookmarks, validNovelIds),
          memoLines: Array.isArray(raw.memoLines) ? raw.memoLines.map((x) => String(x ?? "")).slice(0, 30) : DEFAULT_SETTINGS.memoLines,
          readingProgress: raw.readingProgress && typeof raw.readingProgress === "object" ? Object.fromEntries(
            Object.entries(raw.readingProgress).filter(
              ([id, page]) => validNovelIds.has(id) && typeof page === "number" && page >= 0
            )
          ) : DEFAULT_SETTINGS.readingProgress,
          readerState: raw.readerState && typeof raw.readerState === "object" ? {
            novelId: typeof raw.readerState.novelId === "string" ? raw.readerState.novelId : null,
            pageIndex: typeof raw.readerState.pageIndex === "number" && raw.readerState.pageIndex >= 0 ? raw.readerState.pageIndex : 0,
            searchQuery: typeof raw.readerState.searchQuery === "string" ? raw.readerState.searchQuery : ""
          } : DEFAULT_SETTINGS.readerState
        };
        resolve(merged);
      });
    });
  }
  async function saveSettings(partial) {
    const current = await getSettings();
    const draft = { ...current, ...partial };
    const novels = (draft.novels || []).slice(0, MAX_NOVELS);
    const validNovelIds = new Set(novels.map((n) => n.id));
    const bookmarks = normalizeBookmarks(draft.bookmarks, validNovelIds);
    const readingProgress = Object.fromEntries(
      Object.entries(draft.readingProgress || {}).filter(
        ([id, page]) => validNovelIds.has(id) && typeof page === "number" && page >= 0
      )
    );
    const next = {
      ...draft,
      showSearchBar: typeof draft.showSearchBar === "boolean" ? draft.showSearchBar : DEFAULT_SETTINGS.showSearchBar,
      novels,
      bookmarks,
      readingProgress
    };
    return new Promise((resolve) => {
      chrome.storage.local.set({ [STORAGE_KEY]: next }, () => resolve());
    });
  }
  const stylesCss = '#novel-dock-bar {\n  position: fixed;\n  z-index: 2147483647;\n  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;\n  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);\n  border-radius: 8px;\n  overflow: hidden;\n  transition: transform 0.2s ease, opacity 0.2s ease;\n}\n\n#novel-dock-bar[data-dock="right"] { right: 10px; top: 10px; bottom: 10px; width: 160px; }\n#novel-dock-bar[data-dock="left"] { left: 10px; top: 10px; bottom: 10px; width: 160px; }\n#novel-dock-bar[data-dock="top"] { top: 10px; left: 10px; right: 10px; height: 140px; }\n#novel-dock-bar[data-dock="bottom"] { bottom: 10px; left: 10px; right: 10px; height: 140px; }\n\n#novel-dock-bar[data-window-size="small"][data-dock="right"],\n#novel-dock-bar[data-window-size="small"][data-dock="left"] { width: 130px; }\n#novel-dock-bar[data-window-size="small"][data-dock="top"],\n#novel-dock-bar[data-window-size="small"][data-dock="bottom"] { height: 110px; }\n\n#novel-dock-bar[data-window-size="medium"][data-dock="right"],\n#novel-dock-bar[data-window-size="medium"][data-dock="left"] { width: 160px; }\n#novel-dock-bar[data-window-size="medium"][data-dock="top"],\n#novel-dock-bar[data-window-size="medium"][data-dock="bottom"] { height: 140px; }\n\n#novel-dock-bar[data-window-size="large"][data-dock="right"],\n#novel-dock-bar[data-window-size="large"][data-dock="left"] { width: 220px; }\n#novel-dock-bar[data-window-size="large"][data-dock="top"],\n#novel-dock-bar[data-window-size="large"][data-dock="bottom"] { height: 190px; }\n\n#novel-dock-bar.stealth-hidden[data-dock="right"] { transform: translateX(calc(100% + 20px)); opacity: 0; pointer-events: none; }\n#novel-dock-bar.stealth-hidden[data-dock="left"] { transform: translateX(calc(-100% - 20px)); opacity: 0; pointer-events: none; }\n#novel-dock-bar.stealth-hidden[data-dock="top"] { transform: translateY(calc(-100% - 20px)); opacity: 0; pointer-events: none; }\n#novel-dock-bar.stealth-hidden[data-dock="bottom"] { transform: translateY(calc(100% + 20px)); opacity: 0; pointer-events: none; }\n\n#novel-dock-trigger {\n  position: fixed;\n  z-index: 2147483646;\n  background: transparent;\n}\n#novel-dock-trigger[data-dock="right"] { right: 0; top: 0; bottom: 0; width: 2px; }\n#novel-dock-trigger[data-dock="left"] { left: 0; top: 0; bottom: 0; width: 2px; }\n#novel-dock-trigger[data-dock="top"] { top: 0; left: 0; right: 0; height: 2px; }\n#novel-dock-trigger[data-dock="bottom"] { bottom: 0; left: 0; right: 0; height: 2px; }\n\n.novel-dock-header {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  padding: 8px 10px;\n  font-size: 13px;\n}\n\n.novel-dock-actions {\n  display: flex;\n  gap: 6px;\n  align-items: center;\n}\n\n.novel-dock-actions button {\n  width: 22px;\n  height: 22px;\n  border: none;\n  border-radius: 4px;\n  cursor: pointer;\n  line-height: 1;\n}\n\n#novel-dock-min {\n  width: auto;\n  min-width: 34px;\n  padding: 0 6px;\n  font-size: 10px;\n  font-weight: 600;\n}\n\n.novel-dock-actions a {\n  text-decoration: none;\n  font-size: 12px;\n}\n\n.novel-dock-body {\n  display: flex;\n  flex-direction: column;\n  gap: 5px;\n  height: calc(100% - 40px);\n  padding: 6px 8px 8px;\n}\n\n.novel-dock-body.hidden {\n  display: none;\n}\n\n.novel-dock-memo {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  height: calc(100% - 40px);\n  padding: 8px;\n}\n\n.novel-dock-memo.hidden {\n  display: none;\n}\n\n.memo-lines {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  overflow: auto;\n}\n\n.memo-line {\n  display: flex;\n  align-items: center;\n  gap: 6px;\n}\n\n.memo-no {\n  width: 18px;\n  text-align: right;\n  font-size: 11px;\n  opacity: 0.65;\n}\n\n.memo-line-input {\n  flex: 1;\n  min-width: 0;\n  border: none;\n  border-bottom: 1px dashed rgba(127, 127, 127, 0.45);\n  background: transparent;\n  padding: 4px 2px;\n  font-size: 12px;\n  outline: none;\n}\n\n.memo-actions {\n  display: inline-flex;\n  flex-shrink: 0;\n  gap: 4px;\n}\n\n.memo-add-btn,\n.memo-del-btn {\n  width: 18px;\n  height: 18px;\n  border: none;\n  border-radius: 3px;\n  cursor: pointer;\n  line-height: 1;\n  font-size: 12px;\n  padding: 0;\n}\n\n.novel-dock-row {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}\n\n.novel-dock-row select,\n.novel-search-row input {\n  width: 100%;\n  min-width: 0;\n  border: none;\n  border-radius: 4px;\n  padding: 6px 8px;\n}\n\n.novel-search-row button,\n#novel-dock-add-bookmark {\n  border: none;\n  border-radius: 4px;\n  padding: 6px 8px;\n  cursor: pointer;\n  white-space: nowrap;\n}\n\n.novel-dock-page-wrap {\n  flex: 1;\n  min-height: 0;\n}\n\n.novel-dock-page {\n  height: 100%;\n  overflow: auto;\n  white-space: pre-wrap;\n  line-height: 1.58;\n  font-size: 16px;\n  border-radius: 6px;\n  padding: 8px;\n}\n\n#novel-dock-bar[data-text-size="small"] .novel-dock-page { font-size: 13px; }\n#novel-dock-bar[data-text-size="medium"] .novel-dock-page { font-size: 16px; }\n#novel-dock-bar[data-text-size="large"] .novel-dock-page { font-size: 19px; }\n\n.novel-pdf-frame {\n  width: 100%;\n  height: 100%;\n  border: none;\n  border-radius: 6px;\n}\n\n.novel-dock-bottom {\n  justify-content: space-between;\n}\n\n.novel-dock-bottom button {\n  border: none;\n  border-radius: 4px;\n  padding: 5px 10px;\n  cursor: pointer;\n}\n\n#novel-dock-meta {\n  font-size: 11px;\n  opacity: 0.8;\n}\n\n.bookmark-row {\n  align-items: flex-start;\n}\n\n.novel-dock-bookmarks {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 4px;\n  max-height: 52px;\n  overflow: auto;\n}\n\n.bookmark-item {\n  border: none;\n  border-radius: 4px;\n  cursor: pointer;\n  font-size: 11px;\n  padding: 4px 6px;\n  max-width: 180px;\n  text-overflow: ellipsis;\n  overflow: hidden;\n  white-space: nowrap;\n}\n\n.bookmark-empty {\n  font-size: 11px;\n  opacity: 0.7;\n}\n\nmark {\n  border-radius: 3px;\n  padding: 0 1px;\n}\n\n#novel-dock-bar[data-show-title-selector="off"] #novel-row-title,\n#novel-dock-bar[data-show-chapter-selector="off"] #novel-row-chapter,\n#novel-dock-bar[data-show-search="off"] #novel-row-search,\n#novel-dock-bar[data-show-bookmarks="off"] #novel-row-bookmark,\n#novel-dock-bar[data-show-pager="off"] #novel-row-pager {\n  display: none;\n}\n\n#novel-dock-bar[data-theme="light"] { background: rgba(255, 255, 255, 0.98); color: #222; }\n#novel-dock-bar[data-theme="light"] .novel-dock-header { background: rgba(0, 0, 0, 0.05); }\n#novel-dock-bar[data-theme="light"] .novel-dock-actions button { background: rgba(0, 0, 0, 0.08); color: #222; }\n#novel-dock-bar[data-theme="light"] .novel-dock-actions a { color: #1565c0; }\n#novel-dock-bar[data-theme="light"] .novel-dock-page { background: #ffffff; color: #222; }\n#novel-dock-bar[data-theme="light"] .novel-dock-memo { background: #ffffff; color: #222; }\n#novel-dock-bar[data-theme="light"] .memo-line-input { color: #222; }\n#novel-dock-bar[data-theme="light"] .memo-add-btn,\n#novel-dock-bar[data-theme="light"] .memo-del-btn { background: rgba(0, 0, 0, 0.08); color: #222; }\n#novel-dock-bar[data-theme="light"] .novel-dock-bottom button { background: rgba(0, 0, 0, 0.08); color: #222; }\n#novel-dock-bar[data-theme="light"] .novel-search-row input,\n#novel-dock-bar[data-theme="light"] .novel-dock-row select { background: rgba(0, 0, 0, 0.06); color: #222; }\n#novel-dock-bar[data-theme="light"] .novel-search-row button,\n#novel-dock-bar[data-theme="light"] #novel-dock-add-bookmark,\n#novel-dock-bar[data-theme="light"] .bookmark-item { background: rgba(0, 0, 0, 0.1); color: #222; }\n#novel-dock-bar[data-theme="light"] mark { background: #fff59d; color: #222; }\n\n#novel-dock-bar[data-theme="dark"] { background: rgba(25, 25, 25, 0.98); color: #e8e8e8; }\n#novel-dock-bar[data-theme="dark"] { color: #f5f7fa; }\n#novel-dock-bar[data-theme="dark"] .novel-dock-header { background: rgba(255, 255, 255, 0.12); }\n#novel-dock-bar[data-theme="dark"] .novel-dock-actions button { background: rgba(255, 255, 255, 0.2); color: #fff; }\n#novel-dock-bar[data-theme="dark"] .novel-dock-actions a { color: #90caf9; }\n#novel-dock-bar[data-theme="dark"] .novel-dock-page { background: #000000; color: #ffffff; }\n#novel-dock-bar[data-theme="dark"] .novel-dock-memo { background: #000000; color: #ffffff; }\n#novel-dock-bar[data-theme="dark"] .memo-add-btn,\n#novel-dock-bar[data-theme="dark"] .memo-del-btn { background: rgba(255, 255, 255, 0.16); color: #e8e8e8; }\n#novel-dock-bar[data-theme="dark"] .novel-dock-bottom button { background: rgba(255, 255, 255, 0.12); color: #e8e8e8; }\n#novel-dock-bar[data-theme="dark"] .novel-search-row input,\n#novel-dock-bar[data-theme="dark"] .novel-dock-row select { background: rgba(255, 255, 255, 0.12); color: #e8e8e8; }\n#novel-dock-bar[data-theme="dark"] .novel-search-row button,\n#novel-dock-bar[data-theme="dark"] #novel-dock-add-bookmark,\n#novel-dock-bar[data-theme="dark"] .bookmark-item { background: rgba(255, 255, 255, 0.16); color: #e8e8e8; }\n#novel-dock-bar[data-theme="dark"] mark { background: #5d4037; color: #fff; }\n#novel-dock-bar[data-theme="dark"] .memo-no { color: #d8e2ee; opacity: 0.9; }\n#novel-dock-bar[data-theme="dark"] .memo-line-input {\n  color: #ffffff;\n  border-bottom-color: rgba(255, 255, 255, 0.58);\n}\n#novel-dock-bar[data-theme="dark"] .memo-line-input::placeholder { color: #bfc9d6; }\n#novel-dock-bar[data-theme="dark"] #novel-dock-meta,\n#novel-dock-bar[data-theme="dark"] .bookmark-empty { color: #d5ddea; opacity: 1; }\n';
  const BAR_ID = "novel-dock-bar";
  const TRIGGER_ID = "novel-dock-trigger";
  const BODY_ID = "novel-dock-body";
  const MEMO_ID = "novel-dock-memo";
  const TITLE_ID = "novel-dock-title";
  const SELECT_ID = "novel-dock-select";
  const CHAPTER_ID = "novel-dock-chapter";
  const SEARCH_ID = "novel-dock-search";
  const PAGE_ID = "novel-dock-page";
  const META_ID = "novel-dock-meta";
  const BOOKMARKS_ID = "novel-dock-bookmarks";
  let refreshFromStorageBound = false;
  let currentSettings = null;
  let autoTurning = false;
  let hideTimer = null;
  let memoSaveTimer = null;
  let suppressStorageSync = false;
  let pendingTextScrollAnchor = null;
  let manualMemoOverride = false;
  const pageCache = /* @__PURE__ */ new Map();
  const chapterCache = /* @__PURE__ */ new Map();
  function splitIntoPages(text) {
    const normalized = text.replace(/\r\n/g, "\n").trim();
    if (!normalized) return [];
    const paragraphs = normalized.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    const pages = [];
    let buffer = "";
    const pageSize = 1200;
    paragraphs.forEach((p) => {
      const next = buffer ? `${buffer}

${p}` : p;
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
  function extractChapters(pages) {
    const chapters = [];
    const chapterRegex = /第[零一二三四五六七八九十百千万0-9]+[章回节卷部篇].*/g;
    pages.forEach((page, pageIndex) => {
      page.split("\n").forEach((line) => {
        const clean = line.trim();
        if (!clean || clean.length > 40) return;
        if (chapterRegex.test(clean)) chapters.push({ title: clean, pageIndex });
        chapterRegex.lastIndex = 0;
      });
    });
    if (chapters.length === 0) return [{ title: "开始阅读", pageIndex: 0 }];
    return chapters.filter((item, idx) => {
      var _a, _b;
      return idx === 0 || item.title !== ((_a = chapters[idx - 1]) == null ? void 0 : _a.title) || item.pageIndex !== ((_b = chapters[idx - 1]) == null ? void 0 : _b.pageIndex);
    });
  }
  function getNovelPages(novel) {
    if (novel.format !== "text") return [];
    const cached = pageCache.get(novel.id);
    if (cached) return cached;
    const pages = splitIntoPages(novel.content);
    pageCache.set(novel.id, pages);
    return pages;
  }
  function getNovelChapters(novel) {
    if (novel.format !== "text") return [{ title: "PDF 原文", pageIndex: 0 }];
    const cached = chapterCache.get(novel.id);
    if (cached) return cached;
    const chapters = extractChapters(getNovelPages(novel));
    chapterCache.set(novel.id, chapters);
    return chapters;
  }
  function clearNovelCaches(novels) {
    const keepIds = new Set(novels.map((n) => n.id));
    for (const key of pageCache.keys()) {
      if (!keepIds.has(key)) pageCache.delete(key);
    }
    for (const key of chapterCache.keys()) {
      if (!keepIds.has(key)) chapterCache.delete(key);
    }
  }
  function injectStyles() {
    if (document.getElementById("novel-dock-styles")) return;
    const style = document.createElement("style");
    style.id = "novel-dock-styles";
    style.textContent = stylesCss;
    (document.head || document.documentElement).appendChild(style);
  }
  function ensureBar() {
    if (document.getElementById(BAR_ID)) return;
    const trigger = document.createElement("div");
    trigger.id = TRIGGER_ID;
    document.body.appendChild(trigger);
    const bar = document.createElement("div");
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
    const minBtn = document.getElementById("novel-dock-min");
    const closeBtn = document.getElementById("novel-dock-close");
    const manageLink = document.getElementById("novel-dock-manage");
    const prevBtn = document.getElementById("novel-dock-prev");
    const nextBtn = document.getElementById("novel-dock-next");
    const select = document.getElementById(SELECT_ID);
    const chapterSelect = document.getElementById(CHAPTER_ID);
    const searchInput = document.getElementById(SEARCH_ID);
    const searchBtn = document.getElementById("novel-dock-search-btn");
    const bookmarkBtn = document.getElementById("novel-dock-add-bookmark");
    document.getElementById(PAGE_ID);
    const memoEl = document.getElementById(MEMO_ID);
    minBtn.addEventListener("click", () => {
      if (currentSettings == null ? void 0 : currentSettings.hoverToShow) return;
      if (manualMemoOverride) {
        manualMemoOverride = false;
        setPanelMode("reader");
      } else {
        manualMemoOverride = true;
        setPanelMode("memo");
      }
      updateMinButton();
    });
    closeBtn.addEventListener("click", async () => {
      await saveSettings({ enabled: false });
      const root = document.getElementById(BAR_ID);
      if (root) root.style.display = "none";
    });
    manageLink.addEventListener("click", (e) => {
      e.preventDefault();
      chrome.runtime.sendMessage({ type: "openOptions" });
    });
    prevBtn.addEventListener("click", async () => {
      if (!(currentSettings == null ? void 0 : currentSettings.readerState.novelId)) return;
      const pageIndex = Math.max(0, currentSettings.readerState.pageIndex - 1);
      pendingTextScrollAnchor = "bottom";
      await updateReaderState(currentSettings.readerState.novelId, pageIndex, currentSettings.readerState.searchQuery);
    });
    nextBtn.addEventListener("click", async () => {
      if (!(currentSettings == null ? void 0 : currentSettings.readerState.novelId)) return;
      const novel = currentSettings.novels.find((n) => n.id === currentSettings.readerState.novelId);
      if (!novel) return;
      const pages = getNovelPages(novel);
      const pageIndex = Math.min(Math.max(0, pages.length - 1), currentSettings.readerState.pageIndex + 1);
      pendingTextScrollAnchor = "top";
      await updateReaderState(currentSettings.readerState.novelId, pageIndex, currentSettings.readerState.searchQuery);
    });
    select.addEventListener("change", async () => {
      var _a;
      const novelId = select.value || null;
      if (!novelId) return;
      const remembered = (_a = currentSettings == null ? void 0 : currentSettings.readingProgress) == null ? void 0 : _a[novelId];
      pendingTextScrollAnchor = "top";
      await updateReaderState(novelId, Math.max(0, remembered ?? 0), "");
    });
    chapterSelect.addEventListener("change", async () => {
      if (!(currentSettings == null ? void 0 : currentSettings.readerState.novelId)) return;
      const targetPage = Number(chapterSelect.value || 0);
      pendingTextScrollAnchor = "top";
      await updateReaderState(currentSettings.readerState.novelId, targetPage, currentSettings.readerState.searchQuery);
    });
    searchBtn.addEventListener("click", async () => {
      if (!(currentSettings == null ? void 0 : currentSettings.readerState.novelId)) return;
      const query = searchInput.value.trim();
      const pageIndex = findFirstMatchPage(currentSettings, query);
      pendingTextScrollAnchor = "top";
      await updateReaderState(currentSettings.readerState.novelId, pageIndex, query);
    });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") searchBtn.click();
    });
    bookmarkBtn.addEventListener("click", async () => {
      if (!(currentSettings == null ? void 0 : currentSettings.readerState.novelId)) return;
      const existingCount = currentSettings.bookmarks.filter(
        (x) => x.novelId === (currentSettings == null ? void 0 : currentSettings.readerState.novelId)
      ).length;
      if (existingCount >= 10) {
        alert("一本小说最多支持 10 个书签，请先删除后再添加。");
        return;
      }
      const note = prompt("书签备注（可选）") ?? "";
      const bookmark = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        novelId: currentSettings.readerState.novelId,
        pageIndex: currentSettings.readerState.pageIndex,
        note: note.trim(),
        createdAt: Date.now()
      };
      await saveSettings({ bookmarks: [bookmark, ...currentSettings.bookmarks] });
    });
    memoEl.addEventListener("input", (e) => {
      const target = e.target;
      if (!target || !target.classList.contains("memo-line-input")) return;
      scheduleMemoSave(memoEl);
    });
    memoEl.addEventListener("keydown", (e) => {
      var _a;
      const target = e.target;
      if (!target || !target.classList.contains("memo-line-input")) return;
      if (e.key === "Enter") {
        e.preventDefault();
        const rows = Array.from(memoEl.querySelectorAll(".memo-line-input"));
        const index = rows.indexOf(target);
        const wrapper = createMemoLineElement(index + 1, "");
        const parent = target.closest(".memo-line");
        parent == null ? void 0 : parent.insertAdjacentElement("afterend", wrapper);
        refreshMemoLineNumbers(memoEl);
        setTimeout(() => {
          const next = memoEl.querySelectorAll(".memo-line-input")[index + 1];
          next == null ? void 0 : next.focus();
        }, 0);
        scheduleMemoSave(memoEl);
      } else if (e.key === "Backspace" && target.value === "") {
        const rows = Array.from(memoEl.querySelectorAll(".memo-line-input"));
        const index = rows.indexOf(target);
        if (index > 0) {
          e.preventDefault();
          (_a = target.closest(".memo-line")) == null ? void 0 : _a.remove();
          refreshMemoLineNumbers(memoEl);
          setTimeout(() => {
            const prev = memoEl.querySelectorAll(".memo-line-input")[index - 1];
            prev == null ? void 0 : prev.focus();
          }, 0);
          scheduleMemoSave(memoEl);
        }
      }
    });
    memoEl.addEventListener("click", (e) => {
      const target = e.target;
      if (!target) return;
      const row = target.closest(".memo-line");
      if (!row) return;
      const rows = Array.from(memoEl.querySelectorAll(".memo-line"));
      const index = rows.indexOf(row);
      if (index < 0) return;
      const lines = collectMemoLines(memoEl);
      if (target.classList.contains("memo-add-btn")) {
        if (lines.length >= 30) return;
        lines.splice(index + 1, 0, "");
        applyMemoLines(lines, index + 1);
        return;
      }
      if (target.classList.contains("memo-del-btn")) {
        if (lines.length <= 1) {
          applyMemoLines([""], 0);
          return;
        }
        lines.splice(index, 1);
        applyMemoLines(lines, Math.max(0, index - 1));
      }
    });
    memoEl.addEventListener("focusout", () => {
      scheduleMemoSave(memoEl, 120);
    });
    trigger.addEventListener("mouseenter", () => {
      const root = document.getElementById(BAR_ID);
      if (!root) return;
      if (hideTimer) clearTimeout(hideTimer);
      root.classList.remove("stealth-hidden");
      setPanelMode("reader");
    });
    bar.addEventListener("mouseenter", () => {
      if (hideTimer) clearTimeout(hideTimer);
      if (!(currentSettings == null ? void 0 : currentSettings.hoverToShow)) {
        setPanelMode(manualMemoOverride ? "memo" : "reader");
        updateMinButton();
      }
    });
    bar.addEventListener("mouseleave", () => {
      if (currentSettings == null ? void 0 : currentSettings.hoverToShow) {
        if (hideTimer) clearTimeout(hideTimer);
        hideTimer = setTimeout(() => {
          bar.classList.add("stealth-hidden");
        }, 80);
        return;
      }
      setPanelMode("memo");
      updateMinButton();
    });
    bar.addEventListener(
      "wheel",
      (e) => {
        const target = e.target;
        if (!target) return;
        const scrollHost = target.closest(".novel-dock-page, .memo-lines, .novel-dock-bookmarks") || document.getElementById(PAGE_ID);
        if (!scrollHost) return;
        const delta = e.deltaY;
        if (Math.abs(delta) < 0.5) return;
        if (scrollHost.classList.contains("novel-dock-page") && (currentSettings == null ? void 0 : currentSettings.readerState.novelId) && !autoTurning) {
          const novel = currentSettings.novels.find((n) => n.id === (currentSettings == null ? void 0 : currentSettings.readerState.novelId));
          if (novel && novel.format === "text") {
            const atBottom = scrollHost.scrollTop >= scrollHost.scrollHeight - scrollHost.clientHeight - 4;
            const atTop = scrollHost.scrollTop <= 2;
            const pages = getNovelPages(novel);
            if (delta > 0 && atBottom && currentSettings.readerState.pageIndex < pages.length - 1) {
              autoTurning = true;
              const next = currentSettings.readerState.pageIndex + 1;
              pendingTextScrollAnchor = "top";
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
              pendingTextScrollAnchor = "bottom";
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
  function setPanelMode(mode) {
    const body = document.getElementById(BODY_ID);
    const memo = document.getElementById(MEMO_ID);
    if (!body || !memo) return;
    if (mode === "reader") {
      body.classList.remove("hidden");
      memo.classList.add("hidden");
    } else {
      body.classList.add("hidden");
      memo.classList.remove("hidden");
    }
  }
  function updateMinButton() {
    const minBtn = document.getElementById("novel-dock-min");
    if (!minBtn) return;
    minBtn.textContent = manualMemoOverride ? "固定" : "自动";
    minBtn.title = manualMemoOverride ? "固定便签模式（点击切回自动）" : "自动模式（点击固定为便签）";
  }
  function collectMemoLines(memoEl) {
    const rows = Array.from(memoEl.querySelectorAll(".memo-line-input"));
    const lines = rows.map((row) => row.value).slice(0, 30);
    return lines.length > 0 ? lines : [""];
  }
  function refreshMemoLineNumbers(memoEl) {
    const rows = Array.from(memoEl.querySelectorAll(".memo-line"));
    rows.forEach((row, idx) => {
      const no = row.querySelector(".memo-no");
      if (no) no.textContent = `${idx + 1}`;
    });
  }
  function createMemoLineElement(index, value) {
    const wrapper = document.createElement("div");
    wrapper.className = "memo-line";
    const no = document.createElement("span");
    no.className = "memo-no";
    no.textContent = `${index + 1}`;
    const input = document.createElement("input");
    input.className = "memo-line-input";
    input.type = "text";
    input.value = value;
    const actions = document.createElement("div");
    actions.className = "memo-actions";
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "memo-add-btn";
    addBtn.textContent = "+";
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "memo-del-btn";
    delBtn.textContent = "-";
    actions.append(addBtn, delBtn);
    wrapper.append(no, input, actions);
    return wrapper;
  }
  function scheduleMemoSave(memoEl, delay = 220) {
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
  function applyMemoLines(lines, focusIndex) {
    const memoLines = (lines.length > 0 ? lines : [""]).slice(0, 30);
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
    if (typeof focusIndex === "number") {
      setTimeout(() => {
        const memoEl = document.getElementById(MEMO_ID);
        if (!memoEl) return;
        const input = memoEl.querySelectorAll(".memo-line-input")[focusIndex];
        input == null ? void 0 : input.focus();
      }, 0);
    }
  }
  async function updateReaderState(novelId, pageIndex, searchQuery) {
    const baseProgress = (currentSettings == null ? void 0 : currentSettings.readingProgress) ?? {};
    await saveSettings({
      readingProgress: {
        ...baseProgress,
        [novelId]: pageIndex
      },
      readerState: { novelId, pageIndex, searchQuery }
    });
  }
  function applyLayout(settings) {
    const root = document.getElementById(BAR_ID);
    const trigger = document.getElementById(TRIGGER_ID);
    if (!root) return;
    root.style.display = settings.enabled ? "" : "none";
    root.setAttribute("data-dock", settings.dockPosition);
    root.setAttribute("data-theme", settings.theme);
    root.setAttribute("data-hover-mode", settings.hoverToShow ? "on" : "off");
    root.setAttribute("data-show-title-selector", settings.showNovelSelector ? "on" : "off");
    root.setAttribute("data-show-chapter-selector", settings.showChapterSelector ? "on" : "off");
    root.setAttribute("data-show-search", settings.showSearchBar ? "on" : "off");
    root.setAttribute("data-show-bookmarks", settings.showBookmarks ? "on" : "off");
    root.setAttribute("data-show-pager", settings.showPagerButtons ? "on" : "off");
    root.setAttribute("data-window-size", settings.windowSize);
    root.setAttribute("data-text-size", settings.textSize);
    const titleEl = document.getElementById(TITLE_ID);
    const minBtn = document.getElementById("novel-dock-min");
    if (titleEl) {
      titleEl.textContent = "工作便签";
      titleEl.style.display = settings.camouflageHeader ? "" : "none";
    }
    if (minBtn) {
      minBtn.style.display = settings.hoverToShow ? "none" : "";
    }
    if (trigger) {
      trigger.style.display = settings.enabled && settings.hoverToShow ? "" : "none";
      trigger.setAttribute("data-dock", settings.dockPosition);
    }
    if (settings.hoverToShow) {
      manualMemoOverride = false;
      updateMinButton();
      setPanelMode("reader");
      const activeEl = document.activeElement;
      const interacting = root.matches(":hover") || (activeEl ? root.contains(activeEl) : false);
      if (!interacting) {
        root.classList.add("stealth-hidden");
      }
    } else {
      root.classList.remove("stealth-hidden");
      const inPanel = root.matches(":hover");
      setPanelMode(inPanel ? manualMemoOverride ? "memo" : "reader" : "memo");
      updateMinButton();
    }
  }
  function renderMemo(settings) {
    const memoEl = document.getElementById(MEMO_ID);
    if (!memoEl) return;
    const lines = (settings.memoLines && settings.memoLines.length > 0 ? settings.memoLines : [""]).slice(0, 30);
    memoEl.innerHTML = `<div class="memo-lines"></div>`;
    const box = memoEl.querySelector(".memo-lines");
    if (!box) return;
    lines.forEach((line, idx) => {
      box.appendChild(createMemoLineElement(idx, line));
    });
  }
  function findFirstMatchPage(settings, query) {
    if (!query) return settings.readerState.pageIndex;
    const novel = settings.novels.find((n) => n.id === settings.readerState.novelId);
    if (!novel) return 0;
    if (novel.format !== "text") return 0;
    const q = query.toLowerCase();
    const pages = getNovelPages(novel);
    const idx = pages.findIndex((p) => p.toLowerCase().includes(q));
    return idx >= 0 ? idx : settings.readerState.pageIndex;
  }
  function renderBookmarks(settings, novel) {
    const box = document.getElementById(BOOKMARKS_ID);
    if (!box) return;
    const items = settings.bookmarks.filter((x) => x.novelId === novel.id).slice(0, 10);
    if (items.length === 0) {
      box.innerHTML = '<span class="bookmark-empty">暂无书签</span>';
      return;
    }
    box.innerHTML = "";
    items.forEach((bm) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "bookmark-item";
      btn.textContent = bm.note ? `${bm.note} (P${bm.pageIndex + 1})` : `第 ${bm.pageIndex + 1} 页`;
      btn.title = "点击跳转，右键删除";
      btn.addEventListener("click", async () => {
        await updateReaderState(novel.id, bm.pageIndex, settings.readerState.searchQuery);
      });
      btn.addEventListener("contextmenu", async (e) => {
        e.preventDefault();
        const left = settings.bookmarks.filter((x) => x.id !== bm.id);
        await saveSettings({ bookmarks: left });
      });
      box.appendChild(btn);
    });
  }
  function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }
  function renderPageContent(novel, pageIndex, query) {
    const raw = getNovelPages(novel)[pageIndex] ?? "";
    if (!query) return escapeHtml(raw);
    const escaped = escapeHtml(raw);
    const escapedQ = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const reg = new RegExp(escapedQ, "ig");
    return escaped.replace(reg, (m) => `<mark>${m}</mark>`);
  }
  function renderReader(settings) {
    const select = document.getElementById(SELECT_ID);
    const chapterSelect = document.getElementById(CHAPTER_ID);
    const searchInput = document.getElementById(SEARCH_ID);
    const pageEl = document.getElementById(PAGE_ID);
    const metaEl = document.getElementById(META_ID);
    if (!select || !chapterSelect || !searchInput || !pageEl || !metaEl) return;
    select.innerHTML = "";
    settings.novels.forEach((novel) => {
      const opt = document.createElement("option");
      opt.value = novel.id;
      opt.textContent = novel.title;
      select.appendChild(opt);
    });
    if (settings.novels.length === 0) {
      select.innerHTML = '<option value="">暂无小说，请先上传 TXT</option>';
      chapterSelect.innerHTML = '<option value="">暂无目录</option>';
      searchInput.value = "";
      pageEl.textContent = "请点击右上角“管理”，在设置页上传小说文件。";
      metaEl.textContent = "0 / 0";
      const box = document.getElementById(BOOKMARKS_ID);
      if (box) box.innerHTML = '<span class="bookmark-empty">暂无书签</span>';
      return;
    }
    let selectedNovel = settings.novels.find((n) => n.id === settings.readerState.novelId);
    if (!selectedNovel) selectedNovel = settings.novels[0];
    if (!selectedNovel) return;
    select.value = selectedNovel.id;
    searchInput.value = settings.readerState.searchQuery || "";
    const pages = getNovelPages(selectedNovel);
    const maxPageIndex = Math.max(0, pages.length - 1);
    const pageIndex = Math.max(0, Math.min(settings.readerState.pageIndex, maxPageIndex));
    if (selectedNovel.format === "pdf") {
      pageEl.innerHTML = "PDF 加载中...";
      const key = selectedNovel.pdfBlobKey;
      if (!key) {
        pageEl.textContent = "未找到 PDF 数据，请重新上传该文件。";
      } else {
        chrome.runtime.sendMessage({ type: "getPdfDataUrl", key }, (resp) => {
          if (!(resp == null ? void 0 : resp.ok) || !resp.dataUrl) {
            pageEl.textContent = "PDF 数据不可用，请重新上传该文件。";
            return;
          }
          const zoom = Math.max(50, Math.min(250, settings.pdfZoomPercent || 120));
          pageEl.innerHTML = `<iframe class="novel-pdf-frame" src="${resp.dataUrl}#toolbar=0&navpanes=0&scrollbar=1&zoom=${zoom}"></iframe>`;
        });
      }
      metaEl.textContent = "PDF 原文模式";
    } else {
      pageEl.innerHTML = renderPageContent(selectedNovel, pageIndex, settings.readerState.searchQuery);
      metaEl.textContent = `${pageIndex + 1} / ${pages.length}`;
      if (pendingTextScrollAnchor === "bottom") {
        pageEl.scrollTop = pageEl.scrollHeight;
      } else if (pendingTextScrollAnchor === "top") {
        pageEl.scrollTop = 0;
      }
      pendingTextScrollAnchor = null;
    }
    chapterSelect.innerHTML = "";
    getNovelChapters(selectedNovel).forEach((c) => {
      const opt = document.createElement("option");
      opt.value = String(c.pageIndex);
      opt.textContent = c.title;
      chapterSelect.appendChild(opt);
    });
    const currentChapter = getNovelChapters(selectedNovel).filter((c) => c.pageIndex <= pageIndex).slice(-1)[0];
    chapterSelect.value = String((currentChapter == null ? void 0 : currentChapter.pageIndex) ?? 0);
    renderBookmarks(settings, selectedNovel);
  }
  async function syncFromStorage() {
    if (suppressStorageSync) return;
    const settings = await getSettings();
    currentSettings = settings;
    clearNovelCaches(settings.novels);
    applyLayout(settings);
    renderReader(settings);
    const activeEl = document.activeElement;
    const editingMemo = !!activeEl && activeEl.classList.contains("memo-line-input");
    if (!editingMemo) {
      renderMemo(settings);
    }
  }
  async function init() {
    injectStyles();
    ensureBar();
    await syncFromStorage();
    if (!refreshFromStorageBound) {
      refreshFromStorageBound = true;
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local") return;
        if (changes["novel-dock-settings"]) syncFromStorage();
      });
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
//# sourceMappingURL=content.js.map
