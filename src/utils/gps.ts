// Localização GPS (FASE 8 — correção do bug reportado em campo:
// "o GPS não marca a localização atual").
//
// CAUSA RAIZ: dentro do WebView Android do Capacitor, o navigator.geolocation
// da web raramente dispara o prompt nativo de permissão e costuma falhar em
// silêncio. O plugin NATIVO @capacitor/geolocation pede a permissão pelo
// sistema Android e lê o GPS/RED do telemóvel diretamente.
// No navegador (desenvolvimento web) mantém-se o navigator.geolocation.
import {Capacitor} from '@capacitor/core';
import {Geolocation} from '@capacitor/geolocation';

export interface Coordenadas {
  lat: number;
  lon: number;
  /** Precisão da leitura em metros (quando o dispositivo informa). */
  precisaoMetros?: number;
}

export class ErroGps extends Error {}

/** Arredonda a 4 casas decimais (~11 m) — mais do que suficiente para campo. */
function arredondar(valor: number): number {
  return Number(valor.toFixed(4));
}

// Web: prometifica o navigator.geolocation com mensagens de erro em português
function localizacaoWeb(timeoutMs = 15000): Promise<Coordenadas> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new ErroGps('GPS indisponível neste dispositivo.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: arredondar(pos.coords.latitude),
          lon: arredondar(pos.coords.longitude),
          precisaoMetros: pos.coords.accuracy,
        }),
      (erro) => {
        if (erro.code === erro.PERMISSION_DENIED) {
          reject(new ErroGps('Permissão de localização negada — ative-a nas definições do navegador.'));
        } else if (erro.code === erro.POSITION_UNAVAILABLE) {
          reject(new ErroGps('Sinal de GPS indisponível — tente ao ar livre ou com a internet ligada.'));
        } else {
          reject(new ErroGps('O GPS demorou demasiado — tente de novo ao ar livre.'));
        }
      },
      {enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000},
    );
  });
}

/**
 * Obtém a posição atual do dispositivo.
 * Nativo: pede permissão pelo sistema Android e usa o plugin Geolocation.
 * Navegador: usa navigator.geolocation com fallback de mensagens amigáveis.
 */
export async function obterLocalizacao(): Promise<Coordenadas> {
  if (Capacitor.isNativePlatform()) {
    // 1. Pede a permissão nativa (mostra o diálogo do Android na 1ª vez)
    try {
      const perm = await Geolocation.requestPermissions();
      const concedida =
        perm.location === 'granted' || perm.coarseLocation === 'granted';
      if (!concedida) {
        throw new ErroGps(
          'Permissão de localização negada — ative-a nas definições do telemóvel (AgroDoença > Permissões).',
        );
      }
    } catch (ex) {
      if (ex instanceof ErroGps) throw ex;
      // requestPermissions pode lançar em iOS/Web — segue para a leitura
    }

    // 2. Lê a posição com alta precisão (GPS) e tolerância de 15 s
    try {
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 60000,
      });
      return {
        lat: arredondar(pos.coords.latitude),
        lon: arredondar(pos.coords.longitude),
        precisaoMetros: pos.coords.accuracy,
      };
    } catch (ex) {
      const texto = ex instanceof Error ? ex.message.toLowerCase() : '';
      if (texto.includes('denied') || texto.includes('permission')) {
        throw new ErroGps(
          'Permissão de localização negada — ative-a nas definições do telemóvel (AgroDoença > Permissões).',
        );
      }
      if (texto.includes('timeout') || texto.includes('timed out')) {
        throw new ErroGps('O GPS demorou demasiado — tente de novo ao ar livre.');
      }
      throw new ErroGps(
        'Sinal de GPS indisponível — tente ao ar livre ou verifique se a localização está ativa no telemóvel.',
      );
    }
  }

  // Navegador (dev web)
  return localizacaoWeb();
}
