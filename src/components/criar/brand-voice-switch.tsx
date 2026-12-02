import { useId } from "react";

import { Switch } from "@/components/ui/switch";

/**
 * "Seguir a voz da marca" no Criar (decisão de 12/11/2026). Desligado (padrão),
 * tom e público vêm do pedido; ligado, a peça segue a voz da marca. As proibições
 * da marca (palavras e chamadas proibidas) valem nos dois casos.
 */
export function BrandVoiceSwitch({
  checked,
  onCheckedChange,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  const helpId = `${id}-ajuda`;
  return (
    <div className="flex min-w-0 items-center gap-2" data-testid="criar-voz-da-marca">
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        aria-describedby={helpId}
      />
      <label htmlFor={id} className="cursor-pointer text-sm text-[var(--via-text-body)]">
        Seguir a voz da marca
      </label>
      <span id={helpId} className="text-[13px] text-[var(--via-text-muted)]">
        {checked ? "Ligado, a peça fala como a marca." : "Desligado, vale o tom do seu pedido."}
      </span>
    </div>
  );
}
