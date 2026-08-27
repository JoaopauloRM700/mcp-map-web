# Visualizador do Grafo de Exploracao

## Objetivo

Fornecer uma demonstracao visual e reproduzivel do `explorationGraph` produzido pelos caminhos internos do projeto. O JSON continua sendo a fonte de verdade; o visualizador apenas o transforma em uma interface de inspeccao.

## Escopo da primeira versao

- Ler um `MapResult` ou um `ExplorationGraph` salvo em JSON.
- Renderizar estados como nos e transicoes como arestas direcionadas.
- Diferenciar as origens `automated`, `manual` e `passive` por cor.
- Diferenciar resultados `new_state`, `known_state` e `no_change` por estilo.
- Mostrar detalhes do estado selecionado, elementos canonicos, tentativas e interacoes.
- Alternar entre o grafo de estados e a arvore ordenada de decisoes da sessao.
- Inspecionar politica, motivo, alternativas, retrocessos e caminhos de replay.
- Inspecionar as funcionalidades inferidas de cada pagina e seu status de verificacao.
- Filtrar por origem, resultado e texto de estado.
- Permitir zoom, pan e ajuste da visualizacao.
- Atualizar automaticamente quando o arquivo servido mudar.

## Arquitetura

`src/visualizer/graph-view-model.ts` converte o contrato persistido do grafo em um modelo pequeno e seguro para a interface. `src/visualizer/server.ts` serve os arquivos estaticos e le o JSON sob demanda, portanto o modo `watch` pode ser acompanhado sem reiniciar o servidor. `src/visualizer/public/` contem a interface, sem dependencia de CDN ou de um bundler frontend.

O layout inicial e deterministico por profundidade do estado. Isso favorece a leitura do caminho desde a raiz e evita que uma nova simulacao reorganize completamente o desenho. O zoom e o pan continuam disponiveis para grafos maiores.

## Uso

```bash
npm run graph:view -- --input artifacts/live-map.json
```

Opcoes:

- `--input, -i`: JSON do mapeamento ou grafo. Obrigatorio.
- `--host`: host local. Padrao `127.0.0.1`.
- `--port`: porta HTTP. Padrao `4173`; use `0` para uma porta livre.

O endpoint `/api/graph` retorna um modelo derivado novo a cada requisicao. A pagina consulta esse endpoint periodicamente, o que permite acompanhar a construcao do grafo enquanto `npm run watch` ou o observador da extensao atualiza o arquivo.

## Duas projecoes

`Grafo de estados` mostra a memoria consolidada: estados canonicos podem ser reutilizados por caminhos diferentes e ciclos continuam visiveis. `Arvore de decisoes` mostra a sequencia ordenada da sessao: cada no representa o estado inicial, uma decisao, uma observacao ou um retrocesso. Ela preserva a ordem da exploracao e nao substitui a consolidacao do grafo.

JSONs produzidos antes da memoria de decisoes continuam compativeis. Neles, a arvore exibida contem somente o estado inicial e a interface nao atribui decisoes que nao foram registradas.

A lista de funcionalidades distingue disponibilidade de verificacao: um elemento acionavel pode ser mapeado como funcionalidade `unverified`; somente uma interacao observada ou acao executada cria uma verificacao `verified`. Isso nao substitui um oracle de corretude.

## Limites conhecidos

- O desenho e uma visao dos estados observaveis, nao de estado oculto da aplicacao.
- Tentativas sem transicao aparecem no inspetor e nas estatisticas, mas nao sao desenhadas como arestas sem destino.
- O layout nao pretende substituir uma futura politica de navegacao ou um agente inteligente.
