import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { ADMIN_ITEMS, NAV_ITEMS } from "@/components/app-nav";

import {
  buscarAjuda,
  buscarDuvidas,
  DUVIDAS,
  HELP,
  ROTAS_SO_ADMIN,
} from "../../supabase/functions/_shared/help-content";

// A ajuda é lida pela página Ajuda e pelo assistente: estes testes seguram o
// texto preso ao app de verdade (rotas, menu, papéis) e ao formato que a
// página desenha.

const RAIZ = resolve(__dirname, "../..");
const MENU = [...NAV_ITEMS, ...ADMIN_ITEMS];

function rotaExiste(rota: string): boolean {
  const base = resolve(RAIZ, "src/routes/_app", rota === "/" ? "" : rota.slice(1));
  return [
    rota === "/" ? resolve(base, "index.tsx") : `${base}.tsx`,
    resolve(base, "index.tsx"),
    resolve(base, "route.tsx"),
  ].some((arquivo) => existsSync(arquivo));
}

function textos(): string[] {
  return [
    ...HELP.flatMap((h) => [h.menu, h.caminho ?? "", h.resumo, ...h.passos, ...h.erros]),
    ...DUVIDAS.flatMap((d) => [d.pergunta, d.resposta]),
  ];
}

describe("help-content", () => {
  it("toda entrada aponta uma tela que existe", () => {
    for (const h of HELP) expect(rotaExiste(h.rota), h.rota).toBe(true);
    expect(new Set(HELP.map((h) => h.rota)).size).toBe(HELP.length);
  });

  it("menu é um item do menu lateral e o caminho começa nele", () => {
    const titulos = MENU.map((item) => item.title);
    for (const h of HELP) {
      expect(titulos, h.rota).toContain(h.menu);
      if (h.caminho) expect(h.caminho.startsWith(`${h.menu} › `), h.rota).toBe(true);
    }
    // todo item do menu tem ajuda, menos a própria Ajuda
    for (const item of MENU.filter((i) => i.to !== "/ajuda")) {
      expect(
        HELP.some((h) => h.menu === item.title && !h.caminho),
        item.title,
      ).toBe(true);
    }
  });

  it("subitens do menu têm entrada com o mesmo nome", () => {
    for (const item of MENU) {
      for (const filho of item.children ?? []) {
        const entrada = HELP.find((h) => h.rota === filho.to);
        expect(entrada?.caminho, filho.to).toBe(`${item.title} › ${filho.title}`);
      }
    }
  });

  it("telas de administrador ficam marcadas", () => {
    expect(ROTAS_SO_ADMIN).toEqual(expect.arrayContaining(["/config", "/automacao"]));
    // todo usuário logado gera e edita vídeo (decisão D3, 07/11/2026)
    expect(ROTAS_SO_ADMIN).not.toContain("/videos");
    expect(ROTAS_SO_ADMIN).not.toContain("/videos/novo");
    for (const h of HELP.filter((x) => ADMIN_ITEMS.some((i) => i.title === x.menu))) {
      expect(h.admin, h.rota).toBe(true);
    }
  });

  it("todo erro vem como “sintoma: o que fazer”", () => {
    for (const h of HELP) {
      for (const erro of h.erros) expect(erro.indexOf(": "), erro).toBeGreaterThan(0);
    }
  });

  it("não promete o que o app não tem nem usa nome antigo", () => {
    const antigos = [
      /dashboard/i,
      /\bconfig\b/i,
      /criar peça/i,
      /hashtag/i,
      /google drive/i,
      /\bdrive\b/i,
      // o claude.ai trocou Personalizar › Conectores por Plugins (24/11/2026)
      /Personalizar › Conectores/,
      // a rotina do Claude saiu (D2) e o Higgsfield não pede chave (D1)
      /rotina do claude/i,
      /chave do higgsfield/i,
    ];
    for (const texto of textos()) {
      for (const termo of antigos) expect(texto, texto).not.toMatch(termo);
    }
  });

  it("texto de tela usa › nos caminhos, nunca seta nem travessão", () => {
    for (const texto of textos()) {
      expect(texto, texto).not.toMatch(/→|—/);
    }
  });

  it("diz o que as telas fazem hoje", () => {
    const tudo = textos().join("\n");
    // app neutro (F4): onboarding em 3 passos, sem leitura da marca
    expect(tudo).toMatch(/3 passos: Conexões, Criar e Publicar/);
    expect(tudo).not.toMatch(/Sua marca|Marca pronta|leitura da marca/);
    // modelo de referência: lugar de imagem reservado e melhorar o slide
    expect(tudo).toMatch(/lugar de imagem/);
    expect(tudo).toMatch(/o espaço fica reservado/);
    expect(tudo).toMatch(/O que você quer melhorar neste slide\?/);
    // Vídeos: o pedido copiado leva o código do vídeo
    expect(tudo).toMatch(/V-3F9A/);
    // os atalhos de chamada no fim e o texto entre aspas que a pessoa troca
    expect(tudo).toMatch(/Chamada no fim, Agende no WhatsApp/);
    expect(tudo).toMatch(/troque o texto entre aspas/);
    // acesso: convidado cria a senha; integração pode ser desconectada
    expect(tudo).toMatch(/cria a senha/);
    expect(tudo).toMatch(/“Desconectar”/);
    expect(tudo).not.toMatch(/meta de espaço/);
    // vídeo de cenas cena a cena (18/11): narração com ou sem, duração no limite do modelo
    expect(tudo).toMatch(/“Vídeo de cenas” é feito cena a cena/);
    expect(tudo).toMatch(/“Sem narração” faz a cena sem voz, sem o som do modelo e sem legenda/);
    expect(tudo).toMatch(/40 s virou 15 s/);
    // "Escrever a cena" e "Escrever a fala" (Lote 2, 18/11): a cena montada no campo, a fala da cena
    expect(tudo).toMatch(/clique em “Escrever a cena”: a IA de Texto monta a cena ali mesmo/);
    expect(tudo).toMatch(/“Voltar à minha ideia”/);
    expect(tudo).toMatch(/“Encurtar a cena”/);
    expect(tudo).toMatch(/“Escrever a fala” escreve a narração a partir do que a cena mostra/);
    expect(tudo).not.toMatch(/a cena do vídeo de cenas, a ideia/);
    expect(tudo).not.toMatch(/Vídeo de cenas com narração/);
    // narração sem a conta conectada: a saída de um clique
    expect(tudo).toMatch(/“A narração usa a ElevenLabs, que ainda não está conectada”/);
    // o hub não mostra modelo no "Vídeo de cenas": ele é escolhido em cada cena
    expect(tudo).toMatch(
      /No “Vídeo de cenas”, o modelo, a duração e a narração ficam para cada cena/,
    );
  });

  it("a busca acha a tela e a dúvida certas", () => {
    expect(buscarAjuda("como publico uma peça agendada")[0]?.rota).toBe("/biblioteca");
    expect(buscarAjuda("gatilho todo dia")[0]?.rota).toBe("/automacao");
    // o Contexto saiu (23/11/2026): "acervo" leva à Marca, que diz que ele não existe mais
    expect(buscarAjuda("onde fica o acervo")[0]?.rota).toBe("/marca");
    expect(buscarDuvidas("quanto estou gastando")[0]?.pergunta).toBe("Quanto estou gastando?");
    expect(buscarAjuda("montar video no computador ffmpeg")[0]?.rota).toBe("/config");
    expect(buscarAjuda("cinema studio higgsfield")[0]?.rota).toBe("/videos/novo");
    expect(buscarAjuda("duracao da cena")[0]?.rota).toBe("/videos/novo");
    expect(buscarAjuda("sem narracao").map((h) => h.rota)).toContain("/videos/novo");
    expect(buscarAjuda("escrever a cena")[0]?.rota).toBe("/videos/novo");
    expect(buscarAjuda("lugar de imagem do mascote")[0]?.rota).toBe("/modelos");
    expect(buscarAjuda("codigo do video para o claude editar")[0]?.rota).toBe("/videos");
    expect(buscarDuvidas("fui convidado como entro")[0]?.pergunta).toBe(
      "Fui convidado. Como entro?",
    );
    expect(buscarDuvidas("desconectar integracao")[0]?.pergunta).toBe(
      "Como desconecto uma integração?",
    );
    // conectar o Claude (Lote 67): o erro do claude.ai leva à dúvida da conta certa
    expect(buscarDuvidas("o claude mostrou erro ao conectar")[0]?.pergunta).toBe(
      "O Claude mostrou erro ao conectar.",
    );
    expect(buscarAjuda("")).toEqual([]);
  });
});
