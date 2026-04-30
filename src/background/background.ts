import type { CaptureScreenshotMessage, ExtensionMessage, ExtensionResponse } from "../shared/types";

const activeTabs = new Set<number>();

chrome.runtime.onInstalled.addListener(() => {
  void chrome.action.setBadgeBackgroundColor({ color: "#16a34a" });
});

chrome.action.onClicked.addListener((tab) => {
  if (typeof tab.id !== "number") {
    return;
  }

  if (activeTabs.has(tab.id)) {
    void stopAnnotation(tab.id);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  activeTabs.delete(tabId);
});

chrome.runtime.onMessage.addListener(
  (message: ExtensionMessage, sender, sendResponse: (response: ExtensionResponse) => void) => {
    if (message.type === "CAPTURE_SCREENSHOT") {
      captureVisibleTab(message, sender)
        .then((dataUrl) => sendResponse({ dataUrl }))
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : "Failed to capture screenshot";
          sendResponse({ error: message });
        });

      return true;
    }

    if (message.type === "START_CURRENT_TAB_ANNOTATION") {
      getActiveTabId()
        .then((tabId) => startAnnotation(tabId))
        .then(() => sendResponse({ ok: true }))
        .catch((error: unknown) => sendResponse({ error: getErrorMessage(error) }));

      return true;
    }

    if (message.type === "STOP_CURRENT_TAB_ANNOTATION") {
      getActiveTabId()
        .then((tabId) => stopAnnotation(tabId))
        .then(() => sendResponse({ ok: true }))
        .catch((error: unknown) => sendResponse({ error: getErrorMessage(error) }));

      return true;
    }

    if (message.type === "ANNOTATION_MODE_CHANGED" && sender.tab?.id && !message.active) {
      activeTabs.delete(sender.tab.id);
      void setActionState(sender.tab.id, false);
    }

    return false;
  },
);

async function startAnnotation(tabId: number): Promise<void> {
  await sendMessageWithInjection(tabId, { type: "START_ANNOTATION" });
  activeTabs.add(tabId);
  await setActionState(tabId, true);
}

async function stopAnnotation(tabId: number): Promise<void> {
  if (activeTabs.has(tabId)) {
    await sendMessageWithInjection(tabId, { type: "STOP_ANNOTATION" });
  }

  activeTabs.delete(tabId);
  await setActionState(tabId, false);
}

async function setActionState(tabId: number, active: boolean): Promise<void> {
  await chrome.action.setBadgeText({ tabId, text: active ? "ON" : "" });
  await chrome.action.setTitle({ tabId, title: active ? "Web Annotation: ON" : "Web Annotation" });
  await chrome.action.setPopup({ tabId, popup: active ? "" : "popup.html" });
}

async function getActiveTabId(): Promise<number> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  if (typeof tab?.id !== "number") {
    throw new Error("No active tab found.");
  }

  return tab.id;
}

async function sendMessageWithInjection(tabId: number, message: ExtensionMessage): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, message);
  } catch (error) {
    if (!isMissingReceiverError(error)) {
      throw error;
    }

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["assets/content.js"],
    });
    await chrome.tabs.sendMessage(tabId, message);
  }
}

function isMissingReceiverError(error: unknown): boolean {
  const message = getErrorMessage(error);

  return message.includes("Receiving end does not exist") || message.includes("Could not establish connection");
}

async function captureVisibleTab(_message: CaptureScreenshotMessage, sender: chrome.runtime.MessageSender): Promise<string> {
  const windowId = sender.tab?.windowId;

  return new Promise((resolve, reject) => {
    const callback = (dataUrl: string): void => {
      const runtimeError = chrome.runtime.lastError;

      if (runtimeError) {
        reject(new Error(runtimeError.message));
        return;
      }

      resolve(dataUrl);
    };

    if (typeof windowId === "number") {
      chrome.tabs.captureVisibleTab(windowId, { format: "png" }, callback);
      return;
    }

    chrome.tabs.captureVisibleTab({ format: "png" }, callback);
  });
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unable to complete the extension action.";
}
