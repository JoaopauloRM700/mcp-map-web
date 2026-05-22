# MCP Map Web

PoC em TypeScript para mapear automaticamente elementos visiveis e interativos de paginas web dinamicas usando Playwright. O resultado e um JSON estruturado pensado para servir como camada de percepcao para uma IA de testes exploratorios.

Esta primeira versao tambem expoe um servidor MCP leve com a ferramenta `map_web_page`, para que agentes possam solicitar o mesmo mapeamento sem depender diretamente do CLI.

## O que a PoC faz

- Recebe uma URL publica sem login.
- Abre a pagina com Chromium via Playwright.
- Aguarda o carregamento inicial.
- Extrai elementos visiveis e interativos.
- Gera seletores sugeridos priorizando acessibilidade.
- Monitora alteracoes dinamicas por DOM, URL, titulo e ARIA snapshot.
- Clica de forma conservadora em alguns elementos seguros.
- Registra historico de mudancas de estado.
- Gera JSON claro para agentes de testes exploratorios.

## Estrutura

```text
AGENTS.md
README.md
docs/
src/
  cli.ts
  mcp-server.ts
  core/
    change-detector.ts
    explorer.ts
    extractor.ts
    mapper.ts
    safety.ts
    selectors.ts
    types.ts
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
  "screenshots": false
}
```

Veja `.mcp.example.json` para um exemplo de configuracao deste servidor e do Playwright MCP oficial.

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

## Limitacoes da PoC

- Nao faz login nem manipula credenciais.
- Nao entende regras de negocio da aplicacao.
- Accessible name e role sao inferidos em modo best-effort.
- Mudancas visuais complexas podem nao aparecer como DOM relevante.
- Shadow DOM fechado, canvas e iframes cross-origin exigem tratamento adicional.
- A exploracao automatica e propositalmente conservadora.

## Proximos passos

- Adicionar suporte a `storageState` para apps autenticados.
- Criar politicas por dominio para acoes permitidas e bloqueadas.
- Persistir mapas por rota e comparar versoes ao longo do tempo.
- Integrar traces, rede e console em uma linha do tempo unica.
- Adicionar uma camada de agente que consome o JSON e gera testes Playwright.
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
