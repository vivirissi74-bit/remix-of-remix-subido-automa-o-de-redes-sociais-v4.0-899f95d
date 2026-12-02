// Alteração não salva em alguma tela (Marca): quem encerra a sessão pelo menu
// precisa saber antes de sair, porque depois do "Sair" não há mais o que salvar.
// Registro em memória, um por tela aberta com alteração pendente.

const pendentes = new Map<symbol, string>();

/** Marca que há alteração não salva `what` ("da Persona"). Devolve como desmarcar. */
export function marcarNaoSalvo(what: string): () => void {
  const id = Symbol(what);
  pendentes.set(id, what);
  return () => {
    pendentes.delete(id);
  };
}

/** O que está sem salvar agora ("da Persona"), ou null. */
export function naoSalvoAgora(): string | null {
  const todos = [...pendentes.values()];
  return todos.length ? todos[todos.length - 1] : null;
}
