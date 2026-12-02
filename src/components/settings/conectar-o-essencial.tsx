import { useEffect, useRef, useState } from "react";

import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
import { SuccessBurst } from "@/components/ui/feedback";
import { useConexoes, useEstadoDoClaude } from "@/hooks/use-conexao";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { nomeComArtigo } from "@/lib/conexao";
import { openIntegration } from "@/lib/integration-modal";
import { INTEGRATION_BY_ID, type IntegrationId } from "@/lib/integrations";
import { PASSOS_GERAIS, VIDEO_GERAL } from "@/lib/tutorial-geral";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// "Conecte o essencial" (regra do Samuel, 20/11): quando uma tela pede duas ou
// mais conexões críticas, a faixa dela abre Ajustes › Integrações numa aba nova
// com `?faltam=` (as críticas que faltavam e "claude"). Este quadro, no topo da
// aba, mostra os passos (o vídeo geral, quando existir) e uma linha por serviço
// DESSA lista que ainda está desligado.
//
// Recorte (decisão desta sessão; a fila confirma com o Samuel): o quadro só existe
// com `?faltam=`. Quem entra direto em Ajustes não vê pendência fixa: OpenAI e a
// chave do Claude são alternativas ao Gemini incluso, e vídeo e voz são opcionais.
//
// O que o código faz: lendo as conexões da lista, o quadro espera (não aparece);
// quem está "sem verificação" fica fora (a grade abaixo já mostra isso). Conectou
// no modal: a linha some sem recarregar. Todos os da lista ligados: "Tudo
// conectado", contado depois que a janela da chave fecha; aí o quadro some e
// `?faltam=` sai da URL (onLimpar), para não voltar ao recarregar.
// ---------------------------------------------------------------------------

/** Quanto tempo o "Tudo conectado" fica, depois que a janela da chave fecha. */
const COMEMORACAO_MS = 2000;
/** Teto da espera pela janela da chave (se ela não fechar, o quadro some assim mesmo). */
const COMEMORACAO_MAX_MS = 20_000;

/** Há uma janela (Radix) aberta, como a da chave? */
function janelaAberta(): boolean {
  return Boolean(document.querySelector('[role="dialog"][data-state="open"]'));
}

export function ConectarOEssencial({
  faltam,
  onConectarClaude,
  onLimpar,
  aoAssentar,
}: {
  /** o que a tela de origem pediu (`?faltam=` validado); null: o quadro não aparece */
  faltam: { criticas: IntegrationId[]; claude: boolean } | null;
  /** rola até o bloco "Conectar ao Claude" desta página e o destaca */
  onConectarClaude: () => void;
  /** tira `?faltam=` da URL (tudo da lista ligado) */
  onLimpar: () => void;
  /** o quadro terminou de conferir (a altura do topo mudou): quem chegou por âncora rola de novo */
  aoAssentar: () => void;
}) {
  const { isAdmin } = useIsAdmin();
  const { estadoDe } = useConexoes({
    precisaHiggsfield: faltam?.criticas.includes("higgsfield") ?? false,
  });
  const claude = useEstadoDoClaude();
  const temLista = faltam !== null;
  const estados = (faltam?.criticas ?? []).map((id) => ({ id, estado: estadoDe(id) }));
  const comClaude = faltam?.claude ?? false;
  const conferindo =
    temLista &&
    ((comClaude && claude === "conferindo") || estados.some((e) => e.estado === "conferindo"));
  const pendentes = estados.filter((e) => e.estado === "off").map((e) => e.id);
  const claudePendente = comClaude && claude === "off";
  const totalPendente = pendentes.length + (claudePendente ? 1 : 0);
  const temFalta = temLista && !conferindo && totalPendente > 0;
  const tudoLigado =
    temLista &&
    !conferindo &&
    estados.every((e) => e.estado === "on") &&
    (!comClaude || claude === "on");

  // o quadro esteve na tela com falta e agora está tudo ligado: comemora e some
  const [viuFalta, setViuFalta] = useState(false);
  const [comemorando, setComemorando] = useState(false);
  useEffect(() => {
    if (temFalta) setViuFalta(true);
  }, [temFalta]);
  useEffect(() => {
    if (!viuFalta) return;
    if (tudoLigado) {
      setViuFalta(false);
      setComemorando(true);
    } else if (!temFalta && !conferindo) {
      // sumiu por "sem verificação", sem tudo ligado: nada a comemorar
      setViuFalta(false);
    }
  }, [viuFalta, tudoLigado, temFalta, conferindo]);
  // a contagem começa quando a janela da chave fecha (ela tem a própria comemoração)
  useEffect(() => {
    if (!comemorando) return;
    const inicio = Date.now();
    let fim = 0;
    const timer = window.setInterval(() => {
      const agora = Date.now();
      if (!fim && !janelaAberta()) fim = agora + COMEMORACAO_MS;
      if ((fim && agora >= fim) || agora - inicio > COMEMORACAO_MAX_MS) {
        window.clearInterval(timer);
        setComemorando(false);
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [comemorando]);
  // tudo da lista ligado (depois da comemoração, ou já ao chegar): a lista sai da URL
  const limparRef = useRef(onLimpar);
  useEffect(() => {
    limparRef.current = onLimpar;
  }, [onLimpar]);
  useEffect(() => {
    if (tudoLigado && !viuFalta && !comemorando) limparRef.current();
  }, [tudoLigado, viuFalta, comemorando]);
  // terminou de conferir: o topo mudou de altura
  const assentarRef = useRef(aoAssentar);
  useEffect(() => {
    assentarRef.current = aoAssentar;
  }, [aoAssentar]);
  useEffect(() => {
    if (temLista && !conferindo) assentarRef.current();
  }, [temLista, conferindo]);

  // a aba já é só de admin; a guarda aqui garante que ninguém mais vê os botões
  if (!isAdmin || !temLista) return null;
  if (comemorando) {
    return (
      <section
        className="rounded-[var(--via-radius-lg)] bg-[var(--via-navy-04)] p-5"
        data-testid="conectar-o-essencial-pronto"
      >
        <SuccessBurst
          compacto
          title="Tudo conectado"
          detail="Próximo: volte à aba em que estava. O botão já está liberado."
        />
      </section>
    );
  }
  if (!temFalta) return null;

  return (
    <section
      aria-labelledby="essencial-titulo"
      className="space-y-5 rounded-[var(--via-radius-lg)] bg-[var(--via-navy-04)] p-5"
      data-testid="conectar-o-essencial"
    >
      <div>
        <h3 id="essencial-titulo" className="text-base font-medium text-[var(--via-text-primary)]">
          Conecte o essencial
        </h3>
        <p className="mt-1 max-w-2xl text-sm text-[var(--via-text-muted)]">
          A tela em que você estava pediu estes serviços. Conecte o que falta; leva poucos minutos.
        </p>
      </div>

      <div className={cn(VIDEO_GERAL && "grid gap-5 md:grid-cols-2 md:items-start")}>
        {VIDEO_GERAL ? (
          <video
            src={VIDEO_GERAL.mp4}
            poster={VIDEO_GERAL.jpg}
            controls
            playsInline
            preload="metadata"
            aria-label="Vídeo: como conectar o essencial"
            className="aspect-video w-full rounded-[var(--via-radius-md)] border border-[var(--via-border-soft)] bg-[var(--via-navy-04)] object-contain"
          />
        ) : null}
        <ol className="space-y-2" aria-label="Passos">
          {PASSOS_GERAIS.map((passo, index) => (
            <li key={passo} className="flex gap-3 text-sm text-[var(--via-text-primary)]">
              <span
                aria-hidden="true"
                className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[var(--via-navy-06)] text-[13px] font-medium text-[var(--via-navy)]"
              >
                {index + 1}
              </span>
              <span className="pt-0.5">{passo}</span>
            </li>
          ))}
        </ol>
      </div>

      <div className="space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h4 className="text-sm font-medium text-[var(--via-text-primary)]">Falta conectar</h4>
          {/* anuncia a contagem quando uma conexão liga (a linha some sem recarregar) */}
          <p role="status" className="text-sm text-[var(--via-text-muted)]">
            {totalPendente > 0 ? `Faltam ${totalPendente}` : null}
          </p>
        </div>
        {/* sem navy aqui: o navy da aba é o "Conectar ao Claude", mais abaixo */}
        <ul className="divide-y divide-[var(--via-border-soft)]">
          {pendentes.map((id) => {
            const item = INTEGRATION_BY_ID[id];
            return (
              <li
                key={id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3"
                data-testid={`essencial-${id}`}
              >
                <BrandIcon name={item.brand} className="size-5 shrink-0" />
                <div className="min-w-0 flex-1 basis-[12rem]">
                  <p className="text-sm font-medium text-[var(--via-text-primary)]">{item.name}</p>
                  <p className="text-sm text-[var(--via-text-muted)]">{item.purpose}</p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openIntegration(id)}
                >
                  Conectar {nomeComArtigo(item)}
                </Button>
              </li>
            );
          })}
          {claudePendente ? (
            <li
              className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3"
              data-testid="essencial-claude"
            >
              <BrandIcon name="claude" className="size-5 shrink-0" />
              <div className="min-w-0 flex-1 basis-[12rem]">
                <p className="text-sm font-medium text-[var(--via-text-primary)]">
                  Seu Claude (conector personalizado)
                </p>
                <p className="text-sm text-[var(--via-text-muted)]">
                  Cria e edita com a sua assinatura do Claude e termina o vídeo se a montagem
                  falhar.
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={onConectarClaude}>
                Conectar o seu Claude
              </Button>
            </li>
          ) : null}
        </ul>
      </div>
    </section>
  );
}
