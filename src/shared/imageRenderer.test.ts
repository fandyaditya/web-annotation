import { describe, expect, it } from "vitest";
import {
  calculateFrameStackHeight,
  calculateFrameGridHeight,
  calculateFrameGridPositions,
  calculateSessionLayout,
  calculateZoomLayout,
  getOutputSelectionRect,
  mapPointToOutput,
} from "./imageRenderer";

describe("calculateZoomLayout", () => {
  it("pads and scales a selected rect", () => {
    const layout = calculateZoomLayout(
      { x: 200, y: 120, width: 300, height: 160 },
      { width: 1440, height: 900, devicePixelRatio: 2 },
    );

    expect(layout.crop).toEqual({ x: 120, y: 40, width: 460, height: 320 });
    expect(layout.imageWidth).toBe(1120);
    expect(layout.imageHeight).toBe(779);
    expect(Math.round(layout.outputRect.x)).toBe(195);
    expect(Math.round(layout.outputRect.y)).toBe(195);
  });

  it("keeps crop inside viewport bounds", () => {
    const layout = calculateZoomLayout(
      { x: 20, y: 12, width: 80, height: 70 },
      { width: 320, height: 240, devicePixelRatio: 1 },
    );

    expect(layout.crop.x).toBe(0);
    expect(layout.crop.y).toBe(0);
    expect(layout.crop.width).toBe(180);
    expect(layout.crop.height).toBe(162);
  });

  it("maps click points into the zoomed output", () => {
    const layout = calculateZoomLayout(
      { x: 200, y: 120, width: 300, height: 160 },
      { width: 1440, height: 900, devicePixelRatio: 2 },
    );

    const point = mapPointToOutput({ x: 350, y: 200 }, layout);

    expect(Math.round(point.x)).toBe(560);
    expect(Math.round(point.y)).toBe(390);
  });

  it("uses a local area for oversized selected elements", () => {
    const layout = calculateZoomLayout(
      { x: 40, y: 120, width: 900, height: 1200 },
      { width: 1000, height: 640, devicePixelRatio: 1 },
    );

    expect(layout.crop).toEqual({ x: 250, y: 368, width: 480, height: 272 });
    expect(Math.round(layout.outputRect.width)).toBe(747);
    expect(Math.round(layout.outputRect.height)).toBe(448);
    expect(layout.outputRect.y + layout.outputRect.height).toBeLessThanOrEqual(layout.imageHeight);
  });

  it("uses a bounded click area for oversized selected elements", () => {
    const layout = {
      crop: { x: 0, y: 0, width: 1000, height: 640 },
      outputRect: { x: 20, y: 30, width: 980, height: 610 },
      scale: 1.12,
      imageWidth: 1120,
      imageHeight: 717,
    };

    const selection = getOutputSelectionRect(layout, { x: 900, y: 520 });

    expect(selection.width).toBeLessThan(layout.outputRect.width);
    expect(selection.height).toBeLessThan(layout.outputRect.height);
    expect(selection.x + selection.width).toBeLessThan(layout.imageWidth);
    expect(selection.y + selection.height).toBeLessThan(layout.imageHeight);
  });

  it("lays out multiple annotations together", () => {
    const layout = calculateSessionLayout(
      [
        {
          rect: { x: 100, y: 90, width: 120, height: 80 },
          clickPoint: { x: 150, y: 120 },
        },
        {
          rect: { x: 620, y: 440, width: 150, height: 90 },
          clickPoint: { x: 680, y: 470 },
        },
      ],
      { width: 1000, height: 700, devicePixelRatio: 1 },
    );

    expect(layout.annotationRects).toHaveLength(2);
    expect(layout.clickPoints).toHaveLength(2);
    expect(layout.crop.x).toBe(20);
    expect(layout.crop.y).toBe(10);
    expect(layout.crop.width).toBe(830);
    expect(layout.crop.height).toBe(600);
  });

  it("stacks separate viewport frames with gaps", () => {
    expect(calculateFrameStackHeight([300, 420, 180])).toBe(936);
  });

  it("lays out up to nine frames in a 3-column grid", () => {
    const heights = [100, 120, 90, 130, 80, 110, 70, 140, 60];
    const positions = calculateFrameGridPositions(heights, 9);

    expect(positions).toHaveLength(9);
    expect(positions[0].x).toBe(0);
    expect(Math.round(positions[1].x)).toBe(379);
    expect(Math.round(positions[2].x)).toBe(759);
    expect(positions[3].x).toBe(0);
    expect(positions[3].y).toBe(138);
    expect(calculateFrameGridHeight(heights, 9)).toBe(426);
  });
});
