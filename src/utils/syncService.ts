// Sincronização inteligente com o backend central (Fase 3)
// Envia em lote os registos com synced=false quando há internet e sessão ativa.
import type {HistoryRecord} from '../types/agro';

const API_BASE = (import.meta as any).env?.VITE_API_URL || 'http://localhost:8000';
const TOKEN_KEY = 'agrodoenca_token';
const PAPEL_KEY = 'agrodoenca_papel';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

// Papel do utilizador em sessão (agricultor | extensionista | administrador)
// usado para restringir o Painel Epidemiológico a técnicos e gestores.
export function getPapel(): string | null {
  return localStorage.getItem(PAPEL_KEY);
}

export function setPapel(papel: string | null): void {
  if (papel) localStorage.setItem(PAPEL_KEY, papel);
  else localStorage.removeItem(PAPEL_KEY);
}

async function apiFetch<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {'Content-Type': 'application/json'};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${path}`, {...options, headers});
  if (res.status === 401) {
    setToken(null);
    throw new Error('Sessão expirada. Inicie sessão novamente.');
  }
  if (!res.ok) {
    const corpo = await res.json().catch(() => ({}));
    throw new Error((corpo as any).detail || `Erro ${res.status} em ${path}`);
  }
  return res.json() as Promise<T>;
}

export function apiLogin(email: string, password: string) {
  return apiFetch<{access_token: string; papel: string; nome: string}>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({email, password}),
  });
}

export function apiRegister(nome: string, email: string, password: string, papel = 'agricultor') {
  return apiFetch('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({nome, email, password, papel}),
  });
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
  if (!getToken()) throw new Error('Sem sessão.');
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

// Dados do Painel Epidemiológico (Fase 4)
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
