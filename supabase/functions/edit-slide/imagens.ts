// edit-slide/imagens.ts — confere as imagens que a tela manda com o pedido.
//
// 13/11/2026: a IA de texto passa a ver o slide como está na tela (`slide_png`) e
// as imagens que a pessoa colocou no pedido (`imagens`, até 3). A tela manda já
// reduzido; aqui o servidor confere o tipo pelos bytes, o tamanho do arquivo e o
// lado maior (1568 px: acima disso o provedor reduz sozinho e só gasta). O
// `anexo` antigo, sozinho, segue com a conferência de antes (lerAnexo, em index.ts).

import {
  IMAGEM_MAX_LADO, IMAGEM_PARA_IA_MAX_BYTES, IMAGENS_DO_PEDIDO_MAX, ladoGrandeDemais, limparBase64, SLIDE_PNG_MAX_BYTES,
} from '../_shared/foto-base.ts';
import { imageSize, webpSize } from '../_shared/reference-images.ts';
import { sniffImageType, type SlotImageType } from '../_shared/reference-slot.ts';

export interface Imagem {
  bytes: Uint8Array;
  tipo: SlotImageType;
  /** o mesmo arquivo em base64, sem o prefixo data: (segue para a IA) */
  b64: string;
}

export interface Recusa {
  status: number;
  code: 'invalid_input' | 'too_large';
  message: string;
}

export const ehRecusa = (valor: unknown): valor is Recusa =>
  Boolean(valor) && typeof (valor as Recusa).status === 'number' && typeof (valor as Recusa).code === 'string';

const mb = (bytes: number) => `${(bytes / 1_000_000).toFixed(1).replace('.', ',').replace(',0', '')} MB`;

/** base64 puro, ou { base64 }, ou data URI. */
function textoDe(raw: unknown): string | null {
  const texto = typeof raw === 'string' ? raw : (raw as { base64?: unknown } | null)?.base64;
  return typeof texto === 'string' && texto ? texto : null;
}

interface Limites {
  /** como a frase chama o arquivo ("a imagem do slide", "a imagem 2") */
  nome: string;
  maxBytes: number;
  tipos: readonly SlotImageType[];
  /** confere o lado maior (imagem que segue para a IA de texto) */
  conferirLado: boolean;
}

/** Abre e confere uma imagem vinda da tela. */
export function lerImagem(raw: unknown, limites: Limites): Imagem | Recusa {
  const formatos = limites.tipos.map((t) => t.replace('image/', '').toUpperCase()).join(', ');
  const invalida = (message: string): Recusa => ({ status: 400, code: 'invalid_input', message });
  const grande: Recusa = { status: 413, code: 'too_large', message: `${limites.nome} ficou grande demais. Envie com até ${mb(limites.maxBytes)}.` };
  const texto = textoDe(raw);
  if (!texto) return invalida(`${limites.nome} não chegou. Envie em ${formatos}.`);
  if (texto.length > limites.maxBytes * 1.4 + 64) return grande;
  const b64 = limparBase64(texto);
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  } catch {
    return invalida(`Não deu para abrir ${limites.nome.toLowerCase()}. Envie em ${formatos}.`);
  }
  if (bytes.byteLength > limites.maxBytes) return grande;
  const tipo = sniffImageType(bytes);
  if (!tipo || !limites.tipos.includes(tipo)) return invalida(`${limites.nome} precisa ser ${formatos}.`);
  if (limites.conferirLado && ladoGrandeDemais(tipo === 'image/webp' ? webpSize(bytes) : imageSize(bytes))) {
    return { status: 413, code: 'too_large', message: `${limites.nome} precisa ter até ${IMAGEM_MAX_LADO} px no lado maior.` };
  }
  return { bytes, tipo, b64 };
}

export interface ImagensDoPedido {
  /** o slide como está na tela (só para a IA ver) */
  slide: Imagem | null;
  /** as imagens do pedido, na ordem (a 1 é a primeira) */
  imagens: Imagem[];
  /**
   * A IA vê imagens neste pedido (veio `slide_png` ou `imagens`). false = pedido
   * como o de antes (com ou sem `anexo`): a receita e o pedido à IA não mudam.
   */
  visao: boolean;
}

const TODOS: readonly SlotImageType[] = ['image/png', 'image/jpeg', 'image/webp'];

/**
 * As imagens do corpo do pedido: `slide_png` (PNG ou JPEG, até 1,5 MB) e `imagens`
 * (até 3, PNG/JPEG/WebP de até 1,5 MB cada). `imagens` substitui o `anexo`; com
 * `slide_png` e sem `imagens`, o `anexo` vira a imagem 1. Pedido sem nenhum dos
 * dois campos novos volta vazio: o `anexo` dele é lido pelo caminho de antes.
 */
export function lerImagensDoPedido(body: { slide_png?: unknown; imagens?: unknown; anexo?: unknown }): ImagensDoPedido | Recusa {
  const temSlide = body.slide_png !== undefined && body.slide_png !== null;
  const lista = body.imagens === undefined || body.imagens === null ? null : body.imagens;
  if (lista !== null && !Array.isArray(lista)) return { status: 400, code: 'invalid_input', message: 'Envie as imagens do pedido em uma lista.' };
  if (lista && lista.length > IMAGENS_DO_PEDIDO_MAX) {
    return { status: 400, code: 'invalid_input', message: `Coloque até ${IMAGENS_DO_PEDIDO_MAX} imagens no pedido.` };
  }
  const visao = temSlide || Boolean(lista?.length);

  let slide: Imagem | null = null;
  if (temSlide) {
    const lida = lerImagem(body.slide_png, {
      nome: 'A imagem do slide', maxBytes: SLIDE_PNG_MAX_BYTES, tipos: ['image/png', 'image/jpeg'], conferirLado: true,
    });
    if (ehRecusa(lida)) return lida;
    slide = lida;
  }

  const imagens: Imagem[] = [];
  if (lista?.length) {
    for (const [i, raw] of lista.entries()) {
      // toda imagem que segue à IA tem o mesmo teto (a tela reduz antes de mandar)
      const lida = lerImagem(raw, { nome: `A imagem ${i + 1}`, maxBytes: IMAGEM_PARA_IA_MAX_BYTES, tipos: TODOS, conferirLado: true });
      if (ehRecusa(lida)) return lida;
      imagens.push(lida);
    }
  } else if (visao && body.anexo !== undefined && body.anexo !== null) {
    // anexo junto do slide_png: vira a imagem 1 e segue para a IA, então o lado maior conta.
    // Sozinho (pedido de antes), quem confere é o lerAnexo da função, como sempre.
    const lida = lerImagem(body.anexo, { nome: 'A foto', maxBytes: IMAGEM_PARA_IA_MAX_BYTES, tipos: TODOS, conferirLado: true });
    if (ehRecusa(lida)) return lida;
    imagens.push(lida);
  }
  return { slide, imagens, visao };
}

/** As duas imagens da conferência (`antes_png` e `depois_png`), com os limites do `slide_png`. */
export function lerImagensDaConferencia(body: { antes_png?: unknown; depois_png?: unknown }): { antes: Imagem; depois: Imagem } | Recusa {
  const limites = { maxBytes: SLIDE_PNG_MAX_BYTES, tipos: ['image/png', 'image/jpeg'] as const, conferirLado: true };
  const antes = lerImagem(body.antes_png, { ...limites, nome: 'A imagem de antes' });
  if (ehRecusa(antes)) return antes;
  const depois = lerImagem(body.depois_png, { ...limites, nome: 'A imagem de depois' });
  if (ehRecusa(depois)) return depois;
  return { antes, depois };
}

/** A imagem da conferência da foto nova (`depois_png`: o slide com a foto nova), com os limites do `slide_png`. */
export function lerImagemDaFotoNova(body: { depois_png?: unknown }): Imagem | Recusa {
  return lerImagem(body.depois_png, {
    nome: 'A imagem do slide', maxBytes: SLIDE_PNG_MAX_BYTES, tipos: ['image/png', 'image/jpeg'], conferirLado: true,
  });
}
