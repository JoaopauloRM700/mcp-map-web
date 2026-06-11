# SDD - Agente Exploratorio para Mapeamento e Testes de Interfaces Web Dinamicas

## 1. Identificacao do documento

**Titulo do projeto:** Agente inteligente para mapeamento dinamico, exploracao e avaliacao de interfaces web.

**Tipo de documento:** SDD - Software/System Design Document.

**Versao:** 0.1.

**Base tecnica atual:** PoC `mcp-map-web`, desenvolvida em TypeScript com Playwright, servidor MCP e uma alternativa observacional por Chrome DevTools Protocol.

**Objetivo do documento:** definir um planejamento de pesquisa e desenvolvimento para evoluir a PoC atual em direcao a um projeto de mestrado, com foco em testes exploratorios automatizados, sensibilidade ao contexto da interface e medicao de cobertura exploratoria.

## 2. Resumo executivo

O projeto atual implementa uma camada de percepcao para interfaces web dinamicas por dois instrumentos complementares. O primeiro usa Playwright para abrir um navegador real, automatizar interacoes seguras, capturar elementos visiveis e monitorar mudancas. O segundo usa o Chrome DevTools Protocol (CDP) nativo do Chromium, via `--remote-debugging-port`, para observar passivamente uma aba aberta, extrair estados periodicos da interface e atualizar um JSON em tempo real sem extensao e sem Playwright.

Para um projeto de mestrado, a proposta e evoluir essa PoC para uma arquitetura de agente exploratorio. O agente deve observar a interface, construir um modelo formal de estados e acoes, decidir proximas interacoes, detectar anomalias, medir cobertura e gerar evidencias reprodutiveis. O sistema deixa de ser apenas um mapeador dinamico e passa a operar como um ciclo experimental completo:

```text
perceber -> decidir -> executar -> observar mudanca -> avaliar -> atualizar memoria -> medir cobertura -> relatar
```

O diferencial academico esta em combinar mapeamento estrutural da interface, grafo de estados, politicas de decisao e oraculos de teste para realizar exploracao sensivel ao contexto em paginas web modernas.

Uma contribuicao adicional da PoC atual e permitir comparacao entre instrumentos de percepcao: automacao controlada via Playwright e observacao passiva via CDP. Essa comparacao apoia a discussao metodologica sobre cobertura, intrusividade, reproducibilidade e validade externa em sites ja publicados.

## 3. Contexto e problema de pesquisa

Aplicacoes web modernas sao altamente dinamicas. Menus, modais, abas, filtros, listas, validacoes, rotas SPA e carregamentos assincronos alteram constantemente o estado da interface. Em testes exploratorios manuais, o testador interpreta essas mudancas e decide novas acoes com base no contexto. Em automacao tradicional, por outro lado, os scripts tendem a depender de caminhos predefinidos.

O problema investigado e como um agente pode explorar uma interface web dinamica de forma segura, contextual e mensuravel, mantendo memoria dos estados visitados e produzindo evidencias que possam ser usadas para teste, reproducao e analise.

## 4. Questao de pesquisa

**Questao principal:** como construir um agente exploratorio capaz de mapear, navegar e avaliar interfaces web dinamicas, utilizando percepcao estrutural da interface, memoria em grafo e politicas de decisao para maximizar cobertura exploratoria e identificar anomalias?

Questoes secundarias:

- Como representar estados de interface e transicoes de maneira formal e comparavel?
- Como selecionar a proxima acao exploratoria de forma segura e justificavel?
- Quais metricas permitem medir cobertura exploratoria em interfaces dinamicas?
- Quais oraculos simples sao suficientes para detectar anomalias relevantes durante a exploracao?
- Em que medida LLMs, agentes multiagente ou abordagens hibridas melhoram a exploracao em relacao a heuristicas deterministicas?
- Quais diferencas de cobertura e fidelidade aparecem ao comparar percepcao via Playwright e percepcao passiva via CDP?

## 5. Objetivos

### 5.1 Objetivo geral

Projetar e avaliar uma arquitetura de agente inteligente para testes exploratorios em ambiente web, capaz de mapear estados dinamicos da interface, decidir acoes de navegacao, registrar uma arvore ou grafo de decisao, medir cobertura e produzir evidencias reutilizaveis em testes futuros.

### 5.2 Objetivos especificos

- Formalizar o conceito de estado de interface como unidade observavel.
- Representar a exploracao como grafo de estados e acoes.
- Implementar uma politica inicial de decisao baseada em regras e novidade.
- Avaliar o uso de LLM como planejador ou desempate semantico.
- Definir metricas de cobertura exploratoria.
- Implementar oraculos simples de anomalias.
- Registrar trilhas reprodutiveis de exploracao.
- Gerar relatorios de exploracao e possiveis casos de teste.
- Comparar estrategias de exploracao em aplicacoes-alvo controladas.
- Comparar instrumentos de percepcao da interface, especialmente Playwright e Chromium CDP.

## 6. Escopo

### 6.1 Em escopo

- Exploracao de paginas web publicas ou ambientes controlados de teste.
- Mapeamento de elementos visiveis e interativos.
- Monitoramento de mudancas de DOM, URL, titulo e acessibilidade.
- Construcao de grafo de estados e transicoes.
- Politicas seguras para evitar acoes destrutivas.
- Medicao de cobertura exploratoria.
- Registro de logs, mapas por URL e evidencias de replay.
- Integracao por CLI e MCP.
- Observacao passiva sem Playwright por Chromium CDP.
- Avaliacao experimental em paginas controladas e aplicacao real publica.

### 6.2 Fora de escopo inicial

- Testes em ambientes de producao sem autorizacao.
- Execucao de compras, pagamentos, exclusoes ou acoes destrutivas.
- Exploracao autenticada com credenciais reais, exceto em ambiente controlado.
- Garantia completa de deteccao visual por screenshot.
- Substituicao de ferramentas completas de teste end-to-end.

## 7. Estado atual da PoC

O projeto `mcp-map-web` ja implementa os seguintes recursos:

- CLI para mapear uma URL.
- Servidor MCP com ferramentas `map_web_page` e `watch_web_page`.
- Abertura de navegador real com Playwright.
- Captura de estado inicial e estado atual.
- Extracao de elementos visiveis e interativos.
- Geracao de seletores Playwright sugeridos.
- Monitoramento com `MutationObserver`.
- Modo `watch` para observacao longitudinal enquanto uma pessoa interage com a pagina.
- Motor alternativo `chromium-cdp`, sem Playwright, para observacao passiva de sites publicados por Chromium com `--remote-debugging-port`.
- Comparador entre mapas gerados pelo Playwright e pelo observador CDP.
- Registro de logs e mapas por URL.
- Politica padrao para ignorar dominios externos.
- Filtro heuristico de acoes perigosas.

Essa base e adequada como camada de percepcao. A evolucao de mestrado deve adicionar memoria formal, agente decisor, oraculos, metricas e avaliacao experimental.

## 8. Requisitos do sistema

### 8.1 Requisitos funcionais

| ID | Requisito | Descricao |
| --- | --- | --- |
| RF-01 | Mapear estado de interface | Capturar URL, titulo, elementos, seletores, acessibilidade, contexto e estado visual aproximado. |
| RF-02 | Observar mudancas dinamicas | Detectar alteracoes de DOM, rota, titulo, modal, menu, aba, mensagem, lista e tabela. |
| RF-03 | Construir grafo de exploracao | Representar estados como nos e acoes como arestas. |
| RF-04 | Registrar caminhos | Armazenar a sequencia de acoes que levou a cada estado. |
| RF-05 | Selecionar proxima acao | Escolher a acao exploratoria com base em politica definida. |
| RF-06 | Evitar acoes perigosas | Bloquear ou exigir aprovacao para acoes destrutivas ou de alto risco. |
| RF-07 | Medir cobertura | Calcular cobertura de estados, elementos, rotas e transicoes. |
| RF-08 | Detectar anomalias | Identificar problemas como erro de console, elemento sem label, link quebrado ou modal preso. |
| RF-09 | Gerar replay | Persistir evidencias suficientes para reproduzir uma exploracao. |
| RF-10 | Gerar relatorio | Produzir relato textual da exploracao, achados, cobertura e caminhos percorridos. |
| RF-11 | Gerar testes candidatos | Transformar caminhos relevantes em specs Playwright ou cenarios Gherkin. |
| RF-12 | Observar via CDP | Conectar a uma aba Chromium por CDP, capturar snapshots periodicos e registrar mudancas sem extensao. |
| RF-13 | Comparar instrumentos | Comparar mapas gerados por Playwright e CDP em termos de elementos, estados, rotas e transicoes. |

### 8.2 Requisitos nao funcionais

| ID | Requisito | Descricao |
| --- | --- | --- |
| RNF-01 | Rastreabilidade | Cada decisao do agente deve ter justificativa e referencia ao estado observado. |
| RNF-02 | Reprodutibilidade | Execucoes devem poder ser reproduzidas a partir de logs, seletores e estados. |
| RNF-03 | Segurança | Acoes de risco devem ser bloqueadas por politica. |
| RNF-04 | Modularidade | Percepcao, decisao, execucao, oraculos, memoria e relatorio devem ser separados. |
| RNF-05 | Explicabilidade | O agente deve registrar por que escolheu cada acao. |
| RNF-06 | Extensibilidade | O sistema deve permitir novas politicas de decisao, novos oraculos e novos drivers. |
| RNF-07 | Baixo acoplamento | O modelo conceitual nao deve depender exclusivamente do Playwright. |
| RNF-08 | Baixa intrusividade | A observacao passiva deve evitar extensoes, alteracoes no site alvo e execucao de acoes automaticas. |

## 9. Arquitetura proposta

A arquitetura proposta separa o sistema em seis camadas principais:

```text
Perception -> Memory -> Policy -> Executor -> Oracle -> Reporter
```

### 9.1 Perception

Responsavel por observar a interface e converter a pagina em estado estruturado.

Componentes atuais relacionados:

- `mapper.ts`
- `extractor.ts`
- `selectors.ts`
- `change-detector.ts`
- `observer-chromium.ts`
- `observer-watch.ts`
- `cdp-watcher.ts`

Saidas principais:

- `PageState`
- `MappedElement`
- `ActionCandidate`
- `StateChange`

Na PoC atual, a camada de percepcao possui dois instrumentos:

- **Playwright perception:** controla o navegador, coleta estado, pode executar exploracao automatica conservadora e serve como baseline de automacao.
- **CDP perception:** conecta a um Chromium aberto com `--remote-debugging-port`, executa leituras via `Runtime.evaluate`, captura snapshots a cada intervalo configuravel e observa a interacao humana sem executar acoes.

O campo `source` do JSON diferencia os instrumentos, por exemplo `playwright` ou `chromium-cdp`.

### 9.2 Memory

Responsavel por persistir historico, grafo, cobertura e aprendizado entre sessoes.

Novos artefatos propostos:

- `ExplorationGraph`
- `StateNode`
- `ActionEdge`
- `CoverageReport`
- `DomainMemory`

### 9.3 Policy

Responsavel por decidir a proxima acao.

Estrategias previstas:

- Baseline heuristico.
- Busca por novidade.
- Busca em grafo.
- LLM como planejador.
- LLM como desempate semantico.
- Planejamento hibrido: grafo + heuristica + LLM.

### 9.4 Executor

Responsavel por executar a acao no navegador e registrar resultado.

Na implementacao atual, a execucao ativa usa Playwright diretamente. O observador CDP nao deve ser tratado como executor na v1, pois sua funcao e perceber o estado enquanto uma pessoa interage com a pagina. Para reduzir acoplamento, o projeto deve separar claramente driver de percepcao e driver de execucao:

```ts
interface PerceptionDriver {
  captureState(): Promise<PageState>;
  currentUrl(): string;
  title(): Promise<string>;
  source(): "playwright" | "chromium-cdp";
}
```

Para interacoes automatizadas, permanece necessaria uma interface de execucao:

```ts
interface BrowserDriver {
  goto(url: string): Promise<void>;
  evaluate<T>(fn: () => T): Promise<T>;
  click(selector: string): Promise<void>;
  screenshot(label: string): Promise<string | undefined>;
  currentUrl(): string;
  title(): Promise<string>;
}
```

Com essa separacao, o estudo pode comparar instrumentos de observacao sem exigir que todos tenham a mesma capacidade de automacao. Playwright cobre percepcao e execucao; CDP cobre percepcao passiva.

### 9.5 Oracle

Responsavel por avaliar se uma transicao ou estado apresenta indicios de problema.

Oraculos iniciais:

- Console nao deve conter erro critico.
- Elementos interativos devem ter nome acessivel.
- Links internos nao devem retornar erro.
- Clique seguro deve estabilizar a interface.
- Modal deve poder ser fechado.
- `aria-expanded` deve refletir expansao visual.
- Formularios nao devem ser submetidos sem intencao explicita.

### 9.6 Reporter

Responsavel por gerar saidas para humanos e agentes:

- Relatorio de exploracao.
- Arvore ou grafo de decisao.
- Cobertura alcancada.
- Bugs ou anomalias detectadas.
- Caminhos de replay.
- Specs Playwright candidatas.

## 10. Modelo de dados proposto

### 10.1 Estado

```ts
interface StateNode {
  id: string;
  url: string;
  title: string;
  stateHash: string;
  elements: MappedElement[];
  discoveredAt: string;
  visitCount: number;
  depth: number;
  coverageTags: string[];
}
```

### 10.2 Acao

```ts
interface ActionEdge {
  id: string;
  fromStateId: string;
  toStateId?: string;
  elementId: string;
  selector: string;
  actionType: "click" | "fill" | "select" | "navigate" | "back";
  risk: "low" | "medium" | "high";
  decisionReason: string;
  executedAt: string;
  outcome: "new_state" | "known_state" | "blocked" | "error" | "no_change";
}
```

### 10.3 Grafo

```ts
interface ExplorationGraph {
  sessionId: string;
  rootStateId: string;
  states: Record<string, StateNode>;
  edges: Record<string, ActionEdge>;
  cycles: string[][];
  frontier: string[];
  coverage: CoverageReport;
}
```

### 10.4 Cobertura

```ts
interface CoverageReport {
  uniqueStates: number;
  uniqueRoutes: number;
  interactiveElementsSeen: number;
  interactiveElementsExecuted: number;
  modalsDiscovered: number;
  menusExpanded: number;
  tabsVisited: number;
  formsObserved: number;
  blockedActions: number;
  anomaliesDetected: number;
  maxDepthReached: number;
}
```

## 11. Estrategias de decisao

### 11.1 Baseline heuristico

O baseline e uma politica sem IA forte. Ele prioriza:

- Elementos ainda nao executados.
- Menus, abas, modais e links internos.
- Acoes com menor risco.
- Caminhos com maior chance de gerar estado novo.

Vantagens:

- Simples.
- Reprodutivel.
- Barato.
- Explicavel.

Uso academico:

- Serve como linha de base para comparar estrategias com LLM ou multiagente.

### 11.2 Busca informada por novidade

O agente seleciona a acao com maior potencial de revelar estado novo. A pontuacao pode considerar:

- Elemento nunca executado.
- Contexto ainda pouco explorado.
- Rota ainda nao visitada.
- Tipo de componente ainda nao coberto.
- Profundidade da navegacao.
- Historico de sucesso de acoes semelhantes.

### 11.3 LLM como planejador

O LLM recebe o estado atual, as acoes disponiveis, o grafo parcial e as metricas de cobertura. Ele retorna a proxima acao e uma justificativa.

Entrada esperada:

```json
{
  "currentState": "...",
  "actionsAvailable": [],
  "visitedStates": [],
  "coverage": {},
  "riskPolicy": {}
}
```

Saida esperada:

```json
{
  "nextActionElementId": "el_123",
  "reason": "Abrir o menu pode revelar novas rotas internas.",
  "risk": "low"
}
```

### 11.4 Estrategia hibrida recomendada

A estrategia principal recomendada para o mestrado e hibrida:

```text
grafo de estados + heuristica de novidade + LLM para priorizacao semantica + oraculos de anomalia
```

Essa abordagem preserva rastreabilidade e reproducibilidade, ao mesmo tempo em que permite sensibilidade semantica ao contexto da interface.

## 12. Oraculos de teste

Os oraculos sao criterios usados para classificar uma situacao como suspeita ou incorreta. A primeira versao deve conter oraculos simples e explicaveis:

| ID | Oraculo | Sinal observado |
| --- | --- | --- |
| OR-01 | Erro de console | `console.error` apos acao. |
| OR-02 | Elemento sem nome acessivel | Botao, link ou input sem accessible name. |
| OR-03 | Link quebrado | Navegacao interna retorna erro 4xx/5xx. |
| OR-04 | Modal preso | Modal abre, mas nao ha acao clara de fechamento. |
| OR-05 | Acao sem resposta | Clique seguro nao gera mudanca nem justificativa. |
| OR-06 | ARIA inconsistente | `aria-expanded`, `aria-selected` ou `aria-pressed` nao acompanha mudanca observada. |
| OR-07 | Redirecionamento externo inesperado | Saida para dominio externo sem politica explicita. |
| OR-08 | Formulario inseguro | Formulario parece submeter dados sem intencao do agente. |

## 13. Metricas de avaliacao

As metricas transformam a ferramenta em experimento. As principais metricas propostas sao:

- Quantidade de estados unicos descobertos.
- Quantidade de rotas unicas visitadas.
- Quantidade de elementos interativos mapeados.
- Quantidade de elementos interativos executados.
- Quantidade de modais, menus e abas revelados.
- Profundidade maxima de exploracao.
- Tempo ate descobrir cada novo estado.
- Quantidade de ciclos detectados.
- Quantidade de acoes bloqueadas por seguranca.
- Quantidade de anomalias detectadas.
- Taxa de falsos positivos dos oraculos.
- Cobertura relativa em aplicacoes controladas com estado conhecido.
- Diferenca de elementos detectados por Playwright e CDP.
- Diferenca de transicoes detectadas por Playwright e CDP.
- Latencia media entre interacao humana e atualizacao do mapa CDP.
- Taxa de estados equivalentes entre instrumentos, medida por hash ou assinatura semantica.

## 14. Avaliacao experimental

### 14.1 Conjunto de avaliacao

O estudo deve usar aplicacoes-alvo com complexidade crescente:

1. Pagina estatica simples.
2. Pagina com menu e modal.
3. SPA com rotas internas.
4. Formulario com validacoes.
5. Tabela com filtro e paginacao.
6. Aplicacao com bugs semeados.
7. Aplicacao publica real, como validacao externa.

### 14.2 Estrategias comparadas

O experimento deve comparar pelo menos tres estrategias:

- Heuristica deterministica.
- Busca por novidade em grafo.
- Estrategia hibrida com LLM.

Em paralelo, o experimento deve comparar dois instrumentos de percepcao:

- Playwright, como baseline de automacao controlada e exploracao ativa.
- Chromium CDP, como observacao passiva em tempo real de uma aba aberta.

Opcionalmente, pode incluir:

- Agente multiagente com Crew AI.
- Agente multimodal com DOM + screenshot.
- Agente especializado em acessibilidade.
- Agente especializado em LGPD.

### 14.3 Hipoteses

Hipotese principal:

> Um agente exploratorio hibrido, baseado em mapeamento estrutural, memoria em grafo e priorizacao semantica, descobre mais estados e anomalias do que uma estrategia heuristica simples em interfaces web dinamicas.

Hipoteses secundarias:

- A memoria em grafo reduz repeticao de caminhos e melhora cobertura.
- O uso de acessibilidade melhora a robustez dos seletores e a qualidade dos testes gerados.
- Oraculos simples conseguem detectar anomalias relevantes mesmo sem conhecimento profundo de negocio.
- O uso de LLM melhora a escolha de acoes em interfaces textualmente ricas, mas aumenta custo e variabilidade.
- A observacao por CDP reduz intrusividade e facilita validacao em sites publicados, mas tende a ter menor controle experimental do que Playwright.

## 15. Planejamento de desenvolvimento

### Fase 1 - Consolidacao da percepcao

Objetivo: estabilizar a base atual.

Entregas:

- Normalizar schema JSON.
- Melhorar identificacao de contexto.
- Expandir eventos de rede e console.
- Registrar screenshots antes/depois quando habilitado.
- Melhorar logs por sessao.
- Consolidar o watcher CDP com snapshots a cada intervalo configuravel.
- Garantir comparabilidade do campo `source` entre Playwright e CDP.

Resultado esperado:

- Mapeamento dinamico confiavel e reproduzivel.
- Dois instrumentos de percepcao produzindo JSONs comparaveis.

### Fase 2 - Grafo de estados e acoes

Objetivo: transformar historico em modelo formal de exploracao.

Entregas:

- Implementar `ExplorationGraph`.
- Criar `StateNode` e `ActionEdge`.
- Detectar ciclos.
- Registrar caminhos ate cada estado.
- Persistir grafo em JSON.

Resultado esperado:

- Arvore/grafo de decisao salvo por sessao.

### Fase 3 - Metricas de cobertura

Objetivo: permitir avaliacao quantitativa.

Entregas:

- Implementar `CoverageReport`.
- Medir estados, rotas, elementos, transicoes e profundidade.
- Medir acoes bloqueadas e anomalias.
- Medir diferencas de cobertura entre Playwright e CDP.
- Gerar relatorio de cobertura por sessao.

Resultado esperado:

- Comparacao objetiva entre estrategias de exploracao.
- Comparacao objetiva entre instrumentos de percepcao.

### Fase 4 - Oraculos de anomalia

Objetivo: aproximar o sistema de testes exploratorios de fato.

Entregas:

- Oraculo de console error.
- Oraculo de acessibilidade basica.
- Oraculo de link quebrado.
- Oraculo de modal preso.
- Oraculo de redirecionamento externo inesperado.
- Classificacao de severidade.

Resultado esperado:

- Relatorio com achados suspeitos e evidencias.

### Fase 5 - Agente de decisao

Objetivo: substituir exploracao puramente heuristica por decisao explicavel.

Entregas:

- Baseline heuristico.
- Politica por novidade.
- LLM como planejador ou desempate.
- Justificativa textual da acao escolhida.
- Controle de risco por politica.

Resultado esperado:

- Agente capaz de escolher acoes com base no estado atual, grafo e cobertura.

### Fase 6 - Replay e geracao de testes

Objetivo: fechar o ciclo de exploracao para teste reutilizavel.

Entregas:

- Trilha reproduzivel por achado.
- Screenshots antes/depois.
- Geracao de specs Playwright candidatas.
- Geracao de relatorio textual.
- Exportacao de cenarios Gherkin opcional.

Resultado esperado:

- Achados transformaveis em testes de regressao.

## 16. Possivel uso de Crew AI

Crew AI pode ser avaliado como alternativa de arquitetura multiagente. A proposta seria dividir responsabilidades:

- Agente Perceptor: interpreta o mapa da interface.
- Agente Explorador: decide a proxima acao.
- Agente Executor: aciona o navegador.
- Agente Oraculo: avalia anomalias.
- Agente Relator: gera relatorio e testes.

Vantagem potencial:

- Separacao clara de papeis.
- Melhor organizacao de raciocinio.
- Facilidade para comparar agentes especializados.

Risco:

- Maior complexidade operacional.
- Maior custo.
- Mais variabilidade nos resultados.
- Dificuldade adicional de reproducibilidade.

Recomendacao:

- Tratar Crew AI como adendo experimental, nao como dependencia central do projeto. A arquitetura principal deve funcionar com agentes simples e politicas deterministicas antes de incorporar multiagentes.

## 17. Possivel rota alternativa: agente auditor de LGPD

O mesmo mecanismo de percepcao pode ser adaptado para auditoria de LGPD em interfaces web. Nesse caso, o agente observaria:

- Presenca de banners de cookies.
- Existencia de politicas de privacidade.
- Formularios que coletam dados pessoais.
- Campos sensiveis sem justificativa clara.
- Consentimento explicito ou implicito.
- Links para termos de uso.
- Fluxos de cadastro e opt-in.

Essa rota pode ser usada como especializacao futura, mas nao deve substituir o foco principal se o objetivo for testes exploratorios. Ela pode aparecer como aplicacao derivada da arquitetura.

## 18. Riscos e mitigacoes

| Risco | Impacto | Mitigacao |
| --- | --- | --- |
| LLM escolher acao insegura | Alto | Politica de seguranca antes da execucao. |
| Explosao do numero de estados | Alto | Limite de profundidade, hashing e equivalencia de estados. |
| Baixa reproducibilidade | Alto | Logs, replay, screenshots e seed de politica. |
| Dependencia excessiva do Playwright | Medio | Separar `PerceptionDriver` e `BrowserDriver`, mantendo CDP como instrumento alternativo de percepcao. |
| Baixa validade externa em sites ja publicados | Medio | Comparar o motor Playwright com o observador CDP sem alterar o site alvo. |
| Falsos positivos em anomalias | Medio | Separar severidade e exigir evidencia. |
| Custo de LLM | Medio | Usar baseline heuristico e LLM apenas para desempate. |
| Sites externos indesejados | Medio | Politica `ignore` por padrao. |
| Ambientes autenticados | Medio | Usar `storageState` apenas em laboratorio controlado. |

## 19. Cronograma sugerido

| Periodo | Foco | Entregas |
| --- | --- | --- |
| Mes 1 | Fundamentacao e delimitacao | Revisao bibliografica, definicao de questao de pesquisa e metricas. |
| Mes 2 | Consolidacao da PoC | Schema estavel, logs, mapas por URL, watcher CDP e documentacao. |
| Mes 3 | Grafo de estados | `ExplorationGraph`, ciclos, caminhos e persistencia. |
| Mes 4 | Cobertura e oraculos | Metricas, oraculos simples, relatorios e comparacao Playwright vs CDP. |
| Mes 5 | Politicas de decisao | Baseline, busca por novidade e justificativas. |
| Mes 6 | LLM/hibrido | Integracao opcional com LLM e comparacao com baseline. |
| Mes 7 | Replay e testes gerados | Specs Playwright candidatas e trilhas reprodutiveis. |
| Mes 8 | Avaliacao experimental | Execucao em conjunto controlado, aplicacao real e analise dos instrumentos Playwright/CDP. |
| Mes 9 | Analise de resultados | Comparacao, tabelas, discussoes e limitacoes. |
| Mes 10 | Escrita final | Dissertacao, revisao e ajustes finais. |

## 20. Criterios de sucesso

O projeto sera considerado bem-sucedido se:

- Construir um grafo de estados e acoes a partir de uma interface dinamica.
- Medir cobertura exploratoria de forma objetiva.
- Registrar caminhos reproduziveis ate estados e anomalias.
- Detectar pelo menos um conjunto definido de anomalias por oraculos simples.
- Comparar ao menos duas estrategias de exploracao.
- Comparar empiricamente Playwright e CDP como instrumentos de percepcao da interface.
- Demonstrar que a estrategia hibrida melhora cobertura ou qualidade dos achados em relacao ao baseline.
- Gerar relatorio final compreensivel para humanos e reutilizavel por agentes.

## 21. Conclusao

A PoC atual esta bem posicionada como camada de percepcao e mapeamento dinamico. Para se tornar um projeto de mestrado forte, ela deve evoluir para uma arquitetura completa de agente exploratorio, incorporando memoria em grafo, metricas de cobertura, oraculos de anomalia, decisao explicavel e replay.

A contribuicao esperada nao e apenas uma ferramenta que usa Playwright, mas uma metodologia computacional para exploracao contextual de interfaces web dinamicas, com evidencias, metricas e comparacao experimental. A inclusao do CDP fortalece essa contribuicao ao permitir discutir a diferenca entre automacao ativa e observacao passiva em navegadores reais.
