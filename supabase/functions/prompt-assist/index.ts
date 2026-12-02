// prompt-assist — ajuda nos campos de prompt (componente PromptTools).
//
// POST multipart { file } → 200 { text }
//   Scribe v2 direto do ElevenLabs: resposta na hora, sem fila.
// POST { text, kind, max? } → 200 { text, mantido?, provider, model }
//   kind: content | video | script | scene | slide. Todos pela IA de Texto de
//   Ajustes (gateway incluso, OpenAI, Grok ou Claude pela chave de API).
// POST { text, kind: video | scene, max?, seguir_marca?, contexto_modelo } (lote 4, 16/11/2026)
//   contexto_modelo = { modelo?, contexto, segundos?, formato?, cenas?, alvo?, calado?,
//   comPessoa? }, validação fechada (campo desconhecido ou fora da faixa = 400), menos `alvo`
//   (17/11/2026): inteiro de 20 até o `max` do pedido, só na cena; inválido é ignorado. E
//   `calado`/`comPessoa` (17/11/2026), só na cena e só boolean (o resto é ignorado): quem está
//   em cena, para o teto da linha da faixa (ausente = pior caso). A instrução sai da ficha do
//   modelo de vídeo, pelo que o campo é:
//   - video_inteiro → { text (a ideia organizada, em português), conferencia, mantido? }
//   - cena_sem_imagem | cena_com_imagem ("Escrever a cena", Lote 2, 18/11/2026) → { text (a
//     cena montada em português, como sugestão, pelo guia do modelo: o que a pessoa escreveu
//     fica, e a IA completa sujeito, ação, cenário, câmera e luz), acrescentado (o que a IA
//     sugeriu além da ideia, até 6 frases curtas; [] quando nada), prompt_en (null: o texto
//     em inglês não é mais pedido), conferencia, conferencia_en (null), coube, cortado,
//     final_chars, cabe_no_modelo, avisos }. Aspa ou número da pessoa perdido nas duas
//     tentativas: volta o texto dela com `nao_encurtou_seguro: true` e `acrescentado: []`. `max` é limite DURO do text (16/11/2026): a
//     instrução leva o limite e a ordem do que sai; acima dele, UMA nova tentativa diz
//     quanto passou; ainda acima, corte por código (fim de frase; senão fim de palavra,
//     nunca no meio). Depois, o text passa pelo adaptador como a linha do tempo envia
//     (promptDaCena com `textoDaPessoa`, ação de um plano só, `segundos` ou 5 s) e, se
//     o prompt final não coube em ficha.max_chars, o text é encurtado até caber.
//     coube = a primeira resposta da IA cabia em `max` e no modelo, e o texto da pessoa
//     também cabia em `max` (nunca junto com cortado); cortado = o text perdeu conteúdo
//     por causa do limite (corte por código, ou o texto da pessoa sozinho passava de
//     `max`); final_chars = tamanho do prompt que iria ao modelo com esse text;
//     cabe_no_modelo = ele cabe sem o adaptador cortar; avisos = os avisos de tela do
//     envio final (negação no Luma, corte; [] quando não há). A conferência é do text
//     final. Caminho de cena sem tela e sem teste com IA real em 16/11/2026: quem
//     ligar numa tela testa antes.
//     faixa (17/11/2026) = { min, max } da faixa ideal da ficha no contexto, ou null sem
//     fonte; na_faixa = final_chars dentro dela (null sem faixa). Só informam: não
//     reprovam nem cortam. Com faixa, a instrução dá só o teto do texto (o max da faixa
//     menos tudo o que o adaptador acrescenta numa cena de um plano, tetoDoTextoNoEnvio,
//     no formato do contexto e com calado/comPessoa; sem eles, no pior caso de pessoa e
//     fala), sem encher; teto 0 = sem a linha. calado/comPessoa não mudam final_chars,
//     na_faixa nem o corte.
//     Encurtamento protegido (17/11/2026; encurtamentoProtegido): com alvo (o "Encurtar" da tela,
//     clique explícito), ou sem alvo com o texto da pessoa acima do limite (não cabe no `max` ou
//     no modelo como está). Método das três versões: a IA não recebe tamanho nenhum (nem
//     caracteres, nem palavras, nem o alvo); numa chamada, com o raciocínio mínimo, devolve três
//     versões do texto da pessoa (sem adjetivos e enfeite; também sem efeitos e gesto secundário;
//     também sem luz e câmera), sempre com fala entre aspas, números, nomes de produto e marca, o
//     sujeito e a ação principal, sem reescrever nem acrescentar. O código escolhe a mais completa
//     que cabe no alvo, no `max` e no modelo sem corte por código, não perdeu fala, número nem
//     nome (nomesDoPedido, com o nome da marca de app_settings.onboarding, que nunca vai à IA) e
//     não escreveu palavra de conteúdo que não está no texto da pessoa (palavrasNovas; palavra de
//     ligação pode; número por extenso que vale um algarismo do pedido pode, numeroPorExtenso:
//     "duas" para "2", sem composto; flexão diferente reprova, de propósito) e tem os números na
//     ordem do texto da pessoa (numerosNaOrdemDoPedido: subsequência, algarismo ou por extenso, sem
//     o artigo "um"; troca cruzada e número a mais reprovam).
//     Resposta: `saiu` = só o que dá para afirmar pela cadeia texto da pessoa → v1 → v2 → v3
//     (saiuDaEscolha): com toda versão anterior à escolhida vinda, válida e só pulada pelo tamanho,
//     e cada passo só apagando em relação ao anterior, o que cada passo tira (adjetivos; efeitos e
//     gesto; luz e câmera), só nos passos em que o texto ficou estritamente mais curto; [] quando
//     alguma anterior veio vazia, com perda, com palavra nova ou fora de ordem, quando um passo repôs
//     palavra, ou quando não encurtou),
//     `versao` (1, 2 ou 3), `raciocinio` ('minimo' ou 'padrao': o do pedido que respondeu); com
//     alvo, `no_alvo` e `encurtado_pelo_alvo`; sem alvo, `encurtado_para_caber`.
//     Nenhuma versão serve e a falha foi da conferência (a versão 3, a mais enxuta, não veio ou foi
//     reprovada: falhouNaConferencia): UMA nova tentativa com o mesmo método e a mesma instrução,
//     mais o motivo sem número (MOTIVOS_SEM_VERSAO_QUE_SIRVA); no máximo duas chamadas, e a escolha
//     olha as versões das duas (a mais completa que serve; em empate, a da primeira). Erro do
//     provedor na nova tentativa, depois de uma resposta com versões, não derruba o pedido (erro na
//     primeira chamada continua sendo erro). A versão 3 veio válida e só não coube: sem nova
//     tentativa (17/11/2026). Ainda nenhuma (ou sem tempo para a nova tentativa, ou sem ela): o
//     texto da pessoa inteiro, sem corte mesmo acima do `max`, com `nao_encurtou_seguro: true`,
//     `cortado: false` e `saiu: []`; com uma versão 3 válida em alguma resposta, também
//     `minimo_sem_tirar_acao` (o comprimento da versão válida mais curta). A conferência desse
//     caminho olha também o nome na primeira palavra do texto (nomesDoPedido com `primeiraPalavra`) e os números
//     por extenso a partir de dois (conferirMelhoria com `extenso`). O texto da pessoa já no alvo:
//     nem chama a IA (`no_alvo: true`). `prompt_en` vem null (nenhuma tela o lê). Nova tentativa
//     também para resposta vazia ou fora do formato. Dentro do limite e sem alvo, nada muda; no caso
//     comum, se a resposta da IA passa do limite e o corte por código tiraria fala entre aspas,
//     número ou nome do pedido, volta o texto da pessoa com só `nao_encurtou_seguro: true` e
//     `cortado: false`; o corte que não tira nada fica como sempre.
//     Tempo (17/11/2026), só com alvo: a primeira chamada tem prazo de
//     PRAZO_DA_PRIMEIRA_COM_ALVO_MS (20 s; estourou, volta o texto da pessoa com
//     `sem_tempo: true`, sem erro); o total é ORCAMENTO_COM_ALVO_MS (25 s): a nova tentativa só
//     começa se o gasto mais a chamada mais lenta couber, com o que falta como prazo.
//     `sem_tempo` só quando nenhuma resposta trouxe versão; com versões que não serviam e a nova
//     tentativa sem tempo, `nao_encurtou_seguro`. Os dois nunca vêm juntos. Sem alvo, nenhuma
//     chamada tem prazo.
//     A cena volta com `tempos_ms` (duração de cada chamada à IA, na ordem; diagnóstico, a tela
//     ignora).
//   - edicao | refazer → { text (a instrução em português; o envio traduz; o refazer
//     começa por "Refaz a cena"), conferencia }
//   Reprova só pela conferência (aspas e números) e pelo limite do campo: tamanho
//   menor nunca reprova nesses caminhos.
//   conferencia = { tem_que_aparecer, sumiram, numeros_faltando, inventados }. Sem
//   contexto_modelo, ou com outro kind, tudo como antes.
//   Limites de entrada (lerPedidoDoMelhorar): todo kind, com e sem contexto_modelo, até
//   PROMPT_MAX_CHARS = 6.000. Resposta acima do limite do campo: fim de frase ou de
//   palavra, nunca no meio (respostaNoLimite); o `mantido` do kind video continua.
// POST { text, tipo, contexto? } → 200 { texto, saida, provider, model }
//   "Escrever" do hub de vídeo pela IA incluída (decisão de 07/11/2026): a mesma
//   receita e a mesma conferência do pedido ao Claude, com a resposta na hora.
//   Limite de entrada por tipo (lerPedidoDoEscrever): briefing_cenas ("A ideia" do
//   vídeo de cenas) até IDEIA_DO_VIDEO_MAX = 6.000 (16/11/2026); roteiro, ideia, fala,
//   cena, pessoa e narracao_da_cena até BRIEFING_MAX = 4.000. A resposta acima de
//   `contexto.max` é cortada no fim de frase ou de palavra, nunca no meio.
//   narracao_da_cena (Lote 2, 18/11/2026): a narração em off de UMA cena da linha do tempo,
//   com `contexto.cena` (o texto da cena, até 2.000) e `contexto.segundos`; texto vazio vale
//   quando a cena vem (a IA escreve a partir dela). A fala tem de caber na cena com 1 s de
//   folga, na conta da tela (segundosDaFala): passou, uma correção.
//   Reescreve o pedido como um editor com o provedor conectado (papel
//   `generator` de app_settings.ai_providers).
// POST { kind: 'legenda', job_id, rede: 'instagram', instrucao?, legenda_atual? } (20/11/2026)
//   → 200 { legenda, hashtags, gancho, motivo_hashtags, pendencias, estrutura, provider, model }
//   A legenda sugerida no "Publicar este vídeo" do vídeo de cenas (docs/legenda-sugerida-publicar.md).
//   O código decide a estrutura pelo objetivo do briefing (sem briefing: "Gerar conversa"); a IA de
//   Texto escreve dentro dela, com briefing, falas e pedidos das cenas como dado
//   (_shared/legenda-do-video.ts). Validação fechada: rede que não é instagram 400, campo
//   desconhecido 400, `instrucao` até 500, `legenda_atual` até 2.200; vídeo que não existe 404.
//   Voz da marca só com `brief.seguir_marca` diferente de false; o que a marca proíbe vale sempre.
//   Conferência: gancho até 125 sem começar com # ou emoji, hashtag só no campo `hashtags` (até 3,
//   sem genéricas; política 'none' = nenhuma), tamanho da estrutura, pergunta no fim quando ela
//   pede, regras da marca e limite do canal (channels instagram_reel, padrão 2.200). Reprovou: UMA
//   nova tentativa com o motivo (sugerirComTentativas); ainda reprovou, o limite do canal é cortado
//   no fim de frase e o tamanho fora do alvo e o gancho longo passam (a tela avisa). A 1ª resposta
//   que só errou nisso fica de reserva: se a 2ª barrar, vier vazia ou falhar, vale a 1ª. Sem
//   reserva: 2ª vazia 502, 2ª que barra 422 invalid_edit com uma frase única para a pessoa (os
//   motivos ficam na correção à IA e no log). Hashtags no fim da `legenda_atual` e da resposta da
//   IA vão para a lista por código; hashtag no meio do texto reprova. Hashtag até 30 caracteres e
//   sem palavra proibida da marca. `legenda` = o texto com as hashtags no fim; `gancho` = { texto,
//   tamanho, limite, cabe }; `pendencias` = números do texto (sem as hashtags) que não estão no
//   vídeo nem no pedido (a legenda de antes não conta). Nada é gravado: a tela guarda a sugestão.
// `seguir_marca` (boolean, nos dois caminhos): voz da marca como opção de quem
//   escreve (12/11/2026). false = tom e público só do pedido, sem Persona, teses
//   nem acervo; ausente = segue a marca (clientes antigos e conector não mudam).
//
// Sem chave: 412 not_connected, com `details.integration` para a tela abrir
// a integração certa. O papel `generator` também é o que gera a peça.
//
// Auth: autenticado (verify_jwt = true no gateway + getUser aqui).

import { handlePreflight, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { createServiceClient, getUser } from '../_shared/supabase.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { chat, LlmError, resolveProvider, type DriverName } from '../_shared/llm.ts';
import {
  RETRY_DETALHE,
  contextoDeCena,
  lerContextoModelo,
  lerPedidoDoEscrever,
  lerPedidoDoMelhorar,
  melhorarPeloModelo,
  perdeuDetalhe,
  promptAssistMessages,
  respostaNoLimite,
  type ContextoModelo,
} from '../_shared/prompts/prompt-assist.ts';

import type { GuardrailsContent, PersonaContent, StrategyContent } from '../_shared/types.ts';
import { conferirEscritaIncluida, esquemaDaEscrita, mensagensDaEscrita } from '../_shared/escrita-incluida.ts';
import { lerContexto } from '../_shared/receitas-de-video.ts';
import { guardrailsSemEstilo, seguirMarcaDoCorpo } from '../_shared/seguir-marca.ts';
import {
  limiteDaLegenda,
  limparLegenda,
  numerosNovosNaLegenda,
  proibidasDaMarca,
} from '../_shared/editar-legenda.ts';
import {
  cenasDoVideo,
  estruturaDaLegenda,
  lerPedidoDaLegenda,
  linhaDoGancho,
  materialDoVideo,
  montarLegendaFinal,
  motivoDasHashtags,
  receitaDaLegendaDoVideo,
  separarHashtagsDoFim,
  sugerirComTentativas,
  type BriefDoVideo,
} from '../_shared/legenda-do-video.ts';

type Service = ReturnType<typeof createServiceClient>;

/** 25 MB: bem acima dos 2 min de fala que o microfone grava. */
const AUDIO_MAX_BYTES = 25 * 1024 * 1024;

/** Chave de cada provedor BYO; o gateway da Lovable não pede nenhuma. */
const DRIVER_SECRET: Partial<Record<DriverName, string>> = {
  openai: 'OPENAI_API_KEY',
  xai: 'XAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
};

async function vaultSecret(service: Service, name: string): Promise<string | null> {
  const { data } = await service.rpc('get_vault_secret', { _name: name });
  return typeof data === 'string' && data ? data : Deno.env.get(name) ?? null;
}

async function transcribe(req: Request, service: Service): Promise<Response> {
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return errorResponse(400, 'invalid_input', 'Nada foi gravado. Tente de novo.');
  }
  if (file.size > AUDIO_MAX_BYTES) {
    return errorResponse(400, 'invalid_input', 'Áudio grande demais. Grave um trecho menor.');
  }
  const key = await vaultSecret(service, 'ELEVEN_API_KEY');
  if (!key) {
    return errorResponse(412, 'not_connected', 'Conecte o ElevenLabs para falar em vez de digitar.', {
      integration: 'elevenlabs',
    });
  }

  const body = new FormData();
  body.append('model_id', 'scribe_v2');
  body.append('language_code', 'pt');
  body.append('tag_audio_events', 'false');
  body.append('file', file, file.name || 'fala.webm');
  const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST',
    headers: { 'xi-api-key': key },
    body,
  });
  if (r.status === 401) {
    return errorResponse(412, 'not_connected', 'A chave do ElevenLabs não foi aceita.', {
      integration: 'elevenlabs',
    });
  }
  if (!r.ok) {
    console.error(`[prompt-assist] scribe ${r.status}: ${(await r.text()).slice(0, 300)}`);
    return errorResponse(502, 'provider_error', 'Não deu para transcrever. Tente de novo.');
  }
  const text = ((await r.json()) as { text?: unknown }).text;
  if (typeof text !== 'string' || !text.trim()) {
    return errorResponse(422, 'empty_transcript', 'Não ouvi nada. Fale mais perto do microfone.');
  }
  return jsonResponse({ text: text.trim() });
}

async function loadActive<T>(service: Service, table: 'brand_persona' | 'brand_strategy' | 'guardrails'): Promise<T | null> {
  const { data } = await service.from(table).select('content').eq('status', 'active').maybeSingle();
  return ((data as { content?: T } | null)?.content ?? null) as T | null;
}

/** Quem fala, para quem e as teses: o contexto de marca dos dois caminhos. */
async function marcaEmTexto(service: Service): Promise<string> {
  const [persona, strategy] = await Promise.all([
    loadActive<PersonaContent>(service, 'brand_persona'),
    loadActive<StrategyContent>(service, 'brand_strategy'),
  ]);
  // persona pode ter vindo de uma versão antiga sem `identity`: nada aqui pode estourar
  const id = persona?.identity;
  return [
    id?.name ? `Quem fala: ${id.name}${id.role ? `, ${id.role}` : ''}. ${id.positioning ?? ''}` : '',
    id?.audience ? `Público da marca: ${id.audience}` : '',
    strategy?.theses?.length ? `Teses: ${strategy.theses.slice(0, 5).join(' | ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * O nome da marca do onboarding, para a conferência dos nomes no Encurtar (nunca vai à IA).
 * Sem nome, ou com erro de leitura, '' (o Encurtar segue com os nomes do texto).
 */
async function nomeDaMarca(service: Service): Promise<string> {
  const { data } = await service.from('app_settings').select('value').eq('key', 'onboarding').maybeSingle();
  const nome = ((data as { value?: { brand_name?: unknown } | null } | null)?.value ?? {}).brand_name;
  return typeof nome === 'string' ? nome.trim() : '';
}

async function geradorConectado(service: Service): Promise<Response | null> {
  const provider = await resolveProvider('generator');
  const secret = DRIVER_SECRET[provider.driver];
  if (secret && !(await vaultSecret(service, secret))) {
    return errorResponse(412, 'not_connected', 'Conecte a IA escolhida em Ajustes › IA para escrever.', {
      integration: provider.driver,
    });
  }
  return null;
}

/** "Escrever" do hub de vídeo: receita do tipo, resposta conferida, uma correção se precisar. */
async function escrever(
  service: Service,
  body: { text?: unknown; tipo?: unknown; contexto?: unknown; seguir_marca?: unknown },
): Promise<Response> {
  // a ideia do vídeo de cenas (briefing_cenas) vai a 6.000; os outros tipos, ao BRIEFING_MAX
  const lido = lerPedidoDoEscrever(body);
  if (!lido.ok) return errorResponse(400, 'invalid_input', lido.erro);
  const { pedido, tipo } = lido;
  const contexto = lerContexto(body.contexto);
  const falta = await geradorConectado(service);
  if (falta) return falta;
  const seguirMarca = seguirMarcaDoCorpo(body.seguir_marca);
  const marca = seguirMarca ? await marcaEmTexto(service) : '';

  let problemas: string[] = [];
  let ultimo: { texto: string; saida: Record<string, string> | null } | null = null;
  let quem = { provider: '', model: '' };
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const { system, user } = mensagensDaEscrita({ tipo, contexto, pedido, marca, problemas, seguirMarca });
    const result = await chat({
      role_hint: 'generator',
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      schema: esquemaDaEscrita(tipo),
    });
    quem = { provider: result.provider, model: result.model };
    const conferido = conferirEscritaIncluida(tipo, contexto, result.parsed, pedido);
    ultimo = { texto: conferido.texto, saida: conferido.saida };
    problemas = conferido.problemas;
    if (!problemas.length) break;
  }
  if (!ultimo?.texto) return errorResponse(502, 'provider_error', 'A IA não devolveu texto. Tente de novo.');
  // passou do limite mesmo depois da correção: corta no limite em vez de travar a pessoa,
  // no fim de frase ou de palavra, nunca no meio
  const texto = respostaNoLimite(ultimo.texto, contexto.max);
  return jsonResponse({ texto, saida: ultimo.saida, ...quem, ...(problemas.length ? { avisos: problemas } : {}) });
}

/**
 * "Melhorar prompt" pelo modelo de vídeo: o laço (instrução da ficha, conferência e uma
 * nova tentativa) vive em _shared/prompts/prompt-assist.ts, com a chamada à IA passada
 * daqui. A marca nunca muda a imagem do vídeo: cena, edição e refazer não recebem marca
 * nem acervo; a ideia recebe a voz da marca só com ela ligada, e só para o tom da narração.
 */
async function melhorarComModelo(
  service: Service,
  input: { text: string; contexto: ContextoModelo; max: number; seguirMarca: boolean },
): Promise<Response> {
  const marca = input.contexto.contexto === 'video_inteiro' && input.seguirMarca ? await marcaEmTexto(service) : '';
  // só na cena: o nome da marca, para a conferência dos nomes (o encurtamento protegido e a trava
  // do corte por código no caso comum); nunca vai à IA
  const nome = contextoDeCena(input.contexto.contexto) ? await nomeDaMarca(service).catch(() => '') : '';
  // o `chat` não aceita sinal de cancelamento: no prazo de uma chamada do Encurtar, o laço para
  // de esperar e a resposta que chegar depois é descartada (o pedido ao provedor segue até o fim).
  // O raciocínio mínimo só vem nas três versões (o Encurtar e o texto acima do limite); o Melhorar
  // comum chama o `chat` como sempre
  const feito = await melhorarPeloModelo({ ...input, marca, nomeDaMarca: nome }, async ({ system, user, schema, raciocinio }) => {
    const r = await chat({
      role_hint: 'generator',
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      schema,
      ...(raciocinio ? { raciocinio } : {}),
    });
    return { parsed: r.parsed, provider: r.provider, model: r.model, ...(r.raciocinio ? { raciocinio: r.raciocinio } : {}) };
  });
  if (!feito) return errorResponse(502, 'provider_error', 'A IA não devolveu texto. Tente de novo.');
  if (Array.isArray(feito.corpo.tempos_ms)) {
    // só números e categorias, nunca o texto da pessoa
    console.log('[prompt-assist] melhorar cena', JSON.stringify({
      chamadas: feito.chamadas,
      tempos_ms: feito.corpo.tempos_ms,
      sem_tempo: feito.corpo.sem_tempo === true,
      ...(Array.isArray(feito.corpo.saiu) ? { saiu: feito.corpo.saiu } : {}),
      ...(typeof feito.corpo.versao === 'number' ? { versao: feito.corpo.versao } : {}),
      ...(typeof feito.corpo.raciocinio === 'string' ? { raciocinio: feito.corpo.raciocinio } : {}),
      ...(feito.corpo.encurtado_para_caber === true ? { encurtado_para_caber: true } : {}),
      ...(feito.corpo.nao_encurtou_seguro === true ? { nao_encurtou_seguro: true } : {}),
      ...(typeof feito.corpo.minimo_sem_tirar_acao === 'number' ? { minimo_sem_tirar_acao: feito.corpo.minimo_sem_tirar_acao } : {}),
    }));
  }
  return jsonResponse(feito.corpo);
}

// ── Legenda sugerida do vídeo de cenas (kind 'legenda', 20/11/2026) ─────────

/** Regras da marca na legenda: com a voz da marca desligada, só o que ela proíbe (como no edit-slide). */
async function regrasDaMarca(service: Service, seguirMarca: boolean) {
  const [guardrails, persona] = await Promise.all([
    loadActive<GuardrailsContent>(service, 'guardrails'),
    seguirMarca ? loadActive<PersonaContent>(service, 'brand_persona') : Promise.resolve(null),
  ]);
  return {
    guardrails: guardrails && !seguirMarca ? guardrailsSemEstilo(guardrails) : guardrails,
    lexico: persona?.signature_lexicon,
  };
}

/** Limite da legenda do Reel: o da rede, 2.200 (F5: constante, sem ler channels.config). */
function limiteDoReel(_service: Service): Promise<number> {
  return Promise.resolve(limiteDaLegenda());
}

/** "Publicar este vídeo" no Instagram: a legenda escrita pela IA de Texto na estrutura do código. */
async function sugerirLegenda(service: Service, body: Record<string, unknown>): Promise<Response> {
  const lido = lerPedidoDaLegenda(body);
  if (!lido.ok) return errorResponse(400, 'invalid_input', lido.erro);
  // director_jobs não tem `timings`: a escolha da voz da marca do vídeo mora em brief.seguir_marca
  const { data: job, error } = await service
    .from('director_jobs')
    .select('id, brief, artifacts')
    .eq('id', lido.jobId)
    .maybeSingle();
  if (error) throw new Error(`director_jobs: ${error.message}`);
  if (!job) return errorResponse(404, 'not_found', 'Vídeo não encontrado.');
  const falta = await geradorConectado(service);
  if (falta) return falta;

  const brief = ((job as { brief?: unknown }).brief ?? null) as (BriefDoVideo & { seguir_marca?: unknown }) | null;
  const seguirMarca = seguirMarcaDoCorpo(brief?.seguir_marca);
  const [{ guardrails, lexico }, limite, voz] = await Promise.all([
    regrasDaMarca(service, seguirMarca),
    limiteDoReel(service),
    seguirMarca ? marcaEmTexto(service) : Promise.resolve(''),
  ]);
  const { falas, pedidos } = cenasDoVideo((job as { artifacts?: unknown }).artifacts);
  const material = materialDoVideo({ brief, falas, pedidos });
  const estrutura = estruturaDaLegenda(brief?.objetivo);
  const politica = guardrails?.dosage_rules?.hashtag_policy;
  const proibidas = proibidasDaMarca(guardrails, 'instagram_reel');
  // a legenda do campo pode trazer as hashtags no fim: elas vão à parte, e a regra `igual` olha só o texto
  const atual = separarHashtagsDoFim(limparLegenda(lido.legendaAtual));
  const receita = receitaDaLegendaDoVideo({
    estrutura, material, voz, seguirMarca, limite, proibidas,
    instrucao: lido.instrucao,
    legendaAtual: atual.texto,
    hashtagsAtuais: atual.hashtags,
    politicaHashtag: politica,
    emojiMax: guardrails ? (guardrails.dosage_rules?.emoji_max ?? 0) : null,
    pontuacaoProibida: guardrails?.banned_punctuation ?? [],
    metaforasProibidas: guardrails?.banned_metaphors ?? [],
    regrasDaMarca: Boolean(guardrails),
  });
  const pedir = (correcao?: string) => chat({
    role_hint: 'generator',
    messages: [
      { role: 'system', content: receita.instrucoes },
      { role: 'user', content: correcao ? `${receita.pedido}\n\nA RESPOSTA ANTERIOR FOI RECUSADA:\n${correcao}\nResponda de novo, corrigindo isso.` : receita.pedido },
    ],
    schema: receita.schema,
  });
  // conferência, nova tentativa, reserva e corte: _shared/legenda-do-video.ts (com teste)
  const feito = await sugerirComTentativas({
    pedir, limite, estrutura, politica, guardrails, lexico, proibidas,
    legendaAtual: atual.texto,
    registrar: (linha) => console.info(`[prompt-assist] ${linha}`),
  });
  if (!feito.ok) return errorResponse(feito.status, feito.status === 422 ? 'invalid_edit' : 'provider_error', feito.mensagem);

  const final = montarLegendaFinal(feito.legenda, feito.hashtags, limite);
  // números: no texto sem as hashtags, contra o vídeo inteiro (sem o teto do material) e o pedido.
  // A legenda de antes não é fonte: número inventado numa sugestão continua aparecendo depois
  const fonte = [materialDoVideo({ brief, falas, pedidos }, Infinity), lido.instrucao].join('\n');
  return jsonResponse({
    legenda: final,
    hashtags: feito.hashtags,
    gancho: linhaDoGancho(final),
    motivo_hashtags: motivoDasHashtags(feito.hashtags.length, politica),
    pendencias: numerosNovosNaLegenda(feito.legenda, fonte),
    estrutura: { objetivo: estrutura.objetivo, min: estrutura.min, max: estrutura.max },
    provider: feito.provider,
    model: feito.model,
  });
}

async function improve(req: Request, service: Service): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as {
    text?: unknown; kind?: unknown; max?: unknown; tipo?: unknown; contexto?: unknown; seguir_marca?: unknown;
    contexto_modelo?: unknown;
  };
  if (body.tipo !== undefined) return await escrever(service, body);
  // a legenda sugerida do vídeo de cenas tem corpo próprio (sem `text`): antes do Melhorar
  if (body.kind === 'legenda') return await sugerirLegenda(service, body as Record<string, unknown>);
  // até PROMPT_MAX_CHARS (6.000) em todo kind, com e sem contexto_modelo
  const pedido = lerPedidoDoMelhorar(body);
  if (!pedido.ok) return errorResponse(400, 'invalid_input', pedido.erro);
  const { text, kind, max } = pedido;
  // contexto do modelo de vídeo: validação fechada sempre que vem; só vale para vídeo e cena.
  // O `alvo` da cena vale até o `max` deste pedido; inválido é ignorado
  const lido = lerContextoModelo(body.contexto_modelo, { max });
  if (!lido.ok) return errorResponse(400, 'invalid_input', lido.erro);
  // Campos de vídeo (video, script, scene) são escritos aqui, pela IA de Texto
  // escolhida em Ajustes (decisão de 12/11/2026). Até então respondiam 410.
  // A marca nunca muda a imagem do vídeo: a instrução de cena não recebe marca
  // nem acervo, só o que a pessoa pediu.
  // App neutro (F1, 22/11/2026): os campos do Criar (pedido e slide) não recebem a marca.
  // Os de vídeo seguem como estão (o vídeo não muda nesta fase).
  const doCriar = kind === 'content' || kind === 'slide';
  const seguirMarca = !doCriar && seguirMarcaDoCorpo(body.seguir_marca);
  const semMarca = kind === 'scene' || !seguirMarca;

  const falta = await geradorConectado(service);
  if (falta) return falta;

  if (lido.contexto && (kind === 'video' || kind === 'scene')) {
    return await melhorarComModelo(service, { text, contexto: lido.contexto, max, seguirMarca });
  }

  const marca = semMarca ? '' : await marcaEmTexto(service);
  // o Contexto saiu (23/11/2026): o material vem só do que a pessoa escreveu
  const material = '';

  const { system, user } = promptAssistMessages({ text, kind, marca, material, max, seguirMarca });
  const pedir = (aviso?: string) =>
    chat({
      role_hint: 'generator',
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: aviso ? `${user}\n\n${aviso}` : user },
      ],
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { text: { type: 'string' } },
        required: ['text'],
      },
    });
  const textoDe = (r: Awaited<ReturnType<typeof pedir>>) => {
    const t = (r.parsed as { text?: unknown } | undefined)?.text;
    return typeof t === 'string' ? t.trim() : '';
  };
  // Melhorar nunca piora o vídeo: versão que encolheu o pedido, perdeu uma fala ou
  // passou do limite do campo (o fim seria cortado) tenta de novo uma vez;
  // persistindo, fica o que a pessoa escreveu. Os outros campos pedem texto curto
  // (slide, cena, fala) e seguem como antes.
  const piorou = (t: string) => kind === 'video' && (t.length > max || perdeuDetalhe(text, t, max));
  let result = await pedir();
  let improved = textoDe(result);
  if (!improved) return errorResponse(502, 'provider_error', 'A IA não devolveu texto. Tente de novo.');
  if (piorou(improved)) {
    result = await pedir(`${RETRY_DETALHE} Caiba em ${max} caracteres.`);
    const segunda = textoDe(result);
    if (segunda && !piorou(segunda)) improved = segunda;
    else {
      // fica o texto da pessoa; se ele mesmo passa do limite, corta no fim de palavra
      return jsonResponse({ text: respostaNoLimite(text, max), mantido: true, provider: result.provider, model: result.model });
    }
  }
  // fim de frase ou de palavra, nunca no meio
  improved = respostaNoLimite(improved, max);
  return jsonResponse({ text: improved, provider: result.provider, model: result.model });
}

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return errorResponse(405, 'invalid_input', 'Use POST.');

  try {
    const user = await getUser(req);
    if (!user) return errorResponse(401, 'unauthorized', 'Sessão inválida ou ausente.');
    const limited = await enforceRateLimit(user.id, 'prompt-assist');
    if (limited) return limited;

    const service = createServiceClient();
    const multipart = (req.headers.get('content-type') ?? '').startsWith('multipart/form-data');
    return multipart ? await transcribe(req, service) : await improve(req, service);
  } catch (err) {
    console.error('[prompt-assist] falhou:', err instanceof Error ? (err.stack ?? err.message) : String(err));
    if (err instanceof LlmError) return errorResponse(err.status, err.code, err.message);
    return errorResponse(500, 'internal', err instanceof Error ? err.message : String(err));
  }
});
