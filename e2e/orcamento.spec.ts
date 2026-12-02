import { expect, test, type Page } from "@playwright/test";

import { gotoAndExpectHeading } from "./helpers";
import { TETO_INICIO_DO_ZERO, TETO_PARADO_60S, TETOS_POR_TELA } from "./orcamento-tetos";

// ---------------------------------------------------------------------------
// Fitness function de velocidade (L6, 21/11/2026, docs/camada-de-dados.md):
// conta os pedidos ao backend (Supabase) de cada tela e falha acima do teto.
// O backend de cada instância é pequeno: o número de pedidos é o que mais pesa.
// Tela nova entra aqui com o seu teto. Só lê: nada aqui grava ou gasta.
// ---------------------------------------------------------------------------

/** Host do backend da instância testada (o mesmo que o app usa). */
const BACKEND = process.env.E2E_BACKEND_HOST ?? process.env.VITE_SUPABASE_URL ?? "supabase.co";

function ehDoBackend(url: string): boolean {
  try {
    const host = new URL(url).host;
    return (
      url.includes(BACKEND) || host.endsWith(".supabase.co") || host.endsWith(".lovable.cloud")
    );
  } catch {
    return false;
  }
}

/** Começa a contar; `parar()` devolve os pedidos ao backend desde então. */
function contarPedidos(page: Page) {
  const urls: string[] = [];
  const ouvir = (req: { url: () => string }) => {
    const url = req.url();
    // só o que custa CPU no backend por tela: banco (REST), funções e auth. O
    // Realtime é um websocket aberto, e o Storage (imagens, URLs assinadas) cresce
    // com o conteúdo, não com o código
    if (ehDoBackend(url) && /\/(rest|functions|auth)\/v1\//.test(url)) urls.push(url);
  };
  page.on("request", ouvir);
  return {
    parar: () => {
      page.off("request", ouvir);
      return urls;
    },
  };
}

/** Espera a rede ficar quieta por `quietoMs` (inclui o que roda logo depois da tela). */
async function esperarQuieto(page: Page, quietoMs = 3000) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(quietoMs);
}

function resumo(urls: string[]): string {
  return urls.map((u) => u.replace(/^https?:\/\/[^/]+/, "").slice(0, 90)).join("\n");
}

test("fitness de velocidade: Início do zero", async ({ page }) => {
  const contador = contarPedidos(page);
  await gotoAndExpectHeading(page, "/", /^(Bom dia|Boa tarde|Boa noite)$/);
  await esperarQuieto(page);
  const pedidos = contador.parar();
  expect(
    pedidos.length,
    `Início do zero fez ${pedidos.length} pedidos (teto ${TETO_INICIO_DO_ZERO}):\n${resumo(pedidos)}`,
  ).toBeLessThanOrEqual(TETO_INICIO_DO_ZERO);
});

for (const tela of TETOS_POR_TELA) {
  test(`fitness de velocidade: trocar para ${tela.href}`, async ({ page }) => {
    await gotoAndExpectHeading(page, "/", /^(Bom dia|Boa tarde|Boa noite)$/);
    await esperarQuieto(page);
    const contador = contarPedidos(page);
    // troca pelo menu, como a pessoa faz (sem recarregar a página)
    await page.locator(`a[href="${tela.href}"]`).first().click();
    await expect(page.getByRole("heading", { name: tela.heading }).first()).toBeVisible({
      timeout: 15_000,
    });
    await esperarQuieto(page);
    const pedidos = contador.parar();
    expect(
      pedidos.length,
      `${tela.href} fez ${pedidos.length} pedidos ao trocar (teto ${tela.teto}):\n${resumo(pedidos)}`,
    ).toBeLessThanOrEqual(tela.teto);
  });
}

test("fitness de velocidade: app parado 60 s sem trabalho", async ({ page }) => {
  test.setTimeout(120_000);
  await gotoAndExpectHeading(page, "/", /^(Bom dia|Boa tarde|Boa noite)$/);
  await esperarQuieto(page, 5000);
  const contador = contarPedidos(page);
  await page.waitForTimeout(60_000);
  const pedidos = contador.parar();
  // sem trabalho: no máximo a batida do motor (4 min) e o sino (5 min) caírem na janela
  expect(
    pedidos.length,
    `parado 60 s fez ${pedidos.length} pedidos:\n${resumo(pedidos)}`,
  ).toBeLessThanOrEqual(TETO_PARADO_60S);
});
