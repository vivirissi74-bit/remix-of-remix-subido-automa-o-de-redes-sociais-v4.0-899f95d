// Testes do limite do pedido por modelo (o que cabe de verdade no prompt) e do teto da ideia.
// Nada aqui depende de valor de ficha, do texto de um aviso nem das regras de limpeza do
// adaptador: o corte é visto comparando com a mesma montagem sem teto, e o texto dos testes
// é neutro (substantivos e números em português), conferido inteiro no próprio teste.
//   bunx deno test --allow-all supabase/tests/_shared/limites-de-texto_test.ts
import { assert, assertEquals, assertFalse } from 'jsr:@std/assert@1';

import { faixaIdealDe, FICHA_GENERICA, FICHAS, fichaDe, type FichaDeVideo } from '../../functions/_shared/fichas-de-video.ts';
import {
  CASOS_DA_CENA, cortouParaCaber, faixaDoPedido, faixasDoPedido, fotosNoPiorCaso, fraseDaIdeiaLonga, ideiaLongaDemais, LARGURA_DA_FAIXA,
  limiteDoPedido, limitesDoPedido, MAX_IDEIA, MINIMO_QUE_INFORMA, PISO_DA_FAIXA, PISO_DO_PEDIDO, reservaDoPedido, semTeto,
  variantesDaFaixa,
} from '../../functions/_shared/limites-de-texto.ts';
import { type CasoDaCena, CONTEXTO_DO_CASO, type Formato, LIMITES_DA_LINHA } from '../../functions/_shared/linha-do-tempo.ts';
import {
  acrescimoDoEnvio, type ContextoDoEnvio, pisoDoTextoNoEnvio, promptDaCena, tetoDoTextoNoEnvio,
} from '../../functions/_shared/prompt-de-cena.ts';

// toda ficha que o adaptador conhece, mais a genérica (modelo sem ficha)
const TODAS: readonly FichaDeVideo[] = [...FICHAS, FICHA_GENERICA];
const FORMATOS: readonly (Formato | undefined)[] = [undefined, '9:16', '16:9'];
const DURACOES = [1, 5, 10, LIMITES_DA_LINHA.segundos];
const FALA = 'Bem-vindos ao consultório da doutora Ana.';
const FALAS = ['', FALA];

// texto neutro: substantivos e números em português, que nenhuma limpeza deveria tocar
const PALAVRAS = ['Casa', '12', 'mesa', '34', 'janela', '56', 'cadeira', '78', 'pedra', '90', 'barco', '21', 'tapete'];

/** Texto de `n` caracteres, terminado em letra (o adaptador põe o ponto: o pior caso). */
function texto(n: number): string {
  let t = PALAVRAS[0];
  for (let i = 1; t.length < n; i++) t += ` ${PALAVRAS[i % PALAVRAS.length]}`;
  return t.slice(0, n).replace(/.$/, 'x');
}

type Ctx = { comImagem: boolean; formato?: Formato; calado: boolean; dur_s: number; fala: string };

/** O envio como a linha do tempo monta (`envioDaCena` no director-advance). */
const envio = (pedido: string, c: Ctx) => (ficha: FichaDeVideo) =>
  promptDaCena(
    ficha,
    [{ idx: 1, dur_s: c.dur_s, acao: pedido, descricao_completa: '', com_personagem: c.calado, fala: c.fala }],
    {
      // as fotos no pior caso, como a reserva conta (só nas fichas que citam cada foto pelo papel)
      dur_s: c.dur_s, comImagemInicial: c.comImagem, ...fotosNoPiorCaso(ficha), elenco: '', look: '', calado: c.calado,
      ...(c.formato ? { formato: c.formato } : {}),
    },
  );

function* contextos(comImagem: boolean, formato: Formato | undefined): Generator<Ctx> {
  for (const calado of [false, true]) {
    for (const dur_s of DURACOES) for (const fala of FALAS) yield { comImagem, formato, calado, dur_s, fala };
  }
}

/** O limite vale para a ficha: no limite, nenhum contexto corta; 50 a mais corta no pior contexto. */
function conferirLimite(ficha: FichaDeVideo, comImagem: boolean, formato: Formato | undefined) {
  const rotulo = `${ficha.nome} · ${comImagem ? 'imagem' : 'texto'} · ${formato ?? 'sem formato'}`;
  const limite = limiteDoPedido(ficha, { comImagem, formato });
  assert(limite != null, `${rotulo}: sem limite; as linhas fixas não deixam espaço a um pedido`);
  const pedido = texto(limite);
  assertEquals(pedido.length, limite);
  for (const c of contextos(comImagem, formato)) {
    // o texto do teste tem de ir inteiro na montagem sem teto: senão a limpeza da ficha mexeu nele
    assert(envio(pedido, c)(semTeto(ficha)).prompt.includes(pedido), `${rotulo}: a limpeza do adaptador mudou o texto do teste`);
    assertFalse(cortouParaCaber(ficha, envio(pedido, c)), `${rotulo} · calado ${c.calado} · ${c.dur_s}s: cortou no limite`);
    assert(envio(pedido, c)(ficha).prompt.length <= ficha.max_chars, rotulo);
  }
  const pior: Ctx = { comImagem, formato, calado: true, dur_s: LIMITES_DA_LINHA.segundos, fala: '' };
  assert(cortouParaCaber(ficha, envio(texto(limite + 50), pior)), `${rotulo}: 50 a mais não cortou no pior contexto`);
}

Deno.test('limiteDoPedido: em toda ficha, começo e formato, o pedido no limite passa sem corte e 50 a mais corta', () => {
  for (const ficha of TODAS) {
    for (const comImagem of [false, true]) for (const formato of FORMATOS) conferirLimite(ficha, comImagem, formato);
  }
});

Deno.test('limiteDoPedido: acompanha a ficha sozinho (max_chars e linhas fixas), sem número por modelo', () => {
  for (const ficha of TODAS) {
    for (const comImagem of [false, true]) {
      const base = limiteDoPedido(ficha, { comImagem, formato: '9:16' })!;
      // o teto da ficha subiu ou desceu: o limite anda o mesmo tanto
      for (const delta of [700, -150]) {
        const outra = { ...ficha, max_chars: ficha.max_chars + delta };
        assertEquals(limiteDoPedido(outra, { comImagem, formato: '9:16' }), base + delta, `${ficha.nome} ${delta}`);
        conferirLimite(outra, comImagem, '9:16');
      }
      // uma linha fixa nova sai do espaço da pessoa, e o limite novo continua valendo
      const comLinha = { ...ficha, linhas_fixas: [...ficha.linhas_fixas, `Keep the horizon level ${'and steady '.repeat(6)}`] };
      assert(limiteDoPedido(comLinha, { comImagem, formato: '9:16' })! < base, ficha.nome);
      conferirLimite(comLinha, comImagem, '9:16');
      // sem a linha de silêncio (cena sem gente ou sem fala), o limite não diminui
      assert(limiteDoPedido({ ...ficha, silencio: '' }, { comImagem, formato: '9:16' })! >= base, ficha.nome);
    }
  }
});

Deno.test('limiteDoPedido: abaixo do piso não inventa limite (null), nem com linhas fixas que passam do teto', () => {
  for (const ficha of TODAS) {
    assertEquals(limiteDoPedido({ ...ficha, max_chars: PISO_DO_PEDIDO }, { comImagem: true }), null, ficha.nome);
    const enorme = { ...ficha, linhas_fixas: ['x'.repeat(ficha.max_chars + 10)] };
    assertEquals(limiteDoPedido(enorme, { comImagem: false }), null, ficha.nome);
    assertEquals(limitesDoPedido(enorme, '9:16'), null, ficha.nome);
    // no fio: o que sobra é exatamente o piso → vale; um a menos → null
    const base = limiteDoPedido(ficha, { comImagem: false, formato: '9:16' })!;
    const noPiso = { ...ficha, max_chars: ficha.max_chars - (base - PISO_DO_PEDIDO) };
    assertEquals(limiteDoPedido(noPiso, { comImagem: false, formato: '9:16' }), PISO_DO_PEDIDO, ficha.nome);
    assertEquals(limiteDoPedido({ ...noPiso, max_chars: noPiso.max_chars - 1 }, { comImagem: false, formato: '9:16' }), null);
  }
});

Deno.test('limitesDoPedido: os dois começos, no formato pedido', () => {
  for (const ficha of TODAS) {
    for (const formato of FORMATOS) {
      assertEquals(limitesDoPedido(ficha, formato), {
        texto: limiteDoPedido(ficha, { comImagem: false, formato }),
        imagem: limiteDoPedido(ficha, { comImagem: true, formato }),
      });
    }
  }
});

Deno.test('cortouParaCaber: vê o corte pelo prompt sem teto, não pelo aviso nem pela limpeza', () => {
  const ctx: Ctx = { comImagem: true, calado: true, dur_s: 5, fala: FALA };
  for (const ficha of TODAS) {
    assert(cortouParaCaber(ficha, envio(texto(ficha.max_chars), ctx)), ficha.nome);
    assertFalse(cortouParaCaber(ficha, envio(texto(80), ctx)), ficha.nome);
    // texto que a limpeza encurta (palavras evitadas, a fala, um verbo de fala), mas cabe: não é corte
    const limpo = [...ficha.evitar_palavras, FALA, 'she says hello', 'a kite flies'].join(', ');
    const e = envio(limpo, ctx);
    assertFalse(cortouParaCaber(ficha, e), ficha.nome);
    assertEquals(e(ficha).prompt, e(semTeto(ficha)).prompt);
  }
});

Deno.test('ideiaLongaDemais: até 6.000 passa; acima, a frase com a contagem', () => {
  assertEquals(MAX_IDEIA, 6000);
  assertEquals(ideiaLongaDemais('a'.repeat(MAX_IDEIA)), null);
  assertEquals(ideiaLongaDemais(''), null);
  assertEquals(
    ideiaLongaDemais('a'.repeat(MAX_IDEIA + 1)),
    'A ideia tem 6.001 caracteres e o máximo é 6.000. Encurte a ideia e gere de novo.',
  );
  assertEquals(fraseDaIdeiaLonga(12345), 'A ideia tem 12.345 caracteres e o máximo é 6.000. Encurte a ideia e gere de novo.');
  // sem ideia ou fora do formato: quem decide é o roteirista, como hoje
  for (const v of [undefined, null, 7000, { smp: 'x' }]) assertEquals(ideiaLongaDemais(v), null);
});

// ── reserva e faixa ideal do pedido ──────────────────────────────────────────

Deno.test('reservaDoPedido: o limite é max_chars − reserva − a mesma folga em toda ficha; null quando nada cabe', () => {
  const folgas = new Set<number>();
  for (const ficha of TODAS) {
    for (const comImagem of [false, true]) {
      for (const formato of FORMATOS) {
        const reserva = reservaDoPedido(ficha, { comImagem, formato });
        const limite = limiteDoPedido(ficha, { comImagem, formato });
        assert(reserva != null && limite != null, ficha.nome);
        folgas.add(ficha.max_chars - reserva - limite);
      }
    }
    const enorme = { ...ficha, linhas_fixas: ['x'.repeat(ficha.max_chars + 10)] };
    assertEquals(reservaDoPedido(enorme, { comImagem: false }), null, ficha.nome);
  }
  // uma folga só, positiva: o limite nunca fica no fio da reserva
  assertEquals(folgas.size, 1);
  assert([...folgas][0] > 0);
});

const daFicha = (comImagem: boolean) => (comImagem ? 'cena_com_imagem' : 'cena_sem_imagem');

/** O contexto do adaptador num caso da cena; sem caso, o pior caso (o do "Melhorar prompt"). */
const noCaso = (comImagem: boolean, formato: Formato, caso?: CasoDaCena): ContextoDoEnvio => ({
  comImagem, formato, ...(caso ? CONTEXTO_DO_CASO[caso] : {}),
});

Deno.test('faixaDoPedido: em todo modelo com faixa, começo, formato e caso da cena, máximo = teto do envio desta cena (no limite) e mínimo = piso', () => {
  let conferidas = 0;
  for (const ficha of TODAS) {
    for (const formato of ['9:16', '16:9'] as const) {
      for (const comImagem of [false, true]) {
        const faixa = faixaIdealDe(ficha, daFicha(comImagem));
        if (!faixa) continue;
        const limite = limiteDoPedido(ficha, { comImagem, formato })!;
        const variantes = faixasDoPedido(ficha, formato)[comImagem ? 'imagem' : 'texto'];
        for (const caso of [...CASOS_DA_CENA, undefined]) {
          const rotulo = `${ficha.nome} · ${comImagem ? 'imagem' : 'texto'} · ${formato} · ${caso ?? 'pior caso'}`;
          const opts = noCaso(comImagem, formato, caso);
          const max = Math.min(tetoDoTextoNoEnvio(ficha, faixa, opts), limite);
          const piso = pisoDoTextoNoEnvio(ficha, faixa, opts);
          const min = piso >= MINIMO_QUE_INFORMA ? piso : 0;
          const fx = faixaDoPedido(ficha, opts);
          if (max < PISO_DA_FAIXA || max - min < LARGURA_DA_FAIXA) {
            assertEquals(fx, null, rotulo);
          } else {
            const aviso = faixa.aviso_acima ? { aviso_acima: faixa.aviso_acima } : {};
            assertEquals(fx, { min, max, certeza: faixa.certeza, ...aviso }, rotulo);
            conferidas++;
          }
          // a resposta da tela leva o mesmo número, caso a caso
          if (caso) assertEquals(variantes?.[caso] ?? null, fx ? { min: fx.min, max: fx.max } : null, rotulo);
        }
      }
    }
  }
  assert(conferidas > 50, `só ${conferidas} faixas conferidas`);
});

Deno.test('faixaDoPedido: a conta segue a cena (gente e fala só tiram espaço) e o pior caso é o da gente calada', () => {
  for (const ficha of TODAS) {
    for (const formato of ['9:16', '16:9'] as const) {
      for (const comImagem of [false, true]) {
        if (!faixaIdealDe(ficha, daFicha(comImagem))) continue;
        const rotulo = `${ficha.nome} · ${comImagem ? 'imagem' : 'texto'} · ${formato}`;
        const [sem, pessoa, calado] = CASOS_DA_CENA.map((caso) => faixaDoPedido(ficha, noCaso(comImagem, formato, caso)));
        // null conta como 0: o caso com mais linhas do produto nunca tem faixa maior
        assert((pessoa?.max ?? 0) <= (sem?.max ?? 0), rotulo);
        assert((calado?.max ?? 0) <= (pessoa?.max ?? 0), rotulo);
        // sem dizer quem está em cena, a conta é a da gente calada (o maior acréscimo)
        assertEquals(faixaDoPedido(ficha, { comImagem, formato }), calado, rotulo);
      }
    }
  }
  // o Kling 4.0 tem a linha de boca fechada: a cena calada tem menos espaço que a sem gente
  const kling = fichaDe('kwaivgi/kling-v4.0');
  for (const comImagem of [false, true]) {
    const sem = faixaDoPedido(kling, noCaso(comImagem, '9:16', 'sem_pessoa'))!;
    const calado = faixaDoPedido(kling, noCaso(comImagem, '9:16', 'calado'))!;
    assertEquals(sem.max - calado.max, kling.silencio.length + 1, String(comImagem));
  }
});

Deno.test('faixaDoPedido: Kling 4.0, texto e imagem, é a faixa da ficha menos o acréscimo desta cena (sem a fonte)', () => {
  const kling = fichaDe('kwaivgi/kling-v4.0');
  for (const formato of ['9:16', '16:9'] as const) {
    for (const comImagem of [false, true]) {
      const faixa = faixaIdealDe(kling, daFicha(comImagem))!;
      for (const caso of CASOS_DA_CENA) {
        const opts = noCaso(comImagem, formato, caso);
        const fx = faixaDoPedido(kling, opts);
        assert(fx, `${comImagem} ${formato} ${caso}`);
        const acrescimo = acrescimoDoEnvio(kling, opts);
        assertEquals(fx.max, faixa.max - acrescimo);
        const convertido = faixa.min - acrescimo;
        assertEquals(fx.min, convertido >= MINIMO_QUE_INFORMA ? convertido : 0);
        assertEquals(fx.certeza, faixa.certeza);
        // só os campos de tela: a fonte é registro interno
        assertFalse('fonte_texto' in fx);
        assertFalse('fonte' in fx);
      }
    }
    const variantes = faixasDoPedido(kling, formato);
    for (const [comeco, comImagem] of [['texto', false], ['imagem', true]] as const) {
      const v = variantes[comeco]!;
      assertEquals(v.certeza, faixaIdealDe(kling, daFicha(comImagem))!.certeza);
      for (const caso of CASOS_DA_CENA) {
        const fx = faixaDoPedido(kling, noCaso(comImagem, formato, caso))!;
        assertEquals(v[caso], { min: fx.min, max: fx.max });
      }
      const json = JSON.stringify(v);
      assertFalse(json.includes('fonte'));
    }
  }
});

Deno.test('faixaDoPedido: sem faixa na ficha → null (HappyHorse só do texto, genérica, modelos de edição)', () => {
  const happy = fichaDe('alibaba/happyhorse-1.1');
  for (const caso of CASOS_DA_CENA) assertEquals(faixaDoPedido(happy, noCaso(false, '9:16', caso)), null);
  const happyFx = faixasDoPedido(happy, '9:16');
  assertEquals(happyFx.texto, null);
  assert(happyFx.imagem?.sem_pessoa);
  assertEquals(happyFx.imagem, variantesDaFaixa(happy, { comImagem: true, formato: '9:16' }));
  assertEquals(faixasDoPedido(FICHA_GENERICA, '9:16'), { texto: null, imagem: null });
  for (const id of ['runwayml/aleph-2', 'wan-video/wan-2.7-videoedit']) {
    assertEquals(faixasDoPedido(fichaDe(id), '9:16'), { texto: null, imagem: null }, id);
  }
});

Deno.test('faixaDoPedido: em toda ficha, formato e caso, o máximo nunca passa do limite e o mínimo nunca do máximo', () => {
  for (const ficha of TODAS) {
    for (const formato of ['9:16', '16:9'] as const) {
      for (const comImagem of [false, true]) {
        const temNaFicha = faixaIdealDe(ficha, daFicha(comImagem)) != null;
        for (const caso of CASOS_DA_CENA) {
          const fx = faixaDoPedido(ficha, noCaso(comImagem, formato, caso));
          if (!temNaFicha) assertEquals(fx, null, ficha.nome);
          if (!fx) continue;
          assert(fx.max <= limiteDoPedido(ficha, { comImagem, formato })!, ficha.nome);
          assert(fx.max - fx.min >= LARGURA_DA_FAIXA && fx.max >= PISO_DA_FAIXA, ficha.nome);
          // mínimo pequeno não é informação: 0 ou pelo menos MINIMO_QUE_INFORMA
          assert(fx.min === 0 || fx.min >= MINIMO_QUE_INFORMA, ficha.nome);
        }
        // o começo sem nenhum caso com faixa vem null inteiro, nunca três nulls
        const v = variantesDaFaixa(ficha, { comImagem, formato });
        if (v) assert(CASOS_DA_CENA.some((caso) => v[caso] != null), ficha.nome);
      }
    }
  }
  // teto da ficha abaixo da faixa: o máximo para no limite, não no teto do envio
  const wan = fichaDe('alibaba/wan-3');
  const faixa = faixaIdealDe(wan, 'cena_sem_imagem')!;
  const apertado = { ...wan, max_chars: faixa.max };
  const opts = noCaso(false, '9:16', 'sem_pessoa');
  const limite = limiteDoPedido(apertado, opts)!;
  assert(limite < tetoDoTextoNoEnvio(apertado, faixa, opts));
  assertEquals(faixaDoPedido(apertado, opts)?.max, limite);
});

Deno.test('faixaDoPedido: mínimo pequeno vira 0, acréscimo acima do mínimo vira "até", e o desconto que come a faixa dá null (ficha de teste)', () => {
  const kling = fichaDe('kwaivgi/kling-v4.0');
  const ctx = noCaso(false, '9:16', 'sem_pessoa');
  const acrescimo = acrescimoDoEnvio(kling, ctx);
  assert(acrescimo > 0);
  const comFaixa = (min: number, max: number, base: FichaDeVideo = kling): FichaDeVideo => ({
    ...base,
    faixa_ideal: {
      ...base.faixa_ideal,
      cena_sem_imagem: { min, max, fonte: 'exemplos', certeza: 'media', fonte_texto: 'ficha de teste' },
    },
  });
  // o mínimo convertido abaixo de MINIMO_QUE_INFORMA vira 0; no valor, fica
  assertEquals(faixaDoPedido(comFaixa(acrescimo + MINIMO_QUE_INFORMA - 1, acrescimo + 400), ctx)?.min, 0);
  assertEquals(faixaDoPedido(comFaixa(acrescimo + MINIMO_QUE_INFORMA, acrescimo + 400), ctx), {
    min: MINIMO_QUE_INFORMA, max: 400, certeza: 'media',
  });
  // o máximo convertido abaixo do piso: null; no piso, vale
  assertEquals(faixaDoPedido(comFaixa(0, acrescimo + PISO_DA_FAIXA - 1), ctx), null);
  assertEquals(faixaDoPedido(comFaixa(0, acrescimo + PISO_DA_FAIXA), ctx), {
    min: 0, max: PISO_DA_FAIXA, certeza: 'media',
  });
  // o desconto não estreita a faixa (o mínimo e o máximo descem o mesmo tanto): estreita
  // só a faixa da ficha que já é estreita...
  assertEquals(faixaDoPedido(comFaixa(acrescimo + 200, acrescimo + 200 + LARGURA_DA_FAIXA - 1), ctx), null);
  assertEquals(faixaDoPedido(comFaixa(acrescimo + 200, acrescimo + 200 + LARGURA_DA_FAIXA), ctx), {
    min: 200, max: 200 + LARGURA_DA_FAIXA, certeza: 'media',
  });
  // ...ou a que o limite corta perto do mínimo
  const curta = comFaixa(acrescimo + 220, acrescimo + 600);
  const limiteDe = (f: FichaDeVideo) => limiteDoPedido(f, ctx)!;
  const apertada = { ...curta, max_chars: curta.max_chars - (limiteDe(curta) - 250) };
  assertEquals(limiteDe(apertada), 250);
  assertEquals(faixaDoPedido(apertada, ctx), null);
  const folgada = { ...curta, max_chars: curta.max_chars - (limiteDe(curta) - 270) };
  assertEquals(faixaDoPedido(folgada, ctx), { min: 220, max: 270, certeza: 'media' });
  // o acréscimo passa do mínimo da ficha: o piso é 0 e a tela mostra "até" o teto
  assertEquals(faixaDoPedido(comFaixa(acrescimo - 30, acrescimo + 150), ctx), { min: 0, max: 150, certeza: 'media' });
  // o acréscimo come a faixa inteira: teto 0, sem faixa (nunca sobe para o mínimo)
  const comida = comFaixa(10, acrescimo - 10);
  assertEquals(tetoDoTextoNoEnvio(comida, comida.faixa_ideal.cena_sem_imagem!, ctx), 0);
  assertEquals(faixaDoPedido(comida, ctx), null);
  assertEquals(variantesDaFaixa({ ...comFaixa(10, 30) }, ctx), null);
  // sem limite, sem faixa
  assertEquals(faixaDoPedido({ ...kling, max_chars: PISO_DO_PEDIDO }, ctx), null);
});
