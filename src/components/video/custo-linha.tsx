import { BrandIcon } from "@/components/brand-icon";
import type { BrandName } from "@/lib/brands";

/**
 * Provedor e custo ao lado do botão que gasta, antes do clique. A linha nunca
 * some: sem preço conhecido, o texto diz "Sem estimativa".
 */
export function CustoLinha({ marcas, texto }: { marcas: BrandName[]; texto: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs text-[var(--via-text-muted)]">
      {marcas.map((marca) => (
        <BrandIcon key={marca} name={marca} className="size-3.5 shrink-0" />
      ))}
      <span className="min-w-0">{texto}</span>
    </span>
  );
}
