// video-brief — briefing de vídeo PRÉ-GERADO a partir do tema.
//
// POST { theme, seguir_marca? } → 200 { brief: { objetivo, publico, smp, numero_heroi, cta, tom } }
//
// `seguir_marca` (12/11/2026): false = tom e público só do tema, sem Persona,
// teses nem CTAs da marca (o material segue, só para o número-herói); ausente =
// segue a marca, como sempre.
//
// O passo "Criar" do fluxo de configuração não pode mandar a pessoa preencher
// seis campos de briefing: ela diz o tema e o briefing nasce pronto, na voz da
// marca (persona + estratégia) e com o número-herói tirado do material do
// Contexto. Tudo editável na tela antes de gerar o vídeo.
//
// Auth: autenticado (verify_jwt = true no gateway + getUser aqui).

import { handlePreflight, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { createServiceClient, getUser } from '../_shared/supabase.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { chat, LlmError } from '../_shared/llm.ts';

import type { PersonaContent, StrategyContent } from '../_shared/types.ts';
import { SEM_VOZ_DA_MARCA, seguirMarcaDoCorpo } from '../_shared/seguir-marca.ts';

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    objetivo: { type: 'string' },
    publico: { type: 'string' },
    smp: { type: 'string' },
    numero_heroi: { type: 'string' },
    cta: { type: 'string' },
    tom: { type: 'string' },
  },
  required: ['objetivo', 'publico', 'smp', 'numero_heroi', 'cta', 'tom'],
} as const;

/** Desligada a voz da marca, público, mensagem, CTA e tom saem do tema (12/11/2026). */
function systemDoBriefing(seguirMarca: boolean): string {
  return [
    'Você é roteirista de Reels curtos (20–30 s) com apresentador falando para a câmera.',
    `Monte o BRIEFING do vídeo a partir do tema${seguirMarca ? ', da marca' : ''} e do material. Responda em português do Brasil, frases curtas, sem emojis.`,
    `- objetivo: uma de "Educar", "Vender", "Gerar conversa", "Viralizar" — a que melhor serve o tema${seguirMarca ? ' e a estratégia' : ''}.`,
    `- publico: para quem o vídeo fala, em uma frase concreta (quem, onde, qual dor), a partir ${seguirMarca ? 'da persona' : 'do tema'}.`,
    `- smp: a mensagem única do vídeo, 1–2 frases${seguirMarca ? ', na voz da marca' : ''}; é o que o apresentador defende.`,
    '- numero_heroi: UM número que prova a mensagem, com unidade e contexto (ex.: "92 de cada 100 tutores voltam em 30 dias"). Use SOMENTE um número que esteja no material; se não houver nenhum, devolva "".',
    `- cta: a frase falada no final, uma só${seguirMarca ? ', no repertório de CTAs da marca quando houver' : ''}.`,
    `- tom: 2 a 3 adjetivos ${seguirMarca ? 'da voz da marca' : 'do tom pedido no tema'} (ex.: "sóbrio, direto").`,
    'Nunca invente dados, nomes ou resultados.',
    ...(seguirMarca ? [] : [SEM_VOZ_DA_MARCA]),
  ].join('\n');
}

async function loadActive<T>(
  service: ReturnType<typeof createServiceClient>,
  table: 'brand_persona' | 'brand_strategy',
): Promise<T | null> {
  const { data } = await service.from(table).select('content').eq('status', 'active').maybeSingle();
  return ((data as { content?: T } | null)?.content ?? null) as T | null;
}


Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return errorResponse(405, 'invalid_input', 'Use POST.');

  try {
    const user = await getUser(req);
    if (!user) return errorResponse(401, 'unauthorized', 'Sessão inválida ou ausente.');
    const limited = await enforceRateLimit(user.id, 'video-brief');
    if (limited) return limited;

    const body = (await req.json().catch(() => ({}))) as { theme?: unknown; seguir_marca?: unknown };
    const seguirMarca = seguirMarcaDoCorpo(body.seguir_marca);
    const theme = typeof body.theme === 'string' ? body.theme.trim() : '';
    if (!theme) return errorResponse(400, 'invalid_input', 'Diga o tema do vídeo.');

    const service = createServiceClient();
    const [persona, strategy, hits] = await Promise.all([
      seguirMarca ? loadActive<PersonaContent>(service, 'brand_persona') : Promise.resolve(null),
      seguirMarca ? loadActive<StrategyContent>(service, 'brand_strategy') : Promise.resolve(null),
      // o Contexto saiu (23/11/2026): o briefing parte só do tema e do pedido
      Promise.resolve([] as { title: string; content: string }[]),
    ]);

    // persona pode ter vindo de uma versão antiga sem `identity`: nada aqui pode estourar
    const id = persona?.identity;
    const marca = [
      id?.name ? `Quem fala: ${id.name}${id.role ? `, ${id.role}` : ''}. ${id.positioning ?? ''}` : '',
      id?.audience ? `Público da marca: ${id.audience}` : '',
      strategy?.theses?.length ? `Teses: ${strategy.theses.slice(0, 5).join(' | ')}` : '',
      strategy?.cta_repertoire?.length ? `CTAs da marca: ${strategy.cta_repertoire.slice(0, 6).join(' | ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    const material = hits
      .map((h) => `## ${h.title}\n${h.content.slice(0, 900)}`)
      .join('\n\n')
      .slice(0, 8000);

    const result = await chat({
      role_hint: 'generator',
      messages: [
        { role: 'system', content: systemDoBriefing(seguirMarca) },
        {
          role: 'user',
          content: `TEMA:\n${theme}\n\nMARCA:\n${seguirMarca ? marca || '(sem marca lida ainda)' : '(voz da marca desligada por quem pediu)'}\n\nMATERIAL:\n${material || '(sem material)'}`,
        },
      ],
      schema: SCHEMA as unknown as Record<string, unknown>,
      // sem teto curto: modelos com "pensamento" (Gemini 2.5 Pro) gastam tokens
      // antes da resposta e um max_tokens de 700 voltava vazio
    });
    const parsed = (result.parsed ?? {}) as Record<string, unknown>;
    const str = (k: string) => (typeof parsed[k] === 'string' ? (parsed[k] as string).trim() : '');
    const brief = {
      objetivo: str('objetivo') || 'Educar',
      publico: str('publico') || id?.audience || '',
      smp: str('smp') || theme,
      numero_heroi: str('numero_heroi'),
      cta: str('cta') || strategy?.cta_repertoire?.[0] || '',
      tom: str('tom') || 'sóbrio, direto',
    };
    return jsonResponse({ brief });
  } catch (err) {
    // o histórico HTTP da plataforma não guarda o corpo: sem este log ninguém
    // descobre por que a função devolveu 500
    console.error('[video-brief] falhou:', err instanceof Error ? (err.stack ?? err.message) : String(err));
    if (err instanceof LlmError) return errorResponse(err.status, err.code, err.message);
    const message = err instanceof Error ? err.message : String(err);
    return errorResponse(500, 'internal', message);
  }
});
