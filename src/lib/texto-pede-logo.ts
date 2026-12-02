/**
 * O texto da pessoa pede logo ou marca desenhada na cena? A IA de vídeo não desenha logo
 * com fidelidade (sai torta, com letras erradas) e marca de terceiro não é nossa para
 * gerar: o envio leva "não gere logo", e a tela avisa antes de gerar, em vez de o pedido
 * sumir calado (vídeo da moto, 17/11/2026). Palavra inteira, sem acento e sem caixa.
 */
const PEDE_LOGO = new RegExp(
  "\\b(" +
    [
      "logo",
      "logos",
      "logotipo",
      "logotipos",
      "logomarca",
      "logomarcas",
      "emblema",
      "emblemas",
      "brasao",
      "simbolo da marca",
      "selo da marca",
      "marca d agua",
      "(mostra|mostrar|mostrando|mostre|exibe|exibir|exibindo|exiba) a marca",
      "a marca (aparece|aparecendo|aparecer)",
      "brand logo",
    ].join("|") +
    ")\\b",
);

/** "logo" depois de artigo, possessivo ou preposição é a logo: "close na logo", "a logo antes do fim". */
const LOGO_SUBSTANTIVO =
  /\b(a|o|as|os|da|do|na|no|uma|um|sua|seu|nossa|nosso|minha|meu|essa|esse|esta|este|pela|pelo|de|com|tipo|cor)\s+logos?\b/;

/** "logo" advérbio ("logo depois", "logo atrás", "e logo a câmera sobe") não é logo de marca. */
const LOGO_ADVERBIO = new RegExp(
  "\\b(ate logo|e logo|logo (" +
    [
      "depois",
      "em seguida",
      "apos",
      "que",
      "quando",
      "ali",
      "aqui",
      "a seguir",
      "antes",
      "de cara",
      "cedo",
      "mais",
      "no comeco",
      "no inicio",
      "na sequencia",
      "de manha",
      "pela manha",
      "na primeira",
      "no primeiro",
      "atras",
      "abaixo",
      "acima",
      "ao lado",
      "a frente",
      "em frente",
      "adiante",
    ].join("|") +
    "))\\b",
  "g",
);

const normal = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export function textoPedeLogo(texto: string): boolean {
  const t = ` ${normal(texto ?? "")} `;
  if (LOGO_SUBSTANTIVO.test(t)) return true;
  return PEDE_LOGO.test(t.replace(LOGO_ADVERBIO, " "));
}

/** O que a tela diz: o que acontece e onde pôr a logo da marca depois. */
export const AVISO_DE_LOGO =
  "O vídeo sai sem logo: a IA não desenha logo com fidelidade. Para pôr a da sua marca, com o vídeo pronto, use “Logo no fim” em “O que mudar neste vídeo”.";

/** "Só os quadros" não tem vídeo pronto para editar: só o que acontece. */
export const AVISO_DE_LOGO_SO_QUADROS =
  "Os quadros saem sem logo: a IA não desenha logo com fidelidade.";
