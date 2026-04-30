export function rgbToHex(color: string): string {
  const oklabHex = oklabToHex(color);

  if (oklabHex) {
    return oklabHex;
  }

  const rgbaMatch = color.match(/rgba?\(([^)]+)\)/i);

  if (!rgbaMatch) {
    return color || "transparent";
  }

  const [componentPart, alphaPart] = rgbaMatch[1].split("/");
  const parts = componentPart
    .trim()
    .split(/\s*,\s*|\s+/)
    .map((part) => parseRgbComponent(part))
    .filter((part) => Number.isFinite(part));
  const alpha = alphaPart ? Number.parseFloat(alphaPart.trim()) : (parts[3] ?? 1);

  if (alpha <= 0) {
    return "transparent";
  }

  return parts
    .slice(0, 3)
    .map((part) => Math.max(0, Math.min(255, Math.round(part))).toString(16).padStart(2, "0"))
    .join("")
    .replace(/^/, "#");
}

function oklabToHex(color: string): string | null {
  const match = color.match(/oklab\(([^)]+)\)/i);

  if (!match) {
    return null;
  }

  const [componentPart, alphaPart] = match[1].split("/");
  const parts = componentPart
    .trim()
    .split(/\s+/)
    .map((part, index) => parseOklabComponent(part, index === 0));
  const alpha = alphaPart ? Number.parseFloat(alphaPart.trim()) : 1;

  if (parts.length < 3 || parts.some((part) => !Number.isFinite(part)) || alpha <= 0) {
    return alpha <= 0 ? "transparent" : null;
  }

  const [lightness, a, b] = parts;
  const long = lightness + 0.3963377774 * a + 0.2158037573 * b;
  const medium = lightness - 0.1055613458 * a - 0.0638541728 * b;
  const short = lightness - 0.0894841775 * a - 1.291485548 * b;
  const longCubed = long ** 3;
  const mediumCubed = medium ** 3;
  const shortCubed = short ** 3;
  const red = 4.0767416621 * longCubed - 3.3077115913 * mediumCubed + 0.2309699292 * shortCubed;
  const green = -1.2684380046 * longCubed + 2.6097574011 * mediumCubed - 0.3413193965 * shortCubed;
  const blue = -0.0041960863 * longCubed - 0.7034186147 * mediumCubed + 1.707614701 * shortCubed;

  return toHex([linearSrgbToByte(red), linearSrgbToByte(green), linearSrgbToByte(blue)]);
}

function parseRgbComponent(value: string): number {
  const trimmed = value.trim();

  if (trimmed.endsWith("%")) {
    return (Number.parseFloat(trimmed) / 100) * 255;
  }

  return Number.parseFloat(trimmed);
}

function parseOklabComponent(value: string, isLightness: boolean): number {
  const trimmed = value.trim();

  if (trimmed.endsWith("%")) {
    return Number.parseFloat(trimmed) / (isLightness ? 100 : 250);
  }

  return Number.parseFloat(trimmed);
}

function linearSrgbToByte(value: number): number {
  const srgb = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;

  return Math.round(Math.max(0, Math.min(1, srgb)) * 255);
}

function toHex(parts: number[]): string {
  return parts.map((part) => Math.max(0, Math.min(255, Math.round(part))).toString(16).padStart(2, "0")).join("").replace(/^/, "#");
}

export function getReadableElementColor(element: Element): string {
  let current: Element | null = element;

  while (current) {
    const background = rgbToHex(window.getComputedStyle(current).backgroundColor);

    if (background !== "transparent") {
      return background;
    }

    current = current.parentElement;
  }

  return rgbToHex(window.getComputedStyle(element).color);
}
