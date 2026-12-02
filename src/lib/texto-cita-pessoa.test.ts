import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { PALAVRAS_DE_PESSOA, pessoasCitadas, textoCitaPessoa } from "@/lib/texto-cita-pessoa";

const MULHER =
  "Uma mulher de 40 anos, de suéter cinza, segura a xícara com as duas mãos junto à janela; o sol nasce atrás dela e aquece o rosto.";
const COZINHA =
  "Cozinha escura antes do amanhecer. Macro lento de uma cafeteira de inox escovado sobre bancada de pedra; um feixe de luz azulada da janela desliza pela lateral e revela o metal.";

// [texto da cena, primeira palavra que dispara, como escrita]
const CITAM: [string, string][] = [
  [MULHER, "mulher"],
  [
    "Um homem de barba grisalha caminha pela calçada molhada ao entardecer, segurando um guarda-chuva preto.",
    "homem",
  ],
  [
    "Duas crianças correm pelo quintal atrás de uma bola colorida, câmera baixa acompanhando.",
    "crianças",
  ],
  [
    "Close no barista despejando o leite vaporizado e desenhando uma folha na espuma do cappuccino.",
    "barista",
  ],
  [
    "A apresentadora caminha até a bancada e aponta para a cafeteira, olhando para a câmera.",
    "apresentadora",
  ],
  ["Um casal de idosos divide um bolo de fubá na varanda, luz dourada de fim de tarde.", "casal"],
  ["Mãe e filha preparam biscoitos juntas na cozinha, farinha espalhada pela mesa.", "Mãe"],
  ["O chef finaliza o prato com ervas frescas e limpa a borda com um pano.", "chef"],
  [
    "Uma ciclista sobe a ladeira de paralelepípedos ao amanhecer, respiração visível no ar frio.",
    "ciclista",
  ],
  ["Close extremo no rosto iluminado pela tela do celular, num quarto escuro.", "rosto"],
  ["Batom vermelho desliza sobre os lábios em câmera lenta, fundo neutro.", "lábios"],
  ["Um jovem de boné anda de skate pela praça, câmera em travelling lateral.", "jovem"],
  ["Uma moça de vestido amarelo escolhe frutas na feira, câmera na altura do ombro.", "moça"],
  ["O bebê dorme no berço enquanto a luz do móbile gira devagar.", "bebê"],
  ["A atendente entrega o pedido no balcão e acena com a cabeça.", "atendente"],
  ["A modelo sorri para a câmera.", "modelo"],
  ["A família reunida em volta da mesa de jantar ri de alguma história.", "família"],
  ["A personagem animada acena de dentro da caixa do produto.", "personagem"],
  ["Plano aberto de uma corredora cruzando a ponte ao nascer do sol.", "corredora"],
  ["Vendedor arruma as frutas na banca e acena para quem passa.", "Vendedor"],
  ["Sorrindo, ela levanta a xícara em direção à câmera.", "Sorrindo"],
  ["Dois clientes conversam no balcão enquanto o café é passado.", "clientes"],
];

const NAO_CITAM: string[] = [
  COZINHA,
  "Mãos seguram a xícara de café fumegante.",
  "Ela brilha sob a luz da manhã.",
  "O modelo novo da cafeteira gira devagar sobre uma base branca, luz de estúdio suave.",
  "Macro de grãos de café caindo em câmera lenta sobre uma superfície de madeira escura.",
  "Prato de massa fresca com manjericão, vapor subindo, câmera desce em plano zenital.",
  "Vista aérea de uma praia deserta ao amanhecer, ondas quebrando devagar na areia.",
  "Um golden retriever corre pelo gramado atrás de um frisbee vermelho.",
  "Gato laranja dorme ao lado da janela, a chuva escorre pelo vidro.",
  "Close na placa de madeira da porta com o texto “Bem-vinda, Maria” pintado à mão.",
  'Letreiro de neon na parede escrito "Mulher Maravilha", piscando em rosa.',
  "Loja vazia à noite, sem pessoas, só as luzes das vitrines acesas.",
  "Escritório moderno, nenhuma pessoa em cena, câmera desliza entre as mesas.",
  "Rua de paralelepípedos sem ninguém, neblina e postes acesos.",
  "Ninguém em cena: apenas a bicicleta encostada no muro coberto de hera.",
  "Manequim de vitrine vestindo o casaco novo, fundo branco, luz lateral.",
  "Estátua de bronze na praça central, pombos pousados nos ombros.",
  "Cafeteira de inox com acabamento elegante, vapor saindo do bico.",
  "Vinho jovem servido na taça, a luz atravessa o líquido vermelho.",
  "Café moca com chantili e canela sobre a mesa de mármore.",
  "Arte de Dia das Mães com flores e a caixa de presente sobre a mesa.",
  "A nova família de cafeteiras alinhada na prateleira, da menor para a maior.",
  "Close na boca da garrafa enquanto o vinho é servido na taça.",
  "Cena sem homens, mulheres ou crianças: só o campo de trigo ao vento.",
  "Narração em off de uma mulher sobre imagens da fábrica.",
  "Corredor do supermercado com prateleiras cheias, câmera avança devagar.",
  "O filhote bebe água na tigela azul ao lado da porta.",
  "Mapa do país em relevo, a câmera percorre as montanhas de norte a sul.",
];

describe("textoCitaPessoa", () => {
  it.each(CITAM)("cita gente: %s", (texto, termo) => {
    expect(textoCitaPessoa(texto)).toEqual({ cita: true, termo });
  });

  it.each(NAO_CITAM)("não cita gente: %s", (texto) => {
    expect(textoCitaPessoa(texto)).toEqual({ cita: false });
    expect(pessoasCitadas(texto)).toEqual([]);
  });

  it("os dois casos do pedido", () => {
    expect(textoCitaPessoa(MULHER)).toEqual({ cita: true, termo: "mulher" });
    expect(textoCitaPessoa(COZINHA)).toEqual({ cita: false });
  });

  it("texto vazio ou só espaço não cita", () => {
    expect(textoCitaPessoa("")).toEqual({ cita: false });
    expect(textoCitaPessoa("   \n ")).toEqual({ cita: false });
    expect(pessoasCitadas("")).toEqual([]);
  });
});

describe("pessoasCitadas", () => {
  it("devolve a palavra como escrita e a posição certa", () => {
    expect(pessoasCitadas(MULHER)).toEqual([
      { palavra: "mulher", inicio: 4 },
      { palavra: "rosto", inicio: MULHER.lastIndexOf("rosto") },
    ]);
    expect(pessoasCitadas("A modelo sorri para a câmera.")).toEqual([
      { palavra: "modelo", inicio: 2 },
      { palavra: "sorri", inicio: 9 },
    ]);
  });

  it("a posição aponta a palavra no texto original, em todos os casos que citam", () => {
    for (const [texto] of CITAM) {
      const achadas = pessoasCitadas(texto);
      expect(achadas.length).toBeGreaterThan(0);
      for (const { palavra, inicio } of achadas) {
        expect(texto.slice(inicio, inicio + palavra.length)).toBe(palavra);
      }
    }
  });

  it("guarda maiúsculas e acentos como a pessoa escreveu", () => {
    expect(pessoasCitadas("Close: a MULHER e a CRIANÇA na janela.")).toEqual([
      { palavra: "MULHER", inicio: 9 },
      { palavra: "CRIANÇA", inicio: 20 },
    ]);
    const nfd = "Mãe".normalize("NFD") + " acende a vela.";
    expect(pessoasCitadas(nfd)).toEqual([{ palavra: "Mãe".normalize("NFD"), inicio: 0 }]);
  });
});

describe("regras de borda", () => {
  const cita = (t: string) => textoCitaPessoa(t).cita;

  it("compara sem maiúsculas e sem acento", () => {
    expect(cita("uma crianca brinca no balanço")).toBe(true);
    expect(cita("Mae e filha na cozinha")).toBe(true);
    expect(cita("A FAMILIA à mesa")).toBe(true);
    expect(cita("o avô lê o jornal na poltrona")).toBe(true);
  });

  it("modelo só com artigo feminino", () => {
    expect(cita("o modelo novo da cafeteira")).toBe(false);
    expect(cita("A modelo sorri para a câmera.")).toBe(true);
    expect(textoCitaPessoa("uma modelo caminha na passarela")).toEqual({
      cita: true,
      termo: "modelo",
    });
    expect(cita("as modelos desfilam lado a lado")).toBe(true);
    expect(cita("2 modelos de cafeteira lado a lado")).toBe(false);
    expect(cita("Modelo novo em destaque na vitrine")).toBe(false);
  });

  it("moça, jovem e bebê ambíguos", () => {
    expect(cita("Moça de chapéu na feira")).toBe(true); // com ç
    expect(cita("uma moca de chapéu na feira")).toBe(true); // sem ç, com artigo
    expect(cita("um moca gelado no copo")).toBe(false);
    expect(cita("Bebê dorme no berço")).toBe(true); // com acento
    expect(cita("o bebe dorme no berço")).toBe(true); // sem acento, com artigo
    expect(cita("A mulher bebe o café")).toBe(true); // pela mulher, não pelo verbo
    expect(textoCitaPessoa("A mulher bebe o café").termo).toBe("mulher");
    expect(cita("um público jovem e animado na arte")).toBe(false);
    expect(cita("2 jovens na praça")).toBe(true);
  });

  it("pronomes não contam, nem dentro de outra palavra", () => {
    expect(cita("Ele gira devagar sobre a base.")).toBe(false);
    expect(cita("Eles brilham na prateleira; elas também.")).toBe(false);
    expect(cita("Acabamento elegante, quase um elefante de cerâmica.")).toBe(false);
  });

  it("palavra inteira: radical dentro de outra palavra não conta", () => {
    expect(cita("Homenagem em letras douradas sobre o mármore.")).toBe(false);
    expect(cita("Paisagem do vale ao entardecer.")).toBe(false);
    expect(cita("O filhote corre pelo gramado.")).toBe(false);
    expect(cita("Toque pessoal no embrulho do presente.")).toBe(false);
    expect(cita("Personalize a caneca com o seu nome.")).toBe(false);
  });

  it("mãos, boca e olhos sozinhos não contam; rosto, sorriso e lábios contam", () => {
    expect(cita("Mãos amassam o pão sobre a bancada enfarinhada.")).toBe(false);
    expect(cita("Close na boca do fogão acendendo.")).toBe(false);
    expect(cita("Os olhos do gato brilham no escuro.")).toBe(false);
    expect(cita("Um sorriso largo diante do espelho.")).toBe(true);
    expect(cita("Close nos lábios pintados de vermelho.")).toBe(true);
  });

  it("trecho entre aspas não conta; o que está fora conta", () => {
    expect(cita("A placa diz «Mulher de Fé» na entrada.")).toBe(false);
    expect(cita("Placa 'Mulher Maravilha' na parede.")).toBe(false);
    expect(cita("A placa diz “Aberto” e a atendente acena.")).toBe(true);
    expect(cita("Copo d'água ao lado da cliente.")).toBe(true); // apóstrofo não abre aspas
  });

  it("negações óbvias não contam", () => {
    expect(cita("Sala de estar sem nenhuma pessoa, só o sofá e a luz da tarde.")).toBe(false);
    expect(cita("Sem a presença de pessoas, a fábrica funciona sozinha.")).toBe(false);
    expect(cita("Close nas mãos amassando o pão, sem mostrar o rosto.")).toBe(false);
    expect(cita("Pessoa nenhuma aparece; só a xícara na mesa.")).toBe(false);
    expect(cita("Não há pessoas na praia, só as cadeiras vazias.")).toBe(false);
    expect(cita("Nenhum cliente na loja ainda, luzes acendendo.")).toBe(false);
  });

  it("a negação vale só para o que vem logo depois", () => {
    expect(cita("Pessoas sem pressa tomam café na calçada.")).toBe(true);
    expect(cita("Sem pressa, a mulher toma café.")).toBe(true);
    expect(cita("Café sem açúcar para a cliente da mesa 3.")).toBe(true);
    expect(cita("Sem pessoas no começo. Depois, uma mulher entra em quadro.")).toBe(true);
  });

  it("data comemorativa, família de produtos, voz e off não contam", () => {
    expect(cita("Promoção de Dia das Crianças com brinquedos na vitrine.")).toBe(false);
    expect(cita("Arte do Dia Internacional da Mulher com flores.")).toBe(false);
    expect(cita("A família de produtos lado a lado.")).toBe(false);
    expect(cita("Com a voz da apresentadora ao fundo, a câmera passeia pela loja.")).toBe(false);
    expect(cita("Um homem em off narra enquanto a câmera passeia pela loja.")).toBe(false);
    expect(cita("Uma mulher narra em off sobre a fábrica.")).toBe(false);
    expect(cita("A mulher olha fora de quadro e sorri.")).toBe(true); // ela está em quadro
  });
});

describe("PALAVRAS_DE_PESSOA", () => {
  const normal = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

  it("tudo em minúsculas, sem acento, uma palavra só", () => {
    for (const p of PALAVRAS_DE_PESSOA) {
      expect(p).toBe(normal(p));
      expect(p).toMatch(/^[a-z]+$/);
    }
  });

  it("sem repetidas na lista escrita no código, e no tamanho combinado (40 a 80)", () => {
    const fonte = readFileSync(resolve(__dirname, "texto-cita-pessoa.ts"), "utf8");
    const bloco = fonte.slice(
      fonte.indexOf("// palavras:início"),
      fonte.indexOf("// palavras:fim"),
    );
    const escritas = [...bloco.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(escritas.length).toBe(PALAVRAS_DE_PESSOA.size);
    expect(new Set(escritas).size).toBe(escritas.length);
    expect(PALAVRAS_DE_PESSOA.size).toBeGreaterThanOrEqual(40);
    expect(PALAVRAS_DE_PESSOA.size).toBeLessThanOrEqual(80);
  });

  it("fica de fora o que dá falso positivo em cena de produto", () => {
    for (const fora of [
      "ele",
      "ela",
      "eles",
      "elas",
      "mao",
      "maos",
      "boca",
      "olhos",
      "gente",
      "publico",
      "pessoal",
      "corredor",
      "pais",
      "manequim",
      "estatua",
      "boneco",
    ]) {
      expect(PALAVRAS_DE_PESSOA.has(fora)).toBe(false);
    }
  });
});
