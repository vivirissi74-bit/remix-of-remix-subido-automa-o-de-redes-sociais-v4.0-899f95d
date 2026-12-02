import { Undo2 } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { AiChoiceLine } from "@/components/ai-choice-line";
import { BrandIcon } from "@/components/brand-icon";
import { BrandVoiceSwitch } from "@/components/criar/brand-voice-switch";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { DEFAULT_PROVIDER, DRIVER_BRAND } from "@/components/ai-role-grid";
import { useAppSetting, type AiProviders } from "@/hooks/use-app-settings";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { PromptAssistError, useEscreverIncluido } from "@/hooks/use-prompt-assist";
import type { PedidoDeRoteiro } from "@/hooks/use-roteiro-pedidos";
import { openIntegration } from "@/lib/integration-modal";
import type { ContextoDeEscrita, TipoDeEscrita } from "@/lib/receitas-de-video";
import { toast } from "@/lib/toast";

// ---------------------------------------------------------------------------
// "Escrever": a IA de Texto escolhida em Ajustes (papel Gerador; Gemini incluso
// por padrão, ou a chave da pessoa: OpenAI, Grok, Claude) escreve o campo na
// hora, com a receita do tipo, e o texto entra no campo. Vale para todo usuário.
//
// Claude em Vídeos (decisão de 12/11/2026): "Pedir ao seu Claude" saiu dos
// campos de texto de vídeo (roteiro, fala, cena, briefing). O conector segue
// só para edição e montagem, pelo código do vídeo (components/video/video-code).
// O nome do arquivo e do hook ficou para não mexer em quem importa.
//
// Mesmo padrão do Criar (pedido do Samuel, 12/11/2026): embaixo do campo, o
// cartão "IA desta peça" (quem escreve, com Trocar) e o "Seguir a voz da
// marca", os mesmos componentes do Criar. Tela com mais de um campo mostra o
// cartão uma vez só (`semIa` nos outros).
//
// Um botão por campo (lote 4, 16/11/2026): "Escrever" só nos campos de fala. Campo
// de prompt (a ideia do vídeo de cenas, o que mudar no cenário) passa `semBotao`: o
// botão da barra é o "Melhorar prompt", e esta config só dá o cartão e a voz da marca.
//
// Na cena da linha do tempo (Lote 2, 18/11/2026): o campo da cena mostra só o cartão de IA
// (`semVozDaMarca`: a marca nunca muda a imagem), e o da narração mostra só a voz da marca
// (`semCartao`), com o botão "Escrever a fala" (`rotulo`). A narração escreve também com a
// fala vazia, a partir do texto da cena (`vazioVale`).
// ---------------------------------------------------------------------------

export interface EscritaConfig {
  tipo: TipoDeEscrita;
  /** O campo da tela (vai no contexto da escrita). */
  alvo: string;
  /** Modelo, limite, duração, apresentador, voz, formato. */
  contexto?: Omit<ContextoDeEscrita, "alvo">;
  /** O texto chegou e entrou no campo: quem chama lê a saída estruturada. */
  onEntrega?: (pedido: PedidoDeRoteiro) => void;
  /**
   * "Voz da marca" (decisão de 12/11/2026): desligada, o tom e o público vêm do
   * que a pessoa escreveu. Passe com `onSeguirMarcaChange` para a página guardar a
   * escolha (e mandar no job do vídeo); sem eles, o campo guarda sozinho, desligada.
   */
  seguirMarca?: boolean;
  onSeguirMarcaChange?: (seguir: boolean) => void;
  /**
   * Outro campo da mesma tela já mostra o cartão de IA e a voz da marca: este não
   * repete (passe o mesmo `seguirMarca` a todos os campos da tela).
   */
  semIa?: boolean;
  /** Cartão a mais na grade de IA (ex.: quem cria as imagens das cenas). */
  imagem?: ReactNode;
  /**
   * Campo de prompt: sem o botão "Escrever" (o campo mostra "Melhorar prompt"); ficam o
   * cartão de IA e a voz da marca embaixo do campo.
   */
  semBotao?: boolean;
  /** Sem o cartão de IA (outro campo da tela já o mostra); a voz da marca fica. */
  semCartao?: boolean;
  /** Sem a voz da marca (ex.: a cena, em que a marca nunca entra); o cartão de IA fica. */
  semVozDaMarca?: boolean;
  /** O nome do botão e o gerúndio (padrão: "Escrever" / "Escrevendo…"). */
  rotulo?: { acao: string; andando: string };
  /** O botão liga e escreve também com o campo vazio (a receita escreve a partir do contexto). */
  vazioVale?: boolean;
  /** O toast quando o texto entra no campo (padrão: "Texto escrito. Revise e gere."). */
  toastAoEscrever?: string;
}

/**
 * O "Escrever" deste campo. Devolve o botão (vai na barra do campo) e a faixa
 * (vai embaixo do campo). `config` null = campo sem escrita: nada.
 */
export function useEscreverComClaude(
  config: EscritaConfig | null,
  value: string,
  onChange: (next: string) => void,
  disabled = false,
): {
  botao: ReactNode;
  faixa: ReactNode;
  ocupado: boolean;
  /** A escolha da voz da marca deste campo: o "Melhorar prompt" segue a mesma. */
  seguirMarca?: boolean;
} {
  const { isAdmin } = useIsAdmin();
  const escreverAgora = useEscreverIncluido();
  const [resumoAgora, setResumoAgora] = useState<string | null>(null);
  // o "Escrever" sobrescreve o campo: guarda o PRIMEIRO texto da pessoa e o que a IA devolveu, para o
  // "Voltar ao meu texto" (vale enquanto o campo tem o texto devolvido; editou, some)
  const [volta, setVolta] = useState<{ original: string; devolvido: string } | null>(null);
  const [seguirMarcaLocal, setSeguirMarcaLocal] = useState(false);
  const providers = useAppSetting<AiProviders>("ai_providers");
  const gerador = providers.data?.generator ?? DEFAULT_PROVIDER;
  const onEntregaRef = useRef(config?.onEntrega);
  onEntregaRef.current = config?.onEntrega;

  if (!config) return { botao: null, faixa: null, ocupado: false };

  const seguirMarca = config.seguirMarca ?? seguirMarcaLocal;
  const mudarSeguirMarca = (seguir: boolean) => {
    if (config.seguirMarca === undefined) setSeguirMarcaLocal(seguir);
    config.onSeguirMarcaChange?.(seguir);
  };

  const pode = Boolean(value.trim()) || config.vazioVale === true;
  const escrever = () => {
    const texto = value.trim();
    if (!pode || escreverAgora.isPending) return;
    setResumoAgora(null);
    escreverAgora.mutate(
      {
        text: texto,
        tipo: config.tipo,
        contexto: { ...(config.contexto ?? {}), alvo: config.alvo },
        seguir_marca: seguirMarca,
      },
      {
        onSuccess: (r) => {
          // escreveu de novo em cima do que a IA já tinha escrito: o original continua o da pessoa
          setVolta((atual) => ({
            original: atual && atual.devolvido === value ? atual.original : value,
            devolvido: r.texto,
          }));
          onChange(r.texto);
          // quem chama lê a saída (briefing das cenas, resumo em português)
          onEntregaRef.current?.({
            id: `agora-${Date.now()}`,
            tipo: config.tipo,
            contexto: config.contexto ?? {},
            andamento: null,
            conversa: [],
            aguardando_pessoa: false,
            status: "entregue",
            briefing: texto,
            referencias: [],
            roteiro: r.texto,
            plano: null,
            saida: r.saida,
            erro: null,
            created_at: new Date().toISOString(),
          });
          setResumoAgora(r.saida?.resumo_pt ?? null);
          toast.success(config.toastAoEscrever ?? "Texto escrito. Revise e gere.");
        },
        onError: (err) => {
          if (err instanceof PromptAssistError && err.connect) {
            // conectar a chave do provedor é de admin (Ajustes › Integrações)
            if (isAdmin) openIntegration(err.connect);
            else toast.error("Peça a um administrador para conectar a IA de Texto em Ajustes.");
            return;
          }
          toast.error(err.message);
        },
      },
    );
  };

  const botao = config.semBotao ? null : (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-7 px-2 text-[13px]"
        disabled={disabled || escreverAgora.isPending || !pode}
        onClick={escrever}
        aria-busy={escreverAgora.isPending}
        data-testid="prompt-escrever"
      >
        {escreverAgora.isPending ? <Spinner /> : <BrandIcon name={DRIVER_BRAND[gerador.driver]} />}
        {escreverAgora.isPending
          ? (config.rotulo?.andando ?? "Escrevendo…")
          : (config.rotulo?.acao ?? "Escrever")}
      </Button>
    </>
  );

  const voltaVisivel = volta !== null && volta.devolvido === value && volta.original !== value;
  const faixa: ReactNode = (
    <div className="space-y-3">
      {voltaVisivel ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-2 h-7 px-2 text-sm"
          disabled={disabled || escreverAgora.isPending}
          onClick={() => {
            onChange(volta.original);
            setVolta(null);
          }}
          data-testid="escrita-voltar"
        >
          <Undo2 aria-hidden="true" />
          Voltar ao meu texto
        </Button>
      ) : null}
      {resumoAgora ? (
        // instrução em inglês para o modelo: a pessoa confere em português
        <p className="text-xs text-[var(--via-text-muted)]" data-testid="escrita-resumo">
          Em português: {resumoAgora}
        </p>
      ) : null}
      {config.semIa ? null : (
        <>
          {/* provedor, modelo e custo à vista antes do clique: o mesmo cartão do Criar */}
          {config.semCartao ? null : <AiChoiceLine papeis={["generator"]} extra={config.imagem} />}
          {/* desligada: o tom e o público vêm do que a pessoa escreveu */}
          {config.semVozDaMarca ? null : (
            <BrandVoiceSwitch
              checked={seguirMarca}
              onCheckedChange={mudarSeguirMarca}
              disabled={disabled || escreverAgora.isPending}
            />
          )}
        </>
      )}
    </div>
  );

  return { botao, faixa, ocupado: escreverAgora.isPending, seguirMarca };
}
