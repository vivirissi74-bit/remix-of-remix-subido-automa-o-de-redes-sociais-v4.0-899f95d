// Lê o volume do banco (`/data`) no texto Prometheus do endereço de métricas do Supabase.

export interface Disco {
  /** tamanho do volume do banco, em bytes */
  tamanho_bytes: number;
  /** o que ainda cabe (o que o Postgres pode usar), em bytes */
  disponivel_bytes: number;
  /** tamanho − disponível: o número do painel do Lovable */
  usado_bytes: number;
}

function valor(texto: string, metrica: string, mountpoint: string): number | null {
  for (const linha of texto.split('\n')) {
    if (!linha.startsWith(`${metrica}{`) || !linha.includes(`mountpoint="${mountpoint}"`)) continue;
    const n = Number(linha.slice(linha.lastIndexOf(' ') + 1));
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export function lerDisco(texto: string): Disco | null {
  const tamanho = valor(texto, 'node_filesystem_size_bytes', '/data');
  const disponivel = valor(texto, 'node_filesystem_avail_bytes', '/data');
  if (tamanho === null || disponivel === null || tamanho <= 0) return null;
  const livre = Math.max(0, Math.min(disponivel, tamanho));
  return { tamanho_bytes: tamanho, disponivel_bytes: livre, usado_bytes: tamanho - livre };
}
