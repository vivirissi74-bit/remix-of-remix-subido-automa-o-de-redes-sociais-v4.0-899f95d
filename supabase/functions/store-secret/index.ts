// store-secret — grava API keys BYO (OpenAI/Tavily/Zernio/Apify…) no Supabase Vault.
// Contrato: docs/07-contratos-backend.md §3.8 e §7; Vault em 04-modelo-de-dados.md §11.
// TAVILY_API_KEY habilita a pesquisa web na instância só-gateway (web-search.ts).
// ZERNIO_API_KEY habilita publicação/agendamento real (zernio-proxy — docs/10 Eixo 1).
//
// POST { name, value }        → 200 { ok: true, conferida: boolean, aviso? }
//                                (admin only; allowlist de nomes). Antes de gravar,
//                                uma chamada de teste gratuita ao provedor quando
//                                existe uma (teste-chave.ts). Chave inválida, revogada
//                                ou sem permissão → 422 key_rejected, nada é gravado;
//                                a mensagem diz o motivo (details.motivo). Conta sem
//                                saldo ou provedor sem resposta → grava e devolve
//                                nao_conferida (frase) + motivo.
// POST { action:'delete', name } → 200 { ok: true, removed: name }  (admin only;
//                                mesma allowlist). Esvazia o segredo no Vault: o
//                                status e todos os leitores tratam vazio como ausente.
// GET  ou POST {action:'status'} → 200 { configured: ['OPENAI_API_KEY', ...] }
//
// Regras de ouro:
// - O valor NUNCA é logado nem retornado; não existe endpoint de leitura para o
//   frontend — a UI só vê "configurada/não configurada".
// - A escrita usa rpc store_vault_secret com o client AUTENTICADO do usuário:
//   a função SQL é SECURITY DEFINER e revalida admin via auth.uid().
// - A checagem de admin também acontece aqui (verify_jwt só garante "autenticado").

import { handlePreflight, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { createServiceClient, createUserClient, getUser } from '../_shared/supabase.ts';
import {
  APRESENTADOR_EM_OUTRA_CONTA, avisoDaConta, MARCAS_DE_APRESENTADOR, conferir, elevenExiste, heygenExiste, type Item, VOZ_EM_OUTRA_CONTA,
} from './conta.ts';
import { avisoDoTeste, chaveRecusada, testarChave } from './teste-chave.ts';
import { conferirChaveAnthropic } from '../_shared/llm.ts';
import { esquecerCarimboDoSegredo } from '../_shared/chave-recusada.ts';

// Toda credencial de fornecedor que a instância usa entra por aqui — é o único
// caminho de escrita no Vault que o app oferece, e a regra é que o CLIENTE
// forneça todas, pelo onboarding. Não há segredo que dependa de alguém abrir o
// SQL editor: os *_CRON_SECRET a instância gera sozinha no seed, os
// *_WEBHOOK_SECRET os próprios `setup` do Zernio e do Replicate gravam, e o
// HF_MCP_CLIENT_ID sai do OAuth do Higgsfield.
const SECRET_ALLOWLIST = [
  'OPENAI_API_KEY',
  'XAI_API_KEY',
  // Claude pela chave de API (decisão do Samuel, 11/11/2026)
  'ANTHROPIC_API_KEY',
  'TAVILY_API_KEY',
  'FIRECRAWL_API_KEY',
  'ZERNIO_API_KEY',
  'REPLICATE_API_TOKEN',
  'ELEVEN_API_KEY',
  'ELEVEN_VOICE_ID',
  'HEYGEN_API_KEY',
  'HIGGSFIELD_API_KEY',
  'APIFY_TOKEN',
  'TREG_API_TOKEN',
  'RENDER_WORKER_URL',
  'RENDER_WORKER_TOKEN',
] as const;
type SecretName = (typeof SECRET_ALLOWLIST)[number];

/**
 * Validação de formato por nome (rejeita valor obviamente inválido — 07 §3.8).
 * Antes era um mapa de prefixos; virou função porque nem toda key tem prefixo
 * textual simples (a do Zernio é sk_ + 64 hex exatos).
 */
const FORMAT_VALIDATORS: Record<SecretName, { hint: string; valid: (v: string) => boolean }> = {
  OPENAI_API_KEY: { hint: 'prefixo "sk-"', valid: (v) => v.startsWith('sk-') },
  // Grok (xAI): chaves do console.x.ai começam com "xai-".
  XAI_API_KEY: { hint: 'prefixo "xai-"', valid: (v) => v.startsWith('xai-') },
  // chaves do console da Anthropic começam com "sk-ant-"
  ANTHROPIC_API_KEY: { hint: 'prefixo "sk-ant-"', valid: (v) => v.startsWith('sk-ant-') },
  TAVILY_API_KEY: { hint: 'prefixo "tvly-"', valid: (v) => v.startsWith('tvly-') },
  FIRECRAWL_API_KEY: { hint: 'prefixo "fc-"', valid: (v) => v.startsWith('fc-') },
  ZERNIO_API_KEY: { hint: 'formato "sk_" + 64 hex', valid: (v) => /^sk_[0-9a-f]{64}$/.test(v) },
  REPLICATE_API_TOKEN: {
    hint: 'prefixo "r8_"',
    valid: (v) => /^r8_[A-Za-z0-9_-]{20,}$/.test(v),
  },
  // A ElevenLabs mudou o formato da key ao longo do tempo (hoje `sk_` + hex,
  // antes 32 hex puros) e a documentação não promete estabilidade. Validar por
  // prefixo aqui rejeitaria key boa de conta antiga, que é pior do que aceitar
  // uma errada — a errada falha no primeiro TTS com mensagem da própria
  // ElevenLabs. Então só barra o óbvio: vazio, curto ou com espaço.
  ELEVEN_API_KEY: {
    hint: 'ao menos 20 caracteres, sem espaço',
    valid: (v) => /^[A-Za-z0-9_-]{20,}$/.test(v),
  },
  // Não é segredo, é identificador — mora no Vault só para não abrir um segundo
  // caminho de escrita. Formato: 20 caracteres alfanuméricos.
  ELEVEN_VOICE_ID: {
    hint: 'ID alfanumérico da voz (ex.: 20 caracteres, sem espaço)',
    valid: (v) => /^[A-Za-z0-9]{16,32}$/.test(v),
  },
  // HeyGen: a documentação não promete formato da key — só barra o óbvio; uma
  // errada falha na primeira chamada com a mensagem da própria HeyGen.
  // chave da API do Higgsfield: "<id>:<segredo>", o id é um UUID (console.higgsfield.ai)
  HIGGSFIELD_API_KEY: {
    hint: 'o ID e o segredo juntos, "id:segredo"',
    valid: (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:\S{8,}$/i.test(v),
  },
  HEYGEN_API_KEY: {
    hint: 'ao menos 20 caracteres, sem espaço',
    valid: (v) => /^[A-Za-z0-9_=-]{20,}$/.test(v),
  },
  // Apify: tokens novos começam com "apify_api_"; contas antigas têm 25
  // caracteres alfanuméricos. Só barra o óbvio (módulo Mercado — competitor-sync).
  RENDER_WORKER_URL: { hint: 'endereço https do app no Modal', valid: (v) => /^https:\/\/[\w.-]+\.modal\.run\/?$/.test(v) },
  RENDER_WORKER_TOKEN: { hint: 'Token ID, ponto e Token Secret', valid: (v) => /^\S+\.\S+$/.test(v) },
  // Treg: o site não promete formato do token. Só barra o óbvio; um errado
  // falha na primeira leitura com a mensagem do próprio Treg (reference-model).
  TREG_API_TOKEN: {
    hint: 'token da conta Treg, sem espaço',
    valid: (v) => /^\S{16,200}$/.test(v),
  },
  APIFY_TOKEN: {
    hint: 'token da conta Apify (ex.: "apify_api_…"), sem espaço',
    valid: (v) => /^[A-Za-z0-9_-]{20,}$/.test(v),
  },
};

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  try {
    const user = await getUser(req);
    if (!user) {
      return errorResponse(401, 'unauthorized', 'Sessão inválida ou ausente.');
    }

    // Checagem de admin dentro da função (mesmo predicado da função SQL has_role).
    const service = createServiceClient();
    const { data: isAdmin, error: roleError } = await service.rpc('has_role', {
      _user_id: user.id,
      _role: 'admin',
    });
    if (roleError) {
      return errorResponse(500, 'internal_error', `Falha ao verificar papel: ${roleError.message}`);
    }
    // ler QUAIS chaves existem (nunca o valor) vale para todo usuário logado: a tela
    // de vídeo precisa saber se o Replicate/HeyGen está ligado (decisão D3: todos geram
    // vídeo). Gravar e apagar chave continua só de admin.
    const isStatus = req.method === 'GET' ||
      ((await req.clone().json().catch(() => ({}))) as { action?: unknown }).action === 'status';
    if (isAdmin !== true && !isStatus) {
      return errorResponse(403, 'forbidden', 'Apenas administradores podem gerenciar API keys.');
    }

    // Num Remix novo o Vault nasce legível por `anon` até o seed rodar
    // (docs/15 §"o seed vem antes do Vault"). Gravar uma chave antes disso é
    // publicá-la. A função SQL vault_fechado() vem no seed: sem ela, o seed não
    // rodou e nada entra; com ela respondendo false, idem.
    if (req.method === 'POST') {
      const { data: fechado, error: vaultError } = await service.rpc('vault_fechado');
      if (vaultError || fechado !== true) {
        return errorResponse(
          412,
          'vault_open',
          'O cofre desta instância ainda está aberto: rode o seed-instancia.sql antes de guardar qualquer chave.',
        );
      }
    }

    if (req.method === 'GET') {
      return await handleStatus(service);
    }

    if (req.method !== 'POST') {
      return errorResponse(405, 'invalid_input', 'Use POST (ou GET para status).');
    }

    let body: { action?: unknown; name?: unknown; value?: unknown };
    // (o papel já foi conferido acima: daqui para baixo, fora o status, só admin)
    try {
      body = await req.json();
    } catch (_err) {
      return errorResponse(400, 'invalid_input', 'Body JSON inválido.');
    }

    if (body.action === 'status') {
      return await handleStatus(service);
    }

    // Confere as contas já conectadas sem regravar chave (só admin): marca o que ficou
    // numa conta antiga. Nada de chave sai daqui; só as frases do aviso.
    if (body.action === 'conferir_contas') {
      const eleven = await vaultValue(service, 'ELEVEN_API_KEY');
      const heygen = await vaultValue(service, 'HEYGEN_API_KEY');
      return jsonResponse({
        ok: true,
        elevenlabs: eleven ? await conferirVozes(service, eleven) : null,
        heygen: heygen ? await conferirApresentadores(service, heygen) : null,
      });
    }

    const name = body.name;
    if (typeof name !== 'string' || !(SECRET_ALLOWLIST as readonly string[]).includes(name)) {
      return errorResponse(
        400,
        'invalid_input',
        `Nome de segredo fora da allowlist. Aceitos: ${SECRET_ALLOWLIST.join(', ')}.`,
      );
    }
    const secretName = name as SecretName;

    // ── Desconectar ──────────────────────────────────────────────────────────
    // Só nomes da lista fechada, só admin (conferido acima e de novo na função
    // SQL). Não existe função para apagar a linha do Vault, então o segredo é
    // esvaziado: handleStatus e todos os leitores tratam vazio como ausente.
    // A conferência no fim garante que a tela só diga "desconectado" se for verdade.
    if (body.action === 'delete') {
      const userClient = createUserClient(req);
      const { error: clearError } = await userClient.rpc('store_vault_secret', {
        _name: secretName,
        _value: '',
      });
      if (clearError) {
        const forbidden = clearError.message?.toLowerCase().includes('forbidden');
        console.error(`[store-secret] falha ao remover ${secretName}: ${clearError.message}`);
        if (forbidden) {
          return errorResponse(403, 'forbidden', 'Apenas administradores podem remover chaves.');
        }
        return errorResponse(500, 'delete_failed', NAO_DESCONECTOU);
      }
      if (await vaultValue(service, secretName)) {
        console.error(`[store-secret] ${secretName} seguiu preenchido depois de remover`);
        return errorResponse(500, 'delete_failed', NAO_DESCONECTOU);
      }
      console.info(`[store-secret] segredo ${secretName} removido por ${user.id}`);
      // sem chave, a tela mostra "Não conectado": o carimbo de recusa de antes sai junto
      await esquecerCarimboDoSegredo(secretName, apagarCarimbo(service));
      return jsonResponse({ ok: true, removed: secretName });
    }
    if (body.action !== undefined) {
      return errorResponse(400, 'invalid_input', 'Ação desconhecida.');
    }

    // ── Gravação ─────────────────────────────────────────────────────────────

    const value = body.value;
    if (typeof value !== 'string' || value.trim().length === 0) {
      return errorResponse(400, 'invalid_input', 'Valor da key não pode ser vazio.');
    }
    if (/\s/.test(value)) {
      return errorResponse(400, 'invalid_input', 'Valor da key não pode conter espaços ou quebras de linha.');
    }
    if (!FORMAT_VALIDATORS[secretName].valid(value)) {
      return errorResponse(
        400,
        'invalid_input',
        `Formato inesperado para ${secretName} — esperado ${FORMAT_VALIDATORS[secretName].hint}.`,
      );
    }

    // Voz da ElevenLabs: confere na conta conectada ANTES de gravar. Sem isto, um ID de
    // outra conta (ou apagado) só aparecia quando um vídeo parava na narração.
    if (secretName === 'ELEVEN_VOICE_ID') {
      const key = await vaultValue(service, 'ELEVEN_API_KEY');
      if (key && (await elevenVoiceMissing(key, value))) {
        return errorResponse(422, 'voice_not_found', VOZ_NAO_EXISTE);
      }
    }

    // Chamada de teste ao provedor (gratuita; teste-chave.ts). Inválida, revogada ou
    // sem permissão: não grava, e a resposta diz o motivo e o próximo passo. Sem saldo
    // ou sem resposta: grava e avisa. O valor nunca entra em log nem em resposta.
    const teste = await testarChave(secretName, value, fetch, {
      ANTHROPIC_API_KEY: conferirChaveAnthropic,
    });
    if (chaveRecusada(teste)) {
      console.info(`[store-secret] ${secretName} recusada (${teste}); nada gravado (${user.id})`);
      return errorResponse(422, 'key_rejected', avisoDoTeste(secretName, teste)!, { motivo: teste });
    }
    const conferida = teste === 'ok' || teste === 'sem_saldo';
    const avisoTeste = avisoDoTeste(secretName, teste);

    // Upsert no Vault via client autenticado do usuário: store_vault_secret é
    // SECURITY DEFINER e revalida admin via auth.uid() (defesa em profundidade).
    const userClient = createUserClient(req);
    const { error: storeError } = await userClient.rpc('store_vault_secret', {
      _name: secretName,
      _value: value,
    });
    if (storeError) {
      // Nunca inclui o valor em log/resposta.
      const forbidden = storeError.message?.toLowerCase().includes('forbidden');
      console.error(`[store-secret] rpc store_vault_secret falhou para ${secretName}: ${storeError.message}`);
      if (forbidden) {
        return errorResponse(403, 'forbidden', 'Apenas administradores podem gravar segredos.');
      }
      return errorResponse(500, 'internal_error', 'Falha ao gravar o segredo no Vault.');
    }

    console.info(`[store-secret] segredo ${secretName} gravado por ${user.id}`);
    // chave nova de IA: o "Chave expirada" da chave de antes sai (_shared/chave-recusada.ts)
    await esquecerCarimboDoSegredo(secretName, apagarCarimbo(service));

    // Chave nova (talvez de outra conta): o que o app guarda dessa conta ainda existe nela?
    // A chave fica gravada; o que sumiu é marcado e o aviso volta para a tela dizer o que fazer.
    if (secretName === 'ELEVEN_API_KEY') {
      const voice = await vaultValue(service, 'ELEVEN_VOICE_ID');
      const padraoSumiu = voice ? await elevenVoiceMissing(value, voice) : false;
      const aviso = await conferirVozes(service, value);
      if (padraoSumiu || aviso) {
        return jsonResponse({ ok: true, conferida, aviso: aviso ?? VOZ_SUMIU_COM_CHAVE, aviso_link: 'vozes' });
      }
    }
    if (secretName === 'HEYGEN_API_KEY') {
      const aviso = await conferirApresentadores(service, value);
      if (aviso) return jsonResponse({ ok: true, conferida, aviso, aviso_link: 'avatares' });
    }
    // `nao_conferida`: salvou, mas falta algo (sem saldo, ou o provedor não respondeu)
    return jsonResponse({ ok: true, conferida, ...(avisoTeste ? { nao_conferida: avisoTeste, motivo: teste } : {}) });
  } catch (err) {
    console.error('[store-secret] erro inesperado:', err instanceof Error ? err.message : err);
    return errorResponse(500, 'internal_error', 'Falha inesperada.');
  }
});

const NAO_DESCONECTOU =
  'Não deu para desconectar agora. Tente de novo em instantes; se continuar, avise quem mantém o sistema.';
const VOZ_NAO_EXISTE =
  'Essa voz não existe na conta da ElevenLabs conectada. Copie o ID de uma voz da sua conta ' +
  '(elevenlabs.io → Vozes) ou escolha uma voz em Marca › Vozes.';
const VOZ_SUMIU_COM_CHAVE =
  'Chave salva, mas a voz padrão não existe nesta conta da ElevenLabs. Escolha uma voz em Marca › Vozes ' +
  'antes de gerar vídeo com narração.';

type Service = ReturnType<typeof createServiceClient>;

/** Apaga uma key de app_settings (o carimbo de chave recusada) pelo cliente de serviço. */
const apagarCarimbo = (service: Service) => (key: string) =>
  service.from('app_settings').delete().eq('key', key);

/**
 * Vozes da ElevenLabs salvas em Vozes e nos apresentadores: existem na conta da chave
 * nova? As de Vozes que sumiram ficam "com falha" (a tela mostra a frase); as que
 * voltaram ficam prontas de novo. A voz do apresentador só entra no aviso.
 */
async function conferirVozes(service: Service, key: string): Promise<string | null> {
  const [{ data: vozes }, { data: pessoas }] = await Promise.all([
    service.from('brand_voices').select('id,name,provider_voice_id,status,error').eq('provider', 'elevenlabs'),
    service.from('brand_avatars').select('id,name,voice'),
  ]);
  const itensVozes: Item[] = (vozes ?? [])
    .filter((v) => v.provider_voice_id && (v.status === 'ready' || v.error === VOZ_EM_OUTRA_CONTA))
    .map((v) => ({ id: v.id, nome: v.name, ref: v.provider_voice_id, marcado: v.error === VOZ_EM_OUTRA_CONTA }));
  const itensPessoas: Item[] = [];
  for (const p of pessoas ?? []) {
    const voz = (p.voice ?? {}) as { elevenlabs_voice_id?: unknown; heygen_voice?: { provider?: unknown; voice_id?: unknown } };
    const ids = new Set<string>();
    if (typeof voz.elevenlabs_voice_id === 'string' && voz.elevenlabs_voice_id) ids.add(voz.elevenlabs_voice_id);
    if (voz.heygen_voice?.provider === 'elevenlabs' && typeof voz.heygen_voice.voice_id === 'string') ids.add(voz.heygen_voice.voice_id);
    for (const ref of ids) itensPessoas.push({ id: p.id, nome: `voz de ${p.name}`, ref, marcado: false });
  }
  const existe = elevenExiste(key);
  const v = await conferir(itensVozes, existe);
  const p = await conferir(itensPessoas, existe);
  for (const s of v.sumiram) {
    await service.from('brand_voices').update({ status: 'failed', error: VOZ_EM_OUTRA_CONTA }).eq('id', s.id);
  }
  for (const s of v.voltaram) {
    await service.from('brand_voices').update({ status: 'ready', error: null }).eq('id', s.id);
  }
  return avisoDaConta(
    'ElevenLabs',
    'Escolha ou crie as vozes de novo em Marca › Vozes antes de gerar vídeo com narração.',
    [...v.sumiram, ...p.sumiram].map((s) => s.nome),
  );
}

/**
 * Apresentadores preparados na HeyGen: o look existe na conta da chave nova? Os que
 * sumiram deixam de aparecer como prontos e mostram "Tentar de novo" (prepara nesta conta).
 */
async function conferirApresentadores(service: Service, key: string): Promise<string | null> {
  const { data: pessoas } = await service.from('brand_avatars').select('id,name,provider_refs');
  type Ref = { look_id?: unknown; ready?: unknown; status?: unknown; error?: unknown };
  const refs = new Map<string, { refs: Record<string, unknown>; heygen: Ref }>();
  const itens: Item[] = [];
  for (const p of pessoas ?? []) {
    const all = (p.provider_refs ?? {}) as Record<string, unknown>;
    const heygen = (all.heygen ?? null) as Ref | null;
    if (!heygen || typeof heygen.look_id !== 'string' || !heygen.look_id) continue;
    const marcado = MARCAS_DE_APRESENTADOR.includes(String(heygen.error ?? ''));
    if (heygen.ready !== true && !marcado) continue;
    refs.set(p.id, { refs: all, heygen });
    itens.push({ id: p.id, nome: p.name, ref: heygen.look_id, marcado });
  }
  const { sumiram, voltaram } = await conferir(itens, heygenExiste(key));
  const gravar = async (id: string, heygen: Ref) => {
    const atual = refs.get(id)!;
    await service.from('brand_avatars').update({ provider_refs: { ...atual.refs, heygen } }).eq('id', id);
  };
  for (const s of sumiram) {
    await gravar(s.id, { ...refs.get(s.id)!.heygen, ready: false, status: 'failed', error: APRESENTADOR_EM_OUTRA_CONTA });
  }
  for (const s of voltaram) {
    await gravar(s.id, { ...refs.get(s.id)!.heygen, ready: true, status: 'completed', error: null });
  }
  return avisoDaConta(
    'HeyGen',
    'Em Marca › Apresentadores, abra cada um e prepare de novo nesta conta.',
    sumiram.map((s) => s.nome),
  );
}

async function vaultValue(service: ReturnType<typeof createServiceClient>, name: string): Promise<string | null> {
  const { data } = await service.rpc('get_vault_secret', { _name: name });
  return typeof data === 'string' && data.trim() ? data.trim() : null;
}

/**
 * A voz NÃO existe na conta desta chave? Só 404/400 contam como "não existe" (a mesma
 * regra do motor, director-advance). Rede, chave recusada ou outro erro: não dá para
 * saber, então não barra.
 */
async function elevenVoiceMissing(key: string, voiceId: string): Promise<boolean> {
  try {
    const r = await fetch(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(voiceId)}`, {
      headers: { 'xi-api-key': key },
      signal: AbortSignal.timeout(8_000),
    });
    await r.body?.cancel();
    return r.status === 404 || r.status === 400;
  } catch {
    return false;
  }
}

/**
 * Status: quais nomes da allowlist já estão configurados no Vault.
 * Consulta via get_vault_secret (service role) — o schema vault não é exposto
 * pelo PostgREST. Só NOMES saem daqui; valores jamais.
 */
async function handleStatus(
  service: ReturnType<typeof createServiceClient>,
): Promise<Response> {
  const configured: string[] = [];
  for (const name of SECRET_ALLOWLIST) {
    const { data, error } = await service.rpc('get_vault_secret', { _name: name });
    if (!error && typeof data === 'string' && data.length > 0) {
      configured.push(name);
    }
  }
  return jsonResponse({ configured });
}
