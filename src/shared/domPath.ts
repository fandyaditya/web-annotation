export function getDomPath(element: Element): string {
  const segments: string[] = [];
  let current: Element | null = element;

  while (current && current.nodeType === Node.ELEMENT_NODE && segments.length < 6) {
    const tag = current.tagName.toLowerCase();
    const id = current.id ? `#${current.id}` : "";
    const classes = Array.from(current.classList)
      .slice(0, 2)
      .map((className) => `.${className}`)
      .join("");

    segments.unshift(`${tag}${id}${classes}`);
    current = current.parentElement;
  }

  return segments.join(" > ");
}
