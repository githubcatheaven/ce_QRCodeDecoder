chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "decode-qr",
    title: "Decode QR Code",
    contexts: ["page", "image", "link", "video", "selection"],
  });
});

// Ensure content scripts are injected, then send the start-selection message
async function triggerSelection(tab) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["lib/jsQR.min.js", "content.js"],
    });
    await chrome.scripting.insertCSS({
      target: { tabId: tab.id },
      files: ["toast.css"],
    });
  } catch (_) {
    // Already injected in this tab — ignore
  }
  chrome.tabs.sendMessage(tab.id, { action: "start-selection" });
}

// Entry point 1: right-click context menu on an image
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "decode-qr") {
    triggerSelection(tab);
  }
});

// Entry point 2: toolbar icon click (works even when the page hijacks right-click)
chrome.action.onClicked.addListener((tab) => {
  triggerSelection(tab);
});

// Handle screenshot capture requests from the content script
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === "capture-tab") {
    chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: "png" }, (dataUrl) => {
      if (chrome.runtime.lastError) {
        sendResponse({ error: chrome.runtime.lastError.message });
      } else {
        sendResponse({ dataUrl });
      }
    });
    return true; // keep channel open for async sendResponse
  }
});
