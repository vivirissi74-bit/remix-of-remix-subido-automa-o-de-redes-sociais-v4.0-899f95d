import { assert, assertEquals } from 'jsr:@std/assert@1';

import {
  claudeEditando, conteudoDaPeca, conteudoParaVer, patchDaVersaoNova, patchParaUsar, slidesComMovimento,
  tituloDaVersao, versoesDaPeca,
} from '../../functions/_shared/versoes-da-peca.ts';

const AGORA = '2026-11-22T15:00:00.000Z';
let n = 0;
const id = () => `p${++n}`;

/** Simula o merge_piece_adapted_content (merge de topo). */
const merge = (a: Record<string, unknown>, p: Record<string, unknown>) => ({ ...a, ...p });

Deno.test('conteudoDaPeca tira as chaves de trabalho', () => {
  const c = conteudoDaPeca({ slides: [1], caption: 'x', edicoes: {}, slide_renders: [], inteiro_job: {}, versoes: [], claude_editando: {} });
  assertEquals(Object.keys(c).sort(), ['caption', 'slides']);
});

Deno.test('primeira edição do Claude: nasce a Original com a peça de antes', () => {
  const antes = { slides: ['a'], caption: 'antes', edicoes: { 0: [] } };
  const patch = patchDaVersaoNova(antes, { id: 'c1', o_que: 'Foto nova no slide 2' }, AGORA, id);
  assertEquals(patch.versao_em_uso, 'c1');
  assertEquals(patch.versoes.map((v) => v.tipo), ['original', 'claude']);
  assertEquals(patch.versoes[0].conteudo, { slides: ['a'], caption: 'antes' });
  assertEquals(patch.versoes[1].conteudo, null);
});

Deno.test('usar a Original e voltar: a edição do Claude fica guardada e a Original não muda', () => {
  let peca: Record<string, unknown> = { slides: ['a'], caption: 'antes' };
  peca = merge({ ...peca, slides: ['b'], caption: 'depois' }, patchDaVersaoNova(peca, { id: 'c1', o_que: 'x' }, AGORA, id));
  const usar = patchParaUsar(peca, 'original', AGORA, id)!;
  peca = merge(peca, usar);
  assertEquals(peca.slides, ['a']);
  assertEquals(peca.caption, 'antes');
  assertEquals(peca.versao_em_uso, 'original');
  const { lista } = versoesDaPeca(peca);
  assertEquals(lista.find((v) => v.id === 'c1')!.conteudo, { slides: ['b'], caption: 'depois' });
  assertEquals(lista.find((v) => v.id === 'original')!.conteudo, { slides: ['a'], caption: 'antes' });
  // voltar à c1
  peca = merge(peca, patchParaUsar(peca, 'c1', AGORA, id)!);
  assertEquals(peca.slides, ['b']);
  assertEquals(versoesDaPeca(peca).lista.length, 2, 'sem mudança na Original, não nasce versão extra');
});

Deno.test('chave que a versão escolhida não tem sai, e desfazer e artes recomeçam', () => {
  let peca: Record<string, unknown> = { slides: ['a'] };
  peca = merge({ ...peca, movimento: { slides: [{ index: 0, path: 'p/m.mp4' }] }, slide_renders: [{}] },
    patchDaVersaoNova(peca, { id: 'c1', o_que: 'x', movimento: true }, AGORA, id));
  const usar = patchParaUsar(peca, 'original', AGORA, id)!;
  assertEquals(usar.movimento, null);
  assertEquals(usar.slide_renders, null);
  assertEquals(usar.edicoes, null);
});

Deno.test('Original em uso mudada pela tela: nasce "Com as suas mudanças" antes da edição nova', () => {
  let peca: Record<string, unknown> = { slides: ['a'] };
  peca = merge({ ...peca, slides: ['b'] }, patchDaVersaoNova(peca, { id: 'c1', o_que: 'x' }, AGORA, id));
  peca = merge(peca, patchParaUsar(peca, 'original', AGORA, id)!);
  peca = { ...peca, slides: ['a2'] }; // a pessoa mudou um slide pelo campo
  const patch = patchDaVersaoNova(peca, { id: 'c2', o_que: 'y' }, AGORA, id);
  assertEquals(patch.versoes.map((v) => v.tipo), ['original', 'claude', 'pessoa', 'claude']);
  assertEquals(patch.versoes[2].conteudo, { slides: ['a2'] });
  assertEquals(patch.versoes[0].conteudo, { slides: ['a'] });
});

Deno.test('versão em uso não se usa de novo; id desconhecido é nada a fazer', () => {
  const peca = merge({ slides: ['b'] }, patchDaVersaoNova({ slides: ['a'] }, { id: 'c1', o_que: 'x' }, AGORA, id));
  assertEquals(patchParaUsar(peca, 'c1', AGORA, id), null);
  assertEquals(patchParaUsar(peca, 'nao-existe', AGORA, id), null);
});

Deno.test('a lista guarda a Original e as mais novas', () => {
  let peca: Record<string, unknown> = { slides: [0] };
  for (let i = 1; i <= 14; i++) {
    peca = merge({ ...peca, slides: [i] }, patchDaVersaoNova(peca, { id: `c${i}`, o_que: 'x' }, AGORA, id));
  }
  const { lista, emUso } = versoesDaPeca(peca);
  assertEquals(lista.length, 10);
  assertEquals(lista[0].id, 'original');
  assertEquals(lista[lista.length - 1].id, 'c14');
  assertEquals(emUso, 'c14');
});

Deno.test('conteudoParaVer mostra a cópia da versão; a em uso é a peça', () => {
  let peca: Record<string, unknown> = { slides: ['a'] };
  peca = merge({ ...peca, slides: ['b'] }, patchDaVersaoNova(peca, { id: 'c1', o_que: 'x' }, AGORA, id));
  assertEquals(conteudoParaVer(peca, 'original').slides, ['a']);
  assertEquals(conteudoParaVer(peca, 'c1').slides, ['b']);
  assertEquals(conteudoParaVer(peca, null).slides, ['b']);
});

Deno.test('títulos, movimento e Claude editando', () => {
  assertEquals(tituloDaVersao({ tipo: 'original' }), 'Original');
  assertEquals(tituloDaVersao({ tipo: 'claude', movimento: true }), 'Com movimento');
  assertEquals(tituloDaVersao({ tipo: 'claude' }), 'Editada pelo seu Claude');
  assertEquals(slidesComMovimento({ movimento: { slides: [{ index: 2, path: 'b' }, { index: 0, path: 'a' }, { index: -1, path: 'x' }] } }),
    [{ index: 0, path: 'a' }, { index: 2, path: 'b' }]);
  const agora = Date.parse(AGORA);
  assert(claudeEditando({ claude_editando: { desde: '2026-11-22T14:30:00.000Z' } }, agora));
  assertEquals(claudeEditando({ claude_editando: { desde: '2026-11-22T13:30:00.000Z' } }, agora), null);
  assertEquals(claudeEditando({}, agora), null);
});

Deno.test('lista cheia: usar a versão mais antiga não a apaga (a em uso sempre fica)', () => {
  let peca: Record<string, unknown> = { slides: [0] };
  for (let i = 1; i <= 9; i++) {
    peca = merge({ ...peca, slides: [i] }, patchDaVersaoNova(peca, { id: `c${i}`, o_que: 'x' }, AGORA, id));
  }
  peca = merge(peca, patchParaUsar(peca, 'original', AGORA, id)!);
  peca = { ...peca, slides: ['mudou na tela'] };
  peca = merge(peca, patchParaUsar(peca, 'c1', AGORA, id)!);
  const { lista, emUso } = versoesDaPeca(peca);
  assertEquals(emUso, 'c1');
  assert(lista.some((v) => v.id === 'c1'));
  assertEquals(lista.length, 10);
  assertEquals(peca.slides, [1]);
});

// 2ª revisão (R4): o Desfazer do "Confirmei os dados" guarda a base de antes numa chave
// de trabalho; ela não entra na cópia das versões nem volta com "Usar a versão N"
Deno.test('dados_confirmados é chave de trabalho', () => {
  assertEquals(conteudoDaPeca({ caption: 'c', dados_confirmados: { versao: 'v' } }), { caption: 'c' });
});
