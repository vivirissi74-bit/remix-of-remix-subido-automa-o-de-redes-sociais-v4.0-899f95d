/**
 * O resume-job responde 409 "Este ângulo já foi escolhido" quando outro clique
 * (ou outra aba) já reservou o ângulo: a geração já está andando, então para a
 * tela é sucesso, sem aviso de erro.
 */
/**
 * O resume-job responde 409 "Esta geração já foi retomada" quando outro clique
 * (ou outra aba) já tirou a geração de "falhou": ela já está andando de novo.
 */
export function isAlreadyResumed(error: unknown): boolean {
  const e = error as { status?: unknown; message?: unknown } | null;
  return e?.status === 409 && typeof e.message === "string" && /já foi retomada/i.test(e.message);
}

export function isAngleAlreadyChosen(error: unknown): boolean {
  const e = error as { status?: unknown; message?: unknown } | null;
  return (
    e?.status === 409 && typeof e.message === "string" && /ângulo já foi escolhido/i.test(e.message)
  );
}
