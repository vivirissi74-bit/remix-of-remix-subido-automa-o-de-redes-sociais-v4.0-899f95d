import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import {
  BarraDoVideo,
  CabecalhoDaLinha,
  EscolhaDaLegenda,
  EscolhaDaVoz,
  EscolhaDoFormato,
  VOZ_DA_MARCA,
  type LegendaEscolhida,
} from "@/components/video/linha/cabecalho";
import { CenaForm } from "@/components/video/linha/cena-form";
import { Trilho } from "@/components/video/linha/trilho";
import { ProducoesAtivasAviso } from "@/components/video/producoes-ativas-aviso";
import { bloqueioPorAtivos, useProducoesAtivas } from "@/hooks/use-director-jobs";
import { useAgora, useCriarVideoDaLinha } from "@/hooks/use-linha-do-tempo";
import { brandIdOf, useBrandVoices } from "@/hooks/use-voices";
import type { ReferenciaDoVideo } from "@/lib/estilo-da-referencia";
import { FORMATO_DO_LOTE } from "@/lib/linha-da-tela";
import type { Formato } from "@/lib/linha-do-tempo";
import { useCotacao } from "@/lib/custo-em-real";
import { toast } from "@/lib/toast";
import { buscaDaLinha } from "@/lib/video-hub";

// ---------------------------------------------------------------------------
// Vídeo de cenas em linha do tempo: a primeira cena. Entrada: "Vídeo de cenas" no
// hub de Vídeos › Novo (também /videos/novo?rota=scenes), desde 18/11; o "Vídeo
// comigo nas cenas" segue no formulário do Diretor. A
// pessoa escolhe o formato (vertical ou horizontal, fatia 3b), a voz e a legenda
// do vídeo, descreve a cena 1 e gera; o vídeo nasce no servidor (`linha_criar`)
// e a página dele abre no lugar desta. ?formato=16:9 abre já no horizontal (o
// "Começar um vídeo horizontal" do formato travado). ?brief=<texto> traz a ideia
// de outra tela (Vídeos › Novo, "Gerar de novo", assistente, onboarding): ela
// entra inteira no "O que a cena conta" da cena 1.
// Desenho: docs/video-linha-do-tempo-lote1.md (Parte C) e o protótipo.
// ---------------------------------------------------------------------------

export const Route = createFileRoute("/_app/videos/linha")({
  validateSearch: (search: Record<string, unknown>): { formato?: Formato; brief?: string } =>
    buscaDaLinha(search),
  component: NovaLinhaPage,
});

function NovaLinhaPage() {
  // os custos da cena saem em real: redesenha quando a cotação do dia chega
  useCotacao();
  const navigate = useNavigate();
  // o formato vale para o vídeo inteiro: escolhido aqui, trava depois da primeira cena
  const { formato: doEndereco, brief } = Route.useSearch();
  const [formato, setFormato] = useState<Formato>(doEndereco ?? FORMATO_DO_LOTE);
  const [voz, setVoz] = useState<string>(VOZ_DA_MARCA);
  const [legenda, setLegenda] = useState<LegendaEscolhida>({
    ligada: true,
    estilo: "caps",
    posicao: "bottom",
  });
  // a referência de estilo lida antes de o vídeo existir: fica na tela e vai no `linha_criar`
  // (o mesmo objeto que o painel entregou: o Desfazer dele confere por identidade)
  const [referencia, setReferencia] = useState<ReferenciaDoVideo | null>(null);
  const vozes = useBrandVoices();
  const vozDaMarca = (vozes.data ?? []).find((v) => v.id === brandIdOf(voz)) ?? null;
  const criar = useCriarVideoDaLinha();
  const ativos = useProducoesAtivas();
  const travaAtivos = bloqueioPorAtivos(ativos.data);
  const agora = useAgora();

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <CabecalhoDaLinha />
      <BarraDoVideo
        formato={formato}
        voz={<EscolhaDaVoz value={voz} onChange={setVoz} />}
        legenda={<EscolhaDaLegenda value={legenda} onChange={setLegenda} />}
        escolhaDoFormato={<EscolhaDoFormato value={formato} onChange={setFormato} />}
        direita="Formato, voz e legenda valem para o vídeo inteiro. O formato não muda depois da primeira cena."
      />
      {travaAtivos ? <ProducoesAtivasAviso texto={travaAtivos} /> : null}
      <CenaForm
        formato={formato}
        numero={1}
        modo="nova"
        ideia={brief}
        legenda={legenda.ligada}
        narracaoNa={vozDaMarca?.provider === "heygen" ? "HeyGen" : "ElevenLabs"}
        vozNome={vozDaMarca ? `Voz ${vozDaMarca.name}` : "Voz padrão da marca"}
        // depois do sim do servidor o botão segue em carregamento até a página do vídeo abrir
        enviando={criar.isPending || criar.isSuccess}
        bloqueio={travaAtivos}
        referencia={referencia}
        onReferencia={setReferencia}
        onGerar={(cena) =>
          // a confirmação com o custo fecha quando o servidor responde
          new Promise<void>((resolve) =>
            criar.mutate(
              {
                formato,
                voz: vozDaMarca,
                legenda: legenda.ligada
                  ? { ligada: true, estilo: legenda.estilo, posicao: legenda.posicao }
                  : { ligada: false },
                cena,
                referencia,
              },
              {
                onSuccess: ({ job_id }) => {
                  toast.success("A cena 1 entrou na fila.", {
                    description: "Acompanhe aqui: ela aparece pronta na linha do tempo.",
                  });
                  void navigate({ to: "/videos/$jobId", params: { jobId: job_id }, replace: true });
                },
                onError: (err) =>
                  toast.error("Não deu para gerar a cena", { description: err.message }),
                onSettled: () => resolve(),
              },
            ),
          )
        }
      />
      <Trilho
        formato={formato}
        linha={null}
        escolhida={null}
        onEscolher={() => undefined}
        escrevendo={1}
        nomeDoModelo={(id) => id}
        agora={agora}
      />
    </div>
  );
}
