// _shared/slide-inteiro-partida.ts — quando a criação automática dos slides como
// imagem NÃO começa no Criar (lote 4 de docs/slide-inteiro-plano.md, 16/11/2026).
//
// A saga grava em adapted_content.inteiro_nao_comecou só o CÓDIGO do motivo (e
// quando), por patch de topo, sem migration. A frase da tela sai daqui, fixa por
// código: nunca o texto cru do provedor ou do servidor. A peça segue pelo caminho
// de antes (fotos e desenho em camadas) e a tela diz o próximo passo. Desde o "um
// botão só" (16/11/2026) não há botão para começar: a criação começa sozinha com
// a peça aberta (`partidaRecomeca`), menos quando o modelo perdeu os originais.
//
// Puro e sem imports: a saga (via slides-inteiros-pedido.ts) e a tela
// (src/lib/inteiro.ts) importam daqui. Fica fora de slide-inteiro-job.ts de
// propósito: aquele arquivo está no fecho do generate-image.

/**
 * Por que a criação não começou:
 * - 'modelo': o modelo de imagem de Ajustes › IA deixou de servir entre a saga e o edit-slide;
 * - 'ocupada': outro trabalho da peça estava rodando;
 * - 'sem_originais': o modelo não tem mais as imagens dos slides originais;
 * - 'sem_papel': quem criou a peça não tem mais papel na instância;
 * - 'conector': o conector interno não está configurado;
 * - 'falha': erro do servidor, rede ou espera estourada.
 * ('nada' = nenhum slide de modelo a criar: não é gravado, não há o que avisar.)
 */
export type CodigoDaPartida = 'modelo' | 'ocupada' | 'sem_originais' | 'sem_papel' | 'conector' | 'falha' | 'nada';

const CODIGOS: ReadonlySet<string> = new Set(['modelo', 'ocupada', 'sem_originais', 'sem_papel', 'conector', 'falha']);

/** O que fica gravado na peça. */
export interface NaoComecou {
  motivo: Exclude<CodigoDaPartida, 'nada'>;
  em: string;
}

/** O registro gravado na peça, conferido (null = não há, ou é lixo). */
export function lerNaoComecou(valor: unknown): NaoComecou | null {
  const v = valor as Partial<NaoComecou> | null | undefined;
  if (!v || typeof v !== 'object' || typeof v.motivo !== 'string' || !CODIGOS.has(v.motivo)) return null;
  if (typeof v.em !== 'string' || !Number.isFinite(Date.parse(v.em))) return null;
  return { motivo: v.motivo, em: v.em };
}

/**
 * A criação que não começou recomeça sozinha com a peça aberta? (pura) Só não
 * recomeça quando o modelo não tem mais as imagens originais: começar de novo
 * não adianta.
 */
export function partidaRecomeca(motivo: NaoComecou['motivo']): boolean {
  return motivo !== 'sem_originais';
}

/**
 * A frase da tela, fixa por código, sempre com o próximo passo. `onde`: no Criar
 * (a peça ainda não está aberta) ou na própria página da peça.
 */
export function fraseDoNaoComecou(registro: Pick<NaoComecou, 'motivo'>, onde: 'criar' | 'peca'): string {
  if (registro.motivo === 'sem_originais') {
    return 'Os slides não começaram como imagem: o modelo não tem mais as imagens dos slides originais. Próximo: salve o modelo de novo em Biblioteca › Modelos.';
  }
  return onde === 'criar'
    ? 'Os slides não começaram como imagem. Próximo: abra a peça; a criação começa sozinha.'
    : 'Os slides não começaram como imagem no Criar. A criação começa sozinha com a peça aberta.';
}
