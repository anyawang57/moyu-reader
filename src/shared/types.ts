export type DockPosition = 'top' | 'bottom' | 'left' | 'right';
export type Theme = 'light' | 'dark';
export type SizePreset = 'small' | 'medium' | 'large';
export interface Novel {
  id: string;
  title: string;
  format: 'text' | 'pdf';
  content: string;
  pdfBlobKey?: string;
  uploadedAt: number;
}

export interface Chapter {
  title: string;
  pageIndex: number;
}

export interface Bookmark {
  id: string;
  novelId: string;
  pageIndex: number;
  note: string;
  createdAt: number;
}

export interface ReaderState {
  novelId: string | null;
  pageIndex: number;
  searchQuery: string;
}

export interface UserSettings {
  enabled: boolean;
  hoverToShow: boolean;
  dockPosition: DockPosition;
  theme: Theme;
  windowSize: SizePreset;
  textSize: SizePreset;
  pdfZoomPercent: number;
  showNovelSelector: boolean;
  showChapterSelector: boolean;
  showSearchBar: boolean;
  showBookmarks: boolean;
  showPagerButtons: boolean;
  camouflageHeader: boolean;
  novels: Novel[];
  bookmarks: Bookmark[];
  memoLines: string[];
  readingProgress: Record<string, number>;
  readerState: ReaderState;
}

export const DEFAULT_SETTINGS: UserSettings = {
  enabled: true,
  hoverToShow: false,
  dockPosition: 'right',
  theme: 'light',
  windowSize: 'medium',
  textSize: 'medium',
  pdfZoomPercent: 120,
  showNovelSelector: false,
  showChapterSelector: false,
  showSearchBar: false,
  showBookmarks: false,
  showPagerButtons: false,
  camouflageHeader: true,
  novels: [],
  bookmarks: [],
  memoLines: [''],
  readingProgress: {},
  readerState: {
    novelId: null,
    pageIndex: 0,
    searchQuery: ''
  }
};
