import { describe, expect, it } from "vitest";

import {
  fatiasDosArquivos,
  formatarBytes,
  formatarLimite,
  formatarUsado,
  fraseDoBanco,
  ritmoPorDia,
  usoDoBanco,
  type EspacoBruto,
} from "./espaco";

const MB = 1024 ** 2;
const GB = 1024 ** 3;
const agora = new Date("2026-11-07T12:00:00Z").getTime();

const base: EspacoBruto = {
  lido_em: "2026-11-07T12:00:00Z",
  banco_bytes: 54 * MB,
  arquivos_bytes: 1226 * MB,
  categorias: {
    videos: { bytes: 892 * MB, arquivos: 130 },
    versoes: { bytes: 230 * MB, arquivos: 239 },
    pecas: { bytes: 95 * MB, arquivos: 80 },
    marca: { bytes: 3 * MB, arquivos: 9 },
    outros: { bytes: 6 * MB, arquivos: 30 },
  },
  ultimos_7_dias_bytes: 700 * MB,
  primeiro_arquivo_em: "2026-10-26T12:00:00Z",
  videos_falhos: { quantos: 17, bytes: 120 * MB },
};

describe("espaço", () => {
  it("formata como a pessoa lê", () => {
    expect(formatarBytes(0)).toBe("0 MB");
    expect(formatarBytes(1.28 * GB)).toBe("1,28 GB");
    expect(formatarBytes(230 * MB)).toBe("230 MB");
    expect(formatarBytes(12.4 * GB)).toBe("12,4 GB");
    expect(formatarBytes(300 * 1024)).toBe("300 KB");
  });

  it("fatias só dos arquivos, em ordem, sem as vazias (o banco tem linha própria)", () => {
    const f = fatiasDosArquivos(base);
    expect(f.map((x) => x.id)).toEqual(["videos", "versoes", "pecas", "marca", "outros"]);
    expect(f.reduce((s, x) => s + x.parte, 0)).toBeCloseTo(1, 5);
  });

  it("ritmo pela semana; instância nova divide pelos dias que tem", () => {
    expect(ritmoPorDia(base, agora)).toBeCloseTo(100 * MB, 0);
    const nova = { ...base, primeiro_arquivo_em: "2026-11-05T12:00:00Z" };
    expect(ritmoPorDia(nova, agora)).toBeCloseTo(350 * MB, 0);
  });

  it("banco: lê o disco (medido em 09/11: 0,33 GB de 2 GB) e diz quanto sobra", () => {
    const u = usoDoBanco({
      tamanho_bytes: 1.934 * GB,
      disponivel_bytes: 1.606 * GB,
      usado_bytes: 0.328 * GB,
    });
    expect(formatarUsado(u.usado, u.limite)).toBe("0,33 GB");
    expect(formatarLimite(u.limite)).toBe("2 GB");
    expect(fraseDoBanco(u)).toBe("Sobram 1,61 GB.");
  });

  it("banco: perto do fim e cheio dizem o que fazer", () => {
    const perto = usoDoBanco({ tamanho_bytes: 2 * GB, disponivel_bytes: 0.3 * GB, usado_bytes: 0 });
    expect(fraseDoBanco(perto)).toBe("Sobram 307 MB: aumente o espaço no Lovable Cloud.");
    const cheio = usoDoBanco({ tamanho_bytes: 2 * GB, disponivel_bytes: 0, usado_bytes: 0 });
    expect(fraseDoBanco(cheio)).toMatch(/^Banco cheio/);
    expect(formatarLimite(8.1 * GB)).toBe("8 GB");
    expect(formatarLimite(500 * MB)).toBe("500 MB");
  });
});
