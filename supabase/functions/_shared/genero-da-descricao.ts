// Gênero dito na descrição do apresentador ("mulher de 30 anos…"), para a voz
// padrão combinar com quem aparece. Puro (testado em genero-da-descricao_test.ts).
// Sem palavra clara, null: quem chama mantém a escolha de antes.

const FEMININO = /\b(mulher|mulheres|moça|moca|senhora|garota|menina|jovem\s+mulher|feminin[oa]|ela|dela|loira|morena|ruiva|apresentadora|executiva|médica|medica|veterinária|veterinaria|professora|dona)\b/i;
const MASCULINO = /\b(homem|homens|rapaz|senhor|garoto|menino|masculin[oa]|ele|dele|loiro|moreno|ruivo|apresentador|executivo|médico|medico|veterinário|veterinario|professor|barbudo|barba)\b/i;

export function generoDaDescricao(texto: string | null | undefined): 'female' | 'male' | null {
  const t = (texto ?? '').toLowerCase();
  const f = FEMININO.test(t);
  const m = MASCULINO.test(t);
  if (f === m) return null;
  return f ? 'female' : 'male';
}
