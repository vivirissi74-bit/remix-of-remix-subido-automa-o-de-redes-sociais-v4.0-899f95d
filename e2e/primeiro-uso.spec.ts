import { expect, test, type Page } from "@playwright/test";

import { collectPageErrors, gotoAndExpectHeading } from "./helpers";

// Vídeos de primeiro uso (docs/videos-primeiro-uso.md, L5): o modal abre sozinho
// para o admin novo, e os passos dos dois roteiros existem na tela de verdade.
// Regra da casa: nada aqui gasta nem grava. Os sinais de "nunca usou", "nunca
// viu" e "vídeo no ar" são simulados por rota, e a gravação do visto é
// interceptada (o metadado da conta de teste não muda). O roteiro do vídeo para
// no diálogo de confirmação do custo e clica em Cancelar; uma rota bloqueia
// qualquer ação que gasta, antes de ela sair.

const INSTAGRAM = "https://www.instagram.com/p/C0exemplo123/";
const MODELO = "primeiro-uso-modelo-de-referencia";
const VIDEO = "primeiro-uso-video-com-ia";

/** O vídeo de primeiro uso está (ou não) no ar. */
async function videoNoAr(page: Page, noAr: boolean) {
  await page.route("**/tutoriais/primeiro-uso/*", (route) =>
    noAr
      ? route.fulfill({ status: 200, contentType: "video/mp4", body: "" })
      : route.fulfill({ status: 404, contentType: "text/html", body: "" }),
  );
}

interface Conta {
  /** quantas linhas a pessoa já criou na ferramenta (0 = nunca usou) */
  usou?: number;
  /** marca de visto que o servidor devolve no metadado */
  viu?: "modelo-de-referencia" | "video-com-ia";
}

/**
 * Os sinais da conta de teste, simulados: a contagem da ferramenta e as marcas
 * de visto no metadado. A gravação do visto (PUT) fica guardada aqui, não no Auth.
 */
async function conta(
  page: Page,
  tabela: "reference_models" | "director_jobs",
  { usou = 0, viu }: Conta = {},
) {
  const gravado: Record<string, unknown>[] = [];
  let ultimo: unknown = null;
  await page.route(`**/rest/v1/${tabela}*`, (route) =>
    route.request().method() === "HEAD"
      ? route.fulfill({
          status: 200,
          headers: {
            "content-range": `*/${usou}`,
            "access-control-expose-headers": "Content-Range",
          },
          body: "",
        })
      : route.fallback(),
  );
  await page.route("**/auth/v1/user*", async (route) => {
    const req = route.request();
    if (req.method() === "PUT") {
      gravado.push(req.postDataJSON() as Record<string, unknown>);
      return route.fulfill({ json: ultimo ?? {} });
    }
    const resposta = await route.fetch();
    const user = (await resposta.json()) as { user_metadata?: Record<string, unknown> };
    user.user_metadata ??= {};
    for (const chave of Object.keys(user.user_metadata)) {
      if (chave.startsWith("tutorial_")) delete user.user_metadata[chave];
    }
    if (viu) {
      user.user_metadata[`tutorial_${viu}`] = { visto_em: new Date().toISOString(), como: "pulou" };
    }
    ultimo = user;
    return route.fulfill({ response: resposta, json: user });
  });
  return gravado;
}

/** A conta de teste é admin (README): sem Ajustes no menu, falha em vez de pular. */
async function esperarAdmin(page: Page) {
  await expect(page.getByRole("link", { name: "Ajustes" })).toBeVisible({ timeout: 15_000 });
}

/** Espera o app perguntar se o vídeo está no ar: só então o "não abriu" prova algo. */
function perguntaDoVideo(page: Page) {
  return page.waitForRequest(
    (r) => r.method() === "HEAD" && r.url().includes("/tutoriais/primeiro-uso/"),
    { timeout: 15_000 },
  );
}

test("primeiro uso: o modal de modelos abre no Criar, mostra passos e guia, Pular grava e não reabre", async ({
  page,
}) => {
  const errors = collectPageErrors(page);
  await videoNoAr(page, true);
  const gravado = await conta(page, "reference_models");
  await gotoAndExpectHeading(page, "/", /./);
  await esperarAdmin(page);
  // pelo menu, como no roteiro: [Criar]
  await page.getByRole("link", { name: "Criar" }).first().click();
  await page.waitForURL((url) => url.pathname === "/criar");

  const modal = page.getByTestId(MODELO);
  await expect(modal).toBeVisible({ timeout: 15_000 });
  await expect(modal.getByRole("heading", { name: "Modelos e links de post" })).toBeVisible();
  const passos = modal.getByRole("list", { name: "Passo a passo" });
  for (const rotulo of [
    "Usar só como assunto",
    "Criar um modelo a partir deste link",
    "Biblioteca › Modelos",
    "Criar com este modelo",
  ]) {
    await expect(passos).toContainText(rotulo);
  }
  await expect(modal).toContainText("Para fazer isso você precisa");
  await modal.getByText("Outros links: onde colar um link no app").click();
  await expect(modal).toContainText("Desempenho › Concorrentes");

  await modal.getByRole("button", { name: "Pular" }).click();
  await expect(modal).toBeHidden();
  await expect.poll(() => gravado.length).toBeGreaterThan(0);
  expect(JSON.stringify(gravado[0])).toContain("tutorial_modelo-de-referencia");
  expect(JSON.stringify(gravado[0])).toContain('"como":"pulou"');

  // na mesma aba, ir e voltar não reabre (o servidor simulado ainda diz "nunca viu")
  await page.getByRole("link", { name: "Vídeos" }).first().click();
  await page.waitForURL((url) => url.pathname.startsWith("/videos"));
  await page.getByRole("link", { name: "Criar" }).first().click();
  await page.waitForURL((url) => url.pathname === "/criar");
  await page.waitForTimeout(1500);
  await expect(modal).toHaveCount(0);
  expect(errors.filter((e) => !/tutoriais\/primeiro-uso/.test(e))).toHaveLength(0);
});

test("primeiro uso: Esc também fecha e grava o visto", async ({ page }) => {
  await videoNoAr(page, true);
  const gravado = await conta(page, "reference_models");
  await gotoAndExpectHeading(page, "/criar", "Criar conteúdo");
  await esperarAdmin(page);
  const modal = page.getByTestId(MODELO);
  await expect(modal).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();
  await expect.poll(() => gravado.length).toBeGreaterThan(0);
});

test("primeiro uso: sem o vídeo no ar, o modal não abre", async ({ page }) => {
  await videoNoAr(page, false);
  await conta(page, "reference_models");
  const pergunta = perguntaDoVideo(page);
  await gotoAndExpectHeading(page, "/criar", "Criar conteúdo");
  await esperarAdmin(page);
  await pergunta;
  await page.waitForTimeout(500);
  await expect(page.getByTestId(MODELO)).toHaveCount(0);
});

test("primeiro uso: quem já criou um modelo não vê o modal", async ({ page }) => {
  await videoNoAr(page, true);
  await conta(page, "reference_models", { usou: 1 });
  const pergunta = perguntaDoVideo(page);
  await gotoAndExpectHeading(page, "/criar", "Criar conteúdo");
  await esperarAdmin(page);
  await pergunta;
  await page.waitForTimeout(500);
  await expect(page.getByTestId(MODELO)).toHaveCount(0);
});

test("primeiro uso: quem já viu (marca no servidor) não vê de novo", async ({ page }) => {
  await videoNoAr(page, true);
  await conta(page, "reference_models", { viu: "modelo-de-referencia" });
  const pergunta = perguntaDoVideo(page);
  await gotoAndExpectHeading(page, "/criar", "Criar conteúdo");
  await esperarAdmin(page);
  await pergunta;
  await page.waitForTimeout(500);
  await expect(page.getByTestId(MODELO)).toHaveCount(0);
});

test("primeiro uso: quem não é admin não vê o modal nem Ajustes", async ({ page }) => {
  await videoNoAr(page, true);
  await conta(page, "reference_models");
  // papel comum: a conta de teste passa por usuário (sem cair no primeiro acesso)
  await page.route("**/rest/v1/user_roles*", (route) =>
    route.fulfill({ json: [{ role: "user" }] }),
  );
  await gotoAndExpectHeading(page, "/criar", "Criar conteúdo");
  await page.waitForTimeout(2500);
  await expect(page.getByTestId(MODELO)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ajustes" })).toHaveCount(0);
});

test("primeiro uso: o modal de vídeo abre em Vídeos, grava o visto e o rodapé leva ao próximo passo", async ({
  page,
}) => {
  await videoNoAr(page, true);
  const gravado = await conta(page, "director_jobs");
  await gotoAndExpectHeading(page, "/videos", "Vídeos");
  await esperarAdmin(page);

  const modal = page.getByTestId(VIDEO);
  await expect(modal).toBeVisible({ timeout: 15_000 });
  const passos = modal.getByRole("list", { name: "Passo a passo" });
  for (const rotulo of [
    "Gerar novo vídeo",
    "Pôr uma referência",
    "Sem narração",
    "Gerar cena 1",
    "Adicionar cena",
  ]) {
    await expect(passos).toContainText(rotulo);
  }
  // o navy é o próximo passo ou, sem o Replicate, "Conectar o Replicate"
  const proximo = modal.getByRole("button", {
    name: /Criar meu primeiro vídeo|Conectar o Replicate/,
  });
  await expect(proximo).toBeVisible({ timeout: 15_000 });
  if ((await proximo.textContent())?.includes("Criar meu primeiro vídeo")) {
    await proximo.click();
    await page.waitForURL((url) => url.pathname.startsWith("/videos/novo"));
  } else {
    await modal.getByRole("button", { name: "Pular" }).click();
  }
  await expect(modal).toBeHidden();
  await expect.poll(() => gravado.length).toBeGreaterThan(0);
  expect(JSON.stringify(gravado[0])).toContain("tutorial_video-com-ia");
});

test("roteiro do modelo: o link colado no Criar oferece as duas saídas, e a leitura pede confirmação", async ({
  page,
}) => {
  await videoNoAr(page, false);
  await gotoAndExpectHeading(page, "/criar", "Criar conteúdo");
  await page.getByRole("textbox", { name: "Tema da peça" }).fill(INSTAGRAM);
  const faixa = page.getByTestId("criar-link-referencia");
  await expect(faixa).toBeVisible({ timeout: 15_000 });
  await expect(faixa).toContainText("Usar só como assunto");
  // sem o Treg, a faixa troca a leitura por "Conectar o Treg" e os prints
  await expect(faixa).toContainText(
    /Criar um modelo a partir deste link|Conectar o Treg|Enviar os prints dos slides/,
    { timeout: 15_000 },
  );
  const criarModelo = faixa.getByTestId("criar-modelo-do-link");
  if (await criarModelo.isVisible().catch(() => false)) {
    await criarModelo.click();
    const leitura = page.getByRole("alertdialog", { name: "Ler este post pelo Treg?" });
    await expect(leitura.getByRole("button", { name: "Ler e analisar" })).toBeVisible();
    // para aqui: ler o post pelo Treg gasta
    await leitura.getByRole("button", { name: "Cancelar" }).click();
    await expect(leitura).toBeHidden();
  }
  await expect(page.getByRole("button", { name: /^Gerar/ })).toBeVisible();
});

test("roteiro do modelo: Biblioteca › Modelos leva ao Criar com o modelo, sem o modal", async ({
  page,
}) => {
  await videoNoAr(page, true);
  await conta(page, "reference_models");
  await gotoAndExpectHeading(page, "/modelos", "Modelos");
  const botao = page.getByTestId("criar-com-modelo").first();
  test.skip(
    !(await botao.isVisible({ timeout: 5_000 }).catch(() => false)),
    "sem modelo pronto nesta instância",
  );
  await expect(botao).toHaveText(/Criar com este modelo/);
  await botao.click();
  await page.waitForURL((url) => url.pathname === "/criar" && url.searchParams.has("modelo"));
  await page.waitForTimeout(1500);
  // quem chega com um modelo já está usando um: o V1 não abre
  await expect(page.getByTestId(MODELO)).toHaveCount(0);
});

test("roteiro do vídeo: do hub até a confirmação do custo, sem gerar", async ({ page }) => {
  await videoNoAr(page, false);
  // bloqueia antes de sair qualquer ação que gasta; ler modelos e afins passa
  const bloqueados: string[] = [];
  const GASTA = new Set(["linha_criar", "linha_cena", "linha_corrigir", "linha_continuar"]);
  await page.route("**/functions/v1/video-remake", (route) => {
    const req = route.request();
    if (req.method() !== "POST") return route.fallback();
    const acao = (req.postDataJSON() as { action?: string } | null)?.action ?? "";
    if (!GASTA.has(acao)) return route.fallback();
    bloqueados.push(acao);
    return route.abort();
  });

  await gotoAndExpectHeading(page, "/videos", "Vídeos");
  await page
    .getByRole("link", { name: /Gerar novo vídeo/ })
    .first()
    .click();
  await page.waitForURL((url) => url.pathname.startsWith("/videos/novo"));
  const tenho = page.getByTestId("hub-tenho-idea");
  await expect(tenho).toContainText("Só a ideia");
  await tenho.click();
  const quero = page.getByTestId("hub-quero-scenes");
  await expect(quero).toContainText("Vídeo de cenas");
  await quero.click();
  const continuar = page.getByTestId("hub-continuar");
  const trava = page.getByTestId("hub-trava");
  await expect(continuar.or(trava)).toBeVisible({ timeout: 15_000 });
  test.skip(await trava.isVisible(), "falta conectar o Replicate nesta instância");
  await expect(continuar).toContainText("Continuar");
  await continuar.click();

  const form = page.getByTestId("linha-cena-form");
  await expect(form).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("referencia-abrir")).toContainText("Pôr uma referência");
  await expect(form.getByRole("button", { name: "Escrever a cena" })).toBeVisible();
  await form.getByRole("radio", { name: /^Sem narração/ }).click();
  await page
    .getByTestId("linha-pedido")
    .fill("Uma xícara de café na mesa, a luz da manhã entrando.");

  const gerar = page.getByTestId("linha-gerar");
  await expect(gerar).toHaveText("Gerar cena 1");
  // modelos e estimativa chegam depois do campo: espera antes de decidir
  await expect(gerar)
    .toBeEnabled({ timeout: 15_000 })
    .catch(() => undefined);
  test.skip(await gerar.isDisabled(), "Gerar cena 1 travado nesta instância (conexão ou teto)");
  await gerar.click();
  const confirmacao = page.getByRole("alertdialog", { name: "Gerar a cena 1?" });
  await expect(confirmacao).toBeVisible();
  await expect(confirmacao).toContainText(/Custa até|Sem estimativa de custo/);
  await confirmacao.getByRole("button", { name: "Cancelar" }).click();
  await expect(confirmacao).toBeHidden();
  expect(bloqueados).toHaveLength(0);
});
