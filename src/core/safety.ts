import type { ActionCandidate, MappedElement, PageState } from "./types.js";

const DEFAULT_BLOCKED_TERMS = [
  "delete",
  "remove",
  "destroy",
  "drop",
  "erase",
  "purge",
  "buy",
  "purchase",
  "checkout",
  "pay",
  "payment",
  "subscribe",
  "order",
  "confirm",
  "finalize",
  "submit",
  "send",
  "logout",
  "sign out",
  "cancel account",
  "excluir",
  "apagar",
  "remover",
  "deletar",
  "comprar",
  "pagar",
  "pagamento",
  "pedido",
  "finalizar",
  "confirmar",
  "enviar",
  "sair",
  "encerrar"
];

const SAFE_SUBMIT_TERMS = ["search", "find", "filter", "buscar", "pesquisar", "filtrar"];

export function normalizeForSafety(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export function isDangerousAction(element: MappedElement, blockedTerms = DEFAULT_BLOCKED_TERMS): boolean {
  const label = normalizeForSafety(
    [
      element.text,
      element.accessibleName,
      element.ariaLabel,
      element.type,
      element.attributes.href,
      element.suggestedCssSelector,
      element.suggestedPlaywrightSelector
    ]
      .filter(Boolean)
      .join(" ")
  );

  const safeSubmit = SAFE_SUBMIT_TERMS.some((term) => label.includes(term));
  if ((element.type ?? "").toLowerCase() === "submit" && !safeSubmit) return true;

  return blockedTerms.some((term) => {
    const normalizedTerm = normalizeForSafety(term);
    if (safeSubmit && normalizedTerm === "submit") return false;
    return label.includes(normalizedTerm);
  });
}

export function isExternalLink(element: MappedElement, baseUrl: string): boolean {
  const href = element.attributes.href;
  if (!href) return false;
  if (/^(mailto:|tel:|javascript:)/i.test(href)) return true;
  try {
    return new URL(href, baseUrl).origin !== new URL(baseUrl).origin;
  } catch {
    return true;
  }
}

export function toActionCandidate(element: MappedElement, state: PageState, depth: number): ActionCandidate | undefined {
  if (!element.visible || !element.enabled || !element.clickable || element.editable) return undefined;
  if (!element.suggestedCssSelector && !element.xpath) return undefined;
  if (isDangerousAction(element)) return undefined;
  if (element.tag === "a" && isExternalLink(element, state.url)) return undefined;

  const label = element.accessibleName || element.text || element.ariaLabel || element.suggestedPlaywrightSelector || element.tag;
  const selector = element.suggestedCssSelector ?? element.xpath!;
  const selectorType = element.suggestedCssSelector ? "css" : "xpath";
  const role = element.role ?? element.tag;

  let reason = "visible clickable element";
  if (role === "tab") reason = "tab control can reveal alternate content";
  if (element.state.expanded === false) reason = "collapsed control can reveal hidden content";
  if (element.context === "menu") reason = "menu control can reveal navigation state";
  if (element.tag === "summary") reason = "details summary can reveal additional content";

  return {
    elementId: element.elementId,
    label,
    tag: element.tag,
    role: element.role,
    context: element.context,
    selector,
    selectorType,
    suggestedPlaywrightSelector: element.suggestedPlaywrightSelector,
    reason,
    risk: element.tag === "a" ? "medium" : "low",
    depth
  };
}

export function buildActionCandidates(state: PageState, depth = 0): ActionCandidate[] {
  return state.elements
    .map((element) => toActionCandidate(element, state, depth))
    .filter((candidate): candidate is ActionCandidate => Boolean(candidate))
    .sort((left, right) => scoreAction(right) - scoreAction(left));
}

function scoreAction(action: ActionCandidate): number {
  let score = 0;
  if (action.role === "tab") score += 40;
  if (action.context === "menu") score += 25;
  if (action.role === "button") score += 20;
  if (action.reason.includes("collapsed")) score += 20;
  if (action.tag === "summary") score += 15;
  if (action.risk === "medium") score -= 10;
  return score;
}
