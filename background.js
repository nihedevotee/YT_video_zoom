// Background service worker (Manifest V3).
// Relays the toolbar icon click and keyboard shortcuts to the content script
// running on the active YouTube tab.

async function sendToActiveTab(message) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return;
  if (!tab.url || !tab.url.includes("youtube.com/watch")) return;
  try {
    await chrome.tabs.sendMessage(tab.id, message);
  } catch (err) {
    // Content script may not be injected yet (e.g. page just loaded) — ignore.
  }
}

chrome.action.onClicked.addListener(() => {
  sendToActiveTab({ type: "YAZ_TOGGLE_SELECT_MODE" });
});

chrome.commands.onCommand.addListener((command) => {
  if (command === "toggle-area-zoom") {
    sendToActiveTab({ type: "YAZ_TOGGLE_SELECT_MODE" });
  } else if (command === "reset-zoom") {
    sendToActiveTab({ type: "YAZ_RESET_ZOOM" });
  }
});
