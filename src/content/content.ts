import { getReadableElementColor } from "../shared/color";
import { getDomPath } from "../shared/domPath";
import { renderAnnotationImage } from "../shared/imageRenderer";
import type { AnnotationPayload, CaptureScreenshotResponse, ExtensionMessage, PointLike } from "../shared/types";

const UI_ATTRIBUTE = "data-web-annotation-ui";
const ACTIVE_CLASS = "web-annotation-active";
const MAX_ANNOTATIONS = 9;

type InspectInfo = {
  element: HTMLDivElement;
  text: string;
  colorHex: string;
  hierarchy: string;
};

class AnnotationController {
  private active = false;
  private selected: InspectInfo | null = null;
  private root = document.createElement("div");
  private style = document.createElement("style");
  private highlight = document.createElement("div");
  private completedMarkerLayer = document.createElement("div");
  private clickMarker = document.createElement("div");
  private tooltip = document.createElement("div");
  private bubble: HTMLFormElement | null = null;
  private toast = document.createElement("div");
  private annotations: AnnotationPayload[] = [];
  private panel = document.createElement("div");
  private panelCount = document.createElement("span");
  private panelCopyImageBtn = document.createElement("button");
  private panelCopyBothBtn = document.createElement("button");
  private panelCopyPromptBtn = document.createElement("button");
  private statusIndicator = document.createElement("div");

  constructor() {
    this.root.setAttribute(UI_ATTRIBUTE, "root");
    this.root.className = "web-annotation-root";
    this.highlight.className = "web-annotation-highlight";
    this.completedMarkerLayer.className = "web-annotation-completed-marker-layer";
    this.clickMarker.className = "web-annotation-click-marker";
    this.tooltip.className = "web-annotation-tooltip";
    this.toast.className = "web-annotation-toast";

    this.panel.className = "web-annotation-panel";
    this.panel.setAttribute(UI_ATTRIBUTE, "panel");
    this.panelCount.className = "web-annotation-panel-count";
    this.panelCopyImageBtn.className = "web-annotation-panel-btn";
    this.panelCopyImageBtn.type = "button";
    this.panelCopyImageBtn.textContent = "Copy image";
    this.panelCopyBothBtn.className = "web-annotation-panel-btn";
    this.panelCopyBothBtn.type = "button";
    this.panelCopyBothBtn.textContent = "Copy both";
    this.panelCopyPromptBtn.className = "web-annotation-panel-btn";
    this.panelCopyPromptBtn.type = "button";
    this.panelCopyPromptBtn.textContent = "Copy prompt";
    this.panel.append(this.panelCount, this.panelCopyImageBtn, this.panelCopyBothBtn, this.panelCopyPromptBtn);
    this.panel.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLButtonElement) || target.disabled) return;
      if (target === this.panelCopyImageBtn) void this.handlePanelCopyImage();
      if (target === this.panelCopyBothBtn) void this.handlePanelCopyBoth();
      if (target === this.panelCopyPromptBtn) void this.handlePanelCopyPrompt();
    });

    this.statusIndicator.className = "web-annotation-status";
    this.statusIndicator.setAttribute(UI_ATTRIBUTE, "status");
    this.statusIndicator.textContent = "Annotating — click a div · Esc to stop";

    this.style.textContent = this.getCss();
    this.root.append(this.highlight, this.completedMarkerLayer, this.clickMarker, this.tooltip, this.toast, this.panel, this.statusIndicator);

    chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
      if (message.type === "START_ANNOTATION") {
        this.start();
        sendResponse({ ok: true });
        return false;
      }

      if (message.type === "STOP_ANNOTATION") {
        this.stop(false);
        sendResponse({ ok: true });
        return false;
      }

      return false;
    });
  }

  start(): void {
    if (this.active) {
      this.showToast("Annotation mode is already active.");
      return;
    }

    this.active = true;
    this.annotations = [];
    this.clearCompletedMarkers();
    this.updatePanel();
    this.ensureMounted();
    document.documentElement.classList.add(ACTIVE_CLASS);
    window.addEventListener("pointermove", this.handlePointerMove, true);
    window.addEventListener("click", this.handleClick, true);
    window.addEventListener("keydown", this.handleKeyDown, true);
    window.addEventListener("scroll", this.updateCompletedMarkerPositions, true);
    window.addEventListener("resize", this.updateCompletedMarkerPositions, true);
    this.showToast("Annotation mode active. Hover a div and click to comment.");
  }

  stop(notifyBackground = true): void {
    this.active = false;
    this.selected = null;
    this.annotations = [];
    this.clearCompletedMarkers();
    this.removeBubble();
    this.hideHoverUi();
    document.documentElement.classList.remove(ACTIVE_CLASS);
    window.removeEventListener("pointermove", this.handlePointerMove, true);
    window.removeEventListener("click", this.handleClick, true);
    window.removeEventListener("keydown", this.handleKeyDown, true);
    window.removeEventListener("scroll", this.updateCompletedMarkerPositions, true);
    window.removeEventListener("resize", this.updateCompletedMarkerPositions, true);
    this.root.remove();
    this.style.remove();

    if (notifyBackground) {
      chrome.runtime.sendMessage({ type: "ANNOTATION_MODE_CHANGED", active: false });
    }
  }

  private handlePointerMove = (event: PointerEvent): void => {
    if (!this.active || this.bubble || this.isOwnUi(event.target)) {
      return;
    }

    const info = this.inspectAtPoint(event.clientX, event.clientY);

    if (!info) {
      this.selected = null;
      this.hideHoverUi();
      return;
    }

    this.selected = info;
    this.updateHighlight(info.element);
    this.updateTooltip(event.clientX, event.clientY, info);
  };

  private handleClick = (event: MouseEvent): void => {
    if (!this.active || this.isOwnUi(event.target)) {
      return;
    }

    if (!this.selected) {
      return;
    }

    if (this.annotations.length >= MAX_ANNOTATIONS) {
      event.preventDefault();
      event.stopPropagation();
      this.showToast("Maximum 9 annotations per session. Stop and start again for a new session.");
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    this.openBubble(this.selected, { x: event.clientX, y: event.clientY });
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape") {
      return;
    }

    if (this.bubble) {
      this.removeBubble();
      return;
    }

    this.stop();
  };

  private inspectAtPoint(x: number, y: number): InspectInfo | null {
    const target = document.elementFromPoint(x, y);
    const element = target?.closest("div");

    if (!(element instanceof HTMLDivElement) || this.isOwnUi(element)) {
      return null;
    }

    const text = truncateText(
      (element.innerText || element.textContent || "")
        .replace(/\s+/g, " ")
        .trim(),
      50,
    );

    return {
      element,
      text: text || "No visible text",
      colorHex: getReadableElementColor(element),
      hierarchy: getDomPath(element),
    };
  }

  private updateHighlight(element: HTMLElement): void {
    const rect = element.getBoundingClientRect();
    this.highlight.style.display = "block";
    this.highlight.style.transform = `translate(${rect.x}px, ${rect.y}px)`;
    this.highlight.style.width = `${Math.max(1, rect.width)}px`;
    this.highlight.style.height = `${Math.max(1, rect.height)}px`;
  }

  private updateTooltip(x: number, y: number, info: InspectInfo): void {
    this.tooltip.style.display = "grid";
    this.tooltip.style.transform = `translate(${Math.min(x + 18, window.innerWidth - 340)}px, ${Math.min(y + 18, window.innerHeight - 170)}px)`;
    this.tooltip.innerHTML = `
      <strong>${escapeHtml(info.colorHex)}</strong>
      <span>${escapeHtml(info.text)}</span>
      <code>${escapeHtml(info.hierarchy)}</code>
    `;
  }

  private openBubble(info: InspectInfo, clickPoint: PointLike): void {
    this.removeBubble();
    const bubble = document.createElement("form");
    const x = Math.min(Math.max(16, clickPoint.x + 18), window.innerWidth - 282);
    const y = Math.min(Math.max(16, clickPoint.y + 18), window.innerHeight - 176);

    bubble.className = "web-annotation-bubble";
    bubble.setAttribute(UI_ATTRIBUTE, "bubble");
    bubble.style.transform = `translate(${x}px, ${y}px)`;
    bubble.innerHTML = `
      <label>
        <span>Comment</span>
        <textarea placeholder="What should change here?" rows="4" required></textarea>
      </label>
      <div class="web-annotation-bubble-actions">
        <button type="button" data-action="cancel">Cancel</button>
        <button type="submit">Done</button>
      </div>
    `;

    bubble.addEventListener("click", (event) => {
      const target = event.target;

      if (target instanceof HTMLElement && target.dataset.action === "cancel") {
        this.removeBubble();
      }
    });

    bubble.addEventListener("submit", (event) => {
      event.preventDefault();
      const textarea = bubble.querySelector("textarea");

      if (!(textarea instanceof HTMLTextAreaElement)) {
        return;
      }

      void this.completeAnnotation(info, clickPoint, textarea.value);
    });

    this.bubble = bubble;
    this.root.append(bubble);
    this.showClickMarker(clickPoint, this.annotations.length + 1);
    bubble.querySelector("textarea")?.focus();
  }

  private async completeAnnotation(info: InspectInfo, clickPoint: PointLike, comment: string): Promise<void> {
    const rect = info.element.getBoundingClientRect();
    const nextIndex = this.annotations.length + 1;
    const payload: AnnotationPayload = {
      rect: {
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
      },
      clickPoint,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio || 1,
      },
      index: nextIndex,
      text: info.text,
      colorHex: info.colorHex,
      hierarchy: info.hierarchy,
      comment,
    };

    try {
      this.setUiVisible(false);
      await nextFrame();
      await nextFrame();
      const screenshot = await this.captureScreenshot();
      const payloadWithScreenshot: AnnotationPayload = {
        ...payload,
        screenshotDataUrl: screenshot,
      };
      const nextAnnotations = [...this.annotations, payloadWithScreenshot];
      const blob = await renderAnnotationImage(screenshot, nextAnnotations);
      await copyBlobToClipboard(blob);
      this.annotations = nextAnnotations;
      this.updatePanel();
      this.setUiVisible(true);
      this.removeBubble();
      this.hideHoverUi();
      this.addCompletedMarker(payloadWithScreenshot);
      this.showToast(`Copied ${this.annotations.length} annotation${this.annotations.length === 1 ? "" : "s"} to clipboard.`);
    } catch (error) {
      this.setUiVisible(true);
      const message = error instanceof Error ? error.message : "Failed to copy annotation.";
      this.showToast(message);
    }
  }

  private updatePanel(): void {
    const count = this.annotations.length;
    this.panelCount.textContent = `${count}/${MAX_ANNOTATIONS}`;
    const hasAnnotations = count > 0;
    this.panelCopyImageBtn.disabled = !hasAnnotations;
    this.panelCopyBothBtn.disabled = !hasAnnotations;
    this.panelCopyPromptBtn.disabled = !hasAnnotations;
  }

  private async handlePanelCopyImage(): Promise<void> {
    await this.flashingCopy(this.panelCopyImageBtn, async () => {
      const fallbackUrl = this.annotations.find((a) => a.screenshotDataUrl)?.screenshotDataUrl ?? "";
      const blob = await renderAnnotationImage(fallbackUrl, this.annotations, { showCommentRail: false });
      await copyBlobToClipboard(blob);
    });
  }

  private async handlePanelCopyBoth(): Promise<void> {
    await this.flashingCopy(this.panelCopyBothBtn, async () => {
      const fallbackUrl = this.annotations.find((a) => a.screenshotDataUrl)?.screenshotDataUrl ?? "";
      const blob = await renderAnnotationImage(fallbackUrl, this.annotations);
      await copyBlobToClipboard(blob);
    });
  }

  private async handlePanelCopyPrompt(): Promise<void> {
    await this.flashingCopy(this.panelCopyPromptBtn, async () => {
      await navigator.clipboard.writeText(buildAnnotationPrompt(this.annotations));
    });
  }

  private async flashingCopy(button: HTMLButtonElement, action: () => Promise<void>): Promise<void> {
    const original = button.textContent;
    button.textContent = "Copying…";
    button.disabled = true;
    try {
      await action();
      button.textContent = "Copied!";
      window.setTimeout(() => {
        button.textContent = original;
        button.disabled = false;
      }, 1500);
    } catch (error) {
      button.textContent = original;
      button.disabled = false;
      this.showToast(error instanceof Error ? error.message : "Failed to copy.");
    }
  }

  private captureScreenshot(): Promise<string> {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: "CAPTURE_SCREENSHOT" }, (response: CaptureScreenshotResponse | undefined) => {
        const runtimeError = chrome.runtime.lastError;

        if (runtimeError) {
          reject(new Error(runtimeError.message));
          return;
        }

        if (!response?.dataUrl) {
          reject(new Error(response?.error || "Screenshot capture failed."));
          return;
        }

        resolve(response.dataUrl);
      });
    });
  }

  private ensureMounted(): void {
    if (!this.style.isConnected) {
      document.documentElement.append(this.style);
    }

    if (!this.root.isConnected) {
      document.documentElement.append(this.root);
    }
  }

  private removeBubble(): void {
    this.bubble?.remove();
    this.bubble = null;
    this.clickMarker.style.display = "none";
  }

  private hideHoverUi(): void {
    this.highlight.style.display = "none";
    this.tooltip.style.display = "none";
    this.clickMarker.style.display = "none";
  }

  private showClickMarker(point: PointLike, index: number): void {
    this.clickMarker.style.display = "block";
    this.clickMarker.style.transform = `translate(${point.x - 17}px, ${point.y - 17}px)`;
    this.clickMarker.textContent = String(index);
  }

  private addCompletedMarker(annotation: AnnotationPayload): void {
    const marker = document.createElement("div");
    marker.className = "web-annotation-completed-marker";
    marker.textContent = String(annotation.index);
    marker.dataset.pageX = String(annotation.clickPoint.x + window.scrollX);
    marker.dataset.pageY = String(annotation.clickPoint.y + window.scrollY);
    this.completedMarkerLayer.append(marker);
    this.updateCompletedMarkerPositions();
  }

  private updateCompletedMarkerPositions = (): void => {
    this.completedMarkerLayer.querySelectorAll<HTMLElement>(".web-annotation-completed-marker").forEach((marker) => {
      const pageX = Number(marker.dataset.pageX);
      const pageY = Number(marker.dataset.pageY);

      if (!Number.isFinite(pageX) || !Number.isFinite(pageY)) {
        return;
      }

      marker.style.transform = `translate(${pageX - window.scrollX - 14}px, ${pageY - window.scrollY - 14}px)`;
    });
  };

  private clearCompletedMarkers(): void {
    this.completedMarkerLayer.replaceChildren();
  }

  private setUiVisible(visible: boolean): void {
    this.root.style.visibility = visible ? "visible" : "hidden";
  }

  private isOwnUi(target: EventTarget | Element | null): boolean {
    return target instanceof Element && Boolean(target.closest(`[${UI_ATTRIBUTE}]`));
  }

  private showToast(message: string): void {
    this.toast.textContent = message;
    this.toast.classList.add("is-visible");
    window.setTimeout(() => this.toast.classList.remove("is-visible"), 2600);
  }

  private getCss(): string {
    return `
      html.${ACTIVE_CLASS}, html.${ACTIVE_CLASS} * {
        cursor: crosshair !important;
      }

      .web-annotation-root {
        all: initial;
        color-scheme: light;
        position: fixed;
        inset: 0;
        z-index: 2147483647;
        pointer-events: none;
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }

      .web-annotation-highlight {
        position: fixed;
        top: 0;
        left: 0;
        display: none;
        box-sizing: border-box;
        border: 2px solid #3b82f6;
        background: rgba(59, 130, 246, 0.20);
        box-shadow: 0 0 0 9999px rgba(15, 23, 42, 0.04);
        pointer-events: none;
      }

      .web-annotation-completed-marker-layer {
        position: fixed;
        inset: 0;
        pointer-events: none;
      }

      .web-annotation-completed-marker {
        position: fixed;
        top: 0;
        left: 0;
        width: 28px;
        height: 28px;
        border: 2px solid #ffffff;
        border-radius: 999px;
        background: #f97316;
        box-shadow: 0 10px 28px rgba(15, 23, 42, 0.24);
        color: #ffffff;
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: 14px;
        font-weight: 900;
        line-height: 24px;
        text-align: center;
      }

      .web-annotation-tooltip {
        position: fixed;
        top: 0;
        left: 0;
        display: none;
        width: 320px;
        gap: 8px;
        border: 1px solid rgba(37, 99, 235, 0.25);
        border-radius: 18px;
        background: rgba(255, 255, 255, 0.96);
        box-shadow: 0 18px 60px rgba(15, 23, 42, 0.18);
        color: #0f172a;
        padding: 14px 16px;
        pointer-events: none;
        backdrop-filter: blur(12px);
      }

      .web-annotation-click-marker {
        position: fixed;
        top: 0;
        left: 0;
        display: none;
        width: 34px;
        height: 34px;
        border: 3px solid #ffffff;
        border-radius: 999px;
        background: #f97316;
        box-sizing: border-box;
        color: #ffffff;
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: 17px;
        font-weight: 900;
        line-height: 28px;
        text-align: center;
        pointer-events: none;
      }

      .web-annotation-tooltip strong {
        color: #1d4ed8;
        font-size: 18px;
        line-height: 1;
      }

      .web-annotation-tooltip span {
        color: #334155;
        font-size: 13px;
        line-height: 1.35;
      }

      .web-annotation-tooltip code {
        overflow: hidden;
        color: #64748b;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
        font-size: 11px;
        line-height: 1.3;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .web-annotation-bubble {
        position: fixed;
        top: 0;
        left: 0;
        display: grid;
        width: 266px;
        gap: 10px;
        box-sizing: border-box;
        border: 1px solid rgba(37, 99, 235, 0.30);
        border-radius: 18px;
        background: #ffffff;
        box-shadow: 0 24px 80px rgba(15, 23, 42, 0.24);
        padding: 12px;
        pointer-events: auto;
      }

      .web-annotation-bubble label {
        display: grid;
        gap: 8px;
        color: #0f172a;
        font-family: inherit;
        font-size: 13px;
        font-weight: 800;
      }

      .web-annotation-bubble textarea {
        width: 100%;
        min-height: 72px;
        resize: vertical;
        box-sizing: border-box;
        border: 1px solid #cbd5e1;
        border-radius: 12px;
        color: #0f172a;
        font-family: inherit;
        font-size: 13px;
        font-weight: 500;
        line-height: 1.4;
        outline: none;
        padding: 10px;
      }

      .web-annotation-bubble textarea:focus {
        border-color: #2563eb;
        box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.14);
      }

      .web-annotation-bubble-actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
      }

      .web-annotation-bubble button {
        min-height: 38px;
        border: 0;
        border-radius: 999px;
        background: #e2e8f0;
        color: #0f172a;
        cursor: pointer;
        font-family: inherit;
        font-size: 13px;
        font-weight: 800;
        padding: 0 14px;
      }

      .web-annotation-bubble button[type="submit"] {
        background: #1d4ed8;
        color: #ffffff;
      }

      .web-annotation-toast {
        position: fixed;
        right: 20px;
        bottom: 20px;
        max-width: 360px;
        border-radius: 999px;
        background: #0f172a;
        color: #ffffff;
        font: 800 13px/1.2 Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        opacity: 0;
        padding: 13px 16px;
        pointer-events: none;
        transform: translateY(12px);
        transition: opacity 180ms ease, transform 180ms ease;
      }

      .web-annotation-toast.is-visible {
        opacity: 1;
        transform: translateY(0);
      }

      .web-annotation-panel {
        position: fixed;
        bottom: 20px;
        left: 20px;
        display: flex;
        align-items: center;
        gap: 8px;
        border-radius: 999px;
        background: rgba(15, 23, 42, 0.92);
        backdrop-filter: blur(12px);
        box-shadow: 0 8px 32px rgba(15, 23, 42, 0.28);
        padding: 5px 6px 5px 14px;
        pointer-events: auto;
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }

      .web-annotation-panel-count {
        color: rgba(255, 255, 255, 0.55);
        font-size: 12px;
        font-weight: 600;
        min-width: 4ch;
        white-space: nowrap;
      }

      .web-annotation-panel-btn {
        min-height: 30px;
        border: 0;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.14);
        color: #ffffff;
        cursor: pointer;
        font-family: inherit;
        font-size: 12px;
        font-weight: 700;
        padding: 0 12px;
        transition: background 140ms ease;
      }

      .web-annotation-panel-btn:not(:disabled):hover {
        background: rgba(255, 255, 255, 0.26);
      }

      .web-annotation-panel-btn:disabled {
        cursor: default;
        opacity: 0.3;
      }

      .web-annotation-status {
        position: fixed;
        top: 16px;
        left: 50%;
        transform: translateX(-50%);
        border-radius: 999px;
        background: rgba(29, 78, 216, 0.92);
        backdrop-filter: blur(12px);
        box-shadow: 0 4px 20px rgba(15, 23, 42, 0.24);
        color: #ffffff;
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: 12px;
        font-weight: 700;
        padding: 8px 16px;
        pointer-events: none;
        white-space: nowrap;
        animation: web-annotation-status-in 300ms ease both;
      }

      @keyframes web-annotation-status-in {
        from { opacity: 0; transform: translateX(-50%) translateY(-8px); }
        to   { opacity: 1; transform: translateX(-50%) translateY(0); }
      }
    `;
  }
}

async function copyBlobToClipboard(blob: Blob): Promise<void> {
  if (!("ClipboardItem" in window) || !navigator.clipboard?.write) {
    throw new Error("Image clipboard is not available in this browser.");
  }

  await navigator.clipboard.write([
    new ClipboardItem({
      "image/png": blob,
    }),
  ]);
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "'": "&#39;",
      '"': "&quot;",
    };

    return entities[character] ?? character;
  });
}

function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, Math.max(0, maxLength - 3))}...`;
}

function buildAnnotationPrompt(annotations: AnnotationPayload[]): string {
  const lines: string[] = [
    `I annotated this screenshot with ${annotations.length} note${annotations.length === 1 ? "" : "s"}. Please review:\n`,
  ];
  for (const annotation of annotations) {
    lines.push(`**${annotation.index} — "${annotation.comment}"**`);
    lines.push(`   Element: ${annotation.hierarchy}`);
    if (annotation.text && annotation.text !== "No visible text") {
      lines.push(`   Text: "${annotation.text}"`);
    }
    lines.push(`   Color: ${annotation.colorHex}`);
    lines.push("");
  }
  return lines.join("\n");
}

new AnnotationController();
