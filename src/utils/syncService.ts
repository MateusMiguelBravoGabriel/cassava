// Sincronização com o backend central (Fase 3 + Fase 5 — reengenharia 2.0)
// O servidor aceita diagnósticos anónimos (offline-first, sem login obrigatório):
// envia em lote os registos com synced=false quando há internet.
//
// IMPORTANTE (correção da Fase 5): o app já NÃO aponta para localhost:8000.
// Sem VITE_API_URL configurado, o app é 100% offline — os diagnósticos ficam
// guardados no telemóvel (IndexedDB) até um servidor central ser definido.
import type {HistoryRecord} from '../types/agro';

// Configuração: VITE_API_URL no .env (ver .env.example). Vazio = só offline.
const API_BASE: string = ((import.meta as any).env?.VITE_API_URL ?? '').trim().replace(/\/+$/, '');

// Parâmetros de sincronização robusta
export const TAMANHO_LOTE = 100; // registos por pedido (evita payloads gigantes)
export const MAX_TENTATIVAS = 5; // tentativas de envio antes de desistir desta ronda

/** Indica se existe um servidor central configurado nesta compilação. */
export function servidorConfigurado(): boolean {
  return API_BASE.length > 0;
}

/** Endereço do servidor central configurado (string vazia se não houver).
 *  Usado no cartão de Sincronização para mostrar ao utilizador PARA ONDE
 *  os diagnósticos vão ser enviados (transparência). */
export function enderecoServidor(): string {
  return API_BASE;
}

function falhaServidor(): Error {
  return new Error(
    'Servidor central não configurado — os diagnósticos ficam guardados no telefone.',
  );
}

async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  if (!servidorConfigurado()) throw falhaServidor();
  const headers: Record<string, string> = {'Content-Type': 'application/json'};
  const res = await fetch(`${API_BASE}${path}`, {...options, headers});
  if (!res.ok) {
    const corpo = await res.json().catch(() => ({}));
    throw new Error((corpo as any).detail || `Erro ${res.status} em ${path}`);
  }
  return res.json() as Promise<T>;
}

// Converte um registo do histórico local no payload esperado pelo backend
// CORRIGIDO (auditoria): o endpoint /api/diagnostics/sync valida confiança
// entre 0 e 1 (a app guarda 0-100 → era SEMPRE rejeitado com erro 422) e
// doença tem de ser um id/classe conhecido ("Triagem inconclusiva" era
// rejeitado — o fallback correto é 'inconclusivo').
function paraPayload(h: HistoryRecord) {
  return {
    id: h.id,
    data: h.timestamp || new Date().toISOString(),
    cultura: h.culturaId ?? (h.cultura.toLowerCase().includes('milho') ? 'milho' : 'mandioca'),
    doenca: h.classeId ?? 'inconclusivo',
    confianca: Math.max(0, Math.min(1, h.confianca > 1 ? h.confianca / 100 : h.confianca)),
    severidade: h.severidade ?? null,
    latitude: h.coords?.lat ?? null,
    longitude: h.coords?.lon ?? null,
    provincia: h.provincia ?? null,
    municipio: h.talhao ?? null,
    origem: h.origem,
  };
}

// Envia os registos pendentes, em lotes, com tentativas;
// devolve os ids confirmados pelo servidor.
export async function syncPending(items: HistoryRecord[]): Promise<string[]> {
  if (!navigator.onLine) throw new Error('Sem internet — tenta outra vez com rede ativa.');
  if (!servidorConfigurado()) throw falhaServidor();
  const pendentes = items.filter((h) => !h.synced);
  if (pendentes.length === 0) return [];

  const confirmados: string[] = [];
  for (let inicio = 0; inicio < pendentes.length; inicio += TAMANHO_LOTE) {
    const lote = pendentes.slice(inicio, inicio + TAMANHO_LOTE);
    let ultimoErro: unknown = null;
    let enviado = false;
    for (let tentativa = 1; tentativa <= MAX_TENTATIVAS; tentativa++) {
      try {
        const resposta = await apiFetch<{ids_sincronizados: string[]; duplicados: string[]}>(
          '/api/diagnostics/sync',
          {method: 'POST', body: JSON.stringify({registos: lote.map(paraPayload)})},
        );
        confirmados.push(...resposta.ids_sincronizados, ...resposta.duplicados);
        enviado = true;
        break;
      } catch (ex) {
        ultimoErro = ex;
        // Espera crescente entre tentativas (1s, 2s, 4s, 8s…)
        if (tentativa < MAX_TENTATIVAS) {
          await new Promise((r) => setTimeout(r, 1000 * 2 ** (tentativa - 1)));
        }
      }
    }
    if (!enviado && ultimoErro instanceof Error) throw ultimoErro;
  }
  return confirmados;
}

// Marca como sincronizados e devolve a lista atualizada
export function marcarSincronizados(items: HistoryRecord[], ids: string[]): HistoryRecord[] {
  const conjunto = new Set(ids);
  return items.map((h) => (conjunto.has(h.id) ? {...h, synced: true} : h));
}

// ---------------------------------------------------------------------------
// Painel Epidemiológico (Fase 4) — dados agregados, públicos (sem login)
// ---------------------------------------------------------------------------

export interface StatsEpidemiologicas {
  ok: boolean;
  total: number;
  por_doenca: Record<string, number>;
  por_cultura: Record<string, number>;
  por_provincia: Record<string, number>;
  por_municipio: Record<string, number>;
  incidencia_media: number;
  evolucao_mensal: Record<string, number>;
}

export interface PontoGeo {
  id: string;
  data: string;
  cultura: string;
  doenca: string;
  severidade: number | null;
  lat: number;
  lng: number;
  provincia: string | null;
  municipio: string | null;
}

export function getStats(provincia?: string, cultura?: string) {
  const params = new URLSearchParams();
  if (provincia) params.set('provincia', provincia);
  if (cultura) params.set('cultura', cultura);
  const qs = params.toString();
  return apiFetch<StatsEpidemiologicas>(`/api/diagnostics/stats${qs ? `?${qs}` : ''}`);
}

export function getGeo() {
  return apiFetch<{ok: boolean; pontos: PontoGeo[]}>('/api/diagnostics/geo');
}
