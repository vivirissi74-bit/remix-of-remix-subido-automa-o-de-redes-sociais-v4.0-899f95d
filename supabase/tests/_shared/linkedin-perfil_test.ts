import { assertEquals } from 'jsr:@std/assert@1';
import { linkedinSlug, perfilDoLinkedinDaConta } from '../../functions/_shared/linkedin-perfil.ts';

Deno.test('perfil pela conta do Zernio: vanityName, depois profileUrl', () => {
  assertEquals(
    perfilDoLinkedinDaConta({
      platform: 'linkedin',
      profileUrl: 'https://www.linkedin.com/in/outro/',
      metadata: { profileData: { extraData: { vanityName: 'samuel-fadanelli-746703177' } } },
    }),
    'samuel-fadanelli-746703177',
  );
  assertEquals(
    perfilDoLinkedinDaConta({ account: { platform: 'linkedin', profileUrl: 'https://br.linkedin.com/in/maria-s' } }),
    'maria-s',
  );
});

Deno.test('perfil pela conta do Zernio: empresa, outra rede e campos que não servem dão null', () => {
  assertEquals(perfilDoLinkedinDaConta({ platform: 'linkedin', profileUrl: 'https://www.linkedin.com/company/acme/' }), null);
  assertEquals(perfilDoLinkedinDaConta({ platform: 'tiktok', profileUrl: 'https://www.tiktok.com/@x' }), null);
  assertEquals(perfilDoLinkedinDaConta({ platform: 'linkedin', username: 'maria-s', platformUserId: 'abc123' }), null);
  assertEquals(perfilDoLinkedinDaConta([]), null);
});

Deno.test('linkedinSlug: endereço, nome e recusas', () => {
  assertEquals(linkedinSlug('https://www.linkedin.com/in/maria-s/?utm=1'), 'maria-s');
  assertEquals(linkedinSlug('maria-s'), 'maria-s');
  assertEquals(linkedinSlug('https://linkedin.com.evil.com/in/maria'), null);
  assertEquals(linkedinSlug('Maria Silva'), null);
});
