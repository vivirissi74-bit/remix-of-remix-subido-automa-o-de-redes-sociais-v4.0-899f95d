import { assertEquals } from 'jsr:@std/assert@1';
import { destinoDoConvite } from '../../functions/invite-user/destino.ts';

Deno.test('convite leva para a tela de senha do site de quem convidou', () => {
  assertEquals(
    destinoDoConvite('https://minha-marca.lovable.app', null),
    'https://minha-marca.lovable.app/nova-senha',
  );
});

Deno.test('domínio próprio só vale quando é o site publicado', () => {
  assertEquals(
    destinoDoConvite('https://app.marca.com.br', 'https://app.marca.com.br'),
    'https://app.marca.com.br/nova-senha',
  );
  assertEquals(destinoDoConvite('https://outro-site.com', 'https://app.marca.com.br'), 'https://app.marca.com.br/nova-senha');
  assertEquals(destinoDoConvite('https://outro-site.com', null), null);
});

Deno.test('servidor local não ganha do site publicado', () => {
  assertEquals(
    destinoDoConvite('http://127.0.0.1:8082', 'https://app.marca.com.br'),
    'https://app.marca.com.br/nova-senha',
  );
});

Deno.test('só com servidor local, o convite volta para ele', () => {
  assertEquals(destinoDoConvite('http://127.0.0.1:8082', 'http://127.0.0.1:8082'), 'http://127.0.0.1:8082/nova-senha');
  assertEquals(destinoDoConvite('http://localhost:8082', null), 'http://localhost:8082/nova-senha');
});

Deno.test('sem origem e sem site, não inventa endereço', () => {
  assertEquals(destinoDoConvite(null, null), null);
  assertEquals(destinoDoConvite(null, 'lixo'), null);
});
