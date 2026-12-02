import { afterEach, describe, expect, it } from "vitest";

import { definirCotacao } from "./custo-em-real";
import { humanizeError, motivoDaRevisao } from "./humanize-error";

describe("falta de crédito", () => {
  it.each([
    [
      'Higgsfield: o workspace selecionado na conta conectada está sem créditos. No Higgsfield, troque para o workspace que tem créditos e clique em "Retomar do checkpoint".',
      "no Higgsfield",
    ],
    ["MCP generate_image: out of credits", "no Higgsfield"],
    [
      "Conta do Replicate sem crédito. Adicione crédito em replicate.com/account/billing",
      "no Replicate",
    ],
    ["A HeyGen está sem créditos para este vídeo. Recarregue em app.heygen.com", "no HeyGen"],
    [
      "ElevenLabs: os créditos da conta acabaram antes de gerar a narração. Recarregue o plano.",
      "no ElevenLabs",
    ],
    ['elevenlabs 402: {"detail":"x"}', "no ElevenLabs"],
  ])("%s", (bruto, onde) => {
    expect(humanizeError(bruto)).toBe(
      `Falhou por falta de créditos ${onde}. Para retomar, coloque créditos na conta.`,
    );
  });
});

describe("créditos de API do HeyGen", () => {
  it("diz a causa em vez de mandar trocar a chave", () => {
    expect(
      humanizeError(
        "A HeyGen não conseguiu fazer a tradução: Insufficient credit. This operation requires 'api' credits..",
      ),
    ).toBe("Falhou por falta de créditos no HeyGen. Para retomar, coloque créditos na conta.");
  });
});

describe("limite de contas do Zernio", () => {
  it("diz o limite do plano atual e o que fazer", () => {
    expect(humanizeError("Add a payment method to connect more than 2 accounts.")).toBe(
      "O plano atual do Zernio aceita 2 contas, e esse limite já foi atingido. Para conectar mais, cadastre um meio de pagamento na sua conta do Zernio ou desconecte uma conta aqui.",
    );
  });
  it("402 sem detalhe não fica cru", () => {
    expect(humanizeError("Zernio respondeu 402.")).toMatch(/^O Zernio pediu um plano pago/);
  });
});

describe("nome do botão de retomar", () => {
  it("troca o 'checkpoint' do motor pelo nome do botão", () => {
    expect(
      humanizeError(
        'A voz escolhida não existe mais. Escolha outra em Vozes e clique em "Retomar do checkpoint".',
      ),
    ).toBe(
      'A voz escolhida não existe mais. Escolha outra em Vozes e clique em "Retomar produção".',
    );
  });
});

const BASTIDOR = /juiz|camada|linter|grounding|reescrit/i;

describe("peça reprovada na revisão de qualidade", () => {
  it("rótulo composto do revisor sai e 'hook' vira abertura (Gerar nova versão, 12/11)", () => {
    const texto = humanizeError(
      "reprovada após 2 reescritas: juiz: Camada 2 e Camadas 3-4: Quebra de promessa do gancho. O hook promete '5 sinais', mas o corpo lista apenas quatro.",
    );
    expect(texto).toMatch(/^O texto não passou na revisão de qualidade/);
    expect(texto).toContain("Motivo: Quebra de promessa do gancho.");
    expect(texto).not.toMatch(/Camada|hook/i);
  });

  it("tema fora do público da marca diz o que fazer em vez de 'tente de novo'", () => {
    const texto = humanizeError(
      "reprovada após 2 reescritas: juiz: Público e Persona: A peça fala com gestores de operações sobre IA, violando frontalmente o contrato de voz cujo interlocutor é o tutor de pets.; Camada 6: Distorção da prova central.",
    );
    // app neutro (F4): sem Persona, o próximo passo é dizer o público no tema
    expect(texto).toContain("ficou vago para o público do pedido");
    expect(texto).not.toContain("Persona");
    expect(texto).not.toMatch(/contrato de voz|frontalmente|Tente de novo/);
  });
  const BASE =
    "O texto não passou na revisão de qualidade depois de duas novas tentativas. Tente de novo ou escreva o tema de outro jeito.";

  it("texto cru visto no Criar: sem vocabulário do motor, com o motivo", () => {
    const bruto =
      "reprovada após 2 reescritas: juiz: Camada 6: distorção da prova central. A métrica de que 'noventa e dois por cento dos tutores voltam aqui em trinta dias' refere-se à taxa de retorno ao espaço físico do petshop, mas foi redigida como se validasse a eficácia do banho caseiro (...).; Camada 8: ponte colada. O enredo ensina o manejo da rotina de...";
    const texto = humanizeError(bruto);
    expect(texto).toBe(`${BASE} Motivo: distorção da prova central.`);
    expect(texto).not.toMatch(BASTIDOR);
  });

  it("motivo curto em mais de uma frase entra inteiro", () => {
    expect(
      humanizeError(
        "reprovada após 2 reescritas: juiz: Camada 3: A abertura promete um número. O texto não entrega esse número.; Camada 8: ponte colada",
      ),
    ).toBe(`${BASE} Motivo: A abertura promete um número. O texto não entrega esse número.`);
  });

  it("frase única longa é cortada na palavra, até 140 caracteres", () => {
    const longa = `juiz: Camada 2: ${"a prova usada no texto fala de outro assunto e não sustenta a promessa ".repeat(4)}`;
    const texto = humanizeError(`reprovada após 2 reescritas: ${longa}`);
    const motivo = texto.split("Motivo: ")[1];
    expect(motivo.endsWith("…")).toBe(true);
    expect(motivo.length).toBeLessThanOrEqual(141);
    expect(texto).not.toMatch(BASTIDOR);
  });

  it.each([
    [
      'reprovada após 2 reescritas: linter: channel_limit_chars ("1847/280 chars")',
      "o texto passou do limite de caracteres do formato.",
    ],
    [
      'reprovada após 2 reescritas: linter: banned_words ("revolucionário"); emoji ("🚀") | juiz: Camada 1: gancho fraco',
      "o texto usou uma palavra ou um formato que as regras da marca não permitem.",
    ],
    [
      'reprovada após 3 reescritas: grounding: not_found_in_context ("92% dos tutores")',
      "o texto citou um dado que não está no seu pedido.",
    ],
  ])("regra de escrita e dado sem fonte: %s", (bruto, motivo) => {
    const texto = humanizeError(bruto);
    expect(texto).toContain(`Motivo: ${motivo}`);
    expect(texto).not.toMatch(BASTIDOR);
    expect(texto).not.toMatch(/_|chars/);
  });

  it.each([
    "reprovada após 2 reescritas: auditoria reprovou a peça",
    "reprovada após 2 reescritas: juiz: ",
    "reprovada após 2 reescritas: juiz: Camada 4: o juiz pediu nova reescrita da Camada 5",
    "reprovada após 2 reescritas",
  ])("sem motivo legível, só a frase e o próximo passo: %s", (bruto) => {
    expect(humanizeError(bruto)).toBe(BASE);
  });

  it("conta as tentativas pelo número gravado", () => {
    expect(humanizeError("reprovada após 1 reescrita: juiz: ")).toContain(
      "depois de uma nova tentativa.",
    );
    expect(humanizeError("reprovada após 5 reescritas: juiz: ")).toContain(
      "depois de 5 novas tentativas.",
    );
  });
});

describe("outras falhas da geração de peça", () => {
  it.each([
    [
      "Nenhum canal habilitado na instância. Ative canais em /marca/canais.",
      "Esta criação parou por falta de formato. Escolha um formato no Criar e gere de novo.",
    ],
    [
      "Só o Reel está ligado, e ele é criado em Vídeos. Ative outro canal em /marca/canais.",
      "Vídeo se cria em Vídeos. Para uma peça, escolha um formato no Criar e gere de novo.",
    ],
    [
      "Vídeo não sai do Criar: crie em Vídeos, que publica no Instagram. Aqui, escolha outro formato.",
      "Vídeo não sai do Criar.",
    ],
    [
      "Nenhuma versão ativa de guardrails. Complete o onboarding (ou ative uma versão em /marca) antes de gerar conteúdo.",
      "As regras da marca ainda não estão ativas. Complete essa parte em Marca e gere de novo.",
    ],
    [
      "Nenhuma versão ativa de persona (contrato de voz). Complete o onboarding (ou ative uma versão em /marca) antes de gerar conteúdo.",
      "A voz da marca ainda não está ativa. Complete essa parte em Marca e gere de novo.",
    ],
    [
      "Nenhuma versão ativa de estratégia da marca. Complete o onboarding (ou ative uma versão em /marca) antes de gerar conteúdo.",
      "A estratégia da marca ainda não está ativa. Complete essa parte em Marca e gere de novo.",
    ],
    [
      "O Roteador retornou uma classificação inválida. Tente novamente.",
      "Não conseguimos entender o pedido desta vez. Tente de novo; se repetir, escreva o tema com mais detalhes.",
    ],
    [
      "O Roteador não propôs nenhum ângulo válido. Tente novamente.",
      "Não conseguimos entender o pedido desta vez. Tente de novo; se repetir, escreva o tema com mais detalhes.",
    ],
    [
      "O Gerador retornou um core_content inválido. Tente novamente.",
      "O texto veio incompleto desta vez. Tente de novo.",
    ],
    [
      "O Gerador não retornou os blocos do funil. Tente novamente.",
      "O texto veio incompleto desta vez. Tente de novo.",
    ],
    [
      "Job sem ângulo selecionado — escolha um ângulo para continuar.",
      "Falta escolher o ângulo da peça. Escolha um dos ângulos sugeridos para continuar.",
    ],
    [
      "Job sem classificação — reinicie a geração pelo comando.",
      "Esta geração se perdeu no meio do caminho. Gere de novo em Criar.",
    ],
    [
      "Job sem briefing completo (classificação/ângulo) — reinicie a geração.",
      "Esta geração se perdeu no meio do caminho. Gere de novo em Criar.",
    ],
    [
      "Estado interno inconsistente: judging sem peça/briefing.",
      "Esta geração se perdeu no meio do caminho. Gere de novo em Criar.",
    ],
    [
      "Erro inesperado na geração: Falha ao atualizar generation_jobs: canceling statement due to statement timeout",
      "O serviço demorou demais para responder. Tente de novo em instantes.",
    ],
    [
      "Erro inesperado na geração: Falha ao inserir content_pieces: algo que ninguém previu",
      "Algo falhou do nosso lado. Tente de novo em instantes; se continuar, avise o administrador.",
    ],
    [
      "Erro inesperado na geração: Cannot read properties of undefined (reading 'blocks')",
      "Algo falhou do nosso lado. Tente de novo em instantes; se continuar, avise o administrador.",
    ],
    [
      "Rate limit do provider de IA (lovable-gateway). Tente novamente em instantes.",
      "A IA está recebendo pedidos demais agora. Espere um minuto e tente de novo.",
    ],
    [
      'Erro do provider de IA (openai, HTTP 500): {"error":{"message":"The server had an error"}}',
      "A IA do texto está instável agora. Tente de novo em instantes.",
    ],
    [
      // servidor anterior (texto cru): a tela classifica pelo texto, sem mostrá-lo
      "Erro do provider de IA (openai, HTTP 401): Incorrect API key provided",
      "A sua chave da OpenAI foi recusada: ela é inválida ou foi revogada. Crie uma chave nova no painel da OpenAI e cole em Ajustes › IA.",
    ],
    [
      // 403 que não fala da chave (país não atendido): o provedor pelo nome, sem culpar a chave
      'Erro do provider de IA (openai, HTTP 403): {"error":{"code":"unsupported_country_region_territory"}}',
      "A OpenAI recusou o pedido. Tente de novo; se repetir, escolha outra IA em Ajustes › IA.",
    ],
    [
      "Erro do provider de IA (xai, HTTP 400): sem detalhe",
      "A IA do texto não aceitou o pedido. Tente de novo; se repetir, troque a IA em Ajustes › IA.",
    ],
    [
      "O modelo não retornou JSON válido para o schema solicitado.",
      "A IA respondeu fora do formato esperado. Tente de novo.",
    ],
    [
      "OPENAI_API_KEY não configurada. Cadastre a key BYO em /config/ia (store-secret) ou volte o papel para o driver lovable-gateway.",
      "Falta a chave de API da IA escolhida. Um administrador salva a chave em Ajustes › Integrações ou troca a IA em Ajustes › IA.",
    ],
    [
      "LOVABLE_API_KEY ausente no ambiente da edge function (injetada automaticamente pelo Lovable Cloud com AI Gateway ativo).",
      "A IA inclusa não está disponível nesta conta agora. Avise o administrador.",
    ],
    [
      "Faltam créditos de IA para continuar. Coloque créditos no workspace do Lovable e tente de novo.",
      "Faltam créditos de IA para continuar. Coloque créditos no workspace do Lovable e tente de novo.",
    ],
  ])("%s", (bruto, esperado) => {
    expect(humanizeError(bruto)).toBe(esperado);
  });
});

describe("nome atual das telas", () => {
  it.each([
    [
      "Grok não gera imagem; escolha outro provedor para esta etapa em Config → IA.",
      "Grok não gera imagem; escolha outro provedor para esta etapa em Ajustes › IA.",
    ],
    [
      "Cole a chave do ElevenLabs em Config → Integrações.",
      "Cole a chave do ElevenLabs em Ajustes › Integrações.",
    ],
    [
      'Ative-o em Config → Integrações → Replicate e clique em "Retomar produção".',
      'Ative-o em Ajustes › Integrações › Replicate e clique em "Retomar produção".',
    ],
    [
      "Escolha uma voz em Marca → Vozes (ou troque o ID da voz em Ajustes → Integrações → ElevenLabs).",
      "Escolha uma voz em Marca › Vozes (ou troque o ID da voz em Ajustes › Integrações › ElevenLabs).",
    ],
    [
      "A chave foi recusada. Revise em Config > IA.",
      "A chave foi recusada. Revise em Ajustes › IA.",
    ],
  ])("%s", (bruto, esperado) => {
    expect(humanizeError(bruto)).toBe(esperado);
  });
});

describe("rota crua no texto", () => {
  it("/criar vira o nome da tela no menu (Criar), não Início", () => {
    expect(humanizeError("Gere de novo em /criar.")).toBe("Gere de novo em Criar.");
    expect(humanizeError("Abra /criar para gerar outra peça")).toBe(
      "Abra Criar para gerar outra peça.",
    );
  });
});

describe("mensagens do motor de texto que já estão prontas para a tela", () => {
  it.each([
    "A IA parou antes de terminar a resposta (limite de tamanho). Tente de novo.",
    "A IA devolveu a peça fora do formato combinado. Tente de novo.",
    "Faltam créditos na sua conta da Anthropic. Coloque créditos em console.anthropic.com (Plans & Billing) e tente de novo.",
  ])("passa sem ser reescrita: %s", (texto) => {
    expect(humanizeError(texto)).toBe(texto);
  });

  it("falta de crédito na Anthropic não manda trocar para o Gemini", () => {
    const texto = humanizeError(
      "Faltam créditos na sua conta da Anthropic. Coloque créditos em console.anthropic.com (Plans & Billing) e tente de novo.",
    );
    expect(texto).not.toMatch(/gemini/i);
    expect(texto).not.toMatch(/troque/i);
  });
});

describe("motivoDaRevisao", () => {
  it("tira o rótulo da camada e os termos do motor", () => {
    expect(motivoDaRevisao("Camada 2: o hook promete 5 sinais e o corpo lista 4.")).toBe(
      "a abertura promete 5 sinais e o corpo lista 4.",
    );
  });
  it("nota de corte, inglês e texto vazio não aparecem", () => {
    expect(motivoDaRevisao("Score 7 abaixo da nota de corte do canal (8).")).toBeNull();
    expect(motivoDaRevisao("Rule failed: invalid proof")).toBeNull();
    expect(motivoDaRevisao("")).toBeNull();
    expect(motivoDaRevisao(undefined)).toBeNull();
  });
  it("regra reprovada vira só a nota do revisor", () => {
    expect(
      motivoDaRevisao('Regra "narrativa" reprovada: falta um caso concreto com começo e virada.'),
    ).toBe("falta um caso concreto com começo e virada.");
  });
  it("reticências dentro da citação não cortam a frase", () => {
    expect(
      motivoDaRevisao(
        "Camada 8 duplicada: a frase 'Na próxima reunião com um potencial cliente, faça as quatro perguntas...' aparece duas vezes seguidas. Remova a repetição e mantenha só a versão com a ponte ('Se o atalho está na pergunta...').",
      ),
    ).toBe(
      "a frase 'Na próxima reunião com um potencial cliente, faça as quatro perguntas...' aparece duas vezes seguidas.",
    );
  });
  it("pontuação dentro de parênteses e aspas duplas não fecha a frase", () => {
    expect(
      motivoDaRevisao(
        'Camada 3: o slide 2 repete "Você já tentou? Tente de novo." (ver o slide 1. É igual) sem avançar. Troque o exemplo.',
      ),
    ).toBe(
      'o slide 2 repete "Você já tentou? Tente de novo." (ver o slide 1. É igual) sem avançar. Troque o exemplo.',
    );
  });
  it("primeira frase longa é cortada na palavra, do começo, com reticências", () => {
    const motivo = motivoDaRevisao(
      "Camada 8: a frase 'Na próxima reunião com um potencial cliente, faça as quatro perguntas... e anote cada resposta antes de falar de preço, prazo ou escopo com a pessoa do outro lado da mesa' aparece duas vezes seguidas.",
    );
    expect(motivo).toMatch(/^a frase 'Na próxima reunião/);
    expect(motivo).toMatch(/[^\s,;:]…$/);
    expect(motivo!.length).toBeLessThanOrEqual(141);
  });
  it("separadores do motor dentro da citação são texto", () => {
    expect(
      motivoDaRevisao("Camada 2: a frase 'isso | aquilo...' aparece duas vezes. Remova."),
    ).toBe("a frase 'isso | aquilo...' aparece duas vezes. Remova.");
    expect(
      motivoDaRevisao("Camada 2: a frase 'veja; Camada 3 está ok...' aparece duas vezes. Remova."),
    ).toBeNull(); // sobra "Camada" no texto: termo do motor não vai para a tela
    expect(
      motivoDaRevisao("Camada 2: o slide repete (ver; Camada 3) a abertura. Troque o exemplo."),
    ).toBeNull();
    expect(
      motivoDaRevisao("Camada 2: a frase 'veja; camadas 3 de tinta...' some. Remova a frase."),
    ).toBeNull();
  });
  it("item único não é cortado no ' | ' fora de citação", () => {
    expect(motivoDaRevisao("Camada 2: o texto mistura preço | prazo sem explicar.")).toBe(
      "o texto mistura preço | prazo sem explicar.",
    );
  });
  it("o resumo do motor ainda é cortado na primeira falha e na primeira camada", () => {
    expect(
      humanizeError(
        "reprovada após 2 reescritas: juiz: Camada 6: a frase 'um | dois...' repete; Camada 8: falta a ponte | linter: regra",
      ),
    ).toMatch(/Motivo: a frase 'um \| dois\.\.\.' repete\.$/);
  });
  it("contrato de voz vira voz da marca com o artigo certo", () => {
    expect(
      motivoDaRevisao("A voz não segue o contrato da marca: ajuste o tom ao contrato de voz."),
    ).toBe("A voz não segue o contrato da marca: ajuste o tom à voz da marca.");
    expect(motivoDaRevisao("Camada 5: o texto foge do contrato de voz.")).toBe(
      "o texto foge da voz da marca.",
    );
    expect(motivoDaRevisao("Camada 5: O contrato de voz pede frases curtas.")).toBe(
      "A voz da marca pede frases curtas.",
    );
    expect(motivoDaRevisao("Camada 5: falta o que está no contrato de voz.")).toBe(
      "falta o que está na voz da marca.",
    );
    expect(motivoDaRevisao("Camada 5: o texto ignora contrato de voz e regras.")).toBe(
      "o texto ignora voz da marca e regras.",
    );
  });
  it("regra reprovada sem nota não aparece", () => {
    expect(motivoDaRevisao('Regra "prova" reprovada.')).toBeNull();
    expect(motivoDaRevisao('Regra "prova" reprovada')).toBeNull();
    expect(motivoDaRevisao('Regra "prova" reprovada:')).toBeNull();
  });
  it("aspa ou parêntese sem par: o texto volta a sair em frases inteiras", () => {
    expect(
      motivoDaRevisao(
        "Camada 4: a frase 'Na próxima reunião aparece duas vezes seguidas. Remova a repetição e mantenha só a versão que tem a ponte para a oferta no fim do slide. Depois confira o fecho da peça inteira.",
      ),
    ).toBe("a frase 'Na próxima reunião aparece duas vezes seguidas.");
    expect(
      motivoDaRevisao(
        "Camada 4: o slide 2 (o da promessa repete a abertura. Troque o exemplo por um caso real da marca, com número e contexto, para a pessoa ver o resultado. Depois confira o fecho.",
      ),
    ).toBe("o slide 2 (o da promessa repete a abertura.");
  });
  it("apóstrofo no meio da palavra não abre nem fecha citação", () => {
    expect(
      motivoDaRevisao("Camada 4: o texto cita a caixa d'água sem explicar. Falta o porquê."),
    ).toBe("o texto cita a caixa d'água sem explicar. Falta o porquê.");
  });
});

describe("conta do provedor sem saldo", () => {
  it("OpenAI sem saldo: diz onde pôr crédito, não que a IA está ocupada", () => {
    const texto = humanizeError(
      "A conta do provedor de IA (openai) ficou sem saldo. Coloque crédito na conta dele e tente de novo.",
    );
    expect(texto).toBe(
      "Falhou por falta de créditos na OpenAI. Para retomar, coloque créditos na conta.",
    );
  });

  it("outro provedor sem saldo: sem rótulo de bastidor e sem oferecer outro provedor", () => {
    const texto = humanizeError(
      "A conta do provedor de IA (algum-rotulo) ficou sem saldo. Coloque crédito na conta dele e tente de novo.",
    );
    expect(texto).toBe(
      "Falhou por falta de créditos na conta da IA. Para retomar, coloque créditos na conta.",
    );
    expect(texto).not.toContain("algum-rotulo");
  });
});

describe("teto de vídeos em produção", () => {
  it("troca a mensagem do gatilho pela frase com o próximo passo", () => {
    expect(
      humanizeError("já existem 3 produções ativas — aguarde ou cancele antes de criar outra"),
    ).toMatch(/^Já há 3 vídeos em produção/);
  });
});

describe("teto de vídeos em produção, com a contagem do banco", () => {
  it("usa o número que o gatilho mandou", () => {
    expect(humanizeError("já existem 4 produções ativas — aguarde")).toMatch(/^Já há 4 vídeos/);
  });
});

describe("limite de avatares da HeyGen", () => {
  it("diz o que fazer em vez de 'algo falhou'", () => {
    expect(
      humanizeError('HeyGen 400: {"error":{"code":"resource_limit_reached","message":"limit"}}'),
    ).toMatch(/limite do plano/);
  });
});

describe("clone de vídeo da HeyGen: o motivo do servidor chega inteiro à tela", () => {
  const GENERIC = /Algo falhou do nosso lado/;
  it("limite do plano, vídeo recusado, envio, tempo e falha do servidor não viram frase genérica", () => {
    const casos: [string, string][] = [
      [
        "A sua conta da HeyGen chegou ao limite de clones de vídeo do plano. Apague em app.heygen.com um avatar de vídeo que você não usa mais, ou suba de plano, e envie o vídeo de novo.",
        "heygen_limit",
      ],
      [
        "A HeyGen não aceitou este vídeo para o clone. Resposta da HeyGen: The request failed: invalid video file. Confira o vídeo (MP4, de 15 s a 10 min, só você falando para a câmera) e envie de novo.",
        "heygen_error",
      ],
      [
        "A HeyGen não aceitou o pedido. Resposta da HeyGen: You have reached the limit of the plan.",
        "heygen_error",
      ],
      [
        "O envio do vídeo para a HeyGen falhou no meio do caminho. Envie o vídeo de novo; se repetir, exporte em qualidade menor.",
        "upload_failed",
      ],
      [
        'A HeyGen não respondeu e não deu para confirmar se o clone foi criado. Antes de enviar de novo, abra app.heygen.com e veja se o avatar "Dan" apareceu: se apareceu, apague-o lá (ele ocupa uma vaga do plano) e envie o vídeo de novo em alguns minutos.',
        "heygen_unconfirmed",
      ],
      [
        "O envio do vídeo para a HeyGen demorou demais e foi interrompido; nada foi criado. Envie de novo; se repetir, exporte o vídeo em qualidade menor (cerca de 2 min).",
        "upload_failed",
      ],
      [
        "A HeyGen não aceitou este vídeo para o clone (código 422) e não disse o motivo. Confira o vídeo (MP4, de 15 s a 10 min, só você falando para a câmera) e envie de novo.",
        "heygen_error",
      ],
      [
        "A HeyGen não aceitou o pedido (código 400) e não disse o motivo. Tente de novo; se repetir, confira a conta em app.heygen.com.",
        "heygen_error",
      ],
      [
        "A HeyGen está recebendo pedidos demais desta conta agora; o clone não foi criado. Espere um minuto e envie o vídeo de novo.",
        "heygen_busy",
      ],
      [
        "A sua conta da HeyGen não tem crédito ou plano para criar o clone de vídeo. Confira o plano e o saldo em app.heygen.com e envie o vídeo de novo.",
        "heygen_plan",
      ],
      [
        "O clone não foi criado: o servidor do app falhou ao preparar o envio. Envie o vídeo de novo; se repetir, avise o administrador.",
        "twin_failed",
      ],
    ];
    for (const [mensagem, codigo] of casos) {
      expect(humanizeError(mensagem, codigo)).not.toMatch(GENERIC);
      expect(humanizeError(mensagem, codigo)).toBe(mensagem);
    }
  });
  it("a frase antiga do servidor, só com o inglês da HeyGen, era trocada pela genérica", () => {
    expect(
      humanizeError("A HeyGen recusou o pedido: You have reached the limit of the plan."),
    ).toMatch(GENERIC);
  });
});

describe("falha do lote de fotos", () => {
  it("sem o botão Tentar de novo na tela (semProximo), a frase não manda clicar nele", async () => {
    const { falhaDasFotos } = await import("@/lib/humanize-error");
    expect(
      falhaDasFotos(
        "Falha ao gerar 4 de 4 foto(s) — regenere os slides que faltaram.",
        "Erro do provider de IA (lovable-gateway, HTTP 503): {}",
        { semProximo: true },
      ),
    ).toBe("O serviço de imagem ficou indisponível agora.");
    expect(
      falhaDasFotos(
        "Falha ao gerar 2 de 4 foto(s).",
        "Erro do provider de IA (openai, HTTP 429): {}",
        {
          semProximo: true,
        },
      ),
    ).toBe("O serviço de imagem pediu uma pausa.");
    expect(
      falhaDasFotos("Falha ao gerar 1 de 4 foto(s) — regenere os slides que faltaram.", undefined, {
        semProximo: true,
      }),
    ).toBe("Falha ao gerar 1 de 4 foto(s).");
    expect(falhaDasFotos(null, null, { semProximo: true })).toBe("Algumas fotos falharam.");
    // sem a opção, segue terminando no próximo passo
    expect(falhaDasFotos(null, null)).toBe(
      "Algumas fotos falharam. Próximo: clique em Tentar de novo.",
    );
  });

  it("faltouChaveDaIa reconhece o erro de chave não salva do servidor", async () => {
    const { faltouChaveDaIa } = await import("@/lib/humanize-error");
    expect(
      faltouChaveDaIa(
        "OPENAI_API_KEY não configurada. Cadastre a key BYO em /config/ia (store-secret) ou volte o papel para o driver lovable-gateway.",
      ),
    ).toBe(true);
    expect(faltouChaveDaIa("Falha ao gerar 1 de 4 foto(s).")).toBe(false);
    expect(faltouChaveDaIa(null)).toBe(false);
    expect(faltouChaveDaIa(undefined)).toBe(false);
  });

  it("serviço fora do ar (503 do gateway): diz a causa e o próximo passo", async () => {
    const { falhaDasFotos } = await import("@/lib/humanize-error");
    const frase = falhaDasFotos(
      "Falha ao gerar 4 de 4 foto(s) — regenere os slides que faltaram.",
      'Erro do provider de IA (lovable-gateway, HTTP 503): {"error":{"message":"Service temporarily unavailable","type":"upstream_error"}}',
    );
    expect(frase).toBe(
      "O serviço de imagem ficou indisponível agora. Próximo: clique em Tentar de novo em alguns minutos.",
    );
  });

  it("429 pede pausa; sem detalhe vale a frase do lote; sem nada, o padrão", async () => {
    const { falhaDasFotos } = await import("@/lib/humanize-error");
    expect(
      falhaDasFotos(
        "Falha ao gerar 2 de 4 foto(s).",
        "Erro do provider de IA (openai, HTTP 429): {}",
      ),
    ).toMatch(/pediu uma pausa/);
    expect(
      falhaDasFotos("Falha ao gerar 1 de 4 foto(s) — regenere os slides que faltaram.", undefined),
    ).toBe("Falha ao gerar 1 de 4 foto(s). Próximo: clique em Tentar de novo.");
    expect(falhaDasFotos(null, null)).toMatch(/Tentar de novo/);
  });

  it("causa própria do lote (sem crédito) vale mais que o detalhe do primeiro slide", async () => {
    const { falhaDasFotos, humanizeError } = await import("@/lib/humanize-error");
    const causa = "Sem crédito na conta da OpenAI. Coloque crédito e tente de novo.";
    expect(falhaDasFotos(causa, "Erro do provider de IA (lovable-gateway, HTTP 503): {}")).toBe(
      humanizeError(causa),
    );
  });

  it("recusa da IA de Imagem: frase genérica com o próximo passo, no lote e na resposta da função", async () => {
    const { falhaDasFotos, humanizeError } = await import("@/lib/humanize-error");
    const recusa =
      "A IA de Imagem não aceitou este pedido. Próximo: tente de novo; se repetir, descreva a foto de outro jeito.";
    // a frase do servidor chega inteira à tela, com ou sem o código do envelope
    expect(humanizeError(recusa)).toBe(recusa);
    expect(humanizeError(recusa, "image_refused")).toBe(recusa);
    // no lote de fotos ela é a causa: não vira "serviço indisponível" nem ganha outro próximo passo
    expect(falhaDasFotos(recusa, undefined)).toBe(recusa);
    expect(falhaDasFotos(recusa, "Erro do provider de IA (lovable-gateway, HTTP 503): {}")).toBe(
      recusa,
    );
  });

  it("402 e 429 da IA de imagem: créditos e limite por minuto têm frase própria com o próximo passo", async () => {
    const { falhaDasFotos, humanizeError } = await import("@/lib/humanize-error");
    // 402 do gateway incluso: o lote para com esta frase do servidor
    const semCreditos =
      "Faltam créditos de IA para continuar. Coloque créditos no workspace do Lovable e tente de novo.";
    expect(falhaDasFotos(semCreditos, undefined)).toBe(semCreditos);
    // 429 (limite por minuto): a frase que o lote grava, e a tradução do erro cru
    const ocupada = "A IA de imagem está ocupada agora. Tente de novo em um minuto.";
    expect(falhaDasFotos(ocupada, undefined)).toBe(ocupada);
    expect(
      humanizeError(
        "Rate limit do provider de IA (lovable-gateway). Tente novamente em instantes.",
      ),
    ).toBe("A IA está recebendo pedidos demais agora. Espere um minuto e tente de novo.");
  });

  it("legenda que não encurtou: a frase do servidor chega inteira, com o exemplo entre aspas", async () => {
    const { humanizeError } = await import("@/lib/humanize-error");
    const frase =
      "A legenda não ficou mais curta. Próximo: peça de novo com o tamanho que você quer, por exemplo “até 400 caracteres”.";
    expect(humanizeError(frase)).toBe(frase);
    const naoCoube =
      "A legenda não coube em 400 caracteres: saiu com 450. Próximo: peça de novo com um tamanho maior ou diga o que pode sair do texto.";
    expect(humanizeError(naoCoube)).toBe(naoCoube);
  });
});

describe("teto de gasto do mês em real (20/11)", () => {
  afterEach(() => definirCotacao(null));

  const doMotor =
    'O teto de gasto com vídeo deste mês (US$ 100.00) já foi usado (US$ 100.37). Um administrador pode aumentar o teto em Ajustes; depois clique em "Retomar produção".';

  it("com a cotação do dia, os valores do servidor saem em real", () => {
    definirCotacao({ valor: 5.42, data: new Date().toISOString().slice(0, 10) });
    expect(humanizeError(doMotor)).toBe(
      'O teto de gasto com vídeo deste mês (R$ 542,00) já foi usado (R$ 544,01). Um administrador pode aumentar o teto em Ajustes; depois clique em "Retomar produção".',
    );
    expect(
      humanizeError(
        "Este lote (US$ 3.36) passaria do teto mensal de US$ 100.00 (já usados US$ 98.10). Um administrador pode ajustar em Ajustes.",
        "video_budget_exhausted",
      ),
    ).toBe(
      "Este lote (R$ 18,21) passaria do teto mensal de R$ 542,00 (já usados R$ 531,70). Um administrador pode ajustar em Ajustes.",
    );
  });

  it("sem a cotação, fica em dólar, com vírgula", () => {
    expect(humanizeError(doMotor)).toContain("(US$ 100,00) já foi usado (US$ 100,37)");
  });
});
