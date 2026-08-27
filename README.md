# MCP Map Web

PoC em TypeScript para mapear automaticamente elementos visiveis e interativos de paginas web dinamicas usando Playwright. O resultado e um JSON estruturado pensado para servir como camada de percepcao para uma IA de testes exploratorios.

Esta primeira versao tambem expoe um servidor MCP leve com a ferramenta `map_web_page`, para que agentes possam solicitar o mesmo mapeamento sem depender diretamente do CLI.

O projeto agora tambem inclui uma alternativa academica open-source sem Playwright: observacao por Chrome DevTools Protocol (CDP), usando um Chromium aberto com `--remote-debugging-port`. A abordagem Playwright continua existindo como baseline para comparacao.

## O que a PoC faz

### Motor Playwright

- Recebe uma URL publica sem login.
- Abre a pagina com Chromium via Playwright.
- Aguarda o carregamento inicial.
- Extrai elementos visiveis e interativos.
- Gera seletores sugeridos priorizando acessibilidade.
- Monitora alteracoes dinamicas por DOM, URL, titulo e ARIA snapshot.
- Clica de forma conservadora em alguns elementos seguros.
- Registra historico de mudancas de estado.
- Gera JSON claro para agentes de testes exploratorios.

### Motor CDP sem Playwright

- Funciona sem Playwright e sem automacao externa do navegador.
- Observa paginas publicadas por meio do Chrome DevTools Protocol nativo do Chromium.
- Nao exige extensao nem configuracao manual de dominios.
- Usa `Runtime.evaluate` via CDP para executar leitura do DOM na aba observada.
- Faz snapshots periodicos, por padrao a cada 500 ms.
- Gera JSON com `source: "chromium-cdp"` para comparacao com o JSON `source: "playwright"`.
- Nao executa cliques automaticos na v1; a interacao e manual e a observacao e passiva.

## Metodologia de mapeamento

Do ponto de vista metodologico, esta PoC realiza uma observacao instrumentalizada e longitudinal do estado de uma interface web. Ela nao produz apenas uma captura estatica inicial. O processo abre um navegador real, coleta o estado inicial da tela, injeta mecanismos de observacao, acompanha transicoes de estado e persiste evidencias estruturadas para posterior analise por uma IA de testes exploratorios.

### Unidade de observacao

A unidade principal observada e o estado da tela. Cada estado representa uma leitura estruturada da interface em um determinado instante e inclui:

- URL atual.
- Titulo da pagina.
- Snapshot de acessibilidade.
- Lista de elementos visiveis e interativos.
- Posicoes aproximadas dos elementos.
- Seletores sugeridos para uso posterior em testes.
- Contexto semantico dos elementos, como header, menu, formulario, modal, tabela ou conteudo principal.
- Hash estrutural do estado.
- Logs e mudancas detectadas.

Essa captura e montada no nucleo do mapper, principalmente em `src/core/mapper.ts`, pela funcao `capturePageState`.

### Instrumentacao com Playwright

O Playwright funciona como instrumento de coleta. Ele controla um navegador Chromium real e permite observar a pagina como um usuario ou agente automatizado faria.

As principais APIs usadas sao:

- `chromium.launch(...)`: abre o Chromium, em modo visivel ou headless.
- `browser.newContext(...)`: cria um contexto isolado de navegacao.
- `context.newPage(...)`: abre a aba inicial.
- `page.goto(...)`: navega ate a URL observada.
- `page.waitForLoadState(...)`: aguarda carregamento inicial e estabilizacao.
- `page.evaluate(...)`: executa codigo dentro da pagina para extrair DOM, atributos e estados.
- `page.addInitScript(...)`: injeta codigo de observacao antes ou durante o carregamento.
- `page.locator(...)`: localiza elementos para snapshots ARIA, exploracao e acoes.
- `page.screenshot(...)`: captura screenshot opcional.
- `context.on("page", ...)`: detecta novas abas e popups.
- `page.goBack(...)`: tenta voltar quando a aba ativa sai para um dominio externo.

Na arquitetura da PoC, Playwright e o mecanismo de observacao e automacao; MCP e a camada que expoe esse mecanismo para agentes.

### Extracao dos elementos

A extracao acontece em `src/core/extractor.ts`. O sistema usa `page.evaluate(...)` para executar um script dentro do DOM da pagina e procurar elementos relevantes para testes exploratorios, como:

- `button`.
- `a[href]`.
- `input`.
- `textarea`.
- `select`.
- Elementos com `role`.
- Elementos com `aria-label`.
- Elementos com `aria-expanded`.
- Headings.
- Dialogs.
- Elementos com `data-testid`, `data-test` ou `data-qa`.

Para cada elemento, o processo calcula ou infere:

- Tag HTML.
- Texto visivel.
- Role explicita ou inferida.
- Accessible name aproximado.
- `aria-label`.
- `id`.
- Classe.
- Tipo do elemento.
- Posicao via `getBoundingClientRect()`.
- Visibilidade via `getComputedStyle()`.
- Se parece clicavel.
- Se parece editavel.
- Se esta habilitado.
- Contexto semantico por ancestrais, como `header`, `main`, `form`, `modal`, `menu` ou `table`.

Assim, a pagina visual e dinamica e convertida em um modelo observavel da interface, sem depender apenas de HTML bruto.

### Seletores como evidencia reutilizavel

Depois de extrair os elementos, o sistema sugere seletores pensando em testes Playwright futuros. A prioridade esta em `src/core/selectors.ts` e segue esta ordem:

1. `data-testid`, `data-test`, `data-qa`.
2. `getByRole(role, { name })`.
3. `getByLabel(...)`.
4. `getByPlaceholder(...)`.
5. `getByText(...)`.
6. `id` estavel.
7. CSS estrutural.
8. XPath como fallback.

Com isso, o JSON nao serve apenas para descrever a pagina. Ele tambem oferece evidencias reutilizaveis para uma IA gerar testes automatizados com seletores mais robustos.

### Deteccao de mudancas

Para observar comportamento dinamico, o sistema injeta um `MutationObserver` usando `page.addInitScript(...)`. Esse observador registra:

- Alteracoes de atributos.
- Insercao e remocao de nos.
- Mudancas de texto.
- Mudancas por `history.pushState`.
- Mudancas por `history.replaceState`.
- Eventos `popstate`.

No modo `watch`, a cada ciclo de observacao, a PoC compara:

- URL anterior e URL atual.
- Titulo anterior e titulo atual.
- Hash do estado anterior e hash do novo estado.
- Elementos adicionados e removidos.
- Mudancas no snapshot ARIA.
- Sinais de modal, menu, aba, mensagem, tabela ou lista.

A classificacao dessas transicoes fica em `src/core/change-detector.ts`. Exemplos de tipos de mudanca sao `route_changed`, `modal_opened`, `menu_expanded`, `tab_changed`, `message_changed`, `table_or_list_updated`, `dom_changed` e `external_navigation_detected`.

### Modo watch como observacao longitudinal

No modo `watch`, o sistema faz coletas repetidas em um intervalo definido por `pollIntervalMs`.

Exemplo:

```powershell
npm.cmd run watch -- --url https://academybugs.com/ --output artifacts/map.json --poll-interval-ms 500
```

Nesse exemplo, a cada 500 ms o sistema verifica se o estado observavel da interface mudou. Quando detecta uma mudanca relevante, ele:

- Captura novo estado.
- Compara com o estado anterior.
- Registra uma transicao.
- Atualiza `artifacts/map.json`.
- Grava o log em `artifacts/map.log`.
- Cria ou atualiza um JSON por URL em `artifacts/pages/`.

Esse comportamento faz o `watch` funcionar como um pequeno estudo de eventos de interface ao longo do tempo.

O `watch` tambem constroi `explorationGraph`. Mudancas observadas entram como transicoes com origem `passive`; eventos de ponteiro, clique, foco, teclado, entrada, alteracao e submissao observados na pagina sao preservados como interacoes `manual`. Por padrao, texto de campos nao sensiveis tambem e preservado para avaliacao funcional; campos sensiveis sao mascarados. Para registrar apenas estrutura e comprimento, use `--capture-input-values false`.

Exemplo com historico detalhado sem persistir texto de entrada:

```bash
npm run watch -- --url https://example.com --capture-input-values false --output artifacts/live-map.json
```

Durante essa coleta, o grafo deriva uma memoria de funcionalidades por pagina a partir dos elementos acionaveis e editaveis. Cada funcionalidade comeca como `unverified`; quando uma interacao humana ou acao autorizada e associada ao elemento, um registro append-only em `functionalityChecks` marca a funcionalidade como `verified`. Ao mudar de rota, `pageExplorations` salva o status da pagina anterior (`explored` ou `partially_explored`) e inicia a nova pagina como `in_progress`. Essa verificacao representa cobertura de exercicio da interacao, nao uma garantia de ausencia de defeitos.

### Visualizacao do grafo

O grafo pode ser demonstrado em uma interface local interativa. O visualizador aceita qualquer JSON produzido pelos caminhos internos que contenha `explorationGraph`, incluindo Playwright ativo, `watch`, Chromium CDP e observador da extensao:

```bash
npm run graph:view -- --input artifacts/map.json
npm run graph:view -- --input artifacts/live-map.json
npm run graph:view -- --input artifacts/cdp-map.json
npm run graph:view -- --input artifacts/extension-map.json
```

Abra a URL exibida no terminal. A interface mostra estados, transicoes, elementos canonicos, tentativas e interacoes. As cores distinguem origem automatica, manual e passiva; o tracejado indica transicoes sem mudanca. O arquivo e lido novamente a cada ciclo, permitindo acompanhar um JSON enquanto o modo `watch` ou o observador da extensao ainda esta ativo.

Tambem e possivel carregar outro JSON pelo botao `Abrir JSON` da interface. O visualizador nao modifica o artefato de entrada.

### Tratamento de abas e redirecionamentos

Quando uma interacao abre nova aba ou popup, o Playwright detecta isso com:

```ts
context.on("page", ...)
```

Se a nova aba pertence a mesma origem do site observado, o sistema passa a acompanhar essa aba. Se a nova aba ou a aba atual aponta para dominio externo, a politica padrao `ignore` registra o evento e evita mapear o conteudo externo.

Com `--external-navigation-policy ignore`, o comportamento e:

- Registrar o redirecionamento externo no log.
- Registrar o evento no historico JSON.
- Nao mapear o conteudo externo.
- Fechar a aba externa quando ela abre como popup.
- Tentar voltar para a URL anterior quando a aba ativa e redirecionada para fora.

As politicas alternativas sao `follow`, para mapear tambem o dominio externo, e `stop`, para encerrar a observacao ao detectar saida externa.

### Seguranca experimental

A exploracao automatica usa filtros conservadores em `src/core/safety.ts`. O sistema evita clicar em elementos com termos associados a acoes perigosas, como:

- `delete`.
- `remove`.
- `checkout`.
- `payment`.
- `comprar`.
- `pagar`.
- `excluir`.
- `confirmar`.
- `finalizar`.
- `enviar`.

No modo `watch`, a interacao e manual e o sistema apenas observa. Na exploracao automatica, antes de um clique real, Playwright executa `locator.click({ trial: true })` para validar se o clique e tecnicamente possivel.

### Papel do MCP

O MCP nao e o mecanismo de navegacao. A navegacao e a observacao sao feitas pelo Playwright. O MCP serve como interface padronizada para agentes chamarem o sistema.

O servidor MCP expoe ferramentas para o motor Playwright:

- `map_web_page`: executa uma analise pontual e retorna o JSON.
- `watch_web_page`: abre o navegador, observa por tempo limitado e retorna o estado final.
- `compare_mapping_outputs`: compara JSONs gerados pelo Playwright e pelo mapeador alternativo.

Em termos metodologicos: Playwright e o instrumento de coleta; MCP e a interface experimental pela qual agentes solicitam e consomem a coleta. Todos os caminhos internos constroem a mesma memoria de sessao. O grafo mantem estados, transicoes, tentativas, eventos e elementos observados, distinguindo as origens `automated`, `manual` e `passive` para uso futuro por um agente inteligente.

### Resumo metodologico

A metodologia pode ser resumida em dez etapas:

1. Inicializar um navegador real e um contexto isolado.
2. Navegar ate a URL-alvo.
3. Instrumentar a pagina com observadores de DOM e rota.
4. Capturar o estado inicial estruturado.
5. Extrair elementos relevantes e seus atributos semanticos.
6. Gerar seletores robustos para testes futuros.
7. Observar mudancas por polling e eventos instrumentados.
8. Classificar transicoes de estado.
9. Persistir mapa atual, logs e mapas por URL.
10. Proteger a observacao contra saida nao controlada para sites externos.

A principal limitacao e que a percepcao ainda e heuristica. A PoC observa DOM, acessibilidade, URL e alguns sinais visuais, e ja registra estados, transicoes, eventos, elementos e tentativas no grafo de sessao. Para evoluir para uma ferramenta mais robusta, os proximos passos sao adicionar politicas por dominio, busca pela fronteira do grafo, retrocesso e geracao automatica de casos de teste a partir das memorias.

## Estrutura

```text
AGENTS.md
README.md
docs/
  SDD_MESTRADO.md
src/
  cli.ts
  compare.ts
  extension-build.ts
  mcp-server.ts
  observer-server.ts
  core/
    change-detector.ts
    explorer.ts
    extractor.ts
    mapper.ts
    safety.ts
    selectors.ts
    types.ts
  extension/
    background.ts
    content-script.ts
    manifest.json
    page-bridge.ts
    popup.html
    popup.ts
  observer/
    collector.ts
    comparison.ts
tests/
```

## Instalacao

```bash
npm install
```

Se estiver no PowerShell e o shim `npm.ps1` estiver bloqueado, use:

```bash
npm.cmd install
```

Se o Playwright ainda nao tiver navegador instalado:

```bash
npx playwright install chromium
```

## Execucao via CLI

```bash
npm run map -- --url https://example.com --max-interactions 8 --depth 1 --screenshots false
```

Com arquivo de saida:

```bash
npm run map -- --url https://example.com --output artifacts/example-map.json
```

## Modo watch interativo

Use este modo quando quiser abrir um navegador visivel, interagir manualmente com a pagina e ver o JSON sendo atualizado enquanto a interface muda.

```bash
npm run watch -- --url https://example.com
```

No PowerShell deste ambiente:

```powershell
npm.cmd run watch -- --url https://example.com
```

Por padrao, o arquivo atualizado fica em:

```text
artifacts/live-map.json
```

Quando voce passa `--output artifacts/map.json`, o modo watch tambem cria:

```text
artifacts/map.log
artifacts/pages/index.json
artifacts/pages/<mapa-por-url>.json
```

Ou seja, este comando continua valido e agora gera log e mapas por URL:

```powershell
npm.cmd run watch -- --url https://academybugs.com/ --output artifacts/map.json --poll-interval-ms 500
```

Voce nao precisa adicionar `--external-navigation-policy ignore`, porque `ignore` ja e o padrao.

Para controlar o tempo e a frequencia:

```powershell
npm.cmd run watch -- --url https://example.com --duration-ms 120000 --poll-interval-ms 500 --output artifacts/live-map.json
```

Por padrao, se uma interacao abrir uma nova aba do mesmo site, o observador passa a acompanhar essa nova aba. Se abrir um dominio externo, ele registra o evento no JSON e nos logs, mas nao mapeia o conteudo externo.

Politicas para dominios externos:

```powershell
# Padrao: registra e ignora o conteudo externo
npm.cmd run watch -- --url https://seu-site.com --external-navigation-policy ignore

# Segue e mapeia tambem o site externo
npm.cmd run watch -- --url https://seu-site.com --external-navigation-policy follow

# Para a observacao ao detectar saida para dominio externo
npm.cmd run watch -- --url https://seu-site.com --external-navigation-policy stop
```

Com `ignore`, se a aba ativa navegar para um dominio externo, o watch registra o redirecionamento externo no log/JSON e tenta voltar para a URL anterior do site observado. Se o externo abrir em nova aba, essa aba externa e fechada e a observacao continua na pagina original.

Sequencia para testar:

1. Rode o comando `watch`.
2. Espere o Chromium abrir.
3. Interaja com a pagina normalmente.
4. Observe o terminal indicando atualizacoes.
5. Abra ou monitore `artifacts/live-map.json`.
6. Pare com `Ctrl+C` ou feche o navegador.

## Modo CDP sem Playwright

Use este modo quando quiser observar um site ja publicado sem Playwright e sem extensao. O projeto abre Chrome, Edge ou Chromium com o protocolo nativo Chrome DevTools Protocol habilitado por `--remote-debugging-port`, e o watcher se conecta a essa aba para extrair o DOM a cada intervalo.

### Configuracao dos navegadores

Os caminhos locais podem ser mantidos em `config/browser-paths.json`. O repositorio inclui `config/browser-paths.example.json` como modelo, e o arquivo local e ignorado pelo Git.

```json
{
  "chrome": "/usr/bin/google-chrome",
  "edge": "/usr/bin/microsoft-edge",
  "chromium": "/usr/bin/chromium"
}
```

O detector usa esta prioridade: `--browser-path`, `CHROME_PATH`/`EDGE_PATH`, `config/browser-paths.json` e caminhos padrao do sistema. Para usar outro arquivo de configuracao, defina `BROWSER_PATHS_FILE`.

### 1. Abra o Chromium observado

```bash
npm run observer:chromium -- --url https://projects.ultimateqa.com/
```

Esse comando nao usa Playwright para automatizar a pagina. Ele apenas abre Chrome, Edge ou Chromium com:

```text
--remote-debugging-port=9222
```

e um perfil isolado em:

```text
artifacts/observer-browser-profile
```

### 2. Inicie o watch CDP

```bash
npm run observer:watch -- --url https://projects.ultimateqa.com/ --output artifacts/ultimateqa-cdp-map.json --poll-interval-ms 500
```

O watcher atualiza:

```text
artifacts/ultimateqa-cdp-map.json
artifacts/ultimateqa-cdp-map.log
artifacts/cdp-pages/index.json
artifacts/cdp-pages/<mapa-por-url>.json
```

Quando o watcher recebe o snapshot inicial ou uma mudanca relevante, o terminal mostra uma linha com URL, total de elementos, delta de elementos e redirecionamento quando houver.

O JSON CDP tambem contem `explorationGraph`, com transicoes `observation/passive`, memoria agregada dos elementos vistos e memoria de funcionalidades por pagina. Como o CDP e passivo, ele nao registra cliques automaticos; cliques manuais observados pelo CDP podem gerar `functionalityChecks` verificados quando o alvo e correlacionado com o mapa atual.

O CDP preserva em `explorationGraph.interactions` a ordem dos eventos, o alvo, coordenadas, area de clique, botao e quantidade de cliques, modificadores, teclado, entradas e o rastro de eventos. Use `--capture-input-values false` para nao persistir texto nao sensivel.

O historico detalhado agora tambem pode conter `decisions`, `decisionTree`, `history`, `backtracks`, `coverage`, `functionalities`, `pageExplorations`, `functionalityChecks` e `pageHistory`. Consulte [o modelo de decisoes e cobertura](docs/DECISION_HISTORY.md) para a distincao entre o grafo de estados, a arvore temporal de decisoes, a memoria por pagina e as projecoes de cobertura.

### 3. Compare Playwright vs CDP

Depois de gerar um mapa Playwright e um mapa CDP:

```powershell
npm.cmd run compare -- --playwright artifacts/map.json --cdp artifacts/ultimateqa-cdp-map.json --output artifacts/comparison.json
```

O comparador resume:

- elementos comuns;
- elementos vistos apenas pelo Playwright;
- elementos vistos apenas pelo CDP;
- quantidade de mudancas de estado;
- quantidade de candidatos de teste.

## Execucao via MCP

Inicie o servidor:

```bash
npm run mcp
```

Exemplo de entrada da ferramenta `map_web_page`:

```json
{
  "url": "https://example.com",
  "maxInteractions": 8,
  "depth": 1,
  "screenshots": false,
  "headless": true,
  "timeoutMs": 30000
}
```

Tambem existe a ferramenta MCP `watch_web_page`. Ela abre um browser visivel e observa por um tempo limitado, atualizando um arquivo se `outputPath` for informado:

```json
{
  "url": "https://example.com",
  "durationMs": 60000,
  "pollIntervalMs": 1000,
  "externalNavigationPolicy": "ignore",
  "outputPath": "artifacts/live-map.json",
  "logPath": "artifacts/live-map.log",
  "pageMapDir": "artifacts/pages",
  "writePageMaps": true,
  "headless": false,
  "screenshots": false,
  "captureInputValues": true
}
```

Veja `.mcp.example.json` para um exemplo de configuracao deste servidor e do Playwright MCP oficial.

Ferramentas MCP adicionais para a extensao:

```json
{
  "host": "127.0.0.1",
  "port": 4370,
  "outputPath": "artifacts/extension-map.json",
  "allowedOrigins": ["https://example.com"]
}
```

Use `start_extension_observer_server` para iniciar o collector, carregue a extensao no navegador, autorize o dominio e depois consulte `get_extension_observer_state`.

O estado retornado pela extensao inclui `explorationGraph`, mesmo quando a sessao teve apenas o snapshot inicial. Eventos de interacao sao armazenados na memoria, e snapshots diferentes criam transicoes observacionais.

## Exemplo resumido de JSON

```json
{
  "url": "https://example.com",
  "analyzedAt": "2026-05-22T12:00:00.000Z",
  "initialState": {
    "url": "https://example.com/",
    "title": "Example Domain",
    "elements": []
  },
  "actionsAvailable": [],
  "stateChanges": [],
  "currentState": {
    "url": "https://example.com/",
    "title": "Example Domain",
    "elements": []
  },
  "testCandidates": [],
  "artifacts": {
    "screenshots": []
  },
  "logs": []
}
```

## Viabilidade tecnica

Isso e tecnicamente possivel com Playwright e MCP. Playwright fornece navegacao real, locators robustos, inspecao do DOM, bounding boxes, snapshots ARIA, screenshots, eventos de console, controle de timeout e automacao de interacoes. O MCP ajuda a expor esse processo como ferramenta padronizada para agentes.

O Playwright MCP oficial tambem e util quando um agente precisa controlar o browser diretamente por snapshots de acessibilidade. Esta PoC faz algo complementar: gera um artefato JSON persistente, compacto e orientado a testes exploratorios.

A alternativa por extensao tambem e tecnicamente possivel sem Playwright porque usa primitivas padronizadas do proprio navegador. Ela e mais adequada para observacao passiva em tempo real de sites ja publicados. Em contrapartida, ela nao controla o navegador nem possui a mesma capacidade de automacao, isolamento e screenshots do Playwright.

## Limitacoes da PoC

- Nao faz login nem manipula credenciais.
- Nao entende regras de negocio da aplicacao.
- Accessible name e role sao inferidos em modo best-effort.
- Mudancas visuais complexas podem nao aparecer como DOM relevante.
- Shadow DOM fechado, canvas e iframes cross-origin exigem tratamento adicional.
- A exploracao automatica e propositalmente conservadora.
- A extensao nao consegue inspecionar conteudo protegido por politicas do navegador, como iframes cross-origin.
- A extensao depende de instalacao local em modo desenvolvedor e autorizacao do dominio.

## Proximos passos

- Adicionar suporte a `storageState` para apps autenticados.
- Criar politicas por dominio para acoes permitidas e bloqueadas.
- Persistir mapas por rota e comparar versoes ao longo do tempo.
- Integrar traces, rede e console em uma linha do tempo unica.
- Adicionar uma camada de agente que consome o JSON e gera testes Playwright.
- Evoluir a extensao para gerar arvore temporal de decisoes e metricas comparativas de cobertura.
- Criar fixture academica para comparar quantitativamente Playwright vs extensao local.
- Usar CodeRabbit em um repositorio Git para revisar seguranca, robustez e manutencao.

## Validacao

```bash
npm run typecheck
npm test
```

Teste de navegador com fixture local:

```bash
RUN_BROWSER_TESTS=1 npm run test:browser
```

Teste MCP via stdio com fixture local:

```bash
RUN_MCP_TESTS=1 npx vitest run tests/mcp-server.integration.test.ts
```
