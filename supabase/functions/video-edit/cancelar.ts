// Cancelar (ou desfazer) uma edição corre contra a entrega do Claude: a tela
// leu "suggested", o Claude entregou e a linha virou "ready" antes do
// cancelamento chegar. Antes, o revert gravava "reverted" por cima da versão
// entregue e a tela dizia "cancelada". Agora ele só grava se o status ainda é o
// lido; se a linha mudou, devolve 409 com a frase do que aconteceu.
// Puro, sem rede (testado em cancelar_test.ts).

export interface RecusaDoCancelar {
  code: 'already_delivered' | 'edit_changed';
  message: string;
}

/** A frase do 409 quando a edição mudou entre a leitura e o cancelamento. */
export function recusaDoCancelar(statusAtual: string | null | undefined): RecusaDoCancelar {
  if (statusAtual === 'ready') {
    return {
      code: 'already_delivered',
      message: 'O seu Claude entregou a versão nova antes do cancelamento. Ela já está no vídeo; para voltar à de antes, use Desfazer.',
    };
  }
  return {
    code: 'edit_changed',
    message: 'Esta edição mudou enquanto você cancelava. A tela mostra o estado de agora.',
  };
}

/**
 * O status contra o qual o revert grava: o que a TELA leu (`status_lido`), não o
 * que o servidor acabou de ler. Se a entrega do Claude chegou antes do Realtime,
 * a tela ainda mostra "suggested" e a linha já está "ready": o update não acha a
 * linha e o 409 `already_delivered` vale. Sem `status_lido` (Desfazer), o lido aqui.
 */
export function statusDoCancelar(statusLido: unknown, statusDoServidor: string): string {
  return typeof statusLido === 'string' && statusLido ? statusLido : statusDoServidor;
}
