import { expect, test } from "@playwright/test";

import { collectPageErrors } from "./helpers";

// Fluxo de configuração (passos e Conexões) e erro de chave nas integrações.
// Nada aqui grava dados: o fluxo abre em `?preview=1` (só visual, sem leitura
// da marca) e a chave enviada é inválida de propósito — o servidor recusa.

// App neutro (F4, 22/11/2026): sem leitura da marca, o fluxo é Conexões → Criar →
// Publicar. Os passos gravados 2 e 3 (a leitura) são pulados para o Criar.
test("o fluxo tem 3 passos e o passo antigo da marca abre no Criar", async ({ page }) => {
  const errors = collectPageErrors(page);
  await page.goto("/onboarding?preview=1&passo=2");
  const flow = page.getByTestId("setup-flow");
  await expect(flow).toBeVisible({ timeout: 20_000 });
  const passos = flow.getByRole("list", { name: /Passos da configuração/ }).getByRole("listitem");
  await expect(passos).toHaveCount(3);
  await expect(flow.getByRole("heading", { name: "Criar", level: 1 })).toBeVisible();
  await expect(flow.getByText(/Sua marca|Marca pronta/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("passo 1 · conta conectada em outra aba atualiza o fluxo sem sair do passo", async ({
  page,
  context,
}) => {
  await page.goto("/onboarding?preview=1&passo=1");
  await expect(page).toHaveURL(/\/onboarding/, { timeout: 20_000 });
  const conectar = page.getByRole("button", { name: "Conectar Instagram" });
  test.skip(!(await conectar.isVisible().catch(() => false)), "Zernio sem chave nesta conta");

  // a aba de retorno do Zernio, aberta pelo app como na autorização real
  const popup = context.waitForEvent("page");
  await page.evaluate(() =>
    window.open("/conectado?connected=instagram&username=teste_e2e", "_blank"),
  );
  await (await popup).waitForEvent("close", { timeout: 10_000 });

  await expect(page.getByText("Instagram conectado")).toBeVisible();
  await expect(page).toHaveURL(/\/onboarding\?preview=1&passo=1/);
});

test("chave inválida mostra o erro dentro do modal, em português", async ({ page }) => {
  await page.goto("/config?integracao=replicate");
  await expect(page).toHaveURL(/\/config/, { timeout: 20_000 });
  const campo = page.getByLabel("Token de API");
  await expect(campo).toBeVisible({ timeout: 15_000 });
  await campo.fill("token-invalido");
  await page.getByRole("button", { name: /^(Conectar|Substituir)$/ }).click();

  const erro = page.getByRole("alert");
  await expect(erro).toBeVisible({ timeout: 15_000 });
  await expect(erro).not.toContainText(/error|invalid|failed|status/i);
  await expect(page).toHaveURL(/\/config/);
});
