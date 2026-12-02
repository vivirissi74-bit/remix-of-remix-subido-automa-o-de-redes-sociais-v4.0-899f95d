import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRight, Mic, UserRound } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { PageHeader } from "@/components/page-header";
import { useAvatars } from "@/hooks/use-avatars";
import { useBrandVoices } from "@/hooks/use-voices";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/_app/marca/")({
  component: BrandHubPage,
});

function BrandHubPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader title="Marca" description="Quem aparece e quem narra nos seus vídeos." />
      <div className="grid gap-4 sm:grid-cols-2">
        <AvatarsAreaCard />
        <VoicesAreaCard />
      </div>
    </div>
  );
}

function AreaCard({
  title,
  description,
  to,
  icon: Icon,
  status,
}: {
  title: string;
  description: string;
  to: string;
  icon: LucideIcon;
  status: ReactNode;
}) {
  return (
    <Link to={to} className="group block h-full">
      <Card className="h-full transition-colors group-hover:bg-[var(--via-navy-06)]">
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
            <ChevronRight
              className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </div>
          <CardTitle className="text-base">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
          <div className="flex flex-wrap gap-1.5 pt-1">{status}</div>
        </CardHeader>
      </Card>
    </Link>
  );
}

/** Apresentadores — cadastro único de quem aparece e fala nos vídeos. */
function AvatarsAreaCard() {
  const avatars = useAvatars("active");
  const list = avatars.data ?? [];
  const padrao = list.find((avatar) => avatar.is_default);

  const status = avatars.isLoading ? (
    <Skeleton className="h-5 w-28" />
  ) : padrao ? (
    <Badge variant="secondary" className="font-normal">
      padrão: {padrao.name}
    </Badge>
  ) : (
    <Badge variant="outline" className="font-normal text-muted-foreground">
      nenhum avatar
    </Badge>
  );

  return (
    <AreaCard
      title="Apresentadores"
      description="Quem aparece e fala nos seus vídeos."
      to="/marca/avatares"
      icon={UserRound}
      status={status}
    />
  );
}

/** Vozes — quem narra os vídeos; uma é a padrão. */
function VoicesAreaCard() {
  const voices = useBrandVoices();
  const list = voices.data ?? [];
  const padrao = list.find((voice) => voice.is_default);

  const status = voices.isLoading ? (
    <Skeleton className="h-5 w-28" />
  ) : padrao ? (
    <Badge variant="secondary" className="font-normal">
      padrão: {padrao.name}
    </Badge>
  ) : (
    <Badge variant="outline" className="font-normal text-muted-foreground">
      {list.length ? `${list.length} ${list.length === 1 ? "voz" : "vozes"}` : "nenhuma voz"}
    </Badge>
  );

  return (
    <AreaCard
      title="Vozes"
      description="Quem narra os vídeos."
      to="/marca/vozes"
      icon={Mic}
      status={status}
    />
  );
}
