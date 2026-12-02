import { Link } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";

/**
 * O Gerar travado pelo teto de vídeos em produção: a frase (anunciada, porque a
 * trava chega sozinha pela releitura) e o botão que leva aos vídeos para
 * acompanhar ou cancelar um. Regra "sempre o próximo passo".
 */
export function ProducoesAtivasAviso({ texto }: { texto: string }) {
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
      data-testid="aviso-producoes-ativas"
    >
      <p className="min-w-0 flex-1 text-sm text-[var(--via-text-muted)]" role="status">
        {texto}
      </p>
      <Button asChild variant="outline" size="sm">
        <Link to="/videos">Ver vídeos em produção</Link>
      </Button>
    </div>
  );
}
