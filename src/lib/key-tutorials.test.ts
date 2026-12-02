import { existsSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { INTEGRATION_BY_ID, type IntegrationId } from "@/lib/integrations";
import {
  abreTutorialSozinho,
  CONECTOR_TUTORIAL,
  partesDoPasso,
  passoSemMarca,
  duracaoDoTutorial,
  KEY_TUTORIALS,
  tutorialPoster,
  tutorialVideo,
} from "@/lib/key-tutorials";

const publico = (caminho: string) => join(process.cwd(), "public", caminho);
const entradas = Object.entries(KEY_TUTORIALS) as [
  IntegrationId,
  NonNullable<(typeof KEY_TUTORIALS)[IntegrationId]>,
][];

describe("vídeos de como pegar a chave", () => {
  it.each(entradas)("%s: vídeo e capa existem e são leves", (id) => {
    for (const arquivo of [tutorialVideo(id), tutorialPoster(id)]) {
      expect(existsSync(publico(arquivo)), arquivo).toBe(true);
    }
    // vai no repositório e em todo remix: vídeo acima de 6 MB pede outra compressão
    expect(statSync(publico(tutorialVideo(id))).size).toBeLessThan(6 * 1024 * 1024);
  });

  it.each(entradas)("%s: provedor que pede chave, com site e passos", (id, tutorial) => {
    const item = INTEGRATION_BY_ID[id];
    expect(item.kind).toBe("key");
    expect(item.keyUrl).toBeTruthy();
    expect(tutorial.passos.length).toBeGreaterThanOrEqual(3);
    expect(tutorial.segundos).toBeGreaterThan(0);
  });

  it("os passos por escrito são as legendas do vídeo", async () => {
    // a fonte da composição fica em scripts/ (fora do app); o caminho em variável
    // evita que o bundler tente resolver
    const caminho = join(process.cwd(), "scripts", "tutoriais", "provedores.mjs");
    const { PROVEDORES } = (await import(/* @vite-ignore */ caminho)) as {
      PROVEDORES: Record<string, { passos: string[] }>;
    };
    expect(Object.keys(PROVEDORES).sort()).toEqual(entradas.map(([id]) => id).sort());
    for (const [id, tutorial] of entradas) {
      expect(tutorial.passos, id).toEqual(PROVEDORES[id].passos);
    }
  });

  it("a duração dita na tela é a do vídeo", async () => {
    const caminho = join(process.cwd(), "scripts", "tutoriais", "linha.mjs");
    const { DURACAO } = (await import(/* @vite-ignore */ caminho)) as { DURACAO: number };
    for (const [id, tutorial] of entradas) expect(tutorial.segundos, id).toBe(DURACAO);
  });

  it("conector do Claude: vídeo, capa, passos e duração iguais aos do vídeo", async () => {
    const id = CONECTOR_TUTORIAL.arquivo;
    for (const arquivo of [tutorialVideo(id), tutorialPoster(id)]) {
      expect(existsSync(publico(arquivo)), arquivo).toBe(true);
    }
    expect(statSync(publico(tutorialVideo(id))).size).toBeLessThan(6 * 1024 * 1024);
    const dir = join(process.cwd(), "scripts", "tutoriais");
    const { CONECTOR } = (await import(/* @vite-ignore */ join(dir, "conector.mjs"))) as {
      CONECTOR: { id: string; passos: string[] };
    };
    const { DURACAO_CONECTOR } = (await import(/* @vite-ignore */ join(dir, "linha.mjs"))) as {
      DURACAO_CONECTOR: number;
    };
    expect(CONECTOR.id).toBe(id);
    expect([...CONECTOR_TUTORIAL.passos]).toEqual(CONECTOR.passos);
    expect(CONECTOR_TUTORIAL.segundos).toBe(DURACAO_CONECTOR);
  });

  it("abre o vídeo sozinho só sem chave salva, e espera as chaves carregarem", () => {
    const base = { temVideo: true, carregando: false, erro: false, chaveSalva: false };
    expect(abreTutorialSozinho(base)).toBe(true);
    // com a chave salva, a pessoa veio trocar ou desconectar
    expect(abreTutorialSozinho({ ...base, chaveSalva: true })).toBe(false);
    // sem vídeo para o provedor, segue como antes
    expect(abreTutorialSozinho({ ...base, temVideo: false })).toBe(false);
    // ainda carregando: decide depois
    expect(abreTutorialSozinho({ ...base, carregando: true })).toBeNull();
    // sem saber se há chave: não abre
    expect(abreTutorialSozinho({ ...base, erro: true })).toBe(false);
    // já começou a colar enquanto carregava: não abre por cima
    expect(abreTutorialSozinho({ ...base, carregando: true, digitou: true })).toBe(false);
    expect(abreTutorialSozinho({ ...base, digitou: true })).toBe(false);
  });

  it("separa o que vai em destaque nos passos", () => {
    expect(partesDoPasso("Entre em [platform.openai.com] e abra [API keys]")).toEqual([
      { texto: "Entre em ", destaque: false },
      { texto: "platform.openai.com", destaque: true },
      { texto: " e abra ", destaque: false },
      { texto: "API keys", destaque: true },
    ]);
    expect(passoSemMarca("Cole no app e clique em [Conectar]")).toBe(
      "Cole no app e clique em Conectar",
    );
    // todo passo tem as marcas fechadas (senão o colchete aparece na tela)
    const todos = [...entradas.flatMap(([, t]) => t.passos), ...CONECTOR_TUTORIAL.passos];
    for (const passo of todos) {
      expect(passo.split("[").length, passo).toBe(passo.split("]").length);
      expect(passoSemMarca(passo), passo).not.toMatch(/[[\]]/);
    }
  });

  it("diz a duração em segundos ou minutos", () => {
    expect(duracaoDoTutorial(45.4)).toBe("45 s");
    expect(duracaoDoTutorial(60)).toBe("1 min");
    expect(duracaoDoTutorial(81)).toBe("1 min 21 s");
  });
});
