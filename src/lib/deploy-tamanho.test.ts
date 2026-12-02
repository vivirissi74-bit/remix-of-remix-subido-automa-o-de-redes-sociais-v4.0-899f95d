// O deploy de uma edge function pelo Lovable sobe a pasta da função mais todo o
// `supabase/functions/_shared/` (testes inclusos) e recusa acima de ~4,5 MB
// ("too large to deploy"). Esta checagem segura a folga e barra teste na pasta.
import { readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const FUNCOES = resolve(__dirname, "../../supabase/functions");
const LIMITE_BYTES = 4_000_000;

function arquivos(dir: string): string[] {
  const achados: string[] = [];
  for (const nome of readdirSync(dir)) {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) achados.push(...arquivos(caminho));
    else achados.push(caminho);
  }
  return achados;
}

const soma = (lista: string[]) => lista.reduce((t, f) => t + statSync(f).size, 0);

describe("tamanho do deploy das edge functions", () => {
  const shared = arquivos(join(FUNCOES, "_shared"));

  it("nenhum teste Deno fica em supabase/functions", () => {
    const testes = arquivos(FUNCOES).filter((f) => /_test\.ts$/.test(f));
    expect(
      testes.map((f) => f.slice(FUNCOES.length + 1)),
      "Teste Deno não pode ficar em supabase/functions: o deploy do Lovable sobe esses arquivos e estoura o limite de tamanho. Mova o arquivo para supabase/tests/, com o mesmo caminho relativo (git mv), e ajuste os imports.",
    ).toEqual([]);
  });

  it("cada função mais o _shared fica abaixo de 4.000.000 bytes", () => {
    const sharedBytes = soma(shared);
    const estouro: string[] = [];
    for (const nome of readdirSync(FUNCOES)) {
      const dir = join(FUNCOES, nome);
      if (nome === "_shared" || !statSync(dir).isDirectory()) continue;
      const total = soma(arquivos(dir)) + sharedBytes;
      if (total > LIMITE_BYTES) estouro.push(`${nome}: ${total} bytes`);
    }
    expect(
      estouro,
      "Função mais _shared passou de 4.000.000 bytes e o deploy do Lovable vai recusar (limite ~4,5 MB). Tire peso: teste vai para supabase/tests/, código só de uma função sai do _shared/, dado grande vira linha de banco.",
    ).toEqual([]);
  });
});
