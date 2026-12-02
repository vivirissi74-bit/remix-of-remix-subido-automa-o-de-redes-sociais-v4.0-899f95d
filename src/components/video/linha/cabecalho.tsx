import { Link } from "@tanstack/react-router";
import { ArrowLeft, ChevronDown, Lock, Plus } from "lucide-react";
import type { ReactNode } from "react";

import { PageEyebrow } from "@/components/page-header";
import { VideoCodeChip } from "@/components/video/video-code";
import { VoiceSelect } from "@/components/voices/voice-select";
import { Button } from "@/components/ui/button";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  CAPTION_POSITION_OPTIONS,
  CAPTION_STYLE_OPTIONS,
  type CaptionPosition,
  type CaptionStyle,
} from "@/hooks/use-director-jobs";
import { TELA_DO_FORMATO } from "@/lib/linha-da-tela";
import type { Formato } from "@/lib/linha-do-tempo";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Topo da página do vídeo de cenas: voltar, eyebrow do grupo, título,
// descrição e o código do vídeo; e a barra do vídeo inteiro (formato, voz,
// legenda), que vale para todas as cenas.
// ---------------------------------------------------------------------------

export function CabecalhoDaLinha({
  jobId,
  titulo = "Vídeo de cenas",
  descricao = "Monte o vídeo cena a cena. Cada cena já sai com a fala e a legenda que você pedir.",
  acoes,
}: {
  jobId?: string | null;
  titulo?: string;
  descricao?: string;
  /** ações de texto ao lado do código do vídeo (ex.: Baixar) */
  acoes?: ReactNode;
}) {
  return (
    <div className="space-y-3">
      <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
        <Link to="/videos">
          <ArrowLeft aria-hidden="true" /> Vídeos
        </Link>
      </Button>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <PageEyebrow />
          <h1 className="text-3xl font-medium tracking-[-0.025em] text-[var(--via-text-primary)]">
            {titulo}
          </h1>
          <p className="mt-1 text-sm text-[var(--via-text-muted)]">{descricao}</p>
        </div>
        {jobId || acoes ? (
          <div className="flex flex-wrap items-center gap-2">
            {jobId ? <VideoCodeChip jobId={jobId} /> : null}
            {acoes}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** A barra do vídeo inteiro: os ajustes à esquerda e o resumo (ou a regra) à direita. */
export function BarraDoVideo({
  formato,
  voz,
  legenda,
  direita,
  escolhaDoFormato,
}: {
  formato: Formato;
  voz: ReactNode;
  legenda: ReactNode;
  direita?: ReactNode;
  /** no lugar da pílula travada: a escolha (vídeo novo) ou o formato com a explicação */
  escolhaDoFormato?: ReactNode;
}) {
  return (
    <div
      className="flex flex-wrap items-center gap-2 text-xs text-[var(--via-text-muted)]"
      data-testid="linha-barra"
    >
      {escolhaDoFormato ?? (
        <Pilula rotulo="Formato" title="O formato vale para o vídeo inteiro.">
          {TELA_DO_FORMATO[formato].nome}
          <Lock aria-hidden="true" className="size-3.5 text-[var(--via-text-muted)]" />
        </Pilula>
      )}
      {voz}
      {legenda}
      {direita ? <span className="ml-auto text-right">{direita}</span> : null}
    </div>
  );
}

/** Ajuste do vídeo mostrado como valor (o vídeo já existe: não muda mais). */
export function Pilula({
  rotulo,
  children,
  title,
}: {
  rotulo: string;
  children: ReactNode;
  title?: string;
}) {
  return (
    <span
      title={title}
      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--via-border)] bg-white px-3 text-xs text-[var(--via-text-primary)]"
    >
      <span className="text-[var(--via-text-muted)]">{rotulo}</span>
      {children}
    </span>
  );
}

/** A voz do vídeo, escolhida antes da primeira cena (as vozes da marca e "Criar voz…"). */
export function EscolhaDaVoz({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <span className="inline-flex items-center gap-2">
      <Label htmlFor="linha-voz" className="text-xs font-normal text-[var(--via-text-muted)]">
        Voz
      </Label>
      <VoiceSelect
        id="linha-voz"
        value={value}
        onChange={(next) => onChange(next)}
        options={[{ value: VOZ_DA_MARCA, label: "Voz padrão da marca" }]}
        // a fala entra no clipe como MP3: o motor da cena junta só a voz da ElevenLabs
        unusable={(v) => (v.provider === "elevenlabs" ? null : "não vale nas cenas")}
        className="w-56"
      />
    </span>
  );
}

/** Valor da voz padrão no seletor (o servidor segue a ordem de sempre). */
export const VOZ_DA_MARCA = "marca";

export interface LegendaEscolhida {
  ligada: boolean;
  estilo: CaptionStyle;
  posicao: CaptionPosition;
}

/** A legenda do vídeo: liga e desliga, estilo e posição (as mesmas opções do vídeo de cenas). */
export function EscolhaDaLegenda({
  value,
  onChange,
}: {
  value: LegendaEscolhida;
  onChange: (next: LegendaEscolhida) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--via-border)] bg-white px-3 text-xs text-[var(--via-text-primary)] transition-colors hover:bg-[var(--via-navy-06)] focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]",
          )}
          data-testid="linha-legenda"
        >
          <span className="text-[var(--via-text-muted)]">Legenda</span>
          {value.ligada ? "Ligada" : "Desligada"}
          <ChevronDown aria-hidden="true" className="size-3.5 text-[var(--via-text-muted)]" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 space-y-4">
        <label className="flex items-center gap-2.5 text-sm font-medium text-[var(--via-text-primary)]">
          <Switch
            checked={value.ligada}
            onCheckedChange={(ligada) => onChange({ ...value, ligada })}
            data-testid="linha-legenda-ligada"
          />
          Legenda nas cenas com fala
        </label>
        {value.ligada ? (
          <div className="grid gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="linha-legenda-estilo">Estilo e animação</Label>
              <Select
                value={value.estilo}
                onValueChange={(v) => onChange({ ...value, estilo: v as CaptionStyle })}
              >
                <SelectTrigger id="linha-legenda-estilo">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CAPTION_STYLE_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="linha-legenda-posicao">Posição</Label>
              <Select
                value={value.posicao}
                onValueChange={(v) => onChange({ ...value, posicao: v as CaptionPosition })}
              >
                <SelectTrigger id="linha-legenda-posicao">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CAPTION_POSITION_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        ) : (
          <p className="text-sm text-[var(--via-text-muted)]">
            As cenas saem só com a fala, sem texto na tela.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}

const OUTRO_FORMATO: Record<Formato, Formato> = { "9:16": "16:9", "16:9": "9:16" };

/** O desenho do formato (retângulo em pé ou deitado), como no protótipo. */
function IconeDoFormato({ formato }: { formato: Formato }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block rounded-[2px] border-[1.5px] border-current",
        TELA_DO_FORMATO[formato].empilhado ? "h-2 w-3.5" : "h-3.5 w-2",
      )}
    />
  );
}

/** A escolha do formato, antes da primeira cena: vale para o vídeo inteiro. */
export function EscolhaDoFormato({
  value,
  onChange,
}: {
  value: Formato;
  onChange: (formato: Formato) => void;
}) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="text-xs text-[var(--via-text-muted)]" id="linha-formato">
        Formato
      </span>
      <span className="inline-flex gap-1.5" role="group" aria-labelledby="linha-formato">
        {(Object.keys(TELA_DO_FORMATO) as Formato[]).map((f) => (
          <ChoiceChip
            key={f}
            selected={value === f}
            icon={<IconeDoFormato formato={f} />}
            onClick={() => onChange(f)}
            data-testid={`linha-formato-${f.replace(":", "x")}`}
          >
            {TELA_DO_FORMATO[f].nome}
          </ChoiceChip>
        ))}
      </span>
    </span>
  );
}

/**
 * O formato travado depois da primeira cena: tocar explica por que não muda e
 * oferece começar outro vídeo no outro formato (protótipo, estado `formato`).
 */
export function FormatoTravado({ formato }: { formato: Formato }) {
  const outro = OUTRO_FORMATO[formato];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--via-border)] bg-white px-3 text-xs text-[var(--via-text-primary)] transition-colors hover:bg-[var(--via-navy-06)] focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]"
          data-testid="linha-formato-travado"
        >
          <span className="text-[var(--via-text-muted)]">Formato</span>
          <IconeDoFormato formato={formato} />
          {TELA_DO_FORMATO[formato].nome}
          <Lock aria-hidden="true" className="size-3.5 text-[var(--via-text-muted)]" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 space-y-2 text-sm text-[var(--via-text-body)]">
        <p className="font-medium text-[var(--via-text-primary)]">
          O formato vale para o vídeo inteiro
        </p>
        <p>
          Todas as cenas deste vídeo são {TELA_DO_FORMATO[formato].plural}, e as cenas prontas não
          mudam de formato. Para fazer em {TELA_DO_FORMATO[outro].palavra}, comece outro vídeo.
        </p>
        <Button asChild variant="ghost" size="sm" className="-ml-3">
          <Link to="/videos/linha" search={{ formato: outro }}>
            <Plus aria-hidden="true" />
            Começar um vídeo {TELA_DO_FORMATO[outro].palavra}
          </Link>
        </Button>
      </PopoverContent>
    </Popover>
  );
}
