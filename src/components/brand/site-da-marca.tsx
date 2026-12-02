import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { FeedbackLabel } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useSiteDaMarca } from "@/hooks/use-site-da-marca";
import { humanizeError } from "@/lib/humanize-error";
import { siteNormalizado } from "@/lib/site-da-marca";
import { toast } from "@/lib/toast";

/**
 * Site da marca, editável depois do onboarding (decisão do Samuel, 13/11/2026).
 * O mesmo site do ladrilho "Do seu site": os dois leem e gravam pelo mesmo hook.
 */
export function SiteDaMarca() {
  const marca = useSiteDaMarca();
  const [texto, setTexto] = useState("");
  // o erro de formato só aparece depois que a pessoa sai do campo ou tenta salvar
  const [conferir, setConferir] = useState(false);
  const [feito, setFeito] = useState(false);

  useEffect(() => {
    setTexto(marca.site);
  }, [marca.site]);

  const site = siteNormalizado(texto);
  const invalido = conferir && texto.trim() !== "" && site === null;
  const igual = site === (siteNormalizado(marca.site) ?? "");

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setConferir(true);
    if (!site || igual) return;
    marca.salvar(site, {
      onSuccess: () => {
        setFeito(true);
        window.setTimeout(() => setFeito(false), 2500);
        toast.success("Site salvo", {
          description: "O próximo vídeo do Video Agent já sai com a marca do site.",
        });
      },
      onError: (err) => toast.error(humanizeError(err.message)),
    });
  };

  return (
    <section aria-labelledby="site-da-marca-titulo" className="space-y-3">
      <div className="space-y-1">
        <h2 id="site-da-marca-titulo" className="text-sm font-medium text-foreground">
          Site da marca
        </h2>
        <p className="text-sm text-muted-foreground">
          O Video Agent lê as cores, a fonte e o logo daqui para aplicar a marca nos vídeos. É o
          mesmo site do “Do seu site” abaixo.
        </p>
      </div>
      {marca.carregando ? (
        <Skeleton className="h-10 w-full max-w-md" />
      ) : marca.erro ? (
        <div className="flex flex-wrap items-center gap-3" role="status">
          <p className="text-sm text-[var(--via-text-muted)]">
            Não foi possível carregar o site da marca.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={marca.reler}>
            Tentar de novo
          </Button>
        </div>
      ) : marca.lendoAMarca ? (
        <p className="text-sm text-[var(--via-text-muted)]" role="status">
          A leitura da marca está em andamento. Quando ela terminar, o site aparece aqui para você
          conferir ou trocar.
        </p>
      ) : (
        <form onSubmit={onSubmit} className="space-y-2">
          <Label htmlFor="site-da-marca-campo">Endereço do site</Label>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              id="site-da-marca-campo"
              inputMode="url"
              autoComplete="off"
              placeholder="https://suamarca.com.br"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onBlur={() => setConferir(true)}
              aria-invalid={invalido}
              aria-describedby={invalido ? "site-da-marca-erro" : undefined}
              className="max-w-md"
            />
            <Button
              type="submit"
              variant="outline"
              disabled={!texto.trim() || igual || marca.salvando}
            >
              {marca.salvando ? (
                <>
                  <Spinner />
                  Salvando…
                </>
              ) : (
                <FeedbackLabel done={feito} doneLabel="Salvo">
                  Salvar site
                </FeedbackLabel>
              )}
            </Button>
          </div>
          {invalido ? (
            <p id="site-da-marca-erro" className="text-sm text-[var(--via-coral-dark)]">
              Esse endereço não parece um site. Use o endereço completo, como suamarca.com.br.
            </p>
          ) : null}
        </form>
      )}
    </section>
  );
}
