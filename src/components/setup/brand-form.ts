import { splitCaptions, type StartAutopilotInput } from "@/hooks/use-brand-autopilot";

// ---------------------------------------------------------------------------
// Formulário do passo "Sua marca": valores, validação e conversão para a
// entrada do brand-autopilot. Sem componente — fica fora do fast refresh.
// ---------------------------------------------------------------------------

export interface BrandFormValues {
  site: string;
  instagram: string;
  captionsRaw: string;
  noInstagram: boolean;
  /** sem site: a marca é lida pelas legendas do Instagram */
  noSite: boolean;
}

export const EMPTY_BRAND_FORM: BrandFormValues = {
  site: "",
  instagram: "",
  captionsRaw: "",
  noInstagram: false,
  noSite: false,
};

/** O que falta para liberar "Ler minha marca" — `null` quando está tudo preenchido. */
/** Campo vazio é "não tenho": basta um dos dois para a leitura começar. */
export const semSite = (values: BrandFormValues) => values.site.trim().length === 0;
export const semInstagram = (values: BrandFormValues) =>
  values.instagram.replace(/^@/, "").trim().length === 0;

export function brandFormMissing(values: BrandFormValues): string | null {
  if (semSite(values) && semInstagram(values)) return "Informe o site ou o @ do Instagram.";
  // site mal digitado só trava quando é a única fonte: com o @, a leitura segue
  // pelo Instagram e a tela diz que o site ficou de fora
  if (semInstagram(values) && !(values.site.trim().length > 3 && values.site.includes("."))) {
    return "Confira o endereço do site.";
  }
  return null;
}

export function brandFormToInput(values: BrandFormValues): StartAutopilotInput {
  return {
    site: values.site.trim(),
    instagram: semInstagram(values) ? "" : values.instagram.trim(),
    captions: splitCaptions(values.captionsRaw),
  };
}

export function hostOf(site: string): string | null {
  try {
    return new URL(site.includes("://") ? site : `https://${site}`).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}
