// _shared/excluir-conteudo.ts — o que a exclusão apaga e quando ela espera, sem rede.
// Item do Contexto: linha, trechos e arquivo. Peça: linha e arquivos. Vídeo: arquivos; o registro fica
// invisível para o gasto seguir no centro de custos. O post publicado segue na rede.

import { DIRECTOR_PLATFORMS, type DirectorPlatform } from './zernio.ts';

export const ARQUIVOS_BUCKET = 'renders';
export const CONTEXTO_BUCKET = 'context-files';
/**
 * Caminho do arquivo de um item do Contexto, só se estiver na pasta de quem criou o
 * item (`<created_by>/<arquivo>`, como o upload grava). `file_path` é coluna que o
 * usuário escreve: sem esta conferência, a exclusão (service role) apagaria o
 * arquivo de outra pessoa apontado no próprio item. Fora da pasta → null.
 */
export function caminhoDoContexto(item: { created_by: string | null; file_path: string | null }): string | null {
  const caminho = item.file_path;
  const dono = item.created_by;
  if (!caminho || !dono || !/^[0-9a-f-]{36}$/i.test(dono)) return null;
  if (!caminho.startsWith(`${dono}/`)) return null;
  const resto = caminho.slice(dono.length + 1);
  if (!resto || resto.includes('/') || resto.includes('\\') || resto === '.' || resto === '..') return null;
  return caminho;
}

export const POSTS_ABERTOS = ['pending', 'scheduled', 'publishing'];
export const EDICOES_ABERTAS = ['analyzing', 'queued', 'rendering', 'checking'];
export const JOBS_ENCERRADOS = ['done', 'failed', 'canceled'];

interface PecaComArquivos {
  render_path?: string | null;
  adapted_content?: Record<string, unknown> | null;
}

interface Unidade {
  image_path?: unknown;
  path?: unknown;
}

const texto = (valor: unknown): string[] => (typeof valor === 'string' && valor.trim() ? [valor] : []);
const lista = (valor: unknown): Unidade[] => (Array.isArray(valor) ? valor as Unidade[] : []);

/** Tudo o que a peça guarda no bucket, sem repetir. */
export function arquivosDaPeca(peca: PecaComArquivos): string[] {
  const a = peca.adapted_content ?? {};
  const unidades = [...lista(a.slides), ...lista(a.frames), ...lista([a.card])];
  return [...new Set([
    ...texto(peca.render_path),
    ...texto(a.image_path),
    ...texto((a.video as Unidade | undefined)?.path),
    ...unidades.flatMap((u) => texto(u?.image_path)),
    ...lista(a.slide_renders).flatMap((r) => texto(r?.path)),
  ])];
}

/**
 * Só arquivo dentro da pasta da própria peça (`<id>/<arquivo>`, como todo upload da
 * peça grava). `render_path` e `adapted_content` são colunas que qualquer membro
 * escreve em rascunho: sem esta conferência, a exclusão (service role) apagaria o
 * vídeo ou a arte de outro item apontado na peça. Fora da pasta, ou com `..`, fica.
 */
export function naPastaDaPeca(pecaId: string, caminho: string): boolean {
  if (!/^[0-9a-f-]{36}$/i.test(pecaId) || !caminho.startsWith(`${pecaId}/`)) return false;
  const resto = caminho.slice(pecaId.length + 1);
  if (!resto || resto.includes('\\')) return false;
  return resto.split('/').every((parte) => parte !== '' && parte !== '.' && parte !== '..');
}

/** Peças irmãs dividem arquivo: só sai o que nenhuma outra usa, e só da pasta da peça. */
export function arquivosExclusivos(peca: PecaComArquivos & { id: string }, outras: PecaComArquivos[]): string[] {
  const emUso = new Set(outras.flatMap(arquivosDaPeca));
  return arquivosDaPeca(peca).filter((caminho) => naPastaDaPeca(peca.id, caminho) && !emUso.has(caminho));
}

export function pecaOcupada(peca: PecaComArquivos, projetoAberto: boolean): string | null {
  const lote = peca.adapted_content?.slide_images_job as { status?: string } | undefined;
  if (lote?.status === 'running') return 'As imagens desta peça ainda estão sendo geradas.';
  return projetoAberto ? 'O vídeo desta peça ainda está sendo gerado.' : null;
}

interface JobParaExcluir {
  status: string;
  /** o envio de cada rede mora em `artifacts.<rede>` (instagram, tiktok, linkedin…) */
  artifacts?: Partial<Record<DirectorPlatform, { status?: unknown } | null>> | Record<string, unknown> | null;
}

/**
 * Status do envio do vídeo em cada rede onde ele publica (`DIRECTOR_PLATFORMS`): rede
 * nova entra sozinha. Antes a lista era só Instagram e TikTok, e um vídeo agendado no
 * LinkedIn era excluído com o post ainda marcado para sair. Estado torto fica de fora.
 */
export function enviosDoVideo(artifacts: JobParaExcluir['artifacts']): string[] {
  const a = (artifacts && typeof artifacts === 'object' ? artifacts : {}) as Record<string, unknown>;
  return DIRECTOR_PLATFORMS.flatMap((rede) => {
    const envio = a[rede];
    const status = envio && typeof envio === 'object' ? (envio as { status?: unknown }).status : undefined;
    return typeof status === 'string' && status ? [status] : [];
  });
}

export function videoOcupado(job: JobParaExcluir, emUso: { edicaoAberta: boolean; outroVideo: boolean }): string | null {
  if (!JOBS_ENCERRADOS.includes(job.status)) return 'Cancele a produção antes de excluir.';
  if (enviosDoVideo(job.artifacts).some((s) => POSTS_ABERTOS.includes(s))) return 'Espere o envio terminar antes de excluir.';
  if (emUso.edicaoAberta) return 'Espere a edição deste vídeo terminar antes de excluir.';
  if (emUso.outroVideo) return 'Outro vídeo ou peça ainda usa este arquivo.';
  return null;
}

/** Nunca sobe além da pasta do próprio item: um id vazio apagaria o bucket. */
export function pastasDoVideo(jobId: string, edicoes: string[]): string[] {
  return [`director/${jobId}/`, ...edicoes.map((id) => `edits/${id}/`)].filter((p) => !p.includes('//'));
}
