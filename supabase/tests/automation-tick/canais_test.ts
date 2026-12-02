import { assertEquals } from "jsr:@std/assert@1";

import { canaisDoGatilho } from "../../functions/automation-tick/canais.ts";

Deno.test("automação: família ∩ ligados; com nenhum ligado da família, a família inteira", () => {
  assertEquals(canaisDoGatilho("post_texto", ["linkedin_post", "instagram_carousel"]), ["linkedin_post"]);
  assertEquals(canaisDoGatilho("carrossel", ["instagram_post"]), ["instagram_carousel"]);
  // padrão vazio (sem conta ou Zernio fora): um formato só, não a família inteira
  assertEquals(canaisDoGatilho("post_texto", []), ["linkedin_post"]);
  // contas publicam outra coisa: a família inteira (só as redes do app)
  assertEquals(canaisDoGatilho("post_texto", ["instagram_post"]), ["linkedin_post"]);
  assertEquals(canaisDoGatilho("desconhecida", ["x_post"]), []);
});

Deno.test("automação: X, Threads e Facebook saíram do app; o gatilho antigo não cria peça nelas", () => {
  assertEquals(canaisDoGatilho("post_texto", ["x_post", "threads_post", "facebook_post"]), ["linkedin_post"]);
});
