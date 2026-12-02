// IA2 (revisão de 23/11/2026): peça com [VERIFICAR: …] publicava com o marcador
// literal. O publicar e o agendar recusam (409) quando o que vai ao ar (texto,
// legenda ou o texto de algum slide que vira arte) ainda tem o marcador.

import { assert, assertEquals } from 'jsr:@std/assert@1';
import { readFileSync } from 'node:fs';

import { mensagemVerificarPendente, ondeTemVerificar } from '../../functions/_shared/verificar-no-ar.ts';

const slide = (index: number, campos: Record<string, unknown> = {}) => ({ index, text: `Slide ${index + 1}.`, ...campos });

Deno.test('peça sem marcador publica: nada é recusado', () => {
  assertEquals(ondeTemVerificar('linkedin_post', { text: 'Crescemos 32% em 2025.' }), null);
  assertEquals(ondeTemVerificar('instagram_carousel', { caption: 'Legenda.', slides: [slide(0), slide(1)] }), null);
  assertEquals(ondeTemVerificar('x_post', { text: 'Post.', thread: ['Um.', 'Dois.'] }), null);
  assertEquals(ondeTemVerificar('instagram_stories', { frames: [slide(0), slide(1)] }), null);
  assertEquals(ondeTemVerificar('instagram_reel', { caption: 'Legenda do vídeo.' }), null);
  assertEquals(ondeTemVerificar('instagram_post', { caption: 'Legenda.', card: slide(0) }), null);
  // colchete comum não é marcador
  assertEquals(ondeTemVerificar('linkedin_post', { text: 'Veja [link na bio] e [VERIFIQUE] o resto.' }), null);
  // peça sem conteúdo adaptado (ou de outro formato) não trava
  assertEquals(ondeTemVerificar('linkedin_post', null), null);
  assertEquals(ondeTemVerificar('formato_novo', { text: '[VERIFICAR: x]' }), null);
});

Deno.test('texto, legenda e fio com marcador: diz onde está', () => {
  assertEquals(ondeTemVerificar('linkedin_post', { text: 'Crescemos [VERIFICAR: 32%] em 2025.' }), 'no texto');
  assertEquals(ondeTemVerificar('facebook_post', { text: 'Foram [VERIFICAR: R$ 10 mil].' }), 'no texto');
  assertEquals(ondeTemVerificar('x_post', { text: 'Post.', thread: ['Um.', 'Subiu [VERIFICAR: 3x].'] }), 'no texto');
  assertEquals(ondeTemVerificar('threads_post', { text: '[VERIFICAR: 47%] mais rápido.' }), 'no texto');
  assertEquals(ondeTemVerificar('instagram_carousel', { caption: 'Como [VERIFICAR: 62%] decidem.', slides: [slide(0)] }), 'na legenda');
  assertEquals(ondeTemVerificar('instagram_reel', { caption: 'Subiu [VERIFICAR: 3x].' }), 'na legenda');
  assertEquals(ondeTemVerificar('instagram_post', { caption: '[VERIFICAR: 7%]', card: slide(0) }), 'na legenda');
  // minúsculas ou espaço depois do colchete também contam
  assertEquals(ondeTemVerificar('linkedin_post', { text: 'Foram [ verificar: 7%].' }), 'no texto');
});

Deno.test('slide que vira arte com marcador: diz qual slide', () => {
  const comMarca = (campos: Record<string, unknown>) =>
    ondeTemVerificar('instagram_carousel', { caption: 'Legenda.', slides: [slide(0), slide(1), slide(2, campos)] });
  assertEquals(comMarca({ text: 'Cresceu [VERIFICAR: 30%].' }), 'no slide 3');
  assertEquals(comMarca({ title: '[VERIFICAR: 30%] mais vendas' }), 'no slide 3');
  assertEquals(comMarca({ paragraphs: ['Ok.', 'Foram **[VERIFICAR: R$ 2 mil]**.'] }), 'no slide 3');
  assertEquals(comMarca({ cta: { kind: 'site', label: 'Veja [VERIFICAR: x]' } }), 'no slide 3');
  assertEquals(comMarca({ visual: 'chart', chart: { label: 'Vendas', bars: [{ label: '[VERIFICAR: 2024]', value: 1 }] } }), 'no slide 3');
  // gráfico guardado mas não desenhado (o slide não é de gráfico): não vai ao ar
  assertEquals(comMarca({ visual: 'none', chart: { label: '[VERIFICAR: x]', bars: [] } }), null);
  // peça de modelo de referência: o texto de cada bloco da planta
  assertEquals(comMarca({ blocks: { titulo: 'Título', corpo: 'Subiu [VERIFICAR: 3x].' } }), 'no slide 3');
  // a ordem é a do índice, não a do array
  assertEquals(
    ondeTemVerificar('instagram_carousel', { slides: [slide(1, { text: '[VERIFICAR: a]' }), slide(0)] }),
    'no slide 2',
  );
  // nos stories a tela chama a unidade de quadro
  assertEquals(ondeTemVerificar('instagram_stories', { frames: [slide(0, { text: '[VERIFICAR: 47%]' })] }), 'no quadro 1');
  assertEquals(ondeTemVerificar('instagram_post', { caption: 'Legenda.', card: slide(0, { title: '[VERIFICAR: 1]' }) }), 'na arte');
});

Deno.test('o que não vai ao ar não trava: brief da imagem e caminho de arquivo', () => {
  assertEquals(
    ondeTemVerificar('instagram_carousel', {
      caption: 'Legenda.',
      slides: [slide(0, { image_brief: 'Gráfico subindo [VERIFICAR: 3x].', image_path: 'x/[VERIFICAR].png' })],
    }),
    null,
  );
  assertEquals(ondeTemVerificar('linkedin_post', { text: 'Ok.', image_brief: '[VERIFICAR: 3x]' }), null);
});

Deno.test('a frase diz onde, o que fazer e o verbo da ação', () => {
  assertEquals(
    mensagemVerificarPendente('na legenda', 'now'),
    'Esta peça ainda tem um dado a confirmar na legenda. Confirme ou tire o trecho marcado com [VERIFICAR] antes de publicar.',
  );
  assert(mensagemVerificarPendente('no slide 2', 'schedule').endsWith('antes de agendar.'));
});

Deno.test('o publicar e o agendar do zernio-proxy recusam com 409 antes de enviar', () => {
  const proxy = readFileSync(new URL('../../functions/zernio-proxy/index.ts', import.meta.url), 'utf8');
  const inicio = proxy.indexOf('async function handlePublish(');
  const corpo = proxy.slice(inicio, proxy.indexOf('\nasync function ', inicio + 10));
  const recusa = corpo.indexOf('ondeTemVerificar(');
  assert(recusa > 0, 'handlePublish não confere o [VERIFICAR]');
  assert(corpo.slice(recusa, recusa + 400).includes("errorResponse(409, 'verificar_pendente'"), 'a recusa não é 409 verificar_pendente');
  // antes de criar a linha de published_posts e de subir a mídia
  assert(recusa < corpo.indexOf("from('published_posts')"), 'a conferência vem depois de criar a tentativa');
});
