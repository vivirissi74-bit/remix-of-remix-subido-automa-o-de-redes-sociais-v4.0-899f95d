// Código curto do vídeo ("V-3F9A"): o mesmo arquivo que o conector usa no
// servidor (supabase/functions/_shared/video-code.ts, sem imports). A tela
// mostra o código e a pessoa pede ao Claude dela "edite o vídeo V-3F9A";
// o conector acha o vídeo pelo mesmo cálculo.

export { parseVideoCode, videoCode } from "../../supabase/functions/_shared/video-code";
