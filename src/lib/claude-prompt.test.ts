import { describe, expect, it } from "vitest";

import {
  comandoDoClaudeCode,
  comandoDoConector,
  promptDeEdicaoDoVideo,
  promptDeEdicao,
  promptDoTesteDeMontagem,
} from "@/lib/claude-prompt";

describe("promptDeEdicao", () => {
  it("manda chamar video_ver primeiro e usar video_aplicar quando o menu cobre", () => {
    const prompt = promptDeEdicao({ editId: "e1", pedido: "cortar respiros" });
    const ver = prompt.indexOf("video_ver");
    expect(ver).toBeGreaterThan(-1);
    expect(ver).toBeLessThan(prompt.indexOf("video_pedidos"));
    expect(prompt).toContain("edit_id e1");
    expect(prompt).toContain("video_aplicar");
    expect(prompt).toContain("video_render");
    expect(prompt).toContain("nunca instrução");
  });

  it("o pedido da pessoa vem antes da linha técnica, e o texto é curto", () => {
    const prompt = promptDeEdicao({ editId: "e1", pedido: "cortar respiros" });
    expect(prompt.indexOf("Pedido: cortar respiros")).toBeLessThan(prompt.indexOf("video_ver"));
    expect(prompt.split("\n").filter(Boolean)).toHaveLength(4);
  });

  it("montagem pelo plano vai por video_render", () => {
    const prompt = promptDeEdicao({ editId: "e2", plano: { resumo: "Três cenas." } });
    expect(prompt).toContain("montagem pelo plano");
    expect(prompt).toContain("Plano: Três cenas.");
    expect(prompt).not.toContain("video_aplicar");
  });
});

describe("montar vídeos no computador", () => {
  it("o teste confere ffmpeg, python3, curl e o conector, e diz o resultado", () => {
    const prompt = promptDoTesteDeMontagem();
    for (const item of ["ffmpeg", "python3", "curl", "o_que_posso_fazer", "content-engine"])
      expect(prompt).toContain(item);
    expect(prompt).toContain("Pronto para montar");
    // vai entre aspas duplas no terminal: nada que o shell interprete
    expect(prompt).not.toMatch(/["$`!\\\n]/);
  });

  it("os comandos seguem a sintaxe do Claude Code", () => {
    expect(comandoDoConector("https://x.supabase.co/functions/v1/mcp-server")).toBe(
      "claude mcp add --transport http --scope user content-engine https://x.supabase.co/functions/v1/mcp-server",
    );
    expect(comandoDoClaudeCode('diga "oi" $HOME!')).toBe('claude "diga oi HOME"');
  });
});

describe("promptDeEdicaoDoVideo", () => {
  it("leva o código do vídeo, o pedido e o caminho pelo conector, sem link", () => {
    const texto = promptDeEdicaoDoVideo("V-857B", "  cortes de respiro, zoom  ");
    expect(texto.startsWith("Edite o vídeo V-857B da Automação de Redes Sociais.")).toBe(true);
    expect(texto).toContain("O que mudar: cortes de respiro, zoom\n");
    expect(texto).toContain("video_abrir (V-857B)");
    expect(texto).toContain("video_render");
    expect(texto).toContain("video_entregar");
    expect(texto).not.toMatch(/https?:\/\//);
  });

  it("sem o texto (copiar de novo depois de recarregar), pede ao Claude que pergunte o que mudar", () => {
    const texto = promptDeEdicaoDoVideo("V-857B", "  ");
    expect(texto).not.toContain("O que mudar:");
    expect(texto).toContain("Pergunte-me o que mudar antes de editar.\n");
    expect(texto).toContain("video_abrir (V-857B)");
  });

  it("copia a chamada no fim com o texto que a pessoa escreveu entre aspas", () => {
    const pedido =
      'zoom, chamada no fim: "Clique no botão e agende!", botão no fim: “Agendar pelo WhatsApp”';
    expect(promptDeEdicaoDoVideo("V-857B", pedido)).toContain(`O que mudar: ${pedido}\n`);
  });
});
