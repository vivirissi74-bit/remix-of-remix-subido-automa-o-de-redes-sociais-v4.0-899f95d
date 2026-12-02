import { assertEquals } from 'jsr:@std/assert@1';
import { lerDisco } from '../../functions/espaco-disco/disco.ts';

const L = (m: string, mp: string, v: string) =>
  `${m}{supabase_project_ref="x",service_type="db",device="/dev/nvme1n1",fstype="ext4",mountpoint="${mp}"} ${v}`;

Deno.test('lê o volume /data (medido em 09/11: 1,93 GiB, 1,6 GiB disponível)', () => {
  const texto = [
    '# HELP node_filesystem_size_bytes Filesystem size in bytes.',
    L('node_filesystem_size_bytes', '/', '1.0359e+10'),
    L('node_filesystem_avail_bytes', '/', '3.04e+09'),
    L('node_filesystem_size_bytes', '/data', '2.076e+09'),
    L('node_filesystem_avail_bytes', '/data', '1.724e+09'),
    L('node_filesystem_free_bytes', '/data', '1.847e+09'),
  ].join('\n');
  assertEquals(lerDisco(texto), { tamanho_bytes: 2.076e9, disponivel_bytes: 1.724e9, usado_bytes: 2.076e9 - 1.724e9 });
});

Deno.test('sem o volume /data: null (o card cai para os dados do banco)', () => {
  assertEquals(lerDisco(L('node_filesystem_size_bytes', '/', '1e10')), null);
  assertEquals(lerDisco(''), null);
});
