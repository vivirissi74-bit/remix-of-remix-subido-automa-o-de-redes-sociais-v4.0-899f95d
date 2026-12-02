// Devolver acentos a um texto que a IA escreveu sem acentuação. Puro (testado em
// acentos_test.ts).
//
// Visto em 12/11/2026 (job f532a5d9, Gemini 2.5 Flash): o carrossel de modelo saiu
// inteiro sem acentos ("GUIA PRATICO", "contencao pelo pescoco") mesmo com o
// conteúdo aprovado acentuado; a nova tentativa veio igual e o defeito leve
// passou. Pedir de novo à IA não garante; aqui a palavra volta com o acento que
// ela tem no próprio conteúdo da peça, ou numa lista curta de palavras comuns.

const SEM_MARCA = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '');
const TEM_ACENTO = /[^\x00-\x7f]/;

/** Palavras que existem com e sem acento (esta/está, e/é, a/à): nunca trocadas. */
const AMBIGUAS = new Set([
  'esta', 'estas', 'e', 'a', 'as', 'o', 'os', 'para', 'pelo', 'pela', 'pode', 'por', 'secretaria', 'sabia',
  'sera', 'da', 'de', 'que', 'tem', 'nos', 'porque', 'pais', 'contem', 'bebe', 'ai', 'la', 'no', 'mas', 'se',
  'so', 'ate', 'pre', 'pos', 'ha', 'mae', 'avo', 'baba', 'sabia', 'secretarias', 'esse',
]);

/** Palavras em -cão (sem cedilha) que a regra do sufixo trocaria por -ção. */
const EM_CAO = /^(balc|furac|vulc|macac|falc|cabe(c|ç)|trapal|carac)(ao|oes)$/;

/** Palavras comuns que, sem acento, quase sempre estão erradas no português do Brasil. */
const COMUNS = [
  'não', 'você', 'vocês', 'também', 'então', 'após', 'são', 'estão', 'já', 'além', 'porém',
  'saúde', 'cão', 'cães', 'mês', 'três', 'fácil', 'fáceis', 'difícil', 'possível', 'útil', 'índice',
  'próprio', 'própria', 'próximo', 'próxima', 'último', 'última', 'único', 'única', 'rápido',
  'rápida', 'higiênico', 'higiênica', 'veterinário', 'veterinária', 'água', 'família', 'horário',
  'horários', 'serviço', 'serviços', 'sábado', 'segurança', 'conteúdo', 'você', 'negócio', 'negócios',
];

/** Vocabulário acentuado: chave sem acento e minúscula → forma com acento. */
export function vocabularioAcentuado(textos: string[]): Map<string, string> {
  const vocab = new Map<string, string>();
  for (const palavra of COMUNS) vocab.set(SEM_MARCA(palavra), palavra);
  for (const texto of textos) {
    for (const palavra of texto.match(/\p{L}+/gu) ?? []) {
      if (!TEM_ACENTO.test(palavra)) continue;
      const chave = SEM_MARCA(palavra).toLowerCase();
      // palavra curta acentuada (dá, dê, têm, quê, nós) é quase sempre outra palavra sem o acento
      if (chave.length >= 4 && !AMBIGUAS.has(chave)) vocab.set(chave, palavra.toLowerCase());
    }
  }
  return vocab;
}

/** Mesma caixa da palavra original: TUDO MAIÚSCULO, Inicial ou minúscula. */
function mesmaCaixa(modelo: string, palavra: string): string {
  if (modelo.length > 1 && modelo === modelo.toUpperCase()) return palavra.toUpperCase();
  if (modelo[0] === modelo[0].toUpperCase()) return palavra[0].toUpperCase() + palavra.slice(1);
  return palavra;
}

/**
 * Devolve o acento às palavras sem acento que o vocabulário conhece, e às
 * terminadas em -cao/-coes (-ção/-ções, menos as de EM_CAO) e -sao/-soes. Palavra que já tem
 * acento ou ambígua fica como está. -são/-sões também (decisão, versões).
 */
export function devolverAcentos(texto: string, vocab: Map<string, string>): string {
  return texto.replace(/\p{L}+/gu, (palavra: string, onde: number) => {
    if (TEM_ACENTO.test(palavra)) return palavra;
    // @perfil, endereço e e-mail ficam como estão
    const antes = texto[onde - 1] ?? '';
    const depois = texto[onde + palavra.length] ?? '';
    if ('@/._-'.includes(antes) && antes !== '' || /[@/]/.test(depois) || (depois === '.' && /\p{L}/u.test(texto[onde + palavra.length + 1] ?? ''))) return palavra;
    // MaiúsculaNoMeio (marca): fica como está
    if (/\p{Ll}\p{Lu}/u.test(palavra)) return palavra;
    const chave = palavra.toLowerCase();
    if (AMBIGUAS.has(chave)) return palavra;
    const conhecida = vocab.get(chave);
    if (conhecida) return mesmaCaixa(palavra, conhecida);
    const sufixo = chave.match(/^(\p{L}{2,})(cao|coes|sao|soes)$/u);
    if (sufixo && !EM_CAO.test(chave)) {
      const fim = { cao: 'ção', coes: 'ções', sao: 'são', soes: 'sões' }[sufixo[2] as 'cao' | 'coes' | 'sao' | 'soes'];
      return mesmaCaixa(palavra, sufixo[1] + fim);
    }
    return palavra;
  });
}
