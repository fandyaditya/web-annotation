import type { AnnotationPayload, DOMRectLike, PointLike, ViewportInfo } from "./types";

const OUTPUT_WIDTH = 1600;
const IMAGE_WIDTH = 1120;
const COMMENT_WIDTH = OUTPUT_WIDTH - IMAGE_WIDTH;
const EXPORT_PIXEL_RATIO = 1;
const CROP_PADDING = 80;
const COMMENT_PADDING = 32;
const MIN_CANVAS_HEIGHT = 680;
const FRAME_GAP = 18;
const GRID_COLUMNS = 3;
const VIEWPORT_THUMB_WIDTH = 360;
const ZOOM_FRAME_WIDTH = IMAGE_WIDTH - VIEWPORT_THUMB_WIDTH - FRAME_GAP; // 742
const HIGHLIGHT_COLOR = "rgba(59, 130, 246, 0.22)";
const HIGHLIGHT_BORDER = "#3b82f6";
const MARKER_COLOR = "#f97316";

export type ZoomLayout = {
  crop: DOMRectLike;
  outputRect: DOMRectLike;
  scale: number;
  imageWidth: number;
  imageHeight: number;
};

type SessionLayout = ZoomLayout & {
  annotationRects: DOMRectLike[];
  clickPoints: PointLike[];
};

export function calculateZoomLayout(rect: DOMRectLike, viewport: ViewportInfo, outputWidth = IMAGE_WIDTH): ZoomLayout {
  const layout = calculateSessionLayout(
    [
      {
        rect,
        clickPoint: {
          x: rect.x + rect.width / 2,
          y: rect.y + rect.height / 2,
        },
      },
    ],
    viewport,
    outputWidth,
  );

  return {
    crop: layout.crop,
    outputRect: layout.outputRect,
    scale: layout.scale,
    imageWidth: layout.imageWidth,
    imageHeight: layout.imageHeight,
  };
}

export function calculateSessionLayout(
  annotations: Array<Pick<AnnotationPayload, "rect" | "clickPoint">>,
  viewport: ViewportInfo,
  outputWidth = IMAGE_WIDTH,
): SessionLayout {
  const targets = annotations.length > 0 ? annotations.map((annotation) => getVisibleTargetRect(annotation, viewport)) : [];
  const union = getUnionRect(targets, viewport);
  const cropX = Math.max(0, union.x - CROP_PADDING);
  const cropY = Math.max(0, union.y - CROP_PADDING);
  const cropRight = Math.min(viewport.width, union.x + union.width + CROP_PADDING);
  const cropBottom = Math.min(viewport.height, union.y + union.height + CROP_PADDING);
  const cropWidth = Math.max(1, cropRight - cropX);
  const cropHeight = Math.max(1, cropBottom - cropY);
  const scale = outputWidth / cropWidth;
  const crop = { x: cropX, y: cropY, width: cropWidth, height: cropHeight };
  const annotationRects = targets.map((target) => mapRectToOutput(intersectRects(target, crop), crop, scale));
  const clickPoints = annotations.map((annotation) => mapPointToOutput(annotation.clickPoint, { crop, scale }));

  return {
    crop,
    outputRect: annotationRects[0] ?? { x: 0, y: 0, width: 1, height: 1 },
    annotationRects,
    clickPoints,
    scale,
    imageWidth: outputWidth,
    imageHeight: Math.round(cropHeight * scale),
  };
}

export async function renderAnnotationImage(
  screenshotDataUrl: string,
  annotationInput: AnnotationPayload | AnnotationPayload[],
  options: { showCommentRail?: boolean } = {},
): Promise<Blob> {
  const { showCommentRail = true } = options;
  const annotations = Array.isArray(annotationInput) ? annotationInput : [annotationInput];

  if (annotations.length === 0) {
    throw new Error("No annotations to render");
  }

  const images = await Promise.all(
    annotations.map((annotation) => loadImage(annotation.screenshotDataUrl ?? screenshotDataUrl)),
  );

  const rows = annotations.map((annotation, i) => {
    const thumbHeight = Math.round(VIEWPORT_THUMB_WIDTH * (annotation.viewport.height / annotation.viewport.width));
    const thumbScale = VIEWPORT_THUMB_WIDTH / annotation.viewport.width;
    const zoomLayout = calculateSessionLayout([annotation], annotation.viewport, ZOOM_FRAME_WIDTH);
    return { annotation, image: images[i], thumbHeight, thumbScale, zoomLayout, rowHeight: Math.max(thumbHeight, zoomLayout.imageHeight) };
  });

  const totalImageHeight = rows.reduce((h, row) => h + row.rowHeight, 0) + FRAME_GAP * Math.max(0, rows.length - 1);
  const commentHeight = showCommentRail ? calculateCommentHeight(annotations) : 0;
  const logicalHeight = Math.max(MIN_CANVAS_HEIGHT, totalImageHeight, commentHeight);
  const canvasWidth = showCommentRail ? OUTPUT_WIDTH : IMAGE_WIDTH;
  const canvas = document.createElement("canvas");
  canvas.width = canvasWidth * EXPORT_PIXEL_RATIO;
  canvas.height = logicalHeight * EXPORT_PIXEL_RATIO;

  const ctx = canvas.getContext("2d");

  if (!ctx) {
    throw new Error("Canvas context is unavailable");
  }

  ctx.scale(EXPORT_PIXEL_RATIO, EXPORT_PIXEL_RATIO);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#0b1220";
  ctx.fillRect(0, 0, canvasWidth, logicalHeight);

  let rowY = 0;

  for (const { annotation, image, thumbHeight, thumbScale, zoomLayout, rowHeight } of rows) {
    const dpr = annotation.viewport.devicePixelRatio || 1;

    // Full viewport thumbnail
    ctx.drawImage(
      image,
      0,
      0,
      annotation.viewport.width * dpr,
      annotation.viewport.height * dpr,
      0,
      rowY,
      VIEWPORT_THUMB_WIDTH,
      thumbHeight,
    );
    ctx.save();
    ctx.translate(0, rowY);
    drawSelection(
      ctx,
      {
        x: annotation.rect.x * thumbScale,
        y: annotation.rect.y * thumbScale,
        width: Math.max(1, annotation.rect.width * thumbScale),
        height: Math.max(1, annotation.rect.height * thumbScale),
      },
      VIEWPORT_THUMB_WIDTH,
      thumbHeight,
    );
    drawNumberMarker(ctx, { x: annotation.clickPoint.x * thumbScale, y: annotation.clickPoint.y * thumbScale }, annotation.index, VIEWPORT_THUMB_WIDTH, thumbHeight, 14);
    ctx.restore();
    drawFrameDivider(ctx, 0, rowY, VIEWPORT_THUMB_WIDTH, thumbHeight);

    // Zoomed crop
    const zoomX = VIEWPORT_THUMB_WIDTH + FRAME_GAP;
    ctx.drawImage(
      image,
      zoomLayout.crop.x * dpr,
      zoomLayout.crop.y * dpr,
      zoomLayout.crop.width * dpr,
      zoomLayout.crop.height * dpr,
      zoomX,
      rowY,
      zoomLayout.imageWidth,
      zoomLayout.imageHeight,
    );
    ctx.save();
    ctx.translate(zoomX, rowY);
    drawSelection(ctx, zoomLayout.annotationRects[0] ?? { x: 0, y: 0, width: 1, height: 1 }, zoomLayout.imageWidth, zoomLayout.imageHeight);
    drawNumberMarker(ctx, zoomLayout.clickPoints[0] ?? { x: 0, y: 0 }, annotation.index, zoomLayout.imageWidth, zoomLayout.imageHeight);
    ctx.restore();
    drawFrameDivider(ctx, zoomX, rowY, zoomLayout.imageWidth, zoomLayout.imageHeight);

    rowY += rowHeight + FRAME_GAP;
  }

  if (showCommentRail) {
    drawCommentRail(ctx, IMAGE_WIDTH, COMMENT_WIDTH, logicalHeight, annotations);
  }

  return canvasToBlob(canvas);
}

export function calculateFrameStackHeight(frameHeights: number[]): number {
  if (frameHeights.length === 0) {
    return 0;
  }

  return frameHeights.reduce((total, height) => total + height, 0) + FRAME_GAP * (frameHeights.length - 1);
}

export function calculateFrameGridHeight(frameHeights: number[], itemCount = frameHeights.length): number {
  if (frameHeights.length === 0) {
    return 0;
  }

  const columns = getGridColumnCount(itemCount);
  const rowHeights: number[] = [];

  frameHeights.forEach((height, index) => {
    const row = Math.floor(index / columns);
    rowHeights[row] = Math.max(rowHeights[row] ?? 0, height);
  });

  return rowHeights.reduce((total, height) => total + height, 0) + FRAME_GAP * Math.max(0, rowHeights.length - 1);
}

export function calculateFrameGridPositions(
  frameHeights: number[],
  itemCount = frameHeights.length,
): Array<PointLike & { width: number; height: number }> {
  const columns = getGridColumnCount(itemCount);
  const frameWidth = getGridFrameWidth(itemCount);
  const rowHeights: number[] = [];

  frameHeights.forEach((height, index) => {
    const row = Math.floor(index / columns);
    rowHeights[row] = Math.max(rowHeights[row] ?? 0, height);
  });

  return frameHeights.map((height, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const y = rowHeights.slice(0, row).reduce((total, rowHeight) => total + rowHeight + FRAME_GAP, 0);

    return {
      x: column * (frameWidth + FRAME_GAP),
      y,
      width: frameWidth,
      height,
    };
  });
}

function getGridFrameWidth(itemCount: number): number {
  const columns = getGridColumnCount(itemCount);

  return (IMAGE_WIDTH - FRAME_GAP * (columns - 1)) / columns;
}

function getGridColumnCount(itemCount: number): number {
  return Math.min(GRID_COLUMNS, Math.max(1, itemCount));
}

export function getOutputSelectionRect(layout: ZoomLayout, clickPoint: PointLike): DOMRectLike {
  const isOversized = layout.outputRect.width > layout.imageWidth * 0.72 || layout.outputRect.height > layout.imageHeight * 0.72;

  if (!isOversized) {
    return layout.outputRect;
  }

  const width = Math.min(420, Math.max(180, layout.imageWidth * 0.34));
  const height = Math.min(260, Math.max(120, layout.imageHeight * 0.3));

  return {
    x: clamp(clickPoint.x - width / 2, 16, layout.imageWidth - width - 16),
    y: clamp(clickPoint.y - height / 2, 16, layout.imageHeight - height - 16),
    width,
    height,
  };
}

export function mapPointToOutput(point: PointLike, layout: Pick<ZoomLayout, "crop" | "scale">): PointLike {
  return {
    x: (point.x - layout.crop.x) * layout.scale,
    y: (point.y - layout.crop.y) * layout.scale,
  };
}

function getVisibleTargetRect(annotation: Pick<AnnotationPayload, "rect" | "clickPoint">, viewport: ViewportInfo): DOMRectLike {
  const viewportRect = { x: 0, y: 0, width: viewport.width, height: viewport.height };
  const visibleRect = intersectRects(normalizeRect(annotation.rect), viewportRect);
  const isOversized = visibleRect.width > viewport.width * 0.72 || visibleRect.height > viewport.height * 0.72;

  if (!isOversized) {
    return visibleRect;
  }

  const width = Math.min(360, Math.max(160, viewport.width * 0.32));
  const height = Math.min(240, Math.max(120, viewport.height * 0.3));

  return {
    x: clamp(annotation.clickPoint.x - width / 2, 0, viewport.width - width),
    y: clamp(annotation.clickPoint.y - height / 2, 0, viewport.height - height),
    width,
    height,
  };
}

function getUnionRect(rects: DOMRectLike[], viewport: ViewportInfo): DOMRectLike {
  if (rects.length === 0) {
    return { x: 0, y: 0, width: viewport.width, height: viewport.height };
  }

  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));

  return {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  };
}

function mapRectToOutput(rect: DOMRectLike, crop: DOMRectLike, scale: number): DOMRectLike {
  return {
    x: (rect.x - crop.x) * scale,
    y: (rect.y - crop.y) * scale,
    width: rect.width * scale,
    height: rect.height * scale,
  };
}

function normalizeRect(rect: DOMRectLike): DOMRectLike {
  return {
    ...rect,
    width: Math.max(1, rect.width),
    height: Math.max(1, rect.height),
  };
}

function intersectRects(rect: DOMRectLike, bounds: DOMRectLike): DOMRectLike {
  const x = Math.max(rect.x, bounds.x);
  const y = Math.max(rect.y, bounds.y);
  const right = Math.min(rect.x + rect.width, bounds.x + bounds.width);
  const bottom = Math.min(rect.y + rect.height, bounds.y + bounds.height);

  return {
    x,
    y,
    width: Math.max(1, right - x),
    height: Math.max(1, bottom - y),
  };
}

function drawSelection(ctx: CanvasRenderingContext2D, rect: DOMRectLike, imageWidth: number, imageHeight: number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, imageWidth, imageHeight);
  ctx.clip();
  ctx.fillStyle = HIGHLIGHT_COLOR;
  ctx.strokeStyle = HIGHLIGHT_BORDER;
  ctx.lineWidth = 4;
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
  ctx.restore();
}

function drawFrameDivider(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number): void {
  ctx.save();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.18)";
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, width - 2, height - 2);
  ctx.restore();
}

function drawNumberMarker(
  ctx: CanvasRenderingContext2D,
  point: PointLike,
  index: number,
  imageWidth: number,
  imageHeight: number,
  radius = 24,
): void {
  const x = clamp(point.x, radius + 6, imageWidth - radius - 6);
  const y = clamp(point.y, radius + 6, imageHeight - radius - 6);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, imageWidth, imageHeight);
  ctx.clip();
  ctx.fillStyle = MARKER_COLOR;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = Math.round(radius * 0.2);
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.font = `900 ${radius}px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(index), x, y + 1);
  ctx.restore();
}

function drawCommentRail(
  ctx: CanvasRenderingContext2D,
  left: number,
  width: number,
  height: number,
  annotations: AnnotationPayload[],
): void {
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(left, 0, width, height);
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(left + 1, 0);
  ctx.lineTo(left + 1, height);
  ctx.stroke();

  ctx.fillStyle = "#64748b";
  ctx.font = "800 18px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillText("COMMENTS", left + COMMENT_PADDING, 42);

  let y = 82;

  annotations.forEach((annotation) => {
    y = drawCommentItem(ctx, left + COMMENT_PADDING, y, width - COMMENT_PADDING * 2, annotation);
  });

  ctx.restore();
}

function drawCommentItem(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  annotation: AnnotationPayload,
): number {
  const commentLines = wrapText(annotation.comment, 34);
  const textLines = wrapText(truncateText(annotation.text, 50), 28).slice(0, 2);
  const selectorLines = wrapText(annotation.hierarchy, 32).slice(0, 2);
  const itemHeight = 104 + commentLines.length * 28 + textLines.length * 20 + selectorLines.length * 18;

  roundRect(ctx, x, y, width, itemHeight, 22);
  ctx.fillStyle = "#f8fafc";
  ctx.fill();
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = MARKER_COLOR;
  ctx.beginPath();
  ctx.arc(x + 28, y + 30, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = "900 18px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(annotation.index), x + 28, y + 31);
  ctx.textAlign = "start";
  ctx.textBaseline = "alphabetic";

  ctx.fillStyle = "#0f172a";
  ctx.font = "700 22px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  commentLines.forEach((line, lineIndex) => {
    ctx.fillText(line, x + 58, y + 34 + lineIndex * 28);
  });

  ctx.fillStyle = "#64748b";
  ctx.font = "500 15px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillText("Selected text", x + 58, y + 52 + commentLines.length * 28);
  ctx.fillStyle = "#475569";
  ctx.font = "500 16px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  textLines.forEach((line, lineIndex) => {
    ctx.fillText(line, x + 58, y + 74 + commentLines.length * 28 + lineIndex * 20);
  });

  const selectorTop = y + 84 + commentLines.length * 28 + textLines.length * 20;
  ctx.fillStyle = "#64748b";
  ctx.font = "700 13px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  ctx.fillText(annotation.colorHex, x + 58, selectorTop);
  ctx.fillStyle = "#64748b";
  ctx.font = "600 13px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
  selectorLines.forEach((line, lineIndex) => {
    ctx.fillText(line, x + 58, selectorTop + 20 + lineIndex * 18);
  });

  return y + itemHeight + 18;
}

function calculateCommentHeight(annotations: AnnotationPayload[]): number {
  return (
    92 +
    annotations.reduce((total, annotation) => {
      const commentLines = wrapText(annotation.comment, 34).length;
      const textLines = wrapText(truncateText(annotation.text, 50), 28).slice(0, 2).length;
      const selectorLines = wrapText(annotation.hierarchy, 32).slice(0, 2).length;
      return total + 104 + commentLines * 28 + textLines * 20 + selectorLines * 18 + 18;
    }, 0)
  );
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);

  if (words.length === 0) {
    return ["No comment provided."];
  }

  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const next = current ? `${current} ${word}` : word;

    if (next.length > maxChars && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }

  if (current) {
    lines.push(current);
  }

  return lines;
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) {
    return min;
  }

  return Math.min(Math.max(value, min), max);
}

function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, Math.max(0, maxLength - 3))}...`;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Failed to load screenshot"));
    image.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("Failed to create annotation image"));
      }
    }, "image/png");
  });
}
