import { useState } from "react";

import { toast } from "@/lib/toast";

/** Copia e mostra "Copiado" por 2 s no botão que copiou. */
export function useCopiar() {
  const [copiado, setCopiado] = useState<string | null>(null);
  const copiar = async (texto: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(texto);
      setTimeout(() => setCopiado(null), 2000);
      return true;
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto e copie manualmente.");
      return false;
    }
  };
  return { copiado, copiar };
}
