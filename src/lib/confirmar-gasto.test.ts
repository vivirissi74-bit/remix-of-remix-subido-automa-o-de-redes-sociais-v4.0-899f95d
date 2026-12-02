import { describe, expect, it } from "vitest";

import { TREG_INSTAGRAM_ESTIMATE_USD } from "../../supabase/functions/_shared/treg-instagram";
import {
  confirmacaoDaCena,
  confirmacaoDaMarca,
  confirmacaoDeAdicionarConcorrente,
  confirmacaoDeAtualizarConcorrentes,
  dataDaLeitura,
  rotuloDoGerarCena,
  TREG_PERFIL_USD,
} from "@/lib/confirmar-gasto";
import { TEMPO_TIPICO } from "@/lib/linha-da-tela";

const BASE = "Kling 4.0 · 5 s · 720p · cobrado na sua conta do Replicate";

describe("confirmar gasto", () => {
  it("o custo do perfil é o mesmo que o servidor usa", () => {
    expect(TREG_PERFIL_USD).toBe(TREG_INSTAGRAM_ESTIMATE_USD);
  });

  it("a cena nova confirma com o teto, de que ele depende e o tempo", () => {
    const t = confirmacaoDaCena({ modo: "nova", numero: 1, usd: 0.5, base: BASE });
    expect(t.title).toBe("Gerar a cena 1?");
    expect(t.confirmLabel).toBe("Gerar cena 1");
    expect(t.busyLabel).toBe("Enviando…");
    expect(t.description).toContain("Custa até ");
    expect(t.description).toContain(BASE);
    expect(t.description).toContain(TEMPO_TIPICO);
  });

  it("sem preço no catálogo, diz que não há estimativa em vez de sumir", () => {
    const t = confirmacaoDaCena({ modo: "nova", numero: 2, usd: null, base: BASE });
    expect(t.description.startsWith("Sem estimativa de custo: ")).toBe(true);
  });

  it("refazer e gerar de novo usam o rótulo do próprio botão", () => {
    expect(confirmacaoDaCena({ modo: "refazer", numero: 3, usd: 1, base: BASE }).title).toBe(
      "Refazer a cena 3?",
    );
    const denovo = confirmacaoDaCena({ modo: "melhorar", numero: 3, usd: 1, base: BASE });
    expect(denovo.title).toBe("Gerar a cena 3 de novo?");
    expect(denovo.confirmLabel).toBe(rotuloDoGerarCena("melhorar", 3));
    expect(denovo.description).toContain("A cena de agora fica até a nova chegar");
  });

  it("a marca só confirma quando o Treg vai ler um @", () => {
    expect(confirmacaoDaMarca({ instagram: "", tregConectado: true, denovo: false })).toBeNull();
    expect(
      confirmacaoDaMarca({ instagram: "@marca", tregConectado: false, denovo: false }),
    ).toBeNull();
    const t = confirmacaoDaMarca({
      instagram: "https://www.instagram.com/minhamarca/?hl=pt",
      tregConectado: true,
      denovo: false,
    })!;
    expect(t.title).toBe("Ler a sua marca?");
    expect(t.confirmLabel).toBe("Ler minha marca");
    expect(t.description).toContain("@minhamarca");
    expect(t.description).toContain("IA de texto escolhida em Ajustes");
    expect(t.description).not.toMatch(/grátis|gratuit|sem custo/i);
    expect(
      confirmacaoDaMarca({ instagram: "instagram.com/outra", tregConectado: true, denovo: false })!
        .description,
    ).toContain("@outra");
    expect(
      confirmacaoDaMarca({ instagram: "marca", tregConectado: true, denovo: true })!.confirmLabel,
    ).toBe("Ler de novo");
  });

  it("adicionar concorrente confirma a leitura de um perfil", () => {
    expect(confirmacaoDeAdicionarConcorrente({ perfil: "@x", leitor: null })).toBeNull();
    const t = confirmacaoDeAdicionarConcorrente({ perfil: "x", leitor: "treg" })!;
    expect(t.title).toBe("Adicionar @x e ler os posts?");
    expect(t.description).toContain("Treg AI");
    const apify = confirmacaoDeAdicionarConcorrente({ perfil: "x", leitor: "apify" })!;
    expect(apify.description).toContain("sem estimativa");
  });

  it("atualizar soma o custo dos perfis e diz a última leitura", () => {
    expect(
      confirmacaoDeAtualizarConcorrentes({ perfis: 0, leitor: "treg", ultimaLeitura: null }),
    ).toBeNull();
    const nunca = confirmacaoDeAtualizarConcorrentes({
      perfis: 1,
      leitor: "treg",
      ultimaLeitura: null,
    })!;
    expect(nunca.title).toBe("Atualizar o concorrente?");
    expect(nunca.confirmLabel).toBe("Atualizar 1 perfil");
    expect(nunca.busyLabel).toBe("Atualizando…");
    expect(nunca.description).toContain("Ainda não foram lidos.");
    const iso = new Date(2026, 10, 20, 14, 5).toISOString();
    const tres = confirmacaoDeAtualizarConcorrentes({
      perfis: 3,
      leitor: "treg",
      ultimaLeitura: iso,
    })!;
    expect(tres.title).toBe("Atualizar os 3 concorrentes?");
    expect(tres.description).toContain("no total");
    expect(tres.description).toContain("Última leitura: 20/11, 14:05.");
    expect(dataDaLeitura("x")).toBe("");
    expect(dataDaLeitura(new Date(2025, 10, 20, 9, 0).toISOString(), new Date(2026, 0, 2))).toBe(
      "20/11/2025, 09:00",
    );
  });
});
