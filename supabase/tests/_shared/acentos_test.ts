import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { devolverAcentos, vocabularioAcentuado } from '../../functions/_shared/acentos.ts';

const core = ['O guia prático da contenção pelo pescoço, com tosa higiênica e água morna.'];

Deno.test('acentos: volta o acento das palavras que o conteúdo da peça tem', () => {
  const vocab = vocabularioAcentuado(core);
  // texto real do job f532a5d9 (12/11/2026)
  assertEquals(devolverAcentos('contencao pelo pescoco', vocab), 'contenção pelo pescoço');
  assertEquals(devolverAcentos('GUIA PRATICO', vocab), 'GUIA PRÁTICO');
  assertEquals(devolverAcentos('Agua morna e tosa higienica', vocab), 'Água morna e tosa higiênica');
});

Deno.test('acentos: palavras comuns e o sufixo -ção, sem tocar ambíguas nem o que já tem acento', () => {
  const vocab = vocabularioAcentuado([]);
  assertEquals(devolverAcentos('Voce tambem nao precisa de hidratacao', vocab), 'Você também não precisa de hidratação');
  assertEquals(devolverAcentos('esta e a opcao', vocab), 'esta e a opção');
  assertEquals(devolverAcentos('já está ótimo', vocab), 'já está ótimo');
  assertEquals(devolverAcentos('SOLUCOES', vocab), 'SOLUÇÕES');
  assertEquals(devolverAcentos('a decisao e a versao nova', vocab), 'a decisão e a versão nova');
});

Deno.test('acentos: não troca palavra curta, -cão, @, endereço nem marca', () => {
  const vocab = vocabularioAcentuado(['Dá para ver: eles têm o quê? Nós e o país do bebê, que contém dê.']);
  assertEquals(
    devolverAcentos('A saude da familia tem que ser cuidada de perto; os pais contem porque o cao bebe agua', vocab),
    'A saúde da família tem que ser cuidada de perto; os pais contem porque o cão bebe água',
  );
  assertEquals(devolverAcentos('balcao, FURACAO, vulcoes e macacao', vocab), 'balcao, FURACAO, vulcoes e macacao');
  assertEquals(
    devolverAcentos('Siga @clinicadocao, site.com/servicos, contato@solucao.com.br', vocab),
    'Siga @clinicadocao, site.com/servicos, contato@solucao.com.br',
  );
  assertEquals(devolverAcentos('so good na PetLandia', vocabularioAcentuado(['Petlândia'])), 'so good na PetLandia');
});
