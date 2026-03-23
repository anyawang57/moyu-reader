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
  const DB_NAME = "work-memo-ext-db";
  const DB_VERSION = 1;
  const STORE_NAME = "pdf_files";
  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function withStore(mode, handler) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const store = tx.objectStore(STORE_NAME);
      const req = handler(store);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
      tx.onerror = () => reject(tx.error);
    });
  }
  async function getPdfBlob(key) {
    const data = await withStore("readonly", (store) => store.get(key));
    return data;
  }
  chrome.action.onClicked.addListener(async () => {
    const settings = await getSettings();
    await saveSettings({ enabled: !settings.enabled });
  });
  chrome.runtime.onMessage.addListener(
    (msg, _sender, sendResponse) => {
      if (msg.type === "openOptions") {
        chrome.runtime.openOptionsPage(() => {
          if (chrome.runtime.lastError) {
            sendResponse({ ok: false, error: chrome.runtime.lastError.message });
            return;
          }
          sendResponse({ ok: true });
        });
        return true;
      }
      if (msg.type === "getPdfDataUrl") {
        const key = msg.key;
        if (!key) {
          sendResponse({ ok: false });
          return false;
        }
        getPdfBlob(key).then(async (blob) => {
          if (!blob) {
            sendResponse({ ok: false });
            return;
          }
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let binary = "";
          const chunkSize = 32768;
          for (let i = 0; i < bytes.length; i += chunkSize) {
            const chunk = bytes.subarray(i, i + chunkSize);
            binary += String.fromCharCode(...chunk);
          }
          const base64 = btoa(binary);
          sendResponse({ ok: true, dataUrl: `data:application/pdf;base64,${base64}` });
        }).catch(() => sendResponse({ ok: false }));
        return true;
      }
      return false;
    }
  );
})();
//# sourceMappingURL=background.js.map
