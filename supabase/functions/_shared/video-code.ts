// _shared/video-code.ts: código curto do vídeo ("V-3F9A").
//
// A tela mostra o código e a pessoa diz ao Claude dela "edite o vídeo V-3F9A"
// (decisão de 12/11/2026). O código são os 4 primeiros hex do id do job; o
// conector acha o job pelo prefixo do id. A tela usa por src/lib/video-code.ts.

/** "V-" + os 4 primeiros hex do id, em maiúsculas. */
export function videoCode(id: string): string {
  return 'V-' + id.replace(/-/g, '').slice(0, 4).toUpperCase();
}

/**
 * Acha "V-XXXX" no texto (sem diferenciar maiúsculas) e devolve os 4 hex em
 * minúsculas; sem código, null. Um uuid inteiro não é código.
 */
export function parseVideoCode(text: string): string | null {
  const m = /(?<![0-9a-z-])v-([0-9a-f]{4})(?![0-9a-z])/i.exec(text);
  return m ? m[1].toLowerCase() : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** O texto é um id completo (uuid)? O id completo continua aceito onde o código entra. */
export function isFullVideoId(text: string): boolean {
  return UUID.test(text.trim());
}

/**
 * Faixa de ids que começam pelos 4 hex do código. Em uuid, "começa por" é o
 * mesmo que estar entre o menor e o maior id com esse começo, e a comparação
 * usa o índice da chave (o filtro `like` não existe para uuid no PostgREST).
 */
export function videoIdRange(hex4: string): { from: string; to: string } {
  const h = hex4.toLowerCase();
  return { from: `${h}0000-0000-0000-0000-000000000000`, to: `${h}ffff-ffff-ffff-ffff-ffffffffffff` };
}
