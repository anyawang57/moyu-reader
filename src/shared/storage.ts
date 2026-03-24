import type { UserSettings } from './types';
import { DEFAULT_SETTINGS } from './types';

const STORAGE_KEY = 'novel-dock-settings';
const MAX_NOVELS = 10;
const MAX_BOOKMARKS_PER_NOVEL = 10;

function normalizeBookmarks(
  bookmarksRaw: unknown,
  validNovelIds: Set<string>
): UserSettings['bookmarks'] {
  if (!Array.isArray(bookmarksRaw)) return [];
  const grouped = new Map<string, UserSettings['bookmarks']>();
  for (const item of bookmarksRaw) {
    const bm = item as Record<string, unknown>;
    const novelId = typeof bm.novelId === 'string' ? bm.novelId : '';
    if (!novelId || !validNovelIds.has(novelId)) continue;
    const list = grouped.get(novelId) ?? [];
    if (list.length >= MAX_BOOKMARKS_PER_NOVEL) continue;
    list.push({
      id: String(bm.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`),
      novelId,
      pageIndex: typeof bm.pageIndex === 'number' && bm.pageIndex >= 0 ? bm.pageIndex : 0,
      charOffset: typeof bm.charOffset === 'number' && bm.charOffset >= 0 ? bm.charOffset : undefined,
      note: typeof bm.note === 'string' ? bm.note : '',
      createdAt: typeof bm.createdAt === 'number' ? bm.createdAt : Date.now()
    });
    grouped.set(novelId, list);
  }
  return Array.from(grouped.values()).flat();
}

export async function getSettings(): Promise<UserSettings> {
  return new Promise((resolve) => {
    chrome.storage.local.get(STORAGE_KEY, (result) => {
      const raw = result[STORAGE_KEY];
      if (!raw || typeof raw !== 'object') {
        resolve({ ...DEFAULT_SETTINGS });
        return;
      }

      const novels = Array.isArray(raw.novels)
        ? raw.novels
            .map((novelRaw: unknown) => {
              const n =
                novelRaw && typeof novelRaw === 'object' ? (novelRaw as Record<string, unknown>) : {};
              return {
                ...n,
                id: typeof n.id === 'string' ? n.id : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                title: typeof n.title === 'string' ? n.title : '未命名文档',
                format: n.format === 'pdf' ? 'pdf' : 'text',
                content: typeof n.content === 'string' ? n.content : '',
                pdfBlobKey: typeof n.pdfBlobKey === 'string' ? n.pdfBlobKey : undefined,
                uploadedAt: typeof n.uploadedAt === 'number' ? n.uploadedAt : Date.now()
              };
            })
            .slice(0, MAX_NOVELS)
        : [];
      const validNovelIds = new Set(novels.map((n) => n.id));

      const merged: UserSettings = {
        enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_SETTINGS.enabled,
        hoverToShow: typeof raw.hoverToShow === 'boolean' ? raw.hoverToShow : DEFAULT_SETTINGS.hoverToShow,
        dockPosition: ['top', 'bottom', 'left', 'right'].includes(raw.dockPosition)
          ? raw.dockPosition
          : DEFAULT_SETTINGS.dockPosition,
        theme: raw.theme === 'dark' ? 'dark' : 'light',
        windowSize:
          raw.windowSize === 'small' || raw.windowSize === 'medium' || raw.windowSize === 'large'
            ? raw.windowSize
            : DEFAULT_SETTINGS.windowSize,
        textSize:
          raw.textSize === 'small' || raw.textSize === 'medium' || raw.textSize === 'large'
            ? raw.textSize
            : DEFAULT_SETTINGS.textSize,
        pdfZoomPercent:
          typeof raw.pdfZoomPercent === 'number' && raw.pdfZoomPercent >= 50 && raw.pdfZoomPercent <= 250
            ? raw.pdfZoomPercent
            : DEFAULT_SETTINGS.pdfZoomPercent,
        showNovelSelector:
          typeof raw.showNovelSelector === 'boolean'
            ? raw.showNovelSelector
            : DEFAULT_SETTINGS.showNovelSelector,
        showChapterSelector:
          typeof raw.showChapterSelector === 'boolean'
            ? raw.showChapterSelector
            : DEFAULT_SETTINGS.showChapterSelector,
        showSearchBar:
          typeof raw.showSearchBar === 'boolean' ? raw.showSearchBar : DEFAULT_SETTINGS.showSearchBar,
        showBookmarks:
          typeof raw.showBookmarks === 'boolean' ? raw.showBookmarks : DEFAULT_SETTINGS.showBookmarks,
        pageMode:
          raw.pageMode === 'buttons' ? 'buttons'
          : raw.pageMode === 'scroll' ? 'scroll'
          // backward-compat: old showPagerButtons:true → 'buttons'
          : raw.showPagerButtons === true ? 'buttons'
          : DEFAULT_SETTINGS.pageMode,
        camouflageHeader:
          typeof raw.camouflageHeader === 'boolean'
            ? raw.camouflageHeader
            : DEFAULT_SETTINGS.camouflageHeader,
        novels,
        bookmarks: normalizeBookmarks(raw.bookmarks, validNovelIds),
        memoLines: Array.isArray(raw.memoLines)
          ? raw.memoLines.map((x: unknown) => String(x ?? '')).slice(0, 30)
          : DEFAULT_SETTINGS.memoLines,
        readingProgress:
          raw.readingProgress && typeof raw.readingProgress === 'object'
            ? Object.fromEntries(
                Object.entries(raw.readingProgress as Record<string, number>).filter(
                  ([id, page]) => validNovelIds.has(id) && typeof page === 'number' && page >= 0
                )
              )
            : DEFAULT_SETTINGS.readingProgress,
        readerState:
          raw.readerState && typeof raw.readerState === 'object'
            ? {
                novelId: typeof raw.readerState.novelId === 'string' ? raw.readerState.novelId : null,
                pageIndex:
                  typeof raw.readerState.pageIndex === 'number' && raw.readerState.pageIndex >= 0
                    ? raw.readerState.pageIndex
                    : 0,
                searchQuery:
                  typeof raw.readerState.searchQuery === 'string' ? raw.readerState.searchQuery : ''
              }
            : DEFAULT_SETTINGS.readerState
      };
      resolve(merged);
    });
  });
}

export async function saveSettings(partial: Partial<UserSettings>): Promise<void> {
  const current = await getSettings();
  const draft: UserSettings = { ...current, ...partial };
  const novels = (draft.novels || []).slice(0, MAX_NOVELS);
  const validNovelIds = new Set(novels.map((n) => n.id));
  const bookmarks = normalizeBookmarks(draft.bookmarks, validNovelIds);
  const readingProgress = Object.fromEntries(
    Object.entries(draft.readingProgress || {}).filter(
      ([id, page]) => validNovelIds.has(id) && typeof page === 'number' && page >= 0
    )
  );
  const next: UserSettings = {
    ...draft,
    showSearchBar: typeof draft.showSearchBar === 'boolean' ? draft.showSearchBar : DEFAULT_SETTINGS.showSearchBar,
    novels,
    bookmarks,
    readingProgress
  };
  return new Promise((resolve) => {
    chrome.storage.local.set({ [STORAGE_KEY]: next }, () => resolve());
  });
}
