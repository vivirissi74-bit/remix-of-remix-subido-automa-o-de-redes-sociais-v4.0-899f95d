import { describe, expect, it } from "vitest";

import { editBadge, latestEditByJob } from "@/hooks/use-video-edit-badges";
import type { VideoEdit } from "@/hooks/use-video-edit";

const NOW = Date.parse("2026-11-07T12:00:00Z");
const edit = (status: VideoEdit["status"], analysis: VideoEdit["analysis"] = {}) => ({
  status,
  analysis,
});
const pedido = { external: true, request: "corta o começo" };

describe("editBadge", () => {
  it("motor trabalhando vira Editando…", () => {
    for (const status of ["analyzing", "queued", "rendering", "checking"] as const) {
      expect(editBadge(edit(status), NOW)).toEqual({
        kind: "editando",
        label: "Editando…",
        needsPerson: false,
      });
    }
  });

  it("pedido parado na fila espera o Claude da pessoa e sobe na galeria", () => {
    expect(editBadge(edit("suggested", pedido), NOW)).toMatchObject({
      label: "Esperando o seu Claude",
      needsPerson: true,
    });
  });

  it("Claude com a reserva viva está editando; pergunta pede a pessoa", () => {
    const claim = { at: NOW - 60_000, attempts: 1 };
    expect(editBadge(edit("suggested", { ...pedido, claim }), NOW)?.label).toBe("Editando…");
  });

  it("Claude com o arquivo e sem notícia há 20 min: o selo diz o mesmo que o editor, não Editando…", () => {
    const claim = { at: NOW - 25 * 60_000, attempts: 1, render_until: NOW + 3_600_000 };
    const linha = {
      ...edit("suggested", { ...pedido, claim }),
      created_at: new Date(NOW - 3_600_000).toISOString(),
    };
    expect(editBadge(linha, NOW)).toEqual({
      kind: "sem_noticia",
      label: "Sem notícia do seu Claude",
      needsPerson: true,
    });
    // pegou há 5 min: ainda editando
    const viva = { ...claim, at: NOW - 5 * 60_000 };
    expect(editBadge({ ...linha, analysis: { ...pedido, claim: viva } }, NOW)?.label).toBe(
      "Editando…",
    );
  });

  it("a fala do Claude foi a última coisa: o selo chama a pessoa", () => {
    const claim = { at: NOW - 5 * 60_000, attempts: 1, render_until: NOW + 3_600_000 };
    const conversa = [
      {
        de: "claude" as const,
        texto: "A rede bloqueou.",
        em: new Date(NOW - 60_000).toISOString(),
      },
    ];
    const linha = {
      ...edit("suggested", { ...pedido, claim, conversa }),
      created_at: new Date(NOW - 3_600_000).toISOString(),
    };
    expect(editBadge(linha, NOW)).toMatchObject({ kind: "sem_noticia", needsPerson: true });
    expect(editBadge(edit("suggested", { ...pedido, aguardando_pessoa: true }), NOW)).toMatchObject(
      { kind: "pergunta", needsPerson: true },
    );
  });

  it("pronta, falhada, desfeita ou rascunho sem pedido não têm selo", () => {
    expect(editBadge(edit("ready"), NOW)).toBeNull();
    expect(editBadge(edit("failed"), NOW)).toBeNull();
    expect(editBadge(edit("reverted"), NOW)).toBeNull();
    expect(editBadge(edit("suggested", { external: true }), NOW)).toBeNull();
    expect(editBadge(null, NOW)).toBeNull();
  });
});

describe("latestEditByJob", () => {
  const row = (source_id: string, status: VideoEdit["status"], analysis = {}) => ({
    source_id,
    status,
    analysis,
    created_at: "",
  });

  it("fica com a mais nova de cada vídeo (linhas já do mais novo ao mais antigo)", () => {
    const map = latestEditByJob([row("a", "rendering"), row("a", "ready"), row("b", "failed")]);
    expect(map.get("a")?.status).toBe("rendering");
    expect(map.get("b")?.status).toBe("failed");
  });

  it("pula a linha aberta pelo conector sem pedido, como a tela do vídeo", () => {
    const map = latestEditByJob([
      row("a", "suggested", { external: true, origem: "conector" }),
      row("a", "ready"),
    ]);
    expect(map.get("a")?.status).toBe("ready");
  });
});
