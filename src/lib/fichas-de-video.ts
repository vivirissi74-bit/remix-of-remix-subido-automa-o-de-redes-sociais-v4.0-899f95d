// _shared/fichas-de-video.ts — a ficha de cada modelo de vídeo: como o prompt tem
// de ser escrito para ele, pela documentação oficial de cada fabricante (lida em
// 16/11/2026; fontes e o que não foi verificado em
// docs/pesquisa/prompt-por-modelo-de-video.md). Fonte única de três leitores: o
// adaptador do envio (prompt-de-cena.ts), a orientação no campo e o "Melhorar prompt".
//
// Regras desta ficha:
// - o que a pesquisa não confirmou vai em `pendente` e não vira regra dura;
// - `parametros` só leva campo que existe no schema do Replicate e que o template do
//   catálogo não manda (o catálogo manda: supabase/seed-instancia.sql);
// - duração, proporção e som são parâmetros da chamada, nunca texto;
// - a marca nunca entra no visual;
// - `exemplos` é o texto que a pessoa escreveria no campo (português, sem pessoa, marca,
//   fala nem negação), na ordem que a ficha registra; com a ficha, cabe na faixa ideal
//   no pior caso (teste em prompt-de-cena_test.ts).
//
// Sem imports: o mesmo arquivo é copiado em src/lib/fichas-de-video.ts e um teste
// confere que as duas cópias são iguais.

/** Como o modelo entende vários planos numa geração. */
export type SintaxeDeCorte =
  | 'tempos' // Kling 4.0: "0–3s: …", "3–6s: …", "6s–end: …"
  | 'blocos' // Veo: "[00:00-00:02] …"
  | 'shots_sem_tempo' // Seedance: "Shot 1: … Shot 2: cut to …"
  | 'shots_com_tempo' // Wan 3: "Shot 1 (0–3s): … Hard cut."
  | 'shots_hf' // Cinema Studio: "SHOT 1 (0.0s to 3.0s): …"
  | 'entao' // Runway: "X, then Y, finally Z"
  | 'nenhuma'; // não documenta: um plano por geração

/**
 * A faixa de tamanho em que o modelo rende melhor (pesquisa de 17/11/2026, em
 * docs/pesquisa/faixa-ideal-do-prompt.md). Medida em inglês; é referência, nunca meta:
 * o teto continua sendo `max_chars`.
 */
export interface FaixaIdeal {
  /** caracteres do prompt que vai ao modelo, para uma cena de um plano */
  min: number;
  max: number;
  /**
   * 'fabricante' = recomendação explícita; 'exemplos' = medido nos exemplos da documentação
   * oficial; 'indireta' = fonte ligada ao fabricante fora da documentação oficial
   */
  fonte: 'fabricante' | 'exemplos' | 'indireta';
  certeza: 'alta' | 'media' | 'baixa';
  /** registro interno, não é texto de tela: de onde vem, em uma frase, com a data da conferência (17/11/2026) */
  fonte_texto: string;
  /**
   * frase de tela para quando passa do max. Só existe quando o fabricante diz o que acontece
   * com texto longo; ele não diz a partir de quanto (o max é o dos exemplos, não dele)
   */
  aviso_acima?: string;
}

/** Onde a faixa vale. null = sem fonte: a tela não mostra faixa. */
export interface FaixasIdeais {
  cena_sem_imagem: FaixaIdeal | null;
  cena_com_imagem: FaixaIdeal | null;
  edicao: FaixaIdeal | null;
}

export interface FichaDeVideo {
  /** model_id do catálogo (Replicate) ou id do Higgsfield. */
  ids: string[];
  nome: string;
  provedor: 'replicate' | 'higgsfield';
  /** pt, ≤160 cada; o texto de tela sob o campo, por contexto de uso */
  dicas: {
    /** a pessoa conta o vídeo todo (vai ao roteirista) */
    video_inteiro: string;
    /** UMA cena escrita do zero, sem quadro de partida */
    cena_sem_imagem: string;
    /** UMA cena que parte de um quadro ou do fim da cena anterior */
    cena_com_imagem: string;
    /** o que dizer para mudar um vídeo pronto (só modelos que editam) */
    edicao?: string;
  };
  /** pt, limite que a pessoa precisa saber */
  aviso?: string;
  /** pt, instrução para a IA do "Melhorar prompt" */
  como_escrever: string;
  /** inglês com {lacunas} em português */
  molde: { plano_unico: string; com_cortes?: string; edicao?: string };
  /** linha que diz que a imagem é o primeiro quadro e o que preservar; null = não escrever */
  ancora_imagem: string | null;
  /**
   * como citar as fotos de referência; null = o modelo (ou o catálogo) não recebe referência.
   * `papeis`: a linha de cada foto pelo papel que a pessoa marcou na tela (pessoa, objeto,
   * roupa, lugar), com {n}; sem ela (ou sem o papel), vale `papel`.
   */
  referencias: {
    token: string;
    primeira_e_o_quadro: boolean;
    papel: string;
    max: number;
    papeis?: Partial<Record<'pessoa' | 'objeto' | 'roupa' | 'lugar', string>>;
  } | null;
  cortes: {
    sintaxe: SintaxeDeCorte;
    padrao: 'corta_sozinho' | 'continuo';
    /** linha quando a geração é um plano só ('' = não escrever); sem duração: ela vai na chamada */
    plano_unico: string;
    max_planos: number;
    /** segundos de cada plano numa geração com cortes */
    plano_min_s: number;
    plano_max_s: number;
    /** teto que o produto usa por geração (pode ser menor que o do catálogo) */
    geracao_max_s: number;
  };
  /** personagem calado sob a narração, em frase afirmativa */
  silencio: string;
  /** sempre no fim, nunca cortadas */
  linhas_fixas: string[];
  /** no fim, depois das fixas, só quando a cena parte de uma imagem inicial */
  linhas_fixas_com_imagem?: string[];
  /** no fim, por último, só quando algum plano da geração tem pessoa em cena */
  linhas_fixas_com_pessoa?: string[];
  /** só vai se o template do modelo tiver o campo; null = o negativo fixo do motor */
  negativo: string | null;
  /** o modelo piora com "no", "not", "without": o adaptador tira o trecho que nega (Luma) */
  sem_negacao?: boolean;
  /** pt, para a tela e para a IA */
  evitar: string[];
  /** o adaptador remove; a conferência acusa */
  evitar_palavras: string[];
  idioma: { direcao: 'en'; fala_pt: 'documentada' | 'vira_ingles' | 'nao_documentada' };
  tamanho: 'curto' | 'medio' | 'longo';
  /**
   * teto do prompt que o produto manda. Nunca acima do limite oficial (`limite_fonte`);
   * mais espaço não muda a dica: o texto curto continua sendo a recomendação.
   */
  max_chars: number;
  /** pt, curto: de onde vem o limite oficial do prompt e quando foi conferido */
  limite_fonte: string;
  /** faixa em que o modelo rende melhor, por contexto; nunca inventada (sem fonte = null) */
  faixa_ideal: FaixasIdeais;
  /**
   * pt, o "Ver exemplo" sob a dica: um texto pronto, por contexto, para quem não sabe escrever
   * prompt ("Usar como ponto de partida"). É o texto da pessoa, não o prompt final: o adaptador
   * ainda acrescenta as linhas fixas. Com imagem, só o que acontece a partir do quadro, sem
   * nomear o objeto ("o produto", "o fundo"). null = sem exemplo nesse contexto
   */
  exemplos: { cena_sem_imagem: string | null; cena_com_imagem: string | null; edicao: string | null };
  /** fundidos no input depois do template */
  parametros: Record<string, unknown>;
  /** o que falta verificar ou medir */
  pendente: string[];
}

/** Limites de duração do catálogo (video_models.limits). */
export interface LimitesDeDuracao {
  durations?: number[];
  duration_min?: number;
  duration_max?: number;
  max_duration_s?: number;
}

const ADJETIVOS_VAZIOS = ['masterpiece', '8k'];

// Texto de tela de cada contexto quando o fabricante não orienta aquele caso: a
// ficha referencia a constante, sem inventar regra própria.
export const GENERICA_VIDEO_INTEIRO =
  'Conte o vídeo na ordem: quem aparece, onde e o que acontece em cada cena.';
export const GENERICA_CENA_SEM_IMAGEM =
  'Descreva a cena inteira: quem aparece, o que faz, onde, a câmera e a luz.';
export const GENERICA_CENA_COM_IMAGEM =
  'Diga o que acontece a partir do quadro e como a câmera anda. O quadro já define o visual.';
export const GENERICA_EDICAO = 'Diga o que mudar em uma frase; o resto do vídeo fica igual.';

/** Em toda ficha de cena com `silencio`: a frase não vem de documentação. */
export const PENDENTE_BOCA = 'A frase de boca fechada é inferência: nenhum fabricante documenta controle de boca.';

export const FICHA_KLING_4: FichaDeVideo = {
  ids: ['kwaivgi/kling-v4.0'],
  nome: 'Kling 4.0',
  provedor: 'replicate',
  dicas: {
    video_inteiro: GENERICA_VIDEO_INTEIRO + ' Diga onde quer corte e onde quer a cena sem corte.',
    cena_sem_imagem: 'Diga a cena, o que acontece na ordem e onde quer corte ou cena sem corte.',
    cena_com_imagem: 'Diga o que acontece a partir do quadro, na ordem, e onde quer corte ou cena sem corte.',
    edicao: 'Diga o que mudar e o que fica igual, em uma frase.',
  },
  aviso: 'Ele divide a cena em cortes sozinho. Se quiser sem corte, escreva "sem cortes".',
  como_escrever:
    'Em inglês. Ordem oficial: o papel de cada imagem anexada, a ambientação (cena, textura, tom da câmera) ' +
    'e a sequência de eventos com tempos ("0–3s: …", "3–6s: …", "6s–end: …"). O áudio, último item da ordem ' +
    'oficial, fica de fora: o som do clipe não entra no vídeo. Com imagem inicial, use-a como primeiro quadro ' +
    'e descreva o que acontece depois, sem redescrever a foto. Uma tomada só pede "One continuous shot. No ' +
    'cuts.", porque o modelo divide em planos por padrão. Quantidades explícitas ("exactly one woman"). ' +
    'Detalhe visível no lugar de adjetivo ("premium", "cinematic"). Negação só para fala e legenda; o resto em ' +
    'frase afirmativa.',
  molde: {
    plano_unico:
      'Use @image_1 as the first frame; preserve {rosto, roupa, rótulo do produto, composição}.\n' +
      'One continuous shot. No cuts.\n' +
      '{ação do sujeito}, {um movimento de câmera}.\n' +
      'No dialogue. No subtitles.',
    com_cortes:
      'Use @image_1 as the first frame; preserve {rosto, roupa, rótulo do produto, composição}.\n' +
      '{K} shots with hard cuts at {a}s and {b}s.\n' +
      '0–{a}s: {ação do sujeito}, {câmera}.\n' +
      '{a}–{b}s: {próxima ação}, {câmera}.\n' +
      '{b}s–end: {plano final}.\n' +
      'No dialogue. No subtitles.',
    edicao: 'Edit the input video: {pedido}. Keep everything else unchanged.',
  },
  ancora_imagem:
    'Use @image_1 as the first frame; preserve the face, outfit, product label and vertical composition.',
  referencias: {
    token: '@image_{n}',
    primeira_e_o_quadro: true,
    max: 4,
    papel: '@image_{n} is a reference photo of the same person shown in @image_1; keep the face identical.',
  },
  cortes: {
    sintaxe: 'tempos',
    padrao: 'corta_sozinho',
    // a duração e a proporção vão como parâmetro da chamada (17/11/2026)
    plano_unico: 'One continuous shot. No cuts.',
    max_planos: 4,
    plano_min_s: 2,
    plano_max_s: 15,
    geracao_max_s: 15,
  },
  silencio: 'The person listens with lips closed, warm natural expression.',
  // o som do clipe é descartado na montagem: fica o que evita fala em quadro e legenda queimada
  linhas_fixas: ['No dialogue. No subtitles.'],
  negativo: null,
  evitar: [
    'Adjetivo abstrato ("premium", "cinematic")',
    'Imagem anexada sem papel declarado',
    'Negação além de "no dialogue" e "no subtitles"',
    'Esquecer de pedir plano contínuo numa tomada só',
    'Descrever algo que contradiz a foto',
  ],
  evitar_palavras: ['premium', 'cinematic', 'epic', ...ADJETIVOS_VAZIOS],
  idioma: { direcao: 'en', fala_pt: 'documentada' },
  tamanho: 'medio',
  max_chars: 4000,
  limite_fonte: 'Schema do Replicate: prompt até 26.000 caracteres em inglês ou 11.000 em outros idiomas; conferido em 16/11/2026.',
  faixa_ideal: {
    cena_sem_imagem: {
      min: 130,
      max: 530,
      fonte: 'exemplos',
      certeza: 'media',
      fonte_texto:
        'Exemplos oficiais do Kling 4.0 (guia e blogs da Kling, 10 medidos; vitrines de 15 a 30 s fora); o fabricante diz que mais longo não é melhor, sem número. Conferido em 17/11/2026.',
    },
    cena_com_imagem: {
      min: 190,
      max: 590,
      fonte: 'exemplos',
      certeza: 'baixa',
      fonte_texto:
        '6 exemplos oficiais do Kling 4.0 com quadro (guia e blog de quadros-chave), só 3 curtos; o guia pede dizer o que acontece depois do quadro. Conferido em 17/11/2026.',
    },
    edicao: null,
  },
  exemplos: {
    cena_sem_imagem:
      'Cozinha clara de manhã, bancada de mármore branco e uma única garrafa de azeite de vidro verde no centro, com a câmera na altura da bancada. Numa cena só, do começo ao fim, uma gota de azeite escorre devagar pelo gargalo e brilha na luz da janela, e depois a câmera se aproxima até um close na garrafa.',
    cena_com_imagem:
      'Numa cena só, do começo ao fim: primeiro a câmera se aproxima devagar, com o produto firme no lugar; depois uma faixa de luz atravessa a superfície dele e o fundo desfoca até só o produto ficar nítido.',
    edicao: null,
  },
  parametros: {},
  pendente: [
    PENDENTE_BOCA,
    'Medido em 16/11/2026: @image_1 é o quadro inicial mesmo com reference_images; citar as fotos com @image_N puxou a câmera para o enquadramento da foto (uma amostra): seguem sem citação.',
    'Medido em 16/11/2026: a saída do Replicate vem com faixa de som (não há parâmetro para desligar); com as linhas de áudio de antes o som saiu mais baixo. O som do clipe é descartado na montagem, e desde 17/11/2026 a ficha não fala de voz, ambiente nem música.',
    'Em 5 s, "No cuts" e "No subtitles" não mudaram a imagem em relação ao prompt de antes (que também não cortou nem legendou): o efeito aparece, se aparecer, em cenas mais longas; não medido.',
    'Desde 17/11/2026 o plano único é "One continuous shot. No cuts." (sem duração nem proporção, que vão como parâmetro) e o fim é "No dialogue. No subtitles.": não medido se a imagem muda.',
    'Sotaque brasileiro da fala (o Kling só documenta sotaques de chinês e inglês).',
    'Precisão dos tempos com decimal (o adaptador escreve segundos inteiros).',
    'Medido em 16/11/2026: 3 planos em 12 s numa geração cortaram em 4,0 s e 8,2 s (pedido: 4 s e 8 s), com personagem e cenário iguais nos três. 4 planos e 15 s ainda não medidos.',
    'Citar o vídeo de edição como @video_1, como no guia do Kling: não conferido no Replicate (base_video).',
    'Teto do prompt subiu para 4.000 em 16/11/2026 pelo limite oficial; não foi medido se texto mais longo melhora o vídeo.',
  ],
};

export const FICHA_KLING_3: FichaDeVideo = {
  ids: ['kwaivgi/kling-v3-video'],
  nome: 'Kling 3.0',
  provedor: 'replicate',
  dicas: {
    video_inteiro: GENERICA_VIDEO_INTEIRO + ' Ação simples sai melhor que movimento complicado.',
    cena_sem_imagem: 'Diga quem, a ação, o lugar, a câmera e a luz, em linguagem simples.',
    cena_com_imagem: 'Diga o que se move, como a câmera anda e a luz.',
  },
  aviso: 'Fala em português vira inglês: o vídeo sai mudo e a narração entra por cima.',
  como_escrever:
    'Em inglês e em linguagem simples: sujeito, ação visível, cena, câmera, luz e clima, trocando palavra ' +
    'vaga por detalhe visível ("magic" vira partículas azuis girando). Com imagem inicial, só movimento e ' +
    'expressão. Tomada única: "One continuous long take without any cuts." Marcos de tempo vão no texto ' +
    '("At the 4th second…"). Fala só em chinês, inglês, japonês, coreano ou espanhol: português é traduzido ' +
    'para inglês.',
  molde: {
    plano_unico:
      '{ação visível do sujeito}. The camera {movimento simples}. {luz e clima visíveis}. ' +
      'One continuous long take without any cuts.',
  },
  ancora_imagem: null,
  referencias: null,
  cortes: {
    sintaxe: 'nenhuma',
    padrao: 'continuo',
    plano_unico: 'One continuous long take without any cuts.',
    max_planos: 1,
    plano_min_s: 3,
    plano_max_s: 15,
    geracao_max_s: 15,
  },
  silencio: 'The person listens with lips closed, calm natural expression.',
  linhas_fixas: [],
  negativo: null,
  evitar: ['Fala em português', 'Física complexa', 'Esperar a mesma aparência entre gerações separadas'],
  evitar_palavras: [...ADJETIVOS_VAZIOS],
  idioma: { direcao: 'en', fala_pt: 'vira_ingles' },
  tamanho: 'curto',
  max_chars: 2500,
  limite_fonte: 'Schema do Replicate: prompt até 2.500 caracteres; conferido em 16/11/2026.',
  faixa_ideal: {
    cena_sem_imagem: {
      min: 340,
      max: 820,
      fonte: 'exemplos',
      certeza: 'media',
      fonte_texto:
        'Exemplos oficiais do Kling 3.0 (3 do fabricante, de 338 a 816, e 4 do Replicate dentro deles); sem recomendação de tamanho para a 3.0. Conferido em 17/11/2026.',
    },
    cena_com_imagem: {
      min: 115,
      max: 820,
      fonte: 'exemplos',
      certeza: 'media',
      fonte_texto:
        '15 exemplos oficiais do guia do Kling 3.0 com imagem inicial; três tomadas longas fora (duas de 15 s e uma sem duração declarada). Sem recomendação de tamanho para a 3.0. Conferido em 17/11/2026.',
    },
    edicao: null,
  },
  exemplos: {
    cena_sem_imagem:
      'Uma vela aromática num pote de vidro âmbar queima sobre uma mesa de cabeceira de madeira clara. A chama tremula de leve e um fio fino de fumaça sobe e se desfaz no ar. Ao lado, um ramo de eucalipto num copo com água. O quarto está na penumbra e a cortina de linho da janela balança devagar com o vento. A câmera se aproxima da vela bem devagar, na altura da mesa. A luz quente da chama brilha no vidro e a luz azulada do anoitecer entra pela janela, num clima calmo e aconchegante.',
    cena_com_imagem:
      'Partículas finas de poeira flutuam devagar no ar ao redor do produto, que fica firme no lugar. A câmera se aproxima bem devagar, sempre na mesma altura. A luz fica mais quente aos poucos, como no fim da tarde.',
    edicao: null,
  },
  parametros: {},
  pendente: [
    PENDENTE_BOCA,
    'Vários planos pelo campo multi_prompt (até 6): o template do catálogo não manda; até lá, um plano por geração.',
    'Se a direção em português (fora da fala) é bem entendida.',
    'Se um negative_prompt contra fala ("talking, lip movement") segura a boca (inferência).',
  ],
};

export const FICHA_WAN_3: FichaDeVideo = {
  ids: ['alibaba/wan-3'],
  nome: 'Wan 3',
  provedor: 'replicate',
  dicas: {
    video_inteiro: GENERICA_VIDEO_INTEIRO + ' Evite ação muito rápida e repetida.',
    cena_sem_imagem: 'Diga a cena, quem aparece, o movimento, a câmera e o estilo.',
    cena_com_imagem: 'Continue a cena do quadro: diga o movimento e a câmera.',
  },
  como_escrever:
    'Em inglês. Fórmula oficial: descrição geral; "Shot N (início–fim s)" com sujeito, cena, movimento de ' +
    'câmera e estética; som; estilo; e o que evitar no campo negativo. Pule o que não precisa. Tomada única ' +
    'leva "One continuous shot." na primeira linha. Com vários planos, os tempos se encostam, de 2 a 5 s ' +
    'cada, e cada plano termina com "Hard cut." Câmera em linguagem simples (push in, pull out, orbit, ' +
    'handheld follow, fixed shot). Com imagem, continue a cena da imagem e mantenha o estilo dela até o fim. ' +
    'Sem diálogo, escreva "No dialogue.": sem isso o modelo decide sozinho se põe fala. Evite ações muito ' +
    'rápidas e repetidas.',
  molde: {
    plano_unico:
      'One continuous shot. {descrição geral e ritmo}.\n' +
      '{sujeito} {ação}, {câmera}, {luz}.\n' +
      'No dialogue.\nNo background music.\nMaintain the look of the image throughout.',
    com_cortes:
      'Shot 1 (0–{a}s): {sujeito} {ação}, {câmera}. Hard cut.\n' +
      'Shot 2 ({a}–{b}s): {ação}, {câmera}.\n' +
      'No dialogue.\nNo background music.\nMaintain the look of the image throughout.',
  },
  ancora_imagem: null,
  referencias: null,
  cortes: {
    sintaxe: 'shots_com_tempo',
    padrao: 'continuo',
    plano_unico: 'One continuous shot.',
    max_planos: 4,
    plano_min_s: 2,
    plano_max_s: 5,
    geracao_max_s: 15,
  },
  silencio: 'The person listens silently with lips closed.',
  linhas_fixas: ['No dialogue.', 'No background music.'],
  // sem imagem inicial não há visual a manter (até 17/11/2026 ia mesmo sem imagem)
  linhas_fixas_com_imagem: ['Maintain the look of the image throughout.'],
  negativo: 'subtitles, watermark, complex text, extra fingers, face distortion, frequent shot cuts',
  evitar: [
    'Ações muito rápidas e repetidas ("balançar a cabeça três vezes por segundo")',
    'Lista negativa inchada ou que repete o prompt',
  ],
  evitar_palavras: [...ADJETIVOS_VAZIOS],
  idioma: { direcao: 'en', fala_pt: 'nao_documentada' },
  tamanho: 'medio',
  max_chars: 4000,
  limite_fonte: 'O Replicate não declara limite; a API da Alibaba aceita até 20.000 caracteres (corta o excesso); conferido em 16/11/2026.',
  faixa_ideal: {
    cena_sem_imagem: {
      min: 500,
      max: 2500,
      fonte: 'exemplos',
      certeza: 'media',
      fonte_texto:
        'Exemplos oficiais do Wan 3.0 (guias e API da Alibaba, 7 medidos, faixa central de 5); a Alibaba só diz que mais completo fica mais perto do esperado. Conferido em 17/11/2026.',
    },
    cena_com_imagem: {
      min: 250,
      max: 1600,
      fonte: 'exemplos',
      certeza: 'baixa',
      fonte_texto:
        'Exemplos oficiais do Wan 3.0 com imagem (5 medidos, só 2 de primeiro quadro); a Alibaba pede só movimento, enredo, fala e câmera. Conferido em 17/11/2026.',
    },
    edicao: null,
  },
  exemplos: {
    cena_sem_imagem:
      'Manhã de neblina num lago de montanha, em ritmo lento e contemplativo. No centro do quadro, uma cabana pequena de madeira escura com o telhado coberto de musgo fica à beira da água, com um píer estreito que avança sobre o lago e um barco a remo amarrado na ponta. A neblina se move devagar sobre a água, o barco balança de leve e folhas secas caem das árvores ao redor. Da chaminé da cabana sobe uma fumaça fina que se mistura à neblina, e a água calma reflete a cabana e as árvores. Na margem, o capim alto coberto de orvalho se curva com a brisa. A câmera começa na outra margem e se aproxima da cabana num movimento lento e contínuo sobre a água, quase rente à superfície. A luz é suave e difusa, com o sol nascendo atrás das montanhas e acendendo aos poucos a ponta dos pinheiros. Estilo de fotografia de natureza, em tons de verde, cinza azulado e um pouco de dourado no céu, num clima calmo e silencioso de começo de dia.',
    cena_com_imagem:
      'Continue a cena a partir do quadro. O produto fica firme no lugar, e reflexos de luz correm devagar pela superfície dele. A luz fica alaranjada aos poucos, e as sombras se alongam. A câmera se aproxima do produto num movimento lento e contínuo, sempre na mesma altura.',
    edicao: null,
  },
  parametros: {},
  pendente: [
    PENDENTE_BOCA,
    'Reescrita automática (enable_prompt_expansion): medida em 16/11/2026, uma geração de cada; o Replicate aceita false, mas com ela ligada a ação pedida foi mais fiel. Fica o padrão do Replicate até medir de novo.',
    'Fala em português (só chinês e inglês documentados).',
    'Qual variante o Replicate roda (wan3.0-video ou -prime).',
    'Medido em 16/11/2026: a saída do Replicate vem com faixa de som.',
    'Como o Replicate repassa o negative_prompt, que a API nativa não tem.',
    'Referências ("Image 1") só existem na API direta da Alibaba, não no Replicate.',
    'Teto do prompt subiu para 4.000 em 16/11/2026 pelo limite oficial; não foi medido se texto mais longo melhora o vídeo.',
  ],
};

export const FICHA_VEO_31: FichaDeVideo = {
  ids: ['google/veo-3.1', 'google/veo-3.1-fast'],
  nome: 'Veo 3.1',
  provedor: 'replicate',
  dicas: {
    video_inteiro: GENERICA_VIDEO_INTEIRO + ' Uma ação por cena.',
    cena_sem_imagem:
      'Diga o enquadramento, quem aparece, o que faz, onde e o estilo, nessa ordem.',
    cena_com_imagem: 'Diga o movimento: o que muda no quadro e como a câmera anda.',
  },
  como_escrever:
    'Em inglês, na ordem oficial: cinematografia (plano e câmera), sujeito, ação, contexto e estilo. Com ' +
    'imagem inicial, descreva o movimento, não o que já está na foto. Cortes vão em blocos com tempo ' +
    '("[00:00-00:02] …") que somam a duração. O que evitar vai no campo negativo como lista de substantivos ' +
    '("subtitles, watermark"), nunca como ordem ("no walls"). Som em frases separadas, só quando o som do ' +
    'modelo estiver ligado.',
  molde: {
    plano_unico: '{plano e câmera}. {ação do que já está no quadro}. {o que muda: luz, elemento que entra}.',
    com_cortes:
      '[00:00-00:02] {plano}, {sujeito}, {ação}.\n' +
      '[00:02-00:04] {plano}, {ação}.\n' +
      '[00:04-00:06] {plano}, {ação}.\n' +
      '[00:06-00:08] {plano final}. {estilo e luz}.',
  },
  ancora_imagem: null,
  referencias: null,
  cortes: {
    sintaxe: 'blocos',
    padrao: 'continuo',
    plano_unico: 'Single continuous shot.',
    max_planos: 4,
    plano_min_s: 2,
    plano_max_s: 8,
    geracao_max_s: 8,
  },
  silencio: 'The person listens with lips closed, calm natural expression.',
  linhas_fixas: [],
  negativo: 'subtitles, captions, on-screen text, watermark, logo',
  evitar: [
    'Direção em português',
    'Referências no vertical pelo Replicate',
    'Negativo escrito como ordem ("no walls")',
    'Durações fora de 4, 6 e 8 s',
  ],
  evitar_palavras: [...ADJETIVOS_VAZIOS],
  idioma: { direcao: 'en', fala_pt: 'nao_documentada' },
  tamanho: 'medio',
  max_chars: 1500,
  limite_fonte: 'O schema do Replicate não declara limite e o fabricante não informa; teto escolhido por nós (conferido em 16/11/2026).',
  faixa_ideal: {
    cena_sem_imagem: {
      min: 150,
      max: 550,
      fonte: 'exemplos',
      certeza: 'media',
      fonte_texto:
        'Exemplos oficiais do Veo 3.1 (Gemini API e blog do Google Cloud, 27 medidos, mediana 182); o Google pede prompt descritivo, sem número. Conferido em 17/11/2026.',
    },
    cena_com_imagem: {
      min: 60,
      max: 300,
      fonte: 'exemplos',
      certeza: 'baixa',
      fonte_texto:
        'Só 4 exemplos oficiais do Veo 3.1 com imagem, mais a regra do Google de descrever só o movimento. Conferido em 17/11/2026.',
    },
    edicao: null,
  },
  exemplos: {
    cena_sem_imagem:
      'De perto, com a câmera se aproximando devagar. Uma tigela de cerâmica cheia de morangos frescos sobre uma mesa de madeira. Gotas de água escorrem pelos morangos e brilham na luz. Uma cozinha rústica de manhã, com a janela aberta ao fundo. Estilo de fotografia de comida, em cores quentes e suaves.',
    cena_com_imagem:
      'A câmera sobe devagar. Um reflexo de luz atravessa a superfície do produto. O fundo desfoca aos poucos.',
    edicao: null,
  },
  parametros: {},
  pendente: [
    PENDENTE_BOCA,
    'A frase de plano único ("Single continuous shot.") é inferência, não texto oficial.',
    'Se os blocos de tempo funcionam em 4 e 6 s e no Fast (o exemplo oficial é de 8 s).',
    'O limite de tamanho do prompt (1.500 caracteres é escolha nossa).',
    'Referências: no Replicate só em 16:9 e 8 s, e o Fast não tem o campo.',
    'Se o Veo inventa fala com o som desligado.',
    'Ciclo de vida: os modelos GA da Vertex vão até 4 de maio de 2027 ou depois.',
  ],
};

export const FICHA_SEEDANCE_2: FichaDeVideo = {
  ids: ['bytedance/seedance-2.0'],
  nome: 'Seedance 2.0',
  provedor: 'replicate',
  dicas: {
    video_inteiro: GENERICA_VIDEO_INTEIRO + ' Movimento lento sai melhor que corrida e salto.',
    cena_sem_imagem: 'Diga quem, fazendo o quê, onde e com que luz, com um movimento de câmera só.',
    cena_com_imagem: 'Diga a ação, devagar e com detalhe, e um movimento de câmera só.',
  },
  aviso: 'Recusa rosto de pessoa real e às vezes põe legenda sozinho.',
  como_escrever:
    'Em inglês. Primeiro quem faz o quê (parte do corpo, amplitude e velocidade, de preferência lento e ' +
    'sutil), depois onde e com que clima, depois como filmar (um movimento de câmera só) e por fim estilo e ' +
    'restrições. Cortes como "Shot 1: … Shot 2: cut to …", sem segundos: tempo exato desestabiliza a ' +
    'geração. Cada sujeito com 2 ou 3 traços fixos e o mesmo nome em toda menção. Fala entre aspas duplas com ' +
    'o idioma dito ("says in Portuguese"). Fecha com as frases oficiais de restrição. Nunca cole o roteiro ' +
    'inteiro.',
  molde: {
    plano_unico:
      '{sujeito com 2–3 traços fixos} {ação com parte do corpo, amplitude e velocidade}, {cenário}, ' +
      '{luz e cor}. {um movimento de câmera}.\n' +
      'Keep it subtitle-free; do not generate a logo or a watermark.\n' +
      'Faces and body proportions remain stable without deformation.',
    com_cortes:
      'Shot 1: {sujeito} {ação}, {cenário}, {luz}. {câmera}.\n' +
      'Shot 2: cut to {plano}; {mesmo sujeito} {ação}.\n' +
      'Keep it subtitle-free; do not generate a logo or a watermark.\n' +
      'Faces and body proportions remain stable without deformation.',
  },
  ancora_imagem: null,
  referencias: null,
  cortes: {
    sintaxe: 'shots_sem_tempo',
    padrao: 'continuo',
    plano_unico: 'One continuous shot.',
    max_planos: 3,
    plano_min_s: 2,
    plano_max_s: 15,
    geracao_max_s: 15,
  },
  silencio: 'The person listens with lips closed, calm natural expression.',
  linhas_fixas: ['Keep it subtitle-free; do not generate a logo or a watermark.'],
  // rosto e corpo só fazem sentido com pessoa em cena (17/11/2026)
  linhas_fixas_com_pessoa: ['Faces and body proportions remain stable without deformation.'],
  negativo: null,
  evitar: [
    'Segundos exatos por plano',
    'Duração automática (-1), que tira o tempo da pessoa',
    'Corrida, salto e rolagem',
    'Colar o roteiro inteiro',
    'Rosto de pessoa real',
    'Efeito especial descrito em texto, como contagem regressiva',
  ],
  evitar_palavras: [...ADJETIVOS_VAZIOS],
  idioma: { direcao: 'en', fala_pt: 'nao_documentada' },
  tamanho: 'medio',
  max_chars: 3900,
  limite_fonte: 'Schema do Replicate: prompt até 4.000 caracteres (maxLength); conferido em 16/11/2026.',
  faixa_ideal: {
    cena_sem_imagem: {
      min: 250,
      max: 1700,
      fonte: 'exemplos',
      certeza: 'baixa',
      fonte_texto:
        'Poucos exemplos oficiais da BytePlus (guia do 2.0 e tutorial). A API de geração de vídeo da BytePlus (campo content.text) só dá teto: texto longo dispersa e o modelo pode ignorar detalhes. Conferido em 17/11/2026.',
      aviso_acima:
        'Passou do tamanho dos exemplos oficiais. O fabricante avisa que texto muito longo pode fazer detalhes serem ignorados.',
    },
    cena_com_imagem: {
      min: 200,
      max: 400,
      fonte: 'exemplos',
      certeza: 'baixa',
      fonte_texto:
        'Dois exemplos oficiais da BytePlus com primeiro quadro (209 e 392). A API de geração de vídeo da BytePlus (campo content.text): texto longo dispersa e o modelo pode ignorar detalhes. Conferido em 17/11/2026.',
      aviso_acima:
        'Passou do tamanho dos exemplos oficiais. O fabricante avisa que texto muito longo pode fazer detalhes serem ignorados.',
    },
    edicao: null,
  },
  exemplos: {
    cena_sem_imagem:
      'Um copo alto de vidro fino, cheio de limonada com gelo e folhas de hortelã, está sobre uma mesa de madeira clara. Os cubos de gelo giram devagar e se assentam, pequenas bolhas sobem até a superfície e gotas de água escorrem lentamente pela parte de fora do copo. A cena é a varanda de uma casa de praia numa tarde quente, com uma cortina branca balançando de leve ao fundo e o mar desfocado no horizonte. Luz do sol forte e lateral, que atravessa a limonada e projeta reflexos amarelos na mesa. A câmera se aproxima devagar do copo, na altura da mesa. Estilo de fotografia de bebida, em cores claras e frescas, com o copo nítido do começo ao fim.',
    cena_com_imagem:
      'O produto fica firme no lugar enquanto a luz desliza devagar pela superfície, de um lado ao outro, e realça a textura. A câmera se aproxima bem devagar, em linha reta.',
    edicao: null,
  },
  parametros: {},
  pendente: [
    PENDENTE_BOCA,
    'A frase de plano único ("One continuous shot.") é inferência, não texto oficial.',
    'Legenda no vertical: o fabricante diz que não dá para evitar 100% (medição fora do orçamento).',
    'Qualidade da fala em português; se o Replicate bloqueia rosto real; durações de 0 a 3 s.',
    'Referências [ImageN] não combinam com o primeiro quadro, e o template do catálogo não as manda.',
    'Teto do prompt subiu para 3.900 em 16/11/2026 pelo limite oficial; não foi medido se texto mais longo melhora o vídeo.',
  ],
};

export const FICHA_CINEMA_STUDIO_4: FichaDeVideo = {
  ids: ['cinema_studio_4_0'],
  nome: 'Cinema Studio 4.0',
  provedor: 'higgsfield',
  dicas: {
    video_inteiro: GENERICA_VIDEO_INTEIRO,
    cena_sem_imagem: 'Diga quem, onde e o que acontece, em frases curtas e na ordem em que acontece.',
    cena_com_imagem: GENERICA_CENA_COM_IMAGEM,
  },
  como_escrever:
    'Sujeito, cenário, ação e sequência de eventos, em frases curtas e na ordem em que acontecem. Clima, hora ' +
    'do dia e objetos-chave sem repetir os ajustes de luz. A ação cabe na duração escolhida. As referências ' +
    'definem a aparência; o prompt, o que acontece. Cortes como "SHOT 1 (0.0s to 3.0s): …", combinando com o ' +
    'ritmo (pacing). Câmera, lente, luz, época e gênero vão nos campos próprios, nunca "auto". Som: descreva ' +
    'o ambiente, "no music", e diga que o personagem não fala. Paleta da marca nunca.',
  molde: {
    plano_unico:
      '{sujeito} in {cenário}, {hora, clima, objetos-chave}. <<<image_1>>> is {papel}.\n' +
      '{ação}.\n' +
      'Sound: {sons do ambiente}; no music. {personagem} does not speak.',
    com_cortes:
      '{sujeito} in {cenário}, {hora, clima, objetos-chave}. <<<image_1>>> is {papel}.\n' +
      'SHOT 1 (0.0s to {a}s): {ação}.\n' +
      'SHOT 2 ({a}s to {b}s): {ação}.\n' +
      'Sound: {sons do ambiente}; no music. {personagem} does not speak.',
  },
  ancora_imagem: null,
  referencias: {
    token: '<<<image_{n}>>>',
    primeira_e_o_quadro: false,
    max: 30,
    papel: '<<<image_{n}>>> is the same person; keep the face identical.',
  },
  cortes: {
    sintaxe: 'shots_hf',
    padrao: 'continuo',
    plano_unico: '',
    max_planos: 4,
    plano_min_s: 2,
    plano_max_s: 15,
    geracao_max_s: 15,
  },
  silencio: 'The person does not speak.',
  linhas_fixas: ['Sound: natural ambient sound; no music.'],
  negativo: null,
  evitar: [
    'Esperar que o primeiro quadro seja a imagem enviada',
    'Texto que conflita com os ajustes (ex.: cortes rápidos com ritmo de plano único)',
    'Paleta de cor da marca',
    'Mandar "auto" num ajuste',
  ],
  evitar_palavras: [...ADJETIVOS_VAZIOS],
  idioma: { direcao: 'en', fala_pt: 'nao_documentada' },
  tamanho: 'medio',
  max_chars: 3000,
  limite_fonte: 'A API do Higgsfield não documenta máximo, pela pesquisa de 16/11/2026; teto escolhido por nós.',
  faixa_ideal: {
    cena_sem_imagem: {
      min: 75,
      max: 250,
      fonte: 'exemplos',
      certeza: 'baixa',
      fonte_texto:
        'Só 3 exemplos oficiais sem referência (API e playground da Higgsfield); o guia pede frases curtas na ordem dos acontecimentos, sem número. Conferido em 17/11/2026.',
    },
    cena_com_imagem: {
      min: 100,
      max: 250,
      fonte: 'exemplos',
      certeza: 'media',
      fonte_texto:
        '8 exemplos oficiais de 1 plano com 1 foto de referência (blog da Higgsfield); pela API a imagem é referência, não primeiro quadro. Conferido em 17/11/2026.',
    },
    edicao: null,
  },
  exemplos: {
    cena_sem_imagem:
      'Um tênis branco numa vitrine de loja à noite. As luzes da vitrine acendem uma a uma. O tênis gira devagar sobre a base.',
    cena_com_imagem:
      'Uma sombra de folhas passa devagar pelo produto. A poeira brilha no ar. O fundo escurece aos poucos.',
    edicao: null,
  },
  parametros: {},
  pendente: [
    PENDENTE_BOCA,
    'O envio do Higgsfield ainda não passa pelo adaptador (lote 7 do plano): segue como está.',
    'Idioma e tamanho ideal do prompt.',
    'Se <<<image_1>>> funciona como quase primeiro quadro (a API não tem primeiro quadro).',
    'Fala em português; política de rosto além de "use só imagens que você tem direito de usar".',
    'Se o Cinema Studio 4.0 roda sobre o Seedance 2.5 (visto só num trecho de busca).',
  ],
};

export const FICHA_RUNWAY_GEN_45: FichaDeVideo = {
  ids: ['runwayml/gen-4.5'],
  nome: 'Runway Gen-4.5',
  provedor: 'replicate',
  dicas: {
    video_inteiro: GENERICA_VIDEO_INTEIRO + ' Um movimento de câmera por cena.',
    cena_sem_imagem: 'Diga o que aparece, o que se move e como a câmera anda, em poucas frases.',
    cena_com_imagem: 'Diga o que se move e como a câmera anda. O quadro já define o visual.',
  },
  como_escrever:
    'Em inglês, curto e claro (a ordem não pesa). Com imagem: "The camera {movimento} as the {sujeito} ' +
    '{ação}", com ritmo, direção e velocidade. Chame o sujeito por termo geral ("the man"). O visual só entra ' +
    'para algo novo ou uma transformação. Sequência: "X, then Y, finally Z". Corte indesejado indica duração ' +
    'curta: escreva "Continuous, seamless shot." Câmera parada: "locked-off, perfectly still camera". Sem ' +
    'termos como "beautiful" ou "professional"; JSON não ajuda.',
  molde: {
    plano_unico:
      'The camera {movimento} as the {sujeito genérico} {ação}. {movimento do ambiente}. ' +
      '{ritmo e velocidade}. Continuous, seamless shot.',
  },
  ancora_imagem: null,
  referencias: null,
  cortes: {
    sintaxe: 'entao',
    padrao: 'continuo',
    plano_unico: 'Continuous, seamless shot.',
    max_planos: 1,
    plano_min_s: 5,
    plano_max_s: 10,
    geracao_max_s: 10,
  },
  silencio: 'The person listens with lips closed, calm expression.',
  linhas_fixas: [],
  negativo: null,
  evitar: [
    'Redescrever a foto',
    'Prompt de vários parágrafos',
    'Imagem com borrão de movimento ou pose contrária ao pedido',
    'Imagem de baixa qualidade (mão ou rosto borrado piora no vídeo)',
  ],
  evitar_palavras: ['beautiful', 'professional', 'premium', ...ADJETIVOS_VAZIOS],
  idioma: { direcao: 'en', fala_pt: 'nao_documentada' },
  tamanho: 'curto',
  max_chars: 1000,
  limite_fonte: 'O schema do Replicate não declara limite (conferido em 16/11/2026); a API da Runway aceita até 1.000 caracteres, pela pesquisa de 16/11/2026.',
  faixa_ideal: {
    cena_sem_imagem: {
      min: 150,
      max: 450,
      fonte: 'exemplos',
      certeza: 'media',
      fonte_texto:
        '66 exemplos oficiais do Gen-4.5 (central de ajuda e anúncio da Runway, mediana 242); a Runway diz que não há tamanho ideal e que vários parágrafos atrapalham. Conferido em 17/11/2026.',
    },
    cena_com_imagem: {
      min: 50,
      max: 200,
      fonte: 'exemplos',
      certeza: 'baixa',
      fonte_texto:
        '15 exemplos oficiais com imagem (5 do Gen-4.5, 10 do Gen-4); a faixa sai dos 10 com vídeo. A Runway diz que com imagem o prompt é mais curto e fala do movimento. Conferido em 17/11/2026.',
    },
    edicao: null,
  },
  exemplos: {
    cena_sem_imagem:
      'A câmera percorre devagar uma prateleira de madeira com vasos de cerâmica rústica, enquanto um vaso azul no centro gira lentamente sobre uma base. A luz da tarde entra pela janela e desenha sombras longas nas peças. Movimento suave e contínuo, num ritmo calmo.',
    cena_com_imagem: 'A câmera fica parada enquanto uma faixa de luz percorre o produto de cima a baixo.',
    edicao: null,
  },
  parametros: {},
  pendente: [
    PENDENTE_BOCA,
    'O idioma do prompt.',
    'Uso de referências (o artigo da Runway sobre isso não foi lido).',
    'Se o Replicate corta a imagem quando a proporção não bate.',
  ],
};

export const FICHA_LUMA_RAY_32: FichaDeVideo = {
  ids: ['luma/ray-3.2'],
  nome: 'Luma Ray 3.2',
  provedor: 'replicate',
  dicas: {
    video_inteiro: GENERICA_VIDEO_INTEIRO + ' Diga o que quer ver, nunca o que não quer.',
    cena_sem_imagem: 'Diga quem, o que faz, a câmera, a luz e o ritmo. Escreva o que quer ver, nunca o que não quer.',
    cena_com_imagem: 'Diga o que se move e como a câmera anda. Escreva o que quer ver, nunca o que não quer.',
  },
  como_escrever:
    'Em inglês, específico sobre sujeito, movimento, câmera, luz e ritmo, em frases declarativas e sempre ' +
    'afirmativas: "no", "not" e "without" puxam o modelo para o que se quer evitar. Movimento sutil (vapor ' +
    'subindo, câmera aproximando) é o que faz o vídeo. Sem longos ensaios de clima. Ordem prática: sujeito e ' +
    'ação, câmera, luz e hora, ritmo e estilo.',
  molde: {
    plano_unico: '{sujeito} {ação}. {tipo de plano e movimento de câmera}. {luz e hora do dia}. {ritmo}. {estilo}.',
  },
  ancora_imagem: null,
  referencias: null,
  cortes: {
    sintaxe: 'nenhuma',
    padrao: 'continuo',
    plano_unico: '',
    max_planos: 1,
    plano_min_s: 5,
    plano_max_s: 5,
    geracao_max_s: 5,
  },
  silencio: 'The person listens quietly, lips closed, calm expression.',
  linhas_fixas: [],
  negativo: null,
  sem_negacao: true,
  evitar: ['Qualquer negação ("no", "not", "without")', 'Esperar 10 s com foto inicial'],
  evitar_palavras: [...ADJETIVOS_VAZIOS],
  idioma: { direcao: 'en', fala_pt: 'nao_documentada' },
  tamanho: 'curto',
  max_chars: 3000,
  limite_fonte: 'O Replicate não declara limite; a API da Luma aceita de 1 a 6.000 caracteres; conferido em 16/11/2026.',
  faixa_ideal: {
    cena_sem_imagem: {
      min: 150,
      max: 300,
      fonte: 'exemplos',
      certeza: 'media',
      fonte_texto:
        '9 exemplos oficiais (guia da Luma e Replicate, de 150 a 242). A FAQ da API diz que a maioria dos prompts cabe abaixo de 1.000: observação, não limite. Conferido em 17/11/2026.',
    },
    cena_com_imagem: {
      min: 70,
      max: 160,
      fonte: 'exemplos',
      certeza: 'baixa',
      fonte_texto:
        '5 exemplos do guia de imagem para vídeo do Ray3.2 e 1 do Replicate (de 74 a 150); o guia pede descrever o movimento, não a imagem. Conferido em 17/11/2026.',
    },
    edicao: null,
  },
  exemplos: {
    cena_sem_imagem:
      'Vapor sobe devagar de uma tigela de sopa de legumes sobre uma mesa de pedra. Plano fechado, com a câmera se aproximando lentamente. Luz lateral suave do fim da tarde. Ritmo calmo, com jeito de foto de culinária.',
    cena_com_imagem: 'A câmera desce devagar, a poeira brilha no ar, a luz esfria e o produto fica parado.',
    edicao: null,
  },
  parametros: {},
  pendente: [
    PENDENTE_BOCA,
    'O idioma do prompt.',
    'Regra própria do Ray 3.2 para imagem inicial (a página da Luma deu erro).',
    'Vários planos numa geração.',
    'A regra da frase afirmativa vem do artigo de vídeo para vídeo da Luma.',
    'Teto do prompt subiu para 3.000 em 16/11/2026 pelo limite oficial; não foi medido se texto mais longo melhora o vídeo.',
  ],
};

export const FICHA_LTX_23: FichaDeVideo = {
  ids: ['lightricks/ltx-2.3-pro'],
  nome: 'LTX 2.3 Pro',
  provedor: 'replicate',
  dicas: {
    video_inteiro:
      'Conte o vídeo com detalhe e em sequência, como um roteiro: quem aparece, onde, a luz e o que acontece em cada cena.',
    cena_sem_imagem:
      'Descreva a cena com detalhe, em sequência, como um roteiro. Cena mais longa pede texto mais longo.',
    cena_com_imagem:
      'Descreva, com detalhe e em sequência, como a cena sai do quadro parado para o movimento.',
  },
  como_escrever:
    'Em inglês, um parágrafo só, no presente, longo e detalhado, como uma descrição de plano para o diretor ' +
    'de fotografia: plano, cena (luz, paleta da cena, textura), ação em sequência, personagem (idade, cabelo, ' +
    'roupa, emoção por sinais do corpo), câmera em relação ao sujeito e áudio. O tamanho acompanha a duração: ' +
    'texto curto num vídeo de 8 a 10 s faz a ação correr. Com imagem, descreva a passagem da imobilidade ao ' +
    'movimento e corte o que já está parado no quadro. Evite texto legível, física complexa, números exatos e ' +
    'direções contraditórias.',
  molde: {
    plano_unico:
      '{plano}. {cena: luz, paleta, textura}. {ação 1}, then {ação 2}, as {ação 3}. {personagem: idade, ' +
      'cabelo, roupa; emoção por sinais físicos}. The camera {movimento em relação ao sujeito}, ending on ' +
      '{como o sujeito aparece}.',
  },
  ancora_imagem: null,
  referencias: null,
  cortes: {
    sintaxe: 'nenhuma',
    padrao: 'continuo',
    plano_unico: '',
    max_planos: 1,
    plano_min_s: 6,
    plano_max_s: 10,
    geracao_max_s: 10,
  },
  silencio: 'The person listens with lips closed, calm natural expression.',
  linhas_fixas: [],
  negativo: null,
  evitar: [
    'Estado emocional sem sinal visível',
    'Texto e logo legíveis',
    'Física complexa',
    'Cena sobrecarregada e luz conflitante',
    'Números exatos (graus, quantidades)',
    'Direções contraditórias',
  ],
  evitar_palavras: [...ADJETIVOS_VAZIOS],
  idioma: { direcao: 'en', fala_pt: 'nao_documentada' },
  tamanho: 'longo',
  max_chars: 4000,
  limite_fonte: 'O schema do Replicate não declara limite e o fabricante não informa; teto escolhido por nós (conferido em 16/11/2026).',
  faixa_ideal: {
    cena_sem_imagem: {
      min: 250,
      max: 1200,
      fonte: 'fabricante',
      certeza: 'alta',
      fonte_texto:
        'Fabricante (Lightricks): até 200 palavras e 4 a 8 frases, convertido a 6 caracteres por palavra e 63 por frase. Conferido em 17/11/2026.',
    },
    cena_com_imagem: {
      min: 120,
      max: 500,
      fonte: 'exemplos',
      certeza: 'baixa',
      fonte_texto:
        'Só 2 exemplos oficiais do 2.3 com imagem (125 e 321); a regra numérica do fabricante não separa o modo. Conferido em 17/11/2026.',
    },
    edicao: null,
  },
  exemplos: {
    cena_sem_imagem:
      'Plano aberto de uma sala de estar vazia ao amanhecer, com piso de tábuas de madeira clara, um sofá de linho bege, uma mesa de centro de pedra e uma planta alta num vaso de cerâmica ao lado da janela. A paleta é de areia, branco e verde, com a textura do tecido e da madeira bem visível. Primeiro a luz do sol entra pela janela e desenha uma faixa dourada no chão, depois a cortina fina infla com a brisa, e então as folhas da planta balançam devagar enquanto a poeira brilha no feixe de luz. A câmera avança lentamente em direção à janela, na altura do sofá, e termina com a planta e a janela iluminada no centro do quadro.',
    cena_com_imagem:
      'A cena parada ganha vida aos poucos: primeiro a luz da cena fica dourada aos poucos, depois um reflexo se acende na superfície do produto e brilha cada vez mais. O produto fica firme no lugar, e a câmera se aproxima em linha reta até terminar num plano fechado.',
    edicao: null,
  },
  parametros: {},
  pendente: [
    PENDENTE_BOCA,
    'O limite de tamanho do prompt.',
    'Fala em português (a ficha diz inglês; o guia fala em vários idiomas).',
    'Sintaxe de vários planos.',
    'camera_motion, o único parâmetro de câmera do catálogo, não está no template.',
  ],
};

export const FICHA_PIXVERSE_6_MAX: FichaDeVideo = {
  ids: ['pixverse/pixverse-v6-max'],
  nome: 'PixVerse 6 Max',
  provedor: 'replicate',
  dicas: {
    video_inteiro: GENERICA_VIDEO_INTEIRO + ' Uma ação por cena; ação rápida deforma o personagem.',
    cena_sem_imagem: 'Até 3 frases: quem faz o quê e onde; como a câmera anda; como fica a luz.',
    cena_com_imagem:
      'Até 3 frases: o que acontece, como a câmera anda e como fica a luz. Não descreva o quadro de novo.',
  },
  como_escrever:
    'Em inglês, de 50 a 80 palavras em cerca de 3 frases: sujeito, uma ação e o lugar; um movimento de câmera ' +
    'e uma pista concreta de luz ou lente; as restrições em forma afirmativa ("the face stays stable"). Com ' +
    'imagem, só movimento, câmera e uma regra de consistência. Velocidade por sinal físico (respingo, rastro), ' +
    'não por "fast". Sem "cinematic", "epic" ou "beautiful".',
  molde: {
    plano_unico:
      'The {sujeito} {uma ação} in {lugar}. {um movimento de câmera}, {uma pista de luz ou lente}. ' +
      'The face, outfit and background stay consistent.',
  },
  ancora_imagem: null,
  referencias: null,
  cortes: {
    sintaxe: 'nenhuma',
    padrao: 'continuo',
    plano_unico: '',
    max_planos: 1,
    plano_min_s: 5,
    plano_max_s: 15,
    geracao_max_s: 15,
  },
  silencio: 'The person listens with lips closed, calm expression.',
  linhas_fixas: [],
  // rosto e roupa só com pessoa em cena: na cena de produto, a linha pode puxar gente (17/11/2026)
  linhas_fixas_com_pessoa: ['The face, outfit and background stay consistent.'],
  negativo: null,
  evitar: [
    'Redescrever a foto',
    'Empilhar movimentos de câmera',
    'Ação rápida, que faz o sujeito derivar',
    'Logo, geometria de produto e pronúncia sem revisão quadro a quadro',
  ],
  evitar_palavras: ['cinematic', 'epic', 'beautiful', 'high quality', ...ADJETIVOS_VAZIOS],
  idioma: { direcao: 'en', fala_pt: 'nao_documentada' },
  tamanho: 'curto',
  max_chars: 2000,
  limite_fonte: 'Schema do Replicate: prompt até 5.000 caracteres sem imagem e 2.048 com imagem; conferido em 16/11/2026.',
  faixa_ideal: {
    cena_sem_imagem: {
      min: 300,
      max: 480,
      fonte: 'fabricante',
      certeza: 'media',
      fonte_texto:
        'Fabricante (blog da PixVerse): 50 a 80 palavras, convertido a 6 caracteres por palavra; o blog cita o V6, não o V6 Max. Conferido em 17/11/2026.',
    },
    cena_com_imagem: {
      min: 150,
      max: 380,
      fonte: 'exemplos',
      certeza: 'baixa',
      fonte_texto:
        'Exemplos oficiais da PixVerse com imagem: o de 382 do blog e os de 150 a 249 do guia de personagem, prováveis com imagem; o blog pede só movimento, câmera e uma regra de consistência. Conferido em 17/11/2026.',
    },
    edicao: null,
  },
  exemplos: {
    cena_sem_imagem:
      'Uma samambaia num vaso de barro balança devagar com a brisa no parapeito de uma janela antiga, com chuva fina escorrendo pelo vidro ao fundo. A câmera se aproxima lentamente das folhas, com a luz cinza e suave de um dia nublado e o fundo desfocado. As folhas mantêm a forma e o verde do começo ao fim.',
    cena_com_imagem:
      'Um brilho de luz percorre a superfície do produto, que fica firme no lugar. A câmera se aproxima devagar, e o fundo desfoca aos poucos. O produto mantém a forma, a cor e os detalhes do quadro do começo ao fim.',
    edicao: null,
  },
  parametros: {},
  pendente: [
    PENDENTE_BOCA,
    'O idioma do prompt e da fala.',
    'Vários planos pela chave generate_multi_clip_switch (não está no template).',
    'Os "7 testes" do PixVerse foram feitos na plataforma deles (heurística entre modelos).',
  ],
};

export const FICHA_VIDU_Q3: FichaDeVideo = {
  ids: ['vidu/q3-pro'],
  nome: 'Vidu Q3 Pro',
  provedor: 'replicate',
  dicas: {
    video_inteiro: GENERICA_VIDEO_INTEIRO + ' Um enquadramento por cena; evite gesto rápido de mão.',
    cena_sem_imagem:
      'Comece pelo enquadramento (perto ou longe), depois quem, a ação com detalhe e o lugar; a câmera por último.',
    cena_com_imagem: 'Diga a ação com detalhe e, por último, o movimento da câmera.',
  },
  como_escrever:
    'Em inglês. Não há guia oficial de prompt do Q3: tipo de plano e ângulo, sujeito, ação com direção e ' +
    'velocidade e ambiente que se mexe, com o movimento de câmera separado no fim e um ângulo por clipe. ' +
    'Movimento específico ("a woman in a red coat walks through falling snow"), não genérico. Evite texto ' +
    'complexo e gesto rápido de mão.',
  molde: {
    plano_unico:
      '{tipo de plano/ângulo}: {sujeito genérico} {ação com direção e velocidade}, {ambiente que se mexe}. ' +
      '{movimento de câmera}.',
  },
  ancora_imagem: null,
  referencias: null,
  cortes: {
    sintaxe: 'nenhuma',
    padrao: 'continuo',
    plano_unico: '',
    max_planos: 1,
    plano_min_s: 1,
    plano_max_s: 15,
    geracao_max_s: 15,
  },
  silencio: 'The person listens with lips closed, calm expression.',
  linhas_fixas: [],
  negativo: null,
  evitar: ['Texto complexo', 'Gesto rápido e fino de mão', 'Mais de um ângulo por vídeo'],
  evitar_palavras: [...ADJETIVOS_VAZIOS],
  idioma: { direcao: 'en', fala_pt: 'nao_documentada' },
  tamanho: 'curto',
  max_chars: 4000,
  limite_fonte: 'Schema do Replicate: prompt até 5.000 caracteres; conferido em 16/11/2026.',
  faixa_ideal: {
    cena_sem_imagem: {
      min: 115,
      max: 270,
      fonte: 'exemplos',
      certeza: 'baixa',
      fonte_texto:
        'Só 2 exemplos (API do Q3 e Replicate); o site da Vidu pede prompt simples e focado, uma ação por cena. Conferido em 17/11/2026.',
    },
    cena_com_imagem: {
      min: 45,
      max: 480,
      fonte: 'exemplos',
      certeza: 'baixa',
      fonte_texto:
        'Sem a vitrine de vários planos, 5 exemplos oficiais da Vidu com imagem (de 44 a 476), um deles provável com imagem; o site pede só o movimento. Conferido em 17/11/2026.',
    },
    edicao: null,
  },
  exemplos: {
    cena_sem_imagem:
      'Plano fechado: uma xícara de café preto com o creme girando devagar, numa mesa de mármore, e chuva escorrendo na janela ao lado. A câmera se aproxima devagar da xícara.',
    cena_com_imagem:
      'Uma névoa leve passa devagar rente à base do produto, que fica firme no lugar, e pequenos reflexos brilham na superfície. A câmera desliza devagar para a esquerda.',
    edicao: null,
  },
  parametros: {},
  pendente: [
    PENDENTE_BOCA,
    'Não foi encontrado guia oficial de prompt do Q3: estrutura e tamanho ideal.',
    'Sintaxe de vários planos.',
    'Idioma do prompt e da fala.',
    'Referência por [@nome] só na API oficial da Vidu.',
    'Teto do prompt subiu para 4.000 em 16/11/2026 pelo limite oficial; não foi medido se texto mais longo melhora o vídeo.',
  ],
};

export const FICHA_HAPPYHORSE_11: FichaDeVideo = {
  ids: ['alibaba/happyhorse-1.1'],
  nome: 'HappyHorse 1.1',
  provedor: 'replicate',
  // o motor nunca manda várias fotos ao HappyHorse (com fotos ele muda de modo)
  dicas: {
    video_inteiro: GENERICA_VIDEO_INTEIRO + ' Uma ação simples por cena.',
    cena_sem_imagem: GENERICA_CENA_SEM_IMAGEM,
    cena_com_imagem: 'Diga só a ação e o movimento de câmera, em uma frase.',
  },
  como_escrever:
    'Com uma imagem (primeiro quadro), o prompt é curto e só de ação, como no exemplo oficial ("A cat running ' +
    'on the grass"). Com 2 a 9 imagens o modelo vira referência para vídeo: cite cada uma por [Image N], na ' +
    'ordem do envio, nomeando o objeto. A API aceita qualquer idioma; o inglês padroniza os termos de câmera.',
  molde: { plano_unico: '{sujeito} {ação}, {movimento de câmera}.' },
  ancora_imagem: null,
  referencias: null,
  cortes: {
    sintaxe: 'nenhuma',
    padrao: 'continuo',
    plano_unico: '',
    max_planos: 1,
    plano_min_s: 3,
    plano_max_s: 15,
    geracao_max_s: 15,
  },
  silencio: 'The person listens with lips closed, calm expression.',
  linhas_fixas: [],
  negativo: null,
  evitar: ['Citar [Image 2] sem dizer o que ela é', 'Imagem pequena, borrada ou muito comprimida na referência'],
  evitar_palavras: [...ADJETIVOS_VAZIOS],
  idioma: { direcao: 'en', fala_pt: 'nao_documentada' },
  tamanho: 'curto',
  max_chars: 2500,
  limite_fonte: 'O README do Replicate declara 2.500 caracteres (conferido em 17/11/2026); o schema segue sem maxLength. A API da Alibaba aceita 5.000, pela pesquisa de 16/11/2026.',
  faixa_ideal: {
    // só texto: 2 exemplos, de 186 a 2.429; larga demais para orientar
    cena_sem_imagem: null,
    cena_com_imagem: {
      min: 110,
      max: 720,
      fonte: 'indireta',
      certeza: 'baixa',
      fonte_texto:
        'Repositório da equipe Model Studio da Alibaba, não a documentação: 30 a 60 caracteres chineses (convertido) e até cerca de 720 em ação complexa. Conferido em 17/11/2026.',
    },
    edicao: null,
  },
  exemplos: {
    cena_sem_imagem:
      'Um campo de girassóis balança com o vento no fim da tarde, com colinas verdes ao fundo e nuvens passando devagar. A câmera desliza baixo entre as flores, num movimento suave para a frente. Luz dourada do sol baixo.',
    cena_com_imagem:
      'Reflexos de luz deslizam devagar pela superfície do produto, firme no lugar, enquanto a câmera se aproxima devagar.',
    edicao: null,
  },
  parametros: {},
  pendente: [
    PENDENTE_BOCA,
    'Se a versão 1.1 gera som e em que idiomas.',
    'Guia oficial de estilo de prompt (a Alibaba publica só a referência da API).',
    'Se o Replicate põe marca d’água.',
    'Com fotos junto do quadro o modelo muda de modo (referência para vídeo): o motor não as manda.',
  ],
};

export const FICHA_ALEPH_2: FichaDeVideo = {
  ids: ['runwayml/aleph-2'],
  nome: 'Runway Aleph 2',
  provedor: 'replicate',
  dicas: {
    video_inteiro: GENERICA_VIDEO_INTEIRO,
    cena_sem_imagem: GENERICA_CENA_SEM_IMAGEM,
    cena_com_imagem: GENERICA_CENA_COM_IMAGEM,
    edicao: 'Diga o que mudar em uma frase: o quê e como fica. O resto do vídeo fica igual.',
  },
  como_escrever:
    'Em inglês: verbo de ação (change, replace, add, remove, re-light, re-style) e a transformação. Comece ' +
    'simples e acrescente detalhe só se precisar; o modelo preserva tudo o que não foi pedido. Uma mudança por ' +
    'vez. Um quadro já editado é a forma mais forte de travar a aparência.',
  molde: {
    plano_unico: '{Change|Replace|Add|Remove|Re-light|Re-style} {alvo} {to/with} {estado final}.',
    edicao: '{pedido}. Keep everything else the same.',
  },
  ancora_imagem: null,
  referencias: null,
  cortes: {
    sintaxe: 'nenhuma',
    padrao: 'continuo',
    plano_unico: '',
    max_planos: 1,
    plano_min_s: 2,
    plano_max_s: 30,
    geracao_max_s: 30,
  },
  silencio: '',
  linhas_fixas: [],
  negativo: null,
  evitar: [
    'Pedido vago',
    'Várias mudanças de uma vez antes de a primeira funcionar',
    'Vídeo deitado esperando sair vertical',
  ],
  evitar_palavras: [],
  idioma: { direcao: 'en', fala_pt: 'nao_documentada' },
  tamanho: 'curto',
  max_chars: 1000,
  limite_fonte: 'O schema do Replicate não declara limite (conferido em 16/11/2026); a API da Runway limita o prompt do aleph2 a 1.000 caracteres (docs.dev.runwayml.com, conferido em 17/11/2026).',
  faixa_ideal: {
    cena_sem_imagem: null,
    cena_com_imagem: null,
    edicao: {
      min: 20,
      max: 100,
      fonte: 'exemplos',
      certeza: 'media',
      fonte_texto:
        '12 exemplos oficiais do guia do Aleph 2.0 (de 20 a 46) e do Replicate (até 76); o guia pede instrução simples e precisa. Conferido em 17/11/2026.',
    },
  },
  exemplos: {
    cena_sem_imagem: null,
    cena_com_imagem: null,
    edicao: 'Troque o fundo por um céu de fim de tarde.',
  },
  parametros: {},
  pendente: [
    'Idioma e tamanho do prompt.',
    'Se o som original é preservado.',
    'A frase "Keep everything else the same." vem do guia do Wan 2.7; o guia do Aleph diz que o modelo já preserva o resto.',
  ],
};

export const FICHA_WAN_27_EDIT: FichaDeVideo = {
  ids: ['wan-video/wan-2.7-videoedit'],
  nome: 'Wan 2.7 Edit',
  provedor: 'replicate',
  dicas: {
    video_inteiro: GENERICA_VIDEO_INTEIRO,
    cena_sem_imagem: GENERICA_CENA_SEM_IMAGEM,
    cena_com_imagem: GENERICA_CENA_COM_IMAGEM,
    edicao: 'Peça uma mudança por vez e diga o que fica igual. Cenas de até 5 s editam melhor.',
  },
  como_escrever:
    'Em inglês, específico, uma mudança por vez, dizendo o que se mantém, como nos exemplos oficiais: "Keep ' +
    'the {sujeito}\'s actions the same, but change…" e "Keep everything else the same". Com imagem de ' +
    'referência, diga "from the image". Evite mover objetos de lugar, mudar traço fino do rosto e mudar a física.',
  molde: {
    plano_unico:
      'Keep {o que fica} the same, but {verbo} {alvo} {estado final}. Keep everything else the same.',
    edicao: 'Keep the actions, camera motion and timing the same, but {pedido}. Keep everything else the same.',
  },
  ancora_imagem: null,
  referencias: null,
  cortes: {
    sintaxe: 'nenhuma',
    padrao: 'continuo',
    plano_unico: '',
    max_planos: 1,
    plano_min_s: 2,
    plano_max_s: 10,
    geracao_max_s: 10,
  },
  silencio: '',
  linhas_fixas: [],
  negativo: null,
  evitar: ['Mover objetos de lugar', 'Mudar traço fino do rosto', 'Mudar a física', 'Vídeo acima de 10 s'],
  evitar_palavras: [],
  idioma: { direcao: 'en', fala_pt: 'nao_documentada' },
  tamanho: 'curto',
  max_chars: 1000,
  limite_fonte: 'O schema do Replicate não declara limite (conferido em 16/11/2026); a API da Alibaba aceita 5.000, pela pesquisa de 16/11/2026; teto nosso, abaixo dele.',
  faixa_ideal: {
    cena_sem_imagem: null,
    cena_com_imagem: null,
    edicao: {
      min: 50,
      max: 180,
      fonte: 'exemplos',
      certeza: 'media',
      fonte_texto:
        '30 exemplos oficiais do guia de edição da Alibaba e do Replicate (mediana 79); regra: uma mudança clara por instrução. Conferido em 17/11/2026.',
    },
  },
  exemplos: {
    cena_sem_imagem: null,
    cena_com_imagem: null,
    edicao: 'Mude a hora do dia para a noite e mantenha o resto igual.',
  },
  parametros: {},
  pendente: ['O prompt em português (só chinês e inglês documentados).'],
};

// Grok vídeo (xAI) pelo Replicate. Schema do Replicate lido em 20/11/2026: prompt sem
// limite declarado (o README do R2V diz até 4.096 caracteres), sem campo de som nem de
// negativo. Não há guia oficial de prompt do Grok vídeo encontrado: a ficha segue o
// formato comum (sujeito, ação, lugar, câmera), sem faixa ideal (sem fonte).
export const FICHA_GROK_VIDEO: FichaDeVideo = {
  ids: ['xai/grok-imagine-video', 'xai/grok-imagine-video-1.5'],
  nome: 'Grok Imagine Video',
  provedor: 'replicate',
  dicas: {
    video_inteiro: GENERICA_VIDEO_INTEIRO,
    cena_sem_imagem: 'Diga quem aparece, o que faz, onde e como a câmera anda, em frases curtas.',
    cena_com_imagem: 'Diga o que acontece a partir da imagem e como a câmera anda; a imagem já define o visual.',
  },
  aviso: 'O Grok gera som junto com a cena; na montagem, a narração entra no lugar dele.',
  como_escrever:
    'Em inglês, frases curtas e concretas: sujeito, ação com direção e velocidade, lugar e luz, e o ' +
    'movimento de câmera no fim. Com imagem inicial, só o que acontece a partir dela, sem descrever de novo ' +
    'o que a imagem já mostra. Uma ação principal por cena.',
  molde: {
    plano_unico: '{sujeito} {ação com direção e velocidade} in {lugar}, {luz}. {movimento de câmera}.',
  },
  ancora_imagem: null,
  referencias: null,
  cortes: {
    sintaxe: 'nenhuma',
    padrao: 'continuo',
    plano_unico: '',
    max_planos: 1,
    plano_min_s: 1,
    plano_max_s: 15,
    geracao_max_s: 15,
  },
  silencio: 'The person keeps lips closed, calm expression, no talking.',
  linhas_fixas: [],
  negativo: null,
  evitar: ['Texto escrito na cena', 'Mais de uma ação principal', 'Pessoa famosa ou artista'],
  evitar_palavras: [...ADJETIVOS_VAZIOS],
  idioma: { direcao: 'en', fala_pt: 'nao_documentada' },
  tamanho: 'curto',
  max_chars: 4000,
  limite_fonte: 'Schema do Replicate sem limite declarado; o README do Grok R2V diz até 4.096. Conferido em 20/11/2026.',
  faixa_ideal: { cena_sem_imagem: null, cena_com_imagem: null, edicao: null },
  exemplos: {
    cena_sem_imagem:
      'Uma xícara de café fumega sobre uma mesa de madeira perto da janela, com a luz da tarde entrando e as cortinas balançando de leve. A câmera desliza devagar para a direita.',
    cena_com_imagem:
      'Uma névoa leve passa devagar pela frente do produto, que fica firme no lugar, e a luz muda aos poucos. A câmera se aproxima devagar.',
    edicao: null,
  },
  parametros: {},
  pendente: [
    PENDENTE_BOCA,
    'Não foi encontrado guia oficial de prompt do Grok vídeo: estrutura e tamanho ideal.',
    'Idioma do prompt e da fala.',
    'Medir na homologação se o 1.5 (prévia) segue a imagem inicial melhor que o clássico.',
  ],
};

export const FICHA_GROK_R2V: FichaDeVideo = {
  ids: ['xai/grok-imagine-r2v'],
  nome: 'Grok Imagine R2V',
  provedor: 'replicate',
  dicas: {
    video_inteiro: GENERICA_VIDEO_INTEIRO,
    cena_sem_imagem:
      'Conte a cena citando o que está nas fotos: a pessoa, o objeto, a roupa, o lugar. As fotos guiam; não viram o primeiro quadro.',
    cena_com_imagem: 'Este modelo não começa de imagem: as fotos marcadas guiam a cena.',
  },
  aviso: 'De 1 a 7 fotos que guiam a cena. Não começa de imagem nem continua a cena anterior.',
  como_escrever:
    'Em inglês, frases curtas: diga o que acontece usando o que está nas fotos (a pessoa, o objeto, a roupa, ' +
    'o lugar), onde e como a câmera anda. As fotos são referência de conteúdo e estilo, não o primeiro quadro.',
  molde: {
    plano_unico: '{sujeito das fotos} {ação} with {objeto das fotos} in {lugar}, {luz}. {movimento de câmera}.',
  },
  ancora_imagem: null,
  // o Replicate não documenta token para citar cada foto: a ordem do input e o papel
  // por extenso. Conferir na homologação se o modelo segue o papel de cada uma.
  referencias: {
    token: 'reference image {n}',
    primeira_e_o_quadro: false,
    max: 7,
    papel: 'Reference image {n} is part of this scene; keep it recognizable.',
    papeis: {
      pessoa: 'Reference image {n} is the person in the scene; keep the face, hair and body identical.',
      objeto: 'Reference image {n} is an object in the scene; keep its shape, colors and label identical.',
      roupa: 'Reference image {n} is the outfit the person wears; keep it identical.',
      lugar: 'Reference image {n} is the place where the scene happens; keep the setting recognizable.',
    },
  },
  cortes: {
    sintaxe: 'nenhuma',
    padrao: 'continuo',
    plano_unico: '',
    max_planos: 1,
    plano_min_s: 1,
    plano_max_s: 10,
    geracao_max_s: 10,
  },
  silencio: 'The person keeps lips closed, calm expression, no talking.',
  linhas_fixas: [],
  negativo: null,
  evitar: ['Texto escrito na cena', 'Pedir que uma foto vire o primeiro quadro', 'Pessoa famosa ou artista'],
  evitar_palavras: [...ADJETIVOS_VAZIOS],
  idioma: { direcao: 'en', fala_pt: 'nao_documentada' },
  tamanho: 'curto',
  max_chars: 4000,
  limite_fonte: 'README do Grok R2V no Replicate: prompt até 4.096 caracteres. Conferido em 20/11/2026.',
  faixa_ideal: { cena_sem_imagem: null, cena_com_imagem: null, edicao: null },
  exemplos: {
    cena_sem_imagem:
      'A garrafa da foto aparece sobre a mesa de madeira, ao lado de folhas verdes e de um pano de linho, com luz suave de janela. A câmera se aproxima devagar da garrafa.',
    cena_com_imagem: null,
    edicao: null,
  },
  parametros: {},
  pendente: [
    PENDENTE_BOCA,
    'Não há token documentado para citar cada foto: medir se o modelo segue o papel escrito.',
    'Não foi encontrado guia oficial de prompt do Grok R2V.',
  ],
};

/** Modelo sem ficha: o envio de antes (sem sintaxe de cortes, silêncio e correção de sempre). */
export const FICHA_GENERICA: FichaDeVideo = {
  ids: [],
  nome: 'Genérica',
  provedor: 'replicate',
  dicas: {
    video_inteiro: GENERICA_VIDEO_INTEIRO,
    cena_sem_imagem: GENERICA_CENA_SEM_IMAGEM,
    cena_com_imagem: GENERICA_CENA_COM_IMAGEM,
    edicao: GENERICA_EDICAO,
  },
  como_escrever:
    'Em inglês, curto: uma ação do sujeito e um movimento de câmera por plano, em frases afirmativas e com ' +
    'detalhe visível no lugar de adjetivo. Com imagem inicial, descreva o que acontece depois, sem redescrever ' +
    'a foto. Duração, proporção e som vão nos parâmetros, nunca no texto.',
  molde: {
    plano_unico: '{ação do sujeito}, {um movimento de câmera}.',
    edicao:
      'Change only this: {pedido}. Keep everything else identical: same camera motion, framing, timing, ' +
      'people and gestures.',
  },
  ancora_imagem: null,
  referencias: null,
  cortes: {
    sintaxe: 'nenhuma',
    padrao: 'continuo',
    plano_unico: '',
    max_planos: 1,
    plano_min_s: 2,
    plano_max_s: 15,
    geracao_max_s: 15,
  },
  silencio: 'The person does not talk: lips stay closed, warm natural expression, voiceover only.',
  linhas_fixas: [],
  negativo: null,
  evitar: [],
  evitar_palavras: [],
  idioma: { direcao: 'en', fala_pt: 'nao_documentada' },
  tamanho: 'curto',
  max_chars: 2500,
  limite_fonte: 'Modelo sem ficha: limite oficial não conferido; teto escolhido por nós.',
  faixa_ideal: { cena_sem_imagem: null, cena_com_imagem: null, edicao: null },
  exemplos: {
    cena_sem_imagem:
      'Um bolo de chocolate com cobertura brilhante, com calda quente escorrendo devagar pelas laterais, sobre um suporte de vidro no balcão de uma confeitaria. A câmera gira devagar ao redor do bolo. Luz suave e quente vinda do alto.',
    cena_com_imagem:
      'O fundo desfoca aos poucos e a luz fica mais quente, com o produto firme no lugar. A câmera se aproxima devagar.',
    edicao: null,
  },
  parametros: {},
  pendente: [PENDENTE_BOCA, 'Modelo sem ficha: escrever a ficha pela documentação oficial antes de usar.'],
};

/** As 16 fichas: as 14 do relatório da pesquisa e as do Grok (20/11/2026). */
export const FICHAS: readonly FichaDeVideo[] = [
  FICHA_KLING_4,
  FICHA_KLING_3,
  FICHA_WAN_3,
  FICHA_VEO_31,
  FICHA_SEEDANCE_2,
  FICHA_CINEMA_STUDIO_4,
  FICHA_RUNWAY_GEN_45,
  FICHA_LUMA_RAY_32,
  FICHA_LTX_23,
  FICHA_PIXVERSE_6_MAX,
  FICHA_VIDU_Q3,
  FICHA_HAPPYHORSE_11,
  FICHA_ALEPH_2,
  FICHA_WAN_27_EDIT,
  FICHA_GROK_VIDEO,
  FICHA_GROK_R2V,
];

/**
 * Ficha do modelo (sem ficha: a genérica, sintaxe 'nenhuma'). Com os limites do
 * catálogo, o teto por geração fica no menor dos dois: o catálogo manda no que o
 * modelo aceita (ex.: Luma com foto inicial só faz 5 s).
 */
export function fichaDe(modelId: string | null | undefined, limits?: LimitesDeDuracao): FichaDeVideo {
  const base = (modelId ? FICHAS.find((f) => f.ids.includes(modelId)) : undefined) ?? FICHA_GENERICA;
  if (!limits) return base;
  const max = Array.isArray(limits.durations) && limits.durations.length
    ? Math.max(...limits.durations)
    : limits.duration_max ?? limits.max_duration_s;
  if (typeof max !== 'number' || !Number.isFinite(max) || max <= 0) return base;
  const geracao = Math.min(base.cortes.geracao_max_s, max);
  if (geracao === base.cortes.geracao_max_s) return base;
  return {
    ...base,
    cortes: { ...base.cortes, geracao_max_s: geracao, plano_max_s: Math.min(base.cortes.plano_max_s, geracao) },
  };
}

/** O que o texto do campo é (os mesmos contextos da dica sob o campo). */
export type ContextoDaFaixa = 'video_inteiro' | 'cena_sem_imagem' | 'cena_com_imagem' | 'edicao' | 'refazer';

/**
 * A faixa ideal da ficha no contexto do campo. A ideia do vídeo vai ao roteirista e o
 * Refazer é instrução de mudança, não o prompt inteiro: os dois ficam sem faixa (null).
 */
export function faixaIdealDe(ficha: FichaDeVideo, contexto: ContextoDaFaixa): FaixaIdeal | null {
  if (contexto === 'cena_sem_imagem' || contexto === 'cena_com_imagem' || contexto === 'edicao') {
    return ficha.faixa_ideal[contexto];
  }
  return null;
}

/**
 * O exemplo pronto da ficha no contexto do campo ("Ver exemplo"), nos mesmos contextos de
 * `faixaIdealDe`: a ideia do vídeo e o Refazer ficam sem exemplo (null).
 */
export function exemploDe(ficha: FichaDeVideo, contexto: ContextoDaFaixa): string | null {
  if (contexto === 'cena_sem_imagem' || contexto === 'cena_com_imagem' || contexto === 'edicao') {
    return ficha.exemplos[contexto];
  }
  return null;
}

/**
 * A faixa vale por plano: com N planos numa geração, N × a faixa, sem passar do teto do
 * modelo (`maxChars`) e com o mínimo nunca acima do máximo. Planos inválidos contam 1;
 * `maxChars` não finito ou ≤ 0 = sem teto.
 */
export function faixaPorPlanos(
  faixa: Pick<FaixaIdeal, 'min' | 'max'>,
  planos: number,
  maxChars: number,
): { min: number; max: number; por_plano: { min: number; max: number } } {
  const n = Number.isInteger(planos) && planos >= 1 ? planos : 1;
  const teto = Number.isFinite(maxChars) && maxChars > 0 ? maxChars : Infinity;
  const max = Math.min(faixa.max * n, teto);
  const min = Math.min(faixa.min * n, max);
  return { min, max, por_plano: { min: faixa.min, max: faixa.max } };
}

/**
 * As linhas do fim no contexto da cena: as fixas, as da imagem inicial (`comImagem`) e as de
 * pessoa em cena (`comPessoa`), nessa ordem. O adaptador nunca as corta.
 */
export function linhasFixasDe(ficha: FichaDeVideo, ctx: { comImagem: boolean; comPessoa: boolean }): string[] {
  return [
    ...ficha.linhas_fixas,
    ...(ctx.comImagem ? ficha.linhas_fixas_com_imagem ?? [] : []),
    ...(ctx.comPessoa ? ficha.linhas_fixas_com_pessoa ?? [] : []),
  ];
}

/** Toda linha do fim que a ficha pode acrescentar, em qualquer contexto (para a IA não duplicar). */
export function todasAsLinhasFixas(ficha: FichaDeVideo): string[] {
  return linhasFixasDe(ficha, { comImagem: true, comPessoa: true });
}
