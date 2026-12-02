// ---------------------------------------------------------------------------
// Card "Espaço" do Início. No Lovable Cloud são duas coisas diferentes, e o card
// as mostra separadas: o BANCO tem um disco de tamanho fixo e pode lotar (lido
// pela edge function espaco-disco, o mesmo número do painel do Lovable); os
// ARQUIVOS (vídeos e imagens) não têm teto, entram no uso da Cloud, então mostram
// quanto ocupam e quanto crescem.
// Lógica pura (testada em espaco.test.ts); os números vêm de storage_overview()
// e de espaco-disco.
// ---------------------------------------------------------------------------

export interface EspacoBruto {
  lido_em: string;
  banco_bytes: number;
  arquivos_bytes: number;
  categorias: Record<string, { bytes: number; arquivos: number }>;
  ultimos_7_dias_bytes: number;
  primeiro_arquivo_em: string | null;
  videos_falhos: { quantos: number; bytes: number };
}

export interface FatiaDoEspaco {
  id: string;
  rotulo: string;
  bytes: number;
  /** 0–1 do total ocupado */
  parte: number;
}

/** Ordem e nome do que ocupa nos arquivos, do maior costume para o menor. */
const CATEGORIAS: Array<{ id: string; rotulo: string }> = [
  { id: "videos", rotulo: "Vídeos" },
  { id: "versoes", rotulo: "Versões editadas" },
  { id: "pecas", rotulo: "Imagens das peças" },
  { id: "acervo", rotulo: "Acervo" },
  { id: "marca", rotulo: "Marca" },
  { id: "outros", rotulo: "Outros" },
];

const GB = 1024 ** 3;
const MB = 1024 ** 2;

/** "1,28 GB", "230 MB", "850 KB" (sempre em pt-BR, sem casa à toa). */
export function formatarBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const fmt = (n: number, casas: number) =>
    new Intl.NumberFormat("pt-BR", { maximumFractionDigits: casas }).format(n);
  if (bytes >= GB) return `${fmt(bytes / GB, bytes >= 10 * GB ? 1 : 2)} GB`;
  if (bytes >= MB) return `${fmt(bytes / MB, 0)} MB`;
  return `${fmt(Math.max(1, bytes / 1024), 0)} KB`;
}

/** O disco do banco, como a edge function espaco-disco devolve. */
export interface DiscoDoBanco {
  tamanho_bytes: number;
  disponivel_bytes: number;
  usado_bytes: number;
}

export interface UsoDoBanco {
  usado: number;
  limite: number;
  livre: number;
  /** 0–1 do limite */
  parte: number;
}

export function usoDoBanco(d: DiscoDoBanco): UsoDoBanco {
  const limite = Math.max(1, d.tamanho_bytes);
  const livre = Math.max(0, Math.min(d.disponivel_bytes, limite));
  const usado = limite - livre;
  return { usado, limite, livre, parte: Math.min(1, usado / limite) };
}

/**
 * O limite como o plano chama: o volume de "2 GB" mede 1,93 GiB depois do sistema de
 * arquivos, e o painel do Lovable diz 2 GB. Acima de 1 GB, arredonda para o GB inteiro.
 */
export function formatarLimite(bytes: number): string {
  return bytes >= 0.9 * GB ? `${Math.round(bytes / GB)} GB` : formatarBytes(bytes);
}

/** O usado na mesma unidade do limite ("0,33 GB de 2 GB", como o painel do Lovable). */
export function formatarUsado(bytes: number, limite: number): string {
  if (limite < 0.9 * GB) return formatarBytes(bytes);
  const n = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(bytes / GB);
  return `${n} GB`;
}

/** Frase de baixo da barra: quanto sobra e, perto do fim ou cheio, o que fazer. */
export function fraseDoBanco(u: UsoDoBanco): string {
  if (u.livre <= 0) return "Banco cheio: aumente o espaço no Lovable Cloud.";
  const sobra = `Sobram ${formatarBytes(u.livre)}`;
  return u.parte >= 0.8 ? `${sobra}: aumente o espaço no Lovable Cloud.` : `${sobra}.`;
}

/** O que os arquivos ocupam, em ordem fixa, sem as vazias (parte = do total dos arquivos). */
export function fatiasDosArquivos(e: EspacoBruto): FatiaDoEspaco[] {
  const total = Math.max(0, e.arquivos_bytes);
  return CATEGORIAS.map(({ id, rotulo }) => {
    const bytes = Math.max(0, e.categorias[id]?.bytes ?? 0);
    return { id, rotulo, bytes, parte: total > 0 ? bytes / total : 0 };
  }).filter((f) => f.bytes > 0);
}

/** Quanto os arquivos crescem por dia, pela semana; instância nova divide pelos dias que tem. */
export function ritmoPorDia(e: EspacoBruto, agora = Date.now()): number {
  const primeiro = e.primeiro_arquivo_em ? new Date(e.primeiro_arquivo_em).getTime() : NaN;
  const dias = Number.isFinite(primeiro)
    ? Math.min(7, Math.max(1, (agora - primeiro) / 86_400_000))
    : 7;
  return Math.max(0, e.ultimos_7_dias_bytes) / dias;
}
