# Vídeos "Ver como pegar a chave" e "Ver como conectar"

Vídeos animados feitos com a skill `/brag` (na versão `/brag-slim`) em 19/11/2026, só para o que está no passo Conexões do onboarding:

- **8 vídeos de chave** (24 s): OpenAI, Claude · chave de API, Zernio, Treg, Higgsfield, ElevenLabs, HeyGen, Replicate. Abrem pelo botão "Ver como pegar a chave" no modal da chave.
- **1 vídeo do conector do Claude** (30 s): abre pelo botão "Ver como conectar" no cartão "Claude · conector personalizado".

O console do provedor (e o claude.ai) é redesenhado de forma simplificada, com os rótulos da documentação oficial; as telas do app (modal da chave, cartão do conector, Autorizar Claude) usam os textos reais. Nada é gravado da tela de ninguém e nenhuma chave ou endereço real aparece.

## Arquivos

| Arquivo | O que é |
|---|---|
| `linha.mjs` | Linhas do tempo: chaves (24 s) e conector (30 s), a 100 BPM, cortes e cliques em tempos. |
| `estilo.css` | Estilo comum das composições (fontes e tokens do app). |
| `composicao.html` | Composição dos vídeos de chave. `__montar(dados, eventos)` preenche; `__seek(t)` desenha o instante `t`. |
| `composicao-conector.html` | Composição do vídeo do conector (app ↔ claude.ai). |
| `provedores.mjs` | Dados de cada vídeo de chave: rótulos do console, cores, texto do modal do app, os 4 passos e as fontes oficiais. |
| `conector.mjs` | Dados do vídeo do conector: textos do app, rótulos do claude.ai, os 5 passos e as fontes. |
| `trilha.py` | Música e efeitos sintetizados (numpy), na mesma grade dos cortes. |
| `primeiro-uso.mjs` + `composicao-primeiro-uso.html` | Vídeos de primeiro uso (51 s): modelos e links de post, vídeo com IA. Também o **"Como pedir ao seu Claude para editar uma peça"** (`editar-peca-claude`, 39,6 s, 22/11/2026): peça no app → claude.ai → Versões da peça. Sai em `public/tutoriais/primeiro-uso/`; passos e tempos iguais a `ROTEIRO_EDITAR_PECA` em `src/lib/primeiro-uso-roteiros.ts` (o teste confere). |
| `renderizar.mjs` | Chrome sem janela quadro a quadro + trilha + ffmpeg → `public/tutoriais/chaves/<id>.mp4` e `<id>.jpg`. |

## Refazer um vídeo (o site do provedor mudou)

1. Confira o caminho na documentação oficial e ajuste os rótulos em `provedores.mjs` ou `conector.mjs` (e as `fontes`).
2. Se os passos por escrito mudaram, ajuste também `src/lib/key-tutorials.ts` (o teste exige os mesmos textos).
3. Renderize **só o que mudou** e confira os quadros:

```bash
node scripts/tutoriais/renderizar.mjs openai
```

Vários: `openai,treg`. O conector: `conector-claude`. Editar a peça com o Claude: `editar-peca-claude`. `todos` refaz os 9 e soma uns 8 MB ao histórico do git, que não pode ser reescrito; use só quando o estilo comum mudar. Precisa de Google Chrome, ffmpeg e Python 3 com numpy. Os quadros ficam em `brag-output/<id>/work/` (fora do git).

4. Rode `bun run test` (o teste confere que cada vídeo existe e tem menos de 6 MB).
5. No lote para a instância de teste, os vídeos e capas vão à parte (o `patch -p1` não aplica binário), conferidos por sha256.
