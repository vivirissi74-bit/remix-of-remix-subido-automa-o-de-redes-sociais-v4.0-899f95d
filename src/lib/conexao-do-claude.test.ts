import { describe, expect, it } from "vitest";

import {
  atalhoDaJanelaAnonima,
  AVISO_DA_CONTA_CERTA,
  AVISO_NAO_TERMINOU,
  AVISO_REMOVER_NO_CLAUDE,
  AVISO_REMOVER_NO_CLAUDE_SEM_ADMIN,
  CAMINHO_DO_CONECTOR,
  CAMINHO_DOS_SITES_PERMITIDOS,
  etapaDoClaude,
  ehErroDaAutorizacao,
  linkDaJanelaAnonima,
  NOTA_CONTA_DE_EQUIPE,
  PASSO_DOS_SITES_PERMITIDOS,
  PLUGINS_DO_CLAUDE,
  redeLiberadaPara,
} from "./conexao-do-claude";
import { ONDE_FICA_O_ACESSO_A_REDE } from "./help";

describe("conexão do Claude em 2 passos", () => {
  it("só fica pronto com o conector e o endereço liberado", () => {
    expect(etapaDoClaude(null, null)).toBe("conferindo");
    expect(etapaDoClaude(false, true)).toBe("conectar");
    expect(etapaDoClaude(false, null)).toBe("conectar");
    expect(etapaDoClaude(true, null)).toBe("conferindo");
    expect(etapaDoClaude(true, false)).toBe("liberar");
    expect(etapaDoClaude(true, true)).toBe("pronto");
  });

  it("a confirmação vale só para o endereço confirmado", () => {
    const salvo = { dominio: "abc.supabase.co", em: "2026-11-22T12:00:00Z" };
    expect(redeLiberadaPara(salvo, "abc.supabase.co")).toBe(true);
    // remix com outro endereço: pede de novo
    expect(redeLiberadaPara(salvo, "xyz.supabase.co")).toBe(false);
    expect(redeLiberadaPara(null, "abc.supabase.co")).toBe(false);
    expect(redeLiberadaPara("abc.supabase.co", "abc.supabase.co")).toBe(false);
    expect(redeLiberadaPara(salvo, null)).toBeNull();
  });

  it("caminho com os rótulos do Claude em português, sem os nomes em inglês", () => {
    const textos = [
      ...CAMINHO_DOS_SITES_PERMITIDOS,
      NOTA_CONTA_DE_EQUIPE,
      ONDE_FICA_O_ACESSO_A_REDE,
    ];
    for (const t of textos) {
      expect(t).not.toMatch(
        /Settings|Capabilities|Allowed websites|Manage|Add a website|Use the internet|Organization/,
      );
    }
    const caminho = CAMINHO_DOS_SITES_PERMITIDOS.join(" ");
    for (const rotulo of [
      "Configurações › Recursos",
      "Criar e editar arquivos",
      "Usar a internet ao criar arquivos",
      "Sites permitidos",
      "Gerenciar",
      "Adicionar um site",
      "Adicionar",
    ]) {
      expect(caminho).toContain(rotulo);
      expect(ONDE_FICA_O_ACESSO_A_REDE).toContain(rotulo);
    }
  });

  it("passo 1 pela página Plugins, com Reconectar, rótulos em português", () => {
    expect(PLUGINS_DO_CLAUDE).toBe("https://claude.ai/plugins");
    const caminho = CAMINHO_DO_CONECTOR.join(" ");
    expect(CAMINHO_DO_CONECTOR[0]).toBe(
      "Clique em Conectar ao Claude e, no aviso, em Abrir no Claude: o endereço já vai copiado.",
    );
    for (const rotulo of [
      "Conectar ao Claude",
      "Abrir no Claude",
      "Plugins",
      "Adicionar › Adicionar conector personalizado",
      "Conectar",
      "Autorizar",
      "Seus plugins",
      "Reconectar",
    ]) {
      expect(caminho).toContain(rotulo);
    }
    // o caminho antigo saiu
    expect(caminho).not.toContain("Personalizar");
    for (const t of [
      ...CAMINHO_DO_CONECTOR,
      PASSO_DOS_SITES_PERMITIDOS,
      AVISO_REMOVER_NO_CLAUDE,
      AVISO_REMOVER_NO_CLAUDE_SEM_ADMIN,
      AVISO_DA_CONTA_CERTA.texto,
      AVISO_NAO_TERMINOU,
    ]) {
      expect(t).not.toMatch(
        /Customize|Connectors|Add custom connector|Connect\b|Settings|Reconnect/,
      );
    }
    expect(PASSO_DOS_SITES_PERMITIDOS).toContain("Configurações › Recursos › Sites permitidos");
    expect(AVISO_REMOVER_NO_CLAUDE).toContain("Desconectar o Claude");
  });

  it("janela anônima: link do app publicado e atalho do sistema", () => {
    expect(linkDaJanelaAnonima("https://app.lovable.app", "http://127.0.0.1:8082")).toBe(
      "https://app.lovable.app/conectar-claude",
    );
    // sem publicado, ou prévia do Lovable: fica a aba aberta
    expect(linkDaJanelaAnonima(null, "https://x.lovable.app")).toBe(
      "https://x.lovable.app/conectar-claude",
    );
    expect(
      linkDaJanelaAnonima("https://id-preview--abc.lovable.app", "https://x.lovable.app"),
    ).toBe("https://x.lovable.app/conectar-claude");
    // prévia sem publicado: nenhum link (pediria login no Lovable)
    expect(linkDaJanelaAnonima(null, "https://id-preview--abc.lovable.app")).toBeNull();
    expect(linkDaJanelaAnonima(undefined, "https://abc.lovableproject.com")).toBeNull();
    expect(linkDaJanelaAnonima("https://app.lovable.app", "https://abc.lovableproject.com")).toBe(
      "https://app.lovable.app/conectar-claude",
    );
    const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit Chrome/130";
    const win = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130 Edg/130";
    expect(atalhoDaJanelaAnonima(mac)).toBe("⌘⇧N");
    expect(atalhoDaJanelaAnonima(win)).toBe("Ctrl+Shift+N");
    expect(atalhoDaJanelaAnonima("Mozilla/5.0 (Macintosh) Gecko Firefox/130")).toBe("⌘⇧P");
    expect(atalhoDaJanelaAnonima("Mozilla/5.0 (X11; Linux) Firefox/130")).toBe("Ctrl+Shift+P");
  });

  it("erro na tela só pelos códigos fixos", () => {
    expect(ehErroDaAutorizacao("cliente")).toBe(true);
    expect(ehErroDaAutorizacao("pedido")).toBe(true);
    expect(ehErroDaAutorizacao("qualquer")).toBe(false);
  });
});
