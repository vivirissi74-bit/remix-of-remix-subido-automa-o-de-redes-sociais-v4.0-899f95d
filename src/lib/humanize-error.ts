// Tradutor de erro para a tela. Mensagens chegam de três lugares — envelope
// das edge functions, erros do Supabase (Auth/PostgREST, em inglês) e o campo
// `error` gravado em jobs/cenas/publicações — e várias vazam jargão interno,
// erro de rede do runtime ou JSON de provedor. Aqui elas viram português com o
// próximo passo. Mensagens que já estão boas passam intactas (só os termos
// internos são trocados).
//
// PADRÃO DE TODA MENSAGEM DE ERRO DO APP (heurística 9 de Nielsen):
//   1. o que aconteceu, em português simples, do ponto de vista de quem usa;
//   2. o que fazer agora (conferir o endereço, tentar de novo, chamar o admin);
//   3. nunca código, URL de API, stack, JSON ou inglês.
// Toda mensagem de erro que vai para a tela passa por humanizeError — toast
// (o `toast.error` do app já faz isso), texto inline, alerta ou erro gravado.

import { avisarChaveRecusada } from "@/lib/chave-recusada";
import { formatCusto } from "@/lib/custo-em-real";
import {
  fraseDaChaveRecusada,
  lerChaveRecusada,
} from "../../supabase/functions/_shared/chave-recusada";

const GENERIC =
  "Algo falhou do nosso lado. Tente de novo em instantes; se continuar, avise o administrador.";

/** Por código do envelope `{ error: { code } }` — vale mais que o texto quando o texto é técnico. */
const BY_CODE: Record<string, string> = {
  unauthorized: "Sua sessão expirou. Entre de novo para continuar.",
  forbidden: "Só administradores podem fazer isso. Peça a um administrador da conta.",
  internal_error: GENERIC,
  internal: GENERIC,
  brand_reading:
    "A marca ainda está sendo lida. Espere a leitura terminar para criar peças com a voz nova.",
  zernio_not_configured:
    "O Zernio ainda não está conectado. Salve a chave de API em Ajustes › Integrações.",
  replicate_not_configured:
    "O Replicate ainda não está conectado. Um administrador precisa salvar o token em Ajustes › Integrações.",
};

/** Sem crédito o produto para e avisa: a mesma frase para todo provedor. */
const semCredito = (onde: string) =>
  `Falhou por falta de créditos ${onde}. Para retomar, coloque créditos na conta.`;

/** Erros em inglês do Supabase Auth/PostgREST e de rede. */
const BY_PATTERN: [RegExp, string][] = [
  // geração de peça (saga do Criar): o texto gravado em generation_jobs.error
  // fala de Roteador, Gerador, job e rota crua; aqui vira o que a pessoa faz agora
  [
    /^Nenhum canal habilitado/i,
    // F3: a saga não trava mais sem canal ligado; o texto fica para criações antigas
    "Esta criação parou por falta de formato. Escolha um formato no Criar e gere de novo.",
  ],
  [
    // a saga recusa geração só de Reel; na tela parada o botão já leva a Vídeos
    /^Vídeo não sai do Criar/i,
    "Vídeo não sai do Criar.",
  ],
  [
    /^Só o Reel está ligado/i,
    "Vídeo se cria em Vídeos. Para uma peça, escolha um formato no Criar e gere de novo.",
  ],
  [
    // HeyGen recusa criar avatar quando a conta chegou ao teto de grupos do plano
    /resource_limit_reached/i,
    "A sua conta da HeyGen chegou a um limite do plano (por exemplo, o de avatares). Apague na HeyGen o que você não usa mais, ou suba de plano, e tente de novo.",
  ],
  [
    /^Nenhuma versão ativa de guardrails/i,
    "As regras da marca ainda não estão ativas. Complete essa parte em Marca e gere de novo.",
  ],
  [
    /^Nenhuma versão ativa de persona/i,
    "A voz da marca ainda não está ativa. Complete essa parte em Marca e gere de novo.",
  ],
  [
    /^Nenhuma versão ativa de estratégia/i,
    "A estratégia da marca ainda não está ativa. Complete essa parte em Marca e gere de novo.",
  ],
  [
    /^Nenhuma versão ativa de /i,
    "O cadastro da marca está incompleto. Complete a Marca e gere de novo.",
  ],
  [
    /^O Roteador (retornou|não propôs)/i,
    "Não conseguimos entender o pedido desta vez. Tente de novo; se repetir, escreva o tema com mais detalhes.",
  ],
  [/^O Gerador (retornou|não retornou)/i, "O texto veio incompleto desta vez. Tente de novo."],
  [
    /^Job sem ângulo selecionado/i,
    "Falta escolher o ângulo da peça. Escolha um dos ângulos sugeridos para continuar.",
  ],
  [
    /^Job sem (classificação|briefing)|^Estado interno inconsistente/i,
    "Esta geração se perdeu no meio do caminho. Gere de novo em Criar.",
  ],
  // Conta do provedor (chave cadastrada) sem saldo: a OpenAI responde 429 para
  // isso também. Sem crédito, só avisa e diz como retomar (nada de outro provedor).
  [/^A conta do provedor de IA \(openai\) ficou sem saldo/i, semCredito("na OpenAI")],
  [/^A conta do provedor de IA \(xai\) ficou sem saldo/i, semCredito("na xAI")],
  [/^A conta do provedor de IA \(anthropic\) ficou sem saldo/i, semCredito("na Anthropic")],
  [/^A conta do provedor de IA \([\w-]+\) ficou sem saldo/i, semCredito("na conta da IA")],
  // provedor de IA do texto (mensagens do motor de IA gravadas no job)
  [
    /^Rate limit do provider de IA/i,
    "A IA está recebendo pedidos demais agora. Espere um minuto e tente de novo.",
  ],
  [
    /não retornou JSON válido para o schema/i,
    "A IA respondeu fora do formato esperado. Tente de novo.",
  ],
  [
    /não configurada\. Cadastre a key BYO/i,
    "Falta a chave de API da IA escolhida. Um administrador salva a chave em Ajustes › Integrações ou troca a IA em Ajustes › IA.",
  ],
  [
    /LOVABLE_API_KEY ausente/i,
    "A IA inclusa não está disponível nesta conta agora. Avise o administrador.",
  ],
  [/^Endpoint de embeddings|^Embedding com dimensão/i, GENERIC],
  // Zernio no plano grátis: limite de contas conectadas (402 ao conectar a próxima)
  [
    /payment method to connect more than (\d+) accounts?/i,
    "O plano atual do Zernio aceita $1 contas, e esse limite já foi atingido. Para conectar mais, cadastre um meio de pagamento na sua conta do Zernio ou desconecte uma conta aqui.",
  ],
  [
    /Zernio respondeu 402/i,
    "O Zernio pediu um plano pago para isso. Confira o plano e o meio de pagamento na sua conta do Zernio.",
  ],
  // carrossel no LinkedIn (documento PDF): o que o Zernio ou o LinkedIn devolvem em inglês
  [
    /document.*(too large|exceeds|file size|maximum size|too many pages)|(too large|too many pages).*document/i,
    "O LinkedIn recusou o documento do carrossel pelo tamanho. Tire alguns slides e publique de novo, ou publique no Instagram.",
  ],
  [
    /documentTitle|document title/i,
    "O LinkedIn pediu um título para o documento do carrossel. Publique de novo; se repetir, avise o administrador.",
  ],
  // antes de todos: "MCP generate_image: out of credits" também casa com erro do Higgsfield
  [/out of credits|higgsfield.*sem cr[ée]ditos/i, semCredito("no Higgsfield")],
  [/replicate.*sem cr[ée]dito/i, semCredito("no Replicate")],
  [/heygen.*(sem cr[ée]ditos|insufficient credit)/i, semCredito("no HeyGen")],
  [/elevenlabs.*cr[ée]ditos.*acabaram/i, semCredito("no ElevenLabs")],
  [
    /insufficient (credits?|balance|funds)|payment required|not enough credits|quota exceeded/i,
    semCredito("nesse serviço"),
  ],
  // produção de vídeo: erros internos do Diretor que chegavam crus à tela
  [
    /^MCP [a-z_]+: /i,
    'O Higgsfield recusou um passo da produção. Confira a conexão e os créditos em Ajustes › Integrações e clique em "Retomar produção".',
  ],
  [
    /budget_exceeded/i,
    "A produção parou no teto de créditos do Higgsfield definido para este vídeo. Aumente o teto ou retome para continuar.",
  ],
  [
    /ausente do vault/i,
    "Falta uma chave de integração. Confira Ajustes › Integrações e retome a produção.",
  ],
  // store-secret publicado não conhece a chave nova: versão velha no servidor
  [
    /fora da allowlist/i,
    "Este servidor ainda não aceita essa chave: a versão atual da integração não foi publicada. Peça ao administrador para publicar a função store-secret e tente de novo.",
  ],
  // Higgsfield recusa o endereço de retorno: a conexão publicada está velha
  [
    /registro do client falhou|invalid_redirect_uri|not in the trusted list/i,
    "O Higgsfield recusou o endereço de retorno desta conexão. A versão atual da integração ainda não foi publicada: peça ao administrador para publicar a função higgsfield-oauth e tente de novo.",
  ],
  // rede do runtime (Deno/Node), quando vaza da edge function
  [
    /error sending request|client error \(connect\)|connection (refused|reset|closed)|econnrefused|econnreset|socket hang up|fetch failed/i,
    "Não conseguimos falar com o serviço agora. Tente de novo em instantes.",
  ],
  [
    /timed? ?out|timeout|aborterror|signal (is|has been) aborted/i,
    "O serviço demorou demais para responder. Tente de novo em instantes.",
  ],
  [
    /certificate|ssl|tls handshake|invalid peer/i,
    "A conexão segura com o serviço falhou. Tente de novo; se repetir, confira o endereço.",
  ],
  [
    /invalid api key|incorrect api key|invalid (access )?token|api key (is )?(invalid|missing)/i,
    "A chave de API foi recusada. Confira a chave em Ajustes › Integrações.",
  ],
  [
    /unexpected token|is not valid json|json\.parse|unexpected end of json/i,
    "O serviço respondeu algo que não entendemos. Tente de novo em instantes.",
  ],
  [/invalid login credentials/i, "E-mail ou senha incorretos. Confira e tente de novo."],
  [
    /email not confirmed/i,
    "Seu e-mail ainda não foi confirmado. Abra o link que enviamos e tente de novo.",
  ],
  [
    /user already registered|already been registered/i,
    "Este e-mail já tem conta. Use “Entrar” ou “Esqueci minha senha”.",
  ],
  [/password should be at least (\d+)/i, "A senha precisa ter pelo menos $1 caracteres."],
  [/new password should be different/i, "A nova senha precisa ser diferente da atual."],
  [
    /rate limit|too many requests/i,
    "Muitas tentativas seguidas. Espere alguns minutos e tente de novo.",
  ],
  [/jwt expired|invalid jwt|refresh token/i, "Sua sessão expirou. Entre de novo para continuar."],
  [
    /row-level security|permission denied|violates.*policy/i,
    "Você não tem permissão para isso. Peça a um administrador da conta.",
  ],
  [/duplicate key value/i, "Isso já existe. Recarregue a página para ver a versão atual."],
  // falha do HeyGen ao processar (inclui quando ele não consegue BAIXAR o
  // nosso vídeo/áudio): fica antes do padrão de rede, que confundia isso com
  // "sem internet" do lado de quem usa
  [
    /paid_plan_required|can_not_use_instant_voice_cloning/i,
    "O plano do ElevenLabs não inclui clonar voz. Assine o Starter ou escolha outra voz.",
  ],
  [
    /duration_mismatch/i,
    "A fala nova não cabe no tempo do vídeo (o HeyGen aceita até 15% de diferença). Ajuste a fala ao tamanho do vídeo e crie de novo.",
  ],
  [
    /^A HeyGen não conseguiu .*(fetch|download|baixar|access|url)/i,
    'O HeyGen não conseguiu baixar o vídeo ou o áudio desta produção. Confira se o vídeo é MP4 (H.264) de até 30 s e clique em "Retomar produção".',
  ],
  [
    /^A HeyGen não conseguiu/i,
    "O HeyGen recusou esta produção. Veja o motivo em Detalhe técnico e retome.",
  ],
  // só o erro do PRÓPRIO navegador (frase inteira): um texto de provedor que
  // contém "failed to fetch" não é falta de internet de quem usa
  [
    /^(TypeError: )?(Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed)$/i,
    "Sem conexão com o servidor. Confira sua internet e tente de novo.",
  ],
  [/edge function returned a non-2xx/i, GENERIC],
  // provedores de vídeo/voz (texto cru que fica gravado no job)
  [
    /max \d+ concurrent job/i,
    "O Higgsfield está no limite de gerações simultâneas. Espere a atual terminar; a produção continua sozinha.",
  ],
  // estados da geração (resume-job)
  [
    /estado (terminal|não retomável)/i,
    "Esta geração já terminou e não pode ser retomada. Gere de novo em Criar.",
  ],
  [
    /ainda em processamento/i,
    "Esta geração ainda está rodando. Espere alguns minutos antes de tentar de novo.",
  ],
  [/aguardando revisão humana/i, "Esta geração já está pronta. Revise as peças na Biblioteca."],
];

const PROVIDER_NAMES: Record<string, string> = {
  elevenlabs: "ElevenLabs",
  higgsfield: "Higgsfield",
  replicate: "Replicate",
  heygen: "HeyGen",
  zernio: "Zernio",
  tiktok: "TikTok",
  instagram: "Instagram",
};

/** Provedores de IA com a chave do cliente, no erro "Erro do provider de IA (…)". */
const NOMES_DA_IA: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  xai: "xAI",
};

/** Termos internos que vazam em mensagens que, fora isso, estão boas. */
const TERMS: [RegExp, string][] = [
  // artigo junto: "o job" vira "a geração", não "o geração"
  [/\bO jobs? de (geração|regeneração)/g, "A geração"],
  [/\bo jobs? de (geração|regeneração)/g, "a geração"],
  [/\bO job\b/g, "A geração"],
  [/\bo job\b/g, "a geração"],
  [/\bum job\b/g, "uma geração"],
  [/\bUm job\b/g, "Uma geração"],
  [/\bJobs de (geração|regeneração)/g, "Gerações"],
  [/\bjobs de (geração|regeneração)/g, "gerações"],
  [/\bJob de (geração|regeneração)/g, "Geração"],
  [/\bjob de (geração|regeneração)/g, "geração"],
  [/\bJobs\b/g, "Gerações"],
  [/\bJob\b/g, "Geração"],
  [/\bjobs\b/g, "gerações"],
  [/\bjob\b/g, "geração"],
  [/gate de tom/gi, "teste de tom"],
  [/itens do corpus/gi, "itens selecionados"],
  [/\bcorpus\b/gi, "textos selecionados"],
  [/Brand kit/gi, "Identidade visual"],
  [/\bkeyframes?\b/gi, "quadros"],
  [/\bstoryboard\b/gi, "roteiro de cenas"],
  [/\bAPI keys?\b/gi, "chave de API"],
  [/ no Vault\b/g, ""],
  [/ do Vault\b/g, ""],
  [/\/config\/usuarios/g, "Ajustes › Usuários"],
  [/\/config\/ia\b/g, "Ajustes › IA"],
  // F5: Canais virou Contas
  [/\/marca\/canais\b/g, "Contas"],
  // a tela "Config" virou "Ajustes"; a seta do caminho é "›"
  [/\bConfig (?:→|>|›) /g, "Ajustes › "],
  [/\b(Ajustes|Marca|Vídeos|Biblioteca)((?: › [A-ZÀ-Ú][\wÀ-ú]*)*) → (?=[A-ZÀ-Ú])/g, "$1$2 › "],
  [/\b(Ajustes|Marca|Vídeos|Biblioteca)((?: › [A-ZÀ-Ú][\wÀ-ú]*)*) → (?=[A-ZÀ-Ú])/g, "$1$2 › "],
  [/ \(store-secret\)/g, ""],
  // a rota /criar é a tela Criar do menu (não o Início)
  [/\/criar\b/g, "Criar"],
  [/nesta instância/g, "nesta conta"],
  // o botão do cartão do vídeo se chama "Retomar produção" (o motor escreve "checkpoint")
  [/Retomar do checkpoint/g, "Retomar produção"],
];

function translateTerms(text: string): string {
  return TERMS.reduce((acc, [rx, to]) => acc.replace(rx, to), text);
}

/**
 * Converte uma mensagem crua em texto para o usuário.
 * `code` é o código do envelope da edge function, quando houver.
 */
export function humanizeError(message: string | null | undefined, code?: string | null): string {
  const raw = (message ?? "").trim();
  if (code && BY_CODE[code]) return BY_CODE[code];
  if (!raw) return GENERIC;

  // teto de gasto do mês (director-advance, generate-video, video-edit): o servidor
  // escreve em dólar com ponto ("US$ 100.00"); a tela mostra em real pela cotação
  if (/teto (?:de gasto|mensal)/i.test(raw) && /US\$\s?\d/.test(raw)) {
    return passthrough(
      raw.replace(/US\$\s?(\d+(?:[.,]\d+)?)/g, (_, n: string) =>
        formatCusto(Number(n.replace(",", "."))),
      ),
    );
  }

  // peça reprovada na revisão automática: o diagnóstico gravado fala a língua
  // do motor ("juiz", "Camada 6", "reescritas") e não vai para a tela
  const reprovada = reviewRejection(raw);
  if (reprovada) return reprovada;

  // gatilho director_jobs_guard: teto de vídeos em produção, com a contagem real
  const ativas = raw.match(/já existem (\d+) produções ativas/i);
  if (ativas) {
    return `Já há ${ativas[1]} vídeos em produção, e o máximo é 3 ao mesmo tempo. Espere um terminar ou cancele um em Vídeos para gerar outro.`;
  }

  // "Erro inesperado na geração: <detalhe>": vale o detalhe quando ele tem
  // tradução própria (rede, crédito, chave); senão, a frase genérica
  const inesperado = raw.match(/^Erro inesperado na geração:\s*([\s\S]*)$/i);
  if (inesperado) {
    const detalhe = inesperado[1].trim();
    if (!detalhe) return GENERIC;
    const traduzido = humanizeError(detalhe);
    return traduzido === passthrough(detalhe) ? GENERIC : traduzido;
  }

  // chave do cliente recusada (OpenAI, Claude pela chave, Grok): o servidor manda
  // o motivo como código ("…HTTP 401): chave_expirada"); de um servidor anterior,
  // o texto cru só serve para escolher o motivo. A frase diz o provedor, a causa e
  // onde trocar; quem mostra a conexão relê o estado (Ajustes, seletor de IA).
  const recusa = lerChaveRecusada(raw);
  if (recusa) {
    avisarChaveRecusada(recusa, raw);
    return fraseDaChaveRecusada(recusa);
  }

  // provedor de IA do texto: o código HTTP decide, o detalhe cru não aparece
  const ia = raw.match(/^Erro do provider de IA \((.*?), HTTP (\d{3})\)/i);
  if (ia) {
    const n = Number(ia[2]);
    const nome = NOMES_DA_IA[ia[1].toLowerCase()];
    // 403 de provedor com chave que não fala da chave (país não atendido, conta sem
    // crédito): a chave vale, então não manda trocá-la
    if (n === 403 && nome)
      return `A ${nome} recusou o pedido. Tente de novo; se repetir, escolha outra IA em Ajustes › IA.`;
    if (n === 401 || n === 403) {
      return nome
        ? `A ${nome} recusou a chave de API. Confira a chave em Ajustes › IA.`
        : "A IA do texto recusou a chave de API. Confira a chave em Ajustes › IA.";
    }
    if (n === 402) return semCredito("na IA do texto");
    if (n === 429)
      return "A IA está recebendo pedidos demais agora. Espere um minuto e tente de novo.";
    if (n >= 500) return "A IA do texto está instável agora. Tente de novo em instantes.";
    return "A IA do texto não aceitou o pedido. Tente de novo; se repetir, troque a IA em Ajustes › IA.";
  }

  // endereço que não existe: diz qual, para a pessoa conferir a digitação
  if (
    /dns error|lookup address|name or service not known|enotfound|no such host|nodename nor servname/i.test(
      raw,
    )
  ) {
    const host = raw.match(/https?:\/\/(?:www\.)?([^/\s)]+)/i)?.[1];
    return host
      ? `Não encontramos o endereço ${host}. Confira se está digitado certo.`
      : "Não encontramos esse endereço. Confira se está digitado certo.";
  }

  for (const [rx, to] of BY_PATTERN) {
    const m = raw.match(rx);
    if (m) return to.replace("$1", m[1] ?? "");
  }

  // JSON cru de provedor ("elevenlabs 401: {...}", "HTTP 500 {...}")
  const provider = raw.match(/^([\w .-]{2,30}?)\s*(?:HTTP\s*)?(\d{3})\s*:?\s*[{[]/i);
  if (provider) {
    const raw_name = provider[1].trim();
    const name = PROVIDER_NAMES[raw_name.toLowerCase()] ?? raw_name;
    const n = Number(provider[2]);
    if (n === 401 || n === 403)
      return `O ${name} recusou a chave de API. Confira a chave em Ajustes › Integrações.`;
    if (n === 402) return semCredito(`no ${name}`);
    if (n === 429) return `O ${name} pediu uma pausa. Espere alguns minutos e tente de novo.`;
    if (n >= 500) return `O ${name} está instável agora. Tente de novo em instantes.`;
    return `O ${name} não aceitou o pedido. Tente de novo; se repetir, confira a integração em Ajustes › Integrações.`;
  }

  // código HTTP solto ("status 503", "HTTP 404") sem mensagem útil
  const status = raw.match(/\b(?:status|http|code)\s*:?\s*(\d{3})\b/i)?.[1];
  if (status && /^[\w\s:().-]*$/.test(raw)) {
    const n = Number(status);
    if (n === 404) return "Não encontramos o que você pediu. Recarregue a página e tente de novo.";
    if (n === 429) return "Muitas tentativas seguidas. Espere alguns minutos e tente de novo.";
    if (n === 401 || n === 403)
      return "O acesso foi recusado. Confira a conexão em Ajustes › Integrações ou entre de novo.";
    if (n >= 500) return "O serviço está instável agora. Tente de novo em instantes.";
  }

  // Mensagens de banco/Postgres e stack traces não ajudam ninguém
  if (
    /\b(relation|column|constraint|syntax error|null value|PGRST\d+|TypeError|ReferenceError)\b/.test(
      raw,
    )
  ) {
    return GENERIC;
  }

  // texto técnico em inglês que não caiu em nenhum caso acima: frase genérica
  if (looksEnglish(raw)) return GENERIC;

  return passthrough(raw);
}

/** Mensagem que já está boa: só troca os termos internos e fecha com ponto. */
function passthrough(raw: string): string {
  const text = translateTerms(raw);
  return /[.!?…]$/.test(text) ? text : `${text}.`;
}

const POR_EXTENSO = ["", "uma nova tentativa", "duas novas tentativas", "três novas tentativas"];

/** Palavras do motor que nunca aparecem para a pessoa. */
const BASTIDOR = /juiz|camada|linter|grounding|reescrit|auditoria|[_{}[\]<>]/i;

const MOTIVO_MAX = 140;

/**
 * Peça reprovada depois das reescritas. O motor grava
 * "reprovada após N reescritas: juiz: Camada 6: …; Camada 8: … | linter: regra ("trecho")".
 * Devolve a frase da tela (com "Motivo: …" quando dá para tirar um motivo
 * legível da primeira falha) ou null quando o texto não é esse erro.
 */
function reviewRejection(raw: string): string | null {
  const m = raw.match(
    /^(?:pe[çc]a )?reprovad[ao] ap[óo]s (\d+) (?:reescritas?|tentativas?)\s*:?\s*([\s\S]*)$/i,
  );
  if (!m) return null;
  const n = Number(m[1]);
  const tentativas = POR_EXTENSO[n] ?? `${n} novas tentativas`;
  // tema fora do público da marca: tentar de novo repete a mesma recusa
  if (offAudience(m[2])) {
    return "O tema ficou vago para o público do pedido, e a revisão de qualidade não aprovou o texto. Diga no tema para quem é a peça e tente de novo.";
  }
  const base = `O texto não passou na revisão de qualidade depois de ${tentativas}. Tente de novo ou escreva o tema de outro jeito.`;
  const motivo = rejectionReason(m[2]);
  return motivo ? `${base} Motivo: ${motivo}` : base;
}

/** A primeira falha da revisão é de público ou persona? */
function offAudience(summary: string): boolean {
  const first = summary
    .split(" | ")[0]
    .replace(/^juiz:\s*/i, "")
    .trim();
  return /^(?:P[úu]blico|Persona)[^:.]{0,30}:/i.test(first);
}

/** Rótulos do revisor no começo da falha: "Camada 6:", "Camada 2 e Camadas 3-4:", "Público e Persona:". */
const REVIEW_LABEL =
  /^(?:Camadas?\s*[\d\-–]+(?:\s*(?:e|,)\s*Camadas?\s*[\d\-–]+)*|[A-ZÁÉÍÓÚÂÊÔÃÕÇ][^:.;]{0,30})\s*:\s*/;

function rejectionReason(summary: string, itemUnico = false): string | null {
  // só a primeira falha (as classes vêm separadas por " | "); um item do
  // diagnóstico já é uma falha só, e o " | " dele é texto
  const first = (itemUnico ? summary : cortarFora(summary, / \| /g)).trim();
  if (!first) return null;

  // regras de escrita e checagem de fatos gravam identificadores, não frases
  if (/^linter:/i.test(first)) {
    return /channel_limit_chars/.test(first)
      ? "o texto passou do limite de caracteres do formato."
      : "o texto usou uma palavra ou um formato que as regras da marca não permitem.";
  }
  if (/^grounding:/i.test(first)) {
    return "o texto citou um dado que não está no seu pedido.";
  }

  // revisão de qualidade: frase escrita pelo revisor, sem os rótulos do motor
  const corpo = cortarFora(first.replace(/^juiz:\s*/i, ""), /;\s*(?=Camadas?\s*\d)/gi)
    .replace(REVIEW_LABEL, "")
    // "hook" é masculino e "abertura" feminino: o artigo vai junto
    .replace(/\b([Oo])s? hooks?\b/g, (_m, o: string) => (o === "O" ? "A abertura" : "a abertura"))
    .replace(/\b([Dd])o hook\b/g, (_m, d: string) => `${d}a abertura`)
    .replace(/\b([Nn])o hook\b/g, (_m, n: string) => `${n}a abertura`)
    .replace(/\bhook\b/gi, "abertura")
    // "contrato" é masculino e "voz" feminino: o artigo vai junto
    .replace(/\b(ao|do|no|o) contrato de voz\b/gi, (_m, artigo: string) => {
      const troca = { ao: "à", do: "da", no: "na", o: "a" }[artigo.toLowerCase()] ?? "a";
      const maiuscula = artigo[0] !== artigo[0].toLowerCase();
      return `${maiuscula ? troca[0].toUpperCase() + troca.slice(1) : troca} voz da marca`;
    })
    .replace(/contrato de voz/gi, "voz da marca")
    .replace(/\s*\(?\.{3}\)?\.?\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  if (corpo.length < 12 || BASTIDOR.test(corpo) || looksEnglish(corpo)) return null;

  // frases inteiras que cabem no limite; a primeira, se for longa, é cortada na palavra
  const frases = separarFrases(corpo);
  let motivo = "";
  for (const frase of frases) {
    const proxima = `${motivo} ${frase.trim()}`.trim();
    if (proxima.length > MOTIVO_MAX) break;
    motivo = proxima;
  }
  if (!motivo) {
    const corte = corpo.slice(0, MOTIVO_MAX);
    return `${corte.slice(0, Math.max(corte.lastIndexOf(" "), 60)).replace(/[,;:\s]+$/, "")}…`;
  }
  return /[.!?…]$/.test(motivo) ? motivo : `${motivo}.`;
}

/**
 * Marca cada posição do texto que está dentro de aspas ou de parênteses.
 * `aberto` diz que sobrou aspa ou parêntese sem par.
 */
function marcarCitacoes(texto: string, comAspas: boolean): { dentro: boolean[]; aberto: boolean } {
  const dentro: boolean[] = new Array(texto.length).fill(false);
  const letra = /[\p{L}\p{N}]/u;
  let parenteses = 0;
  let aspa: string | null = null;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspa) {
      dentro[i] = true;
      // o apóstrofo no meio da palavra (d'água) não fecha a citação
      if (c === aspa && !(c === "'" && letra.test(texto[i + 1] ?? ""))) aspa = null;
      continue;
    }
    if (comAspas) {
      if (c === '"' || c === "«") aspa = c === '"' ? '"' : "»";
      else if (c === "“") aspa = "”";
      else if ((c === "'" || c === "‘") && !letra.test(texto[i - 1] ?? "")) {
        aspa = c === "'" ? "'" : "’";
      }
    }
    if (c === "(") parenteses++;
    else if (c === ")") parenteses = Math.max(0, parenteses - 1);
    dentro[i] = aspa !== null || parenteses > 0;
  }
  return { dentro, aberto: aspa !== null || parenteses > 0 };
}

/**
 * Posições dentro de citação. Aspa ou parêntese sem par não vale como
 * citação: a marcação é refeita sem as aspas e, se ainda sobrar parêntese
 * aberto, sem nada (o texto volta a ser cortado como texto corrido).
 */
function citacoes(texto: string): boolean[] {
  const comAspas = marcarCitacoes(texto, true);
  if (!comAspas.aberto) return comAspas.dentro;
  const semAspas = marcarCitacoes(texto, false);
  return semAspas.aberto ? new Array(texto.length).fill(false) : semAspas.dentro;
}

/** O texto até o primeiro separador (regex global) que está fora de aspas e parênteses. */
function cortarFora(texto: string, separador: RegExp): string {
  const dentro = citacoes(texto);
  for (const m of texto.matchAll(separador)) {
    if (!dentro[m.index]) return texto.slice(0, m.index);
  }
  return texto;
}

/**
 * Separa o texto em frases. A pontuação só fecha a frase fora de aspas e de
 * parênteses e seguida de espaço (ou do fim): as reticências de uma citação
 * ("a frase 'Na próxima reunião...' aparece duas vezes.") ficam dentro dela.
 */
function separarFrases(texto: string): string[] {
  const dentro = citacoes(texto);
  const frases: string[] = [];
  let inicio = 0;
  for (let i = 0; i < texto.length; i++) {
    if (dentro[i] || !/[.!?…]/.test(texto[i])) continue;
    if (!/^(?:\s|$)/.test(texto.slice(i + 1))) continue;
    frases.push(texto.slice(inicio, i + 1).trim());
    inicio = i + 1;
  }
  const resto = texto.slice(inicio).trim();
  if (resto) frases.push(resto);
  return frases.filter(Boolean);
}

/**
 * Um item do diagnóstico do revisor (audit.judge.diagnosis) na língua da tela:
 * sem "Camada N:", sem termos do motor e sem a nota de corte. null quando não
 * sobra uma frase legível (a tela então não mostra o item).
 */
export function motivoDaRevisao(item: string | null | undefined): string | null {
  const texto = (item ?? "").trim();
  if (!texto || /nota de corte|\bscore\b/i.test(texto)) return null;
  // regra reprovada sem nota do revisor: só o identificador, nada para ler
  if (/^Regra\s+["“'‘][^"”'’]*["”'’]\s+reprovada\s*[.:]?$/i.test(texto)) return null;
  return rejectionReason(texto, true);
}

/** Inglês técnico (sem marca de português) não vai para a tela. */
function looksEnglish(text: string): boolean {
  const portuguese = /[ãõçáéíóúâêôà]|\b(não|para|com|uma?|seu|sua|ou|está|foi|tente|confira)\b/i;
  const english =
    /\b(the|failed|error|invalid|cannot|can't|could not|unable|request|response|undefined|null|missing|not found|denied|is not|does not)\b/i;
  return english.test(text) && !portuguese.test(text);
}

/**
 * O erro gravado diz que falta a chave da IA escolhida (`_shared/llm.ts`: "…
 * não configurada. Cadastre a key BYO…"). Depois que a pessoa conecta, o erro
 * antigo continua no lote até a próxima tentativa.
 */
export function faltouChaveDaIa(erro?: string | null): boolean {
  return /não configurada\. Cadastre a key BYO/i.test(erro ?? "");
}

/**
 * Falha do lote de fotos da peça, com a causa quando o servidor guardou o
 * detalhe (`slide_images_job.error_detail`). Sem detalhe útil, vale a frase do
 * lote. Termina no próximo passo ("Tentar de novo"), menos com `semProximo`:
 * quando a tela não mostra esse botão (a trava de conexão está no lugar dele).
 */
export function falhaDasFotos(
  error: string | null | undefined,
  detalhe: string | null | undefined,
  { semProximo = false }: { semProximo?: boolean } = {},
): string {
  const proximo = (frase: string) => (semProximo ? "" : ` ${frase}`);
  // O detalhe é do primeiro slide que falhou; quando o lote parou por uma causa
  // própria (sem crédito, chave recusada), `error` já traz essa frase e ela vale.
  const generica = !error || /^Falha ao gerar \d+ de|^A foto não saiu/i.test(error);
  // a chave da IA de Imagem foi recusada (o código vem no detalhe do slide): a
  // frase diz o provedor e onde trocar; tentar de novo só depois da chave nova
  const recusa = generica ? lerChaveRecusada(detalhe) : null;
  if (recusa) {
    const passo =
      recusa.motivo === "sem_acesso_ao_modelo"
        ? "Próximo: escolha outro modelo e clique em Tentar de novo."
        : "Próximo: troque a chave e clique em Tentar de novo.";
    return `${humanizeError(detalhe)}${proximo(passo)}`;
  }
  const http = generica ? Number(detalhe?.match(/\bHTTP\s*(\d{3})\b/i)?.[1] ?? 0) : 0;
  if (
    generica &&
    (http >= 500 || /temporarily unavailable|upstream_error|overloaded/i.test(detalhe ?? ""))
  )
    return `O serviço de imagem ficou indisponível agora.${proximo("Próximo: clique em Tentar de novo em alguns minutos.")}`;
  if (http === 429)
    return `O serviço de imagem pediu uma pausa.${proximo("Próximo: espere alguns minutos e clique em Tentar de novo.")}`;
  if (generica && error)
    return `${humanizeError(error).replace(/\s*[—-]\s*regenere os slides que faltaram\.?$/i, ".")}${proximo("Próximo: clique em Tentar de novo.")}`;
  return error
    ? humanizeError(error)
    : `Algumas fotos falharam.${proximo("Próximo: clique em Tentar de novo.")}`;
}
