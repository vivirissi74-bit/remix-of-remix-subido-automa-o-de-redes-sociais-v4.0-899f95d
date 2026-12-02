import { describe, expect, it } from "vitest";

import { parseVideoCode, videoCode } from "./video-code";

describe("videoCode", () => {
  it("usa os 4 primeiros hex do id, em maiúsculas", () => {
    expect(videoCode("3f9a1c2e-0000-4000-8000-000000000000")).toBe("V-3F9A");
  });
  it("o conector acha o mesmo código no texto da pessoa", () => {
    const code = videoCode("ab12cd34-0000-4000-8000-000000000000");
    expect(parseVideoCode(`edite o vídeo ${code.toLowerCase()}, por favor`)).toBe("ab12");
  });
  it("texto sem código devolve null", () => {
    expect(parseVideoCode("edite o meu vídeo")).toBeNull();
  });
});
