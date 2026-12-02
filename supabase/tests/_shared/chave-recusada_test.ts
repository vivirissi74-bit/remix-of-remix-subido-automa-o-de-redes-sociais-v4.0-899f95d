import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

import {
  carimbaAChave, chaveDoCarimbo, chaveRecusadaNoTexto, esquecerCarimboDoSegredo, fraseDaChaveRecusada, fraseDoCarimbo,
  lerCarimbo, lerChaveRecusada, mensagemDaRecusa, MOTIVOS_DA_CHAVE, motivoDaRecusa, PROVEDORES_DA_CHAVE,
  provedorDoSegredo, rotuloDoCarimbo, semChave, valorDoCarimbo,
} from '../../functions/_shared/chave-recusada.ts';

// O corpo do relato de 24/11/2026 (homologação, "Melhorar legenda" com o GPT).
const EXPIRADA_OPENAI =
  '{"error":{"message":"Your API key has expired. Create a new API key to continue.","type":"invalid_request_error","code":"expired_secret_key"}}';
const ERRADA_OPENAI =
  '{"error":{"message":"Incorrect API key provided: sk-proj-****iugA. You can find your API key at https://platform.openai.com/account/api-keys.","type":"invalid_request_error","param":null,"code":"invalid_api_key"}}';

Deno.test('classifica a recusa pelo código do provedor', () => {
  // OpenAI
  assertEquals(motivoDaRecusa(401, EXPIRADA_OPENAI), 'chave_expirada');
  assertEquals(motivoDaRecusa(401, ERRADA_OPENAI), 'chave_invalida');
  assertEquals(motivoDaRecusa(401, '{"error":{"message":"The OpenAI account associated with this API key has been deactivated.","code":"account_deactivated"}}'), 'chave_invalida');
  assertEquals(motivoDaRecusa(401, '{"error":{"message":"You have insufficient permissions for this operation. Missing scopes: model.request."}}'), 'sem_permissao');
  assertEquals(motivoDaRecusa(401, ''), 'chave_invalida');
  assertEquals(motivoDaRecusa(404, '{"error":{"message":"The model `gpt-x` does not exist or you do not have access to it.","code":"model_not_found"}}'), 'sem_acesso_ao_modelo');
  assertEquals(motivoDaRecusa(403, '{"error":{"message":"Project `proj_abc` does not have access to model `gpt-x`","code":"model_not_found"}}'), 'sem_acesso_ao_modelo');
  assertEquals(motivoDaRecusa(400, '{"error":{"message":"invalid model ID","code":"model_not_found"}}'), 'sem_acesso_ao_modelo');
  // Anthropic (o texto do SDK: status + corpo)
  assertEquals(motivoDaRecusa(401, '401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}'), 'chave_invalida');
  assertEquals(motivoDaRecusa(403, '403 {"type":"error","error":{"type":"permission_error","message":"Your API key does not have permission to use the specified resource."}}'), 'sem_permissao');
  assertEquals(motivoDaRecusa(404, '404 {"type":"error","error":{"type":"not_found_error","message":"model: claude-x"}}'), 'sem_acesso_ao_modelo');
  // xAI: chave errada volta 400
  assertEquals(motivoDaRecusa(400, '{"code":"Client specified an invalid argument","error":"Incorrect API key provided: xa***yz."}'), 'chave_invalida');
});

Deno.test('o que não é da chave nem do modelo segue como é', () => {
  assertEquals(motivoDaRecusa(429, '{"error":{"code":"insufficient_quota"}}'), null);
  assertEquals(motivoDaRecusa(400, 'Your credit balance is too low to access the Anthropic API.'), null);
  assertEquals(motivoDaRecusa(403, '{"error":{"code":"unsupported_country_region_territory","message":"Country, region, or territory not supported"}}'), null);
  assertEquals(motivoDaRecusa(404, 'Invalid URL (POST /v1/foo)'), null);
  assertEquals(motivoDaRecusa(400, '{"error":{"message":"Invalid schema for response_format"}}'), null);
  assertEquals(motivoDaRecusa(500, EXPIRADA_OPENAI), null);
});

Deno.test('a mensagem leva o código e nunca o texto do provedor; a tela lê de volta', () => {
  const expirada = mensagemDaRecusa({ provedor: 'openai', motivo: 'chave_expirada' }, 401);
  assertEquals(expirada, 'Erro do provider de IA (openai, HTTP 401): chave_expirada');
  assertEquals(lerChaveRecusada(expirada), { provedor: 'openai', motivo: 'chave_expirada' });
  const modelo = mensagemDaRecusa({ provedor: 'anthropic', motivo: 'sem_acesso_ao_modelo', modelo: 'claude-x' }, 404);
  assertEquals(modelo, 'Erro do provider de IA (anthropic, HTTP 404): sem_acesso_ao_modelo (modelo: claude-x)');
  assertEquals(lerChaveRecusada(modelo), { provedor: 'anthropic', motivo: 'sem_acesso_ao_modelo', modelo: 'claude-x' });
  // o modelo só vai no motivo de modelo
  assertEquals(mensagemDaRecusa({ provedor: 'xai', motivo: 'chave_invalida', modelo: 'grok' }, 400), 'Erro do provider de IA (xai, HTTP 400): chave_invalida');
  // detalhe do lote de fotos: o código no começo, o resto depois
  assertEquals(lerChaveRecusada(`${expirada} | detalhe`)?.motivo, 'chave_expirada');
  for (const motivo of MOTIVOS_DA_CHAVE) {
    for (const provedor of PROVEDORES_DA_CHAVE) {
      assertEquals(lerChaveRecusada(mensagemDaRecusa({ provedor, motivo }, 401))?.motivo, motivo);
    }
  }
});

Deno.test('servidor anterior (texto cru do provedor): a tela classifica sem mostrar o texto', () => {
  assertEquals(lerChaveRecusada(`Erro do provider de IA (openai, HTTP 401): ${EXPIRADA_OPENAI}`), { provedor: 'openai', motivo: 'chave_expirada' });
  assertEquals(lerChaveRecusada('Erro do provider de IA (openai, HTTP 500): {}'), null);
  // a IA inclusa não usa a chave do cliente
  assertEquals(lerChaveRecusada('Erro do provider de IA (lovable-gateway, HTTP 401): {}'), null);
  assertEquals(lerChaveRecusada('Outra coisa'), null);
});

Deno.test('frase: o provedor pelo nome, a causa e onde trocar', () => {
  assertEquals(
    fraseDaChaveRecusada({ provedor: 'openai', motivo: 'chave_expirada' }),
    'A sua chave da OpenAI expirou. Crie uma chave nova no painel da OpenAI e cole em Ajustes › IA.',
  );
  assertStringIncludes(fraseDaChaveRecusada({ provedor: 'openai', motivo: 'chave_invalida' }), 'inválida ou foi revogada');
  assertStringIncludes(fraseDaChaveRecusada({ provedor: 'anthropic', motivo: 'sem_permissao' }), 'A sua chave de API do Claude não tem permissão');
  assertEquals(
    fraseDaChaveRecusada({ provedor: 'openai', motivo: 'sem_acesso_ao_modelo', modelo: 'gpt-6.1-sol' }),
    'A sua chave da OpenAI não tem acesso ao modelo gpt-6.1-sol. Escolha outro em Ajustes › IA ou libere o modelo no painel da OpenAI.',
  );
  // a frase traduzida é reconhecida de volta (botão "Trocar a chave" em quem já recebe o texto pronto)
  for (const motivo of MOTIVOS_DA_CHAVE) {
    for (const provedor of PROVEDORES_DA_CHAVE) {
      const frase = fraseDaChaveRecusada({ provedor, motivo, modelo: 'gpt-6.1-sol' });
      assertEquals(chaveRecusadaNoTexto(frase), { provedor, motivo, ...(motivo === 'sem_acesso_ao_modelo' ? { modelo: 'gpt-6.1-sol' } : {}) }, frase);
    }
  }
  assertEquals(chaveRecusadaNoTexto('A chave de API foi recusada.'), null);
});

Deno.test('o fim da chave que o provedor devolve sai do registro', () => {
  const limpo = semChave(ERRADA_OPENAI);
  assert(!limpo.includes('iugA'), limpo);
  assertEquals(semChave('chave sk-ant-api03-abcdef e xai-123456'), 'chave sk-ant-… e xai-…');
});

Deno.test('carimbo: só chave vencida ou inválida; valor lido de volta', () => {
  assertEquals(MOTIVOS_DA_CHAVE.filter(carimbaAChave), ['chave_expirada', 'chave_invalida']);
  assertEquals(chaveDoCarimbo('openai'), 'chave_recusada:openai');
  const valor = valorDoCarimbo('chave_expirada', new Date('2026-11-24T12:00:00Z'));
  assertEquals(valor, { motivo: 'chave_expirada', em: '2026-11-24T12:00:00.000Z' });
  assertEquals(lerCarimbo(valor), valor);
  assertEquals(lerCarimbo(null), null);
  assertEquals(lerCarimbo({ motivo: 'sem_permissao', em: 'x' }), null);
  assertEquals(rotuloDoCarimbo(valor), 'Chave expirada');
  assertEquals(rotuloDoCarimbo({ motivo: 'chave_invalida', em: 'x' }), 'Chave recusada');
  assertStringIncludes(fraseDoCarimbo('openai', valor), 'expirou');
  assertEquals([provedorDoSegredo('OPENAI_API_KEY'), provedorDoSegredo('ANTHROPIC_API_KEY'), provedorDoSegredo('XAI_API_KEY'), provedorDoSegredo('ZERNIO_API_KEY')], ['openai', 'anthropic', 'xai', null]);
});

Deno.test('salvar ou apagar chave de IA apaga o carimbo; outra chave não mexe nele', async () => {
  const apagadas: string[] = [];
  const apagar = (key: string) => {
    apagadas.push(key);
    return Promise.resolve({ error: null });
  };
  assertEquals(await esquecerCarimboDoSegredo('OPENAI_API_KEY', apagar), true);
  assertEquals(await esquecerCarimboDoSegredo('ANTHROPIC_API_KEY', apagar), true);
  assertEquals(await esquecerCarimboDoSegredo('ZERNIO_API_KEY', apagar), false);
  assertEquals(apagadas, ['chave_recusada:openai', 'chave_recusada:anthropic']);
  // o banco falhou: a chave já foi salva, então não lança
  assertEquals(await esquecerCarimboDoSegredo('XAI_API_KEY', () => Promise.reject(new Error('fora'))), true);
});

Deno.test('revisão: conta sem crédito não é chave recusada; máscara da xAI sai do registro', () => {
  assertEquals(motivoDaRecusa(403, '{"error":"Your team has no credits. Purchase credits at console.x.ai"}'), null);
  assertEquals(motivoDaRecusa(403, '{"error":"You have reached your spending limit"}'), null);
  const xai = semChave('{"error":"Incorrect API key provided: xa***yz. You can obtain an API key from https://console.x.ai."}');
  assert(!xai.includes('xa***yz'), xai);
});
