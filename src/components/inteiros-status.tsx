// Estado da peça criada como imagem (lote 3 de docs/slide-inteiro-plano.md), no
// próprio item: trabalho longo em segundo plano, então status aqui, sem overlay.
// Andando: quantos de quantos, que pode sair da tela e o que espera o fim.
// Terminou: o efeito de conclusão e o próximo passo; depois, o resumo enquanto
// algum slide seguir com o desenho de antes. Parou: o que aconteceu e o próximo
// passo. Sem botão (decisão de 16/11/2026): o que parou continua sozinho com a
// peça aberta, e o que não começou no Criar começa sozinho
// (useInteirosSozinhos); o que depende da pessoa (créditos, Ajustes › IA) é dito
// na frase. Usado na página da peça e no Criar (StepPublish).

import { Link } from "@tanstack/react-router";

import { slidesSaemComoImagem } from "@/components/criar/gerar-gate";
import { SuccessBurst } from "@/components/ui/feedback";
import { Spinner } from "@/components/ui/spinner";
import { useAppSetting, type AiProviders } from "@/hooks/use-app-settings";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useInteirosSozinhos, type PecaDosInteiros } from "@/hooks/use-retomar-inteiros";
import {
  andamentoDosInteiros,
  desenhoDeAntesAgora,
  fraseDoNaoComecouNaTela,
  partidaRecomeca,
  type SlideComInteiro,
} from "@/lib/inteiro";

export function InteirosStatus({
  piece,
  slides,
  compacto = false,
}: {
  piece: PecaDosInteiros;
  /** os slides de agora: o resumo do fim conta os que ainda seguem com o desenho de antes */
  slides?: readonly (SlideComInteiro & { index: number })[];
  /** linha pequena (faixa do Criar) em vez do bloco da página da peça */
  compacto?: boolean;
}) {
  const providers = useAppSetting<AiProviders>("ai_providers");
  // a IA de imagem de Ajustes › IA cria slide como imagem (enquanto carrega, nada começa sozinho)
  const capaz = !providers.isLoading && slidesSaemComoImagem(providers.data?.image);
  const sozinho = useInteirosSozinhos(piece, { capaz });
  const { isAdmin } = useIsAdmin();
  const rascunho = piece.status === "draft";
  const { job } = sozinho;
  // texto da tela nunca abaixo de 13px, também na faixa do Criar
  const texto = "text-sm";
  const ajustesIa = (
    <Link
      to="/config"
      search={{ aba: "ia" }}
      className="font-medium text-[var(--via-text-primary)] underline"
    >
      Abrir Ajustes › IA
    </Link>
  );
  // no Criar, o motivo de cada slide e o andamento estão na página da peça
  const abrirPeca = (rotulo: string) => (
    <Link
      to="/biblioteca/$pieceId"
      params={{ pieceId: piece.id }}
      className="font-medium text-[var(--via-text-primary)] underline"
    >
      {rotulo}
    </Link>
  );

  if (!job) {
    // os slides não começaram como imagem no Criar: começam sozinhos com a peça aberta
    const registro = sozinho.naoComecou;
    if (!registro || providers.isLoading) return null;
    if (sozinho.comecando) {
      return (
        <p
          role="status"
          aria-busy="true"
          className={`inline-flex items-center gap-1.5 text-[var(--via-text-muted)] ${texto}`}
          data-testid="slides-comecando"
        >
          <Spinner className="size-3.5" />
          Começando os slides como imagem…
        </p>
      );
    }
    const pedeModelo = partidaRecomeca(registro.motivo) && !capaz;
    return (
      <p
        role="status"
        className={`text-[var(--via-text-primary)] ${texto}`}
        data-testid="slides-nao-comecaram"
      >
        {fraseDoNaoComecouNaTela(registro, {
          onde: compacto ? "criar" : "peca",
          capaz,
          admin: isAdmin,
          jaTentou: sozinho.comecoFalhou,
        })}
        {pedeModelo && isAdmin ? <> {ajustesIa}</> : null}
        {compacto ? <> {abrirPeca("Abrir a peça")}</> : null}
      </p>
    );
  }

  const andamento = andamentoDosInteiros(job, sozinho.agora, {
    admin: isAdmin,
    capaz,
    jaTentou: sozinho.jaTentou,
    retomando: sozinho.retomando,
    desenhoDeAntes: desenhoDeAntesAgora(job, slides),
    // no Criar, o motivo de cada slide está na página da peça (o link abaixo leva lá)
    onde: compacto ? "peca" : "slide",
  });
  if (!andamento) return null;
  // no Criar, slide que seguiu com o desenho de antes: o motivo está na peça
  const abrirPecaInteira =
    compacto && andamento.desenhoDeAntes > 0 ? abrirPeca("Abrir a peça inteira") : null;

  if (andamento.estado === "andando") {
    return (
      <p
        role="status"
        aria-busy="true"
        className={`flex items-start gap-1.5 tabular-nums text-[var(--via-text-muted)] ${texto}`}
      >
        <Spinner className="mt-0.5 size-3.5 shrink-0" />
        <span>{andamento.texto}</span>
      </p>
    );
  }

  // a parada porque a peça saiu da revisão aparece em qualquer estado da peça
  const paradaDaPeca = andamento.estado === "parou" && job.parada === "peca";
  // o resto (a retomada, o fim, o resumo) só na peça em revisão
  if (!rascunho && !paradaDaPeca) return null;

  if (andamento.estado === "pronto") {
    // terminou: o efeito de conclusão com a marca (no Criar, a versão de uma linha)
    return (
      <div className="space-y-1.5">
        <SuccessBurst
          compacto={compacto}
          title={
            andamento.desenhoDeAntes ? "Criação dos slides concluída" : "Slides criados como imagem"
          }
          detail={andamento.texto}
        />
        {abrirPecaInteira ? <p className={texto}>{abrirPecaInteira}</p> : null}
      </div>
    );
  }
  if (andamento.estado === "resumo") {
    return (
      <p role="status" className={`text-[var(--via-text-primary)] ${texto}`}>
        {andamento.texto}
        {abrirPecaInteira ? <> {abrirPecaInteira}</> : null}
      </p>
    );
  }

  // parado ou parou: o que aconteceu e o próximo passo (continua sozinho ou depende da pessoa)
  return (
    <p
      role="status"
      aria-live="polite"
      aria-busy={andamento.trabalhando}
      className={`flex flex-wrap items-start gap-x-1.5 gap-y-1 tabular-nums text-[var(--via-text-primary)] ${texto}`}
    >
      {andamento.trabalhando ? <Spinner className="mt-0.5 size-3.5 shrink-0" /> : null}
      <span className="min-w-0 flex-1">
        {andamento.texto}
        {andamento.ajustes && isAdmin ? <> {ajustesIa}</> : null}
      </span>
    </p>
  );
}
