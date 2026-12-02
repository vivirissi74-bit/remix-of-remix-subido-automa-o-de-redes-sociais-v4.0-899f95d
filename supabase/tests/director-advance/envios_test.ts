// Testes puros de artifacts.envios: o que a pessoa viu é o que vai ao modelo.
//   bunx deno test --allow-read --allow-env supabase/tests/director-advance/envios_test.ts
import { assert, assertEquals, assertNotStrictEquals } from 'jsr:@std/assert@1';
import { FICHAS, fichaDe } from '../../functions/_shared/fichas-de-video.ts';
import { planoDeCena, promptDaCena, type EnvioDeCena } from '../../functions/_shared/prompt-de-cena.ts';
import {
  comTextoGravado, ENVIO_MAX_CHARS, envioGravado, envioValido, enviosAoFecharQuadros, enviosValidos, guardarEnvio,
} from '../../functions/director-advance/envios.ts';

function envio(shot: number, extra: Partial<EnvioDeCena> = {}): EnvioDeCena {
  return {
    shot,
    membros: [shot],
    modelo: 'kwaivgi/kling-v4.0',
    dur_s: 5,
    prompt: `Use @image_1 as the first frame. Scene ${shot}.\nNo background music. No subtitles.`,
    parametros: {},
    avisos: [],
    ...extra,
  };
}

const chave = (e: EnvioDeCena) => ({ shot: e.shot, membros: e.membros, modelo: e.modelo, dur_s: e.dur_s });
/** o que envioGravado devolve: só o texto */
const texto = (e: EnvioDeCena) => ({ prompt: e.prompt, ...(e.negativo !== undefined ? { negativo: e.negativo } : {}) });

Deno.test('envioValido: aceita o envio do adaptador e devolve uma cópia', () => {
  const e = envio(2, { negativo: 'subtitles, watermark', parametros: { enable_prompt_expansion: false }, avisos: ['a'] });
  const lido = envioValido(e);
  assertEquals(lido, e);
  assertNotStrictEquals(lido, e);
  assertNotStrictEquals(lido!.membros, e.membros);
  assertNotStrictEquals(lido!.parametros, e.parametros);
});

Deno.test('envioValido: parametros e avisos ausentes viram vazios; negativo ausente não aparece', () => {
  const { parametros: _p, avisos: _a, ...semOpcionais } = envio(1);
  const lido = envioValido(semOpcionais);
  assertEquals(lido?.parametros, {});
  assertEquals(lido?.avisos, []);
  assert(!('negativo' in lido!));
});

Deno.test('envioValido: recusa entrada malformada', () => {
  const ruins: unknown[] = [
    null, undefined, 'texto', 3, [], [envio(1)],
    { ...envio(1), shot: '1' },
    { ...envio(1), shot: 1.5 },
    { ...envio(1), membros: [] },
    { ...envio(1), membros: 'um' },
    { ...envio(1), membros: [2, 1] }, // a âncora é o primeiro membro
    { ...envio(1), membros: [1, 1] },
    { ...envio(1), membros: [1, '2'] },
    { ...envio(1), modelo: '' },
    { ...envio(1), modelo: '   ' },
    { ...envio(1), modelo: 7 },
    { ...envio(1), dur_s: 0 },
    { ...envio(1), dur_s: -5 },
    { ...envio(1), dur_s: Number.NaN },
    { ...envio(1), dur_s: '5' },
    { ...envio(1), prompt: '' },
    { ...envio(1), prompt: '   \n ' },
    { ...envio(1), prompt: 42 },
    { ...envio(1), prompt: 'x'.repeat(ENVIO_MAX_CHARS + 1) },
    { ...envio(1), negativo: '' },
    { ...envio(1), negativo: null },
    { ...envio(1), parametros: null },
    { ...envio(1), parametros: ['a'] },
    { ...envio(1), avisos: 'aviso' },
    { ...envio(1), avisos: ['ok', 3] },
  ];
  for (const ruim of ruins) assertEquals(envioValido(ruim), null, JSON.stringify(ruim)?.slice(0, 80));
  // no limite ainda vale
  assert(envioValido({ ...envio(1), prompt: 'x'.repeat(ENVIO_MAX_CHARS) }));
});

Deno.test('envioGravado: devolve só quando âncora, membros e modelo batem', () => {
  const grupo = envio(2, { membros: [2, 3], dur_s: 10 });
  const envios = [envio(1), grupo, envio(4)];
  assertEquals(envioGravado(envios, chave(grupo)), texto(grupo));
  assertEquals(envioGravado(envios, { shot: 2, membros: [2, 3], modelo: grupo.modelo }), texto(grupo));
  // modelo trocado
  assertEquals(envioGravado(envios, { ...chave(grupo), modelo: 'alibaba/wan-3' }), null);
  // unidade diferente (o grupo virou duas unidades, ou ganhou uma cena)
  assertEquals(envioGravado(envios, { ...chave(grupo), membros: [2] }), null);
  assertEquals(envioGravado(envios, { ...chave(grupo), membros: [2, 3, 4] }), null);
  assertEquals(envioGravado(envios, { ...chave(grupo), membros: [3, 2] }), null);
  // âncora sem entrada
  assertEquals(envioGravado(envios, { shot: 5, membros: [5], modelo: grupo.modelo }), null);
  // duração diferente (o catálogo mudou o bloco do modelo)
  assertEquals(envioGravado(envios, { ...chave(grupo), dur_s: 5 }), null);
});

Deno.test('envioGravado: tolera envios ausente, não-array e entradas malformadas', () => {
  const k = chave(envio(1));
  for (const nada of [undefined, null, {}, 'envios', 3, [], [null], [{ shot: 1 }]]) {
    assertEquals(envioGravado(nada, k), null);
  }
  // a entrada malformada da cena é ignorada; a válida de outra cena não responde por ela
  assertEquals(envioGravado([{ ...envio(1), prompt: '' }, envio(2)], k), null);
  assertEquals(envioGravado([{ ...envio(1), prompt: '' }, envio(1)], k), texto(envio(1)));
});

Deno.test('guardarEnvio: substitui a entrada da mesma âncora, em ordem de cena, sem duplicar', () => {
  const lista = [envio(3), envio(1)];
  const refeito = envio(3, { prompt: 'Scene 3, redone.\nNo subtitles.' });
  const nova = guardarEnvio(lista, refeito);
  assertEquals(nova.map((e) => e.shot), [1, 3]);
  assertEquals(nova[1].prompt, refeito.prompt);
  // entrada nova entra no lugar dela
  assertEquals(guardarEnvio(nova, envio(2)).map((e) => e.shot), [1, 2, 3]);
  // a lista de entrada não muda
  assertEquals(lista.map((e) => e.shot), [3, 1]);
  // duas vezes o mesmo: uma entrada só
  assertEquals(guardarEnvio(guardarEnvio([], envio(1)), envio(1)).length, 1);
});

Deno.test('guardarEnvio: tira a entrada antiga que cobre uma cena do envio novo', () => {
  const nova = guardarEnvio([envio(1), envio(2), envio(3)], envio(2, { membros: [2, 3], dur_s: 10 }));
  assertEquals(nova.map((e) => [e.shot, e.membros]), [[1, [1]], [2, [2, 3]]]);
});

Deno.test('guardarEnvio: tolera lista ausente ou malformada e duplicada', () => {
  for (const nada of [undefined, null, 'x', {}, [null, 3, { shot: 9 }]]) {
    assertEquals(guardarEnvio(nada, envio(1)), [envio(1)]);
  }
  // duplicada no banco: fica a última da âncora
  const dupla = [envio(1, { prompt: 'antigo' }), envio(1, { prompt: 'novo' })];
  assertEquals(enviosValidos(dupla).map((e) => e.prompt), ['novo']);
});

Deno.test('guardarEnvio: nunca lança; envio fora do formato só tira a entrada antiga da cena', () => {
  const ruim = { ...envio(2), prompt: '' };
  assertEquals(guardarEnvio([envio(1), envio(2)], ruim).map((e) => e.shot), [1]);
  assertEquals(guardarEnvio(undefined, null as unknown as EnvioDeCena), []);
});

Deno.test('todo envio do adaptador passa na validação e volta igual do banco', () => {
  const shots = [
    { idx: 1, role: 'hook', speech: 'Bom dia!', with_character: true, keyframe_prompt: 'A woman in a bakery.', motion_prompt: 'She smiles and waves.' },
    { idx: 2, role: 'broll', speech: 'Pão quente toda manhã.', with_character: false, keyframe_prompt: 'Fresh bread on a counter.', motion_prompt: 'Slow push in.' },
    { idx: 3, role: 'cta', speech: 'Venha provar.', with_character: true, keyframe_prompt: 'The woman at the door.', motion_prompt: 'She opens the door.' },
  ];
  for (const ficha of FICHAS) {
    for (const modelo of ficha.ids) {
      for (const membros of [[shots[0]], [shots[1], shots[2]]]) {
        const planos = membros.map((s) => planoDeCena(s, 4));
        const e = promptDaCena(fichaDe(modelo), planos, {
          dur_s: 4 * membros.length, comImagemInicial: true, referencias: 0,
          elenco: 'a baker in a white apron', look: 'Warm morning light.', calado: true, modelo,
        });
        const doBanco = JSON.parse(JSON.stringify(e));
        assertEquals(envioValido(doBanco), e, `${modelo} · ${membros.length} plano(s)`);
        assertEquals(envioGravado([doBanco], chave(e)), texto(e));
      }
    }
  }
});

Deno.test('envioGravado devolve só o texto: prompt e negativo, nunca os parâmetros do banco', () => {
  const doBanco = envio(1, { negativo: 'subtitles', parametros: { enable_prompt_expansion: true, seed: 1 } });
  const t = envioGravado([doBanco], chave(doBanco));
  assertEquals(t, { prompt: doBanco.prompt, negativo: 'subtitles' });
  assert(!('parametros' in t!));
  // sem negativo gravado, a chave não aparece
  assertEquals(envioGravado([envio(1)], chave(envio(1))), { prompt: envio(1).prompt });
});

Deno.test('comTextoGravado: texto do banco, parâmetros e o resto do cálculo do servidor', () => {
  const calculado = envio(2, { prompt: 'calculado', negativo: 'watermark', parametros: { da_ficha: 1 }, avisos: ['x'] });
  const banco = envio(2, { prompt: 'o que a pessoa leu', negativo: 'subtitles', parametros: { do_banco: 2 } });
  const vai = comTextoGravado(calculado, envioGravado([banco], chave(banco)));
  assertEquals(vai.prompt, 'o que a pessoa leu');
  assertEquals(vai.negativo, 'subtitles');
  assertEquals(vai.parametros, { da_ficha: 1 });
  assertEquals([vai.shot, vai.membros, vai.modelo, vai.dur_s], [2, [2], calculado.modelo, 5]);
  // gravado sem negativo: não vai o negativo do cálculo (vai o que a pessoa viu)
  const semNegativo = comTextoGravado(calculado, { prompt: 'lido' });
  assert(!('negativo' in semNegativo));
  // sem texto gravado: o calculado, igual
  assertEquals(comTextoGravado(calculado, null), calculado);
});

Deno.test('enviosAoFecharQuadros: unidade com clipe guarda a entrada que tinha', () => {
  const antigos = [envio(1, { prompt: 'clipe 1 já feito' }), envio(2, { prompt: 'antigo 2' })];
  const novos = [
    envio(1, { prompt: 'recalculado 1', modelo: 'alibaba/wan-3' }),
    envio(2, { prompt: 'novo 2', modelo: 'alibaba/wan-3' }),
    envio(3, { prompt: 'novo 3', modelo: 'alibaba/wan-3' }),
  ];
  const lista = enviosAoFecharQuadros(antigos, novos, new Set([1]));
  assertEquals(lista.map((e) => [e.shot, e.prompt]), [[1, 'clipe 1 já feito'], [2, 'novo 2'], [3, 'novo 3']]);
  assertEquals(lista[0].modelo, 'kwaivgi/kling-v4.0');
});

Deno.test('enviosAoFecharQuadros: clipe sem entrada gravada fica sem texto; sem clipe, tudo novo', () => {
  const novos = [envio(1, { prompt: 'novo 1' }), envio(2, { prompt: 'novo 2' })];
  assertEquals(enviosAoFecharQuadros(undefined, novos, new Set([1])).map((e) => e.shot), [2]);
  assertEquals(enviosAoFecharQuadros('lixo', novos, new Set()).map((e) => e.prompt), ['novo 1', 'novo 2']);
  // primeira vez: só o calculado
  assertEquals(enviosAoFecharQuadros(undefined, novos, new Set()), novos);
  // o texto do clipe que existe vence uma unidade nova que cobre a mesma cena
  const grupoNovo = envio(1, { membros: [1, 2], dur_s: 10, prompt: 'grupo novo' });
  const lista = enviosAoFecharQuadros([envio(2, { prompt: 'clipe 2' })], [grupoNovo], new Set([2]));
  assertEquals(lista.map((e) => e.prompt), ['clipe 2']);
});
