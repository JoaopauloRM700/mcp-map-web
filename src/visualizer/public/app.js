(() => {
  "use strict";

  const NODE_WIDTH = 184;
  const NODE_HEIGHT = 82;
  const COLUMN_GAP = 250;
  const ROW_GAP = 124;
  const TREE_NODE_WIDTH = 232;
  const TREE_NODE_HEIGHT = 104;
  const TREE_COLUMN_GAP = 310;
  const TREE_ROW_GAP = 142;
  const MIN_ZOOM = 0.35;
  const MAX_ZOOM = 6;
  const ZOOM_STEP = 0.25;
  const WHEEL_ZOOM_STEP = 0.12;
  const SVG_NS = "http://www.w3.org/2000/svg";

  const ui = {
    svg: document.getElementById("graph-svg"),
    transform: document.getElementById("graph-transform"),
    links: document.getElementById("links-layer"),
    nodes: document.getElementById("nodes-layer"),
    viewport: document.getElementById("graph-viewport"),
    empty: document.getElementById("graph-empty"),
    emptyTitle: document.getElementById("graph-empty-title"),
    emptyMessage: document.getElementById("graph-empty-message"),
    inspector: document.getElementById("inspector"),
    search: document.getElementById("search-input"),
    origin: document.getElementById("origin-filter"),
    viewMode: document.getElementById("view-mode"),
    outcome: document.getElementById("outcome-filter"),
    source: document.getElementById("source-value"),
    file: document.getElementById("file-value"),
    connection: document.getElementById("connection-status"),
    connectionDot: document.querySelector(".status-dot"),
    graphStatus: document.getElementById("graph-status"),
    graphHeadingTitle: document.getElementById("graph-heading-title"),
    lastUpdated: document.getElementById("last-updated"),
    zoomLevel: document.getElementById("zoom-level"),
    statStates: document.getElementById("stat-states"),
    statTransitions: document.getElementById("stat-transitions"),
    statElements: document.getElementById("stat-elements"),
    statInteractions: document.getElementById("stat-interactions"),
    fileInput: document.getElementById("file-input")
  };

  const viewState = {
    model: null,
    selectedStateId: null,
    selectedLinkId: null,
    selectedDecisionId: null,
    selectedBacktrackId: null,
    viewMode: "graph",
    transform: { x: 0, y: 0, scale: 1 },
    layout: null,
    fingerprint: "",
    dragging: null,
    polling: false
  };

  init();

  function init() {
    ui.search.addEventListener("input", render);
    ui.origin.addEventListener("change", render);
    ui.viewMode.addEventListener("change", () => {
      viewState.viewMode = ui.viewMode.value;
      viewState.selectedLinkId = null;
      viewState.selectedDecisionId = null;
      viewState.selectedBacktrackId = null;
      fitGraph();
    });
    ui.outcome.addEventListener("change", render);
    document.getElementById("zoom-out").addEventListener("click", () => changeZoom(-ZOOM_STEP));
    document.getElementById("zoom-in").addEventListener("click", () => changeZoom(ZOOM_STEP));
    document.getElementById("zoom-level").addEventListener("click", fitGraph);
    document.getElementById("fit-graph").addEventListener("click", fitGraph);
    ui.fileInput.addEventListener("change", loadLocalFile);
    ui.svg.addEventListener("wheel", handleWheel, { passive: false });
    ui.svg.addEventListener("pointerdown", beginPan);
    ui.svg.addEventListener("pointermove", movePan);
    ui.svg.addEventListener("pointerup", endPan);
    ui.svg.addEventListener("pointercancel", endPan);
    ui.svg.addEventListener("click", (event) => {
      if (event.target === ui.svg) {
        viewState.selectedLinkId = null;
        renderInspector();
      }
    });
    loadRemoteGraph();
    window.setInterval(loadRemoteGraph, 2500);
  }

  async function loadRemoteGraph() {
    if (viewState.polling || document.hidden) return;
    viewState.polling = true;
    try {
      const response = await fetch(`/api/graph?at=${Date.now()}`, { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
      const modelPayload = normalizePayload(payload);
      const fingerprint = fingerprintModel(modelPayload.graph);
      setConnection("Conectado", "live");
      if (fingerprint !== viewState.fingerprint) {
        viewState.fingerprint = fingerprint;
        loadPayload(modelPayload);
      } else {
        setConnection("Conectado", "live");
      }
    } catch (error) {
      setConnection("Erro de leitura", "error");
      if (!viewState.model) showEmpty("Nao foi possivel carregar o grafo", error instanceof Error ? error.message : String(error));
    } finally {
      viewState.polling = false;
    }
  }

  async function loadLocalFile(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      const payload = normalizePayload({ ...raw, fileName: file.name, loadedAt: new Date().toISOString() });
      viewState.fingerprint = fingerprintModel(payload.graph);
      loadPayload(payload);
      setConnection("Arquivo local", "live");
    } catch (error) {
      setConnection("JSON invalido", "error");
      showEmpty("Nao foi possivel ler o JSON", error instanceof Error ? error.message : String(error));
    } finally {
      event.target.value = "";
    }
  }

  function normalizePayload(raw) {
    if (raw && raw.graph && Array.isArray(raw.graph.nodes) && Array.isArray(raw.graph.links)) return raw;
    const graph = raw && raw.explorationGraph ? raw.explorationGraph : raw;
    if (!graph || typeof graph !== "object" || !graph.states || !graph.edges) {
      throw new Error("JSON deve conter explorationGraph ou um modelo visualizado");
    }
    return {
      fileName: raw && raw.fileName ? raw.fileName : "JSON local",
      source: raw && raw.source ? raw.source : undefined,
      loadedAt: raw && raw.loadedAt ? raw.loadedAt : new Date().toISOString(),
      graph: projectRawGraph(graph)
    };
  }

  function loadPayload(payload) {
    viewState.model = payload.graph;
    if (!findNode(viewState.selectedStateId)) viewState.selectedStateId = payload.graph.rootStateId;
    if (!findLink(viewState.selectedLinkId)) viewState.selectedLinkId = null;
    if (!findDecision(viewState.selectedDecisionId)) viewState.selectedDecisionId = null;
    if (!findBacktrack(viewState.selectedBacktrackId)) viewState.selectedBacktrackId = null;
    ui.source.textContent = sourceLabel(payload.source);
    ui.file.textContent = payload.fileName || "JSON servido";
    ui.lastUpdated.textContent = `Atualizado ${formatTime(payload.loadedAt)}`;
    ui.graphStatus.textContent = `${payload.graph.counts.states} estados mapeados`;
    fitGraph();
  }

  function render() {
    if (!viewState.model) return;
    renderStats();
    renderGraph();
    renderInspector();
  }

  function renderStats() {
    const counts = viewState.model.counts;
    ui.statStates.textContent = counts.states;
    ui.statTransitions.textContent = counts.transitions;
    ui.statElements.textContent = counts.elements;
    ui.statInteractions.textContent = counts.interactions;
  }

  function renderGraph() {
    if (viewState.viewMode === "tree") {
      renderDecisionTree();
      return;
    }
    renderStateGraph();
  }

  function renderStateGraph() {
    const model = viewState.model;
    ui.graphHeadingTitle.textContent = "Estados e transicoes";
    ui.graphStatus.textContent = `${model.counts.states} estados mapeados`;
    ui.svg.setAttribute("aria-label", "Grafo de estados da sessao");
    const query = ui.search.value.trim().toLowerCase();
    const matchingIds = new Set(model.nodes.filter((node) => matchesNode(node, query)).map((node) => node.id));
    const layout = layoutNodes(model.nodes);
    viewState.layout = layout;
    ui.svg.setAttribute("viewBox", `0 0 ${layout.width} ${layout.height}`);
    setCanvasSize(layout);
    ui.svg.hidden = false;
    ui.empty.hidden = true;
    ui.links.replaceChildren();
    ui.nodes.replaceChildren();

    for (const link of model.links) {
      const source = layout.positions.get(link.sourceId);
      const target = layout.positions.get(link.targetId);
      if (!source || !target) continue;
      const matchesFilter = matchesLink(link) && (!query || (matchingIds.has(link.sourceId) && matchingIds.has(link.targetId)));
      const group = createSvg("g", `edge ${link.origin} ${link.outcome} ${link.id === viewState.selectedLinkId ? "selected" : ""}`);
      group.style.display = matchesFilter ? "" : "none";
      group.addEventListener("click", (event) => {
        event.stopPropagation();
        viewState.selectedLinkId = link.id;
        viewState.selectedStateId = null;
        renderGraph();
        renderInspector();
      });
      const path = createSvg("path", `edge-path ${link.outcome}`);
      path.setAttribute("d", edgePath(source, target));
      path.setAttribute("marker-end", `url(#arrow-${link.origin})`);
      path.setAttribute("aria-label", `${link.label}, ${link.outcome}`);
      group.appendChild(path);
      const label = createSvg("text", "edge-label");
      label.setAttribute("x", edgeLabelPosition(source, target).x);
      label.setAttribute("y", edgeLabelPosition(source, target).y);
      label.setAttribute("text-anchor", "middle");
      label.textContent = truncate(link.label, 28);
      group.appendChild(label);
      const outcome = createSvg("text", "edge-label secondary");
      outcome.setAttribute("x", edgeLabelPosition(source, target).x);
      outcome.setAttribute("y", edgeLabelPosition(source, target).y + 14);
      outcome.setAttribute("text-anchor", "middle");
      outcome.textContent = outcomeLabel(link.outcome);
      group.appendChild(outcome);
      ui.links.appendChild(group);
    }

    for (const node of model.nodes) {
      const position = layout.positions.get(node.id);
      if (!position) continue;
      const incoming = model.links.find((link) => link.targetId === node.id);
      const isDimmed = Boolean(query && !matchingIds.has(node.id));
      const group = createSvg("g", `node ${incoming ? incoming.origin : "automated"} ${node.isRoot ? "root" : ""} ${node.isFrontier ? "frontier" : ""} ${node.id === viewState.selectedStateId ? "selected" : ""} ${isDimmed ? "dimmed" : ""}`);
      group.setAttribute("transform", `translate(${position.x} ${position.y})`);
      group.setAttribute("tabindex", "0");
      group.setAttribute("role", "button");
      group.setAttribute("aria-label", `${node.label} ${node.title} ${node.route}`);
      group.addEventListener("click", (event) => {
        event.stopPropagation();
        viewState.selectedStateId = node.id;
        viewState.selectedLinkId = null;
        renderGraph();
        renderInspector();
      });
      group.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          group.click();
        }
      });
      const rect = createSvg("rect", "node-card");
      rect.setAttribute("width", NODE_WIDTH);
      rect.setAttribute("height", NODE_HEIGHT);
      rect.setAttribute("rx", "6");
      group.appendChild(rect);
      const accent = createSvg("rect", "node-accent");
      accent.setAttribute("width", "4");
      accent.setAttribute("height", NODE_HEIGHT);
      accent.setAttribute("rx", "2");
      group.appendChild(accent);
      appendSvgText(group, "node-code", 16, 22, node.label);
      appendSvgText(group, "node-title", 16, 42, truncate(node.title, 25));
      appendSvgText(group, "node-route", 16, 58, truncate(node.route, 27));
      appendSvgText(group, "node-meta", 16, 73, `${node.elementCount} elem.  |  ${node.visitCount} visitas`);
      ui.nodes.appendChild(group);
    }

    applyTransform();
  }

  function renderDecisionTree() {
    const model = viewState.model;
    const tree = model.decisionTree;
    const root = tree && tree.rootNodeId ? tree.nodes[tree.rootNodeId] : null;
    if (!tree || !root) {
      showEmpty("Arvore indisponivel", "Este JSON nao possui a memoria de decisoes.");
      return;
    }

    ui.graphHeadingTitle.textContent = "Arvore de decisoes";
    ui.graphStatus.textContent = `${Object.keys(tree.nodes).length} registros na trajetoria`;
    ui.svg.setAttribute("aria-label", "Arvore de decisoes da sessao");
    const query = ui.search.value.trim().toLowerCase();
    const items = Object.values(tree.nodes).map((node) => treeItem(model, node));
    const matchingIds = new Set(items.filter((item) => matchesTreeItem(item, query)).map((item) => item.node.id));
    const layout = layoutTree(items);
    viewState.layout = layout;
    ui.svg.setAttribute("viewBox", `0 0 ${layout.width} ${layout.height}`);
    setCanvasSize(layout);
    ui.svg.hidden = false;
    ui.empty.hidden = true;
    ui.links.replaceChildren();
    ui.nodes.replaceChildren();

    for (const item of items) {
      if (!item.node.parentId) continue;
      const source = layout.positions.get(item.node.parentId);
      const target = layout.positions.get(item.node.id);
      if (!source || !target) continue;
      const matchesFilter = !query || (matchingIds.has(item.node.id) && matchingIds.has(item.node.parentId));
      const group = createSvg("g", `tree-edge ${item.kind}`);
      group.style.display = matchesFilter ? "" : "none";
      const path = createSvg("path", "tree-edge-path");
      path.setAttribute("d", treeEdgePath(source, target));
      group.appendChild(path);
      ui.links.appendChild(group);
    }

    for (const item of items) {
      const position = layout.positions.get(item.node.id);
      if (!position) continue;
      const isDimmed = Boolean(query && !matchingIds.has(item.node.id));
      const selected = item.node.decisionId === viewState.selectedDecisionId || item.node.backtrackId === viewState.selectedBacktrackId || (!item.node.decisionId && item.node.stateId === viewState.selectedStateId);
      const group = createSvg("g", `tree-node ${item.kind} ${selected ? "selected" : ""} ${isDimmed ? "dimmed" : ""}`);
      group.setAttribute("transform", `translate(${position.x} ${position.y})`);
      group.setAttribute("tabindex", "0");
      group.setAttribute("role", "button");
      group.setAttribute("aria-label", item.ariaLabel);
      group.addEventListener("click", (event) => {
        event.stopPropagation();
        selectTreeItem(item);
      });
      group.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          selectTreeItem(item);
        }
      });
      const rect = createSvg("rect", "tree-node-card");
      rect.setAttribute("width", TREE_NODE_WIDTH);
      rect.setAttribute("height", TREE_NODE_HEIGHT);
      rect.setAttribute("rx", "6");
      group.appendChild(rect);
      const accent = createSvg("rect", "tree-node-accent");
      accent.setAttribute("width", "5");
      accent.setAttribute("height", TREE_NODE_HEIGHT);
      accent.setAttribute("rx", "2");
      group.appendChild(accent);
      appendSvgText(group, "tree-node-kind", 17, 19, item.kindLabel);
      appendSvgText(group, "tree-node-code", 17, 39, item.code);
      appendSvgText(group, "tree-node-title", 17, 58, truncate(item.title, 29));
      appendSvgText(group, "tree-node-route", 17, 75, truncate(item.route, 32));
      appendSvgText(group, "tree-node-meta", 17, 92, item.meta);
      ui.nodes.appendChild(group);
    }

    applyTransform();
  }

  function treeItem(model, node) {
    const state = findModelNode(model, node.stateId);
    const decision = node.decisionId ? model.decisions.find((item) => item.id === node.decisionId) : null;
    const backtrack = node.backtrackId ? model.backtracks.find((item) => item.id === node.backtrackId) : null;
    const kindLabel = node.kind === "root" ? "Estado inicial" : node.kind === "decision" ? "Decisao" : node.kind === "backtrack" ? "Retrocesso" : "Observacao";
    const title = decision ? decision.label : backtrack ? `${backtrack.fromStateId} -> ${backtrack.toStateId}` : state ? state.title : node.stateId;
    const route = state ? state.route : "";
    const code = node.kind === "root" ? (state ? state.label : node.stateId) : decision ? `D${decision.sequence}` : node.id;
    const meta = decision ? `${actorLabel(decision.actor)} | ${decisionStatusLabel(decision.status)}` : backtrack ? `${actorLabel(backtrack.actor)} | ${backtrack.mode}` : state ? `${state.elementCount} elem. | ${state.visitCount} visitas` : node.kind;
    return {
      node,
      decision,
      backtrack,
      state,
      kind: node.kind,
      kindLabel,
      title,
      route,
      code,
      meta,
      ariaLabel: `${kindLabel} ${code} ${title} ${route}`
    };
  }

  function matchesTreeItem(item, query) {
    if (!query) return true;
    return `${item.node.id} ${item.code} ${item.title} ${item.route} ${item.meta}`.toLowerCase().includes(query);
  }

  function layoutTree(items) {
    const columns = new Map();
    let maxDepth = 0;
    for (const item of items) {
      maxDepth = Math.max(maxDepth, item.node.depth);
      if (!columns.has(item.node.depth)) columns.set(item.node.depth, []);
      columns.get(item.node.depth).push(item);
    }
    const positions = new Map();
    let maxRows = 1;
    for (const [depth, column] of columns) {
      column.sort((left, right) => left.node.id.localeCompare(right.node.id));
      maxRows = Math.max(maxRows, column.length);
      column.forEach((item, index) => positions.set(item.node.id, { x: 44 + depth * TREE_COLUMN_GAP, y: 38 + index * TREE_ROW_GAP }));
    }
    return { positions, width: Math.max(720, 110 + (maxDepth + 1) * TREE_COLUMN_GAP), height: Math.max(500, 100 + maxRows * TREE_ROW_GAP) };
  }

  function treeEdgePath(source, target) {
    const sourceX = source.x + TREE_NODE_WIDTH;
    const sourceY = source.y + TREE_NODE_HEIGHT / 2;
    const targetX = target.x;
    const targetY = target.y + TREE_NODE_HEIGHT / 2;
    if (target.x <= source.x) return `M ${source.x + TREE_NODE_WIDTH / 2} ${source.y} C ${source.x + TREE_NODE_WIDTH / 2} ${source.y - 55}, ${target.x + TREE_NODE_WIDTH / 2} ${target.y - 55}, ${target.x + TREE_NODE_WIDTH / 2} ${target.y}`;
    const bend = Math.max(60, (targetX - sourceX) * 0.42);
    return `M ${sourceX} ${sourceY} C ${sourceX + bend} ${sourceY}, ${targetX - bend} ${targetY}, ${targetX} ${targetY}`;
  }

  function selectTreeItem(item) {
    viewState.selectedStateId = item.state ? item.state.id : null;
    viewState.selectedLinkId = null;
    viewState.selectedDecisionId = item.decision ? item.decision.id : null;
    viewState.selectedBacktrackId = item.backtrack ? item.backtrack.id : null;
    renderGraph();
    renderInspector();
  }

  function renderInspector() {
    ui.inspector.replaceChildren();
    if (!viewState.model) {
      ui.inspector.appendChild(emptyInspector());
      return;
    }
    const selectedLink = findLink(viewState.selectedLinkId);
    if (selectedLink) {
      renderLinkInspector(selectedLink);
      return;
    }
    const selectedDecision = findDecision(viewState.selectedDecisionId);
    if (selectedDecision) {
      renderDecisionInspector(selectedDecision);
      return;
    }
    const selectedBacktrack = findBacktrack(viewState.selectedBacktrackId);
    if (selectedBacktrack) {
      renderBacktrackInspector(selectedBacktrack);
      return;
    }
    const selectedNode = findNode(viewState.selectedStateId) || findNode(viewState.model.rootStateId);
    if (selectedNode) {
      renderStateInspector(selectedNode);
      return;
    }
    ui.inspector.appendChild(emptyInspector());
  }

  function renderStateInspector(node) {
    const header = inspectorHeader("Estado selecionado", node.label, node.title, () => clearSelection());
    ui.inspector.appendChild(header);
    const badges = el("div", "badge-row");
    if (node.isRoot) badges.appendChild(el("span", "badge automated", "Raiz"));
    if (node.isFrontier) badges.appendChild(el("span", "badge passive", "Fronteira"));
    badges.appendChild(el("span", "badge", `Profundidade ${node.depth}`));
    ui.inspector.appendChild(badges);

    const detailGrid = el("div", "detail-grid");
    detailGrid.appendChild(detailCell("Visitas", node.visitCount));
    detailGrid.appendChild(detailCell("Entradas", node.incomingCount));
    detailGrid.appendChild(detailCell("Saidas", node.outgoingCount));
    detailGrid.appendChild(detailCell("Elementos", node.elementCount));
    ui.inspector.appendChild(detailGrid);

    const coverage = viewState.model.coverage;
    if (coverage) {
      const coverageSection = inspectorSection("Cobertura da sessao");
      const coverageFields = el("div", "field-list");
      coverageFields.appendChild(field("Estados descobertos", (coverage.discoveredStateIds || []).length));
      coverageFields.appendChild(field("Rotas observadas", (coverage.routeKeys || []).length));
      coverageFields.appendChild(field("Funcionalidades", (coverage.functionalityIds || []).length));
      coverageFields.appendChild(field("Funcionalidades verificadas", (coverage.verifiedFunctionalityIds || []).length));
      coverageFields.appendChild(field("Paginas exploradas", (coverage.exploredPageKeys || []).length));
      coverageFields.appendChild(field("Decisoes", coverage.decisionCount || 0));
      coverageFields.appendChild(field("Retrocessos", coverage.backtrackCount || 0));
      coverageFields.appendChild(field("Repeticoes de estado", coverage.repeatedStateVisits || 0));
      coverageSection.appendChild(coverageFields);
      ui.inspector.appendChild(coverageSection);
    }

    const page = (viewState.model.pageExplorations || []).find((item) => item.pageKey === node.route);
    const functionalities = (viewState.model.functionalities || []).filter((item) => item.pageKey === node.route && item.stateIds.includes(node.id));
    const functionalitySection = inspectorSection("Funcionalidades da pagina", functionalities.length);
    const functionalityList = el("ul", "item-list");
    for (const functionality of functionalities.slice(0, 12)) functionalityList.appendChild(functionalityItem(functionality));
    if (!functionalities.length) functionalityList.appendChild(el("li", "muted", "Nenhuma funcionalidade acionavel mapeada"));
    functionalitySection.appendChild(functionalityList);
    if (page) functionalitySection.appendChild(el("p", "more-note", `Status da pagina: ${pageStatusLabel(page.status)} | ${page.verifiedFunctionalityIds.length}/${page.functionalityIds.length} verificadas`));
    ui.inspector.appendChild(functionalitySection);

    const elementSection = inspectorSection("Elementos canonicos", node.elements.length);
    const elementList = el("ul", "element-list");
    for (const element of node.elements.slice(0, 8)) {
      const item = el("li", "element-item");
      const top = el("div", "element-top");
      top.appendChild(el("span", "element-name", truncate(element.label, 31)));
      top.appendChild(el("span", "tiny-dot", ""));
      item.appendChild(top);
      item.appendChild(el("span", "element-meta", `${element.role || element.tag}  |  ${element.context || "sem contexto"}`));
      item.appendChild(el("span", "element-meta", element.editable ? "editavel" : element.clickable ? "interativo" : "observavel"));
      elementList.appendChild(item);
    }
    if (!node.elements.length) elementList.appendChild(el("li", "muted", "Nenhum elemento canonico"));
    elementSection.appendChild(elementList);
    if (node.elements.length > 8) elementSection.appendChild(el("p", "more-note", `+ ${node.elements.length - 8} elementos`));
    ui.inspector.appendChild(elementSection);

    const outgoing = viewState.model.links.filter((link) => link.sourceId === node.id);
    const transitionSection = inspectorSection("Transicoes de saida", outgoing.length);
    const transitionList = el("ul", "item-list");
    for (const link of outgoing.slice(0, 8)) transitionList.appendChild(linkItem(link));
    if (!outgoing.length) transitionList.appendChild(el("li", "muted", "Nenhuma transicao registrada"));
    transitionSection.appendChild(transitionList);
    ui.inspector.appendChild(transitionSection);

    const interactions = viewState.model.interactions.filter((item) => item.fromStateId === node.id || item.toStateId === node.id);
    const interactionSection = inspectorSection("Interacoes relacionadas", interactions.length);
    const interactionList = el("ul", "item-list");
    for (const interaction of interactions.slice(-8).reverse()) interactionList.appendChild(interactionItem(interaction));
    if (!interactions.length) interactionList.appendChild(el("li", "muted", "Nenhuma interacao registrada"));
    interactionSection.appendChild(interactionList);
    ui.inspector.appendChild(interactionSection);

    const decisions = (viewState.model.decisions || []).filter((decision) => decision.decisionPointStateId === node.id || decision.resultingStateId === node.id);
    const decisionSection = inspectorSection("Decisoes relacionadas", decisions.length);
    const decisionList = el("ul", "item-list");
    for (const decision of decisions.slice(-8).reverse()) decisionList.appendChild(decisionItem(decision));
    if (!decisions.length) decisionList.appendChild(el("li", "muted", "Nenhuma decisao registrada"));
    decisionSection.appendChild(decisionList);
    ui.inspector.appendChild(decisionSection);

    const backtracks = (viewState.model.backtracks || []).filter((backtrack) => backtrack.fromStateId === node.id || backtrack.toStateId === node.id);
    if (backtracks.length) {
      const backtrackSection = inspectorSection("Retrocessos relacionados", backtracks.length);
      const backtrackList = el("ul", "item-list");
      for (const backtrack of backtracks.slice(-6).reverse()) backtrackList.appendChild(backtrackItem(backtrack));
      backtrackSection.appendChild(backtrackList);
      ui.inspector.appendChild(backtrackSection);
    }

    const attempts = viewState.model.attempts.filter((attempt) => attempt.fromStateId === node.id && attempt.status !== "executed");
    if (attempts.length) {
      const attemptSection = inspectorSection("Tentativas sem execucao", attempts.length);
      const attemptList = el("ul", "item-list");
      for (const attempt of attempts.slice(-6).reverse()) attemptList.appendChild(attemptItem(attempt));
      attemptSection.appendChild(attemptList);
      ui.inspector.appendChild(attemptSection);
    }
  }

  function renderLinkInspector(link) {
    const from = findNode(link.sourceId);
    const to = findNode(link.targetId);
    ui.inspector.appendChild(inspectorHeader("Transicao selecionada", link.label, `${from ? from.label : link.sourceId} -> ${to ? to.label : link.targetId}`, () => clearSelection()));
    const badges = el("div", "badge-row");
    badges.appendChild(el("span", `badge ${link.origin}`, originLabel(link.origin)));
    badges.appendChild(el("span", "badge", outcomeLabel(link.outcome)));
    badges.appendChild(el("span", `badge ${link.status === "failed" ? "manual" : ""}`, statusLabel(link.status)));
    ui.inspector.appendChild(badges);
    const section = inspectorSection("Detalhes da acao");
    const fields = el("div", "field-list");
    fields.appendChild(field("Acao", link.actionType));
    fields.appendChild(field("Evento", link.eventType || "nao informado"));
    fields.appendChild(field("Seletor", link.selector || "nao informado", true));
    fields.appendChild(field("Politica", link.policy || "nao informada"));
    fields.appendChild(field("Risco", link.risk));
    fields.appendChild(field("Motivo", link.decisionReason || "nao informado"));
    fields.appendChild(field("ID da decisao", link.decisionId || "nao informado"));
    appendInteractionDetails(fields, link.metadata);
    section.appendChild(fields);
    ui.inspector.appendChild(section);

    const decision = (viewState.model.decisions || []).find((item) => item.id === link.decisionId);
    if (decision) {
      const decisionSection = inspectorSection("Decisao associada");
      decisionSection.appendChild(decisionItem(decision));
      ui.inspector.appendChild(decisionSection);
    }
  }

  function renderDecisionInspector(decision) {
    ui.inspector.appendChild(inspectorHeader("Decisao registrada", `D${decision.sequence} ${decision.label}`, `No estado ${decision.decisionPointStateId}`, () => clearSelection()));
    const badges = el("div", "badge-row");
    badges.appendChild(el("span", `badge ${decision.actor === "human" ? "manual" : decision.actor === "policy" ? "automated" : "passive"}`, actorLabel(decision.actor)));
    badges.appendChild(el("span", "badge", decisionStatusLabel(decision.status)));
    if (decision.outcome) badges.appendChild(el("span", "badge", outcomeLabel(decision.outcome)));
    ui.inspector.appendChild(badges);
    const details = inspectorSection("Proveniencia da escolha");
    const fields = el("div", "field-list");
    fields.appendChild(field("ID", decision.id, true));
    fields.appendChild(field("Politica", decision.policy || "nao informada"));
    fields.appendChild(field("Motivo", decision.rationale || "nao informado"));
    fields.appendChild(field("Resultado", decision.resultingStateId || "ainda nao observado"));
    details.appendChild(fields);
    ui.inspector.appendChild(details);

    const alternatives = inspectorSection("Alternativas consideradas", decision.alternativeCount);
    const list = el("ul", "item-list");
    for (const alternative of decision.alternatives || []) list.appendChild(alternativeItem(alternative));
    if (!decision.alternativeCount) list.appendChild(el("li", "muted", "Nenhuma alternativa foi persistida para esta decisao."));
    alternatives.appendChild(list);
    ui.inspector.appendChild(alternatives);
  }

  function renderBacktrackInspector(backtrack) {
    ui.inspector.appendChild(inspectorHeader("Retrocesso registrado", `${backtrack.fromStateId} -> ${backtrack.toStateId}`, "Retorno preservado no historico", () => clearSelection()));
    const badges = el("div", "badge-row");
    badges.appendChild(el("span", "badge", actorLabel(backtrack.actor)));
    badges.appendChild(el("span", "badge", backtrack.mode));
    ui.inspector.appendChild(badges);
    const section = inspectorSection("Replay e justificativa");
    const fields = el("div", "field-list");
    fields.appendChild(field("Motivo", backtrack.reason));
    fields.appendChild(field("Estados no replay", (backtrack.replayPathStateIds || []).join(" -> "), true));
    fields.appendChild(field("Transicoes no replay", (backtrack.replayEdgeIds || []).join(", ") || "nenhuma", true));
    section.appendChild(fields);
    ui.inspector.appendChild(section);
  }

  function inspectorHeader(kicker, title, subtitle, onClose) {
    const header = el("div", "inspector-header");
    const copy = el("div");
    copy.appendChild(el("div", "inspector-kicker", kicker));
    copy.appendChild(el("h2", "inspector-title", title));
    copy.appendChild(el("p", "inspector-subtitle", subtitle));
    header.appendChild(copy);
    const close = el("button", "close-button", "x");
    close.type = "button";
    close.title = "Limpar selecao";
    close.setAttribute("aria-label", "Limpar selecao");
    close.addEventListener("click", onClose);
    header.appendChild(close);
    return header;
  }

  function inspectorSection(title, count) {
    const section = el("section", "inspector-section");
    const heading = el("h3");
    heading.appendChild(document.createTextNode(title));
    if (count !== undefined) heading.appendChild(el("span", "section-count", count));
    section.appendChild(heading);
    return section;
  }

  function linkItem(link) {
    const item = el("li");
    const button = el("button", "item-button");
    button.type = "button";
    const top = el("div", "item-top");
    top.appendChild(el("span", "item-name", link.label));
    top.appendChild(el("span", `tiny-dot ${link.origin}`, ""));
    button.appendChild(top);
    button.appendChild(el("span", "item-meta", `${originLabel(link.origin)}  |  ${outcomeLabel(link.outcome)}`));
    button.addEventListener("click", () => {
      viewState.selectedLinkId = link.id;
      viewState.selectedStateId = null;
      renderGraph();
      renderInspector();
    });
    item.appendChild(button);
    return item;
  }

  function interactionItem(interaction) {
    const item = el("li", "element-item");
    const top = el("div", "item-top");
    top.appendChild(el("span", "item-name", `#${interaction.sequence || "-"} ${interaction.eventType || interaction.label}`));
    top.appendChild(el("span", `tiny-dot ${interaction.origin}`, ""));
    item.appendChild(top);
    item.appendChild(el("span", "item-meta", `${originLabel(interaction.origin)}  |  ${statusLabel(interaction.status)}`));
    for (const detail of interactionDetailLines(interaction.metadata).slice(0, 3)) item.appendChild(el("span", "item-meta", `${detail.label}: ${detail.value}`));
    return item;
  }

  function appendInteractionDetails(container, metadata) {
    for (const detail of interactionDetailLines(metadata)) container.appendChild(field(detail.label, detail.value, detail.code));
  }

  function interactionDetailLines(metadata) {
    if (!metadata || typeof metadata !== "object") return [];
    const lines = [];
    if (metadata.target) lines.push({ label: "Alvo", value: metadata.target, code: true });
    const input = metadata.input;
    if (input && typeof input === "object") {
      const value = input.valueCapture === "captured" ? JSON.stringify(input.value ?? "") : `${input.valueCapture} (${input.valueLength ?? 0} caracteres)`;
      lines.push({ label: "Entrada", value: `${value} | ${input.inputType || input.fieldType || "campo"}`, code: input.valueCapture === "captured" });
      if (input.data) lines.push({ label: "Dados do evento", value: input.data, code: true });
    }
    const click = metadata.click;
    if (click && typeof click === "object") {
      const coordinates = click.coordinates && typeof click.coordinates === "object" ? ` @ ${click.coordinates.clientX},${click.coordinates.clientY}` : "";
      const area = click.targetArea && typeof click.targetArea === "object" ? ` | area ${click.targetArea.x},${click.targetArea.y} ${click.targetArea.width}x${click.targetArea.height}` : "";
      lines.push({ label: "Clique", value: `${click.button || "none"} | ${click.clickCount || 1} vez(es)${coordinates}${area}` });
    }
    const pointer = metadata.pointer;
    if (pointer && typeof pointer === "object") lines.push({ label: "Ponteiro", value: `${pointer.pointerType || "unknown"} | ${pointer.button || "none"}` });
    const keyboard = metadata.keyboard;
    if (keyboard && typeof keyboard === "object") lines.push({ label: "Teclado", value: `${keyboard.key || ""} (${keyboard.code || ""})` });
    if (metadata.eventTrace && Array.isArray(metadata.eventTrace)) lines.push({ label: "Rastro", value: `${metadata.eventTrace.length} evento(s)` });
    return lines;
  }

  function decisionItem(decision) {
    const item = el("li", "element-item");
    const top = el("div", "item-top");
    top.appendChild(el("span", "item-name", `D${decision.sequence}  ${decision.label}`));
    top.appendChild(el("span", `tiny-dot ${decision.actor === "human" ? "manual" : decision.actor === "policy" ? "automated" : "passive"}`, ""));
    item.appendChild(top);
    item.appendChild(el("span", "item-meta", `${actorLabel(decision.actor)}  |  ${decisionStatusLabel(decision.status)}  |  ${decision.outcome ? outcomeLabel(decision.outcome) : "sem resultado"}`));
    if (decision.policy) item.appendChild(el("span", "item-meta", `Politica: ${decision.policy}`));
    if (decision.rationale) item.appendChild(el("span", "item-meta", decision.rationale));
    if (decision.alternativeCount) item.appendChild(el("span", "item-meta", `Alternativas: ${decision.selectedAlternativeCount}/${decision.alternativeCount} selecionada(s)`));
    return item;
  }

  function alternativeItem(alternative) {
    const item = el("li", "element-item");
    const top = el("div", "item-top");
    top.appendChild(el("span", "item-name", alternative.action.label || alternative.action.actionType || "alternativa"));
    top.appendChild(el("span", `tiny-dot ${alternative.selection === "selected" ? "automated" : "passive"}`, ""));
    item.appendChild(top);
    item.appendChild(el("span", "item-meta", `${alternative.selection} | rank ${alternative.rank ?? "-"} | score ${alternative.score ?? "-"}`));
    if (alternative.reason) item.appendChild(el("span", "item-meta", alternative.reason));
    return item;
  }

  function functionalityItem(functionality) {
    const item = el("li", "element-item");
    const top = el("div", "item-top");
    top.appendChild(el("span", "item-name", functionality.label));
    top.appendChild(el("span", `tiny-dot ${functionality.verificationStatus === "verified" ? "automated" : "passive"}`, ""));
    item.appendChild(top);
    item.appendChild(el("span", "item-meta", `${functionalityKindLabel(functionality.kind)} | ${functionalityStatusLabel(functionality.verificationStatus)}`));
    item.appendChild(el("span", "item-meta", functionality.lastVerificationBasis ? `Ultima verificacao: ${functionality.lastVerificationBasis}` : "Ainda nao verificada"));
    return item;
  }

  function backtrackItem(backtrack) {
    const item = el("li", "element-item");
    item.appendChild(el("span", "item-name", `${backtrack.fromStateId} -> ${backtrack.toStateId}`));
    item.appendChild(el("span", "item-meta", `${actorLabel(backtrack.actor)}  |  ${backtrack.mode}`));
    item.appendChild(el("span", "item-meta", backtrack.reason));
    item.appendChild(el("span", "item-meta", `Caminho de replay: ${(backtrack.replayPathStateIds || []).length} estados`));
    return item;
  }

  function attemptItem(attempt) {
    const item = el("li", "element-item");
    item.appendChild(el("span", "item-name", attempt.label));
    item.appendChild(el("span", "item-meta", `${statusLabel(attempt.status)}  |  ${attempt.reason || "sem motivo"}`));
    return item;
  }

  function field(label, value, code) {
    const row = el("div", "field");
    row.appendChild(el("span", "field-label", label));
    row.appendChild(el("span", code ? "field-value code-value" : "field-value", value));
    return row;
  }

  function detailCell(label, value) {
    const cell = el("div", "detail-cell");
    cell.appendChild(el("span", "", label));
    cell.appendChild(el("strong", "", value));
    return cell;
  }

  function emptyInspector() {
    const empty = el("div", "inspector-empty");
    empty.appendChild(el("span", "empty-mark", "+"));
    empty.appendChild(el("strong", "", "Selecione um estado"));
    empty.appendChild(el("span", "", "Os detalhes da memoria aparecerao aqui."));
    return empty;
  }

  function fitGraph() {
    viewState.transform = { x: 0, y: 0, scale: 1 };
    render();
    ui.viewport.scrollLeft = 0;
    ui.viewport.scrollTop = 0;
  }

  function changeZoom(delta) {
    viewState.transform.scale = clamp(viewState.transform.scale + delta, MIN_ZOOM, MAX_ZOOM);
    applyTransform();
  }

  function handleWheel(event) {
    if (!viewState.model) return;
    event.preventDefault();
    changeZoom(event.deltaY > 0 ? -WHEEL_ZOOM_STEP : WHEEL_ZOOM_STEP);
  }

  function beginPan(event) {
    if (event.target !== ui.svg) return;
    viewState.dragging = { x: event.clientX, y: event.clientY, panX: viewState.transform.x, panY: viewState.transform.y };
    ui.svg.classList.add("is-panning");
    ui.svg.setPointerCapture(event.pointerId);
  }

  function movePan(event) {
    if (!viewState.dragging) return;
    const rect = ui.svg.getBoundingClientRect();
    const width = viewState.layout ? viewState.layout.width : 1000;
    const height = viewState.layout ? viewState.layout.height : 700;
    viewState.transform.x = viewState.dragging.panX + ((event.clientX - viewState.dragging.x) / rect.width) * width;
    viewState.transform.y = viewState.dragging.panY + ((event.clientY - viewState.dragging.y) / rect.height) * height;
    applyTransform();
  }

  function endPan(event) {
    if (!viewState.dragging) return;
    viewState.dragging = null;
    ui.svg.classList.remove("is-panning");
    if (event && ui.svg.hasPointerCapture(event.pointerId)) ui.svg.releasePointerCapture(event.pointerId);
  }

  function applyTransform() {
    const transform = viewState.transform;
    ui.transform.setAttribute("transform", `translate(${transform.x} ${transform.y}) scale(${transform.scale})`);
    ui.zoomLevel.textContent = `${Math.round(transform.scale * 100)}%`;
  }

  function setCanvasSize(layout) {
    ui.svg.style.width = `${layout.width}px`;
    ui.svg.style.height = `${layout.height}px`;
  }

  function layoutNodes(nodes) {
    const columns = new Map();
    let maxDepth = 0;
    for (const node of nodes) {
      maxDepth = Math.max(maxDepth, node.depth);
      if (!columns.has(node.depth)) columns.set(node.depth, []);
      columns.get(node.depth).push(node);
    }
    const positions = new Map();
    let maxRows = 1;
    for (const [depth, column] of columns) {
      column.sort((left, right) => left.id.localeCompare(right.id));
      maxRows = Math.max(maxRows, column.length);
      column.forEach((node, index) => positions.set(node.id, { x: 60 + depth * COLUMN_GAP, y: 52 + index * ROW_GAP }));
    }
    return { positions, width: Math.max(660, 160 + (maxDepth + 1) * COLUMN_GAP), height: Math.max(560, 120 + maxRows * ROW_GAP) };
  }

  function edgePath(source, target) {
    const sourceX = source.x + NODE_WIDTH;
    const sourceY = source.y + NODE_HEIGHT / 2;
    const targetX = target.x;
    const targetY = target.y + NODE_HEIGHT / 2;
    if (source.id === target.id) {
      return `M ${source.x + NODE_WIDTH / 2} ${source.y} C ${source.x - 35} ${source.y - 80}, ${source.x + NODE_WIDTH + 35} ${source.y - 80}, ${source.x + NODE_WIDTH / 2} ${source.y}`;
    }
    if (target.x <= source.x) {
      return `M ${source.x + NODE_WIDTH / 2} ${source.y} C ${source.x + NODE_WIDTH / 2} ${source.y - 55}, ${target.x + NODE_WIDTH / 2} ${target.y - 55}, ${target.x + NODE_WIDTH / 2} ${target.y}`;
    }
    const bend = Math.max(50, (targetX - sourceX) * 0.42);
    return `M ${sourceX} ${sourceY} C ${sourceX + bend} ${sourceY}, ${targetX - bend} ${targetY}, ${targetX} ${targetY}`;
  }

  function edgeLabelPosition(source, target) {
    if (source.id === target.id) return { x: source.x + NODE_WIDTH / 2, y: source.y - 60 };
    return { x: (source.x + NODE_WIDTH + target.x) / 2, y: (source.y + target.y + NODE_HEIGHT) / 2 - 6 };
  }

  function createSvg(tag, className) {
    const element = document.createElementNS(SVG_NS, tag);
    if (className) element.setAttribute("class", className);
    return element;
  }

  function appendSvgText(parent, className, x, y, text) {
    const element = createSvg("text", className);
    element.setAttribute("x", x);
    element.setAttribute("y", y);
    element.textContent = text;
    parent.appendChild(element);
  }

  function el(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function findNode(id) {
    return viewState.model && viewState.model.nodes.find((node) => node.id === id);
  }

  function findLink(id) {
    return viewState.model && viewState.model.links.find((link) => link.id === id);
  }

  function findDecision(id) {
    return viewState.model && (viewState.model.decisions || []).find((decision) => decision.id === id);
  }

  function findBacktrack(id) {
    return viewState.model && (viewState.model.backtracks || []).find((backtrack) => backtrack.id === id);
  }

  function findModelNode(model, id) {
    return model.nodes.find((node) => node.id === id);
  }

  function matchesNode(node, query) {
    if (!query) return true;
    return `${node.id} ${node.label} ${node.title} ${node.route}`.toLowerCase().includes(query);
  }

  function matchesLink(link) {
    return (ui.origin.value === "all" || ui.origin.value === link.origin) && (ui.outcome.value === "all" || ui.outcome.value === link.outcome);
  }

  function clearSelection() {
    viewState.selectedStateId = viewState.model ? viewState.model.rootStateId : null;
    viewState.selectedLinkId = null;
    viewState.selectedDecisionId = null;
    viewState.selectedBacktrackId = null;
    renderGraph();
    renderInspector();
  }

  function showEmpty(title, message) {
    ui.empty.hidden = false;
    ui.svg.hidden = true;
    ui.emptyTitle.textContent = title;
    ui.emptyMessage.textContent = message;
    ui.graphStatus.textContent = "Sem dados";
  }

  function setConnection(text, mode) {
    ui.connection.textContent = text;
    ui.connectionDot.className = `status-dot ${mode}`;
  }

  function sourceLabel(source) {
    if (source === "playwright") return "Playwright";
    if (source === "chromium-cdp") return "Chromium CDP";
    if (source === "browser-extension-observer") return "Extensao";
    return source || "JSON direto";
  }

  function originLabel(origin) {
    if (origin === "automated") return "Automatica";
    if (origin === "manual") return "Manual";
    return "Passiva";
  }

  function outcomeLabel(outcome) {
    if (outcome === "new_state") return "Novo estado";
    if (outcome === "known_state") return "Estado conhecido";
    return "Sem mudanca";
  }

  function statusLabel(status) {
    if (status === "failed") return "Falhou";
    if (status === "blocked") return "Bloqueada";
    if (status === "observed") return "Observada";
    return "Executada";
  }

  function actorLabel(actor) {
    if (actor === "human") return "Humano";
    if (actor === "policy") return "Politica";
    return "Sistema";
  }

  function decisionStatusLabel(status) {
    if (status === "blocked") return "Bloqueada";
    if (status === "failed") return "Falhou";
    if (status === "observed") return "Observada";
    return "Selecionada";
  }

  function functionalityStatusLabel(status) {
    return status === "verified" ? "Verificada" : "Nao verificada";
  }

  function functionalityKindLabel(kind) {
    const labels = {
      navigation: "Navegacao",
      button: "Botao",
      form_field: "Campo de formulario",
      toggle: "Alternancia",
      disclosure: "Discloser",
      tab: "Aba",
      interactive: "Interativa"
    };
    return labels[kind] || kind;
  }

  function pageStatusLabel(status) {
    if (status === "explored") return "Explorada";
    if (status === "partially_explored") return "Parcialmente explorada";
    return "Em exploracao";
  }

  function formatTime(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "agora" : date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function truncate(value, length) {
    return value.length > length ? `${value.slice(0, length - 1)}...` : value;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function fingerprintModel(model) {
    return JSON.stringify({
      sessionId: model.sessionId,
      counts: model.counts,
      nodes: model.nodes.map((node) => [node.id, node.visitCount, node.elementCount]),
      links: model.links.map((link) => [link.id, link.outcome, link.status]),
      interactions: model.interactions.map((item) => item.id),
      decisions: (model.decisions || []).map((item) => [item.id, item.status, item.resultingStateId]),
      backtracks: (model.backtracks || []).map((item) => item.id),
      functionalities: (model.functionalities || []).map((item) => [item.id, item.verificationStatus]),
      pages: (model.pageExplorations || []).map((item) => [item.pageKey, item.status]),
      history: (model.history || []).length
    });
  }

  function projectRawGraph(graph) {
    const edges = Object.values(graph.edges || {});
    const attempts = Object.values(graph.attempts || {});
    const interactions = Object.values(graph.interactions || {});
    const decisions = Object.values(graph.decisions || {});
    const backtracks = Object.values(graph.backtracks || {});
    const functionalities = Object.values(graph.functionalities || {});
    const pageExplorations = Object.values(graph.pageExplorations || {});
    const functionalityChecks = [...(graph.functionalityChecks || [])];
    const links = edges.map((edge) => {
      const action = edge.action || {};
      const attempt = (graph.attempts || {})[edge.attemptId];
      const origin = resolveOrigin(action);
      return {
        id: edge.id,
        attemptId: edge.attemptId,
        decisionId: edge.decisionId,
        sourceId: edge.fromStateId,
        targetId: edge.toStateId,
        label: actionLabel(action),
        origin,
        outcome: edge.outcome,
        status: attempt && attempt.status ? attempt.status : origin === "automated" ? "executed" : "observed",
        actionType: action.actionType || "action",
      eventType: action.eventType,
      selector: action.selector || "",
      selectorType: action.selectorType || "css",
      risk: action.risk || "low",
      decisionReason: action.decisionReason,
      policy: action.policy,
      metadata: action.interactionMetadata,
      createdAt: edge.createdAt
      };
    });
    const nodes = Object.values(graph.states || {}).map((state) => {
      const signature = state.canonical && state.canonical.signature ? state.canonical.signature : { route: "", title: "", elements: [] };
      return {
        id: state.id,
        label: stateLabel(state.id),
        title: signature.title || signature.route || state.id,
        route: signature.route || "",
        depth: state.depth || 0,
        visitCount: state.visitCount || 0,
        elementCount: (signature.elements || []).length,
        incomingCount: links.filter((link) => link.targetId === state.id).length,
        outgoingCount: links.filter((link) => link.sourceId === state.id).length,
        isRoot: state.id === graph.rootStateId,
        isFrontier: (graph.frontier || []).includes(state.id),
        elements: (signature.elements || []).map((item, index) => ({
          id: `${state.id}-element-${index + 1}`,
          tag: item.tag || "",
          role: item.role || "",
          label: item.accessibleName || item.text || item.role || item.tag || "element",
          text: item.text || "",
          accessibleName: item.accessibleName || "",
          context: item.context || "",
          visible: Boolean(item.visible),
          clickable: Boolean(item.clickable),
          editable: Boolean(item.editable),
          enabled: item.enabled !== false,
          state: item.state || {}
        }))
      };
    });
    return {
      sessionId: graph.sessionId,
      canonicalizationVersion: graph.canonicalizationVersion,
      rootStateId: graph.rootStateId,
      nodes,
      links,
      attempts: attempts.map((attempt) => toViewAttempt(attempt)),
      interactions: interactions.map((interaction) => ({
        id: interaction.id,
        sequence: interaction.sequence || 0,
        kind: interaction.kind,
        fromStateId: interaction.fromStateId,
        toStateId: interaction.toStateId,
        edgeId: interaction.edgeId,
        decisionId: interaction.decisionId,
        label: actionLabel(interaction.action || {}),
        origin: resolveOrigin(interaction.action || {}),
        status: interaction.status,
        outcome: interaction.outcome,
        eventType: interaction.eventType,
        metadata: interaction.metadata,
        createdAt: interaction.createdAt
      })),
      decisions: decisions.map((decision) => ({
        id: decision.id,
        sequence: decision.sequence,
        decisionNodeId: decision.decisionNodeId,
        decisionPointStateId: decision.decisionPointStateId,
        actor: decision.actor || "system",
        policy: decision.policy,
        rationale: decision.rationale,
        label: actionLabel(decision.selectedAction || {}),
        status: decision.status,
        outcome: decision.outcome,
        attemptId: decision.attemptId,
        edgeId: decision.edgeId,
        interactionId: decision.interactionId,
        resultingStateId: decision.resultingStateId,
        alternativeCount: (decision.alternatives || []).length,
        selectedAlternativeCount: (decision.alternatives || []).filter((alternative) => alternative.selection === "selected").length,
        alternatives: decision.alternatives || [],
        createdAt: decision.createdAt
      })),
      backtracks: backtracks.map((backtrack) => ({ ...backtrack })),
      history: [...(graph.history || [])].sort((left, right) => left.sequence - right.sequence),
      functionalities: functionalities.map((functionality) => ({ ...functionality, stateIds: [...(functionality.stateIds || [])] })),
      pageExplorations: pageExplorations.map((page) => ({
        ...page,
        stateIds: [...(page.stateIds || [])],
        functionalityIds: [...(page.functionalityIds || [])],
        verifiedFunctionalityIds: [...(page.verifiedFunctionalityIds || [])],
        unverifiedFunctionalityIds: [...(page.unverifiedFunctionalityIds || [])]
      })),
      functionalityChecks,
      pageHistory: [...(graph.pageHistory || [])],
      decisionTree: graph.decisionTree || { rootNodeId: "", currentNodeId: "", nodes: {} },
      coverage: graph.coverage || {
        discoveredStateIds: Object.keys(graph.states || {}),
        observedStateIds: [],
        executedStateIds: [],
        observedEdgeIds: [],
        executedEdgeIds: [],
        elementIds: Object.keys(graph.elements || {}),
        interactionIds: Object.keys(graph.interactions || {}),
        decisionIds: decisions.map((decision) => decision.id),
        backtrackIds: backtracks.map((backtrack) => backtrack.id),
        functionalityIds: functionalities.map((functionality) => functionality.id),
        verifiedFunctionalityIds: functionalities.filter((functionality) => functionality.verificationStatus === "verified").map((functionality) => functionality.id),
        pageKeys: pageExplorations.map((page) => page.pageKey),
        exploredPageKeys: pageExplorations.filter((page) => page.status === "explored").map((page) => page.pageKey),
        routeKeys: [],
        frontierStateIds: graph.frontier || [],
        repeatedStateVisits: 0,
        noChangeEdges: 0,
        blockedAttempts: 0,
        failedAttempts: 0,
        observationCount: (graph.history || []).filter((entry) => entry.type === "observation").length,
        decisionCount: decisions.length,
        backtrackCount: backtracks.length,
        functionalityCheckCount: functionalityChecks.length
      },
      counts: {
        states: nodes.length,
        transitions: links.length,
        attempts: attempts.length,
        elements: Object.keys(graph.elements || {}).length,
        interactions: interactions.length,
        functionalities: functionalities.length,
        verifiedFunctionalities: functionalities.filter((functionality) => functionality.verificationStatus === "verified").length,
        pages: pageExplorations.length,
        cycles: (graph.cycles || []).length,
        frontier: (graph.frontier || []).length
      }
    };
  }

  function toViewAttempt(attempt) {
    const action = attempt.action || {};
    return {
      id: attempt.id,
      fromStateId: attempt.fromStateId,
      toStateId: attempt.toStateId,
      edgeId: attempt.edgeId,
      decisionId: attempt.decisionId,
      label: actionLabel(action),
      origin: resolveOrigin(action),
      status: attempt.status,
      outcome: attempt.outcome,
      actionType: action.actionType || "action",
      selector: action.selector || "",
      selectorType: action.selectorType || "css",
      risk: action.risk || "low",
      reason: attempt.reason,
      eventType: action.eventType,
      createdAt: attempt.createdAt
    };
  }

  function resolveOrigin(action) {
    if (action.origin) return action.origin;
    return action.actionType === "observation" ? "passive" : "automated";
  }

  function actionLabel(action) {
    return action.label || action.eventType || action.actionType || "transicao";
  }

  function stateLabel(id) {
    const match = String(id).match(/_(\d+)$/);
    return match ? `S${Math.max(0, Number(match[1]) - 1)}` : String(id);
  }
})();
