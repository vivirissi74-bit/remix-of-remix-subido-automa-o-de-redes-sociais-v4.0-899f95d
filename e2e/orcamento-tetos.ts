/**
 * Tetos da fitness function de velocidade (e2e/orcamento.spec.ts), num lugar só:
 * o teste lê daqui e o AGENTS.md (seção "Fitness functions") aponta para cá.
 * Mudar um teto é decisão de desenho (docs/camada-de-dados.md, "Orçamento por
 * tela"): baixar é sempre bem-vindo; subir pede motivo no commit.
 */

/**
 * Teto de pedidos ao TROCAR para a tela pelo menu (a sessão e a moldura já
 * carregadas). Alvos do docs/camada-de-dados.md (tabela "Orçamento por tela").
 */
export const TETOS_POR_TELA: { href: string; heading: string | RegExp; teto: number }[] = [
  { href: "/criar", heading: "Criar conteúdo", teto: 5 },
  { href: "/biblioteca", heading: "Biblioteca", teto: 3 },
  { href: "/videos", heading: "Vídeos", teto: 4 },
  { href: "/radar", heading: "Radar", teto: 2 },
  { href: "/desempenho", heading: "Desempenho", teto: 3 },
  { href: "/marca", heading: "Marca", teto: 2 },
  { href: "/contas", heading: "Contas", teto: 2 },
  { href: "/ajuda", heading: "Ajuda", teto: 0 },
];

/**
 * Teto da abertura do zero no Início (login já feito): sessão + Início + o que
 * roda logo depois da tela (sino, cotação, assistente, motor, preparo). Hoje o
 * sino faz 5 leituras e fica assim por decisão do Samuel (sem `caixa_de_entrada()`
 * neste momento); o teto cobre isso e impede que volte a crescer (era 38).
 */
export const TETO_INICIO_DO_ZERO = 20;

/** App parado 60 s sem trabalho: no máximo a batida do motor (4 min) e o sino (5 min). */
export const TETO_PARADO_60S = 2;
