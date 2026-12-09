// Sincronização com o backend central (Fase 3 + Fase 5)
// O servidor aceita diagnósticos anónimos (offline-first, sem login obrigatório):
// envia em lote os registos com synced=false quando há internet.
import type {HistoryRecord} from '../types/agro';

const API_BASE = (import.meta as any).env?.VITE_API_URL || 'http://localhost:8000';

async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {'Content-Type': 'application/json'};
  const res = await fetch(`${API_BASE}${path}`, {...options, headers});
  if (!res.ok) {
    const corpo = await res.json().catch(() => ({}));
    throw new Error((corpo as any).detail || `Erro ${res.status} em ${path}`);
  }
  return res.json() as Promise<T>;
}

// Converte um registo do histórico local no payload esperado pelo backend
function paraPayload(h: HistoryRecord) {
  return {
    id: h.id,
    data: h.timestamp || new Date().toISOString(),
    cultura: h.culturaId ?? (h.cultura.toLowerCase().includes('milho') ? 'milho' : 'mandioca'),
    doenca: h.classeId || h.titulo,
    confianca: h.confianca,
    severidade: h.severidade ?? null,
    latitude: h.coords?.lat ?? null,
    longitude: h.coords?.lon ?? null,
    provincia: h.provincia ?? null,
    municipio: h.talhao ?? null,
    origem: h.origem,
  };
}

// Envia os registos pendentes; devolve os ids confirmados pelo servidor
export async function syncPending(items: HistoryRecord[]): Promise<string[]> {
  if (!navigator.onLine) throw new Error('Sem internet.');
  const pendentes = items.filter((h) => !h.synced);
  if (pendentes.length === 0) return [];
  const resposta = await apiFetch<{ids_sincronizados: string[]; duplicados: string[]}>(
    '/api/diagnostics/sync',
    {method: 'POST', body: JSON.stringify({registos: pendentes.map(paraPayload)})}
  );
  return [...resposta.ids_sincronizados, ...resposta.duplicados];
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
