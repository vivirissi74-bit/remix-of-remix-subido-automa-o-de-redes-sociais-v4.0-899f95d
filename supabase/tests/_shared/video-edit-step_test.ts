// Etapa gravada antes das esperas longas e poll do render que mexe na linha
// (o vigia mark_stale_video_edits_failed, migration 0031, lê os dois). Sem rede.
import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { advanceEdit, MOTION_TOUCH_MS, type EditIo, type EditRow, type WorkerStatus } from '../../functions/_shared/video-edit-engine.ts';

function fakeIo(rows: Map<string, EditRow>, opts: { worker?: WorkerStatus; sttFails?: boolean } = {}) {
  const patches: Partial<EditRow>[] = [];
  const io = {
    patchEdit: (id: string, fields: Partial<EditRow>) => {
      patches.push(structuredClone(fields));
      rows.set(id, { ...rows.get(id)!, ...fields });
      return Promise.resolve();
    },
    brand: () => Promise.resolve({ primary: '#111111', accent: '#FFD400', logoPath: null, handle: null, font: null }),
    sourceContext: () => Promise.resolve({ objective: null, captionsBurned: false }),
    sign: (path: string) => Promise.resolve(`https://x/${path}`),
    signUpload: (path: string) => Promise.resolve(`https://x/up/${path}`),
    getObject: () => Promise.resolve(new Uint8Array(10)),
    // o poll do sandbox devolve a análise pronta
    sandbox: () => Promise.resolve('PROBE:10|audio|720,1280\nANALYZE_OK\nEXITCODE:0'),
    stt: () => opts.sttFails ? Promise.reject(new Error('stt 500: caiu')) : Promise.resolve({ words: [] }),
    workerStatus: () => Promise.resolve(opts.worker ?? { status: 'running' }),
  } as unknown as EditIo;
  return { io, patches };
}

const row = (fields: Partial<EditRow>): EditRow => ({
  id: 'e1', source_kind: 'job', source_id: 'j1', source_path: 'final.mp4', status: 'analyzing',
  analysis: {}, plan: null, artifacts: {}, output_path: null, qa: null, cost_usd: 0, error: null, auto: false,
  ...fields,
});

Deno.test('falha grava a etapa em last_error e a linha guarda a etapa', async () => {
  const rows = new Map<string, EditRow>();
  const edit = row({ artifacts: { pending: { log: '/l', exit: '/e', submitted_at: Date.now() } } });
  rows.set('e1', edit);
  const { io } = fakeIo(rows, { sttFails: true });
  const more = await advanceEdit(io, edit);
  assertEquals(more, false);
  const after = rows.get('e1')!;
  assertEquals(after.status, 'failed');
  assertEquals(after.artifacts.step?.name, 'transcrever');
  assert(after.artifacts.last_error?.startsWith('[transcrever] stt 500'), after.artifacts.last_error);
});

Deno.test('render de motion vivo mexe na linha no máximo uma vez por minuto', async () => {
  const rows = new Map<string, EditRow>();
  const old = Date.now() - MOTION_TOUCH_MS - 1000;
  const motion = { call_id: 'c1', submitted_at: old, path: 'edits/e1/motion.mp4' };
  const edit = row({ status: 'rendering', artifacts: { motion } });
  rows.set('e1', edit);
  const { io, patches } = fakeIo(rows);
  await advanceEdit(io, edit);
  assertEquals(patches.length, 1);
  const polled = rows.get('e1')!.artifacts.motion!;
  assert(polled.polled_at && polled.polled_at > old);

  // logo em seguida: nada a gravar
  await advanceEdit(io, rows.get('e1')!);
  assertEquals(patches.length, 1);
});
