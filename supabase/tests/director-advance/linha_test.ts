// Testes do motor da linha do tempo (director-advance/linha.ts) com banco e
// ferramentas de mentira: nada sai para rede, provedor ou armazenamento.
//   bunx deno test --allow-read --allow-env supabase/tests/director-advance/linha_test.ts
import { assert, assertEquals, assertFalse, assertStringIncludes } from 'jsr:@std/assert@1';
import { faixaIdealDe, FICHA_GENERICA, fichaDe, FICHAS } from '../../functions/_shared/fichas-de-video.ts';
import { cortouParaCaber, faixasDoPedido, fotosNoPiorCaso, limiteDoPedido, semTeto } from '../../functions/_shared/limites-de-texto.ts';
import {
  caminhos, casoDaCena, type CenaDaLinha, cenaDoPedido, comCena, type Formato, LIMITES_DA_LINHA, type LinhaDoTempo, type ModeloDaCena,
  novaLinha, type PedidoDeCena,
} from '../../functions/_shared/linha-do-tempo.ts';
import { DEFAULT_HEADER, silenceFrame } from '../../functions/_shared/mp3-faixa.ts';
import { duracaoDoMp4 } from '../../functions/_shared/mp4-info.ts';
import { ReplicateError } from '../../functions/_shared/replicate.ts';
import type { VideoModelEntry } from '../../functions/_shared/video-catalog.ts';
import {
  carimbarRetomada, cenaAtiva, comandoDaCena, comandoDoQuadro, envioDaCena, ErroDaCena, FRASE_CLIPE_EXPIROU, type FerramentasDaLinha,
  fraseDaCena, fraseDaCorrecao, mudancaNaoSaiu, passoDaLinha, pedidoMaiorQueOModelo, type RegrasDaLinha, saidasDoFfmpeg, urlsDaSaida, type VideoNoMotor,
} from '../../functions/director-advance/linha.ts';
import { estiloDaCena } from '../../functions/director-advance/linha.ts';
import { type EstiloDaReferencia, normalizarEstilo } from '../../functions/_shared/estilo-da-referencia.ts';
import { estiloNaCena, MOTIVO_DO_ESTILO, textoComEstilo } from '../../functions/_shared/prompt-de-cena.ts';

const JOB = '11111111-2222-3333-4444-555555555555';
const INICIO = Date.parse('2026-11-16T12:00:00.000Z');
const C = caminhos(JOB, 'c1');

const KLING: VideoModelEntry = {
  id: 'k4', capability: 'scene_i2v', model_id: 'kwaivgi/kling-v4.0', kind: 'official', version_hash: null,
  cost: { unit: 'per_second', usd: 0.157, by_resolution: { '720p': 0.157, '1080p': 0.235 } },
  limits: { duration_min: 3, duration_max: 30, resolutions: ['720p', '1080p'], max_refs: 4 },
  input_template: {
    prompt: '{{prompt}}', start_image: '{{keyframe_url}}', reference_images: '{{reference_urls}}',
    duration: '{{duration_int}}', resolution: '{{resolution}}',
  },
  fallback_model_id: null, is_primary: true, active: true, required_inputs: ['prompt'], provider: 'replicate',
  label: 'Kling 4.0',
};

const COG: VideoModelEntry = {
  id: 'cog', capability: 'util_captions', model_id: 'magpai-app/cog-ffmpeg', kind: 'community', version_hash: 'abc',
  cost: { unit: 'per_run', usd: 0.005 }, limits: {}, input_template: {}, fallback_model_id: null, is_primary: true,
  active: true, required_inputs: ['command'], provider: 'replicate', label: 'Legenda e volume (ffmpeg)',
};

const CONCAT: VideoModelEntry = {
  ...COG, id: 'concat', capability: 'util_concat', model_id: 'bfirsh/concatenate-videos', cost: { unit: 'per_run', usd: 0.002 },
  input_template: { videos: '{{reference_urls}}' }, required_inputs: [],
};

const MODELO: ModeloDaCena = {
  id: KLING.model_id, nome: 'Kling 4.0', provedor: 'replicate', duracoes: [3, 4, 5, 6, 8, 10, 12, 15],
  usd_por_segundo: 0.157, aceita_imagem: true, aceita_so_texto: true, aceita_pessoas: true, conectado: true,
};

const REGRAS: RegrasDaLinha = {
  prazoDoClipeMs: 40 * 60_000,
  prazoDaTranscricaoMs: 12 * 60_000,
  prazoDaLegendaMs: 15 * 60_000,
  folgaDaFalaS: 1.5,
  ganhoDaVoz: 5,
  passosDaVoz: { alvoDb: -12.4, picoMaxDb: 3, min: -8, max: 10, semMedida: 1 },
  saidaDoFfmpeg: { nome: 'final.mp4', caminho: '/src/final.mp4' },
};

/** MP3 de silêncio com `segundos` (quadros 128 kbps 44,1 kHz, o formato do TTS). */
function mp3(segundos: number): Uint8Array {
  const quadro = silenceFrame(DEFAULT_HEADER);
  const n = Math.ceil((segundos * 44100) / 1152);
  const out = new Uint8Array(quadro.length * n);
  for (let i = 0; i < n; i++) out.set(quadro, i * quadro.length);
  return out;
}

function pedido(extra: Partial<PedidoDeCena> = {}): PedidoDeCena {
  return {
    modelo_id: KLING.model_id, pedido: 'Um cachorro corre na praia ao pôr do sol, câmera acompanha de lado.',
    seg: 5, resolucao: '720p', inicio: 'texto', fala: '', legenda: true, pessoas: false, ...extra,
  };
}

// ── banco de mentira ─────────────────────────────────────────────────────────

type Linha = {
  id: string; status: string; error: string | null; config: Record<string, unknown>;
  artifacts: Record<string, unknown>; costs: Record<string, unknown>; updated_at: string;
};

class Banco {
  row: Linha;
  private versao = 0;
  /** roda uma vez entre a leitura e a gravação (outra escrita no meio, ex.: cancelar) */
  noMeio?: (row: Linha) => void;
  /** false = sem o gatilho set_updated_at (remix): vale o updated_at que quem grava manda */
  gatilho = true;
  /** a próxima gravação falha com este erro do banco */
  erroNaGravacao?: string;
  gravacoes = 0;
  constructor(row: Omit<Linha, 'updated_at'>) {
    this.row = { ...row, updated_at: this.carimbo() };
  }
  carimbo() {
    return new Date(INICIO + ++this.versao).toISOString();
  }
  from(_tabela: string) {
    return {
      select: (_c: string) => ({
        eq: (_col: string, id: string) => ({
          maybeSingle: () => Promise.resolve({ data: id === this.row.id ? structuredClone(this.row) : null, error: null }),
        }),
      }),
      update: (valores: Record<string, unknown>) => ({
        eq: (_c: string, id: string) => ({
          eq: (_c2: string, carimbo: string) => ({
            select: (_c3: string) => {
              const meio = this.noMeio;
              this.noMeio = undefined;
              if (meio) { meio(this.row); this.row.updated_at = this.carimbo(); }
              if (this.erroNaGravacao) {
                const message = this.erroNaGravacao;
                this.erroNaGravacao = undefined;
                return Promise.resolve({ data: null, error: { message } });
              }
              if (id !== this.row.id || carimbo !== this.row.updated_at) return Promise.resolve({ data: [], error: null });
              Object.assign(this.row, structuredClone(valores));
              if (this.gatilho) this.row.updated_at = this.carimbo();
              this.gravacoes++;
              return Promise.resolve({ data: [{ id }], error: null });
            },
          }),
        }),
      }),
    };
  }
  get linha(): LinhaDoTempo {
    return this.row.artifacts.linha as LinhaDoTempo;
  }
  get cena(): CenaDaLinha {
    return this.linha.cenas.c1;
  }
}

function video(p: PedidoDeCena = pedido(), config: Record<string, unknown> = {}): { banco: Banco; job: VideoNoMotor } {
  const cena = cenaDoPedido(p, MODELO, 'c1', new Date(INICIO).toISOString());
  const banco = new Banco({
    id: JOB, status: 'videos', error: null,
    config: { mode: 'linha', formato: '9:16', resolucao: '720p', captions: p.legenda, captions_style: 'caps', ...config },
    artifacts: { linha: comCena(novaLinha(), cena), outra_chave: 'fica' },
    costs: {},
  });
  return { banco, job: { id: JOB, config: banco.row.config, artifacts: {}, costs: {} } };
}

// ── ferramentas de mentira ───────────────────────────────────────────────────

type Opcoes = {
  falaS?: number;
  fimDaVoz?: number | null;
  consultar?: (id: string) => Promise<string | null>;
  ler?: (id: string) => Promise<{ status: string; output: unknown; error: string | null }>;
  criar?: (entry: VideoModelEntry) => Promise<void>;
  custo?: () => Promise<void>;
  merge?: () => Promise<void>;
  teto?: () => Promise<void>;
  /** o envio da correção ("Mudar um detalhe"); sem ele, sai e1, e2… a US$ 0,47 */
  corrigir?: () => Promise<void>;
};

/** O que o motor mandou ao envio da correção (o clipe cru, o texto, o modelo). */
type PedidoDeCorrecao = Parameters<FerramentasDaLinha['enviarCorrecao']>[1];

function ferramentas(o: Opcoes = {}) {
  const chamadas: string[] = [];
  const inputs: Record<string, unknown>[] = [];
  const correcoes: PedidoDeCorrecao[] = [];
  let n = 0;
  const relogio = { agora: INICIO };
  const f: FerramentasDaLinha<VideoNoMotor> = {
    tokenDoReplicate: () => Promise.resolve('tok'),
    modeloDeCena: (id) => { chamadas.push(`modelo ${id}`); return Promise.resolve(KLING); },
    criarPredicao: async (_t, entry, input) => {
      await o.criar?.(entry);
      chamadas.push(`criar ${entry.model_id}`);
      inputs.push(input);
      return { id: `p${++n}` };
    },
    somarCusto: async (_job, entry) => {
      await o.custo?.();
      chamadas.push(`custo ${entry.model_id}`);
    },
    enviarCorrecao: async (_t, p) => {
      await o.corrigir?.();
      chamadas.push(`corrigir ${p.model_id} ${p.clipPath}`);
      correcoes.push(p);
      return { rp_id: `e${++n}`, model_id: p.model_id, usd: 0.47, texto_en: 'Make the cat look more realistic.' };
    },
    somarUsd: (_job, usd) => { chamadas.push(`somar ${usd}`); return Promise.resolve(); },
    consultarClipe: async (_t, id) => {
      chamadas.push(`consultar ${id}`);
      return o.consultar ? await o.consultar(id) : `https://replicate.delivery/${id}/saida.mp4`;
    },
    lerPredicao: async (_t, id) => {
      chamadas.push(`ler ${id}`);
      return o.ler
        ? await o.ler(id)
        : { status: 'succeeded', output: ['https://replicate.delivery/x/fim.png', 'https://replicate.delivery/x/final.mp4'], error: null };
    },
    cancelarPredicao: (_t, id) => { chamadas.push(`cancelar ${id}`); return Promise.resolve(); },
    aposentarModelo: (id) => { chamadas.push(`aposentar ${id}`); return Promise.resolve(); },
    enviarMerge: async (_j, _t, a) => {
      await o.merge?.();
      chamadas.push(`merge ${a.video} ${a.audio} ${a.replace} ${a.volume}`);
      return `m${++n}`;
    },
    tetoDoMes: async () => { chamadas.push('teto'); await o.teto?.(); },
    assinar: (p) => Promise.resolve(`https://assinado/${p}`),
    fotoDoApresentador: (id) => Promise.resolve(`https://apresentador/${id}`),
    gravarArquivo: (p) => { chamadas.push(`gravar ${p}`); return Promise.resolve(); },
    baixar: () => Promise.resolve(mp3(o.falaS ?? 2)),
    guardarDoProvedor: (url, p) => { chamadas.push(`guardar ${p} ← ${url}`); return Promise.resolve(); },
    vozDoVideo: () => Promise.resolve({ provider: 'elevenlabs', voice_id: 'voz' }),
    falar: (t) => {
      chamadas.push(`falar ${t}`);
      return Promise.resolve({ bytes: mp3(o.falaS ?? 2), content_type: 'audio/mpeg', duration_s: null, mp3_128: true });
    },
    medirMp3: () => Promise.resolve({
      medida: { rmsDb: -20, picoDb: -6 }, fimDaVozS: o.fimDaVoz ?? null, amostras: 1, sampleRate: 44100, errosDeQuadro: 0,
    }),
    idiomaDaLegenda: () => 'pt',
    estiloDaLegenda: () => Promise.resolve({ style: 'caps', position: 'bottom', accent: '#FFD400' }),
    corDaMarca: () => Promise.resolve('#112233'),
    montarAss: (ps, e) => { chamadas.push(`ass ${ps.length} ${e.accent}`); return 'Style: Cap,DejaVu Sans,84'; },
    modeloUtil: () => { chamadas.push('modelo util_concat'); return Promise.resolve(CONCAT); },
    modeloDaLegenda: () => Promise.resolve(COG),
    modeloDeTranscricao: () => Promise.resolve(null),
    transcreverDireto: () => { chamadas.push('transcrever'); return Promise.resolve([{ text: 'Oi', start: 0, end: 0.4 }]); },
    assinarFonte: (nome) => Promise.resolve(`https://fonte/${nome}`),
    regras: REGRAS,
    agora: () => relogio.agora,
  };
  return { f, chamadas, inputs, relogio, correcoes };
}

const ultimoInput = (inputs: Record<string, unknown>[]) => inputs[inputs.length - 1];

// ── fluxo ────────────────────────────────────────────────────────────────────

Deno.test('cena sem fala: gerar → silêncio no lugar do som do modelo → legendar → concluir', async () => {
  const { banco, job } = video();
  const { f, chamadas, inputs } = ferramentas();

  // gerar: teto do mês, o modelo, a cena só do texto no formato do vídeo
  await passoDaLinha(banco, job, f);
  assertEquals(chamadas.slice(0, 3), ['teto', `modelo ${KLING.model_id}`, `criar ${KLING.model_id}`]);
  const envio = ultimoInput(inputs);
  assertFalse('start_image' in envio);
  assertEquals(envio.aspect_ratio, '9:16');
  assertEquals(envio.duration, 5);
  assertEquals(envio.resolution, '720p');
  assertStringIncludes(String(envio.prompt), 'Um cachorro corre na praia');
  assertEquals(banco.cena.estado, 'gerando');
  assertEquals(banco.cena.pendente?.passo, 'clipe');
  assertEquals((banco.cena.pendente as { rp_id?: string }).rp_id, banco.cena.pendente?.id); // cancelarNoProvedor acha
  assertEquals(banco.cena.envio?.prompt, envio.prompt);

  // o clipe chega: guardado no caminho da cena
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.clipe, C.clipe);
  assertEquals(banco.cena.pendente, null);
  assertEquals(banco.cena.estado, 'finalizando');

  // sem fala, o som do modelo também sai: faixa de silêncio pelo mesmo merge (o arquivo tem áudio)
  await passoDaLinha(banco, job, f);
  const faixa = C.narracao.replace('narracao.mp3', 'faixa-da-cena.mp3');
  assert(chamadas.includes(`gravar ${faixa}`));
  assert(chamadas.includes(`merge ${C.clipe} ${faixa} true 5`));
  assertFalse(chamadas.some((c) => c.startsWith('falar')));
  assertEquals(banco.cena.pendente?.passo, 'fala');
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.com_fala, C.comFala);

  // legendar sem fala: só volume e último quadro, do clipe já com o silêncio
  await passoDaLinha(banco, job, f);
  assertFalse(chamadas.includes('transcrever'));
  const cog = ultimoInput(inputs);
  assertEquals(cog.file1, `https://assinado/${C.comFala}`);
  assertFalse('file2' in cog);
  assertEquals(cog.output1, 'final.mp4');
  assertEquals(cog.output2, 'fim.png');
  assertStringIncludes(String(cog.command), '-update 1 /src/fim.png || true;');
  assertEquals((banco.cena.pendente as { fase?: string }).fase, 'ffmpeg');

  // as duas saídas, em qualquer ordem: o vídeo pronto e o último quadro
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.pronta, C.pronta);
  assertEquals(banco.cena.ultimo_quadro, C.ultimoQuadro);
  assert(chamadas.includes(`guardar ${C.pronta} ← https://replicate.delivery/x/final.mp4`));
  assertEquals(banco.row.status, 'videos');

  // concluir: a cena é o vídeo
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'pronta');
  assert(banco.cena.pronta_em);
  assertEquals(banco.row.status, 'done');
  assertEquals(banco.row.error, null);
  assertEquals(banco.row.artifacts.final, C.pronta);
  assertEquals(banco.linha.final?.de, ['c1']);
  assertEquals(banco.row.artifacts.outra_chave, 'fica');

  // parado: nada mais
  const antes = banco.gravacoes;
  await passoDaLinha(banco, job, f);
  assertEquals(banco.gravacoes, antes);
});

Deno.test('cena com fala: narrar → gerar → juntar_fala → legendar → concluir, na ordem', async () => {
  const { banco, job } = video(pedido({ fala: 'Adeus, almofadas destruídas.', pessoas: true }));
  const { f, chamadas, inputs } = ferramentas({ falaS: 4, fimDaVoz: 2.6 });
  const passos: string[] = [];
  const estado = () => `${banco.cena.estado}${banco.cena.pendente ? `:${banco.cena.pendente.passo}` : ''}`;

  for (let i = 0; i < 8; i++) {
    await passoDaLinha(banco, job, f);
    passos.push(estado());
  }
  assertEquals(passos, [
    'gerando', // narrou
    'gerando:clipe', // enviou a cena
    'finalizando', // guardou o clipe
    'finalizando:fala', // enviou a fala por cima
    'finalizando', // guardou o clipe com a fala
    'finalizando:legenda', // transcreveu, montou o ASS e enviou ao ffmpeg
    'finalizando', // guardou a cena pronta
    'pronta',
  ]);
  // narração: a fala da pessoa, guardada, medida pelo fim da voz (não pelo silêncio do TTS)
  assert(chamadas.includes('falar Adeus, almofadas destruídas.'));
  assert(chamadas.includes(`gravar ${C.narracao}`));
  assertEquals(banco.cena.fala_s, 2.6);
  // a narração nunca vai no prompt da cena; gente com narração por cima fica de boca fechada
  const envio = inputs[0];
  assertFalse(String(envio.prompt).includes('almofadas'));
  // a fala com silêncio vai por cima do clipe, trocando o som do modelo
  const faixa = C.narracao.replace('narracao.mp3', 'faixa-da-cena.mp3');
  assert(chamadas.includes(`gravar ${faixa}`));
  assert(chamadas.includes(`merge ${C.clipe} ${faixa} true 5`));
  assertEquals(banco.cena.com_fala, C.comFala);
  // legenda: transcrita do clipe com a fala, com a cor da marca (o pedido não trouxe cor)
  assert(chamadas.includes('transcrever'));
  assert(chamadas.includes('ass 1 #112233'));
  assert(chamadas.includes(`gravar ${C.legenda}`));
  const cog = inputs[inputs.length - 1];
  assertEquals(cog.file1, `https://assinado/${C.comFala}`);
  assertEquals(cog.file2, `https://assinado/${C.legenda}`);
  assertEquals(cog.file3, 'https://fonte/Montserrat-ExtraBold.ttf');
  assertEquals(cog.file4, 'https://fonte/BebasNeue-Regular.ttf');
  assertStringIncludes(String(cog.command), 'ass=/tmp/legenda.ass');
  assertEquals(banco.row.status, 'done');
  assertEquals(banco.row.artifacts.final, C.pronta);
  assertEquals(banco.cena.erro, null);
});

Deno.test('cor da legenda escolhida no pedido vale mais que a da marca', async () => {
  const { banco, job } = video(pedido({ fala: 'Oi, tudo bem?' }), { captions_accent: '#ABCDEF' });
  const { f, chamadas } = ferramentas();
  for (let i = 0; i < 6; i++) await passoDaLinha(banco, job, f);
  assert(chamadas.includes('ass 1 #FFD400'), chamadas.join('\n')); // o estilo de captionsFor, sem trocar a cor
});

Deno.test('fala maior que a cena: falha na narração, antes de gastar com vídeo', async () => {
  const { banco, job } = video(pedido({ fala: 'Uma fala bem comprida que não cabe em cinco segundos de cena.', seg: 5 }));
  const { f, chamadas } = ferramentas({ falaS: 7, fimDaVoz: null });
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'falhou');
  assertEquals(banco.cena.erro, 'A fala tem 7 s e a cena tem 5 s. Aumente a duração ou encurte a fala.');
  assertEquals(banco.cena.narracao, C.narracao);
  assertEquals(banco.cena.fala_s, 7);
  assertFalse(chamadas.some((c) => c.startsWith('criar')));
  assertEquals(banco.row.status, 'failed');
  assertEquals(banco.row.error, banco.cena.erro);
});

Deno.test('conferências grátis antes da narração paga: teto do mês e anterior que não ficou pronta', async () => {
  {
    const { banco, job } = video(pedido({ fala: 'Oi, tudo bem?' }));
    const { f, chamadas } = ferramentas({ teto: () => Promise.reject(new Error('O teto de gasto com vídeo deste mês (US$ 100.00) já foi usado (US$ 101.00).')) });
    await passoDaLinha(banco, job, f);
    assertEquals(banco.cena.estado, 'falhou');
    assertFalse(chamadas.some((c) => c.startsWith('falar')));
  }
  {
    const anterior = cenaDoPedido(pedido(), MODELO, 'c1', new Date(INICIO).toISOString());
    const comFala = cenaDoPedido(pedido({ fala: 'Oi, tudo bem?', inicio: 'anterior' }), MODELO, 'c2', new Date(INICIO).toISOString());
    const { banco, job } = video();
    banco.row.artifacts.linha = comCena(comCena(novaLinha(), { ...anterior, estado: 'falhou', erro: 'x' }), comFala);
    const { f, chamadas } = ferramentas();
    await passoDaLinha(banco, job, f);
    const c2 = (banco.row.artifacts.linha as LinhaDoTempo).cenas.c2;
    assertEquals(c2.estado, 'falhou');
    assertStringIncludes(c2.erro ?? '', 'A cena anterior não ficou pronta');
    assertEquals(chamadas, []); // nem teto, nem voz
  }
});

Deno.test('predição que falha: a cena falha com frase humana, nunca o texto cru do provedor', async () => {
  const casos: [unknown, string][] = [
    [
      new Error('O modelo não conseguiu gerar esta cena. Ajuste o pedido ou escolha outro modelo e clique em "Retomar produção".'),
      'O modelo não conseguiu gerar esta cena. Ajuste o pedido ou escolha outro modelo e clique em "Refazer a cena".',
    ],
    [
      new ReplicateError(422, 'moderation', 'O filtro de conteúdo do próprio modelo barrou a cena.'),
      'O filtro de conteúdo do próprio modelo barrou esta cena. Mude o pedido ou escolha outro modelo e refaça a cena.',
    ],
    [
      new Error('Replicate: O modelo recusou os parâmetros: input.duration must be <= 10', {
        cause: new ReplicateError(422, 'input', 'O modelo recusou os parâmetros: input.duration must be <= 10'),
      }),
      'O modelo recusou o pedido desta cena. Mude o pedido ou escolha outro modelo e refaça a cena.',
    ],
  ];
  for (const [erro, frase] of casos) {
    const { banco, job } = video();
    const { f } = ferramentas({ consultar: () => Promise.reject(erro) });
    await passoDaLinha(banco, job, f); // envia
    await passoDaLinha(banco, job, f); // confere: falhou
    assertEquals(banco.cena.estado, 'falhou');
    assertEquals(banco.cena.erro, frase);
    assertEquals(banco.cena.pendente, null);
    assertEquals(banco.row.status, 'failed');
    assertEquals(banco.row.error, frase);
  }
});

Deno.test('modelo que saiu do Replicate no meio: aposenta no catálogo e a frase fala em refazer', async () => {
  const { banco, job } = video();
  const saiu = new ReplicateError(422, 'input', 'Este modelo saiu do Replicate: o fornecedor parou de oferecer. Escolha outro modelo e crie o vídeo de novo.');
  const { f, chamadas } = ferramentas({ consultar: () => Promise.reject(saiu) });
  await passoDaLinha(banco, job, f);
  await passoDaLinha(banco, job, f);
  assert(chamadas.includes(`aposentar ${KLING.model_id}`));
  assertStringIncludes(banco.cena.erro ?? '', 'refaça a cena');
});

Deno.test('consulta passageira espera; passou do prazo, cancela no provedor e falha', async () => {
  const { banco, job } = video();
  const passageiro = new ReplicateError(503, 'transient', 'Replicate instável no momento.');
  let rodando = false;
  const { f, chamadas, relogio } = ferramentas({
    consultar: () => (rodando ? Promise.resolve(null) : Promise.reject(passageiro)),
  });
  await passoDaLinha(banco, job, f); // envia
  await passoDaLinha(banco, job, f); // 503: espera
  assertEquals(banco.cena.estado, 'gerando');
  assertEquals(banco.cena.pendente?.passo, 'clipe');
  rodando = true;
  relogio.agora += 41 * 60_000;
  await passoDaLinha(banco, job, f); // ainda rodando, passou de 40 min
  assert(chamadas.includes('cancelar p1'));
  assertEquals(banco.cena.estado, 'falhou');
  assertStringIncludes(banco.cena.erro ?? '', 'passou de 40 min');
});

Deno.test('erro passageiro que não passa: depois do prazo a cena falha (não espera para sempre)', async () => {
  const { banco, job } = video();
  const { f, relogio } = ferramentas({
    consultar: () => Promise.reject(new ReplicateError(503, 'transient', 'Replicate instável no momento.')),
  });
  await passoDaLinha(banco, job, f); // envia
  relogio.agora += 41 * 60_000;
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'falhou');
  assertStringIncludes(banco.cena.erro ?? '', 'passou de 40 min');
});

Deno.test('rede caindo antes de enviar algo pago: a cena espera, não falha', async () => {
  const { banco, job } = video(pedido({ fala: 'Oi, tudo bem?' }));
  const { f } = ferramentas();
  for (let i = 0; i < 3; i++) await passoDaLinha(banco, job, f); // narra, envia e guarda o clipe
  const baixar = f.baixar;
  f.baixar = () => Promise.reject(new ReplicateError(0, 'transient', 'Falha de rede ao baixar o arquivo gerado.'));
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'finalizando');
  // só a marca do começo do passo (o prazo conta daqui), sem predição
  assertEquals([banco.cena.pendente?.passo, banco.cena.pendente?.id], ['fala', '']);
  f.baixar = baixar;
  await passoDaLinha(banco, job, f);
  assertEquals([banco.cena.pendente?.passo, banco.cena.pendente?.id], ['fala', 'm2']);
});

Deno.test('envio com limite de pedidos: não falha, tenta na próxima chamada', async () => {
  const { banco, job } = video();
  let vezes = 0;
  const { f } = ferramentas({
    criar: () => (vezes++ === 0 ? Promise.reject(new ReplicateError(429, 'transient', 'Limite de requisições.')) : Promise.resolve()),
  });
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'fila');
  // só a marca do começo do passo (o prazo conta daqui), sem predição
  assertEquals([banco.cena.pendente?.passo, banco.cena.pendente?.id], ['clipe', '']);
  await passoDaLinha(banco, job, f);
  assertEquals([banco.cena.pendente?.passo, banco.cena.pendente?.id], ['clipe', 'p1']);
});

Deno.test('cena que esperou na fila mais de 40 min: o primeiro 429 espera; o prazo conta de quando ela saiu da fila', async () => {
  const { banco, job } = video();
  const { f, relogio } = ferramentas({ criar: () => Promise.reject(new ReplicateError(429, 'transient', 'Limite de requisições.')) });
  relogio.agora += 2 * 3600_000; // pedida há 2 h (esperou outras cenas)
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'fila');
  assertEquals(banco.cena.pendente?.desde, new Date(relogio.agora).toISOString());
  relogio.agora += 20 * 60_000;
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'fila'); // ainda no prazo
  relogio.agora += 21 * 60_000;
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'falhou');
  assertStringIncludes(banco.cena.erro ?? '', 'O Replicate não aceitou a cena agora');
});

// ── o pedido inteiro no prompt do modelo ─────────────────────────────────────

// texto neutro: substantivos e números em português, que nenhuma limpeza deveria tocar
// (conferido no teste: vai inteiro na montagem sem teto)
const PALAVRAS = ['Casa', '12', 'mesa', '34', 'janela', '56', 'cadeira', '78', 'pedra', '90', 'barco', '21', 'tapete'];

/** Texto de `n` caracteres, terminado em letra (o adaptador põe o ponto). */
function textoDe(n: number): string {
  let t = PALAVRAS[0];
  for (let i = 1; t.length < n; i++) t += ` ${PALAVRAS[i % PALAVRAS.length]}`;
  return t.slice(0, n).replace(/.$/, 'x');
}

Deno.test('envioDaCena: em toda ficha, o pedido no limite do modelo vai inteiro em todo contexto da linha', () => {
  for (const ficha of [...FICHAS, FICHA_GENERICA]) {
    const entry = { model_id: ficha.ids[0] ?? 'fabricante/sem-ficha', limits: {} };
    for (const formato of ['9:16', '16:9'] as Formato[]) {
      for (const inicio of ['texto', 'imagem', 'anterior'] as const) {
        const comImagem = inicio !== 'texto';
        const limite = limiteDoPedido(fichaDe(entry.model_id), { comImagem, formato });
        assert(limite != null, `${ficha.nome}: sem limite`);
        const texto = textoDe(limite);
        for (const pessoas of [false, true]) {
          for (const fala of ['', 'Bem-vindos ao consultório da doutora Ana.']) {
            for (const segundos of [1, 5, 10, LIMITES_DA_LINHA.segundos]) {
              const rotulo = `${ficha.nome} ${formato} ${inicio} pessoas=${pessoas} fala=${!!fala} ${segundos}s`;
              const montar = (f: typeof ficha) => envioDaCena({ pedido: texto, fala, pessoas }, entry, segundos, comImagem, formato, f);
              assertStringIncludes(montar(semTeto(ficha)).prompt, texto, `${rotulo}: a limpeza do adaptador mudou o texto do teste`);
              assertFalse(cortouParaCaber(fichaDe(entry.model_id), montar), rotulo);
            }
          }
        }
        // 50 a mais: no pior contexto (gente calada sob a fala e, na ficha que cita fotos pelo
        // papel, o máximo de fotos com a linha mais longa) o adaptador cortaria
        const referencias = (fotosNoPiorCaso(ficha).papeis_das_referencias ?? [])
          .map((papel) => ({ papel: papel as 'pessoa', path: 'director/uploads/x.jpg' }));
        const pior = (f: typeof ficha) =>
          envioDaCena({ pedido: textoDe(limite + 50), fala: 'Oi.', pessoas: true, referencias }, entry, 10, comImagem, formato, f);
        assert(cortouParaCaber(fichaDe(entry.model_id), pior), `${ficha.nome} ${formato} ${inicio}: 50 a mais não cortou`);
      }
    }
  }
});

// As cenas que a tela distingue para a faixa: sem gente (com e sem narração), gente sem fala e gente
// calada sob a fala. O caso sai de `casoDaCena`, como na tela.
const CENAS_DA_FAIXA: readonly { pessoas: boolean; fala: string }[] = [
  { pessoas: false, fala: '' },
  { pessoas: false, fala: 'Bem-vindos ao consultório da doutora Ana.' },
  { pessoas: true, fala: '' },
  { pessoas: true, fala: 'Bem-vindos ao consultório da doutora Ana.' },
];

Deno.test('faixa da tela: o texto do tamanho do máximo (e do mínimo), montado como o motor envia, dá o prompt final na faixa da ficha', () => {
  const falhas: string[] = [];
  let conferidas = 0;
  for (const ficha of FICHAS) {
    const id = ficha.ids[0];
    if (!id) continue;
    const entry = { model_id: id, limits: {} };
    for (const formato of ['9:16', '16:9'] as Formato[]) {
      // o que o linha_modelos devolve à tela (modelosDoCatalogo usa faixasDoPedido)
      const faixas = faixasDoPedido(fichaDe(id), formato);
      for (const inicio of ['texto', 'imagem', 'anterior'] as const) {
        const comImagem = inicio !== 'texto';
        const variantes = faixas[comImagem ? 'imagem' : 'texto'];
        if (!variantes) continue;
        const daFicha = faixaIdealDe(fichaDe(id), comImagem ? 'cena_com_imagem' : 'cena_sem_imagem')!;
        const limite = limiteDoPedido(fichaDe(id), { comImagem, formato })!;
        for (const { pessoas, fala } of CENAS_DA_FAIXA) {
          const caso = casoDaCena({ pessoas, temFala: fala.trim().length > 0 });
          const fx = variantes[caso];
          if (!fx) continue;
          for (const segundos of [1, 5, 10, LIMITES_DA_LINHA.segundos]) {
            const rotulo = `${ficha.nome} ${formato} ${inicio} ${caso} fala=${!!fala} ${segundos}s`;
            const prompt = (n: number) => {
              const texto = textoDe(n);
              const p = envioDaCena({ pedido: texto, fala, pessoas }, entry, segundos, comImagem, formato).prompt;
              assertStringIncludes(p, texto, `${rotulo}: a limpeza do adaptador mudou o texto do teste`);
              return p.length;
            };
            // "Dentro do ideal" é verdade: no máximo da tela, o prompt final não passa do máximo da ficha
            const noMax = prompt(fx.max);
            if (noMax > daFicha.max) falhas.push(`${rotulo}: ${fx.max} → ${noMax} > ${daFicha.max} (+${noMax - daFicha.max})`);
            // e a conta é exata: sem o limite no meio, o máximo da tela é o máximo da ficha
            if (fx.max < limite && noMax !== daFicha.max) falhas.push(`${rotulo}: máximo ${noMax} ≠ ${daFicha.max}`);
            // no mínimo da tela (quando há), o prompt final chega ao mínimo da ficha
            if (fx.min > 0 && prompt(fx.min) !== daFicha.min) falhas.push(`${rotulo}: mínimo ${prompt(fx.min)} ≠ ${daFicha.min}`);
            conferidas++;
          }
        }
      }
    }
  }
  assertEquals(falhas, []);
  assert(conferidas > 300, `só ${conferidas} conferidas`);
});

Deno.test('pedido que a ficha cortaria: a cena falha antes de gastar (sem voz, sem quadro, sem clipe), com frase', async () => {
  const ficha = fichaDe(KLING.model_id, KLING.limits);
  const limite = limiteDoPedido(ficha, { comImagem: false, formato: '9:16' })!;
  const frase = pedidoMaiorQueOModelo(KLING, limite);
  assertEquals(
    frase,
    `O pedido ficou maior do que o Kling 4.0 aceita (${limite.toLocaleString('pt-BR')} caracteres). Encurte o pedido ou troque o modelo.`,
  );
  for (const fala of ['', 'Oi, tudo bem?']) {
    const { banco, job } = video(pedido({ pedido: textoDe(ficha.max_chars + 100), fala, pessoas: true }));
    const { f, chamadas } = ferramentas();
    await passoDaLinha(banco, job, f);
    assertEquals(banco.cena.estado, 'falhou', fala);
    assertStringIncludes(banco.cena.erro ?? '', frase);
    assertFalse(chamadas.some((c) => c.startsWith('falar') || c.startsWith('criar')), chamadas.join(' | '));
  }
  // no limite, a mesma cena vai ao modelo inteira: o prompt enviado é o da montagem sem teto
  const p = pedido({ pedido: textoDe(limite), pessoas: true, fala: '' });
  const { banco, job } = video(p);
  const { f, chamadas, inputs } = ferramentas();
  await passoDaLinha(banco, job, f);
  assert(chamadas.includes(`criar ${KLING.model_id}`));
  const inteiro = envioDaCena(p, KLING, p.seg, false, '9:16', semTeto(ficha)).prompt;
  assertEquals(String(ultimoInput(inputs).prompt), inteiro);
  assertEquals(banco.cena.estado, 'gerando');
});

Deno.test('pedidoMaiorQueOModelo: o nome como a tela mostra (catálogo, ficha ou id)', () => {
  const veo = fichaDe('google/veo-3.1');
  assertStringIncludes(pedidoMaiorQueOModelo({ model_id: veo.ids[0], label: null }, 1393), `o ${veo.nome} aceita (1.393 caracteres)`);
  assertStringIncludes(pedidoMaiorQueOModelo({ model_id: 'fab/x', label: '  ' }, 900), 'o fab/x aceita (900 caracteres)');
  assertStringIncludes(pedidoMaiorQueOModelo({ model_id: 'fab/x', label: 'Meu Modelo' }, 900), 'o Meu Modelo aceita');
  // sem limite (o modelo não deixa espaço a pedido nenhum): a frase sem número
  assertEquals(pedidoMaiorQueOModelo({ model_id: 'fab/x', label: 'Meu Modelo' }, null),
    'O pedido ficou maior do que o Meu Modelo aceita. Encurte o pedido ou troque o modelo.');
});

Deno.test('teto do mês estourado: a cena falha com a frase do teto, sem enviar', async () => {
  const { banco, job } = video();
  const { f, chamadas } = ferramentas({
    teto: () => Promise.reject(new Error(
      'O teto de gasto com vídeo deste mês (US$ 100.00) já foi usado (US$ 100.50). Um administrador pode aumentar o teto em Ajustes; depois clique em "Retomar produção".',
    )),
  });
  await passoDaLinha(banco, job, f);
  assertFalse(chamadas.some((c) => c.startsWith('criar')));
  assertEquals(banco.cena.estado, 'falhou');
  assertStringIncludes(banco.cena.erro ?? '', 'O teto de gasto');
  assertStringIncludes(banco.cena.erro ?? '', '"Refazer a cena"');
});

Deno.test('cancelada no meio do envio: o passo não grava por cima e cancela a predição criada', async () => {
  const { banco, job } = video();
  const { f, chamadas } = ferramentas();
  banco.noMeio = (row) => {
    const linha = row.artifacts.linha as LinhaDoTempo;
    linha.cenas.c1 = { ...linha.cenas.c1, estado: 'cancelada' };
    row.status = 'canceled';
  };
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'cancelada');
  assertEquals(banco.cena.pendente ?? null, null);
  assertEquals(banco.row.status, 'canceled');
  assert(chamadas.includes('cancelar p1'));
});

Deno.test('cancelada enquanto o clipe roda: o clipe pronto não sobrescreve a cena cancelada', async () => {
  const { banco, job } = video();
  const { f } = ferramentas();
  await passoDaLinha(banco, job, f); // envia
  banco.noMeio = (row) => {
    const linha = row.artifacts.linha as LinhaDoTempo;
    linha.cenas.c1 = { ...linha.cenas.c1, estado: 'cancelada', pendente: null };
  };
  await passoDaLinha(banco, job, f); // o clipe chega, mas a cena foi cancelada no meio
  assertEquals(banco.cena.estado, 'cancelada');
  assertEquals(banco.cena.clipe, undefined);
  // a chamada seguinte vê que nada anda e para o vídeo
  await passoDaLinha(banco, job, f);
  assertEquals(banco.row.status, 'canceled');
});

Deno.test('cena refeita no meio (outra tentativa): o passo da tentativa velha não grava', async () => {
  const { banco, job } = video();
  const { f } = ferramentas();
  await passoDaLinha(banco, job, f); // envia
  banco.noMeio = (row) => {
    const linha = row.artifacts.linha as LinhaDoTempo;
    linha.cenas.c1 = { ...linha.cenas.c1, pendente: null, pedida_em: '2026-11-16T12:30:00.000Z' };
  };
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.clipe, undefined);
  assertEquals(banco.cena.pedida_em, '2026-11-16T12:30:00.000Z');
});

Deno.test('acabamento que falha com e sem legenda: a cena falha (nunca pronta fora do tamanho), com o clipe pago guardado', async () => {
  const { banco, job } = video(pedido({ fala: 'Oi, tudo bem?' }));
  const { f, inputs } = ferramentas({ ler: () => Promise.resolve({ status: 'failed', output: null, error: 'ffmpeg exited 1' }) });
  for (let i = 0; i < 7; i++) await passoDaLinha(banco, job, f);
  // a primeira (com legenda) falhou: vai uma segunda, sem legenda, ainda no tamanho do vídeo
  const segunda = inputs[inputs.length - 1];
  assertFalse('file2' in segunda);
  assertStringIncludes(String(segunda.command), 'scale=720:1280');
  assertEquals((banco.cena.pendente as { fase?: string; ass?: string }).fase, 'ffmpeg');
  assertEquals((banco.cena.pendente as { ass?: string }).ass, undefined);
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'falhou');
  assertEquals(banco.cena.erro, 'A cena foi gerada, mas o acabamento falhou. Tente de novo: o clipe já pago é reaproveitado.');
  assertEquals(banco.cena.pronta, undefined);
  // o que já foi pago fica na cena para o "Refazer" reaproveitar
  assertEquals([banco.cena.clipe, banco.cena.com_fala, banco.cena.narracao], [C.clipe, C.comFala, C.narracao]);
  assertEquals(banco.row.status, 'failed');
  assertEquals(banco.row.artifacts.final, undefined);
});

Deno.test('sem legenda pedida, falha do passo final não gera aviso; uma saída só conclui sem último quadro', async () => {
  {
    const { banco, job } = video(pedido({ legenda: false }));
    const { f } = ferramentas({ ler: () => Promise.resolve({ status: 'failed', output: null, error: 'x' }) });
    for (let i = 0; i < 6; i++) await passoDaLinha(banco, job, f);
    assertEquals(banco.cena.estado, 'falhou'); // sem legenda não há segunda tentativa: falha já
    assertEquals(banco.cena.erro, 'A cena foi gerada, mas o acabamento falhou. Tente de novo: o clipe já pago é reaproveitado.');
  }
  {
    const { banco, job } = video();
    const { f } = ferramentas({
      ler: () => Promise.resolve({ status: 'succeeded', output: 'https://replicate.delivery/x/final.mp4', error: null }),
    });
    for (let i = 0; i < 7; i++) await passoDaLinha(banco, job, f);
    assertEquals(banco.cena.estado, 'pronta');
    assertEquals(banco.cena.pronta, C.pronta);
    assertEquals(banco.cena.ultimo_quadro, undefined);
  }
});

Deno.test('transcrição que falha: a cena segue sem legenda, com volume e último quadro', async () => {
  const { banco, job } = video(pedido({ fala: 'Oi, tudo bem?' }));
  const { f, inputs } = ferramentas();
  f.transcreverDireto = () => Promise.reject(new Error('ElevenLabs falhou ao gerar as legendas (HTTP 500): boom'));
  for (let i = 0; i < 8; i++) await passoDaLinha(banco, job, f);
  const cog = inputs[inputs.length - 1];
  assertFalse('file2' in cog); // sem ASS
  assertEquals(banco.cena.estado, 'pronta');
  assertEquals(banco.cena.pronta, C.pronta);
  assertEquals(banco.cena.ultimo_quadro, C.ultimoQuadro);
  assertEquals(banco.cena.erro, 'A cena saiu sem a legenda: não deu para transcrever a fala. Ela está pronta para usar assim.');
});

Deno.test('transcrição do catálogo: espera a predição e segue para o ffmpeg com o ASS', async () => {
  const { banco, job } = video(pedido({ fala: 'Oi, tudo bem?' }));
  const STT: VideoModelEntry = {
    ...COG, id: 'stt', capability: 'stt', model_id: 'elevenlabs/scribe-v2',
    input_template: { audio: '{{audio_url}}', language_code: '{{language_code}}' }, required_inputs: ['audio'],
  };
  let pronto = false;
  const { f, chamadas, inputs } = ferramentas({
    ler: (id) =>
      Promise.resolve(
        id === 'p3'
          ? pronto
            ? { status: 'succeeded', output: { words: [{ text: 'Oi', start: 0, end: 0.3, type: 'word' }] }, error: null }
            : { status: 'processing', output: null, error: null }
          : { status: 'succeeded', output: ['https://replicate.delivery/x/final.mp4'], error: null },
      ),
  });
  f.modeloDeTranscricao = () => Promise.resolve(STT);
  for (let i = 0; i < 6; i++) await passoDaLinha(banco, job, f);
  const pend = banco.cena.pendente as { passo: string; fase?: string; id: string };
  assertEquals([pend.passo, pend.fase, pend.id], ['legenda', 'transcricao', 'p3']);
  assertEquals(inputs[inputs.length - 1], { audio: `https://assinado/${C.comFala}`, language_code: 'pt' });
  await passoDaLinha(banco, job, f); // ainda transcrevendo
  assertEquals((banco.cena.pendente as { fase?: string }).fase, 'transcricao');
  pronto = true;
  await passoDaLinha(banco, job, f);
  assertFalse(chamadas.includes('transcrever')); // não precisou do Scribe direto
  assertEquals((banco.cena.pendente as { fase?: string }).fase, 'ffmpeg');
  assertEquals(inputs[inputs.length - 1].file2, `https://assinado/${C.legenda}`);
  await passoDaLinha(banco, job, f);
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'pronta');
  assertEquals(banco.cena.erro, null);
});

Deno.test('erro inesperado num passo: a cena falha com a frase do passo, o vídeo não morre com texto cru', async () => {
  const { banco, job } = video(pedido({ fala: 'Oi, tudo bem?' }));
  const { f } = ferramentas();
  f.gravarArquivo = () => Promise.reject(new Error('upload director/x/narracao.mp3: The resource already exists'));
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'falhou');
  assertEquals(banco.cena.erro, 'Não deu para gerar a narração desta cena. Tente refazer a cena.');
  assertEquals(banco.row.status, 'failed');
});

Deno.test('fila em queued passa a videos na primeira gravação; sem cena que anda, o vídeo para', async () => {
  const { banco, job } = video();
  banco.row.status = 'queued';
  const { f } = ferramentas();
  await passoDaLinha(banco, job, f);
  assertEquals(banco.row.status, 'videos');

  const parado = video();
  (parado.banco.row.artifacts.linha as LinhaDoTempo).cenas.c1.estado = 'falhou';
  (parado.banco.row.artifacts.linha as LinhaDoTempo).cenas.c1.erro = 'A fala tem 7 s e a cena tem 5 s.';
  await passoDaLinha(parado.banco, parado.job, f);
  assertEquals(parado.banco.row.status, 'failed');
  assertEquals(parado.banco.row.error, 'A fala tem 7 s e a cena tem 5 s.');
});

Deno.test('vídeo de outro status (cancelado, pronto) não anda', async () => {
  for (const status of ['canceled', 'done', 'failed']) {
    const { banco, job } = video();
    banco.row.status = status;
    const { f, chamadas } = ferramentas();
    await passoDaLinha(banco, job, f);
    assertEquals(chamadas, [], status);
    assertEquals(banco.gravacoes, 0, status);
  }
});

Deno.test('cena com imagem de começo: o quadro vai assinado; imagem sumida falha com frase', async () => {
  {
    const { banco, job } = video(pedido({ inicio: 'imagem', inicio_path: 'director/uploads/a.jpg' }));
    const { f, inputs } = ferramentas();
    await passoDaLinha(banco, job, f);
    assertEquals(inputs[0].start_image, 'https://assinado/director/uploads/a.jpg');
    assertFalse('aspect_ratio' in inputs[0]); // com imagem, o Kling 4.0 segue o formato dela
  }
  {
    const { banco, job } = video(pedido({ inicio: 'imagem', inicio_path: 'director/uploads/sumiu.jpg' }));
    const { f } = ferramentas();
    f.assinar = () => Promise.reject(new Error('sign director/uploads/sumiu.jpg: Object not found'));
    await passoDaLinha(banco, job, f);
    assertEquals(banco.cena.estado, 'falhou');
    assertStringIncludes(banco.cena.erro ?? '', 'A imagem de começo desta cena não foi encontrada');
  }
});

// ── lote 2: fila de cenas, começo no fim da anterior, junção ─────────────────

/** Vídeo com várias cenas já montadas (estado de partida de cada teste). */
function videoCom(cenas: CenaDaLinha[], extra: Partial<LinhaDoTempo> = {}): { banco: Banco; job: VideoNoMotor } {
  const linha = { ...cenas.reduce((l, c) => comCena(l, c), novaLinha()), ...extra };
  const banco = new Banco({
    id: JOB, status: 'videos', error: null,
    config: { mode: 'linha', formato: '9:16', resolucao: '720p', captions: true, captions_style: 'caps' },
    artifacts: { linha, outra_chave: 'fica' },
    costs: {},
  });
  return { banco, job: { id: JOB, config: banco.row.config, artifacts: {}, costs: {} } };
}

const cenaN = (id: string, extra: Partial<PedidoDeCena> = {}, estado: Partial<CenaDaLinha> = {}): CenaDaLinha => ({
  ...cenaDoPedido(pedido(extra), MODELO, id, new Date(INICIO).toISOString()),
  ...estado,
});

/** Cena pronta, com os arquivos no lugar (com ou sem o último quadro do passo final). */
const pronta = (id: string, comQuadro = true): CenaDaLinha => {
  const c = caminhos(JOB, id);
  return cenaN(id, {}, {
    estado: 'pronta', clipe: c.clipe, com_fala: c.comFala, pronta: c.pronta, pronta_em: new Date(INICIO).toISOString(),
    ...(comQuadro ? { ultimo_quadro: c.ultimoQuadro } : {}),
  });
};

const linhaDoBanco = (b: Banco) => b.row.artifacts.linha as LinhaDoTempo;

Deno.test('fila de duas cenas: uma gera por vez, e a segunda começa sozinha quando a primeira fica pronta', async () => {
  const { banco, job } = videoCom([cenaN('c1'), cenaN('c2')]);
  const { f, chamadas } = ferramentas();
  const estados = () => linhaDoBanco(banco).ordem.map((id) => linhaDoBanco(banco).cenas[id].estado).join(',');
  // c1: gerar, clipe, silêncio, faixa, legendar, pronta do ffmpeg, concluir
  for (let i = 0; i < 7; i++) {
    await passoDaLinha(banco, job, f);
    assertEquals(linhaDoBanco(banco).cenas.c2.estado, 'fila', `passo ${i + 1}`); // a c2 nunca anda junto
  }
  assertEquals(estados(), 'pronta,fila');
  assertEquals(chamadas.filter((c) => c === `criar ${KLING.model_id}`).length, 1);
  assertEquals(linhaDoBanco(banco).final?.de, ['c1']); // com uma pronta, o arquivo do vídeo é ela
  assertEquals(banco.row.status, 'videos');
  // a c2 começa no passo seguinte, sem ninguém pedir
  await passoDaLinha(banco, job, f);
  assertEquals(linhaDoBanco(banco).cenas.c2.estado, 'gerando');
  for (let i = 0; i < 6; i++) await passoDaLinha(banco, job, f);
  assertEquals(estados(), 'pronta,pronta');
  // duas prontas, nada andando: o vídeo segue em videos para juntar
  assertEquals(banco.row.status, 'videos');
  assertEquals(linhaDoBanco(banco).final?.de, ['c1']);
});

Deno.test('cena refeita no começo da ordem espera a vez: a que já gera continua sendo a da vez', async () => {
  const gerando = cenaN('c2', {}, { estado: 'gerando', pendente: { passo: 'clipe', id: 'p9', desde: new Date(INICIO).toISOString() } });
  const refeita = cenaN('c1'); // voltou para a fila na posição 0
  const linha = [refeita, gerando].reduce((l, c) => comCena(l, c), novaLinha());
  assertEquals(cenaAtiva(linha)?.id, 'c2');
  // marca do passo (saiu da fila, sem predição ainda) também conta como andando
  const comMarca = comCena(linha, { ...gerando, estado: 'fila', pendente: { passo: 'clipe', id: '', desde: 'x' } });
  assertEquals(cenaAtiva(comMarca)?.id, 'c2');
  // sem nenhuma andando, a primeira fila da ordem
  assertEquals(cenaAtiva(comCena(linha, { ...gerando, estado: 'fila', pendente: null }))?.id, 'c1');

  const { banco, job } = videoCom([refeita, gerando]);
  const { f, chamadas } = ferramentas({ consultar: () => Promise.resolve(null) });
  await passoDaLinha(banco, job, f);
  assertEquals(chamadas, ['consultar p9']); // confere a c2; a c1 não gera junto
  assertEquals(linhaDoBanco(banco).cenas.c1.estado, 'fila');
});

Deno.test('junção rodando não segura a fila: no mesmo tick a cena da vez anda, sem pedir duas vezes', async () => {
  const p1 = pronta('c1');
  const p2 = pronta('c2');
  const { banco, job } = videoCom([p1, p2, cenaN('c3')], {
    juncao: { pendente: { id: 'j1', desde: new Date(INICIO).toISOString() }, de: ['c1', 'c2'], desde: new Date(INICIO).toISOString(), n: 1 },
  });
  const { f, chamadas } = ferramentas({ consultar: (id) => Promise.resolve(id === 'j1' ? null : null) });
  await passoDaLinha(banco, job, f);
  assertEquals(chamadas.slice(0, 1), ['consultar j1']);
  assert(chamadas.includes(`criar ${KLING.model_id}`)); // a c3 começou no mesmo tick
  assertEquals(linhaDoBanco(banco).cenas.c3.pendente?.id, 'p1');
  assertEquals(linhaDoBanco(banco).juncao?.pendente?.id, 'j1');
  await passoDaLinha(banco, job, f);
  assertEquals(chamadas.filter((c) => c.startsWith('criar')).length, 1); // nada pedido em dobro
  assertEquals(chamadas.slice(-2), ['consultar j1', 'consultar p1']);
});

Deno.test('cena refeita reaproveitando o clipe pago: o motor vai direto ao acabamento, sem narrar nem gerar', async () => {
  const c = caminhos(JOB, 'c1');
  const reaproveitada = cenaN('c1', { fala: 'Oi, tudo bem?' }, { narracao: c.narracao, fala_s: 1.2, clipe: c.clipe, com_fala: c.comFala });
  const { banco, job } = videoCom([reaproveitada]);
  const { f, chamadas } = ferramentas();
  await passoDaLinha(banco, job, f);
  assertFalse(chamadas.some((x) => x.startsWith('falar') || x === `criar ${KLING.model_id}` || x.startsWith('merge')));
  assert(chamadas.includes(`criar ${COG.model_id}`));
  assertEquals(linhaDoBanco(banco).cenas.c1.estado, 'finalizando');
  for (let i = 0; i < 2; i++) await passoDaLinha(banco, job, f);
  assertEquals(linhaDoBanco(banco).cenas.c1.estado, 'pronta');
});

Deno.test('a cena que falha libera a fila: a seguinte começa', async () => {
  const { banco, job } = videoCom([cenaN('c1'), cenaN('c2')]);
  const { f } = ferramentas({
    consultar: (id) => (id === 'p1' ? Promise.reject(new Error('O modelo não conseguiu gerar esta cena.')) : Promise.resolve(null)),
  });
  await passoDaLinha(banco, job, f); // c1 envia
  await passoDaLinha(banco, job, f); // c1 falha
  assertEquals(linhaDoBanco(banco).cenas.c1.estado, 'falhou');
  assertEquals(banco.row.status, 'videos'); // a c2 ainda anda
  await passoDaLinha(banco, job, f);
  assertEquals(linhaDoBanco(banco).cenas.c2.pendente?.id, 'p2');
});

Deno.test('começo no fim da anterior: o último quadro da anterior vai como imagem inicial', async () => {
  const { banco, job } = videoCom([pronta('c1'), cenaN('c2', { inicio: 'anterior' })], {
    final: { path: caminhos(JOB, 'c1').pronta, de: ['c1'], em: 'e' },
  });
  const { f, inputs } = ferramentas();
  await passoDaLinha(banco, job, f);
  const envio = inputs[0];
  assertEquals(envio.start_image, `https://assinado/${caminhos(JOB, 'c1').ultimoQuadro}`);
  assertFalse('aspect_ratio' in envio); // com imagem, o Kling 4.0 segue o formato dela
  const c2 = linhaDoBanco(banco).cenas.c2;
  assertEquals(c2.inicio_path, caminhos(JOB, 'c1').ultimoQuadro);
  // promptDaCena com imagem inicial: a âncora da ficha entra
  assertEquals(c2.envio?.prompt, envio.prompt);
});

Deno.test('anterior pronta sem último quadro: passo `quadro` tira o quadro antes de gerar, sem gastar com vídeo', async () => {
  const { banco, job } = videoCom([pronta('c1', false), cenaN('c2', { inicio: 'anterior' })]);
  const { f, chamadas, inputs } = ferramentas({
    ler: (id) => Promise.resolve({ status: 'succeeded', output: { files: [`https://replicate.delivery/${id}/fim.png`] }, error: null }),
  });
  await passoDaLinha(banco, job, f);
  assertFalse(chamadas.includes(`criar ${KLING.model_id}`));
  const cog = inputs[0];
  assertEquals(cog.file1, `https://assinado/${caminhos(JOB, 'c1').comFala}`); // o clipe antes da legenda
  assertEquals(cog.output1, 'fim.png');
  assertEquals(cog.command, comandoDoQuadro('/src/fim.png'));
  assertEquals(linhaDoBanco(banco).cenas.c2.pendente?.passo, 'quadro');
  await passoDaLinha(banco, job, f);
  assertEquals(linhaDoBanco(banco).cenas.c1.ultimo_quadro, caminhos(JOB, 'c1').ultimoQuadro);
  assertEquals(linhaDoBanco(banco).cenas.c2.pendente, null);
  assert(chamadas.includes(`guardar ${caminhos(JOB, 'c1').ultimoQuadro} ← https://replicate.delivery/p1/fim.png`));
  await passoDaLinha(banco, job, f);
  assertEquals(inputs[1].start_image, `https://assinado/${caminhos(JOB, 'c1').ultimoQuadro}`);
});

Deno.test('extração do quadro que falha: a cena falha com frase, sem gerar o vídeo', async () => {
  const { banco, job } = videoCom([pronta('c1', false), cenaN('c2', { inicio: 'anterior' })]);
  const { f, chamadas } = ferramentas({ ler: () => Promise.resolve({ status: 'failed', output: null, error: 'exit 1' }) });
  await passoDaLinha(banco, job, f);
  await passoDaLinha(banco, job, f);
  const c2 = linhaDoBanco(banco).cenas.c2;
  assertEquals(c2.estado, 'falhou');
  assertEquals(c2.erro, "Não deu para tirar o último quadro da cena 1. Refaça esta cena ou mude o começo dela para 'Só do texto'.");
  assertFalse(chamadas.includes(`criar ${KLING.model_id}`));
});

Deno.test('anterior que falhou: a cena não gera e falha com a frase, sem gastar', async () => {
  const { banco, job } = videoCom([cenaN('c1', {}, { estado: 'falhou', erro: 'x' }), cenaN('c2', { inicio: 'anterior' })]);
  const { f, chamadas } = ferramentas();
  await passoDaLinha(banco, job, f);
  const c2 = linhaDoBanco(banco).cenas.c2;
  assertEquals(c2.estado, 'falhou');
  assertEquals(c2.erro, "A cena anterior não ficou pronta. Refaça a cena 1 ou mude o começo desta para 'Só do texto'.");
  assertEquals(chamadas, []); // nem o teto do mês, nem provedor
  assertEquals(banco.row.status, 'failed');
});

Deno.test('junção: 2 prontas fora de dia → util_concat na ordem → final-<n>, artifacts.final e done', async () => {
  const { banco, job } = videoCom([pronta('c1'), pronta('c2')], {
    final: { path: caminhos(JOB, 'c1').pronta, de: ['c1'], em: 'e' },
  });
  const { f, chamadas, inputs } = ferramentas();
  await passoDaLinha(banco, job, f);
  assertEquals(inputs[0], {
    videos: [`https://assinado/${caminhos(JOB, 'c1').pronta}`, `https://assinado/${caminhos(JOB, 'c2').pronta}`],
  });
  assert(chamadas.includes('custo bfirsh/concatenate-videos'));
  const j = linhaDoBanco(banco).juncao!;
  assertEquals([j.pendente?.id, j.de, j.n], ['p1', ['c1', 'c2'], 1]);
  assertEquals((j.pendente as { rp_id?: string }).rp_id, 'p1'); // o vigia de vídeo cancelado acha
  assertEquals(banco.row.status, 'videos');
  await passoDaLinha(banco, job, f);
  const final = `director/${JOB}/linha/final-1.mp4`;
  assert(chamadas.includes(`guardar ${final} ← https://replicate.delivery/p1/saida.mp4`));
  assertEquals(linhaDoBanco(banco).final?.path, final);
  assertEquals(linhaDoBanco(banco).final?.de, ['c1', 'c2']);
  assertEquals(linhaDoBanco(banco).juncao, null);
  assertEquals(banco.row.artifacts.final, final);
  assertEquals(banco.row.status, 'done');
  const antes = banco.gravacoes;
  await passoDaLinha(banco, job, f); // pronto: nada mais
  assertEquals(banco.gravacoes, antes);
});

Deno.test('cena que chega durante a junção: a junção em curso termina e outra roda depois, sem sobrescrever', async () => {
  const { banco, job } = videoCom([pronta('c1'), pronta('c2')]);
  const { f, inputs } = ferramentas();
  await passoDaLinha(banco, job, f); // junção de c1+c2 enviada
  // chega a c3 (o linha_cena a põe na fila)
  const l = linhaDoBanco(banco);
  banco.row.artifacts.linha = comCena(l, cenaN('c3'));
  await passoDaLinha(banco, job, f); // a junção em curso termina primeiro
  assertEquals(linhaDoBanco(banco).final?.path, `director/${JOB}/linha/final-1.mp4`);
  assertEquals(linhaDoBanco(banco).final?.de, ['c1', 'c2']);
  assertEquals(banco.row.status, 'videos'); // a c3 anda
  for (let i = 0; i < 7; i++) await passoDaLinha(banco, job, f); // a c3 inteira
  assertEquals(linhaDoBanco(banco).cenas.c3.estado, 'pronta');
  await passoDaLinha(banco, job, f); // junção das três
  assertEquals((inputs[inputs.length - 1].videos as string[]).length, 3);
  assertEquals(linhaDoBanco(banco).juncao?.n, 2);
  await passoDaLinha(banco, job, f);
  assertEquals(linhaDoBanco(banco).final?.path, `director/${JOB}/linha/final-2.mp4`);
  assertEquals(linhaDoBanco(banco).final?.de, ['c1', 'c2', 'c3']);
  assertEquals(banco.row.status, 'done');
});

Deno.test('junção que falha: o vídeo fica pronto com o arquivo anterior e o erro em frase; não tenta sozinho de novo', async () => {
  const anterior = { path: caminhos(JOB, 'c1').pronta, de: ['c1'], em: 'e' };
  const { banco, job } = videoCom([pronta('c1'), pronta('c2')], { final: anterior });
  const { f, chamadas } = ferramentas({ consultar: () => Promise.reject(new Error('Replicate: predição p1 falhou: ffmpeg exit 1')) });
  await passoDaLinha(banco, job, f);
  await passoDaLinha(banco, job, f);
  const j = linhaDoBanco(banco).juncao!;
  assertEquals(j.erro, 'Não deu para juntar as cenas no arquivo do vídeo. As cenas estão guardadas: clique em "Juntar de novo".');
  assertEquals(j.pendente, null);
  assertEquals(linhaDoBanco(banco).final, anterior);
  assertEquals(banco.row.artifacts.final, undefined); // o artifacts.final de antes não muda
  assertEquals(banco.row.status, 'done');
  // "Juntar de novo" (linha_juntar) tira o erro e volta a videos: aí junta
  banco.row.status = 'videos';
  banco.row.artifacts.linha = { ...linhaDoBanco(banco), juncao: null };
  await passoDaLinha(banco, job, f);
  assertEquals(chamadas.filter((c) => c === 'criar bfirsh/concatenate-videos').length, 2);
  // a que falhou não chegou a gravar arquivo: o número volta a ser o seguinte ao do último final que deu certo
  assertEquals(linhaDoBanco(banco).juncao?.n, 1);
});

Deno.test('junção com 429 antes de enviar: espera com prazo e depois desiste com a frase', async () => {
  const { banco, job } = videoCom([pronta('c1'), pronta('c2')]);
  const { f, relogio } = ferramentas({
    criar: (e) => (e.model_id === CONCAT.model_id ? Promise.reject(new ReplicateError(429, 'transient', 'Limite.')) : Promise.resolve()),
  });
  await passoDaLinha(banco, job, f);
  assertEquals([linhaDoBanco(banco).juncao?.pendente, linhaDoBanco(banco).juncao?.erro], [null, null]);
  relogio.agora += 41 * 60_000;
  await passoDaLinha(banco, job, f);
  assertStringIncludes(linhaDoBanco(banco).juncao?.erro ?? '', 'Juntar de novo');
  assertEquals(banco.row.status, 'done');
});

// ── fatia 3: refazer cena pronta, ordem nova, inicio_de ─────────────────────

/** Cena pronta sendo refeita (tentativa 2), com a versão de agora em uso. */
const refazendo = (id: string, extra: Partial<PedidoDeCena> = {}): CenaDaLinha => ({
  ...cenaN(id, { pedido: 'A cena refeita, com outro movimento.', ...extra }),
  tentativa: 2,
  tentativas: 2,
  em_uso: (({ versoes: _v, em_uso: _e, ...v }) => v)(pronta(id)),
});

Deno.test('refazer cena pronta que dá certo: arquivos na pasta t2, a de antes vai para versoes e o vídeo junta de novo', async () => {
  const final = { path: `director/${JOB}/linha/final-1.mp4`, de: ['c1', 'c2'], em: 'e' };
  const { banco, job } = videoCom([pronta('c1'), refazendo('c2')], { final });
  const { f, chamadas } = ferramentas();
  const t2 = caminhos(JOB, 'c2', 2);
  for (let i = 0; i < 6; i++) await passoDaLinha(banco, job, f); // gerar … pronta do ffmpeg
  assert(chamadas.includes(`guardar ${t2.clipe} ← https://replicate.delivery/p1/saida.mp4`));
  assert(chamadas.includes(`guardar ${t2.pronta} ← https://replicate.delivery/x/final.mp4`));
  assertFalse(chamadas.some((c) => c.startsWith(`guardar ${caminhos(JOB, 'c2').pronta}`))); // a de antes não é sobrescrita
  assertEquals(linhaDoBanco(banco).final, final); // enquanto a nova não chega, o vídeo é o de antes
  await passoDaLinha(banco, job, f); // concluir
  const c2 = linhaDoBanco(banco).cenas.c2;
  assertEquals([c2.estado, c2.pronta, c2.em_uso], ['pronta', t2.pronta, null]);
  assertEquals(c2.versoes?.map((v) => v.pronta), [caminhos(JOB, 'c2').pronta]);
  assertEquals(linhaDoBanco(banco).final?.de, []); // o arquivo do vídeo ficou velho
  assertEquals(banco.row.status, 'videos');
  await passoDaLinha(banco, job, f); // junção com a cena nova
  assertEquals(linhaDoBanco(banco).juncao?.de, ['c1', 'c2']);
});

Deno.test('refazer cena pronta que falha: a cena volta a ser a de antes, pronta, com o aviso; a junção não roda', async () => {
  const final = { path: `director/${JOB}/linha/final-1.mp4`, de: ['c1', 'c2'], em: 'e' };
  const { banco, job } = videoCom([pronta('c1'), refazendo('c2')], { final });
  banco.row.status = 'videos';
  const { f, chamadas } = ferramentas({ consultar: () => Promise.reject(new Error('O modelo não conseguiu gerar esta cena.')) });
  await passoDaLinha(banco, job, f); // envia
  await passoDaLinha(banco, job, f); // falha
  const c2 = linhaDoBanco(banco).cenas.c2;
  assertEquals([c2.estado, c2.pronta, c2.em_uso], ['pronta', caminhos(JOB, 'c2').pronta, null]);
  assertEquals(c2.erro, 'A cena refeita não saiu: o modelo não conseguiu gerar esta cena.');
  assertEquals(c2.tentativas, 2); // a próxima tentativa vai para t3
  assertEquals(linhaDoBanco(banco).final, final);
  assertEquals(banco.row.status, 'done');
  assertFalse(chamadas.includes('modelo util_concat'));
});

Deno.test('uma cena só refeita: o arquivo do vídeo passa a ser a nova', async () => {
  const { banco, job } = videoCom([refazendo('c1')], { final: { path: caminhos(JOB, 'c1').pronta, de: ['c1'], em: 'e' } });
  const { f } = ferramentas();
  for (let i = 0; i < 7; i++) await passoDaLinha(banco, job, f);
  assertEquals(linhaDoBanco(banco).final?.path, caminhos(JOB, 'c1', 2).pronta);
  assertEquals(banco.row.artifacts.final, caminhos(JOB, 'c1', 2).pronta);
  assertEquals(banco.row.status, 'done');
});

// ── "Mudar um detalhe": a versão em uso editada pelo modelo de edição ────────

const EDICAO = 'kwaivgi/kling-v4.0';

/** Cena pronta com fala (narração e faixa já feitas), legenda ligada. */
const prontaComFala = (id: string): CenaDaLinha => ({
  ...pronta(id), fala: 'Adeus, almofadas.', narracao: caminhos(JOB, id).narracao, fala_s: 1.8,
});

/**
 * A tentativa 2 de "Mudar um detalhe", como o linha_corrigir grava: a de agora em uso, a
 * narração dela junto, sem clipe, fala no clipe nem arquivo pronto, e o pedido em `correcao`.
 */
const mudando = (id: string): CenaDaLinha => {
  const antes = prontaComFala(id);
  const {
    versoes: _v, em_uso: _e, clipe: _c, com_fala: _f, pronta: _p, pronta_em: _pe, ultimo_quadro: _q, envio: _env, ...base
  } = antes;
  return {
    ...base,
    estado: 'fila', erro: null, pendente: null, tentativa: 2, tentativas: 2, custo_usd: 0.47,
    em_uso: (({ versoes: _vv, em_uso: _ee, ...v }) => v)(antes),
    correcao: { texto: 'Deixe o gato mais realista, com pelo de verdade', model_id: EDICAO, nome: 'Kling 4.0', de: antes.clipe! },
  };
};

Deno.test('mudar um detalhe que dá certo: o clipe cru vai ao modelo de edição, a narração de antes volta, o vídeo junta de novo', async () => {
  const final = { path: `director/${JOB}/linha/final-1.mp4`, de: ['c1', 'c2'], em: 'e' };
  const { banco, job } = videoCom([pronta('c1'), mudando('c2')], { final });
  const { f, chamadas, inputs, correcoes } = ferramentas();
  const t1 = caminhos(JOB, 'c2');
  const t2 = caminhos(JOB, 'c2', 2);

  // corrigir: o clipe cru da versão em uso (sem fala e sem legenda), o texto e o modelo da pessoa
  await passoDaLinha(banco, job, f);
  assertEquals(correcoes, [{ clipPath: t1.clipe, dur_s: 5, texto: 'Deixe o gato mais realista, com pelo de verdade', resolucao: '720p', model_id: EDICAO }]);
  assertEquals(chamadas.slice(0, 3), ['teto', `corrigir ${EDICAO} ${t1.clipe}`, 'somar 0.47']);
  let c2 = linhaDoBanco(banco).cenas.c2;
  assertEquals([c2.estado, c2.pendente?.passo, c2.pendente?.id], ['gerando', 'corrigir', 'e1']);
  assertEquals((c2.pendente as { rp_id?: string }).rp_id, 'e1'); // cancelar no provedor acha
  assertEquals(c2.custo_usd, 0.47);
  assertEquals(c2.envio?.prompt, 'Make the cat look more realistic.');

  // o clipe corrigido vai para a pasta da tentativa nova
  await passoDaLinha(banco, job, f);
  assert(chamadas.includes('consultar e1'));
  assert(chamadas.includes(`guardar ${t2.clipe} ← https://replicate.delivery/e1/saida.mp4`));
  c2 = linhaDoBanco(banco).cenas.c2;
  assertEquals([c2.estado, c2.clipe, c2.pendente], ['finalizando', t2.clipe, null]);

  // a fala de antes por cima do clipe corrigido: nada de TTS novo
  await passoDaLinha(banco, job, f);
  const faixa = t2.narracao.replace('narracao.mp3', 'faixa-da-cena.mp3');
  assert(chamadas.includes(`merge ${t2.clipe} ${faixa} true 5`));
  for (let i = 0; i < 3; i++) await passoDaLinha(banco, job, f); // fala no clipe, legenda, pronta
  assertEquals(ultimoInput(inputs).file1, `https://assinado/${t2.comFala}`);
  assertFalse(chamadas.some((c) => c.startsWith('falar')));
  assertFalse(chamadas.some((c) => c.startsWith(`criar ${KLING.model_id}`))); // não gerou a cena de novo
  assertEquals(linhaDoBanco(banco).final, final); // enquanto a nova não chega, o vídeo é o de antes

  await passoDaLinha(banco, job, f); // concluir
  c2 = linhaDoBanco(banco).cenas.c2;
  assertEquals([c2.estado, c2.pronta, c2.em_uso], ['pronta', t2.pronta, null]);
  assertEquals(c2.correcao?.nome, 'Kling 4.0'); // a versão diz como foi feita
  assertEquals(c2.versoes?.map((v) => v.pronta), [t1.pronta]);
  assertEquals(linhaDoBanco(banco).final?.de, []); // o arquivo do vídeo ficou velho
  await passoDaLinha(banco, job, f); // junção com a cena mudada
  assertEquals(linhaDoBanco(banco).juncao?.de, ['c1', 'c2']);
});

Deno.test('mudança que falha no modelo: a cena volta à versão de antes, pronta, com "A mudança não saiu"', async () => {
  const final = { path: `director/${JOB}/linha/final-1.mp4`, de: ['c1', 'c2'], em: 'e' };
  const { banco, job } = videoCom([pronta('c1'), mudando('c2')], { final });
  const { f } = ferramentas({ consultar: () => Promise.reject(new Error('O modelo não conseguiu gerar esta cena.')) });
  await passoDaLinha(banco, job, f); // envia
  await passoDaLinha(banco, job, f); // falha
  const c2 = linhaDoBanco(banco).cenas.c2;
  assertEquals([c2.estado, c2.pronta, c2.em_uso, c2.correcao], ['pronta', caminhos(JOB, 'c2').pronta, null, undefined]);
  assertEquals(c2.erro, 'A mudança não saiu: o modelo não conseguiu gerar esta cena.');
  assertEquals(c2.tentativas, 2); // a próxima tentativa vai para t3
  assertEquals(linhaDoBanco(banco).final, final);
  assertEquals(banco.row.status, 'done');
});

Deno.test('mudança que o envio recusa antes de gastar: volta com a frase, sem texto cru', async () => {
  const casos: [Error, string][] = [
    [
      new Error('Esta cena tem 20 MB e o Runway Aleph 2 aceita até 16 MB. Use "refaz a cena" em vez de corrigir.'),
      'A mudança não saiu: esta cena tem 20 MB e o Runway Aleph 2 aceita até 16 MB. Escolha outro modelo ou use "Gerar de novo".',
    ],
    [new Error('O clipe da cena não foi encontrado (Object not found).'), 'A mudança não saiu: o clipe desta cena não foi encontrado. Use "Gerar de novo".'],
    [
      new Error('Este modelo saiu do Replicate: o fornecedor parou de oferecer. Escolha outro modelo e crie o vídeo de novo.'),
      'A mudança não saiu: este modelo saiu do Replicate: o fornecedor parou de oferecer. Escolha outro modelo ou use “Gerar de novo”.',
    ],
  ];
  for (const [erro, frase] of casos) {
    const { banco, job } = videoCom([mudando('c1')]);
    const { f, chamadas } = ferramentas({ corrigir: () => Promise.reject(erro) });
    await passoDaLinha(banco, job, f);
    assertEquals([banco.cena.estado, banco.cena.erro], ['pronta', frase]);
    assertFalse(chamadas.some((c) => c.startsWith('somar')));
  }
});

Deno.test('Replicate ocupado ao enviar a mudança: espera; passado o prazo, volta à versão de antes', async () => {
  const { banco, job } = videoCom([mudando('c1')]);
  const ocupado = new Error('Replicate: Limite de requisições.', { cause: new ReplicateError(429, 'transient', 'Limite de requisições.') });
  const { f, relogio } = ferramentas({ corrigir: () => Promise.reject(ocupado) });
  await passoDaLinha(banco, job, f);
  assertEquals([banco.cena.estado, banco.cena.pendente?.passo, banco.cena.pendente?.id], ['fila', 'corrigir', '']);
  relogio.agora += 41 * 60_000;
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'pronta');
  assertStringIncludes(banco.cena.erro ?? '', 'A mudança não saiu: o Replicate não aceitou a mudança agora');
});

Deno.test('modelo de edição que saiu do Replicate na consulta: aposenta o de edição, não o da cena', async () => {
  const { banco, job } = videoCom([mudando('c1')]);
  const saiu = new ReplicateError(422, 'input', 'Este modelo saiu do Replicate: o fornecedor parou de oferecer. Escolha outro modelo e crie o vídeo de novo.');
  const { f, chamadas } = ferramentas({ consultar: () => Promise.reject(saiu) });
  const edicaoDeOutro = { ...mudando('c1'), correcao: { ...mudando('c1').correcao!, model_id: 'runwayml/aleph-2' } };
  banco.row.artifacts.linha = comCena(novaLinha(), edicaoDeOutro);
  await passoDaLinha(banco, job, f);
  await passoDaLinha(banco, job, f);
  assert(chamadas.includes('aposentar runwayml/aleph-2'));
  assertFalse(chamadas.includes(`aposentar ${KLING.model_id}`));
  assertEquals(banco.cena.estado, 'pronta');
});

Deno.test('mudança cancelada no meio do envio: o passo não grava por cima e cancela a predição criada', async () => {
  const { banco, job } = videoCom([mudando('c1')]);
  const { f, chamadas } = ferramentas();
  // o linha_cancelar chega entre a leitura e a gravação: a cena volta à versão em uso
  banco.noMeio = (row) => {
    const l = row.artifacts.linha as LinhaDoTempo;
    const c = l.cenas.c1;
    row.artifacts.linha = comCena(l, { ...c.em_uso!, versoes: c.versoes, em_uso: null, pendente: null });
  };
  await passoDaLinha(banco, job, f);
  assert(chamadas.includes('cancelar e1'));
  assertEquals([banco.cena.estado, banco.cena.pendente, banco.cena.correcao], ['pronta', null, undefined]);
});

Deno.test('fraseDaCorrecao e mudancaNaoSaiu: frases de tela, nunca o motivo cru', () => {
  assertEquals(fraseDaCorrecao(new Error('A cena tem 14 s; o Wan 2.7 Edit aceita até 10 s.')), 'A cena tem 14 s; o Wan 2.7 Edit aceita até 10 s. Escolha outro modelo.');
  assertEquals(
    fraseDaCorrecao(new Error('O modelo x/y não está ativo no catálogo de edição.')),
    'O modelo de edição escolhido não está mais disponível. Escolha outro.',
  );
  assertEquals(fraseDaCorrecao(new ReplicateError(422, 'moderation', 'barrou')), null); // vale fraseDaCena
  assertEquals(fraseDaCorrecao(new Error('qualquer outra coisa')), null);
  assertEquals(mudancaNaoSaiu('Runway: falhou.'), 'A mudança não saiu: Runway: falhou.');
  assertEquals(mudancaNaoSaiu('O modelo recusou.'), 'A mudança não saiu: o modelo recusou.');
});

Deno.test('ordem nova com o vídeo pronto: o motor junta na ordem nova', async () => {
  const { banco, job } = videoCom([pronta('c2'), pronta('c1')], {
    final: { path: `director/${JOB}/linha/final-1.mp4`, de: ['c1', 'c2'], em: 'e' },
  });
  const { f, inputs } = ferramentas();
  await passoDaLinha(banco, job, f);
  assertEquals(inputs[0].videos, [`https://assinado/${caminhos(JOB, 'c2').pronta}`, `https://assinado/${caminhos(JOB, 'c1').pronta}`]);
  assertEquals(linhaDoBanco(banco).juncao?.n, 2);
});

Deno.test('versões do vídeo: as cenas voltaram às de um arquivo guardado (Desfazer depois da junção): o motor volta a ele sem juntar', async () => {
  const f1 = `director/${JOB}/linha/final-1.mp4`;
  const f2 = `director/${JOB}/linha/final-2.mp4`;
  const { banco, job } = videoCom([pronta('c1'), pronta('c2')], {
    final: { path: f2, de: ['c2', 'c1'], em: 'e' },
    montagens: [
      { path: f1, de: ['c1', 'c2'], prontas: [caminhos(JOB, 'c1').pronta, caminhos(JOB, 'c2').pronta], em: 'e' },
      { path: f2, de: ['c2', 'c1'], prontas: [caminhos(JOB, 'c2').pronta, caminhos(JOB, 'c1').pronta], em: 'e' },
    ],
    ultimo_final: 2,
  });
  const { f, inputs } = ferramentas();
  await passoDaLinha(banco, job, f);
  assertEquals(inputs.length, 0); // nada foi ao provedor
  assertEquals([linhaDoBanco(banco).final?.path, linhaDoBanco(banco).final?.de], [f1, ['c1', 'c2']]);
  assertEquals([banco.row.artifacts.final, banco.row.status], [f1, 'done']);
  // e a próxima junção não usa um número que já existe
  assertEquals(linhaDoBanco(banco).ultimo_final, 2);
});

Deno.test('começo do fim da anterior grava inicio_de (o id da cena de onde saiu o quadro)', async () => {
  const { banco, job } = videoCom([pronta('c1'), cenaN('c2', { inicio: 'anterior' })]);
  const { f } = ferramentas();
  await passoDaLinha(banco, job, f);
  assertEquals(linhaDoBanco(banco).cenas.c2.inicio_de, 'c1');
  assertEquals(linhaDoBanco(banco).cenas.c2.inicio_path, caminhos(JOB, 'c1').ultimoQuadro);
});

// ── fatia 2b: o vídeo original preparado como cena 1 ─────────────────────────

const ORIGEM = 'director/22222222-3333-4444-5555-666666666666/final.mp4';
const original = (seg = 10.2): CenaDaLinha => ({
  ...cenaN('c1', { pedido: 'Bike elétrica no centro', seg }),
  seg, tipo: 'original', bloqueada: true, estado: 'finalizando', custo_usd: 0,
  modelo: { id: 'original', provedor: 'replicate' },
  pendente: { passo: 'adotar', id: '', desde: new Date(INICIO).toISOString() },
});

/** MP4 mínimo com moov/mvhd (versão 0): `duracao` em unidades de `escala`. */
function mp4(escala: number, duracao: number): Uint8Array {
  const mvhd = new Uint8Array(8 + 100);
  const dv = new DataView(mvhd.buffer);
  dv.setUint32(0, mvhd.length); mvhd.set([0x6d, 0x76, 0x68, 0x64], 4); // 'mvhd'
  dv.setUint32(8 + 12, escala); dv.setUint32(8 + 16, duracao);
  const ftyp = new Uint8Array(16);
  new DataView(ftyp.buffer).setUint32(0, 16); ftyp.set([0x66, 0x74, 0x79, 0x70], 4);
  const moov = new Uint8Array(8 + mvhd.length);
  new DataView(moov.buffer).setUint32(0, moov.length); moov.set([0x6d, 0x6f, 0x6f, 0x76], 4); moov.set(mvhd, 8);
  const out = new Uint8Array(ftyp.length + moov.length);
  out.set(ftyp, 0); out.set(moov, ftyp.length);
  return out;
}

Deno.test('duracaoDoMp4: lê o mvhd; sem moov, null', () => {
  assertEquals(duracaoDoMp4(mp4(1000, 12500)), 12.5);
  assertEquals(duracaoDoMp4(mp4(90000, 900000)), 10);
  assertEquals(duracaoDoMp4(new Uint8Array(20)), null);
});

Deno.test('adotar: o original passa pelo passo final no tamanho do vídeo, sem legenda; vira a cena 1 pronta e o arquivo do vídeo', async () => {
  const { banco, job } = videoCom([original()]);
  banco.row.config = { ...banco.row.config, origem: { job_id: 'x', path: ORIGEM, codigo: 'V-2222' } };
  job.config = banco.row.config;
  const { f, chamadas, inputs } = ferramentas();
  await passoDaLinha(banco, job, f);
  const cog = inputs[0];
  assertEquals(cog.file1, `https://assinado/${ORIGEM}`);
  assertFalse('file2' in cog); // a legenda do original já está queimada
  assertStringIncludes(String(cog.command), 'scale=720:1280');
  assertEquals(linhaDoBanco(banco).cenas.c1.pendente?.passo, 'adotar');
  assertFalse(chamadas.some((c) => c.startsWith('falar') || c === `criar ${KLING.model_id}` || c.startsWith('merge')));
  await passoDaLinha(banco, job, f); // pronto no provedor: guarda a cena e o último quadro
  const c = caminhos(JOB, 'c1');
  assertEquals([linhaDoBanco(banco).cenas.c1.pronta, linhaDoBanco(banco).cenas.c1.ultimo_quadro], [c.pronta, c.ultimoQuadro]);
  await passoDaLinha(banco, job, f); // concluir
  assertEquals(linhaDoBanco(banco).cenas.c1.estado, 'pronta');
  assertEquals(banco.row.artifacts.final, c.pronta);
  assertEquals(banco.row.status, 'done');
});

Deno.test('adotar que falha: a cena falha com frase e o vídeo novo fica failed ("Tentar de novo")', async () => {
  const { banco, job } = videoCom([original()]);
  banco.row.config = { ...banco.row.config, origem: { job_id: 'x', path: ORIGEM, codigo: 'V-2222' } };
  job.config = banco.row.config;
  const { f } = ferramentas({ ler: () => Promise.resolve({ status: 'failed', output: null, error: 'Invalid data found' }) });
  await passoDaLinha(banco, job, f);
  await passoDaLinha(banco, job, f);
  assertEquals(linhaDoBanco(banco).cenas.c1.estado, 'falhou');
  assertEquals(linhaDoBanco(banco).cenas.c1.erro, 'Não deu para preparar o vídeo original. Clique em "Tentar de novo".');
  assertEquals(banco.row.status, 'failed');
});

// ── fatia 3b: vídeo horizontal ──────────────────────────────────────────────

Deno.test('cena horizontal: formato no envio, prompt da ficha no horizontal, legenda na tela 1920×1080 e passo final em 1280×720', async () => {
  const { banco, job } = video(pedido({ fala: 'Oi, tudo bem?', seg: 5 }), { formato: '16:9' });
  const { f, chamadas, inputs } = ferramentas();
  const telas: unknown[] = [];
  const montar = f.montarAss;
  f.montarAss = (p, e, tela) => { telas.push(tela); return montar(p, e, tela); };
  for (let i = 0; i < 7; i++) await passoDaLinha(banco, job, f);
  const envio = inputs[0];
  assertEquals(envio.aspect_ratio, '16:9'); // só do texto: o formato vai ao modelo
  // a linha de plano único do Kling 4.0 não escreve a proporção (vai como parâmetro): nada de "vertical"
  assertFalse(/\bvertical\b/i.test(String(envio.prompt)));
  assertFalse(String(envio.prompt).includes('vertical shot'));
  // com imagem, a âncora do Kling 4.0 diz a composição, no formato do vídeo
  const comImagem = envioDaCena(pedido({ fala: 'Oi, tudo bem?' }), KLING, 5, true, '16:9').prompt;
  assertStringIncludes(comImagem, 'horizontal composition');
  assertFalse(/\bvertical\b/i.test(comImagem));
  assertEquals(telas, [{ w: 1920, h: 1080 }]);
  assertStringIncludes(String(inputs[inputs.length - 1].command), 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720');
  assert(chamadas.includes(`gravar ${C.legenda}`));
});

// ── app fechado: o motor para (o app é o relógio); a pausa não mata trabalho pago ──

Deno.test('app fechado 50 min e o clipe terminou no meio: o primeiro tick consulta e guarda, sem prazo nem cancelamento', async () => {
  const { banco, job } = video();
  const { f, chamadas, relogio } = ferramentas();
  await passoDaLinha(banco, job, f); // envia (p1)
  relogio.agora += 50 * 60_000; // app fechado: nenhum tick
  banco.row.artifacts.retomado_em = new Date(relogio.agora).toISOString(); // o advanceOne grava ao voltar
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.clipe, C.clipe);
  assertFalse(chamadas.includes('cancelar p1'));
});

Deno.test('app fechado 50 min com o clipe ainda rodando: o prazo conta de quando o motor voltou', async () => {
  const { banco, job } = video();
  const { f, chamadas, relogio } = ferramentas({ consultar: () => Promise.resolve(null) });
  await passoDaLinha(banco, job, f); // envia
  relogio.agora += 50 * 60_000;
  banco.row.artifacts.retomado_em = new Date(relogio.agora).toISOString();
  await passoDaLinha(banco, job, f); // 50 min de relógio, mas 0 de motor acordado: espera
  assertEquals(banco.cena.estado, 'gerando');
  assertFalse(chamadas.includes('cancelar p1'));
  relogio.agora += 41 * 60_000; // 41 min de motor acordado depois da volta
  await passoDaLinha(banco, job, f);
  assert(chamadas.includes('cancelar p1'));
  assertEquals(banco.cena.estado, 'falhou');
});

Deno.test('arquivo pronto que expirou no provedor enquanto o app estava fechado: a cena falha com a causa, sem tentar de novo', async () => {
  const { banco, job } = video();
  const { f, chamadas } = ferramentas();
  const expirou = new Error('Replicate: O arquivo gerado expirou no Replicate antes de ser salvo.', {
    cause: new ReplicateError(410, 'input', 'O arquivo gerado expirou no Replicate antes de ser salvo (a URL vale ~1h).'),
  });
  await passoDaLinha(banco, job, f); // envia
  f.guardarDoProvedor = (url, p) => { chamadas.push(`guardar ${p} ← ${url}`); return Promise.reject(expirou); };
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'falhou');
  assertEquals(banco.cena.erro, FRASE_CLIPE_EXPIROU);
  assertEquals(chamadas.filter((c) => c.startsWith('guardar')).length, 1);
  await passoDaLinha(banco, job, f); // parado: nada mais
  assertEquals(chamadas.filter((c) => c.startsWith('guardar')).length, 1);
});

Deno.test('junção que expirou no provedor com o app fechado: o erro diz a causa e espera o "Juntar de novo"', async () => {
  const { banco, job } = videoCom([pronta('c1'), pronta('c2')]);
  const { f } = ferramentas();
  await passoDaLinha(banco, job, f); // junção enviada
  f.guardarDoProvedor = () => Promise.reject(new ReplicateError(404, 'input', 'O arquivo gerado expirou.'));
  await passoDaLinha(banco, job, f);
  assertStringIncludes(linhaDoBanco(banco).juncao?.erro ?? '', 'enquanto o app estava fechado');
  assertEquals(banco.row.status, 'done');
});

// ── revisão das fatias: saída que sumiu, anterior refeita, junção relida ────

const semArquivo = (id: string) => new Error(`Replicate: predição ${id} terminou sem arquivo de vídeo.`);

Deno.test('clipe que terminou bem e sem arquivo (passou de ~1 h): a cena falha com a frase de expirado', async () => {
  const { banco, job } = video();
  const { f } = ferramentas({ consultar: (id) => Promise.reject(semArquivo(id)) });
  await passoDaLinha(banco, job, f);
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.erro, FRASE_CLIPE_EXPIROU);
});

Deno.test('acabamento que terminou sem arquivo: reenvia COM a legenda uma vez; sem arquivo de novo, a cena falha guardando o clipe', async () => {
  const { banco, job } = video(pedido({ fala: 'Oi, tudo bem?' }));
  const { f, inputs } = ferramentas({ ler: () => Promise.resolve({ status: 'succeeded', output: { files: [] }, error: null }) });
  for (let i = 0; i < 7; i++) await passoDaLinha(banco, job, f);
  const reenvio = inputs[inputs.length - 1];
  assertEquals(reenvio.file2, `https://assinado/${C.legenda}`); // com a legenda, não o caminho sem ela
  assertEquals((banco.cena.pendente as { reenviado?: boolean }).reenviado, true);
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'falhou');
  assertStringIncludes(banco.cena.erro ?? '', 'enquanto o app estava fechado');
  assertEquals(banco.cena.com_fala, C.comFala);
  assertEquals(inputs.filter((i) => 'command' in i).length, 2); // sem laço
});

Deno.test('junção, quadro e original que terminaram sem arquivo: frases de expirado', async () => {
  {
    const { banco, job } = videoCom([pronta('c1'), pronta('c2')]);
    const { f } = ferramentas({ consultar: (id) => Promise.reject(semArquivo(id)) });
    await passoDaLinha(banco, job, f);
    await passoDaLinha(banco, job, f);
    assertStringIncludes(linhaDoBanco(banco).juncao?.erro ?? '', 'enquanto o app estava fechado');
  }
  {
    const { banco, job } = videoCom([pronta('c1', false), cenaN('c2', { inicio: 'anterior' })]);
    const { f } = ferramentas({ ler: () => Promise.resolve({ status: 'succeeded', output: { files: [] }, error: null }) });
    await passoDaLinha(banco, job, f);
    await passoDaLinha(banco, job, f);
    assertStringIncludes(linhaDoBanco(banco).cenas.c2.erro ?? '', 'O último quadro da cena 1 ficou pronto enquanto o app estava fechado');
  }
  {
    const { banco, job } = videoCom([original()]);
    banco.row.config = { ...banco.row.config, origem: { job_id: 'x', path: ORIGEM, codigo: 'V-2222' } };
    job.config = banco.row.config;
    const { f } = ferramentas({ ler: () => Promise.resolve({ status: 'succeeded', output: [], error: null }) });
    await passoDaLinha(banco, job, f);
    await passoDaLinha(banco, job, f);
    assertStringIncludes(linhaDoBanco(banco).cenas.c1.erro ?? '', 'O vídeo original ficou pronto enquanto o app estava fechado');
  }
});

Deno.test('a anterior sendo refeita: a cena seguinte usa a versão em uso (pronta, com o quadro dela) e não falha', async () => {
  const c1 = refazendo('c1'); // em fila, com a versão em uso pronta
  const c2 = cenaN('c2', { inicio: 'anterior' }, { estado: 'gerando', pendente: { passo: 'clipe', id: '', desde: new Date(INICIO).toISOString() } });
  const { banco, job } = videoCom([c1, c2]);
  const { f, inputs } = ferramentas();
  await passoDaLinha(banco, job, f); // a c2 já saiu da fila: é a da vez
  assertEquals(linhaDoBanco(banco).cenas.c2.estado, 'gerando');
  assertEquals(inputs[0].start_image, `https://assinado/${caminhos(JOB, 'c1').ultimoQuadro}`);
  // sem o quadro na versão em uso: o passo quadro grava nela, não na tentativa nova
  const semQuadro = { ...refazendo('c1'), em_uso: { ...refazendo('c1').em_uso!, ultimo_quadro: undefined } };
  const v2 = videoCom([semQuadro, { ...c2 }]);
  const f2 = ferramentas({ ler: (id) => Promise.resolve({ status: 'succeeded', output: [`https://r/${id}/fim.png`], error: null }) });
  await passoDaLinha(v2.banco, v2.job, f2.f);
  await passoDaLinha(v2.banco, v2.job, f2.f);
  const c1depois = linhaDoBanco(v2.banco).cenas.c1;
  assertEquals(c1depois.em_uso?.ultimo_quadro, caminhos(JOB, 'c1').ultimoQuadro);
  assertEquals(c1depois.ultimo_quadro, undefined);
});

Deno.test('versão trocada durante o download da junção: o arquivo novo não fica em dia e o motor junta de novo', async () => {
  const { banco, job } = videoCom([pronta('c1'), pronta('c2')]);
  const { f } = ferramentas();
  await passoDaLinha(banco, job, f); // junção de c1+c2 enviada
  banco.noMeio = (row) => {
    const l = row.artifacts.linha as LinhaDoTempo;
    row.artifacts.linha = { ...l, juncao: { ...l.juncao!, de: [] } }; // o que linha_versao (conteudoMudou) faz
  };
  await passoDaLinha(banco, job, f);
  // a primeira gravação perde a corrida; a segunda relê a junção marcada como velha
  assertEquals(linhaDoBanco(banco).final?.de, []);
  assertEquals(banco.row.status, 'videos');
});

Deno.test('narração reaproveitada maior que a cena: a cena falha com a frase antes de gastar com o clipe', async () => {
  const { banco, job } = videoCom([
    cenaN('c1', { fala: 'Oi, tudo bem?', seg: 5 }, { narracao: caminhos(JOB, 'c1').narracao, fala_s: 5.6 }),
  ]);
  const { f, chamadas } = ferramentas();
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'falhou');
  assertEquals(banco.cena.erro, 'A fala tem 5,6 s e a cena tem 5 s. Aumente a duração ou encurte a fala.');
  assertEquals(chamadas, []); // nem o teto, nem o modelo, nem a voz
  assertEquals(banco.row.status, 'failed');
});

/** O que o linha_apagar grava (planoDoApagar): a cena sai da ordem e vai para as apagadas. */
const apagar = (row: Linha, id: string) => {
  const l = row.artifacts.linha as LinhaDoTempo;
  row.artifacts.linha = { ...l, ordem: l.ordem.filter((x) => x !== id), apagadas: [...(l.apagadas ?? []), id] };
};

Deno.test('cena apagada durante a junção, sobra uma: o vídeo é a que ficou, não o arquivo com a apagada', async () => {
  const { banco, job } = videoCom([pronta('c1'), pronta('c2')]);
  const { f } = ferramentas();
  await passoDaLinha(banco, job, f); // junção de c1+c2 enviada
  apagar(banco.row, 'c2');
  await passoDaLinha(banco, job, f); // a junção termina
  const l = linhaDoBanco(banco);
  assertEquals(l.final?.path, caminhos(JOB, 'c1').pronta);
  assertEquals(l.final?.de, ['c1']);
  assertEquals(banco.row.artifacts.final, caminhos(JOB, 'c1').pronta);
  assertEquals(l.juncao, null);
  assertEquals(l.ultimo_final, 1); // final-1 existe: a próxima junção não grava por cima
  assertEquals(banco.row.status, 'done');
});

Deno.test('cena apagada durante a junção, sobram duas: o arquivo velho não vira o vídeo e o motor junta as de agora', async () => {
  const { banco, job } = videoCom([pronta('c1'), pronta('c2'), pronta('c3')]);
  const { f, inputs } = ferramentas();
  await passoDaLinha(banco, job, f); // junção de c1+c2+c3 enviada
  apagar(banco.row, 'c3');
  await passoDaLinha(banco, job, f);
  assertEquals(linhaDoBanco(banco).final, undefined);
  assertEquals(banco.row.artifacts.final, undefined);
  assertEquals(banco.row.status, 'videos');
  await passoDaLinha(banco, job, f); // junção de c1+c2
  assertEquals((ultimoInput(inputs).videos as string[]).length, 2);
  assertEquals(linhaDoBanco(banco).juncao?.n, 2);
  await passoDaLinha(banco, job, f);
  assertEquals(linhaDoBanco(banco).final?.path, `director/${JOB}/linha/final-2.mp4`);
  assertEquals(linhaDoBanco(banco).final?.de, ['c1', 'c2']);
  assertEquals(banco.row.status, 'done');
});

Deno.test('todas as cenas apagadas durante a junção: o vídeo fica sem arquivo', async () => {
  const anterior = { path: caminhos(JOB, 'c1').pronta, de: ['c1'], em: 'e' };
  const { banco, job } = videoCom([pronta('c1'), pronta('c2')], { final: anterior });
  banco.row.artifacts.final = anterior.path;
  const { f } = ferramentas();
  await passoDaLinha(banco, job, f);
  apagar(banco.row, 'c1');
  apagar(banco.row, 'c2');
  await passoDaLinha(banco, job, f);
  assertEquals(linhaDoBanco(banco).final, null);
  assertFalse('final' in banco.row.artifacts);
  assertEquals(linhaDoBanco(banco).juncao, null);
  assertEquals(banco.row.status, 'canceled'); // parou (fechoDaLinha), sem nada a juntar
});

Deno.test('junção marcada velha (de = []) e uma pronta só: o vídeo é a pronta, não o arquivo velho', async () => {
  const { banco, job } = videoCom([pronta('c1'), pronta('c2')]);
  const { f } = ferramentas();
  await passoDaLinha(banco, job, f);
  const l = linhaDoBanco(banco);
  banco.row.artifacts.linha = { ...l, juncao: { ...l.juncao!, de: [] } };
  apagar(banco.row, 'c1');
  await passoDaLinha(banco, job, f);
  assertEquals(linhaDoBanco(banco).final?.path, caminhos(JOB, 'c2').pronta);
  assertEquals(banco.row.status, 'done');
});

// ── revisão: legenda que não derruba, prazos, predição órfã, updated_at ─────

Deno.test('preparo da legenda que falha (gravar o ASS): a cena paga fica pronta, sem legenda e com o aviso', async () => {
  const { banco, job } = video(pedido({ fala: 'Oi, tudo bem?' }));
  const { f, inputs } = ferramentas();
  const gravar = f.gravarArquivo;
  f.gravarArquivo = (p, b, t) => (p.endsWith('.ass') ? Promise.reject(new Error('upload legenda.ass: bucket cheio')) : gravar(p, b, t));
  for (let i = 0; i < 8; i++) await passoDaLinha(banco, job, f);
  assertFalse('file2' in inputs[inputs.length - 1]); // o volume e o quadro ainda saem, sem ASS
  assertEquals(banco.cena.estado, 'pronta');
  assertEquals(banco.cena.pronta, C.pronta);
  assertEquals(banco.cena.erro, 'A cena saiu sem a legenda: não deu para preparar a legenda. Ela está pronta para usar assim.');
  assertEquals(banco.row.status, 'done');
});

Deno.test('fonte que falha no envio da legenda: vai sem legenda, no tamanho do vídeo, e a cena fica pronta com o aviso', async () => {
  const { banco, job } = video(pedido({ fala: 'Oi, tudo bem?' }));
  const { f, chamadas, inputs } = ferramentas();
  f.assinarFonte = () => Promise.reject(new Error('fonte Montserrat-ExtraBold.ttf: hash diferente do esperado'));
  for (let i = 0; i < 8; i++) await passoDaLinha(banco, job, f);
  assertEquals(chamadas.filter((c) => c === `criar ${COG.model_id}`).length, 1);
  assertFalse('file2' in inputs[inputs.length - 1]);
  assertEquals(banco.cena.estado, 'pronta');
  assertEquals(banco.cena.pronta, C.pronta);
  assertEquals(banco.cena.erro, 'A cena saiu sem a legenda: não deu para preparar a legenda. Ela está pronta para usar assim.');
});

Deno.test('merge com 429 que não passa: espera com prazo do começo do passo, depois a cena falha', async () => {
  const { banco, job } = video();
  const { f, relogio } = ferramentas({ merge: () => Promise.reject(new Error('Replicate: limite', { cause: new ReplicateError(429, 'transient', 'Limite de requisições.') })) });
  for (let i = 0; i < 3; i++) await passoDaLinha(banco, job, f); // envia, guarda o clipe, merge 429
  assertEquals([banco.cena.estado, banco.cena.pendente?.passo, banco.cena.pendente?.id], ['finalizando', 'fala', '']);
  relogio.agora += 20 * 60_000;
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'finalizando'); // ainda no prazo
  relogio.agora += 21 * 60_000;
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'falhou');
  assertEquals(banco.cena.erro, 'Não deu para juntar a fala ao clipe. Tente refazer a cena.');
});

Deno.test('legenda com 5xx que não passa: a transcrição paga roda uma vez; no prazo, tenta sem legenda e depois falha', async () => {
  const { banco, job } = video(pedido({ fala: 'Oi, tudo bem?' }));
  const { f, chamadas, relogio } = ferramentas({
    criar: (entry) =>
      entry.model_id === COG.model_id
        ? Promise.reject(new ReplicateError(503, 'transient', 'Replicate instável no momento.'))
        : Promise.resolve(),
  });
  for (let i = 0; i < 6; i++) await passoDaLinha(banco, job, f); // até o envio da legenda (503)
  assertEquals((banco.cena.pendente as { fase?: string }).fase, 'ass');
  await passoDaLinha(banco, job, f);
  await passoDaLinha(banco, job, f);
  assertEquals(chamadas.filter((c) => c === 'transcrever').length, 1); // o Scribe não é chamado de novo
  assertEquals(banco.cena.estado, 'finalizando');
  relogio.agora += 16 * 60_000;
  await passoDaLinha(banco, job, f); // passou do prazo com legenda: tenta sem ela (marca nova)
  assertEquals(banco.cena.estado, 'finalizando');
  assertEquals((banco.cena.pendente as { ass?: string }).ass, undefined);
  relogio.agora += 16 * 60_000;
  await passoDaLinha(banco, job, f); // sem legenda também não saiu: a cena falha, o clipe pago fica
  assertEquals(banco.cena.estado, 'falhou');
  assertEquals(banco.cena.erro, 'A cena foi gerada, mas o acabamento falhou. Tente de novo: o clipe já pago é reaproveitado.');
  assertEquals(banco.cena.com_fala, C.comFala);
});

Deno.test('custo que não grava depois de criar o clipe: a predição recém-criada é cancelada (nada fica órfão)', async () => {
  const { banco, job } = video();
  const { f, chamadas } = ferramentas({ custo: () => Promise.reject(new Error('update director_jobs: connection reset')) });
  await passoDaLinha(banco, job, f);
  assert(chamadas.includes('cancelar p1'));
  assertEquals(banco.cena.estado, 'falhou');
  assertEquals(banco.cena.erro, 'Não deu para gerar esta cena no modelo. Tente refazer a cena; se repetir, escolha outro modelo.');
});

Deno.test('cena que não grava depois de criar o clipe (erro do banco): a predição é cancelada antes do erro seguir', async () => {
  const { banco, job } = video();
  const { f, chamadas } = ferramentas();
  banco.erroNaGravacao = 'permission denied for table director_jobs';
  await passoDaLinha(banco, job, f);
  assert(chamadas.includes('cancelar p1'));
  assertEquals(banco.cena.pendente ?? null, null);
  assertEquals(banco.cena.estado, 'falhou');
});

Deno.test('sem o gatilho de updated_at (remix): o motor grava updated_at e a guarda ainda pega a escrita do meio', async () => {
  const { banco, job } = video();
  banco.gatilho = false;
  const { f } = ferramentas();
  const antes = banco.row.updated_at;
  await passoDaLinha(banco, job, f);
  assert(banco.row.updated_at !== antes); // o próprio motor andou o carimbo
  // um cancelamento no meio, gravado com o carimbo dele: o passo relê e não sobrescreve
  banco.noMeio = (row) => {
    (row.artifacts.linha as LinhaDoTempo).cenas.c1.estado = 'cancelada';
  };
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'cancelada');
  assertEquals(banco.cena.clipe, undefined);
});

Deno.test('carimbo de retomada da linha: relê e grava com guarda, sem desfazer o cancelamento do meio', async () => {
  const { banco } = video();
  banco.gatilho = false;
  banco.noMeio = (row) => {
    (row.artifacts.linha as LinhaDoTempo).cenas.c1.estado = 'cancelada';
  };
  assert(await carimbarRetomada(banco, JOB, '2026-11-16T12:10:00.000Z'));
  assertEquals(banco.row.artifacts.retomado_em, '2026-11-16T12:10:00.000Z');
  assertEquals(banco.cena.estado, 'cancelada');
  assertEquals(banco.row.artifacts.outra_chave, 'fica');
  banco.row.status = 'canceled';
  assertFalse(await carimbarRetomada(banco, JOB, '2026-11-16T12:20:00.000Z')); // vídeo parado: não grava
});

// ── peças puras ──────────────────────────────────────────────────────────────

Deno.test('fraseDaCena: frase pronta passa (no vocabulário da linha); texto cru vira a reserva do passo', () => {
  assertEquals(fraseDaCena(new ErroDaCena('Frase nossa.'), 'gerar'), 'Frase nossa.');
  const semToken = Object.assign(
    new Error('Replicate: o token de API não está salvo. Cole o token em Ajustes › Integrações › Replicate e clique em "Retomar produção".'),
    { name: 'NotConnectedError' },
  );
  assertStringIncludes(fraseDaCena(semToken, 'gerar'), 'clique em "Refazer a cena"');
  assertEquals(
    fraseDaCena(new Error('ElevenLabs falhou ao gerar a narração (HTTP 500): {"detail":"boom"}'), 'narrar'),
    'Não deu para gerar a narração desta cena. Tente refazer a cena.',
  );
  assertEquals(fraseDaCena(new Error('Replicate: predição abc terminou sem arquivo de vídeo.'), 'gerar').startsWith('Não deu'), true);
  assertEquals(fraseDaCena(new Error('fetch failed'), 'legendar'), 'Não deu para finalizar esta cena. Tente refazer a cena.');
  assertEquals(
    fraseDaCena(new ReplicateError(500, 'unknown', 'Internal Server Error: CUDA'), 'juntar_fala'),
    'Não deu para juntar a fala ao clipe. Tente refazer a cena.',
  );
  assertStringIncludes(
    fraseDaCena(new Error('O filtro do próprio modelo recusou o rosto de pessoa real. Tentar de novo não muda isso: escolha outro modelo (nas cenas, o Kling 4.0 aceita) e crie o vídeo de novo.'), 'gerar'),
    'e refaça a cena.',
  );
});

Deno.test('comandoDaCena: último quadro antes, e o vídeo SEMPRE reencodado no tamanho do vídeo (com e sem legenda)', () => {
  for (const comLegenda of [true, false]) {
    const cmd = comandoDaCena(comLegenda, '/src/final.mp4', '/src/fim.png', { w: 720, h: 1280 });
    assert(cmd.startsWith("sh -c 'set -e; ffmpeg -y -nostats -loglevel error -i /tmp/file1 -map 0:v:0 -update 1 /src/fim.png || true; "));
    assertStringIncludes(
      cmd,
      '-vf "scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30,format=yuv420p',
    );
    assertStringIncludes(cmd, '-c:v libx264 -preset veryfast -crf 19');
    assertFalse(cmd.includes('-c:v copy -af "volume=${G}dB,alimiter=limit=0.89:level=false:attack=2:release=40" -c:a aac -b:a 192k -ar 48000 -ac 2 -movflags +faststart /tmp/passo1.mp4'));
    assertEquals(cmd.includes(',ass=/tmp/legenda.ass:fontsdir=/tmp/fontes"'), comLegenda);
    assertEquals(cmd.includes('cp /tmp/file2 /tmp/legenda.ass'), comLegenda);
    assertStringIncludes(cmd, '-c:a aac -b:a 192k -ar 48000 -ac 2');
    assertStringIncludes(cmd, 'ls -la /src/final.mp4');
    // uma aspa simples abre e outra fecha o sh -c
    assertEquals(cmd.split("'").length - 1, 2);
  }
  // horizontal 1080p: a mesma regra, no outro tamanho
  assertStringIncludes(comandoDaCena(false, '/src/final.mp4', '/src/fim.png', { w: 1920, h: 1080 }), 'scale=1920:1080:');
});

Deno.test('comandoDoQuadro: só o último quadro, numa execução própria', () => {
  assertEquals(
    comandoDoQuadro('/src/fim.png'),
    "sh -c 'set -e; ffmpeg -y -nostats -loglevel error -i /tmp/file1 -map 0:v:0 -update 1 /src/fim.png; ls -la /src/fim.png'",
  );
});

Deno.test('saídas do ffmpeg: vídeo e quadro em qualquer ordem e forma', () => {
  assertEquals(saidasDoFfmpeg(['https://r/x/fim.png', 'https://r/x/final.mp4']), {
    video: 'https://r/x/final.mp4', quadro: 'https://r/x/fim.png',
  });
  assertEquals(saidasDoFfmpeg({ files: ['https://r/x/final.mp4', 'https://r/x/fim.png?t=1'] }), {
    video: 'https://r/x/final.mp4', quadro: 'https://r/x/fim.png?t=1',
  });
  assertEquals(saidasDoFfmpeg('https://r/x/final.mp4'), { video: 'https://r/x/final.mp4', quadro: null });
  assertEquals(saidasDoFfmpeg(null), { video: null, quadro: null });
  assertEquals(urlsDaSaida(['x', 'https://a', 'https://a']), ['https://a']);
});

Deno.test('envio da cena: o pedido é o texto da pessoa, e modelo sem negação não tira palavra dele', () => {
  const entry = { model_id: 'luma/ray-3.2', limits: {} } as Pick<VideoModelEntry, 'model_id' | 'limits'>;
  const pedido = 'Uma bike elétrica sobe a ladeira no fim da tarde, sem ninguém na rua.';
  const envio = envioDaCena({ pedido, fala: '', pessoas: false }, entry, 5, false, '9:16');
  // o texto inteiro, na ordem, chega ao modelo; o que o adaptador não pode cumprir vira aviso
  assertStringIncludes(envio.prompt, pedido);
});

Deno.test('cena pronta que volta à versão de antes: a frase não promete reaproveitar e aponta para "Gerar de novo"', async () => {
  const { mudancaNaoSaiu, refeitaNaoSaiu } = await import('../../functions/director-advance/linha.ts');
  const acabamento = 'A cena foi gerada, mas o acabamento falhou. Tente de novo: o clipe já pago é reaproveitado.';
  assertFalse(mudancaNaoSaiu(acabamento).includes('reaproveitado'));
  assertFalse(refeitaNaoSaiu(acabamento).includes('reaproveitado'));
  const saiu = 'Este modelo saiu do Replicate: o fornecedor parou de oferecer. Escolha outro modelo e refaça a cena.';
  assertStringIncludes(mudancaNaoSaiu(saiu), '“Gerar de novo”');
  assertFalse(mudancaNaoSaiu(saiu).includes('refaça'));
});

// ── o estilo da referência (fase 1: só pelo texto) ───────────────────────────

const ESTILO_REF: EstiloDaReferencia = normalizarEstilo({
  versao: 1, duracao_s: 15, ritmo: 'cortes_secos_rapidos', planos: [
    { inicio_s: 0, fim_s: 3, enquadramento: 'plano_fechado', camera: 'na_mao', luz: 'natural_de_lado' },
    { inicio_s: 3, fim_s: 7, enquadramento: 'plano_medio', camera: 'avanca', luz: 'natural_suave' },
    { inicio_s: 7, fim_s: 11, enquadramento: 'detalhe', camera: 'parada', luz: 'estudio' },
  ],
}).estilo!;
/** Como o linha_referencia grava em config.referencia. */
const REFERENCIA = {
  url: 'https://www.instagram.com/reel/ABC123/', plataforma: 'instagram', autor: '@perfil', estilo: ESTILO_REF,
  leitura: { por: 'Treg · TikHub', usd: 0.02, modelo: 'gemini-3.8-flash', lido_em: '2026-11-17T10:00:00.000Z' },
};
/** Texto da pessoa sem palavra de câmera, luz, enquadramento ou corte. */
const XICARA = 'Uma xícara de café sobre a mesa de madeira';

Deno.test('estilo da referência: o trecho vai depois do texto da pessoa e fica em cena.envio (plano, trecho, fora)', async () => {
  const { banco, job } = video(pedido({ pedido: XICARA }), { referencia: REFERENCIA });
  const { f, inputs } = ferramentas();
  await passoDaLinha(banco, job, f);
  const ficha = fichaDe(KLING.model_id, KLING.limits);
  const esperado = estiloNaCena(ficha, XICARA, ESTILO_REF, {
    plano: 0, comImagem: false, formato: '9:16', calado: false, comPessoa: false,
  });
  assertEquals(esperado.texto, 'Close-up framing. Handheld camera. Natural side light.');
  // numa cena de um plano o ritmo não entra
  assertEquals(esperado.fora, [MOTIVO_DO_ESTILO.umPlano()]);
  const prompt = String(ultimoInput(inputs).prompt);
  assertStringIncludes(prompt, `${XICARA}. ${esperado.texto}`);
  assertEquals(banco.cena.envio?.prompt, prompt);
  assertEquals(banco.cena.envio?.estilo, { plano: 0, trecho: esperado.texto, fora: esperado.fora });
  // é o envio de sempre com o texto da pessoa seguido do trecho
  const comoSempre = envioDaCena({ pedido: textoComEstilo(XICARA, esperado.texto), fala: '', pessoas: false }, KLING, 5, false, '9:16');
  assertEquals(prompt, comoSempre.prompt);
  assertEquals(banco.cena.estado, 'gerando');
});

Deno.test('estilo da referência: vale o plano guardado na cena; sem plano ou plano fora do estilo, o padrão pela posição', async () => {
  const planoUsado = async (estado: Partial<CenaDaLinha>) => {
    // a c2 é a da vez (posição 2: o padrão é o plano 1)
    const { banco, job } = videoCom([pronta('c1'), cenaN('c2', { pedido: XICARA }, estado)]);
    banco.row.config.referencia = REFERENCIA;
    const { f } = ferramentas();
    await passoDaLinha(banco, job, f);
    return linhaDoBanco(banco).cenas.c2.envio?.estilo;
  };
  assertEquals((await planoUsado({}))?.plano, 1);
  const escolhido = await planoUsado({ plano_da_referencia: 2 });
  assertEquals(escolhido?.plano, 2);
  assertEquals(escolhido?.trecho, 'Extreme close-up. Locked-off static camera. Studio lighting.');
  assertEquals((await planoUsado({ plano_da_referencia: 7 }))?.plano, 1);
});

Deno.test('estilo da referência: com imagem de começo só a câmera entra; o que a pessoa já escreveu vence o estilo', async () => {
  const { banco, job } = video(pedido({ pedido: XICARA, inicio: 'imagem', inicio_path: 'director/uploads/u/a.png' }), { referencia: REFERENCIA });
  const { f } = ferramentas();
  await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.envio?.estilo?.trecho, 'Handheld camera.');
  assertEquals(banco.cena.envio?.estilo?.fora, [
    MOTIVO_DO_ESTILO.quadro('luz'), MOTIVO_DO_ESTILO.quadro('enquadramento'), MOTIVO_DO_ESTILO.umPlano(),
  ]);
  // o pedido de sempre do teste fala de pôr do sol e da câmera: a câmera e a luz do estilo ficam de fora
  const outro = video(pedido(), { referencia: REFERENCIA });
  const g = ferramentas();
  await passoDaLinha(outro.banco, outro.job, g.f);
  const estilo = outro.banco.cena.envio?.estilo;
  assertEquals(estilo?.trecho, 'Close-up framing.');
  assertEquals(estilo?.fora.slice(0, 2), [MOTIVO_DO_ESTILO.jaEscreveu('camera'), MOTIVO_DO_ESTILO.jaEscreveu('luz')]);
});

Deno.test('sem referência (ou referência sem plano aproveitável), o envio é idêntico ao de hoje e sem `estilo`', async () => {
  const hoje = envioDaCena({ pedido: XICARA, fala: '', pessoas: false }, KLING, 5, false, '9:16');
  for (const config of [{}, { referencia: null }, { referencia: 'lixo' }, { referencia: { ...REFERENCIA, estilo: { planos: [] } } }]) {
    const { banco, job } = video(pedido({ pedido: XICARA }), config);
    const { f, inputs } = ferramentas();
    await passoDaLinha(banco, job, f);
    assertEquals(String(ultimoInput(inputs).prompt), hoje.prompt, JSON.stringify(config));
    assertEquals(banco.cena.envio, hoje);
    assertFalse('estilo' in (banco.cena.envio ?? {}));
  }
  // a função: sem estilo (ausente ou null), o mesmo envio de antes, em toda ficha e contexto
  for (const ficha of [...FICHAS, FICHA_GENERICA]) {
    const entry = { model_id: ficha.ids[0] ?? 'fabricante/sem-ficha', limits: {} };
    for (const comImagem of [false, true]) {
      for (const { pessoas, fala } of CENAS_DA_FAIXA) {
        const cena = { pedido: XICARA, fala, pessoas };
        const antes = envioDaCena(cena, entry, 5, comImagem, '16:9');
        assertEquals(envioDaCena(cena, entry, 5, comImagem, '16:9', fichaDe(entry.model_id), null), antes);
        assertFalse('estilo' in antes);
      }
    }
  }
});

Deno.test('estiloDaCena: sem referência ou com mais de um plano na geração, nada; campo nenhum que caiba, trecho vazio e envio igual', () => {
  const ficha = fichaDe(KLING.model_id, KLING.limits);
  const cena = { pedido: XICARA, fala: '', pessoas: false };
  const ctx = { ficha, comImagem: false, formato: '9:16' as Formato, ordem: 1 };
  assertEquals(estiloDaCena(cena, null, ctx), null);
  // a linha manda um plano por geração; com mais de um, o envio com estilo ainda não foi medido
  assertEquals(estiloDaCena(cena, ESTILO_REF, { ...ctx, planosDaCena: 2 }), null);
  assert(estiloDaCena(cena, ESTILO_REF, { ...ctx, planosDaCena: 1 }));
  // a pessoa já escreveu câmera, luz e enquadramento: nada do estilo entra, e o envio é o de sempre
  const escrito = { ...cena, pedido: 'Close da xícara, câmera parada, luz da janela' };
  const nada = estiloDaCena(escrito, ESTILO_REF, ctx)!;
  assertEquals(nada.trecho, '');
  assertEquals(nada.fora.length, 4);
  const comEstilo = envioDaCena(escrito, KLING, 5, false, '9:16', ficha, nada);
  const semEstilo = envioDaCena(escrito, KLING, 5, false, '9:16', ficha);
  assertEquals(comEstilo.prompt, semEstilo.prompt);
  assertEquals(comEstilo.estilo, { plano: 0, trecho: '', fora: nada.fora });
});

Deno.test('estilo da referência: em toda ficha e contexto, o pedido até o limite vai inteiro e o estilo nunca faz cortar', () => {
  let comTrecho = 0;
  const falhas: string[] = [];
  for (const ficha of [...FICHAS, FICHA_GENERICA]) {
    const entry = { model_id: ficha.ids[0] ?? 'fabricante/sem-ficha', limits: {} };
    const real = fichaDe(entry.model_id);
    for (const formato of ['9:16', '16:9'] as Formato[]) {
      for (const comImagem of [false, true]) {
        const limite = limiteDoPedido(real, { comImagem, formato })!;
        for (const n of [40, Math.floor(limite / 2), limite]) {
          const texto = textoDe(n);
          for (const { pessoas, fala } of CENAS_DA_FAIXA) {
            for (const plano of [0, 1, 2]) {
              const rotulo = `${ficha.nome} ${formato} imagem=${comImagem} ${n} pessoas=${pessoas} fala=${!!fala} plano ${plano}`;
              const cena = { pedido: texto, fala, pessoas, plano_da_referencia: plano };
              const estilo = estiloDaCena(cena, ESTILO_REF, { ficha: real, comImagem, formato, ordem: 1 })!;
              for (const segundos of [1, LIMITES_DA_LINHA.segundos]) {
                const montar = (f: typeof ficha) => envioDaCena(cena, entry, segundos, comImagem, formato, f, estilo);
                if (cortouParaCaber(real, montar)) falhas.push(`${rotulo} ${segundos}s: cortou`);
                const p = montar(real).prompt;
                if (!p.includes(texto)) falhas.push(`${rotulo}: o texto da pessoa não foi inteiro`);
                if (estilo.trecho && !p.includes(estilo.trecho)) falhas.push(`${rotulo}: o trecho não foi`);
                if (p.length > real.max_chars) falhas.push(`${rotulo}: ${p.length} > ${real.max_chars}`);
              }
              if (estilo.trecho) comTrecho++;
            }
          }
        }
      }
    }
  }
  assertEquals(falhas, []);
  assert(comTrecho > 300, `só ${comTrecho} com trecho`);
});

Deno.test('Mudar um detalhe não usa o estilo da referência: o texto da pessoa vai como está ao modelo de edição', async () => {
  const { banco, job } = videoCom([pronta('c1'), mudando('c2')]);
  banco.row.config.referencia = REFERENCIA;
  const { f, correcoes } = ferramentas();
  await passoDaLinha(banco, job, f);
  assertEquals(correcoes.map((c) => c.texto), ['Deixe o gato mais realista, com pelo de verdade']);
  const c2 = linhaDoBanco(banco).cenas.c2;
  assertEquals(c2.envio, { prompt: 'Make the cat look more realistic.', negativo: null, parametros: { modelo: EDICAO }, avisos: [] });
});

// ── vídeo do Diretor aberto na linha do tempo ("Editar na linha do tempo") ───

Deno.test('cenas da conversão: só o acabamento de cada uma (sem narrar, gerar nem juntar a fala) e a junção', async () => {
  const de = 'director/99999999-8888-7777-6666-555555555555';
  const daConversao = (id: string, n: number, fala: string): CenaDaLinha => ({
    ...cenaN(id, { fala }),
    estado: 'finalizando', pendente: null, custo_usd: 0,
    clipe: `${de}/v${n}.mp4`, com_fala: `${de}/montagem/cena-${n}.mp4`,
    ...(fala ? { narracao: `${de}/tts/b${n}.mp3`, fala_s: 1.5 } : {}),
    veio_de: { job_id: '99999999-8888-7777-6666-555555555555', cena: n },
  });
  const { banco, job } = videoCom([daConversao('c1', 1, 'Oi, tudo bem?'), daConversao('c2', 2, '')]);
  const { f, chamadas, inputs } = ferramentas();
  for (let i = 0; i < 12 && banco.row.status !== 'done'; i++) await passoDaLinha(banco, job, f);
  assertFalse(chamadas.some((x) => x.startsWith('falar') || x === `criar ${KLING.model_id}` || x.startsWith('merge') || x === 'teto'));
  // o acabamento parte do clipe com a faixa de lá (o clipe montado do original)
  assertEquals(inputs.filter((i) => String(i.command ?? '').includes('scale=720:1280')).map((i) => i.file1),
    [`https://assinado/${de}/montagem/cena-1.mp4`, `https://assinado/${de}/montagem/cena-2.mp4`]);
  const linha = linhaDoBanco(banco);
  assertEquals([linha.cenas.c1.estado, linha.cenas.c2.estado], ['pronta', 'pronta']);
  // o arquivo de cada cena é deste vídeo; o original não é tocado
  assertEquals(linha.cenas.c1.pronta, caminhos(JOB, 'c1').pronta);
  assert(chamadas.includes('modelo util_concat'));
  assertEquals(banco.row.status, 'done');
});

Deno.test('cena da conversão que falha no acabamento guarda o clipe e a faixa de lá para o "Tentar de novo"', async () => {
  const de = 'director/99999999-8888-7777-6666-555555555555';
  const cena: CenaDaLinha = {
    ...cenaN('c1', { fala: 'Oi, tudo bem?' }),
    estado: 'finalizando', pendente: null, custo_usd: 0,
    clipe: `${de}/v1.mp4`, com_fala: `${de}/montagem/cena-1.mp4`, narracao: `${de}/tts/b1.mp3`, fala_s: 1.5,
    veio_de: { job_id: '99999999-8888-7777-6666-555555555555', cena: 1 },
  };
  const { banco, job } = videoCom([cena]);
  const { f, chamadas } = ferramentas({ ler: () => Promise.resolve({ status: 'failed', output: null, error: 'ffmpeg exited 1' }) });
  for (let i = 0; i < 8 && banco.cena.estado !== 'falhou'; i++) await passoDaLinha(banco, job, f);
  assertEquals(banco.cena.estado, 'falhou');
  assertEquals([banco.cena.clipe, banco.cena.com_fala, banco.cena.narracao, banco.cena.veio_de?.cena],
    [`${de}/v1.mp4`, `${de}/montagem/cena-1.mp4`, `${de}/tts/b1.mp3`, 1]);
  assertFalse(chamadas.some((x) => x.startsWith('falar') || x === `criar ${KLING.model_id}`));
});
