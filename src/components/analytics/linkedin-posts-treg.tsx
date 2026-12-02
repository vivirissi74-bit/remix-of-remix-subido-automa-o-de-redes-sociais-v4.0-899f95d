import { useEffect, useId, useState, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";

import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, MANTER_ABERTO } from "@/components/ui/confirm-dialog";
import { SuccessBurst } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useSecretStatus } from "@/hooks/use-app-settings";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useLerPostsDoLinkedin } from "@/hooks/use-linkedin-posts";
import {
  enderecoCurto,
  ErroDaLeituraDoLinkedin,
  lidoEm,
  pedeOEndereco,
  perfilConhecido,
  perfilSugerido,
} from "@/lib/posts-lidos-do-linkedin";
import { humanizeError } from "@/lib/humanize-error";
import { openIntegration } from "@/lib/integration-modal";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import {
  LINKEDIN_ESTIMATE_USD,
  LINKEDIN_MAX_PAGES,
  LINKEDIN_MAX_USD,
  LINKEDIN_PAGE_SIZE,
  linkedinSlug,
  type PostsDoLinkedinGuardados,
} from "../../../supabase/functions/_shared/treg-linkedin";

const usd = (v: number) =>
  `US$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 3 })}`;

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

const AVISO =
  "O LinkedIn só informa ao app os posts feitos por aqui. Leia todos os posts do seu perfil pelo Treg.";

/**
 * Perfil pessoal do LinkedIn no Desempenho: ler todos os posts do perfil pelo Treg do
 * cliente (decisão do Samuel, 30/11/2026). Só o administrador lê (gasta o saldo do
 * Treg, com o custo antes); todos veem o resultado, que fica guardado: uma leitura por
 * clique. Sem Treg, o administrador conecta ali mesmo.
 *
 * O perfil não é perguntado quando dá para saber (relato do Samuel, 30/11/2026): o da
 * leitura anterior ou o da conta no Zernio. A confirmação só diz qual perfil e quanto
 * custa; o campo do endereço aparece só quando nenhum dos dois diz (pedeOEndereco).
 */
export function LinkedinPostsTreg({
  accountId,
  username,
  perfilDaConta,
  guardado,
}: {
  accountId: string;
  username: string | null;
  /** o perfil da conta no Zernio (lista de contas); undefined: a lista não informou */
  perfilDaConta: string | null | undefined;
  guardado: PostsDoLinkedinGuardados | null;
}) {
  const { isAdmin, isLoading: papelCarregando } = useIsAdmin();
  const secrets = useSecretStatus();
  const tregConectado = secrets.data?.includes("TREG_API_TOKEN") ?? false;
  const ler = useLerPostsDoLinkedin();
  const [aberto, setAberto] = useState(false);
  const [perfil, setPerfil] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  // a última recusa dentro da confirmação (o servidor não achou o perfil, endereço errado…)
  const [recusa, setRecusa] = useState<{ code: string; mensagem: string } | null>(null);
  const [concluido, setConcluido] = useState<number | null>(null);
  const campoId = useId();

  // o efeito de conclusão fica um instante; depois, a linha "Lido em" é o estado
  useEffect(() => {
    if (concluido === null) return;
    const t = setTimeout(() => setConcluido(null), 10000);
    return () => clearTimeout(t);
  }, [concluido]);

  const slug = linkedinSlug(perfil);
  const conhecido = perfilConhecido(guardado, perfilDaConta);
  const campo = pedeOEndereco(guardado, perfilDaConta, recusa?.code ?? null);
  const abrir = () => {
    setPerfil(perfilSugerido(guardado, username, perfilDaConta));
    setErro(null);
    // "não achamos o perfil" vale até a leitura dar certo: o campo não some ao reabrir
    setRecusa((r) => (r?.code === "perfil_necessario" ? r : null));
    setAberto(true);
  };
  const confirmar = async () => {
    try {
      // sem o campo, o servidor usa o perfil da leitura anterior ou o da conta no Zernio
      const leitura = await ler.mutateAsync({ accountId, perfil: campo ? perfil : null });
      setErro(null);
      setRecusa(null);
      setConcluido(leitura.posts.length);
      toast.success("Posts do LinkedIn lidos", {
        description: `${plural(leitura.posts.length, "post do perfil", "posts do perfil")} já ${leitura.posts.length === 1 ? "entra" : "entram"} nos cards.`,
      });
    } catch (e) {
      const msg = humanizeError(e instanceof Error ? e.message : String(e));
      const code = e instanceof ErroDaLeituraDoLinkedin ? e.code : null;
      if (code && pedeOEndereco(null, undefined, code)) {
        // o endereço resolve: a confirmação fica aberta, agora com o campo
        setRecusa({ code, mensagem: msg });
        return MANTER_ABERTO;
      }
      setErro(msg);
      toast.error("Não deu para ler os posts", { description: msg });
    }
  };

  const moldura =
    "flex flex-wrap items-center justify-between gap-3 rounded-[var(--via-radius-lg)] border border-dashed border-[var(--via-border)] px-5 py-3.5 text-sm";

  if (concluido !== null && guardado) {
    return (
      <div className={moldura} data-testid="desempenho-linkedin-treg">
        <SuccessBurst
          compacto
          title="Posts do LinkedIn lidos"
          detail={`${plural(concluido, "post do perfil", "posts do perfil")} nos cards abaixo. ${lidoEm(guardado.lido_em)}.`}
        />
      </div>
    );
  }

  const estado = guardado ? (
    <>
      <span className="font-medium text-[var(--via-text-primary)]">
        {plural(guardado.posts.length, "post do perfil lido", "posts do perfil lidos")} pelo Treg.
      </span>{" "}
      {lidoEm(guardado.lido_em)}.
      {guardado.incompleta ? " A leitura parou antes do fim: leia de novo para completar." : ""}
    </>
  ) : (
    AVISO
  );

  const botao = (
    <Button variant="outline" size="sm" disabled={ler.isPending} onClick={abrir}>
      {ler.isPending ? <Spinner /> : guardado ? <RefreshCw aria-hidden="true" /> : null}
      {ler.isPending ? "Lendo os posts…" : guardado ? "Ler de novo" : "Ler meus posts"}
    </Button>
  );

  let acao: ReactNode = null;
  let texto: ReactNode = estado;
  if (papelCarregando || secrets.isLoading) {
    acao = null;
  } else if (!tregConectado) {
    texto = (
      <>
        {estado}{" "}
        {isAdmin
          ? "Conecte o Treg AI para ler."
          : "Um administrador conecta o Treg AI e lê os posts."}
      </>
    );
    acao = isAdmin ? (
      <Button variant="outline" size="sm" onClick={() => openIntegration("treg")}>
        <BrandIcon name="treg" className="size-4" />
        Conectar Treg AI
      </Button>
    ) : null;
  } else if (isAdmin) {
    acao = botao;
  } else {
    texto = (
      <>
        {estado} {guardado ? "Um administrador lê de novo." : "Um administrador lê os posts."}
      </>
    );
  }

  return (
    <>
      <div
        className={moldura}
        role="status"
        aria-busy={ler.isPending}
        data-testid="desempenho-linkedin-treg"
      >
        <span className="flex min-w-0 flex-1 items-start gap-2.5 text-[var(--via-text-body)]">
          <BrandIcon name="treg" className="mt-0.5 size-4" />
          <span className="min-w-0">
            {texto}
            {erro ? (
              <span className="mt-1 block text-[var(--via-text-primary)]">{erro}</span>
            ) : null}
          </span>
        </span>
        {acao}
      </div>

      <ConfirmDialog
        open={aberto}
        onOpenChange={setAberto}
        title="Ler todos os posts do seu LinkedIn?"
        description={
          <div className="space-y-3">
            <p>
              O Treg AI lê os posts públicos{" "}
              {conhecido && !campo ? (
                <>
                  de{" "}
                  <span className="font-medium text-[var(--via-text-primary)]">
                    {enderecoCurto(conhecido)}
                  </span>
                </>
              ) : (
                "do perfil"
              )}
              , do mais novo ao mais antigo: até {LINKEDIN_MAX_PAGES} páginas de{" "}
              {LINKEDIN_PAGE_SIZE} posts, o último ano. Custa cerca de {usd(LINKEDIN_ESTIMATE_USD)}{" "}
              do saldo do seu Treg AI, no máximo {usd(LINKEDIN_MAX_USD)}.
            </p>
            <p>
              Os posts entram nos cards com curtidas, comentários e compartilhamentos; o LinkedIn
              não informa o alcance de cada um.
              {guardado
                ? ` A leitura de agora substitui a de ${lidoEm(guardado.lido_em).slice(8)}.`
                : ""}
            </p>
            {campo ? (
              <label htmlFor={campoId} className="block space-y-1.5">
                {recusa ? (
                  <span className="block text-[var(--via-text-primary)]" role="status">
                    {recusa.mensagem}
                  </span>
                ) : null}
                <span className="block font-medium text-[var(--via-text-primary)]">
                  Endereço do seu perfil no LinkedIn
                </span>
                <Input
                  id={campoId}
                  value={perfil}
                  onChange={(e) => setPerfil(e.target.value)}
                  placeholder="linkedin.com/in/seu-nome"
                  autoComplete="off"
                  aria-invalid={perfil.trim() !== "" && !slug}
                />
                <span
                  className={cn(
                    "block text-[0.8125rem]",
                    perfil.trim() && !slug
                      ? "text-[var(--via-text-primary)]"
                      : "text-[var(--via-text-muted)]",
                  )}
                >
                  {perfil.trim() && !slug
                    ? "Use o endereço do perfil pessoal, que começa com linkedin.com/in/."
                    : "Copie da barra do navegador, com o seu perfil aberto."}
                </span>
              </label>
            ) : null}
          </div>
        }
        confirmLabel="Ler meus posts"
        busyLabel="Lendo os posts…"
        confirmDisabled={campo && !slug}
        onConfirm={confirmar}
      />
    </>
  );
}
