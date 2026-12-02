import { beforeEach, describe, expect, it, vi } from "vitest";

const sonnerError = vi.fn();
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: sonnerError }) }));
const abrir = vi.fn();
vi.mock("@/lib/integration-modal", () => ({ openIntegration: (id: string) => abrir(id) }));

const { toast } = await import("./toast");

type Opcoes = { description?: string; action?: { label: string; onClick: () => void } };
const ultimo = () => sonnerError.mock.calls.at(-1) as [string, Opcoes | undefined];

describe("toast de erro com chave de IA recusada", () => {
  beforeEach(() => {
    sonnerError.mockClear();
    abrir.mockClear();
  });

  it("cru ou já traduzido: a frase da chave e o botão Trocar a chave, que abre a integração", () => {
    toast.error("Erro do provider de IA (openai, HTTP 401): chave_expirada");
    const [titulo, opcoes] = ultimo();
    expect(titulo).toBe(
      "A sua chave da OpenAI expirou. Crie uma chave nova no painel da OpenAI e cole em Ajustes › IA.",
    );
    expect(opcoes?.action?.label).toBe("Trocar a chave");
    opcoes?.action?.onClick();
    expect(abrir).toHaveBeenCalledWith("openai");

    toast.error("Não deu para melhorar", { description: titulo });
    expect(ultimo()[1]?.action?.label).toBe("Trocar a chave");
  });

  it("Tentar de novo vira Trocar a chave; outro erro segue com o Tentar de novo", () => {
    toast.retry("Erro do provider de IA (anthropic, HTTP 401): chave_invalida", {
      onRetry: vi.fn(),
    });
    expect(ultimo()[1]?.action?.label).toBe("Trocar a chave");
    toast.retry("A IA está instável agora.", { onRetry: vi.fn() });
    expect(ultimo()[1]?.action?.label).toBe("Tentar de novo");
  });

  it("modelo fora do alcance da chave: sem Tentar de novo (dá no mesmo), a frase diz onde trocar", () => {
    toast.retry("Erro do provider de IA (openai, HTTP 404): sem_acesso_ao_modelo", {
      onRetry: vi.fn(),
    });
    expect(ultimo()[1]?.action).toBeUndefined();
  });

  it("modelo fora do alcance da chave não oferece trocar a chave; ação de quem chamou fica", () => {
    toast.error("Erro do provider de IA (openai, HTTP 404): sem_acesso_ao_modelo");
    expect(ultimo()[1]?.action).toBeUndefined();
    const propria = { label: "Abrir", onClick: vi.fn() };
    toast.error("Erro do provider de IA (openai, HTTP 401): chave_expirada", { action: propria });
    expect(ultimo()[1]?.action).toBe(propria);
  });
});
