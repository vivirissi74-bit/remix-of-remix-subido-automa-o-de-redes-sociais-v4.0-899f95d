import { Copy, Terminal } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SuccessCheck } from "@/components/ui/feedback";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useEnderecoDoConector } from "@/hooks/use-mcp-tokens";
import {
  comandoDoClaudeCode,
  comandoDoConector,
  NOME_DO_CONECTOR,
  promptDoTesteDeMontagem,
} from "@/lib/claude-prompt";
import { CONECTOR_SEM_ENDERECO } from "@/lib/endereco-da-instancia";
import { toast } from "@/lib/toast";

// ---------------------------------------------------------------------------
// Montar vídeos no seu computador (D4, 07/11/2026). Sem o login do Higgsfield,
// quem monta e legenda o vídeo de cenas é o Claude da pessoa: o conector manda
// um comando bash com curl, python3 e ffmpeg (montagem_pedidos). Isso roda no
// Claude Code do computador dela, não no claude.ai da web. Aqui fica o passo a
// passo por sistema e o teste do computador.
//
// Âncora: /config?aba=integracoes#montar-videos rola até esta seção.
// Comandos conferidos em code.claude.com/docs (setup e mcp) em 07/11/2026.
// ---------------------------------------------------------------------------

export const MONTAR_VIDEOS_ANCORA = "montar-videos";

type Sistema = "mac" | "windows";

interface Passo {
  titulo: string;
  /** sem comando, o passo mostra só a nota (o conector sem endereço) */
  comando?: string;
  nota?: string;
  /** o endereço do conector ainda está sendo conferido no servidor */
  carregando?: boolean;
}

function passos(
  sistema: Sistema,
  { endereco, conferindo }: { endereco: string | null; conferindo: boolean },
): Passo[] {
  const titulo = "Ligue o conector no Claude Code";
  const conector: Passo = conferindo
    ? { titulo, carregando: true }
    : endereco
      ? { titulo, comando: comandoDoConector(endereco) }
      : { titulo, nota: CONECTOR_SEM_ENDERECO };
  const autorizar: Passo = {
    titulo: "Autorize o conector",
    comando: "claude",
    nota: `Com o Claude Code aberto, digite /mcp, escolha ${NOME_DO_CONECTOR} e autorize no navegador.`,
  };
  if (sistema === "mac") {
    return [
      {
        titulo: "Instale o Claude Code",
        comando: "curl -fsSL https://claude.ai/install.sh | bash",
        nota: "Entre com a conta da sua assinatura do Claude na primeira vez que abrir.",
      },
      {
        titulo: "Instale o ffmpeg e o Python",
        comando: "brew install ffmpeg python",
        nota: "Precisa do Homebrew (brew.sh). O curl e o bash já vêm no Mac.",
      },
      conector,
      autorizar,
    ];
  }
  return [
    {
      titulo: "Instale o Claude Code",
      comando: "irm https://claude.ai/install.ps1 | iex",
      nota: "No PowerShell. Entre com a conta da sua assinatura do Claude na primeira vez que abrir.",
    },
    {
      titulo: "Instale o Git, o ffmpeg e o Python",
      comando:
        "winget install Git.Git\nwinget install Gyan.FFmpeg\nwinget install Python.Python.3.12",
      nota: "O Git traz o bash que a montagem usa; o curl já vem no Windows. Feche e abra o terminal depois.",
    },
    conector,
    autorizar,
  ];
}

function useCopiar() {
  const [copiado, setCopiado] = useState<string | null>(null);
  const copiar = async (texto: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(texto);
      setTimeout(() => setCopiado(null), 2000);
      return true;
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto e copie manualmente.");
      return false;
    }
  };
  return { copiado, copiar };
}

function Comando({
  texto,
  copiado,
  onCopiar,
}: {
  texto: string;
  copiado: boolean;
  onCopiar: () => void;
}) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      <pre className="min-w-0 flex-1 basis-[16rem] overflow-x-auto whitespace-pre-wrap break-all rounded-[var(--via-radius-sm)] bg-[var(--via-navy-04)] p-2.5 font-mono text-[13px] text-[var(--via-text-body)]">
        {texto}
      </pre>
      <Button size="sm" variant="outline" onClick={onCopiar}>
        {copiado ? <SuccessCheck /> : <Copy aria-hidden="true" />}
        {copiado ? "Copiado" : "Copiar"}
      </Button>
    </div>
  );
}

export function MontarVideosNoComputador() {
  const ref = useRef<HTMLElement | null>(null);
  const { copiado, copiar } = useCopiar();
  const conector = useEnderecoDoConector();
  const teste = comandoDoClaudeCode(promptDoTesteDeMontagem());

  // a âncora chega antes da seção existir (a aba carrega depois): rola quando ela monta
  useEffect(() => {
    if (window.location.hash === `#${MONTAR_VIDEOS_ANCORA}`) {
      ref.current?.scrollIntoView({ block: "start" });
    }
  }, []);

  const testar = async () => {
    if (await copiar(teste)) {
      toast.success("Teste copiado", {
        description:
          "Cole no terminal e aperte Enter. O Claude Code responde Pronto para montar ou o que falta.",
      });
    }
  };

  return (
    <section
      ref={ref}
      id={MONTAR_VIDEOS_ANCORA}
      aria-labelledby="montar-videos-title"
      className="scroll-mt-6 space-y-4 border-t border-[var(--via-border-soft)] pt-5"
      data-testid="montar-videos"
    >
      <div className="space-y-1">
        <h3
          id="montar-videos-title"
          className="text-base font-medium text-[var(--via-text-primary)]"
        >
          Montar vídeos no seu computador
        </h3>
        <p className="max-w-2xl text-sm text-[var(--via-text-body)]">
          Sem o login do{" "}
          <span className="inline-flex items-center gap-1 align-middle">
            <BrandIcon name="higgsfield" className="size-3.5" />
            Higgsfield
          </span>
          , o seu Claude monta e legenda o vídeo de cenas no seu computador. Para isso, ele precisa
          do Claude Code com este conector, do ffmpeg, do Python e do curl. Faça uma vez só.
        </p>
      </div>

      <Tabs defaultValue="mac">
        <TabsList aria-label="Sistema do computador">
          <TabsTrigger value="mac">Mac</TabsTrigger>
          <TabsTrigger value="windows">Windows</TabsTrigger>
        </TabsList>
        {(["mac", "windows"] as const).map((sistema) => (
          <TabsContent key={sistema} value={sistema} className="mt-3">
            <ol className="space-y-4">
              {passos(sistema, conector).map((passo, i) => (
                <li key={passo.titulo} className="space-y-1.5">
                  <p className="text-sm font-medium text-[var(--via-text-primary)]">
                    {i + 1}. {passo.titulo}
                  </p>
                  {passo.carregando ? (
                    <Skeleton
                      className="h-10 w-full"
                      role="status"
                      aria-busy="true"
                      aria-label="Conferindo o endereço do conector"
                    />
                  ) : null}
                  {passo.comando ? (
                    <Comando
                      texto={passo.comando}
                      copiado={copiado === passo.comando}
                      onCopiar={() => {
                        if (passo.comando) void copiar(passo.comando);
                      }}
                    />
                  ) : null}
                  {passo.nota ? (
                    <p className="text-sm text-[var(--via-text-muted)]">{passo.nota}</p>
                  ) : null}
                </li>
              ))}
            </ol>
          </TabsContent>
        ))}
      </Tabs>

      <div className="space-y-2">
        <Button variant="outline" onClick={() => void testar()} data-testid="montar-videos-testar">
          {copiado === teste ? <SuccessCheck /> : <Terminal aria-hidden="true" />}
          Testar meu computador
        </Button>
        <p className="text-sm text-[var(--via-text-muted)]">
          Copia o teste para colar no terminal. O Claude Code confere o ffmpeg, o Python, o curl e o
          conector, e responde “Pronto para montar” ou o que falta.
        </p>
      </div>
    </section>
  );
}
