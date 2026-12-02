// Vídeos curtos de "como pegar a chave", um por provedor que pede chave.
// Os arquivos ficam em public/tutoriais/chaves/<id>.mp4 e <id>.jpg (capa) e
// vão junto em todo remix: nada depende de serviço de fora.
//
// Só entra aqui provedor com vídeo gravado. Sem entrada, o modal da chave
// mostra o link "Onde pego a chave?" de sempre. O teste confere que os dois
// arquivos de cada entrada existem.
//
// Vídeos animados feitos com a skill /brag (19/11/2026). Para refazer um
// (o site do provedor mudou): scripts/tutoriais/README.md.

import type { IntegrationId } from "@/lib/integrations";

export interface KeyTutorial {
  /** Completa "Como pegar a chave …": "da OpenAI", "do Replicate". */
  titulo: string;
  /** Nome do site no botão "Abrir …". */
  site: string;
  /** Duração do vídeo, em segundos (dita antes do play). */
  segundos: number;
  /** Os passos do vídeo, curtos, na ordem em que aparecem nele. */
  passos: readonly string[];
  /** O que a conta precisa ter antes (só o que a documentação do provedor confirma). */
  antes?: string;
}

const COLAR = "Cole no app e clique em [Conectar]";

// Os passos são os mesmos das legendas do vídeo (scripts/tutoriais/provedores.mjs);
// o teste confere.
export const KEY_TUTORIALS: Partial<Record<IntegrationId, KeyTutorial>> = {
  openai: {
    titulo: "da OpenAI",
    site: "OpenAI Platform",
    segundos: 24,
    passos: [
      "Entre em [platform.openai.com] e abra [API keys]",
      "[Create new secret key], dê um nome e confirme",
      "Copie a chave. Ela só aparece uma vez",
      COLAR,
    ],
    antes: "Para usar a chave, a conta da OpenAI precisa ter créditos (em Billing).",
  },
  anthropic: {
    titulo: "do Claude",
    site: "Claude Console",
    segundos: 24,
    passos: [
      "Em [platform.claude.com], abra [Settings › API keys]",
      "[Create key], dê um nome e confirme",
      "Copie a chave. Ela só aparece uma vez",
      COLAR,
    ],
  },
  zernio: {
    titulo: "do Zernio",
    site: "painel do Zernio",
    segundos: 24,
    passos: [
      "No painel do Zernio, abra a aba [API keys]",
      "[Create API key], dê um nome e confirme",
      "Copie a chave agora. Ela não aparece de novo",
      COLAR,
    ],
  },
  treg: {
    titulo: "do Treg",
    site: "Treg",
    segundos: 24,
    passos: [
      "Entre em [treg.to/app] com a sua conta",
      "Crie uma chave de API com um nome",
      "Copie a chave",
      COLAR,
    ],
  },
  higgsfield: {
    titulo: "do Higgsfield",
    site: "Higgsfield API",
    segundos: 24,
    passos: [
      "Entre em [open.higgsfield.ai], na sua conta da API",
      "Crie uma chave de API com um nome",
      "Copie o [Key ID] e o [Secret]. Só aparecem uma vez",
      "Cole como [id:segredo] e clique em [Conectar]",
    ],
    antes:
      "A chave vem da conta da API do Higgsfield, com saldo em dólar (recarga mínima de US$ 5). A assinatura comum do Higgsfield não gera chave.",
  },
  elevenlabs: {
    titulo: "da ElevenLabs",
    site: "ElevenLabs",
    segundos: 24,
    passos: [
      "No painel da ElevenLabs, abra [Developers › API Keys]",
      "[Create Key], dê um nome e confirme",
      "Copie a chave. Ela só aparece inteira agora",
      COLAR,
    ],
    antes: "Criar chave pessoal exige um assento completo (Full Seat) na ElevenLabs.",
  },
  heygen: {
    titulo: "da HeyGen",
    site: "HeyGen",
    segundos: 24,
    passos: [
      "Na HeyGen, abra [Developers › API keys]",
      "Gere a chave de API",
      "Copie a chave. Para ver de novo, só gerando outra",
      COLAR,
    ],
    antes: "A API usa a carteira pré-paga da HeyGen. Gerar uma chave nova desativa a anterior.",
  },
  replicate: {
    titulo: "do Replicate",
    site: "Replicate",
    segundos: 24,
    passos: [
      "Entre em [replicate.com] e abra [API tokens]",
      "[Create token], dê um nome e confirme",
      "Copie o token. Ele começa com [r8_]",
      COLAR,
    ],
    antes: "Toda conta do Replicate já vem com um token padrão. Pode usar ele ou criar outro.",
  },
};

/**
 * Vídeo do conector do Claude (cartão "Claude · conector personalizado"): os 2 passos.
 * Passos com o caminho de 24/11/2026 (Plugins); o MP4 ainda mostra a tela antiga
 * (Personalizar › Conectores) e precisa ser regravado com scripts/tutoriais/.
 */
export const CONECTOR_TUTORIAL = {
  arquivo: "conector-claude",
  segundos: 32.4,
  passos: [
    "No app, clique em [Conectar ao Claude] e em [Abrir no Claude]",
    "Em [Plugins], clique em [Adicionar › Adicionar conector personalizado] e cole",
    "Clique em [Conectar] e, no app, em [Autorizar]",
    "No app, no [passo 2], clique em [Copiar]",
    "Em [Configurações › Recursos › Gerenciar], cole e clique em [Adicionar]",
    "No app, clique em [Já adicionei o endereço]",
  ],
  antes:
    "Em Configurações › Recursos, ligue “Usar a internet ao criar arquivos”: sem ele, Sites permitidos não aparece. Na conta de equipe, quem é dono da conta faz isso e adiciona o conector em Configurações da organização.",
} as const;

/** Arquivo = id do provedor ou "conector-claude". */
export const tutorialVideo = (arquivo: string) => `/tutoriais/chaves/${arquivo}.mp4`;
export const tutorialPoster = (arquivo: string) => `/tutoriais/chaves/${arquivo}.jpg`;

/**
 * Abre o vídeo sozinho ao abrir o modal da chave? (pedido do Samuel, 20/11/2026)
 * Só quando há vídeo e a chave ainda não está salva: com a chave salva, a pessoa
 * abriu o modal para trocar ou desconectar, e o vídeo atrapalharia.
 * null = ainda carregando as chaves (decide quando chegar). Erro = não abre.
 * Se a pessoa já começou a colar a chave enquanto carregava, não abre por cima.
 */
export function abreTutorialSozinho({
  temVideo,
  carregando,
  erro,
  chaveSalva,
  digitou = false,
}: {
  temVideo: boolean;
  carregando: boolean;
  erro: boolean;
  chaveSalva: boolean;
  digitou?: boolean;
}): boolean | null {
  if (!temVideo || digitou) return false;
  if (carregando) return null;
  if (erro) return false;
  return !chaveSalva;
}

/**
 * Nos passos, o que vai entre colchetes é o que a pessoa procura na tela (botão,
 * menu, endereço): o popup mostra em destaque. "Abra [API keys]" →
 * [{texto: "Abra "}, {texto: "API keys", destaque: true}].
 */
export function partesDoPasso(passo: string): { texto: string; destaque: boolean }[] {
  return passo
    .split(/(\[[^\]]+\])/)
    .filter(Boolean)
    .map((parte) =>
      parte.startsWith("[") && parte.endsWith("]")
        ? { texto: parte.slice(1, -1), destaque: true }
        : { texto: parte, destaque: false },
    );
}

/** O passo sem as marcas (legenda do vídeo, leitor de tela). */
export const passoSemMarca = (passo: string) => passo.replace(/\[([^\]]+)\]/g, "$1");

/** "45 s", "1 min", "1 min 20 s". */
export function duracaoDoTutorial(segundos: number): string {
  const total = Math.max(1, Math.round(segundos));
  if (total < 60) return `${total} s`;
  const min = Math.floor(total / 60);
  const resto = total % 60;
  return resto === 0 ? `${min} min` : `${min} min ${resto} s`;
}
