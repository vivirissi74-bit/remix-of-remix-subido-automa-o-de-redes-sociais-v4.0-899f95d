import { AlertTriangle, CheckCircle2, Clock, Database, Server } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Link } from "@tanstack/react-router";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { humanizeError } from "@/lib/humanize-error";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { VideoParadoAviso } from "@/components/video/video-parado-aviso";
import { useAppSetting } from "@/hooks/use-app-settings";
import { MINUTOS_PARA_TRAVADO, refDoProjeto, useInstanceHealth } from "@/hooks/use-instance-health";
import { PIECE_STATUS_LABELS } from "@/hooks/use-content-pieces";

// ---------------------------------------------------------------------------
// Aba INSTÂNCIA (F5.4) — o diagnóstico desta implementação.
//
// Estava como "em construção — chega na fase F5", que é anotação de plano
// interno exposta ao usuário: quem abre a aba não sabe o que é uma fase, e
// muito menos o que é uma instância.
//
// Uma INSTÂNCIA é uma implementação inteira do Content Engine para UM cliente:
// projeto, banco e deploy próprios. O isolamento é físico — não há multi-tenant
// nem `tenant_id`. Instância nova nasce de um Remix do template.
// ---------------------------------------------------------------------------

function Linha({ rotulo, valor }: { rotulo: string; valor: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-border py-2 last:border-0">
      <span className="text-sm text-muted-foreground">{rotulo}</span>
      <span className="text-right text-sm font-medium text-foreground">{valor}</span>
    </div>
  );
}

export function InstancePanel() {
  const saude = useInstanceHealth();
  const onboarding = useAppSetting<{ brand_name?: string }>("onboarding");
  const ref = refDoProjeto();
  const d = saude.data;

  return (
    <div className="space-y-6">
      {/* O que É uma instância — a pergunta que a aba precisa responder antes
          de mostrar número nenhum. */}
      <Alert>
        <Server className="size-4" aria-hidden="true" />
        <AlertTitle>Esta é uma instância dedicada</AlertTitle>
        <AlertDescription>
          Esta cópia da Automação de Redes Sociais é só sua: dados próprios, sem nenhuma outra
          marca. Use esta aba para conferir se as gerações estão rodando.
        </AlertDescription>
      </Alert>

      {saude.isError ? (
        // leitura falhou: sem isto as linhas abaixo mostravam zeros, como se fosse verdade
        <Alert variant="destructive" data-testid="instancia-erro">
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertTitle>Não deu para ler os números agora</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>Confira a conexão e tente de novo. Nada foi perdido.</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void saude.refetch()}
              disabled={saude.isFetching}
            >
              {saude.isFetching ? <Spinner /> : null}
              {saude.isFetching ? "Lendo…" : "Tentar de novo"}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {d && d.jobs.travados > 0 ? (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertTitle>
            {d.jobs.travados === 1 ? "1 geração travada" : `${d.jobs.travados} gerações travadas`}
          </AlertTitle>
          <AlertDescription>
            Sem avançar há mais de {MINUTOS_PARA_TRAVADO} min. O sistema tenta retomar a cada 5 min;
            se o número não cair, a geração falhou. Nesse caso, gere de novo em Criar.
          </AlertDescription>
        </Alert>
      ) : null}

      <VideoParadoAviso compacto />

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Database className="size-4 text-muted-foreground" aria-hidden="true" />
              Identidade
            </CardTitle>
            <CardDescription>Qual cópia é esta e qual versão gerou a última peça.</CardDescription>
          </CardHeader>
          <CardContent>
            <Linha rotulo="Projeto" valor={ref ? <code className="text-xs">{ref}</code> : "—"} />
            <Linha
              rotulo="Versão do motor"
              valor={d?.motor ? <code className="text-xs">{d.motor}</code> : "—"}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              {saude.isLoading || !d ? (
                <Clock className="size-4 text-muted-foreground" aria-hidden="true" />
              ) : d.jobs.travados === 0 ? (
                <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
              ) : (
                <AlertTriangle className="size-4 text-destructive" aria-hidden="true" />
              )}
              Saúde do motor
            </CardTitle>
            <CardDescription>Como estão as gerações agora.</CardDescription>
          </CardHeader>
          <CardContent>
            {saude.isLoading ? (
              <Skeleton className="h-24 w-full" />
            ) : !d ? (
              <p className="py-2 text-sm text-muted-foreground">Sem leitura no momento.</p>
            ) : d.jobs.total === 0 ? (
              // instância nova: o próximo passo no lugar de quatro linhas com zero
              <p className="py-2 text-sm text-muted-foreground">
                Nenhuma geração ainda. Os números aparecem depois da primeira peça.{" "}
                <Link
                  to="/criar"
                  className="font-medium text-foreground underline underline-offset-4"
                >
                  Criar a primeira peça
                </Link>
              </p>
            ) : (
              <>
                <Linha rotulo="Gerações no total" valor={d?.jobs.total ?? 0} />
                <Linha rotulo="Em andamento" valor={d?.jobs.emVoo ?? 0} />
                <Linha
                  rotulo="Travadas"
                  valor={
                    d && d.jobs.travados > 0 ? (
                      <Badge variant="destructive">{d.jobs.travados}</Badge>
                    ) : (
                      0
                    )
                  }
                />
                <Linha rotulo="Falhas acumuladas" valor={d?.jobs.falhos ?? 0} />
              </>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Volume</CardTitle>
          <CardDescription>O que existe hoje nesta cópia.</CardDescription>
        </CardHeader>
        <CardContent>
          <div>
            {saude.isLoading ? (
              <Skeleton className="h-32 w-full" />
            ) : !d ? (
              <p className="py-2 text-sm text-muted-foreground">Sem leitura no momento.</p>
            ) : Object.keys(d.pecas ?? {}).length === 0 ? (
              <p className="py-2 text-sm text-muted-foreground">Nenhuma peça gerada ainda.</p>
            ) : (
              Object.entries(d?.pecas ?? {})
                .sort((a, b) => b[1] - a[1])
                .map(([status, n]) => (
                  <Linha
                    key={status}
                    rotulo={
                      PIECE_STATUS_LABELS[status as keyof typeof PIECE_STATUS_LABELS] ?? status
                    }
                    valor={n}
                  />
                ))
            )}
          </div>
          {/* o Contexto saiu (23/11/2026): o volume mostra só as peças */}
        </CardContent>
      </Card>

      {d?.ultimaFalha ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Última falha</CardTitle>
            <CardDescription>
              {new Date(d.ultimaFalha.quando).toLocaleString("pt-BR")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="break-words text-sm text-muted-foreground">
              {d.ultimaFalha.erro ? humanizeError(d.ultimaFalha.erro) : "Sem mensagem registrada."}
            </p>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
