import { getSettings, saveSettings } from '../shared/storage';
import { getPdfBlob } from '../shared/pdfStore';

chrome.action.onClicked.addListener(async () => {
  const settings = await getSettings();
  await saveSettings({ enabled: !settings.enabled });
});

chrome.runtime.onMessage.addListener(
  (
    msg: { type: string; key?: string },
    _sender: chrome.runtime.MessageSender,
    sendResponse: (resp: unknown) => void
  ) => {
    if (msg.type === 'openOptions') {
      chrome.runtime.openOptionsPage(() => {
        if (chrome.runtime.lastError) {
          sendResponse({ ok: false, error: chrome.runtime.lastError.message });
          return;
        }
        sendResponse({ ok: true });
      });
      return true;
    }
    if (msg.type === 'getPdfDataUrl') {
      const key = msg.key;
      if (!key) {
        sendResponse({ ok: false });
        return false;
      }
      getPdfBlob(key)
        .then(async (blob) => {
          if (!blob) {
            sendResponse({ ok: false });
            return;
          }
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let binary = '';
          const chunkSize = 0x8000;
          for (let i = 0; i < bytes.length; i += chunkSize) {
            const chunk = bytes.subarray(i, i + chunkSize);
            binary += String.fromCharCode(...chunk);
          }
          const base64 = btoa(binary);
          sendResponse({ ok: true, dataUrl: `data:application/pdf;base64,${base64}` });
        })
        .catch(() => sendResponse({ ok: false }));
      return true;
    }
    return false;
  }
);
