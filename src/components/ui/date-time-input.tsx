import * as React from "react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * Campo de dia e hora (datetime-local) com a largura do conteúdo: o ícone do
 * calendário fica junto do valor, e a altura é a dos outros campos do DS.
 * Usado no Agendar envio da peça, na data da peça e no publicar do vídeo
 * (20/11/2026: com `w-full` o campo ocupava o diálogo inteiro e o ícone ficava
 * solto no meio).
 */
const DateTimeInput = React.forwardRef<
  HTMLInputElement,
  Omit<React.ComponentProps<"input">, "type">
>(({ className, ...props }, ref) => (
  <Input
    ref={ref}
    type="datetime-local"
    className={cn("w-auto min-w-[13rem] max-w-[16rem] tabular-nums", className)}
    {...props}
  />
));
DateTimeInput.displayName = "DateTimeInput";

export { DateTimeInput };
