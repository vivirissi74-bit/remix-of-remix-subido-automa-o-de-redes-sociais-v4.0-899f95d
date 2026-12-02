// "O que mudar neste vídeo" / "O que mudar nesta cena": a lógica pura do campo
// único de edição do vídeo pronto (decisão do Samuel, 12/11/2026, a mesma do
// "O que mudar neste slide"). Testado em video-editor.test.ts.

export type TipoDaCena = "edit" | "redo";

export interface OpcoesDaCena {
  edit: {
    available: boolean;
    usd: number | null;
    model_id?: string | null;
    reason?: string | null;
  };
  redo: { available: boolean; usd: number | null; reason?: string | null };
}

/** Por que a cena não aceita mudança agora, e o próximo passo (Aplicar cinza nunca fica mudo). */
export interface CenaIndisponivel {
  motivo: string;
  /** conexão que resolve; null = o caminho é mudar pelo Vídeo final */
  conectar: "replicate" | "higgsfield" | null;
}

const MOTIVO_PADRAO = "Esta cena não aceita mudança agora.";

/** null quando Corrigir ou Refazer está disponível. */
export function cenaIndisponivel(opcoes: OpcoesDaCena | null): CenaIndisponivel | null {
  if (!opcoes || opcoes.edit.available || opcoes.redo.available) return null;
  // o Refazer explica melhor (o Corrigir depende do tamanho da cena e do catálogo)
  const motivo = (opcoes.redo.reason || opcoes.edit.reason || MOTIVO_PADRAO).trim();
  // a conexão sai do MESMO motivo mostrado: botão e frase nunca falam de coisas diferentes
  const conectar = /Replicate conectado/i.test(motivo)
    ? "replicate"
    : /Higgsfield conectado/i.test(motivo)
      ? "higgsfield"
      : null;
  return { motivo, conectar };
}

/** "refaz", "faz de novo", "outra cena", "gera de novo", "recria": a pessoa quer a cena nova. */
const QUER_REFAZER =
  /\b(refa(z|ça|zer|ca)|recri(a|ar|e)|(faz|faça|gera|gere|gerar|fazer)\s+(de\s+novo|outra)|outra\s+cena|cena\s+nova|nova\s+cena|do\s+zero)\b/i;

/**
 * O pedido decide o caminho da cena, sem a pessoa escolher entre dois botões:
 * pediu para refazer (ou só refazer existe) → Refazer; senão, Corrigir o clipe.
 * null quando a cena não aceita nenhum dos dois.
 */
export function tipoDaCena(texto: string, opcoes: OpcoesDaCena | null): TipoDaCena | null {
  if (!opcoes) return null;
  const refazer = QUER_REFAZER.test(texto);
  if (refazer && opcoes.redo.available) return "redo";
  if (opcoes.edit.available) return "edit";
  return opcoes.redo.available ? "redo" : null;
}

export interface EscolhaDoMotor {
  engine: "higgsfield" | "replicate";
  /** modelo das cenas; null = o padrão do motor */
  modelId: string | null;
}

const idLimpo = (v: unknown): string | null =>
  typeof v === "string" && /^[\w./-]{1,120}$/.test(v) ? v : null;

function escolhaDe(fonte: unknown): EscolhaDoMotor | null {
  if (!fonte || typeof fonte !== "object") return null;
  const { engine, model_id } = fonte as { engine?: unknown; model_id?: unknown };
  if (engine !== "higgsfield" && engine !== "replicate") return null;
  return { engine, modelId: idLimpo(model_id) };
}

/**
 * Motor e modelo das cenas de um vídeo, na ordem em que o servidor lê
 * (readEngineChoice em _shared/director-core.ts): o congelado em
 * `artifacts.engine` no primeiro passo, depois `config`, depois `brief`; sem
 * nenhum, Higgsfield com o modelo padrão. Refazer uma cena usa este modelo.
 */
export function escolhaDoMotor(job: {
  brief?: unknown;
  config?: unknown;
  artifacts?: unknown;
}): EscolhaDoMotor {
  const congelado = escolhaDe((job.artifacts as { engine?: unknown } | null | undefined)?.engine);
  return (
    congelado ??
    escolhaDe(job.config) ??
    escolhaDe(job.brief) ?? { engine: "higgsfield", modelId: null }
  );
}

/** Refazer aceita pedido vazio (gera a mesma cena de novo); corrigir precisa dizer o quê. */
export function pedidoDaCenaPronto(texto: string, tipo: TipoDaCena | null): boolean {
  if (!tipo) return false;
  return tipo === "redo" || texto.trim().length >= 3;
}

/**
 * Plano da edição do vídeo inteiro: o que só usa a montagem (créditos já
 * avisados na linha do Aplicar) entra direto; efeito de motion tem preço em
 * dólar e pede confirmação antes. O plano sempre soma a conferência (QA).
 */
const SO_CONFERENCIA_USD = 0.05;
export function planoPedeConfirmacao(usd: number | null | undefined): boolean {
  return typeof usd === "number" && Number.isFinite(usd) && usd > SO_CONFERENCIA_USD;
}

/**
 * Atalhos do "O que mudar neste vídeo" (decisão do Samuel, 13/11/2026): cada
 * chip escreve um trecho no campo, para a pessoa montar o pedido rápido. O
 * campo continua sendo um só; o chip só liga e desliga o trecho. A lista é a
 * dos rótulos (o que o chip mostra); o trecho que entra no campo vem de
 * trechoDoAtalho: nos oito primeiros, é o próprio rótulo.
 */
export const ATALHOS_DE_EDICAO = [
  "Cortes de respiro",
  "Cortes rápidos",
  "Zoom",
  "Motion design",
  "Legenda",
  "Trilha sonora",
  "Manchete no começo",
  "Logo no fim",
  "Chamada no fim",
  "Agende no WhatsApp",
] as const;

/**
 * Chamada final (16/11/2026): o trecho tem um começo fixo e um texto entre
 * aspas que a pessoa troca à vontade. O chip se reconhece pelo começo; o
 * texto entre aspas é dela e vai ao Claude como está (a receita usa exato).
 */
const ATALHOS_COM_TEXTO: Partial<Record<string, { comeco: string; texto: string }>> = {
  "Chamada no fim": { comeco: "chamada no fim", texto: "Clique no botão" },
  "Agende no WhatsApp": { comeco: "botão no fim", texto: "Agende no WhatsApp" },
};

/** O que o chip escreve no campo. */
export function trechoDoAtalho(atalho: string): string {
  const comTexto = ATALHOS_COM_TEXTO[atalho];
  return comTexto ? `${comTexto.comeco}: "${comTexto.texto}"` : atalho;
}

const normal = (t: string) =>
  t
    .trim()
    .replace(/[.!]+$/, "")
    .trim()
    .toLocaleLowerCase("pt-BR");

const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "chamada no fim" → padrão com espaço flexível entre as palavras (sem os dois-pontos). */
const padraoDoComeco = (comeco: string) => comeco.split(" ").map(escapar).join("[^\\S\\n]+");

const COMECOS = Object.values(ATALHOS_COM_TEXTO)
  .map((a) => padraoDoComeco(a!.comeco))
  .join("|");

/**
 * Aspas que abrem e fecham o texto da chamada, por família: duplas retas e
 * curvas, simples retas e curvas, e « ». Dentro de uma família, a aspa da
 * outra é texto (o apóstrofo de "d'água" entre aspas duplas não fecha nada).
 */
const ASPAS: Array<[abre: string, fecha: string]> = [
  ['"“”„', '"“”'],
  ["'‘’‚", "'‘’"],
  ["«", "»"],
];

/** Começo de chamada seguido de texto entre aspas, na mesma linha (o miolo vai até a aspa que fecha). */
const CITACAO = new RegExp(
  `((?:${COMECOS})[^\\S\\n]*:[^\\S\\n]*)(?:${ASPAS.map(
    ([abre, fecha]) => `[${abre}][^${fecha}\\n]*(?=[${fecha}])`,
  ).join("|")})`,
  "giu",
);

/**
 * O texto entre aspas da chamada é da pessoa: vírgula ou ponto e vírgula ali
 * dentro não separa trecho, e palavra de outro atalho ali não marca o chip. O
 * miolo vira um caractere neutro do mesmo tamanho (as posições batem com o
 * original, para cortar o trecho certo).
 */
const mascarar = (texto: string) =>
  texto.replace(CITACAO, (achado: string, antes: string) => {
    const abre = achado.charAt(antes.length);
    return antes + abre + "x".repeat(achado.length - antes.length - 1);
  });

/**
 * O começo da chamada abre o trecho: com dois-pontos (e o texto que vier) ou
 * sozinho, como trecho inteiro ("botão no fim", ainda sem o texto).
 */
const comecoDaChamada = (comeco: string) =>
  `${padraoDoComeco(comeco)}[^\\S\\n]*(?::[^,;\\n]*|[.!]*[^\\S\\n]*(?=[,;\\n]|$))`;

/** O atalho já está no pedido (como um trecho inteiro, sem diferença de caixa nem ponto final). */
export function temAtalho(texto: string, atalho: string): boolean {
  const trechos = mascarar(texto).split(/[,;\n]/);
  const comTexto = ATALHOS_COM_TEXTO[atalho];
  if (comTexto) {
    // reconhece pelo começo do trecho, com qualquer texto entre aspas depois
    const comeco = new RegExp(`^[^\\S\\n]*${comecoDaChamada(comTexto.comeco)}`, "iu");
    return trechos.some((t) => comeco.test(t));
  }
  const alvo = normal(atalho);
  return trechos.some((t) => normal(t) === alvo);
}

/**
 * Ligar o atalho cabe no limite do campo? Desligar sempre cabe. Sem caber, a
 * tela não acrescenta: cortar no limite deixava `chamada no fim: "Clique` com
 * a aspa aberta.
 */
export function atalhoCabe(texto: string, atalho: string, max: number): boolean {
  return temAtalho(texto, atalho) || alternarAtalho(texto, atalho).length <= max;
}

/** Liga ou desliga o atalho no pedido, sem mexer no resto do que a pessoa escreveu. */
export function alternarAtalho(texto: string, atalho: string): string {
  const comTexto = ATALHOS_COM_TEXTO[atalho];
  if (temAtalho(texto, atalho)) {
    // tira só o trecho do atalho com o separador antes dele; o resto fica como está.
    // Na chamada, o trecho vai do começo até o próximo separador fora das aspas.
    const corpo = comTexto
      ? comecoDaChamada(comTexto.comeco)
      : `${escapar(atalho)}[^\\S\\n]*[.!]*[^\\S\\n]*`;
    const trecho = new RegExp(`(^|[,;\\n])[^\\S\\n]*${corpo}(?=[,;\\n]|$)`, "giu");
    // acha no texto mascarado e corta no original (as posições são as mesmas)
    let semAtalho = "";
    let cursor = 0;
    for (const achado of mascarar(texto).matchAll(trecho)) {
      semAtalho += texto.slice(cursor, achado.index);
      cursor = achado.index + achado[0].length;
    }
    semAtalho += texto.slice(cursor);
    return semAtalho
      .replace(/^[^\S\n]*[,;][^\S\n]*/, "")
      .replace(/[^\S\n]*[,;][^\S\n]*(?=\n|$)/g, "")
      .trim();
  }
  const base = texto.trim().replace(/[,;.]+$/, "");
  const escrito = trechoDoAtalho(atalho);
  if (!base) {
    // campo vazio: o trecho abre com maiúscula, como os outros atalhos
    return comTexto ? escrito.charAt(0).toLocaleUpperCase("pt-BR") + escrito.slice(1) : escrito;
  }
  // depois de outro texto, minúscula; na chamada só o começo já é minúsculo e
  // o texto entre aspas fica como a pessoa vai ler
  return `${base}, ${comTexto ? escrito : escrito.toLocaleLowerCase("pt-BR")}`;
}

export interface EdicaoDeCena {
  status: "running" | "done" | "failed";
  can_undo?: boolean;
  started_at?: number;
  finished_at?: number;
}

/** A cena mudada por último que ainda dá para desfazer (a mais recente). */
export function ultimaCenaDesfazivel(
  edicoes: Record<string, EdicaoDeCena> | undefined,
): number | null {
  let melhor: { shot: number; at: number } | null = null;
  for (const [shot, e] of Object.entries(edicoes ?? {})) {
    if (e.status !== "done" || !e.can_undo) continue;
    const at = e.finished_at ?? e.started_at ?? 0;
    if (!melhor || at > melhor.at) melhor = { shot: Number(shot), at };
  }
  return melhor && Number.isFinite(melhor.shot) ? melhor.shot : null;
}

export type Desfazer = { tipo: "video"; editId: string } | { tipo: "cena"; shot: number } | null;

/**
 * Um Desfazer só, para a última mudança de qualquer tipo. A versão editada do
 * vídeo, quando vale para o final atual, é sempre mais nova que qualquer troca
 * de cena (trocar uma cena remonta o final e a edição antiga deixa de valer).
 */
export function oQueDesfazer(args: {
  editadaAtual: { edit_id?: string } | null;
  edicoesDeCena: Record<string, EdicaoDeCena> | undefined;
  ocupado: boolean;
}): Desfazer {
  if (args.ocupado) return null;
  if (args.editadaAtual?.edit_id) return { tipo: "video", editId: args.editadaAtual.edit_id };
  const shot = ultimaCenaDesfazivel(args.edicoesDeCena);
  return shot === null ? null : { tipo: "cena", shot };
}
