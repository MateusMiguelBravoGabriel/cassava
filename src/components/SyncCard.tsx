// Cartão de Sincronização (Fase 3 + Fase 5)
// Envio manual e contagem de registos pendentes — sem login: o servidor
// aceita diagnósticos anónimos (offline-first, sem conta obrigatória).
import {useState} from 'react';
import {syncPending, marcarSincronizados} from '../utils/syncService';
import type {HistoryRecord} from '../types/agro';

interface SyncCardProps {
  history: HistoryRecord[];
  persistHistory: (items: HistoryRecord[]) => void;
  onNotify: (msg: string) => void;
  isOnline: boolean;
}

export function SyncCard({history, persistHistory, onNotify, isOnline}: SyncCardProps) {
  const [aSincronizar, setASincronizar] = useState(false);

  const pendentes = history.filter((h) => !h.synced).length;

  async function sincronizar() {
    setASincronizar(true);
    try {
      const ids = await syncPending(history);
      if (ids.length > 0) {
        persistHistory(marcarSincronizados(history, ids));
        onNotify(`✅ ${ids.length} registo(s) sincronizado(s).`);
      } else {
        onNotify('Tudo já está sincronizado.');
      }
    } catch (ex) {
      onNotify(ex instanceof Error ? ex.message : 'Falha na sincronização.');
    } finally {
      setASincronizar(false);
    }
  }

  return (
    <article className="p-5 sm:p-6 rounded-3xl apple-glass flex flex-col gap-3">
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="material-symbols-outlined text-[#00602A] dark:text-[#80DA91]" aria-hidden="true">cloud_sync</span>
          <h2 className="font-headline text-lg font-semibold text-[#181D18] dark:text-[#DFE4DB]">
            Sincronização
          </h2>
        </div>
        <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${isOnline ? 'bg-[#DCFFE3] text-[#00602A] dark:bg-[#1B3A24] dark:text-[#80DA91]' : 'bg-[#FFF1CC] text-[#8A6D1B] dark:bg-[#3A3018] dark:text-[#F2CE73]'}`}>
          {isOnline ? 'Online' : 'Offline'}
        </span>
      </header>

      <p className="text-xs text-[#3F493F] dark:text-[#BECABC]">
        {pendentes === 0
          ? 'Todos os diagnósticos estão no servidor central.'
          : `${pendentes} registo(s) à espera de internet para sincronizar.`}
      </p>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={sincronizar}
          disabled={aSincronizar || !isOnline || pendentes === 0}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#00602A] dark:bg-[#1B7A3C] text-white hover:opacity-95 transition text-xs font-semibold disabled:opacity-50"
        >
          <span className="material-symbols-outlined text-sm" aria-hidden="true">sync</span>
          <span>{aSincronizar ? 'A sincronizar…' : 'Sincronizar agora'}</span>
        </button>
      </div>
      <p className="text-[11px] text-[#3F493F] dark:text-[#BECABC]">
        Sem conta nem palavra-passe: os diagnósticos são enviados de forma anónima (requer backend em execução).
      </p>
    </article>
  );
}
