import { createFileRoute } from "@tanstack/react-router";
import { Copy } from "lucide-react";

import { BrandIcon } from "@/components/brand-icon";
import { PageEyebrow } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { SuccessCheck } from "@/components/ui/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useCopiar } from "@/hooks/use-copiar";
import { useEntrarComOutraConta } from "@/hooks/use-entrar-com-outra-conta";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useEnderecoDoConector } from "@/hooks/use-mcp-tokens";
import {
  AVISO_DA_CONTA_CERTA,
  CAMINHO_DO_CONECTOR,
  ehErroDaAutorizacao,
  PLUGINS_DO_CLAUDE,
  TEXTO_DO_ERRO_DA_AUTORIZACAO,
  type ErroDaAutorizacao,
} from "@/lib/conexao-do-claude";
import { CONECTOR_SEM_ENDERECO } from "@/lib/endereco-da-instancia";
import { dominioDe } from "@/lib/help";

// ---------------------------------------------------------------------------
// Página para conectar o Claude numa janela anônima (Lote 67): uma página web não
// abre janela anônima, então o app copia este link e a pessoa abre nela, entra no
// app e segue os passos com a conta do Claude que quer usar. Dentro da área logada e
// só para administrador (decisão do Samuel: nenhuma página do app aberta sem login);
// fora do redirecionamento do onboarding, como a /autorizar-claude.
// Erro do /authorize do conector chega aqui como ?erro=<código fixo> (o login
// preserva a query): o texto é daqui, nada do pedido aparece; código desconhecido é
// ignorado.
// ---------------------------------------------------------------------------

export const Route = createFileRoute("/_app/conectar-claude")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { erro?: ErroDaAutorizacao } =>
    ehErroDaAutorizacao(search.erro) ? { erro: search.erro } : {},
  component: ConectarClaudePage,
});

/** Os passos desta página: o botão daqui é "Abrir o Claude". */
const PASSOS = [
  "Clique em Abrir o Claude: o endereço já vai copiado.",
  CAMINHO_DO_CONECTOR[1],
  "Clique em Conectar e, no app, em Autorizar.",
  CAMINHO_DO_CONECTOR[3],
] as const;

/** Aqui não há "Já adicionei": a confirmação é no app. */
const PASSO_DOS_SITES =
  "Para o Claude abrir os arquivos do app: em Configurações › Recursos › Sites permitidos, clique em Gerenciar e adicione este endereço. Depois, no app, clique em Já adicionei o endereço.";

function ConectarClaudePage() {
  const { erro } = Route.useSearch();
  const textoDoErro = erro ? TEXTO_DO_ERRO_DA_AUTORIZACAO[erro] : null;
  const { endereco, conferindo } = useEnderecoDoConector();
  const dominio = dominioDe(endereco);
  const { copiado, copiar } = useCopiar();
  const { isAdmin, isLoading: papelCarregando } = useIsAdmin();
  const outraConta = useEntrarComOutraConta();

  const abrir = async () => {
    if (endereco) await copiar(endereco);
    window.open(PLUGINS_DO_CLAUDE, "_blank", "noopener,noreferrer");
  };

  const cabecalho = (
    <div>
      <PageEyebrow />
      <h1 className="text-3xl font-medium tracking-[-0.025em] text-[var(--via-text-primary)]">
        Conectar o Claude
      </h1>
      <p className="mt-1 text-sm text-[var(--via-text-muted)]">
        Siga os passos nesta janela, com a conta do Claude que você quer usar.
      </p>
    </div>
  );

  if (papelCarregando)
    return (
      <div className="mx-auto max-w-xl space-y-6 py-10">
        {cabecalho}
        <Skeleton className="h-24 w-full" role="status" aria-label="Conferindo a sua conta" />
      </div>
    );

  if (!isAdmin)
    return (
      <div className="mx-auto max-w-xl space-y-6 py-10">
        {cabecalho}
        <div className="space-y-3" role="status" data-testid="conectar-claude-nao-admin">
          <p className="text-sm text-[var(--via-text-body)]">Esta página é só do administrador.</p>
          <Button
            className="rounded-full"
            onClick={() => void outraConta.entrar()}
            disabled={outraConta.saindo}
          >
            {outraConta.saindo ? <Spinner /> : null}
            {outraConta.saindo ? "Saindo…" : "Entrar com outra conta"}
          </Button>
        </div>
      </div>
    );

  return (
    <div className="mx-auto max-w-xl space-y-6 py-10">
      {cabecalho}
      <div className="space-y-5" aria-busy={conferindo || undefined}>
        {textoDoErro ? (
          <div
            className="space-y-1 rounded-[var(--via-radius-md)] border border-[var(--via-border-soft)] bg-[var(--via-navy-03)] p-3"
            role="status"
            data-testid="conectar-claude-erro"
          >
            <p className="text-base font-medium text-[var(--via-text-primary)]">
              {textoDoErro.titulo}
            </p>
            <p className="text-sm text-[var(--via-text-body)]">{textoDoErro.texto}</p>
          </div>
        ) : null}
        {conferindo ? (
          <Skeleton
            className="h-10 w-full"
            role="status"
            aria-label="Conferindo o endereço do conector"
          />
        ) : endereco ? (
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 basis-[16rem] break-all rounded-[var(--via-radius-sm)] bg-[var(--via-navy-04)] p-2.5 font-mono text-[13px] text-[var(--via-text-body)]">
              {endereco}
            </code>
            <Button size="sm" variant="outline" onClick={() => void copiar(endereco)}>
              {copiado === endereco ? <SuccessCheck /> : <Copy aria-hidden="true" />}
              {copiado === endereco ? "Copiado" : "Copiar"}
            </Button>
          </div>
        ) : (
          <p className="text-sm text-[var(--via-text-body)]" role="status">
            {CONECTOR_SEM_ENDERECO}
          </p>
        )}

        <Button onClick={() => void abrir()} disabled={conferindo || !endereco}>
          <BrandIcon name="claude" className="size-4" />
          Abrir o Claude
          <span className="sr-only">(copia o endereço e abre o Claude em nova aba)</span>
        </Button>

        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-[var(--via-text-body)]">
          {PASSOS.map((passo) => (
            <li key={passo}>{passo}</li>
          ))}
          <li>
            {PASSO_DOS_SITES}
            {dominio ? (
              <span className="mt-1.5 flex flex-wrap items-center gap-2">
                <code className="break-all rounded-[var(--via-radius-sm)] bg-[var(--via-navy-04)] px-2 py-1 font-mono text-[13px]">
                  {dominio}
                </code>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void copiar(dominio)}
                  aria-label="Copiar o endereço a liberar no Claude"
                >
                  {copiado === dominio ? <SuccessCheck /> : <Copy aria-hidden="true" />}
                  {copiado === dominio ? "Copiado" : "Copiar"}
                </Button>
              </span>
            ) : null}
          </li>
        </ol>

        <p className="text-[13px] text-[var(--via-text-muted)]">{AVISO_DA_CONTA_CERTA.rodape}</p>
      </div>
    </div>
  );
}
