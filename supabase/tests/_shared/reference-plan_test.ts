import { assert, assertEquals } from 'jsr:@std/assert@1';
import { normalizePlan, normalizeSlide, PLAN_SCHEMA, REVIEW_SCHEMA, slideInstructions } from '../../functions/_shared/reference-plan.ts';

// Capa de 15/11/2026: título gigante e uma mulher recortada (sem fundo) pousada por cima
// dele. A leitura devolveu a foto como foto comum de largura inteira, e a foto nova saiu
// num retângulo cobrindo o título. Agora a leitura marca os dois campos.

const bloco = (extra: Record<string, unknown>) => ({
  papel: 'manchete',
  x: 6,
  y: 8,
  l: 88,
  a: 30,
  texto_lido: 'Título gigante da capa',
  conteudo: 'assunto',
  funcao: 'título da capa',
  tamanho: 14,
  peso: 900,
  alinhamento: 'centro',
  cor: '#ffffff',
  caixa_alta: true,
  fundo: '',
  raio: 0,
  estilo: '',
  espacamento: 0,
  foco_x: -1,
  foco_y: -1,
  degrade: 'nenhum',
  recortada: false,
  na_frente_do_texto: false,
  destaque: '',
  negrito_parcial: false,
  marcador: '',
  itens: 0,
  ...extra,
});

const foto = (extra: Record<string, unknown> = {}) =>
  bloco({
    papel: 'foto',
    x: 25,
    y: 22,
    l: 50,
    a: 78,
    texto_lido: '',
    conteudo: 'assunto',
    funcao: '',
    estilo: 'Plano médio frontal, luz de estúdio suave',
    foco_x: 50,
    foco_y: 40,
    ...extra,
  });

const camposDoBloco = (schema: unknown) => schema as { required: string[]; properties: Record<string, { type?: string }> };

Deno.test('esquema: recortada e na_frente_do_texto em properties e em required, como booleanos', () => {
  const daPlanta = camposDoBloco(PLAN_SCHEMA.properties.slides.items.properties.blocos.items);
  const daRevisao = camposDoBloco(REVIEW_SCHEMA.properties.slide.properties.blocos.items);
  for (const schema of [daPlanta, daRevisao]) {
    for (const campo of ['recortada', 'na_frente_do_texto']) {
      assert(schema.required.includes(campo), `${campo} em required`);
      assertEquals(schema.properties[campo]?.type, 'boolean');
    }
    // o provedor exige todo campo de properties em required
    assertEquals([...schema.required].sort(), Object.keys(schema.properties).sort());
  }
});

Deno.test('instruções: a regra 5 e a medida citam os dois campos, com certo e errado', () => {
  const texto = slideInstructions(0, 3);
  assert(texto.includes('recortada = true e a caixa é o retângulo que envolve SÓ a figura, não a largura inteira do slide'));
  assert(texto.includes('na_frente_do_texto = true'));
  assert(texto.includes('  - recortada (só foto): true quando a figura (pessoa, animal, objeto, ilustração) aparece SEM fundo próprio'));
  assert(texto.includes('  - na_frente_do_texto (só foto): true quando a figura passa NA FRENTE de um texto e esconde parte das letras'));
  assert(texto.includes('Errado: a mesma mulher como foto de 0,40,100,60 com recortada false'));
  assert(texto.includes('Errado: true só porque um texto está escrito sobre a foto.'));
});

Deno.test('normalização: os campos ficam só em foto e só quando vêm true', () => {
  const slide = normalizeSlide(
    {
      papel: 'capa',
      fundo: '#1a1a1a',
      blocos: [
        // a IA errou e marcou true no título: texto nunca guarda os campos
        bloco({ recortada: true, na_frente_do_texto: true }),
        foto({ recortada: true, na_frente_do_texto: true }),
      ],
    },
    0,
    1,
    [],
  );
  const titulo = slide.blocos.find((b) => b.papel === 'manchete')!;
  const figura = slide.blocos.find((b) => b.papel === 'foto')!;
  assertEquals(titulo.recortada, undefined);
  assertEquals(titulo.na_frente_do_texto, undefined);
  assertEquals(figura.recortada, true);
  assertEquals(figura.na_frente_do_texto, true);

  // false (foto comum) não grava nada; só um dos dois grava só ele
  const comum = normalizeSlide({ papel: 'capa', fundo: '#1a1a1a', blocos: [bloco({}), foto()] }, 0, 1, []);
  const fotoComum = comum.blocos.find((b) => b.papel === 'foto')!;
  assert(!('recortada' in fotoComum));
  assert(!('na_frente_do_texto' in fotoComum));
  const soRecorte = normalizeSlide({ papel: 'capa', fundo: '#1a1a1a', blocos: [bloco({}), foto({ recortada: true })] }, 0, 1, []);
  const fotoRecortada = soRecorte.blocos.find((b) => b.papel === 'foto')!;
  assertEquals(fotoRecortada.recortada, true);
  assert(!('na_frente_do_texto' in fotoRecortada));
  // valor que não é o booleano true (texto "true", 1) não conta
  const textoTrue = normalizeSlide({ papel: 'capa', fundo: '#1a1a1a', blocos: [bloco({}), foto({ recortada: 'true', na_frente_do_texto: 1 })] }, 0, 1, []);
  const fotoTextoTrue = textoTrue.blocos.find((b) => b.papel === 'foto')!;
  assert(!('recortada' in fotoTextoTrue));
  assert(!('na_frente_do_texto' in fotoTextoTrue));
});

Deno.test('normalização: planta guardada mantém os campos; planta antiga sem eles continua valendo', () => {
  const guardada = normalizePlan(
    {
      slides: [
        {
          papel: 'capa',
          fundo: '#1a1a1a',
          blocos: [
            { id: 'b1', papel: 'manchete', x: 6, y: 8, l: 88, a: 30, tamanho: 14, peso: 900, cor: '#ffffff', max_caracteres: 30, letras: 22 },
            { id: 'b2', papel: 'foto', x: 25, y: 22, l: 50, a: 78, estilo: 'Plano médio frontal', recortada: true, na_frente_do_texto: true },
          ],
        },
      ],
    },
    1,
    { origem: 'guardada' },
  );
  const fotoGuardada = guardada.visual.slides[0].blocos.find((b) => b.papel === 'foto')!;
  assertEquals(fotoGuardada.recortada, true);
  assertEquals(fotoGuardada.na_frente_do_texto, true);

  // planta de antes de 15/11/2026: sem os campos, a foto continua igual e nada é descartado
  const problemas: string[] = [];
  const antiga = normalizeSlide(
    {
      papel: 'capa',
      fundo: '#1a1a1a',
      blocos: [
        { papel: 'manchete', x: 6, y: 8, l: 88, a: 30, texto_lido: 'Título gigante da capa', tamanho: 14, peso: 900, cor: '#ffffff' },
        { papel: 'foto', x: 25, y: 22, l: 50, a: 78, estilo: 'Plano médio frontal', foco_x: 50, foco_y: 40 },
      ],
    },
    0,
    1,
    problemas,
  );
  const fotoAntiga = antiga.blocos.find((b) => b.papel === 'foto')!;
  assertEquals(antiga.blocos.length, 2);
  assertEquals(problemas, []);
  assert(!('recortada' in fotoAntiga));
  assert(!('na_frente_do_texto' in fotoAntiga));
  assertEquals(fotoAntiga.estilo, 'Plano médio frontal');
});
