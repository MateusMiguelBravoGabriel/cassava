// Acessibilidade: leitura por voz dos resultados em português (FASE 8)
//
// BUG CORRIGIDO (reportado em campo: "voz não funciona"):
// A Web Speech API (window.speechSynthesis) NÃO EXISTE dentro do WebView
// Android do Capacitor — daí o botão de voz não fazer nada no APK.
// Agora usamos o plugin NATIVO @capacitor-community/text-to-speech (motor
// TTS do próprio Android, funciona offline com as vozes instaladas no
// telemóvel) e mantemos a Web Speech apenas como fallback no navegador.
import {Capacitor} from '@capacitor/core';
import {TextToSpeech} from '@capacitor-community/text-to-speech';

const IDIOMA = 'pt-PT';
// Velocidade um pouco abaixo do normal — mais fácil de seguir no campo
// (mutável: as Definições "Voz e Áudio" (Fase F) permitem escolher normal/lenta)
let VELOCIDADE = 0.9;

/** Define a velocidade da leitura (1.0 = normal, valores menores = mais lenta). */
export function definirVelocidadeFala(v: number): void {
  VELOCIDADE = Math.min(1.5, Math.max(0.4, v));
}

/** Indica se há sintetizador de voz disponível (nativo ou navegador). */
export function temSuporteVoz(): boolean {
  if (Capacitor.isNativePlatform()) return true; // plugin nativo sempre presente
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

function somNativa(): boolean {
  return Capacitor.isNativePlatform();
}

// Referência para o fallback Web Speech (para poder parar)
let falaWebAtiva: SpeechSynthesisUtterance | null = null;

/** Para qualquer leitura em curso (nativa e/ou navegador). */
export function pararFala(): void {
  if (somNativa()) {
    void TextToSpeech.stop().catch(() => {
      /* nada a parar */
    });
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  falaWebAtiva = null;
}

/**
 * Fala o texto em português. Devolve true se a leitura começou.
 * Mantém a assinatura síncrona usada pelos componentes; no nativo a leitura
 * corre por conta do plugin e `onFim` é chamado quando termina.
 */
export function falar(texto: string, onFim?: () => void): boolean {
  if (!temSuporteVoz()) {
    onFim?.();
    return false;
  }
  pararFala();

  if (somNativa()) {
    // Plugin nativo Android/iOS — resolve quando a leitura termina
    TextToSpeech.speak({
      text: texto,
      lang: IDIOMA,
      rate: VELOCIDADE,
      pitch: 1.0,
      category: 'ambient',
    })
      .then(() => onFim?.())
      .catch(() => {
        // Motor TTS sem voz pt instalada ou indisponível → tenta o fallback
        falarWeb(texto, onFim);
      });
    return true;
  }

  return falarWeb(texto, onFim);
}

// Fallback: Web Speech API (apenas navegador; não existe no WebView Android)
function falarWeb(texto: string, onFim?: () => void): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onFim?.();
    return false;
  }
  const utterance = new SpeechSynthesisUtterance(texto);
  utterance.lang = IDIOMA;
  utterance.rate = VELOCIDADE;
  const voz = window.speechSynthesis.getVoices().find((v) => v.lang?.startsWith('pt'));
  if (voz) utterance.voice = voz;
  if (onFim) utterance.onend = onFim;
  falaWebAtiva = utterance;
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
