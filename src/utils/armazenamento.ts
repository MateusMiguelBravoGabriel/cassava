// ============================================================================
// armazenamento.ts — FASE 5: armazenamento local durável (IndexedDB)
// ----------------------------------------------------------------------------
// O histórico de diagnósticos passou a viver no IndexedDB (mais robusto que
// localStorage: aguenta volumes maiores, grava por transação e não bloqueia
// a interface). Mantém-se um fallback em localStorage para navegadores/WebView
// muito antigos e para segurança extra.
//
// Migração automática: se o IndexedDB estiver vazio e existirem registos no
// localStorage antigo (`agrodoenca_historico_v1`), são copiados uma única vez.
// O localStorage antigo NÃO é apagado — fica como cópia de segurança.
// ============================================================================

import type {HistoryRecord} from '../types/agro';

const NOME_DB = 'agrodoenca';
const VERSAO_DB = 1;
const LOJA_HISTORICO = 'historico'; // keyPath: 'id'

// Chaves no localStorage
const CHAVE_LS_FALLBACK = 'agrodoenca_historico_v2';
const CHAVE_LS_ANTIGA = 'agrodoenca_historico_v1'; // versão anterior do app

// ---------------------------------------------------------------------------
// IndexedDB — abertura e promessas base
// ---------------------------------------------------------------------------

function abrirDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível neste dispositivo.'));
      return;
    }
    const pedido = indexedDB.open(NOME_DB, VERSAO_DB);
    pedido.onupgradeneeded = () => {
      const db = pedido.result;
      if (!db.objectStoreNames.contains(LOJA_HISTORICO)) {
        db.createObjectStore(LOJA_HISTORICO, {keyPath: 'id'});
      }
    };
    pedido.onsuccess = () => resolve(pedido.result);
    pedido.onerror = () => reject(pedido.error ?? new Error('Falha ao abrir a base local.'));
  });
}

function lerIDB(db: IDBDatabase): Promise<HistoryRecord[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LOJA_HISTORICO, 'readonly');
    const loja = tx.objectStore(LOJA_HISTORICO);
    const pedido = loja.getAll();
    pedido.onsuccess = () => {
      const itens = (pedido.result as HistoryRecord[]) ?? [];
      // Ordenar do mais recente para o mais antigo (mesmo critério do UI)
      itens.sort((a, b) => {
        const ta = new Date(a.timestamp ?? a.data ?? 0).getTime() || 0;
        const tb = new Date(b.timestamp ?? b.data ?? 0).getTime() || 0;
        return tb - ta;
      });
      resolve(itens);
    };
    pedido.onerror = () => reject(pedido.error ?? new Error('Falha ao ler a base local.'));
  });
}

function escreverIDB(db: IDBDatabase, itens: HistoryRecord[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(LOJA_HISTORICO, 'readwrite');
    const loja = tx.objectStore(LOJA_HISTORICO);
    loja.clear();
    for (const item of itens) loja.put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Falha ao gravar na base local.'));
  });
}

// ---------------------------------------------------------------------------
// localStorage — leitura e escrita de contingência
// ---------------------------------------------------------------------------

function lerLS(): HistoryRecord[] {
  try {
    const bruto =
      localStorage.getItem(CHAVE_LS_FALLBACK) ?? localStorage.getItem(CHAVE_LS_ANTIGA);
    if (!bruto) return [];
    const dados = JSON.parse(bruto);
    return Array.isArray(dados) ? (dados as HistoryRecord[]) : [];
  } catch {
    return [];
  }
}

function escreverLS(itens: HistoryRecord[]): void {
  try {
    // Miniaturas (imagens base64) podem estourar o limite de ~5 MB do
    // localStorage — no fallback gravamos sem elas, o essencial é o texto.
    const leves = itens.map((i) =>
      i.thumbnail && i.thumbnail.length > 256 ? {...i, thumbnail: undefined} : i,
    );
    localStorage.setItem(CHAVE_LS_FALLBACK, JSON.stringify(leves));
  } catch {
    // Cota esgotada: não é fatal — o IndexedDB é a fonte principal.
  }
}

// ---------------------------------------------------------------------------
// API pública
// ---------------------------------------------------------------------------

/** Carrega o histórico: IndexedDB → com migração automática do localStorage antigo. */
export async function carregarHistorico(): Promise<HistoryRecord[]> {
  try {
    const db = await abrirDB();
    try {
      const doIDB = await lerIDB(db);
      if (doIDB.length > 0) return doIDB;

      // IndexedDB vazio → tentar migrar dados do localStorage antigo (1ª vez)
      const antigos = lerLS();
      if (antigos.length > 0) {
        try {
          await escreverIDB(db, antigos);
        } catch {
          /* migração best-effort */
        }
        return antigos;
      }
      return [];
    } finally {
      db.close();
    }
  } catch {
    // Sem IndexedDB (WebView muito antigo) → localStorage direto
    return lerLS();
  }
}

/** Guarda o histórico completo. IndexedDB em primeiro lugar, localStorage como fallback. */
export async function guardarHistorico(itens: HistoryRecord[]): Promise<void> {
  try {
    const db = await abrirDB();
    try {
      await escreverIDB(db, itens);
    } finally {
      db.close();
    }
    escreverLS(itens); // espelho de contingência (best-effort)
  } catch {
    escreverLS(itens);
  }
}

// ---------------------------------------------------------------------------
// Cópia de segurança (exportar / importar / fundir)
// ---------------------------------------------------------------------------

export interface Backup {
  agrodoenca_backup: 1;
  criado_em: string;
  historico: HistoryRecord[];
}

/** Valida a estrutura de um ficheiro de backup importado. */
export function validarBackup(dados: unknown): Backup | null {
  if (typeof dados !== 'object' || dados === null) return null;
  const b = dados as Record<string, unknown>;
  if (b.agrodoenca_backup !== 1) return null;
  if (!Array.isArray(b.historico)) return null;
  const itens = b.historico.filter(
    (i): i is HistoryRecord =>
      typeof i === 'object' && i !== null && typeof (i as HistoryRecord).id === 'string',
  );
  return {
    agrodoenca_backup: 1,
    criado_em: typeof b.criado_em === 'string' ? b.criado_em : new Date().toISOString(),
    historico: itens,
  };
}

/** Exporta o histórico atual como ficheiro .json transferível. */
export function exportarBackup(historico: HistoryRecord[]): void {
  const backup: Backup = {
    agrodoenca_backup: 1,
    criado_em: new Date().toISOString(),
    historico,
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], {type: 'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const hoje = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `agrodoenca_backup_${hoje}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Libertar a memória do blob (boa prática no WebView Android)
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Funde dois históricos por id — fica o registo mais recente de cada id. */
export function fundirBackup(atual: HistoryRecord[], backup: HistoryRecord[]): HistoryRecord[] {
  const mapa = new Map<string, HistoryRecord>();
  const chaveDe = (i: HistoryRecord) =>
    new Date(i.timestamp ?? i.data ?? 0).getTime() || 0;
  for (const item of atual) mapa.set(item.id, item);
  for (const item of backup) {
    const existente = mapa.get(item.id);
    if (!existente || chaveDe(item) > chaveDe(existente)) mapa.set(item.id, item);
  }
  return [...mapa.values()].sort((a, b) => chaveDe(b) - chaveDe(a));
}
