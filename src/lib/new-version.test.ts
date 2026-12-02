import { describe, expect, it } from "vitest";

import { isNewVersion, mainScriptOf } from "./new-version";

describe("aviso de versão nova", () => {
  it("acha o arquivo principal no HTML publicado", () => {
    expect(mainScriptOf('<script type="module" src="/assets/index-DtkvwWtM.js"></script>')).toBe(
      "assets/index-DtkvwWtM.js",
    );
    expect(mainScriptOf("<html><body>manutenção</body></html>")).toBeNull();
  });

  it("só avisa quando os dois lados são conhecidos e diferentes", () => {
    expect(isNewVersion("assets/index-AAA.js", "assets/index-BBB.js")).toBe(true);
    expect(isNewVersion("assets/index-AAA.js", "assets/index-AAA.js")).toBe(false);
    // desenvolvimento (sem hash) e resposta sem o arquivo não pedem recarga
    expect(isNewVersion(null, "assets/index-BBB.js")).toBe(false);
    expect(isNewVersion("assets/index-AAA.js", null)).toBe(false);
  });
});
