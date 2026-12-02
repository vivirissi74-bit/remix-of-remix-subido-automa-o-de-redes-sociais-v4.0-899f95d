import { Check, Film } from "lucide-react";

import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { quandoDaVersao, tituloDaVersao, type VersaoDoVideo } from "@/lib/linha-da-tela";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Versões do vídeo (20/11/2026, pedido do Samuel: "tem que ser por versões, pois pode editar
// mais que uma vez"). Cada vídeo inteiro que existiu é uma linha: as montagens das cenas e
// cada edição do Claude da pessoa. Tocar numa linha mostra a versão no palco; "Usar a versão
// N" a põe em uso (é a que baixa e publica), sem custo. Desenho: docs/prototipos/edicao-do-claude.html.
// ---------------------------------------------------------------------------

export function VersoesDoVideo({
  versoes,
  vendo,
  onVer,
  onUsar,
  usando,
  podeUsar,
  travado,
  cenasDiferentes,
}: {
  /** da mais antiga para a mais nova (a lista mostra a mais nova em cima) */
  versoes: VersaoDoVideo[];
  /** a chave da versão no palco */
  vendo: string | null;
  onVer: (chave: string) => void;
  onUsar: (versao: VersaoDoVideo) => void;
  /** a chave da versão que está sendo posta em uso (spinner no botão) */
  usando: string | null;
  /** quem criou o vídeo ou um admin */
  podeUsar: boolean;
  /** por que não dá para trocar agora (cena andando, juntando); null = pode */
  travado: string | null;
  /** a versão em uso não tem as cenas de agora (a linha do tempo mostra as de agora) */
  cenasDiferentes: boolean;
}) {
  if (versoes.length < 2) return null;
  const emUso = versoes.find((v) => v.emUso) ?? null;
  const naTela = versoes.find((v) => v.chave === vendo) ?? emUso;
  const outra = naTela && !naTela.emUso ? naTela : null;
  return (
    <section
      className="rounded-[20px] border border-[var(--via-border-soft)] bg-white px-5 py-4 sm:px-6"
      aria-labelledby="versoes-do-video"
      data-testid="linha-versoes"
    >
      <h2 id="versoes-do-video" className="text-base font-medium text-[var(--via-text-primary)]">
        Versões do vídeo
      </h2>
      <p className="mt-0.5 text-sm text-[var(--via-text-muted)]">
        Toque numa versão para assistir. A versão em uso é a que você baixa e publica.
      </p>

      {outra ? (
        <div
          className="mt-3 rounded-[14px] border border-[var(--via-border-soft)] bg-[var(--via-navy-06)] px-4 py-3"
          data-testid="linha-versao-vendo"
        >
          <p className="text-sm text-[var(--via-text-body)]" role="status">
            Você está vendo a versão {outra.numero}. A versão em uso continua a{" "}
            {emUso?.numero ?? "de agora"}.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {podeUsar ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={Boolean(travado) || usando !== null}
                aria-busy={usando === outra.chave || undefined}
                onClick={() => onUsar(outra)}
                data-testid="linha-usar-versao"
              >
                {usando === outra.chave ? <Spinner /> : <Check aria-hidden="true" />}
                {usando === outra.chave ? "Pondo em uso…" : `Usar a versão ${outra.numero}`}
              </Button>
            ) : null}
            {emUso ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={usando !== null}
                onClick={() => onVer(emUso.chave)}
              >
                Voltar à versão em uso
              </Button>
            ) : null}
          </div>
          {travado ? (
            <p className="mt-2 text-sm text-[var(--via-text-muted)]">{travado}</p>
          ) : podeUsar ? (
            <p className="mt-2 text-sm text-[var(--via-text-muted)]">
              {outra.cenas
                ? "Usar volta as cenas da linha do tempo às desta versão, sem montar de novo e sem custo."
                : "Usar não monta de novo e não custa nada. As cenas da linha do tempo continuam as de agora."}
            </p>
          ) : (
            <p className="mt-2 text-sm text-[var(--via-text-muted)]">
              Só quem criou o vídeo ou um administrador troca a versão em uso.
            </p>
          )}
        </div>
      ) : null}

      <ul className="mt-3 flex flex-col gap-1.5">
        {[...versoes].reverse().map((v) => {
          const quando = quandoDaVersao(v.em);
          const naTelaAgora = v.chave === naTela?.chave;
          return (
            <li key={v.chave}>
              <button
                type="button"
                onClick={() => onVer(v.chave)}
                aria-pressed={naTelaAgora}
                className={cn(
                  "flex w-full items-start gap-3 rounded-[14px] border px-3 py-2.5 text-left transition-colors hover:bg-[var(--via-navy-06)]",
                  v.emUso
                    ? "border-[var(--via-navy)] bg-[var(--via-navy-06)]"
                    : naTelaAgora
                      ? "border-[var(--via-border-strong)]"
                      : "border-[var(--via-border-soft)]",
                )}
                data-testid="linha-versao-item"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-[var(--via-border-soft)] bg-white">
                  {v.tipo === "claude" ? (
                    <BrandIcon name="claude" />
                  ) : (
                    <Film className="size-4" aria-hidden="true" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-[var(--via-text-primary)]">
                    {tituloDaVersao(v)}
                    {v.emUso ? (
                      <span className="rounded-full border border-[var(--via-navy)] px-2 text-[11px] font-medium tracking-[0.08em] uppercase">
                        Em uso
                      </span>
                    ) : naTelaAgora ? (
                      <span className="rounded-full border border-[var(--via-border-soft)] px-2 text-[11px] font-medium tracking-[0.08em] text-[var(--via-text-muted)] uppercase">
                        Vendo
                      </span>
                    ) : null}
                  </span>
                  <span className="block text-sm text-[var(--via-text-muted)]">{v.oQue}</span>
                  {quando ? (
                    <span className="block text-sm text-[var(--via-text-muted)]">{quando}</span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {cenasDiferentes ? (
        <p className="mt-3 text-sm text-[var(--via-text-muted)]" data-testid="linha-versao-cenas">
          A linha do tempo abaixo mostra as cenas de agora. Mexer numa cena monta uma versão nova a
          partir delas.
        </p>
      ) : null}
    </section>
  );
}
