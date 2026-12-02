/** "4:5" → "4 / 5" para o aspect-ratio. */
export function aspectOf(ratio: string | undefined): string {
  const match = ratio?.match(/^([\d.]+):([\d.]+)$/);
  return match ? `${match[1]} / ${match[2]}` : "4 / 5";
}
