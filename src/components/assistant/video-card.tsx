import { ArrowRight, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
import type { AssistantAction } from "@/components/assistant/use-assistant-chat";
import {
  type AcaoDeVideo,
  botaoDoVideo,
  videoDoAssistente,
} from "@/components/assistant/catalogo-videos";
import { duracaoDoTutorial, partesDoPasso } from "@/lib/key-tutorials";

// ---------------------------------------------------------------------------
// Vídeo no chat do assistente (ação `show_video`). Nada pesa antes da hora: a
// capa (jpg, ~35 KB) só baixa quando o card aparece na tela (loading="lazy") e
// o vídeo só começa a baixar no play (preload="none", montado no clique).
// Só vídeos que já existem no app (catalogo-videos.ts). O botão do próximo passo
// que leva a tela de administrador (conectar, Ajustes) só aparece para admin: o
// servidor decide em `admin`, e o modal e o cofre conferem o papel de novo. O
// play é branco: a única ação navy do card é esse botão.
// ---------------------------------------------------------------------------

export function VideoCard({
  action,
  onAction,
}: {
  action: AcaoDeVideo;
  onAction: (a: AssistantAction) => void;
}) {
  const tutorial = videoDoAssistente(action.video);
  const [tocando, setTocando] = useState(false);
  const [erro, setErro] = useState(false);
  // o botão do play some ao tocar: o foco passa para o vídeo, não cai na página
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (tocando) video.current?.focus();
  }, [tocando]);
  if (!tutorial) return null;

  const duracao = duracaoDoTutorial(tutorial.segundos);
  const proximo = botaoDoVideo(action);

  return (
    <figure className="overflow-hidden rounded-[var(--via-radius-md)] border border-[var(--via-border-soft)] bg-white">
      <div className="relative aspect-video bg-[var(--via-navy-04)]">
        {erro ? (
          <p
            role="alert"
            className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-[var(--via-text-muted)]"
          >
            Não deu para carregar o vídeo. Siga os passos abaixo.
          </p>
        ) : tocando ? (
          <video
            ref={video}
            src={tutorial.mp4}
            poster={tutorial.jpg}
            controls
            autoPlay
            playsInline
            preload="none"
            aria-label={`Vídeo: ${tutorial.titulo}`}
            onError={() => setErro(true)}
            className="size-full object-contain"
          />
        ) : (
          <button
            type="button"
            onClick={() => setTocando(true)}
            aria-label={`Assistir: ${tutorial.titulo} (${duracao})`}
            className="group absolute inset-0 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--via-navy)]"
          >
            <img
              src={tutorial.jpg}
              alt=""
              loading="lazy"
              decoding="async"
              className="size-full object-cover"
            />
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="flex size-12 items-center justify-center rounded-full border border-[var(--via-border-soft)] bg-white text-[var(--via-navy)] transition-transform duration-150 group-hover:scale-105 [&_svg]:size-5">
                <Play aria-hidden="true" />
              </span>
            </span>
          </button>
        )}
      </div>

      <figcaption className="space-y-3 p-3">
        <div className="flex items-center gap-2">
          {tutorial.marca ? <BrandIcon name={tutorial.marca} className="size-4 shrink-0" /> : null}
          <p className="text-sm font-medium text-[var(--via-text-primary)]">{tutorial.titulo}</p>
        </div>
        <p className="text-[13px] text-[var(--via-text-muted)]">Vídeo de {duracao}</p>
        <ol className="space-y-1.5">
          {tutorial.passos.map((passo, index) => (
            <li key={passo} className="flex gap-2 text-sm leading-5 text-[var(--via-text-body)]">
              <span
                aria-hidden="true"
                className="w-4 shrink-0 font-medium tabular-nums text-[var(--via-navy)]"
              >
                {index + 1}.
              </span>
              <span>
                {partesDoPasso(passo).map((parte, i) =>
                  parte.destaque ? (
                    <span key={i} className="font-medium text-[var(--via-text-primary)]">
                      {parte.texto}
                    </span>
                  ) : (
                    <span key={i}>{parte.texto}</span>
                  ),
                )}
              </span>
            </li>
          ))}
        </ol>
        {proximo ? (
          <Button type="button" size="sm" onClick={() => onAction(proximo)}>
            {proximo.type === "open_integration" && tutorial.marca ? (
              <BrandIcon name={tutorial.marca} />
            ) : null}
            {proximo.label}
            <ArrowRight aria-hidden="true" />
          </Button>
        ) : null}
      </figcaption>
    </figure>
  );
}
