chrome.action.onClicked.addListener((tab) => {
  // Popup handles the UI, this is fallback
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "SAVE_CAPTURE") {
    chrome.storage.local.get(["captures"], (result) => {
      const captures = result.captures || [];
      captures.unshift(message.data);
      chrome.storage.local.set({ captures }, () => {
        sendResponse({ success: true });
      });
    });
    return true;
  }

  if (message.type === "GET_CAPTURES") {
    chrome.storage.local.get(["captures"], (result) => {
      sendResponse({ captures: result.captures || [] });
    });
    return true;
  }

  if (message.type === "DELETE_CAPTURE") {
    chrome.storage.local.get(["captures"], (result) => {
      const captures = result.captures || [];
      captures.splice(message.index, 1);
      chrome.storage.local.set({ captures }, () => {
        sendResponse({ success: true });
      });
    });
    return true;
  }
});
