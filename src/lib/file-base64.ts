/** Lê um arquivo como base64 puro (sem o prefixo `data:...,`), para mandar a uma edge function. */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]+,/, ""));
    reader.onerror = () => reject(new Error("Não deu para ler uma das imagens."));
    reader.readAsDataURL(file);
  });
}
