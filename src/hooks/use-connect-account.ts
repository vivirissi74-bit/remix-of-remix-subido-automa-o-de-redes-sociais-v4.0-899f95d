import { useDefaultAccountFormats } from "@/hooks/use-account-formats";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import {
  ZERNIO_PLATFORMS,
  ZERNIO_PLATFORM_LABELS,
  useConnectUrl,
  useZernioAccounts,
  type ZernioAccount,
  type ZernioPlatform,
} from "@/hooks/use-zernio";
import { abrirAbaEmBranco, levarAbaPara } from "@/lib/aba-de-autorizacao";
import { toast } from "@/lib/toast";
import { desempenhoKeys } from "@/queries/desempenho";
import {
  desfechoDaReconexao,
  desfechoDaVolta,
  onZernioConnected,
  releituras,
  trataAVolta,
  zernioReturnUrl,
  type ContaDaLista,
  type DesfechoDaReconexao,
  type DesfechoDaVolta,
} from "@/lib/zernio-return";

// ---------------------------------------------------------------------------
// Conectar uma conta (docs/contas-casos-de-uso.md, A1–A7). A autorização roda
// noutra aba; quando ela volta (/conectado), o sistema relê a lista até a
// conta aparecer e só então diz "conectado". Conta que entrou acima do limite
// do plano ou que não apareceu ganha a causa e a saída, nunca um falso sucesso.
// Reconectar (reconnect) é o mesmo caminho com outro desfecho: a mesma conta
// voltar é o sucesso, e quem chamou decide o fim (aoReconectar).
// ---------------------------------------------------------------------------

const label = (platform: string | null) =>
  platform ? (ZERNIO_PLATFORM_LABELS[platform as ZernioPlatform] ?? platform) : "Conta";

const isPlatform = (p: string | null): p is ZernioPlatform =>
  !!p && (ZERNIO_PLATFORMS as readonly string[]).includes(p);

/** "troque de perfil no Instagram" / "troque de conta no LinkedIn": a saída para outra conta. */
const trocarDeConta = (platform: string | null) =>
  platform === "instagram"
    ? "troque de perfil no Instagram"
    : `troque de conta no ${label(platform)}`;

const handleDe = (conta: ContaDaLista, rede: string) =>
  conta.username ? `@${conta.username.replace(/^@/, "")}` : rede;

/** Reconectar uma conta que já estava: a conta e o fim que a tela quer. */
export interface Reconexao {
  /** a conta que pediu a reconexão */
  conta: ContaDaLista;
  /** o que acontece quando a aba fechar (descrição do aviso de início) */
  aviso?: string;
  /** a aba voltou e a lista está sendo relida (a tela mostra que está conferindo) */
  aoVoltar?: () => void;
  /**
   * O fim, depois que a lista confirma a conta (que pode ter voltado com outro id).
   * Sem ele, o aviso "@x reconectada".
   */
  aoReconectar?: (conta: ContaDaLista) => void | Promise<void>;
  /** a lista não confirmou a conta (o aviso com a causa e o "Tentar de novo" já saiu) */
  aoFalhar?: () => void;
}

export function useConnectAccount({ formatos = true }: { formatos?: boolean } = {}) {
  const accountsQuery = useZernioAccounts();
  // conectou: a conta já publica os formatos da rede dela. `formatos: false` (Desempenho,
  // que só reconecta): não lê nem grava os formatos, para a tela não ganhar um pedido
  // a mais (teto de pedidos por tela, e2e/orcamento-tetos.ts); Contas cuida deles
  useDefaultAccountFormats(accountsQuery.data, formatos);
  const connectUrl = useConnectUrl();
  const queryClient = useQueryClient();
  const { refetch } = accountsQuery;
  // a lista DE ANTES, com id e @: é ela que diz se a conta que voltou é nova ou a mesma
  const before = useRef<ZernioAccount[]>([]);
  // só a aba que abriu a autorização sabe a lista de antes; outra aba do app ignora o aviso
  const armado = useRef(false);
  // conectar (null) ou reconectar (a conta e o fim): o desfecho da volta depende disso
  const reconexaoAtual = useRef<Reconexao | null>(null);
  const again = useRef<(platform: ZernioPlatform, reconexao: Reconexao | null) => void>(
    () => undefined,
  );
  /** Contas que chegaram nesta visita: a tela destaca como NOVA. */
  const [arrived, setArrived] = useState<string[]>([]);

  useEffect(
    () =>
      onZernioConnected((payload) => {
        const reconexao = reconexaoAtual.current;
        // só a aba que abriu a autorização, e na reconexão só a volta da rede da conta
        if (!trataAVolta(armado.current, reconexao?.conta ?? null, payload)) return;
        // uma volta por autorização: um aviso de /conectado que chegue depois (outra aba,
        // outra conta) não é tratado como esta. Conectar de novo ou "Tentar de novo" rearma.
        armado.current = false;
        reconexaoAtual.current = null;
        // sem a rede na volta, a da conta que pediu a reconexão
        const platform = payload.platform ?? reconexao?.conta.platform ?? null;
        const rede = label(platform);
        const tentarDeNovo = isPlatform(platform)
          ? {
              action: {
                label: "Tentar de novo",
                onClick: () => again.current(platform, reconexao),
              },
            }
          : {};
        reconexao?.aoVoltar?.();
        void (async () => {
          // o Zernio leva alguns segundos para listar a conta nova
          const desfecho = await releituras<DesfechoDaVolta | DesfechoDaReconexao>(
            async (tentativa) => {
              const { data } = await refetch();
              const lista = data ?? [];
              if (!reconexao) return desfechoDaVolta(lista, payload, before.current);
              const d = desfechoDaReconexao(lista, payload, before.current, reconexao.conta);
              // só a permanência na lista: mais uma leitura, caso o Zernio esteja recriando a conta
              return d.tipo === "reconectada" && d.porPermanencia && tentativa === 0
                ? { tipo: "esperando" }
                : d;
            },
            (d) => d.tipo !== "esperando",
          );

          if (desfecho.tipo === "esperando") {
            reconexao?.aoFalhar?.();
            if (reconexao && "pedeReconexao" in desfecho && desfecho.pedeReconexao) {
              // a conta continua na lista, mas o Zernio ainda a marca sem acesso
              toast.error(`${handleDe(reconexao.conta, rede)} voltou, mas ainda pede reconexão`, {
                description:
                  "Tente de novo; se continuar, desconecte a conta em Contas e adicione de novo.",
                duration: 15000,
                ...tentarDeNovo,
              });
            } else if (reconexao) {
              toast.error(`${rede} não voltou na lista de contas`, {
                description:
                  "Tente de novo; se continuar, desconecte a conta em Contas e adicione de novo.",
                duration: 15000,
                ...tentarDeNovo,
              });
            } else {
              toast.error("A conta nova não chegou", {
                description: `Se autorizou a mesma conta, ${trocarDeConta(platform)} e tente de novo.`,
                duration: 15000,
                ...tentarDeNovo,
              });
            }
            return;
          }

          const conta = desfecho.conta;
          const handle = handleDe(conta, rede);
          // a conta chegou (ou voltou): a leitura de seguidores feita antes dela não a
          // tem, e sem reler a linha de Contas diria "aparecem amanhã" por até 15 min
          if (desfecho.tipo !== "outra" && desfecho.tipo !== "mesmo") {
            void queryClient.invalidateQueries({ queryKey: desempenhoKeys.seguidoresTodos() });
          }
          if (desfecho.tipo === "reconectada") {
            if (reconexao?.aoReconectar) await reconexao.aoReconectar(conta);
            else toast.success(`${handle} reconectada`);
            return;
          }
          // daqui para baixo a reconexão não aconteceu: quem pediu volta ao estado de antes
          reconexao?.aoFalhar?.();
          if (desfecho.tipo === "outra") {
            toast.info(`Você autorizou ${handle}`, {
              description: `Para reconectar ${handleDe(reconexao?.conta ?? conta, rede)}, ${trocarDeConta(platform)} e clique em Tentar de novo.`,
              duration: 15000,
              ...tentarDeNovo,
            });
            return;
          }
          if (desfecho.tipo === "mesmo") {
            // F6b: a mesma conta autorizada de novo não é "conectada"; nenhuma linha nova
            toast.info(`Você autorizou ${handle} de novo`, {
              description: `Para conectar outra conta, ${trocarDeConta(platform)} e clique em Tentar de novo.`,
              duration: 15000,
              ...tentarDeNovo,
            });
            return;
          }
          setArrived((ids) => (ids.includes(conta.accountId) ? ids : [...ids, conta.accountId]));
          if (desfecho.tipo === "fora_do_plano") {
            toast.warning(`${handle} passou do limite do seu plano no Zernio`, {
              description:
                "A conta entrou, mas não publica nem mede até você aumentar o plano ou desconectar outra.",
              duration: 15000,
            });
          } else {
            toast.success(`${handle} conectada`, {
              // ao reconectar, a tela pode não ser Contas (Desempenho): diz onde ela está
              description: reconexao
                ? "Ela aparece em Contas."
                : "Marque o que esta conta publica.",
            });
          }
        })();
      }),
    [refetch, queryClient],
  );

  const iniciar = (platform: ZernioPlatform, reconexao: Reconexao | null) => {
    before.current = accountsQuery.data ?? [];
    armado.current = true;
    reconexaoAtual.current = reconexao;
    // a aba abre no clique (o endereço só chega depois da ida ao servidor, fora do gesto,
    // quando o bloqueador barraria); com "noopener" o window.open devolve null mesmo aberta
    const aba = abrirAbaEmBranco();
    connectUrl.mutate(
      { platform, redirectUrl: zernioReturnUrl() },
      {
        onSuccess: (url) => {
          const estado = levarAbaPara(aba, url);
          if (estado === "aberta") {
            if (reconexao) {
              toast.info(`Autorize o ${label(platform)} na aba que abriu`, {
                description:
                  reconexao.aviso ??
                  "Quando terminar, ela fecha sozinha e a conta fica em dia aqui.",
              });
            } else {
              toast.info("Autorize a conta na aba que abriu", {
                description: "Quando terminar, ela fecha sozinha e a conta aparece aqui.",
              });
            }
          } else {
            // bloqueada de verdade (ou fechada antes do endereço): um clique real abre
            toast.info(
              estado === "bloqueada"
                ? "O navegador bloqueou a aba de autorização"
                : "A aba de autorização foi fechada",
              {
                description: "Clique em Abrir para autorizar a conta.",
                duration: 15000,
                action: { label: "Abrir", onClick: () => window.open(url, "_blank", "noopener") },
              },
            );
          }
        },
        onError: (error) => {
          // a aba em branco aberta no clique não tem para onde ir
          aba?.close();
          // não abriu a autorização: nenhuma volta é desta tentativa
          armado.current = false;
          reconexaoAtual.current = null;
          toast.error(
            reconexao
              ? "Não foi possível iniciar a reconexão"
              : "Não foi possível iniciar a conexão",
            { description: error.message },
          );
        },
      },
    );
  };
  again.current = iniciar;

  /** Conectar uma conta nova. */
  const connect = (platform: ZernioPlatform) => iniciar(platform, null);
  /** Reconectar uma conta que já estava: a mesma conta voltar é o sucesso. */
  const reconnect = (platform: ZernioPlatform, reconexao: Reconexao) =>
    iniciar(platform, reconexao);

  return { connect, reconnect, connecting: connectUrl.isPending, arrived, accountsQuery };
}
