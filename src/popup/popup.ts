import "./popup.css";
import type { ExtensionMessage, ExtensionResponse } from "../shared/types";

const startButton = document.querySelector<HTMLButtonElement>("#startButton");
const stopButton = document.querySelector<HTMLButtonElement>("#stopButton");
const statusText = document.querySelector<HTMLParagraphElement>("#statusText");

startButton?.addEventListener("click", () => {
  void sendToBackground({ type: "START_CURRENT_TAB_ANNOTATION" }, "Annotation mode is active. The toolbar icon now shows ON.");
});

stopButton?.addEventListener("click", () => {
  void sendToBackground({ type: "STOP_CURRENT_TAB_ANNOTATION" }, "Annotation mode stopped.");
});

async function sendToBackground(message: ExtensionMessage, successText: string): Promise<void> {
  setStatus("Connecting to the current tab...");

  try {
    const response = await chrome.runtime.sendMessage<ExtensionMessage, ExtensionResponse>(message);

    if (response?.error) {
      throw new Error(response.error);
    }

    setStatus(successText);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to reach this page.";
    setStatus(`${message} Try a normal https page.`);
  }
}

function setStatus(message: string): void {
  if (statusText) {
    statusText.textContent = message;
  }
}
