// ---------------------------------------------------------------------------
// "Aparece gente nesta cena?" (vídeo cena a cena). Com "sim" e fala narrada, o
// produto manda ao modelo de vídeo a linha de boca fechada; com "não", ela não
// vai, e uma pessoa escrita no texto pode mexer a boca sem voz. A tela PERGUNTA,
// sem travar: "O texto fala de «mulher». Ela aparece nesta cena?". Falso
// positivo vira pergunta chata em toda cena de produto, então a regra é
// conservadora: na dúvida, não conta.
//
// Conta (palavra inteira, sem diferenciar maiúsculas e acentos; lista fechada
// de formas, sem radical solto, em PALAVRAS_DE_PESSOA):
// - substantivos de pessoa (mulher, homem, pessoa, criança, casal, família,
//   cliente, personagem…), papéis de comercial (barista, chef, atendente,
//   apresentador, vendedor, atleta, ciclista…) e parentesco óbvio (mãe, pai,
//   filho, filha, avô, avó), com o plural;
// - rosto, sorriso, sorri, sorriem, sorrindo e lábios: é onde a boca aparece.
//
// Palavras com outro sentido comum só contam com um artigo logo antes (ou,
// quando o acento desfaz a dúvida, escritas com ele):
// - "modelo(s)" só com artigo feminino ("a modelo", "uma modelo"): "o modelo
//   novo da cafeteira" é produto;
// - "moça(s)": com "ç" ou artigo feminino ("café moca" é bebida);
// - "jovem/jovens": com artigo ou número antes ("vinho jovem", "público jovem");
// - "bebê(s)": com acento ou artigo antes ("a mulher bebe o café" é verbo).
//
// Não conta:
// - pronomes (ele, ela, eles, elas: "ela brilha" é a cafeteira), "mão"/"mãos"
//   (cena de produto com mãos é comum e não tem rosto falando), "boca" ("boca
//   da garrafa", "boca do fogão"), "olhos", "gente" ("a gente" é "nós"),
//   "público", "pessoal", "corredor" (é o do supermercado; "corredora" conta),
//   "pais" (sem acento é "país"; "pai" conta), animais, manequim, estátua, boneco;
// - trecho entre aspas ("…", “…”, «…», ‘…’ e '…' com espaço fora): é fala ou
//   texto escrito na cena ("a placa “Bem-vinda, Maria”");
// - negação logo antes: "sem pessoas", "sem nenhuma pessoa", "sem a presença
//   de pessoas", "sem mostrar o rosto", "nenhuma pessoa", "nem", "não há/tem/
//   aparece/mostra…", e a lista que continua a negação ("sem homens, mulheres
//   ou crianças"); depois: "pessoa nenhuma". "Sem ninguém" e "ninguém em cena"
//   não citam palavra da lista;
// - data comemorativa ("Dia das Mães", "Dia do Cliente", "Dia Internacional da
//   Mulher"), "família de…" ("a nova família de cafeteiras"), voz sem corpo
//   ("voz de uma mulher", "narração da apresentadora") e "em off" / "fora de
//   quadro" logo depois ("um homem em off", "uma mulher narra em off").
//
// Limites conhecidos:
// - nome próprio de pessoa ("Maria segura a xícara") não é visto: não há lista
//   de nomes; marca com nome de pessoa ("bombons Garoto") conta;
// - mãos, braços e silhueta sem rosto não contam (de propósito);
// - palavra ambígua sem artigo logo antes não conta ("Jovem de boné anda…" no
//   começo, "uma bela modelo");
// - negação fora das formas acima ("a cena não deve ter pessoas", "zero
//   pessoas") e negação separada por vírgula ("sem, porém, pessoas") contam;
// - papéis fora da lista (médico, professor, dentista…) não contam: a lista é
//   curta de propósito; inclua quando aparecer o caso.
// ---------------------------------------------------------------------------

/** Onde o texto cita gente: a palavra como a pessoa escreveu e a posição. */
export type PessoaCitada = { palavra: string; inicio: number };

// palavras:início (o teste lê este bloco e confere que não há repetidas)
const PALAVRAS = [
  // gente
  "mulher",
  "mulheres",
  "homem",
  "homens",
  "pessoa",
  "pessoas",
  "crianca",
  "criancas",
  "menino",
  "meninos",
  "menina",
  "meninas",
  "garoto",
  "garotos",
  "garota",
  "garotas",
  "bebe",
  "bebes",
  "jovem",
  "jovens",
  "rapaz",
  "rapazes",
  "moca",
  "mocas",
  "senhor",
  "senhores",
  "senhora",
  "senhoras",
  "idoso",
  "idosos",
  "idosa",
  "idosas",
  "casal",
  "familia",
  "familias",
  "cliente",
  "clientes",
  "personagem",
  "personagens",
  "modelo",
  "modelos",
  // papéis de comercial
  "barista",
  "baristas",
  "chef",
  "chefs",
  "cozinheiro",
  "cozinheiros",
  "cozinheira",
  "cozinheiras",
  "atendente",
  "atendentes",
  "apresentador",
  "apresentadores",
  "apresentadora",
  "apresentadoras",
  "vendedor",
  "vendedores",
  "vendedora",
  "vendedoras",
  "atleta",
  "atletas",
  "ciclista",
  "ciclistas",
  "corredora",
  "corredoras",
  // parentesco
  "mae",
  "maes",
  "pai",
  "filho",
  "filhos",
  "filha",
  "filhas",
  "avo",
  // onde a boca aparece
  "rosto",
  "rostos",
  "sorriso",
  "sorri",
  "sorriem",
  "sorrindo",
  "labios",
] as const;
// palavras:fim

/** As palavras que contam (minúsculas, sem acento), para teste e para a tela mostrar o motivo. */
export const PALAVRAS_DE_PESSOA: ReadonlySet<string> = new Set<string>(PALAVRAS);

const ARTIGOS_FEMININOS: ReadonlySet<string> = new Set([
  "a",
  "as",
  "uma",
  "umas",
  "da",
  "das",
  "na",
  "nas",
  "pela",
  "pelas",
  "essa",
  "essas",
  "esta",
  "estas",
  "aquela",
  "aquelas",
  "outra",
  "outras",
  "duas",
]);

const ARTIGOS: ReadonlySet<string> = new Set([
  ...ARTIGOS_FEMININOS,
  "o",
  "os",
  "um",
  "uns",
  "do",
  "dos",
  "no",
  "nos",
  "pelo",
  "pelos",
  "ao",
  "aos",
  "esse",
  "esses",
  "este",
  "estes",
  "aquele",
  "aqueles",
  "outro",
  "outros",
  "dois",
  "tres",
]);

type RegraDeArtigo = {
  artigos: ReadonlySet<string>;
  /** Número em algarismo antes também vale ("2 jovens"); não vale para "2 modelos" (produto). */
  numero?: boolean;
  /** Escrita com este acento, a palavra conta sem artigo ("moça", "bebê"). */
  acento?: RegExp;
};

const SO_COM_ARTIGO: ReadonlyMap<string, RegraDeArtigo> = new Map<string, RegraDeArtigo>([
  ["modelo", { artigos: ARTIGOS_FEMININOS }],
  ["modelos", { artigos: ARTIGOS_FEMININOS }],
  ["moca", { artigos: ARTIGOS_FEMININOS, acento: /[çÇ]/ }],
  ["mocas", { artigos: ARTIGOS_FEMININOS, acento: /[çÇ]/ }],
  ["jovem", { artigos: ARTIGOS, numero: true }],
  ["jovens", { artigos: ARTIGOS, numero: true }],
  ["bebe", { artigos: ARTIGOS, numero: true, acento: /[êÊéÉ]/ }],
  ["bebes", { artigos: ARTIGOS, numero: true, acento: /[êÊéÉ]/ }],
]);

const DETERMINANTE = "(?:nenhum|nenhuma|qualquer|quaisquer|a|o|as|os|um|uma|uns|umas)";

/** Negação logo antes da palavra (no trecho sem pontuação que a antecede). */
const NEGACAO_ANTES = new RegExp(
  String.raw`(?:^|\s)(?:sem(?:\s+(?:mostrar|mostrando|aparecer|aparecendo|incluir|incluindo|ter))?|nenhum|nenhuma|nem|nao\s+(?:ha|tem|tera|aparece|aparecem|mostra|mostrar|mostre|mostrem|inclui|incluir|inclua|coloque|colocar|quero|deve\s+aparecer|devem\s+aparecer))` +
    String.raw`(?:\s+${DETERMINANTE})?(?:\s+(?:presenca|sinal|sinais|figura|figuras|imagem|imagens)\s+(?:de|da|do|das|dos))?$`,
);
/** "pessoa nenhuma". */
const NEGACAO_DEPOIS = /^(?:nenhum|nenhuma)(?:\s|$)/;
/** "Dia das Mães", "Dia do Cliente", "Dia Internacional da Mulher". */
const DATA_ANTES = /(?:^|\s)dia(?:\s+(?:internacional|nacional|mundial))?\s+(?:de|da|das|do|dos)$/;
/** "voz de uma mulher", "narração em off da apresentadora": só a voz, sem corpo. */
const VOZ_ANTES =
  /(?:^|\s)(?:voz|vozes|narracao|locucao)(?:\s+em\s+off)?\s+(?:de|da|das|do|dos)(?:\s+(?:um|uma|uns|umas))?$/;
/** "um homem em off", "uma mulher narra fora de quadro". */
const FORA_DE_QUADRO_DEPOIS =
  /^(?:(?:fala|falam|falando|narra|narram|narrando|diz|dizem)\s+)?(?:em\s+off|fora\s+d[eo]\s+(?:quadro|cena|campo))(?:\s|$)/;
/** "família de cafeteiras", "família de produtos". */
const FAMILIA_DE_DEPOIS = /^(?:de|do|da|dos|das)(?:\s|$)/;
/** Palavras que deixam a lista seguir a negação: "sem homens, mulheres ou crianças". */
const LIGA_LISTA: ReadonlySet<string> = new Set([
  "e",
  "ou",
  "nem",
  "a",
  "o",
  "as",
  "os",
  "um",
  "uma",
  "uns",
  "umas",
]);

type Token = { bruto: string; norma: string; inicio: number; fim: number };

function normalizar(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Troca cada trecho entre aspas por pontos do mesmo tamanho: as posições não mudam e o trecho vira pausa. */
function semAspas(texto: string): string {
  const pontos = (m: string) => ".".repeat(m.length);
  return texto
    .replace(/“[^”]*”/g, pontos)
    .replace(/«[^»]*»/g, pontos)
    .replace(/‘[^’]*’/g, pontos)
    .replace(/"[^"\n]*"/g, pontos)
    .replace(
      /(^|[^\p{L}\p{M}\p{N}])('[^'\n]*')(?![\p{L}\p{M}\p{N}])/gu,
      (_m, antes: string, trecho: string) => antes + pontos(trecho),
    );
}

function tokens(limpo: string, original: string): Token[] {
  const lista: Token[] = [];
  for (const m of limpo.matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
    const inicio = m.index ?? 0;
    const fim = inicio + m[0].length;
    const bruto = original.slice(inicio, fim);
    lista.push({ bruto, norma: normalizar(bruto), inicio, fim });
  }
  return lista;
}

/** Entre dois tokens só há espaço (nada de pontuação). */
function colados(limpo: string, a: Token, b: Token): boolean {
  return /^\s+$/.test(limpo.slice(a.fim, b.inicio));
}

/** As palavras logo antes de `i`, até a primeira pontuação (no máximo 6). */
function antes(lista: Token[], i: number, limpo: string): string {
  const palavras: string[] = [];
  for (let k = i - 1; k >= 0 && palavras.length < 6; k--) {
    if (!colados(limpo, lista[k], lista[k + 1])) break;
    palavras.unshift(lista[k].norma);
  }
  return palavras.join(" ");
}

/** As palavras logo depois de `i`, até a primeira pontuação (no máximo 4). */
function depois(lista: Token[], i: number, limpo: string): string {
  const palavras: string[] = [];
  for (let k = i + 1; k < lista.length && palavras.length < 4; k++) {
    if (!colados(limpo, lista[k - 1], lista[k])) break;
    palavras.push(lista[k].norma);
  }
  return palavras.join(" ");
}

function artigoConfere(lista: Token[], i: number, limpo: string): boolean {
  const regra = SO_COM_ARTIGO.get(lista[i].norma);
  if (!regra) return true;
  if (regra.acento?.test(lista[i].bruto.normalize("NFC"))) return true;
  if (i === 0 || !colados(limpo, lista[i - 1], lista[i])) return false;
  const anterior = lista[i - 1].norma;
  return regra.artigos.has(anterior) || (regra.numero === true && /^\d+$/.test(anterior));
}

/** `i` continua a lista de uma palavra negada em `j` ("sem homens, mulheres ou crianças"). */
function continuaNegacao(lista: Token[], j: number, i: number, limpo: string): boolean {
  if (j < 0) return false;
  for (let k = j + 1; k <= i; k++) {
    if (!/^[\s,]+$/.test(limpo.slice(lista[k - 1].fim, lista[k].inicio))) return false;
    if (k < i && !LIGA_LISTA.has(lista[k].norma)) return false;
  }
  return true;
}

/** Onde o texto cita gente: a palavra como a pessoa escreveu e a posição. Vazio = não cita. */
export function pessoasCitadas(texto: string): PessoaCitada[] {
  if (!texto) return [];
  const limpo = semAspas(texto);
  const lista = tokens(limpo, texto);
  const achadas: PessoaCitada[] = [];
  let negada = -1;
  for (let i = 0; i < lista.length; i++) {
    const t = lista[i];
    if (!PALAVRAS_DE_PESSOA.has(t.norma)) continue;
    if (!artigoConfere(lista, i, limpo)) continue;
    const ctxAntes = antes(lista, i, limpo);
    const ctxDepois = depois(lista, i, limpo);
    if (
      NEGACAO_ANTES.test(ctxAntes) ||
      NEGACAO_DEPOIS.test(ctxDepois) ||
      continuaNegacao(lista, negada, i, limpo)
    ) {
      negada = i;
      continue;
    }
    if (DATA_ANTES.test(ctxAntes) || VOZ_ANTES.test(ctxAntes)) continue;
    if (FORA_DE_QUADRO_DEPOIS.test(ctxDepois)) continue;
    if ((t.norma === "familia" || t.norma === "familias") && FAMILIA_DE_DEPOIS.test(ctxDepois)) {
      continue;
    }
    achadas.push({ palavra: t.bruto, inicio: t.inicio });
  }
  return achadas;
}

/** O texto da cena cita alguém que apareceria em quadro? `termo` é a primeira palavra que disparou, como a pessoa escreveu. */
export function textoCitaPessoa(texto: string): { cita: boolean; termo?: string } {
  const primeira = pessoasCitadas(texto)[0];
  return primeira ? { cita: true, termo: primeira.palavra } : { cita: false };
}
