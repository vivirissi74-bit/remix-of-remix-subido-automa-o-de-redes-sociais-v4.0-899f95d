import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

import { BrandIcon } from "@/components/brand-icon";
import { CopiarLinkDaJanelaAnonima } from "@/components/conectar-claude";
import { CONNECTOR_ANCHOR } from "@/components/mcp-connector";
import { PageEyebrow } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useEntrarComOutraConta } from "@/hooks/use-entrar-com-outra-conta";
import { useIsAdmin } from "@/hooks/use-is-admin";
import {
  approveConnector,
  ErroDoConector,
  redirectHost,
  useConnectorRequest,
} from "@/hooks/use-mcp-tokens";
import { useSession } from "@/hooks/use-session";
import {
  ehErroDaAutorizacao,
  linkDaJanelaAnonima,
  PLUGINS_DO_CLAUDE,
  TEXTO_DO_ERRO_DA_AUTORIZACAO,
  type ErroDaAutorizacao,
} from "@/lib/conexao-do-claude";
import { humanizeError } from "@/lib/humanize-error";
import { toast } from "@/lib/toast";

// ---------------------------------------------------------------------------
// Tela de autorização do conector: o Claude abre aqui, a pessoa vê com qual conta
// do app autoriza e o que o Claude pode fazer. O código só volta para o endereço
// registrado pelo cliente. ?erro=<código fixo> fica por compatibilidade: o servidor
// agora manda o erro do /authorize para a página pública /conectar-claude.
// ---------------------------------------------------------------------------

interface AuthorizeSearch {
  client_id?: string;
  redirect_uri?: string;
  state?: string;
  code_challenge?: string;
  erro?: ErroDaAutorizacao;
}

const text = (value: unknown) => (typeof value === "string" && value ? value : undefined);

export const Route = createFileRoute("/_app/autorizar-claude")({
  validateSearch: (search: Record<string, unknown>): AuthorizeSearch => ({
    client_id: text(search.client_id),
    redirect_uri: text(search.redirect_uri),
    state: text(search.state),
    code_challenge: text(search.code_challenge),
    erro: ehErroDaAutorizacao(search.erro) ? search.erro : undefined,
  }),
  component: AuthorizeClaudePage,
});

const CAN = ["Criar peças como rascunho", "Editar vídeos em nova versão"];

const abrirPlugins = () => window.open(PLUGINS_DO_CLAUDE, "_blank", "noopener,noreferrer");

function AuthorizeClaudePage() {
  const search = Route.useSearch();
  const { user } = useSession();
  const { isAdmin, isLoading: roleLoading } = useIsAdmin();
  const outraConta = useEntrarComOutraConta();
  const [pending, setPending] = useState(false);
  const [voltando, setVoltando] = useState(false);
  const confirmed = useConnectorRequest(search);
  const dentroDeQuadro = typeof window !== "undefined" && window.top !== window.self;
  // os botões dependem da confirmação do servidor; dentro de um quadro, nada aparece
  const valid = confirmed.data === true && !dentroDeQuadro;
  // sem resposta do servidor (rede, 5xx) não é pedido inválido: dá para tentar de novo
  const erroDeRede =
    confirmed.error instanceof ErroDoConector &&
    (confirmed.error.status === 0 || confirmed.error.status >= 500);
  const linkAnonimo = linkDaJanelaAnonima(null, window.location.origin);

  const authorize = async () => {
    setPending(true);
    try {
      const destino = await approveConnector(search);
      setVoltando(true);
      window.location.assign(destino);
    } catch (error) {
      toast.error("Não deu para autorizar", {
        description: humanizeError(error instanceof Error ? error.message : String(error)),
      });
      setPending(false);
    }
  };

  const deny = () => {
    if (!valid || !search.redirect_uri) return;
    const back = new URL(search.redirect_uri);
    back.searchParams.set("error", "access_denied");
    if (search.state) back.searchParams.set("state", search.state);
    window.location.assign(back.toString());
  };

  const botaoOutraConta = (variant: "default" | "outline" | "ghost") => (
    <Button
      variant={variant}
      className="rounded-full"
      onClick={() => void outraConta.entrar()}
      disabled={outraConta.saindo || pending}
      data-testid="autorizar-outra-conta"
    >
      {outraConta.saindo ? <Spinner /> : null}
      {outraConta.saindo ? "Saindo…" : "Entrar com outra conta"}
    </Button>
  );

  let corpo: ReactNode;
  if (search.erro) {
    const erro = TEXTO_DO_ERRO_DA_AUTORIZACAO[search.erro];
    corpo = (
      <Aviso titulo={erro.titulo} texto={erro.texto} testid="autorizar-erro">
        <Button className="rounded-full" onClick={abrirPlugins}>
          <BrandIcon name="claude" className="size-4" />
          {search.erro === "cliente" ? "Abrir o Claude" : "Começar de novo no Claude"}
          <span className="sr-only">(abre o Claude em nova aba)</span>
        </Button>
        {search.erro === "cliente" && isAdmin ? (
          <Button asChild variant="outline" className="rounded-full">
            <Link to="/config" search={{ aba: "integracoes" }} hash={CONNECTOR_ANCHOR}>
              Conectar de novo daqui
            </Link>
          </Button>
        ) : null}
      </Aviso>
    );
  } else if (voltando) {
    corpo = (
      <div className="space-y-3" aria-busy="true">
        <p className="flex items-center gap-2 text-sm text-[var(--via-text-primary)]" role="status">
          <Spinner />
          Voltando ao Claude…
        </p>
        <p className="text-sm text-[var(--via-text-body)]">
          Se o Claude mostrar erro, volte aqui e tente pela janela anônima.
        </p>
        <CopiarLinkDaJanelaAnonima link={linkAnonimo} />
      </div>
    );
  } else if (roleLoading || (isAdmin && confirmed.isLoading)) {
    corpo = (
      <p
        className="flex items-center gap-2 text-sm text-[var(--via-text-muted)]"
        role="status"
        aria-busy="true"
      >
        <Spinner />
        Conferindo o pedido…
      </p>
    );
  } else if (!isAdmin) {
    corpo = (
      <Aviso
        titulo="Esta conta não é administradora"
        texto="Entre com a conta de administrador."
        testid="autorizar-nao-admin"
      >
        {botaoOutraConta("default")}
      </Aviso>
    );
  } else if (erroDeRede) {
    corpo = (
      <Aviso
        titulo="Não deu para conferir o pedido"
        texto="Confira a internet e tente de novo."
        testid="autorizar-sem-rede"
      >
        <Button
          className="rounded-full"
          onClick={() => void confirmed.refetch()}
          disabled={confirmed.isFetching}
        >
          {confirmed.isFetching ? <Spinner /> : null}
          {confirmed.isFetching ? "Conferindo…" : "Tentar de novo"}
        </Button>
      </Aviso>
    );
  } else if (!valid) {
    corpo = (
      <Aviso
        titulo="Este pedido venceu ou é de outra instância"
        texto="Comece de novo pelo Claude, em Plugins."
        testid="autorizar-invalido"
      >
        <Button className="rounded-full" onClick={abrirPlugins}>
          <BrandIcon name="claude" className="size-4" />
          Começar de novo no Claude
          <span className="sr-only">(abre o Claude em nova aba)</span>
        </Button>
      </Aviso>
    );
  } else {
    corpo = (
      <>
        <ul className="divide-y divide-[var(--via-border-soft)] border-y border-[var(--via-border-soft)]">
          {CAN.map((item) => (
            <li key={item} className="py-2.5 text-sm text-[var(--via-text-primary)]">
              {item}
            </li>
          ))}
        </ul>
        <p className="text-[13px] text-[var(--via-text-muted)]">
          Aprovar e publicar continuam só por aqui. Volta para {redirectHost(search.redirect_uri)}.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button className="rounded-full" onClick={() => void authorize()} disabled={pending}>
            {pending ? <Spinner /> : null}
            {pending ? "Autorizando…" : "Autorizar"}
          </Button>
          <Button variant="ghost" className="rounded-full" onClick={deny} disabled={pending}>
            Cancelar
          </Button>
        </div>
      </>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-6 py-10">
      <span className="inline-flex size-16 items-center justify-center rounded-[var(--via-radius-md)] bg-[var(--via-navy-04)]">
        <BrandIcon name="claude" label="Claude" className="size-9" />
      </span>

      <div>
        <PageEyebrow />
        <h1 className="text-3xl font-medium tracking-[-0.025em] text-[var(--via-text-primary)]">
          Autorizar Claude
        </h1>
        <p className="mt-1 text-sm text-[var(--via-text-muted)]">
          Ele vai usar a Automação de Redes Sociais pela sua conta do Claude.
        </p>
      </div>

      {user?.email && !roleLoading && !voltando ? (
        // com qual conta do app a pessoa autoriza (conta errada = autoriza outra instância)
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-y border-[var(--via-border-soft)] py-3"
          data-testid="autorizar-conta"
        >
          <p className="min-w-0 break-all text-sm text-[var(--via-text-body)]">
            {isAdmin ? "Autorizando como " : "Conta: "}
            <strong className="font-medium text-[var(--via-text-primary)]">{user.email}</strong>
            {isAdmin ? " · Administrador" : null}
          </p>
          {isAdmin ? botaoOutraConta("ghost") : null}
        </div>
      ) : null}

      {corpo}
    </div>
  );
}

/** Um estado sem o pedido pronto: o que houve, o que fazer e o botão. */
function Aviso({
  titulo,
  texto,
  testid,
  children,
}: {
  titulo: string;
  texto: string;
  testid: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-3" role="status" data-testid={testid}>
      <div className="space-y-1">
        <p className="text-base font-medium text-[var(--via-text-primary)]">{titulo}</p>
        <p className="text-sm text-[var(--via-text-body)]">{texto}</p>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}
