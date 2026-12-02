// _shared/peca-code.ts: código curto da peça da Biblioteca ("P-3F9A").
//
// Igual ao do vídeo (video-code.ts): a tela mostra o código e a pessoa diz ao
// Claude dela "edite a peça P-3F9A" (decisão do Samuel, 22/11/2026). O código
// são os 4 primeiros hex do id da peça; o conector acha a peça pelo prefixo do
// id. Sem imports: a tela usa o mesmo arquivo por src/lib/peca-code.ts.

/** "P-" + os 4 primeiros hex do id, em maiúsculas. */
export function pecaCode(id: string): string {
  return 'P-' + id.replace(/-/g, '').slice(0, 4).toUpperCase();
}

/**
 * Acha "P-XXXX" no texto (sem diferenciar maiúsculas) e devolve os 4 hex em
 * minúsculas; sem código, null. Um uuid inteiro não é código.
 */
export function parsePecaCode(text: string): string | null {
  const m = /(?<![0-9a-z-])p-([0-9a-f]{4})(?![0-9a-z])/i.exec(text);
  return m ? m[1].toLowerCase() : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** O texto é um id completo (uuid)? O id inteiro continua aceito onde o código entra. */
export function isFullPecaId(text: string): boolean {
  return UUID.test(text.trim());
}

/** Faixa de ids que começam pelos 4 hex (a comparação usa o índice da chave). */
export function pecaIdRange(hex4: string): { from: string; to: string } {
  const h = hex4.toLowerCase();
  return { from: `${h}0000-0000-0000-0000-000000000000`, to: `${h}ffff-ffff-ffff-ffff-ffffffffffff` };
}
