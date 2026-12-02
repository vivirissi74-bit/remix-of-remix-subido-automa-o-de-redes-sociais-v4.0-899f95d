/**
 * Exceções de hoje às fitness functions (eslint.config.js, L6, 21/11/2026).
 * Cada arquivo com o motivo. A lista só pode diminuir: arquivo novo nasce dentro
 * das regras, e quem mexe num arquivo da lista aproveita para tirá-lo daqui.
 * O assistente cumpre as regras (lote 21); fica só o hook do chat, que mora na
 * pasta do painel.
 */
export const FITNESS_EXCECOES = {
  clienteNaTela: [
    {
      arquivo: "src/components/assistant/use-assistant-chat.ts",
      motivo:
        "hook do chat do assistente mora na pasta do painel (pedaço próprio, carregado sob demanda); mover para src/hooks na próxima mudança do assistente",
    },
    {
      arquivo: "src/components/ai-role-grid.tsx",
      motivo:
        "componente que chama o banco direto (anterior à regra); mover a leitura para um hook",
    },
    { arquivo: "src/components/app-sidebar.tsx", motivo: "Sair: supabase.auth.signOut" },
    {
      arquivo: "src/components/biblioteca/piece-tile.tsx",
      motivo:
        "componente que chama o banco direto (anterior à regra); mover a leitura para um hook",
    },
    {
      arquivo: "src/components/brand/brand-kit-form.tsx",
      motivo:
        "componente que chama o banco direto (anterior à regra); mover a leitura para um hook",
    },
    {
      arquivo: "src/components/brand/brand-source-tiles.tsx",
      motivo:
        "componente que chama o banco direto (anterior à regra); mover a leitura para um hook",
    },
    {
      arquivo: "src/components/brand/design-system-paths.tsx",
      motivo:
        "componente que chama o banco direto (anterior à regra); mover a leitura para um hook",
    },
    {
      arquivo: "src/components/brand/unsaved-guard.tsx",
      motivo:
        "componente que chama o banco direto (anterior à regra); mover a leitura para um hook",
    },
    {
      arquivo: "src/components/camadas-status.tsx",
      motivo:
        "componente que chama o banco direto (anterior à regra); mover a leitura para um hook",
    },
    {
      arquivo: "src/components/modelos/slot-images.tsx",
      motivo:
        "componente que chama o banco direto (anterior à regra); mover a leitura para um hook",
    },
    {
      arquivo: "src/components/task-watcher.tsx",
      motivo:
        "componente que chama o banco direto (anterior à regra); mover a leitura para um hook",
    },
    {
      arquivo: "src/components/video/remake-voice-choice.tsx",
      motivo:
        "componente que chama o banco direto (anterior à regra); mover a leitura para um hook",
    },
    {
      arquivo: "src/components/video/scene-edit.tsx",
      motivo:
        "componente que chama o banco direto (anterior à regra); mover a leitura para um hook",
    },
    {
      arquivo: "src/components/voices/voice-select.tsx",
      motivo:
        "componente que chama o banco direto (anterior à regra); mover a leitura para um hook",
    },
    {
      arquivo: "src/routes/_app/modelos.tsx",
      motivo:
        "componente que chama o banco direto (anterior à regra); mover a leitura para um hook",
    },
    {
      arquivo: "src/routes/login.tsx",
      motivo: "tela de entrar: supabase.auth (login, cadastro, recuperar senha)",
    },
    { arquivo: "src/routes/nova-senha.tsx", motivo: "troca de senha: supabase.auth" },
  ],
  chaveLiteral: [
    {
      arquivo: "src/components/ai-role-grid.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/components/app-sidebar.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/components/avatars/avatar-builder.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/components/camadas-slide.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/components/camadas-status.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/components/conexao-trava.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/components/market/competitors-dialog.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/components/modelos/slot-images.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/components/setup/step-publish.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/components/video/job-card.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/components/video/production-studio.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/components/video/scene-edit.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/components/video/video-parado-aviso.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/components/voices/voice-builder.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-account-formats.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-app-settings.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-automation.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-avatars.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-brand-autopilot.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-channels.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-conexao.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-connection-refresh.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-context-items.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-cotacao.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-dashboard-setup.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-dashboard-suggestions.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-dashboard-week.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-db-disk.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-delete-content.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-edit-slide.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-heygen-studio.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-higgsfield.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-instance-health.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-is-admin.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-linha-do-tempo.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-market.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-mcp-tokens.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-niche-templates.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-onboarding.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-primeiro-uso.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-provider-credits.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-published-posts.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-reference-models.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-referencia-de-video.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-retomar-fotos.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-retomar-inteiros.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-roteiro-pedidos.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-rss.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-secrets.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-site-da-marca.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-storage-overview.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-storage.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-tirar-slide.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-tone-gate.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-users-admin.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-versioned-brand.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-video-edit-badges.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-video-edit.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-video-remake.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-voices.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/hooks/use-zernio.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/lib/thumbs.ts",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/routes/_app/config.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/routes/_app/marca/vozes.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/routes/_app/videos/$jobId.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
    {
      arquivo: "src/routes/login.tsx",
      motivo:
        "chave escrita à mão antes da camada de dados; migrar para uma fábrica de src/queries",
    },
  ],
  intervaloFixo: [
    {
      arquivo: "src/components/video/production-studio.tsx",
      motivo: "renova a URL assinada do vídeo antes de vencer (não lê o banco)",
    },
    {
      arquivo: "src/hooks/use-cotacao.ts",
      motivo: "dólar do dia (PTAX): 3 h, uma chamada leve por aba",
    },
    {
      arquivo: "src/hooks/use-provider-credits.ts",
      motivo: "saldo dos provedores: 5 min, só admin com o cartão de créditos montado",
    },
    {
      arquivo: "src/hooks/use-zernio.ts",
      motivo: "métricas das redes: 15 min, só com o painel de redes montado",
    },
  ],
  canalProprio: [],
};
