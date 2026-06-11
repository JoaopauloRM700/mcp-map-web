import fs from "node:fs/promises";
import type { MapResult, MappedElement } from "../core/types.js";

export interface MappingComparison {
  comparedAt: string;
  inputs: {
    playwright?: string;
    extension?: string;
  };
  sources: {
    left?: string;
    right?: string;
  };
  summary: {
    leftElements: number;
    rightElements: number;
    commonElements: number;
    onlyLeft: number;
    onlyRight: number;
    leftStateChanges: number;
    rightStateChanges: number;
    leftActionCandidates: number;
    rightActionCandidates: number;
  };
  onlyLeft: ElementComparisonItem[];
  onlyRight: ElementComparisonItem[];
  common: ElementComparisonItem[];
}

export interface ElementComparisonItem {
  signature: string;
  tag: string;
  role?: string;
  label: string;
  context?: string;
  selector?: string;
}

export async function compareMappingFiles(input: { playwrightPath?: string; extensionPath?: string }): Promise<MappingComparison> {
  if (!input.playwrightPath && !input.extensionPath) {
    throw new Error("At least one mapping path is required.");
  }

  const left = input.playwrightPath ? await readMapResult(input.playwrightPath) : undefined;
  const right = input.extensionPath ? await readMapResult(input.extensionPath) : undefined;
  return compareMappingResults(left, right, {
    playwright: input.playwrightPath,
    extension: input.extensionPath
  });
}

export function compareMappingResults(
  left: MapResult | undefined,
  right: MapResult | undefined,
  inputs: MappingComparison["inputs"] = {}
): MappingComparison {
  const leftElements = left?.currentState.elements ?? [];
  const rightElements = right?.currentState.elements ?? [];
  const leftMap = indexBySignature(leftElements);
  const rightMap = indexBySignature(rightElements);
  const leftKeys = new Set(leftMap.keys());
  const rightKeys = new Set(rightMap.keys());

  const commonKeys = [...leftKeys].filter((key) => rightKeys.has(key));
  const onlyLeftKeys = [...leftKeys].filter((key) => !rightKeys.has(key));
  const onlyRightKeys = [...rightKeys].filter((key) => !leftKeys.has(key));

  return {
    comparedAt: new Date().toISOString(),
    inputs,
    sources: {
      left: left?.source,
      right: right?.source
    },
    summary: {
      leftElements: leftElements.length,
      rightElements: rightElements.length,
      commonElements: commonKeys.length,
      onlyLeft: onlyLeftKeys.length,
      onlyRight: onlyRightKeys.length,
      leftStateChanges: left?.stateChanges.length ?? 0,
      rightStateChanges: right?.stateChanges.length ?? 0,
      leftActionCandidates: left?.actionsAvailable.length ?? 0,
      rightActionCandidates: right?.actionsAvailable.length ?? 0
    },
    onlyLeft: onlyLeftKeys.map((key) => toComparisonItem(key, leftMap.get(key)!)),
    onlyRight: onlyRightKeys.map((key) => toComparisonItem(key, rightMap.get(key)!)),
    common: commonKeys.map((key) => toComparisonItem(key, leftMap.get(key)!))
  };
}

async function readMapResult(filePath: string): Promise<MapResult> {
  return JSON.parse(await fs.readFile(filePath, "utf8")) as MapResult;
}

function indexBySignature(elements: MappedElement[]): Map<string, MappedElement> {
  const result = new Map<string, MappedElement>();
  for (const element of elements) {
    const signature = elementSignature(element);
    if (!result.has(signature)) {
      result.set(signature, element);
    }
  }
  return result;
}

function elementSignature(element: MappedElement): string {
  return [
    element.tag,
    element.role ?? "",
    normalizeLabel(element.accessibleName || element.ariaLabel || element.text),
    element.context ?? "",
    element.type ?? ""
  ].join("|");
}

function normalizeLabel(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 120);
}

function toComparisonItem(signature: string, element: MappedElement): ElementComparisonItem {
  return {
    signature,
    tag: element.tag,
    role: element.role,
    label: element.accessibleName || element.ariaLabel || element.text || element.tag,
    context: element.context,
    selector: element.suggestedCssSelector ?? element.xpath
  };
}
