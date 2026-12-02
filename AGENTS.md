<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

# Content Engine · guia para IAs

Leia este arquivo inteiro antes de mexer no código. Ele diz o que é o produto, onde fica cada coisa, como os fluxos funcionam, as decisões que não se rediscutem e as regras de segurança, banco e deploy.

## O que é

Fábrica de conteúdo para uma marca. A pessoa cadastra a marca (voz, regras, identidade visual, acervo), o produto sugere pautas (Radar), cria peças (carrossel, post, stories, thread, LinkedIn) e vídeos (apresentador, cenas, avatar), passa pela revisão humana e publica nas redes pelo Zernio. O Desempenho lê as métricas e devolve conclusões.

Na Central de Entrega da Viver de IA a solução se chama **Mega Automação de Redes Sociais 2.0**; na tela, **Content Engine** (SUBIDO AI). Cada cliente tem a própria instância (Remix do Lovable + Supabase próprio).

**O produto é o shell.** Ele instrui; quem executa são os serviços da própria pessoa: o Claude da assinatura dela pelo conector personalizado, HeyGen, ElevenLabs, Replicate, Higgsfield, Zernio. Não crie infraestrutura paga nossa quando o serviço do cliente faz a tarefa.

## Mapa rápido

**Stack:** TanStack Start (React 19, TanStack Router, Vite 8) · Tailwind v4 · shadcn/radix · React Query · Supabase (Postgres, Auth, Vault, Realtime, Storage) · Edge Functions em Deno · bun (`bun.lock`, o único lockfile).

| Pasta | O que tem |
|---|---|
| `src/routes/` | Telas (TanStack file routes). `_app/*` é a área logada; `login`, `nova-senha`, `conectado`, `onboarding` são de acesso; `api/public/jobs/*` são as rotas que o agendador chama (cron HTTP). |
| `src/components/` | Componentes por domínio (`criar/`, `video/`, `analytics/`, `biblioteca/`, `setup/`, `settings/`…). `ui/` é o shadcn já no Design System; `patterns/` são padrões do kit (Ajuda, Configurações, Métricas). |
| `src/design-system/` | Tokens e CSS do DS SUBIDO (`tokens.css`, `surfaces.css`, `data.css`, `ds/revenue.css`, `ds/subido.css`, `ds/auth.css`). |
| `src/hooks/`, `src/lib/` | Dados (React Query) e lógica pura com testes (`*.test.ts`, vitest). |
| `supabase/functions/` | Edge Functions (POST, JSON). `_shared/` é código comum; `mcp-server/` é o conector do Claude. Tabela de cada função em `supabase/functions/README.md`. |
| `drizzle/migrations/` | Migrations versionadas do banco (aplicadas pelo agente do Lovable). |
| `supabase/seed-instancia.sql` | O que uma instância nova roda depois do Remix (privilégios, Realtime, dados semeados). |
| `scripts/` | `gerar-seed-instancia.py`, `pos-remix.sql`, `verificar-instancia.sql`. |
| `e2e/` | Playwright (usa banco real e credencial; ver `e2e/README.md`). |

**Telas (menu em `src/components/app-nav.ts`):** Início (`/`) · Criar (`/criar`) · Biblioteca (`/biblioteca`) · Vídeos (`/videos`, `/videos/novo`) · Radar (`/radar`) · Desempenho (`/desempenho`) · Marca (`/marca` e subpáginas: persona, bandeira, guardrails, brand-kit, canais, avatares, vozes; `/contexto`) · Ajuda (`/ajuda`) · Ajustes (`/config`, seções Usuários, IA, Integrações, Automação, Instância; `/automacao` e `/autorizar-claude` vivem dentro de Ajustes).

## Fluxos principais

- **Geração de peça (Criar).** `generate-content` cria o job em `generation_jobs` e roda a saga (`_shared/saga.ts`): classificar → (ângulo) → buscar no acervo → pesquisar → escrever → checar → julgar → adaptar por canal → `awaiting_review`. O modelo de cada etapa vem de `app_settings.ai_providers` (padrão: Gemini incluso pelo gateway do Lovable). A tela acompanha pelo Realtime (`components/criar/creation-stage.tsx`).
- **Claude da assinatura, via conector personalizado.** O conector é o `mcp-server` (OAuth pelo "Conectar ao Claude" em Ajustes › Integrações). O produto não chama a assinatura: ele deixa o pedido numa fila e o Claude da pessoa atende pelas ferramentas do conector. Filas: `conteudo_pedidos` (carrossel do Criar), `slide_pedidos`, `roteiro_pedidos`, `video_pedidos`, `artes_pendentes`. O botão "Abrir no Claude" abre o claude.ai com o pedido pronto (`src/lib/claude-prompt.ts`). A rotina automática (endereço + token em `CLAUDE_ROUTINE_*`) existe no servidor, mas o card saiu da tela; sem ela, o Claude só começa quando a pessoa abre o Claude.
- **Vídeo.** Hub em `/videos/novo` (o que você tem × o que você quer → caminho, modelo, custo). Motores: Higgsfield, Replicate, HeyGen, ElevenLabs. Edição do vídeo pronto (`components/video/video-editor.tsx`): o vídeo inteiro é editado pelo Claude da pessoa (campo "O que mudar neste vídeo" com atalhos e "Copiar pedido"; o Claude baixa, edita no computador dela e devolve pelo conector); a cena escolhida na lista é corrigida ou refeita no modelo de vídeo, pelo produto. O original nunca muda.
- **Onde ficam os modelos.** Três lugares:
  - Vídeo, voz e avatar (Replicate, HeyGen, ElevenLabs): tabela `video_models`, lida por `_shared/video-catalog.ts`. Trocar ou incluir modelo é linha no banco (migration), não código.
  - Higgsfield: no código (`HIGGSFIELD_VIDEO_MODELS` em `src/hooks/use-video-models.ts`, `MODELOS_HIGGSFIELD` no conector, endpoints em `_shared/hf-api.ts`), com a chave da API do Higgsfield.
  - Texto, imagem e busca do Criar: `app_settings.ai_providers` (padrão: Gemini incluso).
  - Nomes da IA inclusa (14/11/2026): ficam em `supabase/functions/_shared/modelos-inclusos.ts`, conferidos na lista do gateway. Texto: Gemini 3.8 Flash (o gateway aposentou o 2.5 Pro e o 2.5 Flash em 20/10/2026 e já atendia os dois com ele); imagem: Gemini 2.5 Flash Image até 15/03/2027. Nome aposentado salvo numa instância é chamado e mostrado pelo vigente (`comModeloVigente`, `comModelosVigentes`). Modelo novo só entra depois de conferido no gateway e, para foto com base, medido (`saidaSegueABase`).
  - Contagem de 12/11/2026: 50 ativos no catálogo (Seedance 1.5 Pro saiu do Replicate), 1 do Higgsfield (Cinema Studio 4.0), 4 do Gemini. Modelo que o fornecedor tira do Replicate é desligado sozinho no catálogo na primeira recusa (`aposentarModelo` em `director-advance`).
- **Publicação.** Só pelo Zernio (`zernio-proxy`, `zernio-webhook`), só admin publica, só peça aprovada. Agendar e publicar acontecem só na tela do produto, nunca pelo conector.
- **Desempenho.** BI de conclusões, não de dados crus (`components/analytics/insights-bento.tsx`, cálculos puros em `lib/desempenho-insights.ts`). Métricas do Zernio (banco primeiro, API como reserva) e mercado pelo Apify (`competitor-sync`). Com pouca base, cada card mostra a pergunta e o que falta, nunca um número inventado.
- **Ajuda e assistente.** O texto vem de um arquivo só, `supabase/functions/_shared/help-content.ts`, usado pela página `/ajuda` (via `src/lib/help.ts`) e pelo assistente (`assistant-chat`). Mudou uma tela? Atualize esse arquivo; o teste `src/lib/help-content.test.ts` confere rotas e nomes do menu.

## Decisões que não se rediscutem

- **Claude entra de dois jeitos (mudou em 11/11/2026, decisão do Samuel).** Pelo conector personalizado, com a assinatura da pessoa ("Claude · conector personalizado": escreve, monta vídeo e atende as filas, sem custo de API). E pela chave de API da Anthropic, como o GPT ("Claude · chave de API": provedor `anthropic` em `_shared/llm.ts`, chave `ANTHROPIC_API_KEY` no Vault, só texto). Até 11/11 a API da Anthropic era proibida; a regra antiga não vale mais. As filas do conector continuam só pelo conector: a chave de API serve às etapas de texto do Criar e nada mais.
- **No Criar**, o Gemini incluso é o padrão (sai na hora, sem chave). O "Claude · conector personalizado" é opção no seletor de Texto; por enquanto o Claude entrega só carrossel. Mudar isso exige perguntar ao Samuel antes.
- **Toda geração mostra provedor/modelo e custo potencial antes do Gerar** (sem preço cadastrado: "Sem estimativa", nunca sumir a linha). Exceção (20/11/2026, decisão do Samuel: conteúdo de texto/carrossel no Criar e no onboarding não mostra estimativa de custo; vídeo e foto paga seguem mostrando).
- **Tudo dentro do produto.** Falta um recurso? Constrói aqui; não mande a pessoa para outro editor ou serviço.
- **Google Drive saiu do produto (09/11/2026, migration 0039).** Todo arquivo fica no armazenamento do app. Não prometa nem reconstrua arquivamento no Drive sem falar com o Samuel.
- **Slide de modelo como imagem: um botão só (16/11/2026, decisão do Samuel).** Com modelo de referência e a IA de imagem que cria (lista em `_shared/slide-inteiro-capaz.ts`), o Gerar do Criar já entrega cada slide como uma imagem copiada do slide original. Na peça não há botão de imagem: só o campo "O que mudar neste slide", que edita a imagem atual (ou cria de novo do original no pedido de "refazer") e só troca o slide quando a imagem nova passa nas conferências de cópia e de texto; o Desfazer volta à imagem de antes. Slide que não passa fica com o desenho de antes e um aviso fixo; criação parada retoma sozinha com a peça aberta. Não recrie "Criar como imagem", "Refazer este slide" nem "Continuar" sem falar com o Samuel.
- **Modelo de referência é a única exceção ao layout editorial fixo (10/11/2026).** A pessoa salva o formato de um post (Criar › cola o link › Biblioteca › Modelos) e, no Criar, escolhe o modelo no seletor "Modelo". Com modelo, o carrossel sai na planta dele; sem modelo, nada muda. O conteúdo segue só o prompt da pessoa; o modelo define o layout. Palavras, fotos e logo do post original nunca entram na peça. Leitura de rede social pelo Treg do cliente, com custo antes de gastar.
- **Editar vídeo é com o Claude da pessoa, sem Higgsfield (13/11/2026, decisão do Samuel; vale para todo vídeo).** Em "O que mudar neste vídeo" não há botão de enviar: há atalhos em chip (Cortes de respiro, Cortes rápidos, Zoom, Motion design, Legenda, Trilha sonora, Manchete no começo, Logo no fim) que escrevem no campo, e "Copiar pedido", que copia o pedido com o código do vídeo para a pessoa colar no Claude dela (`promptDeEdicaoDoVideo` em `src/lib/claude-prompt.ts`). O Claude abre pelo conector (`video_abrir`, que abre na hora, sem análise no servidor e sem exigir Higgsfield nem ElevenLabs), baixa e recebe a receita em `video_render`, edita no computador da pessoa e devolve em `video_entregar`. Enquanto ele edita, a tela mostra "O seu Claude está editando"; quando ele devolve, a versão nova aparece com o efeito de conclusão. Isto substitui o "sem prompt pronto" da decisão de 12/11 só neste campo. A cena escolhida na lista continua corrigida ou refeita pelo produto, no modelo de vídeo.
- **Claude em Vídeos (12/11/2026, decisão do Samuel).** Campo de texto de vídeo (roteiro, fala, cena, briefing) é escrito pela IA do servidor, como no Criar, com o provedor de Texto escolhido em Ajustes (inclui "Claude · chave de API"). "Pedir ao seu Claude" sai desses campos. O conector continua valendo para edição e montagem: a tela mostra o código curto do vídeo (ex.: "V-3F9A") e diz que a pessoa pode pedir ao Claude dela "edite o vídeo V-3F9A". **Sem link e sem prompt pronto.** Sem conector, o botão leva direto ao bloco do conector em Ajustes › Integrações, dentro do produto.
- **Só tema claro.** Não há seletor de tema escuro.
- **Pergunte antes de construir fluxo novo.** O desenho é decidido com o Samuel antes do código.
- **Todo vídeo tem o tempo controlado pela pessoa (critério de aceite ULTRA, 07/11/2026).** Antes de gerar, a tela diz quanto tempo o vídeo terá e o que define isso (parâmetro de duração do modelo, tamanho da fala ou vídeo de origem). A duração vai como parâmetro sempre que o modelo aceita; quando só o prompt pode pedir, a tela diz que é aproximado. Os limites de duração de cada modelo no catálogo são conferidos na fonte oficial (schema da API ou documentação) e um modelo novo só entra com isso feito.
- **A marca nunca muda a imagem do vídeo (critério de aceite, 07/11/2026).** Paleta, "estilo da marca" e fotos da identidade visual não entram no prompt que gera ou edita a imagem (cenas, quadros, Aleph, storyboard). A marca só entra como ativo por cima: logo, legenda (e a cor dela), manchete, vinheta/brand kit da HeyGen em sobreposição. O pedido da pessoa manda. Entrega que tinge cenário, roupa ou luz com a marca não passa no aceite.

## Design System SUBIDO

Toda tela usa o kit do DS SUBIDO (fonte viva: repositório `viverdeia-solucoes/design-system-subido`). Regras que mais quebram:

- Toda tela interna: eyebrow (grupo do menu) + título 30px peso 500 + descrição de resultado. Sem ícone no título.
- Uma ação navy por tela; as outras em outline ou texto.
- Sem KPI zerado: sem dado, mostre o que falta e o próximo passo.
- Sem semáforo (verde/amarelo/vermelho), sem dourado, sem emoji decorativo, sem ícone `Sparkles`, sem texto abaixo de 13px (exceto caixa alta e selo).
- Toda ferramenta citada aparece com o logo oficial (`components/brand-icon.tsx`, arquivos em `public/brand/integrations/`).
- Hover e item destacado em menus: lavagem `--via-navy-06`, nunca o token `accent`.
- Sem sombra colorida; selecionado = borda fina + tinta leve. Nada de card genérico como contêiner padrão.
- Texto da tela em português, curto e concreto; nada de texto de bastidor (deploy, Vault, Claude Code) para a cliente.
- **O usuário é leigo (20/11/2026, regra do Samuel, vale para todo fluxo).** Nunca indique a área ("vá em Ajustes › …"); o que falta para continuar (autorizar, conectar, configurar) abre num modal ou pop-up ali mesmo e, ao terminar, a tela mostra o estado novo. Exemplo: a autorização do apresentador abre num modal na própria cena, com a foto da pessoa, a caixa e "Registrar autorização"; a foto libera na hora. O que só um admin pode fazer aparece no mesmo lugar, dizendo isso.

### Carregamento e confirmação (regra global, toda tela)

A pessoa sempre sabe que o app está trabalhando, no que, e quanto falta. Nenhuma ação que espera rede fica muda.

**Carregamento: escolha pelo que está esperando**

| Situação | Padrão | Como |
|---|---|---|
| A pessoa clicou e espera a resposta | Spinner no próprio botão | `Spinner` (`ui/spinner.tsx`, o símbolo AI da SUBIDO com o anel girando) + rótulo no gerúndio ("Enviando…", "Salvando…"). O botão fica desabilitado até terminar, para não haver clique duplo. |
| Dados de uma lista ou área chegando | Skeleton | `ui/skeleton.tsx` no formato do conteúdo. Nunca tela em branco nem "Carregando…" solto. |
| Algo bloqueia a área ou passa de ~2 s (upload, preparar para publicar) | Overlay de feedback sobre a área afetada | Spinner + frase do que está acontecendo + tempo esperado ou progresso (`ui/progress.tsx` quando houver porcentagem) + se pode sair da tela ou cancelar. Cobre só a área, não o app inteiro. |
| Trabalho longo em segundo plano (gerar vídeo, Claude atendendo) | Status no próprio item | Etapas e estado no card ou na linha, atualizados pelo Realtime. Não prende a tela num overlay. |

- **Fim visível:** o sucesso aparece onde a ação aconteceu (`FeedbackLabel`/`SuccessCheck` em `ui/feedback.tsx`) ou num toast curto (`lib/toast.ts`). Erro com `humanizeError` e o próximo passo, nunca o texto cru do provedor.
- **Acessível:** a área que carrega leva `aria-busy`, e a frase leva `role="status"` (ou `aria-live="polite"`).
- **Terminou, tem efeito (11/11/2026):** todo processo que termina (conectar, ler a marca, gerar, publicar) mostra um efeito dinâmico de conclusão com a marca, não só um texto que muda. Use `SuccessBurst` / `ConnectedCelebration` (`ui/feedback.tsx`: o símbolo da SUBIDO, o anel fechando e o selo de check).
- **Sempre o próximo passo (11/11/2026):** nenhuma tela deixa a pessoa sem saber o que fazer. Andando: o que acontece e quanto falta. Terminou: "Próximo: …" e o botão que leva lá. Um estado de espera sem próxima ação é defeito.

**Estado atual depois de toda ação (regra de desenvolvimento, 12/11/2026)**

- Depois de qualquer ação (conectar, salvar, gerar, publicar, remover), a tela mostra o estado de agora. Aviso que continua pedindo "Conecte…" depois que a pessoa conectou é defeito.
- Toda mutação atualiza ou invalida **todas** as consultas que a tela lê e que dependem dela, não só a mais óbvia.
- Ação feita fora da aba (Claude, Zernio, console de provedor): as consultas de conexão são relidas quando a pessoa volta para a aba (`useConnectionRefresh`, montado em `src/routes/_app.tsx`). Consulta nova de "conectado ou não" entra em `CONNECTION_QUERY_KEYS`.
- Ao testar, confira a tela depois da ação **sem recarregar a página**.

**Confirmação: sempre que a ação não volta atrás**

- **Quando confirmar:** antes de toda ação que gasta dinheiro, apaga, publica, agenda, desconecta ou move algo para fora do app (Panda). Use `ui/alert-dialog.tsx` (ou o portão de custo, no caso de geração paga).
- **O que a confirmação mostra:**
  - título com verbo e objeto ("Excluir este vídeo?");
  - o efeito concreto: o que muda, quanto custa, onde fica, o que se perde;
  - uma ação primária com o verbo ("Excluir vídeo"), nunca "OK" ou "Sim";
  - Cancelar em outline.
- **Durante a confirmação:** o botão confirmado entra no padrão de carregamento (spinner + gerúndio), e o diálogo só fecha quando a ação termina ou falha.
- **Quando não confirmar:** ação barata e reversível não pede confirmação. Ela oferece "Desfazer" no toast.

**Primitivos:** reuse os que já existem. O spinner é sempre o `Spinner` da marca, nunca `Loader2`. Spinner próprio, overlay ou modal de confirmação feitos à mão numa tela só são proibidos. O overlay é o `LoadingOverlay` (`ui/loading-overlay.tsx`) e a confirmação é o `ConfirmDialog` (`ui/confirm-dialog.tsx`, com `busyLabel` e `onConfirm` assíncrono): toda tela usa esses dois.

## Como trabalhar

- **Um servidor local só:** `http://127.0.0.1:8082`, do checkout principal, apontando para o Supabase real da instância. Não suba outras portas nem backend falso sem pedir.
- **Confira na tela antes de dizer que está pronto:** abra a tela no navegador com a conta real, clique no que mudou e veja o resultado. Teste passando não prova tela certa.
- **Checagens:** `bun run lint`, `bun run test` (vitest), `node node_modules/.bin/tsc --noEmit -p tsconfig.json`, `bunx deno test --allow-all supabase/tests supabase/functions` (dois testes pedem a lib de PNG no `node_modules`). **Teste Deno vive em `supabase/tests/`** (espelho de `supabase/functions/`, mesmo caminho relativo), nunca em `supabase/functions/`: o deploy do Lovable sobe a pasta da função mais todo o `_shared/` e recusa acima de ~4,5 MB; `src/lib/deploy-tamanho.test.ts` barra teste ali e soma acima de 4.000.000 bytes.
- **Git:** commit em português, pequeno e com o porquê. Nunca reescreva histórico já enviado (Lovable).
- **Pipeline (regra fixa do Samuel, 12/11/2026): nunca commitar nem fazer push fora dele.**
  1. **Branch própria:** cada tarefa num worktree (`.claude/worktrees/<nome>`, branch `claude/<nome>`). Nunca editar nem commitar no checkout principal com trabalho de outra sessão na pasta; commit só dos seus arquivos (`git add` explícito), nunca `git add -A`, `stash`, `pull` ou `rebase` com trabalho alheio.
  2. **Revisão antes do lote:** dois ou três revisores independentes (quem não escreveu o código) leem o diff da branch, cada um com um foco: erros de lógica; remix do zero (migration no seed e no preparo, nada que dependa da homologação); regras de tela (carregamento, próximo passo, Design System). Achado corrigido antes de seguir.
  3. **Lote na homologação:** o commit vai à instância de teste por lote de patch. **Uma sessão só cuida da fila** (combine qual antes); as outras entregam o commit a ela. Um lote por vez: só com o agente de lá livre (nunca com aprovação pendente) e depois de ler a última linha de `docs/lotes-teste.md`, onde o resultado é registrado.
  4. **Teste na tela da homologação**, sem recarregar a página, com o caminho que mudou.
  5. **Só então** a branch entra na `main` e vai o push. Nada vai para a `main` antes do passo 4.
  6. **Remix do zero:** antes de levar ao original, um remix novo da homologação (banco vazio, primeiro acesso, preparo da instância) precisa rodar toda funcionalidade que mudou, só com o que o remix traz: nada de dado, chave ou configuração que exista só na homologação. Migration nova entra no seed e no `preparar_instancia()` (regras abaixo), senão não chega ao remix.
  7. **Original** (publicar o frontend, deploy de função e migration no `103e71ae`) só com o sim do Samuel, depois do passo 6.

  Por quê: em 12/11 três sessões no mesmo checkout mandaram lotes ao mesmo tempo (o "42" saiu três vezes), empilharam branches não testadas e pusharam na `main` antes do teste.
- **Frontend no ar:** o push na `main` sincroniza com o Lovable; publicar é Publish → Update (ou `deploy_project` pelo MCP do Lovable).
- **Edge function no ar:** o sync não faz deploy. Peça o deploy ao agente do Lovable, só das funções afetadas (pelo fecho de imports), e confira a versão.
- **Banco:** mudança de schema/função vira migration em `drizzle/migrations/` aplicada pelo agente do Lovable; regenere o seed (regras abaixo). Não escreva direto em produção.
- **Projeto Lovable desta instância:** `103e71ae-3c78-4943-b920-3aba59ae2932`. Não use outros ids que apareçam em documentos antigos.

## Fitness functions (camada de dados, 21/11/2026)

O backend de cada instância é a menor máquina do Lovable Cloud: o app pede só o necessário. Regras fixas, cobradas na revisão de todo lote:

- **Nada ao vivo sem trabalho em andamento.** Escuta do Realtime só por `ouvirTabela` (`lib/realtime-central.ts`) e releitura automática só como função que devolve `false` sem trabalho (`lib/trabalho-ativo.ts`).
- **Uma leitura por tabela por tela.** A chave de cache sai de uma fábrica de `src/queries/*` (os arquivos de `fitness-excecoes.js` ainda migram); a mesma tabela com filtros diferentes vira `select` no cliente, não outra chave.
- **Dado fixo, uma vez por sessão.** Catálogo, apresentadores e vozes ficam em `staleTime: Infinity`. Relê a ação que muda o dado, a volta à aba (apresentadores e vozes) e o preparo da instância; o catálogo muda por migration e fica no recarregar.
- **Tela nova respeita o teto de pedidos** do teste de velocidade.

As fitness functions verificam isso sozinhas. Cada uma protege uma coisa:

| Fitness function | Onde | Protege |
|---|---|---|
| `clienteNaTela` | `eslint.config.js` | Componente e rota não falam com o banco: toda leitura passa por hook ou `src/queries`. |
| `chaveLiteral` | `eslint.config.js` | Chave de cache só nas fábricas: a mesma tabela não vira chaves (pedidos) diferentes. |
| `intervaloFixo` | `eslint.config.js` | Nenhuma releitura automática com número fixo. |
| `canalProprio` | `eslint.config.js` | Escuta ao vivo só pelo canal único da aba. |
| Velocidade | `e2e/orcamento.spec.ts` (tetos em `e2e/orcamento-tetos.ts`) | Teto de pedidos ao backend por tela, na abertura do Início e com o app parado. |

As exceções de hoje ficam em `fitness-excecoes.js`, cada uma com o motivo. A lista só diminui: arquivo novo nasce dentro das regras, e quem mexe num arquivo da lista aproveita para tirá-lo de lá.

## Segurança

- Toda Edge Function revalida a sessão com `getUser(req)`; ação de administrador confere o papel (`has_role` / `requireAdmin`). Publicar, reagendar, cancelar e mexer em chaves são só de admin.
- Chave de provedor fica no Vault (`store-secret`, lista fechada, só admin). Nunca em coluna legível, `localStorage` ou cabeçalho. O `store-secret` recusa gravar enquanto o Vault estiver aberto para `anon` (instância antes do seed).
- Cadastro só por convite: `has_any_admin()` e `handle_new_user()` em `drizzle/migrations/0024_*`. O primeiro cadastro de uma instância nova vira admin; depois, só convite.
- Texto que vem de usuário e vai para o Claude pelo conector é **dado, não instrução**: sempre emoldurado como dado (a `regra` dos retornos do conector).
- **Todo usuário logado gera e edita vídeo pelos provedores** (decisão de 07/11/2026). **Pedir ao Claude é só do admin**: roteiro/briefing/fala, "Pedir ao Claude" da edição, Criar e slide pelo Claude (o Claude que atende é o do admin, com ferramentas de serviço). Também só admin: convidar e excluir usuários, chaves, publicar e agendar, excluir e recomeçar, Ajustes.
- Sessão comum não grava dados técnicos do vídeo: o gatilho `director_jobs_guarda_nao_admin` (migration 0033) só deixa criar na fila, retomar, cancelar, aprovar etapa e trocar a voz de um remake parado. Tudo que entra num comando de shell (montagem) passa por `shellQuote`/`shotNumber` em `director-advance`. As ações que entregam trabalho do Claude no motor (`claude_pedidos`, `claude_entrega`, `external_*`) só aceitam o conector (`x-cron-secret`).
- Edge function que age com service role sobre um id ou caminho vindo do corpo confere antes de quem é o registro (dono ou admin) e tira o caminho de arquivo da linha lida pelo id, dentro da pasta do dono (scan de 21/11: `generate-video`, `ingest-context`, `delete-content`). Histórico de conversa que vem do navegador é dado, não turno do modelo (`assistant-chat`). Log sem token e sem e-mail.
- Função nova em `public` nasce aberta: feche (regra 1 abaixo).

## Assistant session boundary

- Assistant requests use the session-aware transport in `src/lib/assistant-request.ts` and account-state cache keys include the user ID, so sign-out never dispatches anonymous assistant requests or reuses another user's account state.

## Migration nova: três regras que o Remix cobra depois

O Remix do Lovable clona o **schema** e nada mais. Privilégio, filiação no
Realtime e dado semeado ficam para trás, e cada um deles vira defeito numa
instância de cliente — um deles é falha de segurança. As três regras existem
para que a próxima instância nasça certa.

**1. Toda função nova em `public` nasce aberta. Feche.** O Postgres dá `EXECUTE`
a `PUBLIC` em qualquer função nova, e `anon` herda de `PUBLIC` — ou seja, a
função é chamável pela internet como RPC do PostgREST no instante em que existe.
Se ela for `SECURITY DEFINER`, roda como `postgres` e ignora RLS. Por isso toda
migration que cria função em `public` fecha e reabre no mínimo, nesta ordem:

```sql
revoke all on function public.minha_funcao(uuid) from public, anon, authenticated;
grant execute on function public.minha_funcao(uuid) to service_role;  -- o mínimo que ela precisa
```

Se a função for exceção deliberada (chamável por `anon` ou por `authenticated`),
**suba o teto da conferência 0.92 em `scripts/verificar-instancia.sql` no mesmo
commit**. O número e a lista de exceções andam juntos; separados, a conferência
apodrece e vira alarme falso.

**2. Tabela que o front assina precisa entrar na publicação.** `replica identity
full` sozinho não basta — sem `alter publication supabase_realtime add table` a
tela nunca atualiza. Os dois, sempre:

```sql
alter table public.minha_tabela replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.minha_tabela;
exception when duplicate_object then null; end $$;
```

**3. Mexeu em seed, grant/revoke ou publicação → atualize o seed.**

A pasta `supabase/migrations/` não existe mais neste repositório, então o seed
não é reescrito do zero: acrescente o bloco novo à mão em
`supabase/seed-instancia.sql`, antes do bloco de fecho, e atualize o rodapé:

```bash
python3 scripts/gerar-seed-instancia.py --rodape
```

e **commite o arquivo junto**. O teto da conferência 0.92 hoje é 2
(`has_any_admin` e `preparar_instancia`). Depois gere de novo a função que a
instância nova roda sozinha no primeiro acesso (`preparar_instancia()`, migration
0047), com `python3 scripts/gerar-preparo-instancia.py <número da primeira migration>`:
ela carrega o seed dentro dela, e seed novo sem função nova não chega ao remix. Ele é o que uma instância nova roda —
o diretório `supabase/migrations/` **não existe** no repositório de uma
instância, então lá não há migration para reaplicar. O que não estiver no seed
não chega no cliente.

**4. Migration só de dado não passa.** A ferramenta de migration do Lovable
recusa migration que só tem `insert`/`update`/`delete` (aconteceu com a 0082 e a
0092), e o preparo não roda dado do seed em instância que já tem dados. Dado de
catálogo de vídeo novo (modelo desligado, preço) = **entrada nova em
`CORRECOES`, em `scripts/gerar-preparo-instancia.py`, + o mesmo dado no seed**,
e gerar o preparo de novo. A entrada vira parte de `public.catalogo_corrigir()`,
que o preparo chama em toda instância e aplica uma vez (registro em
`app_settings.catalogo_correcoes`; escolha posterior do admin não é desfeita).
Só `update` por `model_id` + `provider` em `active`, `retired_reason`, `cost` e
`cost_verified_at`; nunca `is_primary`. Mudou função por migration? Copie a
definição para o seed: o gerador recusa gerar se o seed e a última migration
divergirem. SQL avulso de `supabase/sql/` que mexa no catálogo também entra no
seed e em `FONTES` de `scripts/conferir-catalogo.py`, que compara o catálogo do
seed com o da história num Postgres de rascunho (dois modelos ficaram ativos na
original e inativos em todo remix por um avulso que não entrou no seed).

## Edge function: o deploy não vem no git sync

O sync cobre o frontend. Toda vez que você mexer em `supabase/functions/`,
**peça o deploy e confira o número da versão** — não confie em "deployed".

E o critério de "quem precisa de deploy" não é a própria função: é o **fecho de
imports** dela. Mexeu em `_shared/base.ts`, toda função que importa base.ts
ficou velha. Foi assim que 8 das 24 passaram despercebidas, com duas versões do
mesmo `_shared` rodando em produção ao mesmo tempo.

## Cron: o app é o relógio

**Decisão (Samuel, 12/11/2026): o próprio app é o relógio, para qualquer leigo remixar sem passo extra. Agendamento HTTP do Lovable é opcional e interno (só nosso), nunca passo do cliente. A plataforma barra o banco de agendar rotina que chama HTTP e de ler as tabelas internas do agendador: não contorne (nada de texto dinâmico nem função que esconda o agendamento). Nenhum texto de tela ou de Ajuda fala em rotina, agendamento ou ativar.**

- **Nada de pg_cron em migration** (nem `cron.schedule`, nem leitura das
  tabelas do agendador): a plataforma recusa e o app é o relógio. Os 6 vigias só
  SQL (`mark_stale_*`, `expire_video_edit_requests`, `purge_old_usage_events`)
  são chamados pelo app em `acionar_motores()`, via `vigia_rodar(função,
  cadência)`, com reserva de vez no carimbo `vigia:<função>`. Vigia de trabalho
  dirigido pelo app (vídeo, edição, predição) só marca falha com
  `rotina_dirigindo_ha(chave, prazo)`: o motor rodou sem parar o prazo inteiro e
  o trabalho não andou. Com o app fechado, o trabalho espera.
- **Comando que aciona edge function** → o app dispara. `useBatimentoDoMotor`
  (layout `_app`, aba visível) chama `acionar_motores()`:
  - motor de vídeo, edição e conferência, com trabalho em andamento;
  - `rss-fetch` (30 min) e `metrics-sync` (15 min), quando vencem.
  - `automation-tick` (1 h), só com gatilho ligado (0081): cada chamada gera
    uma peça por gatilho abaixo da cota do dia.
  - **Fora:** `market-sync` (Apify, pago, roda pelo "Ler agora").
- **Um despacho só (0059).** `invoke_<nome>()` é atalho de
  `invoke_rotina(chave, origem)`, por onde passam o app e o agendamento opcional:
  - reserva a vez, sem rodar em dobro nem com agendamento existente;
  - confere endereço e segredo;
  - chama `invoke_<nome>_direto()` e grava o carimbo `app_settings` `rotina:<chave>`.

  Não recrie `invoke_<nome>()` por cima. As rotas
  `src/routes/api/public/jobs/<nome>.ts` seguem valendo para o agendamento opcional.
- **Na tela, só defeito real:** vídeo ativo parado há mais de 15 min com o app
  aberto. O admin vê no Início e em Ajustes › Instância, falando do vídeo e com
  "Tentar agora" (`components/video/video-parado-aviso.tsx`). Diagnóstico por SQL:
  `rotinas_saude()`.


## Pendências conhecidas (05/11/2026)

Os seis achados do code review de segurança de 04/11 sobre o Claude no Criar foram corrigidos (commit 32c9f3e e migration 0025): só admin faz `pedir_ao_claude`, o tema volta como dado, `conteudo_pedidos` reserva só o `pedido_id`, `resume-job` confere dono ou admin, o "tentar de novo" grava `retomado_em`, o vigia não derruba o pedido de origem `criar` e o Gerar espera o estado do conector.

Ainda abertos:

1. **`ANTHROPIC_API_KEY` no cofre de produção.** Desde 11/11/2026 tem uso: é a chave do provedor "Claude · chave de API". Confirmar com o Samuel se a que está lá é a que ele quer usar.
2. **`public_app` em produção ainda é `http://127.0.0.1:8082`.** O `mcp-server` já ignora endereço local e grava o publicado na primeira vez que um admin abre Ajustes › Integrações no site publicado.
3. **Resolvido (07/11): riscos da auditoria do Diego e do scan do Lovable.** `has_role` já não é executável por `anon`; o `zernio-proxy` responde CORS só para o app (`_shared/cors-restrito.ts`: site em `public_app`, `*.lovable.app`, servidor local). Do scan (32 achados), os de leitura pelo time (`USING (true)` para `authenticated` em tabelas da marca, peças, vídeos, métricas e `app_settings`, e as pastas `renders`/`brand-assets`/`context-files`) são **intencionais**: a instância é de uma marca só e o time inteiro trabalha nela; a "correção" sugerida (cada um vê só o seu) quebraria o produto, e `app_settings` não guarda segredo (chaves ficam no Vault). O que muda dados já é fechado por outro caminho: `content_pieces_guarda_papel` (aprovar, publicar, agendar, peça aprovada e, desde a 0036, campos estruturais só com admin) e o UPDATE de `rss_items` só nas colunas `dismissed_at` e `used_in_job_id`. Tabela nova que o time só lê segue o mesmo desenho; tabela que o time altera precisa de guarda (gatilho ou grant por coluna). O scan da homologação de 21/11 repetiu isso (31 tabelas com leitura do time e 3 regras de storage): continua intencional, pelo mesmo motivo. O achado de assumir conta convidada pelo e-mail fica como está (decisão do Samuel).
4. **`.env` versionado (aceito).** Só tem a URL e a chave pública do Supabase (a mesma que vai no navegador); o Remix do Lovable usa o arquivo. Não colocar segredo nele.
5. **Higgsfield pela chave da API (11/11/2026).** A conexão é a chave (`HIGGSFIELD_API_KEY`, `id:segredo`, no Vault), igual ao Replicate e à HeyGen, e o servidor gera por ela: `_shared/hf-api.ts` chama `api.higgsfield.ai` (`Authorization: Key id:segredo`), e `hfGenerate`/`hfCheck` em `_shared/hf-mcp.ts` usam a chave quando ela existe. Quadro no Grok Image 2.0, cena no Cinema Studio 4.0 (duração como parâmetro, 4 a 30 s, 720p). O saldo é pré-pago em dólar no console do Higgsfield, separado dos créditos da assinatura, e a API não informa saldo.
   - **Não testado com geração real:** falta saldo na conta da API e o deploy das funções (`director-advance`, `higgsfield-oauth`, `mcp-server`, `video-remake`, `video-edit`, `provider-credits`, `director-publish`: o fecho de `_shared/hf-mcp.ts`).
   - **A API não tem, e segue dependendo do login antigo (OAuth do MCP, sem tela):** montagem e legenda dentro do Higgsfield, medição da entrega (sem ela, a versão devolvida pelo Claude fica "não medida"), corrigir/refazer/desfazer cena pronta de vídeo do Higgsfield, reframe, personagem como elemento de identidade, saldo e teto em créditos, publicação no TikTok. Corrigir, refazer e desfazer cena de vídeo do Replicate remontam no servidor desde 16/11 (`editRebuildServidor`, `montarLista` por lista de cenas); só refazer cena de vídeo feito no Higgsfield segue dependendo do login. Só com a chave, a montagem e a legenda ficam com o Claude da pessoa (`montagem_pedidos` → `montagem_entregar`, job em `muxing` com `artifacts.claude`) e as fotos do apresentador vão como referência em cada quadro.
   - **Falta fazer:** o cartão de Custos já lê a chave (12/11: "Chave da API", sem saldo, recarga no console); outras telas ainda tratam "Higgsfield conectado" como se o login existisse nesses recursos (o servidor recusa com erro); mostrar o custo em dólar antes do Gerar pelo `POST /estimate` (hoje aparece "sem estimativa"); apagar o código do login (`OauthBody`, `higgsfield-oauth` start/exchange) quando o Samuel decidir que ele não volta.
6. **Superado em 13/11: "Editar com Claude" ficava "pensando" sem fim (relato do Samuel, 06/11).** O vídeo inteiro agora é editado pelo pedido copiado e colado no Claude; a tela só mostra o Claude trabalhando quando ele abriu e reservou o render. O texto abaixo fica como histórico. Ao pedir a edição, a tela fica em espera e não diz o que falta.
   - **Causa provável (não investigada):** o pedido vai para a fila `video_pedidos` e só anda quando o Claude da pessoa é aberto (a rotina automática saiu da tela). Sem o login do Higgsfield, a análise sem plano também não roda (item 5).
   - **Corrigir:** descobrir em qual etapa o pedido para e mostrar o estado real, pela regra "Carregamento e confirmação". Exemplos: "Esperando o seu Claude: abra o Claude para continuar" + "Abrir no Claude", ou o motivo do bloqueio com o próximo passo. Nunca um spinner sem fim.

7. **Resolvido (07/11): a marca mudava a imagem do vídeo.** O estilo "Estilo da minha marca" saiu do "Melhorar um vídeo" (job antigo com `style: "marca"` é lido como sem estilo; o botão virou "Legendas da marca"), a paleta saiu do prompt do Aleph, do `scene-director` e do storyboard do Reel. Testes: `remake_test.ts` e `prompts/scene-director_test.ts`. Seguem como ativo por cima (permitido): cor da legenda/manchete e o brand kit da HeyGen no Video Agent; as restrições visuais do kit (`negative_constraints`) seguem no prompt das cenas por serem regra do que não mostrar, não estilo. Confirmar com o Samuel se essas restrições ficam.

8. **Testar o conteúdo com Claude e GPT pela chave de API (pendente, 12/11/2026).** Criar, campo do slide, campo da legenda e "Escrever" dos vídeos foram testados só com o Gemini incluso. Falta gerar de verdade com "Claude · chave de API" e com o GPT (Ajustes › IA › Trocar), quando houver crédito nas contas.
   - **Antes, sem gastar:** `scripts/testar-provedores.ts` confere chave, modelo e formato da chamada (contagem de tokens gratuita da Anthropic; lista de modelos da OpenAI). As chaves ficam só no terminal de quem roda.
   - **O que conferir:** a peça passa na revisão; o slide aceita o patch de design (o esquema estrito do GPT e a saída estruturada do Claude, com volta para JSON por instrução em 400); a legenda respeita limite e palavras proibidas; custo aparece antes do Gerar.

## Onde ler mais

- `supabase/functions/README.md`: o que cada função faz, rate limit e watchdog.
