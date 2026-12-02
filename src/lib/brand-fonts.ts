// ---------------------------------------------------------------------------
// Fontes da MARCA, carregadas sob demanda.
//
// Antes as famílias eram parâmetros do Google Fonts escritos à mão, um por
// pele hardcodada. Agora vêm de `brand_kit.typography`, que é texto livre
// gerado no onboarding — então o carregamento tem que funcionar para qualquer
// nome, e falhar de forma VISÍVEL quando o nome não existe.
//
// Três armadilhas medidas, todas com correção aqui:
//
//  1. `document.fonts.ready` resolve os carregamentos JÁ pendentes. Logo depois
//     de injetar o <link> não há nada pendente — a folha nem foi lida — e ele
//     resolve na hora. Por isso esperamos o `onload` do <link> e só então
//     pedimos `fonts.load()` família a família (uma face só é BUSCADA quando
//     algum elemento com layout a usa, e os nodes do export ficam fora da tela).
//  2. Sem `crossorigin` a folha do Google entra opaca: `sheet.cssRules` lança
//     SecurityError, o html-to-image engole o erro e exporta SEM embutir as
//     @font-face. O PNG só sai certo por sorte do cache.
//  3. `document.fonts.check()` não serve para detectar: o Google registra uma
//     @font-face por subset (latin, latin-ext, vietnamese…), o navegador só
//     baixa os que algum glifo pede, e o check devolve false enquanto qualquer
//     face casada estiver por baixar. A detecção honesta é por MEDIÇÃO.
// ---------------------------------------------------------------------------

const GENERICAS = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "system-ui",
  "ui-sans-serif",
  "ui-serif",
  "ui-monospace",
  "ui-rounded",
  "inherit",
  "initial",
]);

/** Primeira família de uma pilha CSS, sem aspas. "Bodoni Moda, serif" → Bodoni Moda */
export function primeiraFamilia(pilha: string | undefined | null): string {
  const primeira =
    (pilha ?? "")
      .split(",")[0]
      ?.trim()
      .replace(/^["']|["']$/g, "") ?? "";
  return GENERICAS.has(primeira.toLowerCase()) ? "" : primeira;
}

/**
 * Famílias que o Google Fonts NÃO precisa servir: as que o app já embute.
 * Geist é self-hosted no kit (src/design-system/fonts).
 */
const JA_EMBUTIDAS = new Set(["geist", "geist mono"]);

const folhas = new Map<string, Promise<void>>();

/**
 * Pesos além dos três de base. O post original de um modelo de referência usa
 * manchete 800/900 com frequência; sem a face, o navegador desenhava em 700 e o
 * título saía mais leve que o original (13/11/2026). Cada peso vai num pedido
 * próprio: o Google recusa a folha inteira quando a família não tem um dos pesos.
 */
const PESOS_EXTRAS = [500, 800, 900] as const;

function folha(href: string, familia: string): Promise<void> {
  return new Promise<void>((resolve) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.crossOrigin = "anonymous";
    link.href = href;
    link.dataset.brandFont = familia;
    // Falha de rede (ou peso que a família não tem) não pode travar o preview:
    // resolve dos dois lados; quem diz a verdade depois é `fontesFaltando`.
    link.onload = () => resolve();
    link.onerror = () => {
      // A folha recusada (ex.: Open Sans 900, a família vai até 800) vem sem CORS e
      // fica ilegível em document.styleSheets: a cada exportação o html-to-image
      // tentava ler, baixava de novo e enchia o console de erros (23/11/2026). Sai.
      link.remove();
      resolve();
    };
    document.head.appendChild(link);
  });
}

function carregar(familia: string): Promise<void> {
  const chave = familia.toLowerCase();
  if (!familia || JA_EMBUTIDAS.has(chave)) return Promise.resolve();
  const existente = folhas.get(chave);
  if (existente) return existente;

  const promessa: Promise<void> =
    typeof document === "undefined"
      ? Promise.resolve()
      : (() => {
          const nome = familia.replace(/\s+/g, "+");
          const base = "https://fonts.googleapis.com/css2?family=";
          // itálico e três pesos: o vocabulário de arte usa versal pesado, corpo
          // regular e itálico no recorte de palavras
          return Promise.all([
            folha(`${base}${nome}:ital,wght@0,400;0,600;0,700;1,400&display=swap`, familia),
            ...PESOS_EXTRAS.map((peso) =>
              folha(`${base}${nome}:wght@${peso}&display=swap`, familia),
            ),
          ]).then(() => undefined);
        })();

  folhas.set(chave, promessa);
  return promessa;
}

/** Começa a carregar as famílias da marca (não espera). */
export function loadBrandFonts(...pilhas: Array<string | undefined | null>): void {
  for (const pilha of pilhas) {
    const familia = primeiraFamilia(pilha);
    if (familia) void carregar(familia);
  }
}

/** Famílias REALMENTE prontas — usar antes de rasterizar o PNG. */
export async function brandFontsReady(...pilhas: Array<string | undefined | null>): Promise<void> {
  const familias = pilhas.map(primeiraFamilia).filter(Boolean);
  if (familias.length === 0) return;

  await Promise.all(familias.map(carregar));
  if (typeof document === "undefined" || !document.fonts) return;

  await Promise.all(
    familias.flatMap((familia) =>
      [400, 700, ...PESOS_EXTRAS].map((peso) =>
        document.fonts.load(`${peso} 1rem "${familia}"`).catch(() => []),
      ),
    ),
  );
  try {
    await document.fonts.ready;
  } catch {
    // sem a API de fontes o navegador já resolveu de outro jeito
  }
}

const SONDA = "mmmwwwiii0123 ABCÇÃO";

/**
 * Famílias que o navegador NÃO está desenhando.
 *
 * Medição, não `fonts.check()`: se a família mede igual às genéricas, ela não
 * chegou. Duas genéricas porque coincidir com uma é plausível; com as duas,
 * não. Serve tanto para rede caída quanto para nome que não existe no Google
 * Fonts — que é o caso realmente perigoso, porque a IA escreve o nome.
 */
export function fontesFaltando(...pilhas: Array<string | undefined | null>): string[] {
  if (typeof document === "undefined") return [];
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return [];

  const medir = (familia: string): number => {
    ctx.font = `40px ${familia}`;
    return ctx.measureText(SONDA).width;
  };
  const genericas = ["monospace", "serif"].map((g) => [g, medir(g)] as const);

  return pilhas
    .map(primeiraFamilia)
    .filter((f): f is string => Boolean(f) && !JA_EMBUTIDAS.has(f.toLowerCase()))
    .filter((familia) =>
      genericas.every(([generica, largura]) => medir(`"${familia}", ${generica}`) === largura),
    );
}

/**
 * Fontes das peças feitas de um modelo de referência (a planta de cada slide
 * diz quais são). Com "cores e fontes da marca" ligado, valem as da marca.
 */
export function referenceFontsOf(
  units: ReadonlyArray<{
    reference?: { fontes: { titulo: string; texto: string }; usar_marca: boolean };
  }>,
): string[] {
  const fonts = new Set<string>();
  for (const unit of units) {
    if (!unit.reference || unit.reference.usar_marca) continue;
    fonts.add(unit.reference.fontes.titulo);
    fonts.add(unit.reference.fontes.texto);
  }
  return [...fonts];
}
