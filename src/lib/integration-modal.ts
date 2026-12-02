import type { IntegrationId } from "@/lib/integrations";

// Canal mínimo para abrir o modal de uma integração de qualquer lugar do app
// ("Conectar redes sociais", ações do assistente, ?integracao= no Config).
// Regra do produto: clicar numa ação abre a ação ali mesmo, nunca manda o
// usuário para uma página descobrir o que fazer. O host que escuta é o
// <IntegrationModalHost /> em integration-grid.tsx, montado no layout logado.

type Listener = (id: IntegrationId) => void;
const listeners = new Set<Listener>();

export function openIntegration(id: IntegrationId): void {
  listeners.forEach((listener) => listener(id));
}

export function subscribeIntegrationModal(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Conexão concluída: dispara quando uma chave foi salva no modal (pode ser
// parcial numa integração de dois campos). A tela que pediu a conexão assina
// com `useAoConectar(id, fn)` e só relê ou foca. Nada de callback guardado no
// host (ele vive no layout e sobrevive à troca de tela) e nenhuma ação paga
// disparada daqui: o botão original volta e a pessoa decide.
const conclusaoListeners = new Set<Listener>();

export function notificarConexaoConcluida(id: IntegrationId): void {
  for (const listener of [...conclusaoListeners]) {
    // um ouvinte que falha não pode abortar o "concluir" do modal nem os outros
    try {
      listener(id);
    } catch (error) {
      console.error("Ouvinte da conexão concluída falhou", error);
    }
  }
}

export function subscribeConexaoConcluida(listener: Listener): () => void {
  conclusaoListeners.add(listener);
  return () => {
    conclusaoListeners.delete(listener);
  };
}
