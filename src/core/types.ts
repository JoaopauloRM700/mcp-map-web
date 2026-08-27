import type { ExplorationGraph } from "./exploration-graph.js";

export interface MapperOptions {
  url: string;
  maxInteractions?: number;
  depth?: number;
  screenshots?: boolean;
  captureInputValues?: boolean;
  headless?: boolean;
  timeoutMs?: number;
  outputPath?: string;
  artifactDir?: string;
  viewport?: {
    width: number;
    height: number;
  };
}

export type MappingSource = "playwright" | "browser-extension-observer" | "chromium-cdp";

export interface WatchOptions extends MapperOptions {
  durationMs?: number;
  pollIntervalMs?: number;
  externalNavigationPolicy?: ExternalNavigationPolicy;
  logPath?: string;
  pageMapDir?: string;
  writePageMaps?: boolean;
  onUpdate?: (update: WatchUpdate) => void | Promise<void>;
}

export interface NormalizedWatchOptions extends NormalizedMapperOptions {
  durationMs: number;
  pollIntervalMs: number;
  externalNavigationPolicy: ExternalNavigationPolicy;
  logPath?: string;
  pageMapDir?: string;
  writePageMaps: boolean;
}

export type ExternalNavigationPolicy = "ignore" | "follow" | "stop";

export interface WatchUpdate {
  kind: "initial" | "change" | "heartbeat" | "finished";
  result: MapResult;
  change?: StateChange;
  outputPath?: string;
  logLine?: string;
}

export interface NormalizedMapperOptions {
  url: string;
  maxInteractions: number;
  depth: number;
  screenshots: boolean;
  captureInputValues: boolean;
  headless: boolean;
  timeoutMs: number;
  artifactDir: string;
  viewport: {
    width: number;
    height: number;
  };
}

export interface ElementPosition {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ElementState {
  checked?: boolean;
  selected?: boolean;
  expanded?: boolean;
  pressed?: boolean;
  current?: string | boolean;
  disabled?: boolean;
  valueLength?: number;
  selectedText?: string;
}

export interface MappedElement {
  elementId: string;
  tag: string;
  text: string;
  role?: string;
  accessibleName?: string;
  ariaLabel?: string;
  id?: string;
  className?: string;
  type?: string;
  suggestedCssSelector?: string;
  suggestedPlaywrightSelector?: string;
  xpath?: string;
  position?: ElementPosition;
  visible: boolean;
  clickable: boolean;
  editable: boolean;
  enabled: boolean;
  state: ElementState;
  context?: string;
  attributes: Record<string, string>;
}

export interface PageState {
  source?: MappingSource;
  sessionId?: string;
  sequence?: number;
  stability?: StateStability;
  capturedAt: string;
  url: string;
  title: string;
  domHash: string;
  ariaSnapshot?: string;
  mutationCount: number;
  runtimeMutations?: RuntimeMutation[];
  runtimeInteractions?: RuntimeInteraction[];
  elements: MappedElement[];
  screenshotPath?: string;
}

export type StateStability = "stable" | "unstable" | "unknown";

export interface ActionCandidate {
  elementId: string;
  label: string;
  tag: string;
  role?: string;
  context?: string;
  selector: string;
  selectorType: "css" | "xpath";
  suggestedPlaywrightSelector?: string;
  reason: string;
  risk: "low" | "medium";
  depth: number;
}

export interface RuntimeMutation {
  index: number;
  timestamp: string;
  type: string;
  target: string;
  added: number;
  removed: number;
  attributeName?: string;
}

export interface RuntimeInteraction {
  sequence?: number;
  timestamp: string;
  type: string;
  target: string;
  details?: InteractionMetadata;
}

export type InteractionValueCapture = "captured" | "masked" | "omitted";

export interface InteractionCoordinates {
  clientX: number;
  clientY: number;
  pageX: number;
  pageY: number;
  screenX?: number;
  screenY?: number;
}

export interface InteractionModifiers {
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

export interface InteractionClickDetails {
  button?: "none" | "left" | "middle" | "right" | "back" | "forward";
  buttons?: number;
  clickCount?: number;
  eventDetail?: number;
  coordinates?: InteractionCoordinates;
  targetArea?: ElementPosition;
  modifiers?: InteractionModifiers;
}

export interface InteractionPointerDetails {
  pointerId?: number;
  pointerType?: string;
  pressure?: number;
  button?: InteractionClickDetails["button"];
  buttons?: number;
  coordinates?: InteractionCoordinates;
  modifiers?: InteractionModifiers;
}

export interface InteractionInputDetails {
  inputType?: string;
  data?: string;
  value?: string;
  valueLength: number;
  valueCapture: InteractionValueCapture;
  fieldType?: string;
  checked?: boolean;
  selectedText?: string;
}

export interface InteractionKeyboardDetails {
  key?: string;
  code?: string;
  repeat?: boolean;
  modifiers?: InteractionModifiers;
}

export interface InteractionTraceEntry {
  sequence?: number;
  timestamp: string;
  type: string;
  target: string;
  details?: InteractionMetadata;
}

export interface InteractionMetadata {
  url?: string;
  target?: string;
  tag?: string;
  role?: string;
  id?: string;
  type?: string;
  label?: string;
  context?: string;
  selector?: string;
  coordinates?: InteractionCoordinates;
  targetArea?: ElementPosition;
  click?: InteractionClickDetails;
  pointer?: InteractionPointerDetails;
  input?: InteractionInputDetails;
  keyboard?: InteractionKeyboardDetails;
  navigation?: {
    before?: string;
    after?: string;
    kind?: string;
  };
  eventSequence?: number;
  eventTrace?: InteractionTraceEntry[];
  [key: string]: unknown;
}

export interface StateChange {
  id: string;
  timestamp: string;
  trigger: string;
  beforeUrl: string;
  afterUrl: string;
  beforeTitle: string;
  afterTitle: string;
  beforeHash: string;
  afterHash: string;
  types: string[];
  summary: string;
  elementsAdded: number;
  elementsRemoved: number;
  mutationsObserved: number;
  screenshotPath?: string;
  error?: string;
}

export interface MapArtifacts {
  screenshots: string[];
}

export interface MapLog {
  timestamp: string;
  level: "info" | "warn" | "error";
  message: string;
  details?: unknown;
}

export interface MapResult {
  source?: MappingSource;
  sessionId?: string;
  url: string;
  analyzedAt: string;
  initialState: PageState;
  actionsAvailable: ActionCandidate[];
  stateChanges: StateChange[];
  currentState: PageState;
  testCandidates: ActionCandidate[];
  explorationGraph?: ExplorationGraph;
  artifacts: MapArtifacts;
  logs: MapLog[];
}
