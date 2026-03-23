import type { DockPosition, Novel, SizePreset, Theme } from '../shared/types';
import { getSettings, saveSettings } from '../shared/storage';
import { cleanupPdfBlobs, savePdfBlob } from '../shared/pdfStore';

const fileInput = document.getElementById('novel-file') as HTMLInputElement;
const uploadBtn = document.getElementById('upload-btn') as HTMLButtonElement;
const novelListEl = document.getElementById('novel-list') as HTMLUListElement;
const activeNovelSelect = document.getElementById('active-novel-select') as HTMLSelectElement;
const enabledSwitch = document.getElementById('enabled-switch') as HTMLInputElement;
const hoverSwitch = document.getElementById('hover-switch') as HTMLInputElement;
const camouflageSwitch = document.getElementById('camouflage-switch') as HTMLInputElement;
const showTitleSwitch = document.getElementById('show-title-switch') as HTMLInputElement;
const showChapterSwitch = document.getElementById('show-chapter-switch') as HTMLInputElement;
const showSearchSwitch = document.getElementById('show-search-switch') as HTMLInputElement;
const showBookmarkSwitch = document.getElementById('show-bookmark-switch') as HTMLInputElement;
const showPagerSwitch = document.getElementById('show-pager-switch') as HTMLInputElement;
const dockRadios = document.querySelectorAll<HTMLInputElement>('input[name="dock"]');
const windowSizeSelect = document.getElementById('window-size') as HTMLSelectElement;
const textSizeSelect = document.getElementById('text-size') as HTMLSelectElement;
const pdfZoomInput = document.getElementById('pdf-zoom') as HTMLInputElement;
const themeRadios = document.querySelectorAll<HTMLInputElement>('input[name="theme"]');
const saveBtn = document.getElementById('save-btn') as HTMLButtonElement;
const toastEl = document.getElementById('toast') as HTMLDivElement;

let novels: Novel[] = [];
let selectedNovelId: string | null = null;
const MAX_NOVELS = 10;

function showToast(text: string): void {
  toastEl.textContent = text;
  toastEl.style.display = 'block';
  setTimeout(() => {
    toastEl.style.display = 'none';
  }, 1800);
}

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

function estimateChapterCount(text: string): number {
  const lines = text.split('\n');
  const chapterRegex = /第[零一二三四五六七八九十百千万0-9]+[章回节卷部篇].*/;
  const count = lines.filter((line) => {
    const clean = line.trim();
    return clean.length > 0 && clean.length <= 40 && chapterRegex.test(clean);
  }).length;
  return Math.max(1, count);
}

function renderNovels(): void {
  novelListEl.innerHTML = '';
  novels.forEach((novel) => {
    const li = document.createElement('li');
    const left = document.createElement('div');
    left.innerHTML = `<strong>${escapeHtml(novel.title)}</strong>`;
    const meta = document.createElement('div');
    meta.className = 'novel-meta';
    if (novel.format === 'pdf') {
      meta.innerHTML = `<span>PDF原文</span><span>${new Date(novel.uploadedAt).toLocaleString()}</span>`;
    } else {
      const pages = splitIntoPages(novel.content);
      meta.innerHTML = `<span>${pages.length} 页</span><span>${estimateChapterCount(novel.content)} 章</span><span>${new Date(novel.uploadedAt).toLocaleString()}</span>`;
    }
    left.appendChild(meta);

    const right = document.createElement('div');
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.textContent = '删除';
    removeBtn.addEventListener('click', () => {
      novels = novels.filter((x) => x.id !== novel.id);
      renderNovels();
    });
    right.appendChild(removeBtn);

    li.append(left, right);
    novelListEl.appendChild(li);
  });
  renderActiveNovelOptions();
}

function escapeHtml(s: string): string {
  const div = document.createElement('div');
  div.textContent = s;
  return div.innerHTML;
}

function renderActiveNovelOptions(): void {
  activeNovelSelect.innerHTML = '';
  if (novels.length === 0) {
    activeNovelSelect.innerHTML = '<option value="">暂无可选书籍</option>';
    selectedNovelId = null;
    return;
  }
  novels.forEach((n) => {
    const opt = document.createElement('option');
    opt.value = n.id;
    opt.textContent = n.title;
    activeNovelSelect.appendChild(opt);
  });
  if (!selectedNovelId || !novels.some((n) => n.id === selectedNovelId)) {
    selectedNovelId = novels[0]?.id ?? null;
  }
  if (selectedNovelId) activeNovelSelect.value = selectedNovelId;
}

async function readTxtWithEncoding(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  const badCount = (utf8.match(/\uFFFD/g) || []).length;
  // UTF-8 解码异常较多时，回退到 GB18030，兼容常见中文 TXT 编码
  if (badCount > Math.max(3, utf8.length * 0.001)) {
    try {
      return new TextDecoder('gb18030').decode(bytes);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

uploadBtn.addEventListener('click', async () => {
  const file = fileInput.files?.[0];
  if (!file) {
    showToast('请先选择 TXT 或 PDF 文件');
    return;
  }
  if (novels.length >= MAX_NOVELS) {
    showToast('最多支持 10 份文档，请先删除后再添加');
    return;
  }
  const lower = file.name.toLowerCase();
  const isPdf = lower.endsWith('.pdf') || file.type === 'application/pdf';
  let text = '';
  let format: 'text' | 'pdf' = 'text';
  let pdfBlobKey: string | undefined;
  try {
    if (isPdf) {
      format = 'pdf';
      text = '';
      pdfBlobKey = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}-pdf`;
      await savePdfBlob(pdfBlobKey, file);
    } else {
      text = await readTxtWithEncoding(file);
    }
  } catch {
    showToast(isPdf ? 'PDF 读取失败，请尝试换一个文件' : 'TXT 读取失败');
    return;
  }
  if (format === 'text' && splitIntoPages(text).length === 0) {
    showToast('文件内容为空或无法解析');
    return;
  }
  const title = file.name.replace(/\.(txt|pdf)$/i, '') || `小说-${Date.now()}`;
  const novel: Novel = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title,
    format,
    content: text,
    pdfBlobKey,
    uploadedAt: Date.now()
  };
  novels.unshift(novel);
  if (!selectedNovelId) selectedNovelId = novel.id;
  fileInput.value = '';
  renderNovels();
  showToast('上传成功');
});

activeNovelSelect.addEventListener('change', () => {
  selectedNovelId = activeNovelSelect.value || null;
});

saveBtn.addEventListener('click', async () => {
  const dockPosition = (Array.from(dockRadios).find((r) => r.checked)?.value ?? 'right') as DockPosition;
  const theme = (Array.from(themeRadios).find((r) => r.checked)?.value ?? 'light') as Theme;
  const windowSize = (['small', 'medium', 'large'].includes(windowSizeSelect.value)
    ? windowSizeSelect.value
    : 'medium') as SizePreset;
  const textSize = (['small', 'medium', 'large'].includes(textSizeSelect.value)
    ? textSizeSelect.value
    : 'medium') as SizePreset;
  const pdfZoomPercent = Math.max(50, Math.min(250, parseInt(pdfZoomInput.value, 10) || 120));

  const current = await getSettings();
  const chosenNovelId = selectedNovelId && novels.some((n) => n.id === selectedNovelId) ? selectedNovelId : novels[0]?.id ?? null;
  const rememberedPage = chosenNovelId ? Math.max(0, current.readingProgress?.[chosenNovelId] ?? 0) : 0;
  const keepPage = chosenNovelId && chosenNovelId === current.readerState.novelId;
  const nextReader = {
    novelId: chosenNovelId,
    pageIndex: keepPage ? current.readerState.pageIndex : rememberedPage,
    searchQuery: keepPage ? current.readerState.searchQuery : ''
  };
  const filteredProgressEntries = Object.entries(current.readingProgress || {}).filter(([id]) =>
    novels.some((n) => n.id === id)
  );
  const readingProgress = Object.fromEntries(filteredProgressEntries);
  if (chosenNovelId && nextReader.pageIndex >= 0) {
    readingProgress[chosenNovelId] = nextReader.pageIndex;
  }

  const validPdfKeys = novels
    .slice(0, MAX_NOVELS)
    .filter((n) => n.format === 'pdf' && typeof n.pdfBlobKey === 'string')
    .map((n) => n.pdfBlobKey as string);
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
  showToast('设置已保存');
});

async function load(): Promise<void> {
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
