// edit-slide/arte-sem-texto.ts — a arte do slide sem os textos (24/11/2026, pedido do
// Samuel: a peça do Gemini 3 Pro Image abre editável à mão como as outras). O desenho
// e as regras puras estão em _shared/slide-arte.ts.
//
// Roda logo depois que a imagem do slide inteiro (que passou nas conferências) é
// gravada, com a leitura dos textos e `arte_estado: 'pendente'`, nos três caminhos que
// gravam uma imagem nova (a cadeia do Criar, a criação a partir do original e a edição
// pelo campo "O que mudar neste slide"), ainda com o batimento da cadeia ou a marca do
// slide. O desfecho (a arte, ou o estado e o porquê) entra depois na mesma imagem,
// `inteiros[k].atual`, só se ela ainda é a atual (`gravarDesfechoDaArte`). A cadeia,
// no fim, refaz um por passo os slides que ficaram sem arte por algo que passa
// (`arteAFazer`: pendente, sem tempo ou falhou; até ARTE_VEZES_MAX vezes).
//
// Até IMAGENS_DA_ARTE_MAX imagens, 1 unidade da cota `generate-image` cada (a mesma
// IA de Imagem do slide): a imagem aprovada vai como Imagem 1 com o pedido de tirar
// os textos; a transcrição (a mesma do slide inteiro) confere que o letreiro voltou
// vazio. Sobrou letreiro: uma nova tentativa a partir da imagem que saiu. Falhou,
// cota, fora de 4:5, conferência que não rodou ou o processo perto do limite de
// 400 s: o slide fica como a imagem inteira, com o estado gravado (nunca lança).
//
// A leitura da arte devolve também os elementos (Lote 62); com a arte gravada, o fundo
// limpo (`elementosDepois`, 1 imagem a mais) põe cada um numa camada própria.

import type { createServiceClient } from '../_shared/supabase.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { generateImageWith, visionJson, type ProviderConfig } from '../_shared/llm.ts';
import { INCLUSO_TEXTO } from '../_shared/modelos-inclusos.ts';
import {
  ARTE_VEZES_MAX, assinaturaDaArte, caixasDaReservaDaArte, comDesfechoDaArte, comDesfechoDosElementos, comImagemReservada, ELEMENTOS_SCHEMA,
  IMAGENS_DA_ARTE_MAX, IMAGENS_DO_FUNDO_MAX, INSTRUCAO_DOS_ELEMENTOS, lerElementosLidos, letreiroLimpo, pedidoDeTirarTextos, pedidoDoFundoLimpo,
  RESERVA_VEZES_MAX, sobraNoFundo, textosSemLugar, type CaixaDoTexto, type DesfechoDaArte, type DesfechoDosElementos, type ElementoDaArte,
} from '../_shared/slide-arte.ts';
import { type Abrir, folgaDoElemento, folgaDoTexto, imagemSemAsCaixas } from './apagar-caixas.ts';
import type { Leitura } from '../_shared/slide-inteiro.ts';
import type { TweetCardSlide } from '../_shared/types.ts';
import { base64, tipoDaImagem } from './camadas.ts';
import {
  bytesDoBase64, EXTENSAO, gravarComTrava, instrucoesDaTranscricao, lerComNovaTentativa, lerTranscricao,
  mapaDe, noFormatoDoSlide, partesDaTranscricao, TAMANHO_DO_SLIDE, TRANSCRICAO_MAX_TOKENS, TRANSCRICAO_SCHEMA, type Imagem,
} from './slide-inteiro.ts';

type Service = ReturnType<typeof createServiceClient>;

/** Quando este processo nasceu (o limite de 400 s é do processo, não do pedido). */
const NASCIMENTO = Date.now();
/**
 * Idade do processo a partir da qual uma imagem da arte (ou do fundo limpo) não começa:
 * a imagem (~1 min, às vezes 1,5), a leitura (até 2 × 60 s, CONFERENCIA_PRAZO_MS) e as
 * gravações cabem nos 400 s do processo (180 + 90 + 120 = 390). Era 280 s, e imagem mais
 * duas leituras passavam do limite (revisão dos Lotes 60/61, R2). Passou: 'sem_tempo'
 * (a cadeia refaz no fim; fora dela, a tela pede de novo: `arte_do_slide`).
 */
export const IDADE_MAX_DA_ARTE_MS = 180_000;
/**
 * Idade do processo até a qual a reserva sem IA ainda começa: abrir, pintar, gravar em
 * JPEG e guardar levam poucos segundos (sem rede de IA). Passou: o estado fica e a cadeia
 * (ou a tela, `arte_do_slide`) faz a reserva num processo novo (`arteAFazer`).
 */
export const IDADE_MAX_DA_RESERVA_MS = 360_000;

export interface PedidoDaArte {
  /** para o log: ação, peça e índice */
  rotulo: string;
  service: Service;
  userId: string;
  modelo: ProviderConfig;
  pecaId: string;
  index: number;
  /** a imagem do slide de onde a arte sai: cada imagem da arte é reservada nela antes de gerar */
  pathDaImagem: string;
  /** o slide como fica gravado (planta e textos) */
  slide: TweetCardSlide;
  /** a imagem inteira aprovada, já em 4:5 */
  bytes: Uint8Array;
  /** o logotipo da imagem é o da marca (fica inteiro, com as letras dele) */
  comLogoDaMarca: boolean;
  /** onde cada texto estava na imagem inteira (`atual.textos`): vai junto da arte */
  textos?: Record<string, CaixaDoTexto>;
  /** imagens que tentativas anteriores da arte já gastaram (`atual.arte_imagens`): o teto é por imagem do slide */
  jaGastas?: number;
  /** vezes que a arte já foi tentada (`atual.arte_vezes`): no teto, a IA não tenta mais e só a reserva sem IA roda */
  jaVezes?: number;
  /** vezes que a reserva sem IA já foi tentada (`atual.arte_reserva_vezes`) */
  jaReservas?: number;
  /** para testar a reserva sem rede (a imagescript) */
  abrirImagem?: () => Promise<Abrir>;
  /** antes de cada imagem: a cadeia bate o ponto, a edição renova a marca do slide (lança para parar) */
  antesDeGerar?: (imagem: number) => Promise<void>;
  /** para testar o relógio */
  idade?: () => number;
}

/**
 * O esquema da leitura da arte (Lote 62): a mesma transcrição do slide (o letreiro tem
 * de voltar vazio), com os elementos que não são texto nem o fundo (ícone, cartão,
 * foto…). A transcrição da imagem inteira (TRANSCRICAO_SCHEMA) não muda. Função, não
 * constante: slide-inteiro.ts importa este arquivo, e a constante leria o esquema dele
 * antes de ele existir.
 */
export function esquemaDaLeituraDaArte() {
  return {
    ...TRANSCRICAO_SCHEMA,
    required: [...TRANSCRICAO_SCHEMA.required, 'elementos'],
    properties: { ...TRANSCRICAO_SCHEMA.properties, elementos: ELEMENTOS_SCHEMA },
  };
}

/** As instruções da leitura da arte: as da transcrição e a linha dos elementos. */
export function instrucoesDaLeituraDaArte(comLogoDaMarca = false): string {
  return `${instrucoesDaTranscricao(comLogoDaMarca)}\n${INSTRUCAO_DOS_ELEMENTOS}`;
}

/** Lê a arte (ou o fundo limpo): o letreiro e os elementos saneados (`lerElementosLidos`). */
async function lerArte(imagem: Imagem, comLogoDaMarca: boolean, rotulo: string) {
  return await lerComNovaTentativa<{ leitura: Leitura; elementos: ElementoDaArte[] }>(
    () => visionJson({
      model: INCLUSO_TEXTO,
      system: instrucoesDaLeituraDaArte(comLogoDaMarca),
      parts: partesDaTranscricao(imagem),
      schema: esquemaDaLeituraDaArte() as unknown as Record<string, unknown>,
      max_tokens: TRANSCRICAO_MAX_TOKENS,
    }),
    (json) => {
      const leitura = lerTranscricao(json);
      return leitura ? { leitura, elementos: lerElementosLidos(json) } : null;
    },
    { rotulo },
  );
}

/** O desfecho da limpeza com os bytes da arte que saiu (para o fundo limpo, sem baixar de novo; não é gravado). */
export type DesfechoComBytes = DesfechoDaArte & { bytes?: Uint8Array };

/**
 * Tira os textos da imagem e grava a arte na pasta da peça. Devolve a arte ou o estado e o
 * porquê. Nunca lança. Esgotadas as tentativas da IA de Imagem, a reserva sem IA
 * (`arteDeReserva`) pinta as caixas lidas dos textos na própria imagem do slide.
 */
export async function liberarTextos(p: PedidoDaArte): Promise<DesfechoComBytes> {
  const pelaIa = await liberarTextosPelaIa(p);
  if ('arte' in pelaIa || !reservaDaArteVale(pelaIa, p)) return pelaIa;
  return await arteDeReserva(p, pelaIa);
}

/**
 * A reserva sem IA da arte entra agora (pura sobre o pedido e o desfecho da IA)? Só quando
 * a IA se esgotou (sobrou letreiro, ou a vez e as imagens chegaram ao teto), com a caixa
 * lida de todo texto do slide, dentro do teto de reservas e com tempo no processo.
 */
export function reservaDaArteVale(d: DesfechoComBytes, p: Pick<PedidoDaArte, 'slide' | 'textos' | 'jaGastas' | 'jaVezes' | 'jaReservas' | 'idade'>): boolean {
  if ('arte' in d || d.estado === 'fora_da_planta') return false;
  if ((p.jaReservas ?? 0) >= RESERVA_VEZES_MAX || !caixasDaReservaDaArte(p.slide, p.textos)) return false;
  const esgotou = d.estado === 'texto_sobrou' || (p.jaVezes ?? 0) + 1 >= ARTE_VEZES_MAX ||
    (p.jaGastas ?? 0) + (d.gastas ?? 0) >= IMAGENS_DA_ARTE_MAX;
  const idade = p.idade ?? (() => Date.now() - NASCIMENTO);
  return esgotou && idade() <= IDADE_MAX_DA_RESERVA_MS;
}

/** A arte sem IA: as caixas lidas dos textos pintadas com o fundo de volta (./apagar-caixas.ts). Nunca lança. */
async function arteDeReserva(p: PedidoDaArte, pelaIa: DesfechoComBytes): Promise<DesfechoComBytes> {
  const rotulo = `${p.rotulo}: arte sem os textos (reserva sem IA)`;
  const falhou = (porque: string): DesfechoComBytes => {
    console.info(`[edit-slide] ${rotulo}: não saiu (${porque}); fica como a imagem inteira`);
    return { ...pelaIa, reserva: true, ...('detalhe' in pelaIa ? { detalhe: `${pelaIa.detalhe}; reserva sem IA: ${porque}` } : {}) } as DesfechoComBytes;
  };
  const caixas = caixasDaReservaDaArte(p.slide, p.textos);
  if (!caixas) return falhou('sem a caixa de algum texto');
  const inicio = Date.now();
  const feita = await imagemSemAsCaixas(p.bytes, caixas, () => folgaDoTexto, p.abrirImagem);
  if (!feita) return falhou('a imagem do slide não abriu');
  const path = `${p.pecaId}/arte-${p.index}-${Date.now()}.jpg`;
  try {
    const { error } = await p.service.storage.from('renders').upload(path, feita.bytes, { contentType: 'image/jpeg', upsert: false });
    if (error) return falhou(`não deu para guardar: ${error.message}`);
  } catch (err) {
    return falhou(`não deu para guardar: ${err instanceof Error ? err.message : String(err)}`);
  }
  // Sem elementos em camadas (revisão do Lote 65): a leitura que a IA fez dos elementos foi
  // de outra imagem (a dela, que pode ter sido recomposta ou cortada para 4:5), e o recorte
  // na imagem do slide sairia deslocado, com o cartão duplicado no fundo. Os ícones e
  // cartões ficam na arte; os textos se ajustam à mão. Nenhuma leitura nova (sem IA).
  console.info(`[edit-slide] ${rotulo} → ${path} (${feita.caixas} caixa(s) pintada(s), ${feita.largura}x${feita.altura}, sem elementos em camadas, ${Date.now() - inicio} ms)`);
  return {
    gastas: pelaIa.gastas,
    reserva: true,
    bytes: feita.bytes,
    arte: {
      path,
      largura: feita.largura,
      altura: feita.altura,
      assinatura: assinaturaDaArte(p.slide),
      imagens: 0,
      gerado_em: new Date().toISOString(),
      textos: p.textos,
      origem: 'reserva',
    },
  };
}

/** As tentativas da IA de Imagem (até IMAGENS_DA_ARTE_MAX imagens). Nunca lança. */
async function liberarTextosPelaIa(p: PedidoDaArte): Promise<DesfechoComBytes> {
  const rotulo = `${p.rotulo}: arte sem os textos`;
  const idade = p.idade ?? (() => Date.now() - NASCIMENTO);
  let gastas = 0;
  const fim = (estado: 'sem_tempo' | 'texto_sobrou' | 'falhou' | 'fora_da_planta', detalhe: string): DesfechoComBytes => {
    console.info(`[edit-slide] ${rotulo}: ${estado} (${detalhe}; ${gastas} imagem(ns)); fica como a imagem inteira`);
    return { estado, detalhe, gastas };
  };
  // a vez no teto: a IA não tenta mais (só a reserva sem IA)
  const teto = (p.jaVezes ?? 0) >= ARTE_VEZES_MAX ? 0 : Math.max(0, IMAGENS_DA_ARTE_MAX - (p.jaGastas ?? 0));
  const semLugar = textosSemLugar(p.slide, p.textos);
  if (semLugar.length) return fim('fora_da_planta', `a leitura não achou ${semLugar.length} texto(s) fora da planta: ${semLugar.slice(0, 3).join(', ')}`);
  if (!teto) return fim('falhou', 'as tentativas da IA de Imagem já acabaram');
  const inicio = Date.now();
  try {
    let base: Imagem = { media_type: tipoDaImagem(p.bytes) ?? 'image/png', data: base64(p.bytes) };
    for (let vez = 1; vez <= teto; vez++) {
      if (idade() > IDADE_MAX_DA_ARTE_MS) return fim('sem_tempo', `processo com ${Math.round(idade() / 1000)} s antes da imagem ${vez}`);
      // o batimento da cadeia conta até 3: a limpeza vem depois da última imagem do slide
      await p.antesDeGerar?.(3);
      if (await enforceRateLimit(p.userId, 'generate-image')) return fim('falhou', 'a cota de imagens acabou');
      // contada no registro antes de gerar (R2): o processo que cair depois não gasta além do teto
      const reserva = await reservarImagem(p.service, p.pecaId, p.index, p.pathDaImagem, 'arte', { primeira: vez === 1 });
      if (reserva !== 'ok') return fim('falhou', reserva);
      gastas++;
      const gerada = await generateImageWith(p.modelo, {
        prompt: pedidoDeTirarTextos({ logo: p.comLogoDaMarca ? 'marca' : 'generico', reforco: vez > 1 }),
        size: TAMANHO_DO_SLIDE,
        referencias: [base],
      });
      const cruas = bytesDoBase64(gerada.b64);
      const formatada = cruas.length ? await noFormatoDoSlide(cruas) : null;
      if (!formatada) return fim('falhou', `a imagem ${vez} veio vazia ou fora de 4:5`);
      const imagem: Imagem = { media_type: tipoDaImagem(formatada.bytes) ?? 'image/png', data: base64(formatada.bytes) };
      // a mesma leitura confere o letreiro e acha os elementos (Lote 62)
      const leitura = await lerArte(imagem, p.comLogoDaMarca, rotulo);
      if (!('valor' in leitura)) return fim('falhou', `não deu para conferir a imagem ${vez} (${leitura.falha})`);
      if (letreiroLimpo(leitura.valor.leitura)) {
        const mime = imagem.media_type;
        const path = `${p.pecaId}/arte-${p.index}-${Date.now()}.${EXTENSAO[mime] ?? 'png'}`;
        const { error } = await p.service.storage.from('renders').upload(path, formatada.bytes, { contentType: mime, upsert: false });
        if (error) return fim('falhou', `a arte saiu, mas não deu para guardar: ${error.message}`);
        const achados = Object.keys(p.textos ?? {}).length;
        const elementos = leitura.valor.elementos;
        console.info(`[edit-slide] ${rotulo} → ${path} (${gerada.provider}/${gerada.model}, ${formatada.medida.width}x${formatada.medida.height}, ${vez} imagem(ns), ${achados} texto(s) com caixa da imagem, ${elementos.length} elemento(s), ${Date.now() - inicio} ms)`);
        return {
          gastas,
          bytes: formatada.bytes,
          elementos,
          arte: {
            path,
            largura: formatada.medida.width,
            altura: formatada.medida.height,
            assinatura: assinaturaDaArte(p.slide),
            imagens: vez,
            gerado_em: new Date().toISOString(),
            ...(achados ? { textos: p.textos } : {}),
          },
        };
      }
      console.info(`[edit-slide] ${rotulo}: a imagem ${vez} ainda tem ${leitura.valor.leitura.textos.length} texto(s) do slide`);
      base = imagem;
    }
    return fim('texto_sobrou', `sobrou texto depois de ${gastas} imagem(ns)`);
  } catch (err) {
    return fim('falhou', `parou: ${err instanceof Error ? err.message : String(err)}`.slice(0, 200));
  }
}

/**
 * Conta uma imagem da arte (ou do fundo limpo) no registro do slide, com trava, ANTES
 * de gerar (`comImagemReservada`). 'ok', ou o porquê de não gerar (o slide mudou, o teto
 * acabou ou a gravação falhou). Nunca lança.
 */
async function reservarImagem(
  service: Service, pecaId: string, index: number, pathDaImagem: string, campo: 'arte' | 'elementos',
  opcoes: { primeira: boolean; pathDaArte?: string },
): Promise<'ok' | string> {
  const k = String(index);
  try {
    const r = await gravarComTrava<boolean>(service, pecaId, (peca) => {
      const mapa = mapaDe(peca.adapted_content.inteiros);
      const novo = comImagemReservada(mapa[k], pathDaImagem, campo, opcoes);
      if (!novo) return { parar: false };
      mapa[k] = novo;
      return { patch: { inteiros: mapa }, valor: true };
    });
    if ('erro' in r) return `a imagem não foi reservada: ${r.erro}`.slice(0, 200);
    return r.valor ? 'ok' : 'o slide mudou ou o teto de imagens acabou antes da imagem';
  } catch (err) {
    return `a imagem não foi reservada: ${err instanceof Error ? err.message : String(err)}`.slice(0, 200);
  }
}

/**
 * Grava o desfecho da arte na imagem do slide (com trava), só se a imagem atual dele
 * ainda é a de quando a arte foi pedida (`comDesfechoDaArte`). Devolve se gravou. Nunca lança.
 */
export async function gravarDesfechoDaArte(
  service: Service, pecaId: string, index: number, pathDaImagem: string, desfecho: DesfechoDaArte,
): Promise<boolean> {
  const k = String(index);
  try {
    const r = await gravarComTrava<boolean>(service, pecaId, (peca) => {
      const mapa = mapaDe(peca.adapted_content.inteiros);
      const novo = comDesfechoDaArte(mapa[k], pathDaImagem, desfecho);
      if (!novo) return { parar: false };
      mapa[k] = novo;
      return { patch: { inteiros: mapa }, valor: true };
    });
    if ('erro' in r) {
      console.warn(`[edit-slide] arte sem os textos ${pecaId}/${index}: não gravou: ${r.erro}`);
      return false;
    }
    if (!r.valor) console.info(`[edit-slide] arte sem os textos ${pecaId}/${index}: o slide mudou no meio; o desfecho fica de fora`);
    return r.valor;
  } catch (err) {
    console.warn(`[edit-slide] arte sem os textos ${pecaId}/${index}: não gravou:`, err instanceof Error ? err.message : String(err));
    return false;
  }
}

/**
 * Depois de a imagem do slide ser gravada: tira os textos e grava o desfecho (com a
 * arte, o slide abre em camadas). Imagem gravada antes: se o processo cair aqui, a
 * imagem fica 'pendente' e a cadeia refaz a arte no fim. Com a arte gravada e
 * elementos lidos nela, segue para o fundo limpo (`elementosDepois`). Devolve se
 * gravou a arte. Nunca lança.
 */
export async function arteDepois(p: PedidoDaArte): Promise<boolean> {
  const { bytes, ...desfecho } = await liberarTextos(p);
  const gravou = await gravarDesfechoDaArte(p.service, p.pecaId, p.index, p.pathDaImagem, desfecho);
  if (gravou && 'arte' in desfecho && desfecho.elementos?.length && bytes) {
    await elementosDepois({
      rotulo: p.rotulo, service: p.service, userId: p.userId, modelo: p.modelo, pecaId: p.pecaId, index: p.index,
      comLogoDaMarca: p.comLogoDaMarca, antesDeGerar: p.antesDeGerar, idade: p.idade,
      bytes, elementos: desfecho.elementos, pathDaImagem: p.pathDaImagem, pathDaArte: desfecho.arte.path,
    });
  }
  return gravou;
}

// ── O fundo limpo: os elementos da arte em camadas (24/11/2026, Lote 62) ──────
// Com a arte gravada, a mesma IA de Imagem tira dela os elementos que a leitura
// achou (1 imagem da cota, IMAGENS_DO_FUNDO_MAX), a leitura da arte confere que o
// letreiro segue vazio e que esses elementos saíram (`sobraNoFundo`), e o arquivo entra
// na arte (`arte.fundo_limpo`): a tela desenha o fundo limpo e, por cima, cada elemento
// recortado da arte. Falhou, cota, sem tempo: o slide fica como a arte com os textos
// em camadas, com o estado gravado (`elementos_estado`); a cadeia refaz no fim.

export interface PedidoDoFundo {
  rotulo: string;
  service: Service;
  userId: string;
  modelo: ProviderConfig;
  pecaId: string;
  index: number;
  comLogoDaMarca: boolean;
  /** a arte sem os textos (a Imagem 1 do pedido) */
  bytes: Uint8Array;
  /** os elementos lidos na arte (`atual.elementos`): os que saem e viram camada */
  elementos: readonly ElementoDaArte[];
  /** a imagem e a arte de quando o fundo foi pedido: o desfecho só entra se ainda são as atuais */
  pathDaImagem: string;
  pathDaArte: string;
  /** imagens que tentativas anteriores do fundo já gastaram (`atual.elementos_imagens`) */
  jaGastas?: number;
  /** vezes que o fundo limpo já foi tentado (`atual.elementos_vezes`) */
  jaVezes?: number;
  /** vezes que a reserva sem IA do fundo já foi tentada (`atual.elementos_reserva_vezes`) */
  jaReservas?: number;
  /** para testar a reserva sem rede (a imagescript) */
  abrirImagem?: () => Promise<Abrir>;
  antesDeGerar?: (imagem: number) => Promise<void>;
  idade?: () => number;
}

/**
 * Tira os elementos da arte e grava o fundo limpo na pasta da peça. Devolve o arquivo ou o
 * estado e o porquê. Nunca lança. Esgotada a IA (a imagem do fundo gasta, ou a vez no
 * teto), a reserva sem IA pinta a caixa de cada elemento na arte (`fundoDeReserva`).
 */
export async function fazerFundoLimpo(p: PedidoDoFundo): Promise<DesfechoDosElementos> {
  const pelaIa = await fundoLimpoPelaIa(p);
  if ('fundo_limpo' in pelaIa || !reservaDoFundoVale(pelaIa, p)) return pelaIa;
  return await fundoDeReserva(p, pelaIa);
}

/** A reserva sem IA do fundo limpo entra agora (pura)? IA esgotada, com elementos, no teto de reservas e com tempo. */
export function reservaDoFundoVale(d: DesfechoDosElementos, p: Pick<PedidoDoFundo, 'elementos' | 'jaGastas' | 'jaVezes' | 'jaReservas' | 'idade'>): boolean {
  if ('fundo_limpo' in d || !p.elementos.length || (p.jaReservas ?? 0) >= RESERVA_VEZES_MAX) return false;
  const esgotou = (p.jaGastas ?? 0) + (d.gastas ?? 0) >= IMAGENS_DO_FUNDO_MAX || (p.jaVezes ?? 0) + 1 >= ARTE_VEZES_MAX;
  const idade = p.idade ?? (() => Date.now() - NASCIMENTO);
  return esgotou && idade() <= IDADE_MAX_DA_RESERVA_MS;
}

/** O fundo limpo sem IA: a caixa de cada elemento pintada na arte com o fundo de volta. Nunca lança. */
async function fundoDeReserva(p: PedidoDoFundo, pelaIa: DesfechoDosElementos): Promise<DesfechoDosElementos> {
  const rotulo = `${p.rotulo}: fundo limpo (reserva sem IA)`;
  const falhou = (porque: string): DesfechoDosElementos => {
    console.info(`[edit-slide] ${rotulo}: não saiu (${porque}); os elementos ficam na arte`);
    return { ...pelaIa, reserva: true, ...('detalhe' in pelaIa ? { detalhe: `${pelaIa.detalhe}; reserva sem IA: ${porque}` } : {}) } as DesfechoDosElementos;
  };
  const inicio = Date.now();
  const feita = await imagemSemAsCaixas(p.bytes, p.elementos, folgaDoElemento, p.abrirImagem);
  if (!feita) return falhou('a arte não abriu');
  const path = `${p.pecaId}/fundo-${p.index}-${Date.now()}.jpg`;
  try {
    const { error } = await p.service.storage.from('renders').upload(path, feita.bytes, { contentType: 'image/jpeg', upsert: false });
    if (error) return falhou(`não deu para guardar: ${error.message}`);
  } catch (err) {
    return falhou(`não deu para guardar: ${err instanceof Error ? err.message : String(err)}`);
  }
  console.info(`[edit-slide] ${rotulo} → ${path} (${feita.caixas} elemento(s) pintado(s), ${Date.now() - inicio} ms)`);
  return { fundo_limpo: path, gastas: pelaIa.gastas, reserva: true };
}

/** A tentativa da IA de Imagem do fundo limpo (até IMAGENS_DO_FUNDO_MAX imagem). Nunca lança. */
async function fundoLimpoPelaIa(p: PedidoDoFundo): Promise<DesfechoDosElementos> {
  const rotulo = `${p.rotulo}: fundo limpo`;
  const idade = p.idade ?? (() => Date.now() - NASCIMENTO);
  let gastas = 0;
  const fim = (estado: 'sem_tempo' | 'falhou', detalhe: string): DesfechoDosElementos => {
    console.info(`[edit-slide] ${rotulo}: ${estado} (${detalhe}; ${gastas} imagem(ns)); os elementos ficam na arte`);
    return { estado, detalhe, gastas };
  };
  if (!p.elementos.length) return fim('falhou', 'nenhum elemento para tirar');
  if ((p.jaGastas ?? 0) >= IMAGENS_DO_FUNDO_MAX || (p.jaVezes ?? 0) >= ARTE_VEZES_MAX) {
    return fim('falhou', 'o teto de imagens do fundo limpo acabou');
  }
  if (idade() > IDADE_MAX_DA_ARTE_MS) return fim('sem_tempo', `processo com ${Math.round(idade() / 1000)} s antes do fundo limpo`);
  const inicio = Date.now();
  try {
    await p.antesDeGerar?.(3);
    if (await enforceRateLimit(p.userId, 'generate-image')) return fim('falhou', 'a cota de imagens acabou');
    const reserva = await reservarImagem(p.service, p.pecaId, p.index, p.pathDaImagem, 'elementos', { primeira: true, pathDaArte: p.pathDaArte });
    if (reserva !== 'ok') return fim('falhou', reserva);
    gastas++;
    const gerada = await generateImageWith(p.modelo, {
      prompt: pedidoDoFundoLimpo(p.elementos),
      size: TAMANHO_DO_SLIDE,
      referencias: [{ media_type: tipoDaImagem(p.bytes) ?? 'image/png', data: base64(p.bytes) }],
    });
    const cruas = bytesDoBase64(gerada.b64);
    const formatada = cruas.length ? await noFormatoDoSlide(cruas) : null;
    if (!formatada) return fim('falhou', 'a imagem veio vazia ou fora de 4:5');
    const imagem: Imagem = { media_type: tipoDaImagem(formatada.bytes) ?? 'image/png', data: base64(formatada.bytes) };
    const leitura = await lerArte(imagem, p.comLogoDaMarca, rotulo);
    if (!('valor' in leitura)) return fim('falhou', `não deu para conferir o fundo limpo (${leitura.falha})`);
    const sobra = sobraNoFundo(leitura.valor.leitura, leitura.valor.elementos, p.elementos);
    if (sobra) return fim('falhou', sobra);
    const mime = imagem.media_type;
    const path = `${p.pecaId}/fundo-${p.index}-${Date.now()}.${EXTENSAO[mime] ?? 'png'}`;
    const { error } = await p.service.storage.from('renders').upload(path, formatada.bytes, { contentType: mime, upsert: false });
    if (error) return fim('falhou', `o fundo limpo saiu, mas não deu para guardar: ${error.message}`);
    console.info(`[edit-slide] ${rotulo} → ${path} (${gerada.provider}/${gerada.model}, ${p.elementos.length} elemento(s) em camadas, ${Date.now() - inicio} ms)`);
    return { fundo_limpo: path, gastas };
  } catch (err) {
    return fim('falhou', `parou: ${err instanceof Error ? err.message : String(err)}`.slice(0, 200));
  }
}

/**
 * Grava o desfecho do fundo limpo (com trava), só se a imagem e a arte atuais ainda
 * são as de quando ele foi pedido (`comDesfechoDosElementos`). Devolve se gravou. Nunca lança.
 */
export async function gravarDesfechoDosElementos(
  service: Service, pecaId: string, index: number, pathDaImagem: string, pathDaArte: string, desfecho: DesfechoDosElementos,
): Promise<boolean> {
  const k = String(index);
  try {
    const r = await gravarComTrava<boolean>(service, pecaId, (peca) => {
      const mapa = mapaDe(peca.adapted_content.inteiros);
      const novo = comDesfechoDosElementos(mapa[k], pathDaImagem, pathDaArte, desfecho);
      if (!novo) return { parar: false };
      mapa[k] = novo;
      return { patch: { inteiros: mapa }, valor: true };
    });
    if ('erro' in r) {
      console.warn(`[edit-slide] fundo limpo ${pecaId}/${index}: não gravou: ${r.erro}`);
      return false;
    }
    if (!r.valor) console.info(`[edit-slide] fundo limpo ${pecaId}/${index}: o slide mudou no meio; o desfecho fica de fora`);
    return r.valor;
  } catch (err) {
    console.warn(`[edit-slide] fundo limpo ${pecaId}/${index}: não gravou:`, err instanceof Error ? err.message : String(err));
    return false;
  }
}

/** O fundo limpo e o desfecho gravado. Devolve se gravou. Nunca lança. */
export async function elementosDepois(p: PedidoDoFundo): Promise<boolean> {
  return await gravarDesfechoDosElementos(p.service, p.pecaId, p.index, p.pathDaImagem, p.pathDaArte, await fazerFundoLimpo(p));
}
