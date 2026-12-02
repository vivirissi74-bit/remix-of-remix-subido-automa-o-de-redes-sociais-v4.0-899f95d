// Testes das ações encerradas do motor antigo de Reel (generate-video/acoes.ts).
//   bunx deno test --allow-read supabase/tests/generate-video/acoes_test.ts
import { assert, assertFalse } from 'jsr:@std/assert@1';
import { acaoEncerrada } from '../../functions/generate-video/acoes.ts';

Deno.test('motor antigo de Reel: as ações que gastavam respondem 410; setup e validate_catalog seguem', () => {
  for (const a of ['create_storyboard', 'start_production', 'approve_keyframes', 'regenerate_scene']) {
    assert(acaoEncerrada(a), a);
  }
  for (const a of ['setup', 'validate_catalog', '']) assertFalse(acaoEncerrada(a), a);
});
