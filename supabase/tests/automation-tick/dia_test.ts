import { assertEquals } from "jsr:@std/assert@1";

import { inicioDoDiaSaoPaulo } from "../../functions/automation-tick/dia.ts";

Deno.test("inicioDoDiaSaoPaulo: meio do dia em SP volta para 00:00 de SP (03:00 UTC)", () => {
  const r = inicioDoDiaSaoPaulo(new Date("2026-11-19T15:30:00Z"));
  assertEquals(r.toISOString(), "2026-11-19T03:00:00.000Z");
});

Deno.test("inicioDoDiaSaoPaulo: 01:00 UTC ainda é o dia anterior em SP", () => {
  const r = inicioDoDiaSaoPaulo(new Date("2026-11-20T01:00:00Z"));
  assertEquals(r.toISOString(), "2026-11-19T03:00:00.000Z");
});

Deno.test("inicioDoDiaSaoPaulo: exatamente meia-noite de SP é o próprio início", () => {
  const r = inicioDoDiaSaoPaulo(new Date("2026-11-20T03:00:00Z"));
  assertEquals(r.toISOString(), "2026-11-20T03:00:00.000Z");
});

Deno.test("inicioDoDiaSaoPaulo: virada de ano", () => {
  const r = inicioDoDiaSaoPaulo(new Date("2027-01-01T02:59:59Z"));
  assertEquals(r.toISOString(), "2026-12-31T03:00:00.000Z");
});
