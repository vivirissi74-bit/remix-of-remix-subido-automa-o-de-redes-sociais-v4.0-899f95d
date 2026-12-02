import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { capacidades, GUIA_DO_CONECTOR, SO_NA_TELA, type EstadoDaInstancia } from '../../functions/_shared/mcp-guia.ts';

const tudo: EstadoDaInstancia = {
  conexoes: { heygen: true, higgsfield: true, replicate: true, elevenlabs: true },
  canais: ['instagram_post'], avatares: 1, vozes: 1,
};
const achar = (estado: EstadoDaInstancia, id: string) => capacidades(estado).find((c) => c.id === id)!;

Deno.test('com tudo conectado, tudo disponível', () => {
  for (const c of capacidades(tudo)) assertEquals([c.id, c.falta], [c.id, []]);
});

Deno.test('diz o que falta, sem marcar disponível', () => {
  const semHeygen = { ...tudo, conexoes: { ...tudo.conexoes, heygen: false } };
  assertEquals(achar(semHeygen, 'video_avatar').disponivel, false);
  assertStringIncludes(achar(semHeygen, 'video_avatar').falta[0], 'HeyGen');
  assertEquals(achar(semHeygen, 'video_foto').disponivel, true);
  assertEquals(achar({ ...tudo, avatares: 0 }, 'video_foto').disponivel, false);
  // F3: sem canal ligado o conteúdo continua disponível (todo formato pode ser criado)
  assertEquals(achar({ ...tudo, canais: [] }, 'conteudo').disponivel, true);
});

Deno.test('o guia manda perguntar, mostrar custo e não publicar', () => {
  for (const trecho of ['uma coisa de cada vez', 'aceite', 'custo', 'publicar', 'rascunho']) {
    assertStringIncludes(GUIA_DO_CONECTOR, trecho);
  }
  assert(GUIA_DO_CONECTOR.length < 2000);
});

Deno.test('toda ferramenta citada existe no conector', async () => {
  const codigo = await Deno.readTextFile(new URL('../../functions/mcp-server/index.ts', import.meta.url)) +
    await Deno.readTextFile(new URL('../../functions/mcp-server/pecas-claude.ts', import.meta.url));
  for (const c of capacidades({ ...tudo })) {
    for (const f of c.ferramentas) assertStringIncludes(codigo, `name: '${f}'`);
  }
});

Deno.test('editar vídeo não depende de conexão: o Claude da pessoa edita no computador dela', () => {
  const nada: EstadoDaInstancia = {
    conexoes: { heygen: false, higgsfield: false, replicate: false, elevenlabs: false },
    canais: [], avatares: 0, vozes: 0,
  };
  assertEquals(achar(nada, 'video_editar').disponivel, true);
  assert(achar(nada, 'video_editar').ferramentas.includes('video_render'));
  assertStringIncludes(GUIA_DO_CONECTOR, 'computador da pessoa');
});

Deno.test('o conector não oferece Reel: vídeo é com video_criar', () => {
  const textos = [GUIA_DO_CONECTOR, ...SO_NA_TELA, ...capacidades(tudo).map((c) => c.o_que_faz)];
  for (const texto of textos) assert(!/reel/i.test(texto), texto);
});
