// Regressões do Criar achadas em 12/11/2026 (job do Claude por chave de API que
// falhou com "JSON inválido" e reprovações em série do juiz).
import { assert, assertEquals, assertStringIncludes, assertThrows } from 'jsr:@std/assert@1';
import { respostaCortada, schemaParaAnthropic } from '../../functions/_shared/llm.ts';
import { coerceCoreContent, ForaDoFormatoError } from '../../functions/_shared/saga.ts';
import { vereditoFinal } from '../../functions/_shared/judge.ts';
import { CORE_CONTENT_SCHEMA, serializeDiagnosis } from '../../functions/_shared/prompts/generator.ts';
import { JUDGE_SCHEMA } from '../../functions/_shared/prompts/judge.ts';
import { CLASSIFICATION_SCHEMA } from '../../functions/_shared/prompts/router.ts';

// O que o formato estruturado da Anthropic recusa com 400.
const RECUSADAS = [
  'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf',
  'minLength', 'maxLength', 'pattern', 'maxItems', 'uniqueItems', 'minProperties', 'maxProperties',
];

function palavrasRecusadas(no: unknown, caminho = '$'): string[] {
  if (Array.isArray(no)) return no.flatMap((v, i) => palavrasRecusadas(v, `${caminho}[${i}]`));
  if (!no || typeof no !== 'object') return [];
  const achados: string[] = [];
  for (const [chave, valor] of Object.entries(no as Record<string, unknown>)) {
    if (RECUSADAS.includes(chave)) achados.push(`${caminho}.${chave}`);
    if (chave === 'minItems' && typeof valor === 'number' && valor > 1) achados.push(`${caminho}.minItems=${valor}`);
    if (chave === 'type' && Array.isArray(valor)) achados.push(`${caminho}.type[]`);
    achados.push(...palavrasRecusadas(valor, `${caminho}.${chave}`));
  }
  return achados;
}

Deno.test('schemas do Criar chegam ao Claude sem palavra que ele recusa', () => {
  for (const [nome, schema] of [
    ['gerador', CORE_CONTENT_SCHEMA],
    ['juiz', JUDGE_SCHEMA],
    ['roteador', CLASSIFICATION_SCHEMA],
  ] as const) {
    assert(palavrasRecusadas(schema).length > 0 || nome === 'roteador', `${nome}: o teste devia ver o problema no original`);
    assertEquals(palavrasRecusadas(schemaParaAnthropic(schema)), [], nome);
  }
});

Deno.test('schemaParaAnthropic: tira limites, mantém minItems 0/1, troca type[] por anyOf, não muda o original', () => {
  const original = {
    type: 'object',
    additionalProperties: false,
    required: ['a', 'b', 'c'],
    properties: {
      a: { type: 'array', minItems: 8, maxItems: 8, items: { type: 'string', minLength: 2 } },
      b: { type: 'array', minItems: 1, items: { type: 'number', minimum: 0, maximum: 10 } },
      c: { type: ['string', 'null'], description: 'uuid' },
      minimum: { type: 'string', description: 'propriedade chamada minimum continua' },
    },
  };
  const copia = JSON.parse(JSON.stringify(original));
  assertEquals(schemaParaAnthropic(original), {
    type: 'object',
    additionalProperties: false,
    required: ['a', 'b', 'c'],
    properties: {
      a: { type: 'array', items: { type: 'string' } },
      b: { type: 'array', minItems: 1, items: { type: 'number' } },
      c: { description: 'uuid', anyOf: [{ type: 'string' }, { type: 'null' }] },
      minimum: { type: 'string', description: 'propriedade chamada minimum continua' },
    },
  });
  assertEquals(original, copia);
});

Deno.test('respostaCortada: limite de tokens do Claude e da OpenAI', () => {
  assert(respostaCortada('max_tokens'));
  assert(respostaCortada('length'));
  assert(!respostaCortada('end_turn'));
  assert(!respostaCortada('stop'));
  assert(!respostaCortada(null));
  assert(!respostaCortada(undefined));
});

function peca(blocos: Array<{ layer: unknown; content?: string }>) {
  return {
    idea: 'ideia',
    hook: { visual: 'v', written: 'w' },
    funnel_blocks: blocos.map((b) => ({ layer: b.layer, name: `camada ${b.layer}`, content: b.content ?? 'texto' })),
    proof: { claim: 'prova', context_item_id: null },
    verify_flags: [],
    cta: 'cta',
    image_brief: null,
  };
}
const oito = [1, 2, 3, 4, 5, 6, 7, 8].map((layer) => ({ layer }));

Deno.test('coerceCoreContent: aceita as 8 camadas, uma de cada, em qualquer ordem', () => {
  const core = coerceCoreContent(peca([...oito].reverse()));
  assertEquals(core.funnel_blocks.length, 8);
});

Deno.test('coerceCoreContent: camada faltando, repetida, a mais, como texto ou vazia é fora do formato', () => {
  const casos = [
    oito.slice(0, 7),
    [...oito, { layer: 8 }],
    [...oito.slice(0, 7), { layer: 7 }],
    [...oito.slice(0, 7), { layer: '8' }],
    [...oito.slice(0, 7), { layer: 8, content: '   ' }],
    [],
  ];
  for (const blocos of casos) {
    const err = assertThrows(() => coerceCoreContent(peca(blocos)), ForaDoFormatoError);
    assertEquals(err.message, 'A IA devolveu a peça fora do formato combinado. Tente de novo.');
  }
});

Deno.test('juiz: regra reprovada sem diagnóstico ainda diz à reescrita o que corrigir', () => {
  const v = vereditoFinal(
    {
      verdict: 'rewrite',
      score: 9,
      rules: [
        { rule: 'novidade', passed: true },
        { rule: 'aplicabilidade', passed: true },
        { rule: 'proprietario', passed: true },
        { rule: 'narrativa', passed: false, note: 'falta um caso concreto' },
      ],
      voice_pass: true,
      bridge_logical: false,
      diagnosis: [],
    },
    8,
  );
  assertEquals(v.verdict, 'rewrite');
  assert(v.diagnosis.some((d) => d.includes('narrativa') && d.includes('falta um caso concreto')));
  assert(v.diagnosis.some((d) => d.includes('gancho')));
});

Deno.test('juiz: peça aprovada não ganha diagnóstico', () => {
  const v = vereditoFinal(
    {
      verdict: 'approve',
      score: 9,
      rules: ['novidade', 'aplicabilidade', 'proprietario', 'narrativa'].map((rule) => ({ rule, passed: true })),
      voice_pass: true,
      bridge_logical: true,
      diagnosis: [],
    },
    8,
  );
  assertEquals(v.verdict, 'approve');
  assertEquals(v.diagnosis, []);
});

Deno.test('reescrita recebe a versão reprovada junto com o diagnóstico', () => {
  const texto = serializeDiagnosis({
    attempt: 1,
    previous_piece: 'GANCHO: 5 sinais\n1. um\n2. dois\n3. três\n4. quatro',
    failures: [{ class: 'judge', diagnosis: ['o gancho promete 5 e o corpo lista 4'] }],
  });
  assertStringIncludes(texto, 'VERSAO_REPROVADA');
  assertStringIncludes(texto, 'GANCHO: 5 sinais');
  assertStringIncludes(texto, 'o gancho promete 5 e o corpo lista 4');
  assert(!serializeDiagnosis({ attempt: 1, failures: [] }).includes('VERSAO_REPROVADA'));
});
