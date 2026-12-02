// Acessibilidade: leitura por voz dos resultados (Web Speech API, português — Fase 2)
export function temSuporteVoz(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function pararFala(): void {
  if (temSuporteVoz()) window.speechSynthesis.cancel();
}

export function falar(texto: string, onFim?: () => void): boolean {
  if (!temSuporteVoz()) {
    onFim?.();
    return false;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(texto);
  utterance.lang = 'pt-PT';
  utterance.rate = 0.95;
  const voz = window.speechSynthesis.getVoices().find((v) => v.lang?.startsWith('pt'));
  if (voz) utterance.voice = voz;
  if (onFim) utterance.onend = onFim;
  window.speechSynthesis.speak(utterance);
  return true;
}

// Leitura do resultado do diagnóstico visual (classes ONNX) por voz
export function falarRecomendacoes(nome: string, tipo: string, recomendacoes: string[]): boolean {
  const partes = [
    `Diagnóstico: ${nome}.`,
    `Tipo: ${tipo}.`,
    'Ações recomendadas:',
    ...recomendacoes.map((r, i) => `${i + 1}. ${r}.`),
  ];
  return falar(partes.join(' '));
}
