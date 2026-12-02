// _shared/slides-inteiros-pedido.ts — a saga do Criar pede a criação da peça
// inteira como imagem (lote 4 de docs/slide-inteiro-plano.md, 16/11/2026): a
// peça de modelo de referência, com um modelo de imagem da lista medida
// (slide-inteiro-capaz.ts), sai com os slides criados como imagem sozinhos, no
// lugar das fotos e do desenho em camadas.
//
// A saga chama o edit-slide (ação `slide_inteiro`, sem `index`) pelo conector
// interno, em nome de quem criou a peça, e espera só a partida (202): a cadeia
// anda sozinha no edit-slide, um slide por invocação, e a tela acompanha pelo
// Realtime. A peça chega à revisão como antes, sem esperar os slides.
//
// Peça que não começou (modelo fora da lista, conector sem configuração, outro
// trabalho na peça, falha) segue o caminho de antes: fotos e desenho em camadas.
// Foto e slide inteiro nunca para o mesmo slide: a peça que começou não pede foto
// nem camadas na saga; os slides que seguirem com o desenho de antes ganham os
// dois no fim da cadeia (edit-slide/slide-inteiro.ts, fimDasReservas).
//
// Só a saga importa este arquivo. Fica fora de fotos-automaticas.ts de propósito:
// mexer lá alarga o fecho de deploy para o generate-image e o edit-slide.

import { CONECTOR_USUARIO } from './conector-interno.ts';
import { slideInteiroCapaz, type ModeloDeImagem } from './slide-inteiro-capaz.ts';
import { lerInteiroJob } from './slide-inteiro-job.ts';
import type { CodigoDaPartida } from './slide-inteiro-partida.ts';

/** Quanto a saga espera a partida da cadeia (só o 202: os slides saem depois, em segundo plano). */
export const ESPERA_DA_PARTIDA_MS = 25_000;

/**
 * O que a saga fica sabendo: a cadeia começou, ou a peça segue o caminho de
 * antes, com o código (gravado na peça para a tela: slide-inteiro-partida.ts) e
 * o porquê em texto livre (só para o log, nunca para a tela).
 */
export type PartidaDoInteiro =
  | { status: 'iniciado'; total: number }
  | { status: 'reserva'; codigo: CodigoDaPartida; motivo: string };

/** O código da recusa do edit-slide (puro): status HTTP e `error.code`. */
export function codigoDaRecusa(status: number, code: string): CodigoDaPartida {
  if (status === 400 && code === 'invalid_config') return 'modelo';
  if (status === 401) return 'conector';
  if (status === 403) return 'sem_papel';
  // começar uma peça nova em revisão: invalid_state é o modelo sem as imagens originais
  if (status === 409) return code === 'invalid_state' ? 'sem_originais' : 'ocupada';
  return 'falha';
}

/**
 * As peças da saga que pedem a criação como imagem (pura): só as de modelo de
 * referência, fora da amostra do teste de tom, e só com o modelo de imagem da
 * lista medida. Modelo fora da lista: nenhuma chamada, a peça segue igual a
 * antes. O edit-slide confere tudo de novo antes de gastar.
 */
export function pecasParaOInteiro(
  pecas: readonly { id: string; reference_model_id?: string | null }[],
  { amostra, modelo, agora = new Date() }: { amostra: boolean; modelo: ModeloDeImagem | null | undefined; agora?: Date },
): string[] {
  if (amostra || !modelo || !slideInteiroCapaz(modelo, agora)) return [];
  return pecas.filter((p) => Boolean(p.reference_model_id)).map((p) => p.id);
}

/**
 * Lê a resposta do edit-slide (pura): só o 202 com 'iniciado' conta como
 * começou. 200 'nada' (nenhum slide de modelo a criar), recusa (modelo, peça
 * ocupada, sem papel) ou erro: o caminho de antes, com o motivo para o log.
 */
export function lerPartida(status: number, corpo: unknown): PartidaDoInteiro {
  const c = (corpo && typeof corpo === 'object' ? corpo : {}) as {
    status?: unknown;
    total?: unknown;
    error?: { code?: unknown; message?: unknown };
  };
  if (status === 202 && c.status === 'iniciado') {
    return { status: 'iniciado', total: typeof c.total === 'number' && c.total > 0 ? c.total : 0 };
  }
  if (status >= 200 && status < 300) {
    return c.status === 'nada'
      ? { status: 'reserva', codigo: 'nada', motivo: 'nenhum slide de modelo a criar' }
      : { status: 'reserva', codigo: 'falha', motivo: `resposta ${status} sem partida` };
  }
  const code = typeof c.error?.code === 'string' ? c.error.code : '';
  const mensagem = typeof c.error?.message === 'string' ? c.error.message : '';
  return {
    status: 'reserva',
    codigo: codigoDaRecusa(status, code),
    motivo: `edit-slide ${status}${code ? ` ${code}` : ''}${mensagem ? `: ${mensagem}` : ''}`,
  };
}

/** O corpo do pedido (puro, para testar): começar a peça inteira, em nome de quem criou. */
export function corpoDaPartida(pecaId: string, emNomeDe: string | null | undefined): Record<string, unknown> {
  return { action: 'slide_inteiro', piece_id: pecaId, ...(emNomeDe ? { em_nome_de: emNomeDe } : {}) };
}

type Resposta = PromiseLike<{ data: unknown }>;
/** O pedaço do cliente do Supabase que o pedido usa (o segredo, o administrador do conector e a peça). */
export type ClienteDaPartida = {
  rpc(nome: string, args: Record<string, unknown>): Resposta;
  from(tabela: string): {
    select(colunas: string): {
      eq(coluna: string, valor: string): {
        order(coluna: string, opcoes: { ascending: boolean }): { limit(n: number): { maybeSingle(): Resposta } };
        maybeSingle(): Resposta;
      };
    };
  };
};

/**
 * A cadeia começou mesmo sem a resposta chegar (a espera estourou depois de o
 * edit-slide gravar o andamento)? Sem isso, a saga pediria fotos e camadas para
 * uma peça que já está sendo criada como imagem (os dois recusariam, mas com log
 * de erro à toa).
 */
async function comecouAssimMesmo(service: ClienteDaPartida, pecaId: string): Promise<boolean> {
  try {
    const { data } = await service.from('content_pieces').select('adapted_content').eq('id', pecaId).maybeSingle();
    const adapted = (data as { adapted_content?: { inteiro_job?: unknown } | null } | null)?.adapted_content;
    return lerInteiroJob(adapted?.inteiro_job)?.status === 'running';
  } catch {
    return false;
  }
}

/**
 * Pede ao edit-slide a criação da peça inteira como imagem, pelo mesmo conector
 * interno das fotos e do desenho em camadas (x-cron-secret + um administrador),
 * em nome de quem criou a peça (a cota de imagem é dela). Nunca lança: o que não
 * começou volta como 'reserva', e a saga segue o caminho de antes.
 */
export async function pedirSlidesInteiros(
  service: ClienteDaPartida,
  pecaId: string,
  emNomeDe: string | null | undefined,
  buscar: typeof fetch = fetch,
  esperaMs: number = ESPERA_DA_PARTIDA_MS,
): Promise<PartidaDoInteiro> {
  let segredo: unknown;
  let usuario: string | undefined;
  try {
    const [s, a] = await Promise.all([
      service.rpc('get_vault_secret', { _name: 'VIDEO_CRON_SECRET' }),
      service.from('user_roles').select('user_id').eq('role', 'admin')
        .order('created_at', { ascending: true }).limit(1).maybeSingle(),
    ]);
    segredo = s.data;
    usuario = (a.data as { user_id?: string } | null)?.user_id;
  } catch (err) {
    return { status: 'reserva', codigo: 'conector', motivo: `conector interno ilegível: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (typeof segredo !== 'string' || !segredo || !usuario) {
    return { status: 'reserva', codigo: 'conector', motivo: 'conector interno sem configuração' };
  }
  const chave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  try {
    const r = await buscar(`${Deno.env.get('SUPABASE_URL')}/functions/v1/edit-slide`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json', authorization: `Bearer ${chave}`, apikey: chave,
        'x-cron-secret': segredo, [CONECTOR_USUARIO]: usuario,
      },
      body: JSON.stringify(corpoDaPartida(pecaId, emNomeDe)),
      signal: AbortSignal.timeout(esperaMs),
    });
    const corpo = await r.json().catch(() => ({}));
    return lerPartida(r.status, corpo);
  } catch (err) {
    if (await comecouAssimMesmo(service, pecaId)) return { status: 'iniciado', total: 0 };
    return { status: 'reserva', codigo: 'falha', motivo: `edit-slide sem resposta: ${err instanceof Error ? err.message : String(err)}` };
  }
}
