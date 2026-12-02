import { useState } from "react";

import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
import { urlDoClaude } from "@/lib/claude-prompt";

// ---------------------------------------------------------------------------
// "Abrir no Claude" de um pedido na fila do conector. O claude.ai abre com a
// mensagem escrita, mas NÃO envia sozinho (e mostra um aviso de cuidado): sem
// dizer isso, a pessoa abria o Claude, não enviava e o pedido nunca andava.
// Depois do clique, a linha diz o passo que falta.
// ---------------------------------------------------------------------------

export function AbrirNoClaude({ prompt }: { prompt: string }) {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="space-y-1.5">
      <Button asChild size="sm" variant="outline">
        <a
          href={urlDoClaude(prompt)}
          target="_blank"
          rel="noreferrer"
          onClick={() => setAberto(true)}
        >
          <BrandIcon name="claude" className="size-4" />
          {aberto ? "Abrir no Claude de novo" : "Abrir no Claude"}
        </a>
      </Button>
      <p className="text-sm text-[var(--via-text-muted)]" role="status">
        {aberto
          ? "No Claude, a mensagem já está escrita: clique em enviar. Se ele pedir, permita as ferramentas do conector da Automação de Redes Sociais. Esta linha muda quando ele pegar o pedido."
          : "Abre o Claude com a mensagem pronta; lá, você só clica em enviar."}
      </p>
    </div>
  );
}
