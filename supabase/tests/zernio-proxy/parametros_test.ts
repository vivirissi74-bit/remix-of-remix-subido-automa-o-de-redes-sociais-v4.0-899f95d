import { assertEquals } from "jsr:@std/assert@1";
import { queryDosParametros } from "../../functions/zernio-proxy/parametros.ts";

Deno.test("metricType e breakdown chegam na query do relatório", () => {
  assertEquals(
    queryDosParametros({
      accountId: "conta_123",
      metrics: "reach",
      fromDate: "2026-11-01",
      toDate: "2026-11-30",
      metricType: "time_series",
      breakdown: "media_product_type",
    }),
    {
      accountId: "conta_123",
      metrics: "reach",
      fromDate: "2026-11-01",
      toDate: "2026-11-30",
      metricType: "time_series",
      breakdown: "media_product_type",
    },
  );
});

Deno.test("chave fora da lista, objeto e valor vazio ou longo ficam fora", () => {
  assertEquals(
    queryDosParametros({
      accountId: " conta_123 ",
      "../segredo": "x",
      metrics: { $ne: 1 },
      limit: 10,
      since: "   ",
      until: "x".repeat(201),
    }),
    { accountId: "conta_123", limit: "10" },
  );
  assertEquals(queryDosParametros(null), {});
  assertEquals(queryDosParametros(["a"]), {});
});
