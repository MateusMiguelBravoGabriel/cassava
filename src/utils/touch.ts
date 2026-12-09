// Feedback tátil nativo (Fase 6) — vibração leve nos toques principais.
// No browser (web) é ignorado silenciosamente; no Android usa o plugin Haptics do Capacitor.
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';

export async function vibrar(): Promise<void> {
  try {
    if (Capacitor.isNativePlatform()) {
      await Haptics.impact({ style: ImpactStyle.Light });
    }
  } catch {
    // Haptics indisponível — nunca rebentar a app por causa de vibração
  }
}
