# Extension Observer

> Legacy note: este foi o desenho anterior da alternativa sem Playwright. O fluxo operacional recomendado agora usa Chromium CDP com `observer:chromium` e `observer:watch`, sem extensao.

Este documento descreve a alternativa open-source sem Playwright para mapeamento web em tempo real.

## Objetivo

O motor `browser-extension-observer` observa uma pagina ja aberta no navegador do usuario por meio de uma extensao local em modo desenvolvedor. Ele nao controla o navegador, nao executa cliques automaticos e nao importa Playwright.

A finalidade academica e permitir comparacao com o motor Playwright atual:

- Playwright: automacao externa e navegador controlado.
- Extensao: observacao passiva dentro do navegador real do usuario.

## Componentes

- `src/extension/content-script.ts`: extrai elementos, observa DOM e eventos de interacao.
- `src/extension/page-bridge.ts`: roda no contexto principal da pagina para observar rotas SPA.
- `src/extension/background.ts`: valida configuracao e encaminha dados para o collector.
- `src/extension/popup.ts`: configura collector e origens autorizadas.
- `src/observer/collector.ts`: recebe snapshots/eventos, atualiza JSON, log e mapas por URL.
- `src/observer/comparison.ts`: compara mapas gerados por Playwright e pela extensao.

## Fluxo de dados

```mermaid
flowchart LR
  A["Pagina observada"] --> B["Content script"]
  B --> C["Background service worker"]
  C --> D["Collector local"]
  D --> E["extension-map.json"]
  D --> F["extension-map.log"]
  D --> G["extension-pages/"]
```

## APIs nativas usadas

- `document.querySelectorAll` para selecionar candidatos.
- `getBoundingClientRect` para posicao aproximada.
- `getComputedStyle` para visibilidade e sinais de clique.
- `MutationObserver` para alteracoes no DOM.
- `IntersectionObserver` para mudancas de visibilidade no viewport.
- `addEventListener` em modo capture para `click`, `focusin`, `input`, `change` e `submit`.
- `history.pushState`, `history.replaceState`, `popstate` e `hashchange` para rotas SPA.
- `chrome.runtime` e `chrome.storage.local` para comunicacao e configuracao da extensao.

## Seguranca e privacidade

- A extensao so observa origens cadastradas pelo usuario no popup.
- Valores digitados em inputs nao sao enviados.
- Campos sensiveis como senha, token, CPF, cartao, e-mail e telefone nao recebem `valueLength`.
- Iframes cross-origin nao sao inspecionados.
- Navegacoes externas aparecem como mudancas de URL, mas o collector pode rejeitar origens nao autorizadas.

## Execucao

```powershell
npm.cmd run extension:build
npm.cmd run observer:server -- --port 4370 --output artifacts/extension-map.json
```

Depois, carregue `extension-dist/` como extensao sem compactacao, autorize a origem no popup e recarregue o site observado.

## Comparacao

```powershell
npm.cmd run compare -- --playwright artifacts/map.json --extension artifacts/extension-map.json --output artifacts/comparison.json
```

O comparador usa assinaturas semanticas dos elementos, baseadas em tag, role, nome acessivel, texto, contexto e tipo. A comparacao nao prova equivalencia perfeita; ela fornece uma medida exploratoria de cobertura perceptiva entre os dois motores.
