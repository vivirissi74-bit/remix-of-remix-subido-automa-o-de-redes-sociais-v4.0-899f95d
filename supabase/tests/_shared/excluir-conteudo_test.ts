import { assertEquals } from 'jsr:@std/assert@1';

import { arquivosDaPeca, arquivosExclusivos, caminhoDoContexto, naPastaDaPeca, pastasDoVideo, pecaOcupada, videoOcupado } from '../../functions/_shared/excluir-conteudo.ts';
import { DIRECTOR_PLATFORMS } from '../../functions/_shared/zernio.ts';

const carrossel = {
  render_path: 'renders/a.png',
  adapted_content: {
    image_path: 'img/capa.png',
    video: { path: 'director/1/final.mp4' },
    card: { image_path: 'img/card.png' },
    slides: [{ image_path: 'img/s0.png' }, { image_path: 'img/capa.png' }, {}],
    frames: [{ image_path: 'img/f0.png' }],
    slide_renders: [{ index: 0, path: 'final/0.png' }],
  },
};

Deno.test('junta todos os arquivos da peça sem repetir', () => {
  assertEquals(arquivosDaPeca(carrossel).sort(), [
    'director/1/final.mp4', 'final/0.png', 'img/capa.png', 'img/card.png', 'img/f0.png', 'img/s0.png', 'renders/a.png',
  ]);
});

Deno.test('peça sem arte não tem arquivo', () => {
  assertEquals(arquivosDaPeca({ render_path: null, adapted_content: { text: 'oi' } }), []);
  assertEquals(arquivosDaPeca({}), []);
});

const PECA = '11111111-2222-3333-4444-555555555555';
const OUTRA = '99999999-2222-3333-4444-555555555555';

Deno.test('arquivo usado por peça irmã fica', () => {
  const peca = {
    id: PECA,
    adapted_content: { image_path: `${PECA}/capa.png`, slides: [{ image_path: `${PECA}/s0.png` }] },
  };
  const irma = { adapted_content: { image_path: `${PECA}/capa.png` } };
  assertEquals(arquivosExclusivos(peca, [irma]), [`${PECA}/s0.png`]);
});

Deno.test('exclusão só apaga arquivo da pasta da própria peça', () => {
  const peca = {
    id: PECA,
    render_path: 'director/77777777-2222-3333-4444-555555555555/final.mp4',
    adapted_content: {
      image_path: `${OUTRA}/capa.png`,
      video: { path: 'director/1/final.mp4' },
      slides: [{ image_path: `${PECA}/s0.png` }, { image_path: `${PECA}/../${OUTRA}/s1.png` }],
      slide_renders: [{ path: `${PECA}/final/0.png` }],
    },
  };
  assertEquals(arquivosExclusivos(peca, []).sort(), [`${PECA}/final/0.png`, `${PECA}/s0.png`]);
});

Deno.test('pasta da peça recusa caminho fora, vazio ou com ..', () => {
  assertEquals(naPastaDaPeca(PECA, `${PECA}/slide-0.png`), true);
  assertEquals(naPastaDaPeca(PECA, `${PECA}/final/0.png`), true);
  assertEquals(naPastaDaPeca(PECA, `${OUTRA}/slide-0.png`), false);
  assertEquals(naPastaDaPeca(PECA, `${PECA}/`), false);
  assertEquals(naPastaDaPeca(PECA, `${PECA}/../${OUTRA}/a.png`), false);
  assertEquals(naPastaDaPeca(PECA, `${PECA}/./a.png`), false);
  assertEquals(naPastaDaPeca(PECA, `${PECA}//a.png`), false);
  assertEquals(naPastaDaPeca(PECA, `${PECA}/a\\..\\b.png`), false);
  assertEquals(naPastaDaPeca(PECA, `${PECA}x/a.png`), false);
  assertEquals(naPastaDaPeca('', '/a.png'), false);
  assertEquals(naPastaDaPeca('briefs', 'briefs/a.png'), false);
});

Deno.test('peça gerando imagem ou vídeo espera', () => {
  assertEquals(pecaOcupada({ adapted_content: { slide_images_job: { status: 'running' } } }, false) !== null, true);
  assertEquals(pecaOcupada({ adapted_content: {} }, true) !== null, true);
  assertEquals(pecaOcupada({ adapted_content: { slide_images_job: { status: 'done' } } }, false), null);
});

Deno.test('vídeo só sai encerrado, sem envio aberto e sem uso', () => {
  const livre = { edicaoAberta: false, outroVideo: false };
  assertEquals(videoOcupado({ status: 'done' }, livre), null);
  assertEquals(videoOcupado({ status: 'failed' }, livre), null);
  assertEquals(videoOcupado({ status: 'muxing' }, livre) !== null, true);
  assertEquals(videoOcupado({ status: 'awaiting_approval' }, livre) !== null, true);
  assertEquals(videoOcupado({ status: 'done', artifacts: { instagram: { status: 'scheduled' } } }, livre) !== null, true);
  assertEquals(videoOcupado({ status: 'done', artifacts: { tiktok: { status: 'published' } } }, livre), null);
  assertEquals(videoOcupado({ status: 'done' }, { ...livre, edicaoAberta: true }) !== null, true);
  assertEquals(videoOcupado({ status: 'done' }, { ...livre, outroVideo: true }) !== null, true);
});

Deno.test('envio do vídeo em qualquer rede onde ele publica bloqueia (LinkedIn incluso)', () => {
  const livre = { edicaoAberta: false, outroVideo: false };
  const espere = 'Espere o envio terminar antes de excluir.';
  // agendado no LinkedIn: a exclusão passava e o post saía no horário
  assertEquals(videoOcupado({ status: 'done', artifacts: { linkedin: { status: 'scheduled' } } }, livre), espere);
  assertEquals(videoOcupado({ status: 'done', artifacts: { linkedin: { status: 'publishing' } } }, livre), espere);
  assertEquals(videoOcupado({ status: 'done', artifacts: { tiktok: { status: 'pending' } } }, livre), espere);
  // publicado (ou com erro) não bloqueia: o post segue na rede
  assertEquals(videoOcupado({ status: 'done', artifacts: { linkedin: { status: 'published' } } }, livre), null);
  assertEquals(videoOcupado({ status: 'done', artifacts: { linkedin: { status: 'error' }, instagram: { status: 'published' } } }, livre), null);
  // rede desconhecida ou estado torto não quebra nem bloqueia
  assertEquals(videoOcupado({ status: 'done', artifacts: { youtube: { status: 'scheduled' } } }, livre), null);
  assertEquals(videoOcupado({ status: 'done', artifacts: { linkedin: null, tiktok: 'scheduled', instagram: { status: 3 } } }, livre), null);
  assertEquals(videoOcupado({ status: 'done', artifacts: null }, livre), null);
  // toda rede de DIRECTOR_PLATFORMS entra sozinha
  for (const rede of DIRECTOR_PLATFORMS) {
    assertEquals(videoOcupado({ status: 'done', artifacts: { [rede]: { status: 'scheduled' } } }, livre), espere);
  }
});

Deno.test('pasta sem id não entra', () => {
  assertEquals(pastasDoVideo('j1', ['e1']), ['director/j1/', 'edits/e1/']);
  assertEquals(pastasDoVideo('', ['']), []);
});

Deno.test('arquivo do Contexto só sai da pasta de quem criou o item', () => {
  const dono = '11111111-2222-3333-4444-555555555555';
  const outro = '99999999-2222-3333-4444-555555555555';
  assertEquals(caminhoDoContexto({ created_by: dono, file_path: `${dono}/171-nota.md` }), `${dono}/171-nota.md`);
  assertEquals(caminhoDoContexto({ created_by: dono, file_path: `${outro}/171-nota.md` }), null);
  assertEquals(caminhoDoContexto({ created_by: dono, file_path: `${dono}/../${outro}/a.md` }), null);
  assertEquals(caminhoDoContexto({ created_by: dono, file_path: `${dono}/sub/a.md` }), null);
  assertEquals(caminhoDoContexto({ created_by: dono, file_path: `${dono}/..` }), null);
  assertEquals(caminhoDoContexto({ created_by: dono, file_path: `${dono}/` }), null);
  assertEquals(caminhoDoContexto({ created_by: null, file_path: `${dono}/a.md` }), null);
  assertEquals(caminhoDoContexto({ created_by: dono, file_path: null }), null);
});
