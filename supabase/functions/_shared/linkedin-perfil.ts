// _shared/linkedin-perfil.ts — o perfil pessoal do LinkedIn (o "/in/<nome>" do endereço).
//
// Mora à parte do treg-linkedin.ts para o zernio-proxy ler o perfil da conta sem puxar
// o leitor do Treg. Puro (sem Deno): testado no vitest (src/lib/linkedin-perfil.test.ts)
// e no Deno (supabase/tests/_shared/linkedin-perfil_test.ts).
//
// De onde o perfil sai, na conta do Zernio (GET /v1/accounts e GET /v1/accounts/{id},
// `{ account }`; campos conferidos no cliente gerado da API, crate `late`, modelo
// SocialAccount, em 30/11/2026):
//   - metadata.profileData.extraData.vanityName: "the member's profile slug, the
//     /in/{vanityName} segment of profileUrl. Personal accounts only";
//   - profileUrl: "Full profile URL for the connected account on its platform".
// Não servem: `platformUserId` (o id que o LinkedIn dá ao app do Zernio, não o do
// endereço público; o Treg lê pelo endereço) e `username` (sem formato documentado no
// LinkedIn: pode ser o nome de exibição). `publicProfileUrl` é suposição (nome comum),
// lida depois dos dois documentados e só vale se for um endereço /in/.

type Loose = Record<string, unknown>;

function rec(v: unknown): Loose {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Loose) : {};
}

/**
 * O perfil pessoal do LinkedIn, do endereço ou do nome dele: "linkedin.com/in/maria-s",
 * "https://www.linkedin.com/in/maria-s/?x=1" ou "maria-s" → "maria-s". Página de empresa,
 * post ou outro site: null.
 */
export function linkedinSlug(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  let slug = raw;
  if (/linkedin\.com/i.test(raw) || raw.includes('/')) {
    let url: URL;
    try {
      url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    } catch {
      return null;
    }
    if (!/(^|\.)linkedin\.com$/i.test(url.hostname)) return null;
    const m = url.pathname.match(/^\/in\/([^/]+)\/?$/i);
    if (!m) return null;
    try {
      slug = decodeURIComponent(m[1]);
    } catch {
      return null;
    }
  }
  slug = slug.replace(/^@/, '');
  return /^[\p{L}\p{N}][\p{L}\p{N}._-]{1,99}$/u.test(slug) ? slug : null;
}

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/**
 * O perfil pessoal da conta do LinkedIn no Zernio ("maria-s"), sem perguntar à pessoa.
 * Aceita a conta crua ou a resposta de GET /v1/accounts/{id} (`{ account }`). Conta de
 * outra rede, página de empresa (o endereço é /company/) ou sem nenhum dos campos: null.
 */
export function perfilDoLinkedinDaConta(raw: unknown): string | null {
  const root = rec(raw);
  const conta = Object.keys(rec(root.account)).length ? rec(root.account) : root;
  const rede = texto(conta.platform);
  if (rede && rede.toLowerCase() !== 'linkedin') return null;
  const profileData = rec(rec(conta.metadata).profileData);
  const candidatos = [
    texto(rec(profileData.extraData).vanityName),
    texto(conta.profileUrl),
    texto(conta.publicProfileUrl),
  ];
  for (const c of candidatos) {
    const slug = c ? linkedinSlug(c) : null;
    if (slug) return slug;
  }
  return null;
}
