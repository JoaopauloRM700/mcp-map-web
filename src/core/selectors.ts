import type { MappedElement } from "./types.js";

const TEST_ID_ATTRIBUTES = ["data-testid", "data-test", "data-qa"];

export function escapeCssIdentifier(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

export function quote(value: string): string {
  return JSON.stringify(value);
}

export function isLikelyStableId(value?: string): boolean {
  if (!value) return false;
  if (value.length > 80) return false;
  if (/^[0-9]+$/.test(value)) return false;
  if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i.test(value)) return false;
  if (/[a-f0-9]{16,}/i.test(value)) return false;
  return true;
}

export function buildElementId(element: Omit<MappedElement, "elementId" | "suggestedPlaywrightSelector">, index: number): string {
  const base = [
    element.tag,
    element.role ?? "",
    element.accessibleName ?? element.text ?? "",
    element.suggestedCssSelector ?? element.xpath ?? "",
    index.toString()
  ].join("|");

  return `el_${hashString(base).slice(0, 10)}`;
}

export function buildPlaywrightSelector(element: MappedElement): string | undefined {
  for (const attribute of TEST_ID_ATTRIBUTES) {
    const value = element.attributes[attribute];
    if (value) return `getByTestId(${quote(value)})`;
  }

  if (element.role && element.accessibleName) {
    return `getByRole(${quote(element.role)}, { name: ${quote(element.accessibleName)} })`;
  }

  if (element.editable && element.accessibleName) {
    return `getByLabel(${quote(element.accessibleName)})`;
  }

  const placeholder = element.attributes.placeholder;
  if (placeholder) {
    return `getByPlaceholder(${quote(placeholder)})`;
  }

  if (element.text && element.text.length <= 80) {
    return `getByText(${quote(element.text)}, { exact: true })`;
  }

  if (isLikelyStableId(element.id)) {
    return `locator("#${escapeCssIdentifier(element.id!)}")`;
  }

  if (element.suggestedCssSelector) {
    return `locator(${quote(element.suggestedCssSelector)})`;
  }

  if (element.xpath) {
    return `locator(${quote(`xpath=${element.xpath}`)})`;
  }

  return undefined;
}

export function hashString(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
