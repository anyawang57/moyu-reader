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
  const MAX_NOVELS$1 = 10;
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
        const novels2 = Array.isArray(raw.novels) ? raw.novels.map((novelRaw) => {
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
        }).slice(0, MAX_NOVELS$1) : [];
        const validNovelIds = new Set(novels2.map((n) => n.id));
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
          novels: novels2,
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
    const novels2 = (draft.novels || []).slice(0, MAX_NOVELS$1);
    const validNovelIds = new Set(novels2.map((n) => n.id));
    const bookmarks = normalizeBookmarks(draft.bookmarks, validNovelIds);
    const readingProgress = Object.fromEntries(
      Object.entries(draft.readingProgress || {}).filter(
        ([id, page]) => validNovelIds.has(id) && typeof page === "number" && page >= 0
      )
    );
    const next = {
      ...draft,
      showSearchBar: typeof draft.showSearchBar === "boolean" ? draft.showSearchBar : DEFAULT_SETTINGS.showSearchBar,
      novels: novels2,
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
  async function savePdfBlob(key, blob) {
    await withStore("readwrite", (store) => store.put(blob, key));
  }
  async function deletePdfBlob(key) {
    await withStore("readwrite", (store) => store.delete(key));
  }
  async function listPdfKeys() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        resolve((req.result || []).map((k) => String(k)));
      };
      req.onerror = () => reject(req.error);
      tx.oncomplete = () => db.close();
      tx.onerror = () => reject(tx.error);
    });
  }
  async function cleanupPdfBlobs(validKeys) {
    const keys = await listPdfKeys();
    const validSet = new Set(validKeys);
    await Promise.all(
      keys.filter((k) => !validSet.has(k)).map((k) => deletePdfBlob(k))
    );
  }
  const fileInput = document.getElementById("novel-file");
  const uploadBtn = document.getElementById("upload-btn");
  const novelListEl = document.getElementById("novel-list");
  const activeNovelSelect = document.getElementById("active-novel-select");
  const enabledSwitch = document.getElementById("enabled-switch");
  const hoverSwitch = document.getElementById("hover-switch");
  const camouflageSwitch = document.getElementById("camouflage-switch");
  const showTitleSwitch = document.getElementById("show-title-switch");
  const showChapterSwitch = document.getElementById("show-chapter-switch");
  const showSearchSwitch = document.getElementById("show-search-switch");
  const showBookmarkSwitch = document.getElementById("show-bookmark-switch");
  const showPagerSwitch = document.getElementById("show-pager-switch");
  const dockRadios = document.querySelectorAll('input[name="dock"]');
  const windowSizeSelect = document.getElementById("window-size");
  const textSizeSelect = document.getElementById("text-size");
  const pdfZoomInput = document.getElementById("pdf-zoom");
  const themeRadios = document.querySelectorAll('input[name="theme"]');
  const saveBtn = document.getElementById("save-btn");
  const toastEl = document.getElementById("toast");
  let novels = [];
  let selectedNovelId = null;
  const MAX_NOVELS = 10;
  function showToast(text) {
    toastEl.textContent = text;
    toastEl.style.display = "block";
    setTimeout(() => {
      toastEl.style.display = "none";
    }, 1800);
  }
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
  function estimateChapterCount(text) {
    const lines = text.split("\n");
    const chapterRegex = /第[零一二三四五六七八九十百千万0-9]+[章回节卷部篇].*/;
    const count = lines.filter((line) => {
      const clean = line.trim();
      return clean.length > 0 && clean.length <= 40 && chapterRegex.test(clean);
    }).length;
    return Math.max(1, count);
  }
  function renderNovels() {
    novelListEl.innerHTML = "";
    novels.forEach((novel) => {
      const li = document.createElement("li");
      const left = document.createElement("div");
      left.innerHTML = `<strong>${escapeHtml(novel.title)}</strong>`;
      const meta = document.createElement("div");
      meta.className = "novel-meta";
      if (novel.format === "pdf") {
        meta.innerHTML = `<span>PDF原文</span><span>${new Date(novel.uploadedAt).toLocaleString()}</span>`;
      } else {
        const pages = splitIntoPages(novel.content);
        meta.innerHTML = `<span>${pages.length} 页</span><span>${estimateChapterCount(novel.content)} 章</span><span>${new Date(novel.uploadedAt).toLocaleString()}</span>`;
      }
      left.appendChild(meta);
      const right = document.createElement("div");
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.textContent = "删除";
      removeBtn.addEventListener("click", () => {
        novels = novels.filter((x) => x.id !== novel.id);
        renderNovels();
      });
      right.appendChild(removeBtn);
      li.append(left, right);
      novelListEl.appendChild(li);
    });
    renderActiveNovelOptions();
  }
  function escapeHtml(s) {
    const div = document.createElement("div");
    div.textContent = s;
    return div.innerHTML;
  }
  function renderActiveNovelOptions() {
    var _a;
    activeNovelSelect.innerHTML = "";
    if (novels.length === 0) {
      activeNovelSelect.innerHTML = '<option value="">暂无可选书籍</option>';
      selectedNovelId = null;
      return;
    }
    novels.forEach((n) => {
      const opt = document.createElement("option");
      opt.value = n.id;
      opt.textContent = n.title;
      activeNovelSelect.appendChild(opt);
    });
    if (!selectedNovelId || !novels.some((n) => n.id === selectedNovelId)) {
      selectedNovelId = ((_a = novels[0]) == null ? void 0 : _a.id) ?? null;
    }
    if (selectedNovelId) activeNovelSelect.value = selectedNovelId;
  }
  async function readTxtWithEncoding(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const utf8 = new TextDecoder("utf-8").decode(bytes);
    const badCount = (utf8.match(/\uFFFD/g) || []).length;
    if (badCount > Math.max(3, utf8.length * 1e-3)) {
      try {
        return new TextDecoder("gb18030").decode(bytes);
      } catch {
        return utf8;
      }
    }
    return utf8;
  }
  uploadBtn.addEventListener("click", async () => {
    var _a;
    const file = (_a = fileInput.files) == null ? void 0 : _a[0];
    if (!file) {
      showToast("请先选择 TXT 或 PDF 文件");
      return;
    }
    if (novels.length >= MAX_NOVELS) {
      showToast("最多支持 10 份文档，请先删除后再添加");
      return;
    }
    const lower = file.name.toLowerCase();
    const isPdf = lower.endsWith(".pdf") || file.type === "application/pdf";
    let text = "";
    let format = "text";
    let pdfBlobKey;
    try {
      if (isPdf) {
        format = "pdf";
        text = "";
        pdfBlobKey = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-pdf`;
        await savePdfBlob(pdfBlobKey, file);
      } else {
        text = await readTxtWithEncoding(file);
      }
    } catch {
      showToast(isPdf ? "PDF 读取失败，请尝试换一个文件" : "TXT 读取失败");
      return;
    }
    if (format === "text" && splitIntoPages(text).length === 0) {
      showToast("文件内容为空或无法解析");
      return;
    }
    const title = file.name.replace(/\.(txt|pdf)$/i, "") || `小说-${Date.now()}`;
    const novel = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      title,
      format,
      content: text,
      pdfBlobKey,
      uploadedAt: Date.now()
    };
    novels.unshift(novel);
    if (!selectedNovelId) selectedNovelId = novel.id;
    fileInput.value = "";
    renderNovels();
    showToast("上传成功");
  });
  activeNovelSelect.addEventListener("change", () => {
    selectedNovelId = activeNovelSelect.value || null;
  });
  saveBtn.addEventListener("click", async () => {
    var _a, _b, _c, _d;
    const dockPosition = ((_a = Array.from(dockRadios).find((r) => r.checked)) == null ? void 0 : _a.value) ?? "right";
    const theme = ((_b = Array.from(themeRadios).find((r) => r.checked)) == null ? void 0 : _b.value) ?? "light";
    const windowSize = ["small", "medium", "large"].includes(windowSizeSelect.value) ? windowSizeSelect.value : "medium";
    const textSize = ["small", "medium", "large"].includes(textSizeSelect.value) ? textSizeSelect.value : "medium";
    const pdfZoomPercent = Math.max(50, Math.min(250, parseInt(pdfZoomInput.value, 10) || 120));
    const current = await getSettings();
    const chosenNovelId = selectedNovelId && novels.some((n) => n.id === selectedNovelId) ? selectedNovelId : ((_c = novels[0]) == null ? void 0 : _c.id) ?? null;
    const rememberedPage = chosenNovelId ? Math.max(0, ((_d = current.readingProgress) == null ? void 0 : _d[chosenNovelId]) ?? 0) : 0;
    const keepPage = chosenNovelId && chosenNovelId === current.readerState.novelId;
    const nextReader = {
      novelId: chosenNovelId,
      pageIndex: keepPage ? current.readerState.pageIndex : rememberedPage,
      searchQuery: keepPage ? current.readerState.searchQuery : ""
    };
    const filteredProgressEntries = Object.entries(current.readingProgress || {}).filter(
      ([id]) => novels.some((n) => n.id === id)
    );
    const readingProgress = Object.fromEntries(filteredProgressEntries);
    if (chosenNovelId && nextReader.pageIndex >= 0) {
      readingProgress[chosenNovelId] = nextReader.pageIndex;
    }
    const validPdfKeys = novels.slice(0, MAX_NOVELS).filter((n) => n.format === "pdf" && typeof n.pdfBlobKey === "string").map((n) => n.pdfBlobKey);
    await cleanupPdfBlobs(validPdfKeys);
    await saveSettings({
      enabled: enabledSwitch.checked,
      hoverToShow: hoverSwitch.checked,
      camouflageHeader: camouflageSwitch.checked,
      showNovelSelector: showTitleSwitch.checked,
      showChapterSelector: showChapterSwitch.checked,
      showSearchBar: showSearchSwitch.checked,
      showBookmarks: showBookmarkSwitch.checked,
      showPagerButtons: showPagerSwitch.checked,
      dockPosition,
      theme,
      windowSize,
      textSize,
      pdfZoomPercent,
      novels,
      bookmarks: current.bookmarks.filter((x) => novels.some((n) => n.id === x.novelId)),
      readingProgress,
      readerState: nextReader
    });
    showToast("设置已保存");
  });
  async function load() {
    const settings = await getSettings();
    novels = settings.novels;
    enabledSwitch.checked = settings.enabled;
    hoverSwitch.checked = settings.hoverToShow;
    camouflageSwitch.checked = settings.camouflageHeader;
    showTitleSwitch.checked = settings.showNovelSelector;
    showChapterSwitch.checked = settings.showChapterSelector;
    showSearchSwitch.checked = settings.showSearchBar;
    showBookmarkSwitch.checked = settings.showBookmarks;
    showPagerSwitch.checked = settings.showPagerButtons;
    selectedNovelId = settings.readerState.novelId;
    windowSizeSelect.value = settings.windowSize;
    textSizeSelect.value = settings.textSize;
    pdfZoomInput.value = String(settings.pdfZoomPercent);
    const dockRadio = Array.from(dockRadios).find((r) => r.value === settings.dockPosition);
    if (dockRadio) dockRadio.checked = true;
    const themeRadio = Array.from(themeRadios).find((r) => r.value === settings.theme);
    if (themeRadio) themeRadio.checked = true;
    renderNovels();
  }
  load();
})();
//# sourceMappingURL=options.js.map
