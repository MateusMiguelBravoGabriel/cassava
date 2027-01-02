// Cartão de Sincronização (Fase 3 + Fase 5)
// Envio manual e contagem de registos pendentes — sem login: o servidor
// aceita diagnósticos anónimos (offline-first, sem conta obrigatória).
import {useState} from 'react';
import {syncPending, marcarSincronizados, servidorConfigurado, enderecoServidor} from '../utils/syncService';
import {mensagemAmigavel} from '../utils/mensagens';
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
      onNotify(mensagemAmigavel(ex));
    } finally {
      setASincronizar(false);
    }
  }

  return (
    <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-col gap-3">
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <i className="bi bi-arrow-repeat text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
          <h2 className="font-headline text-lg font-semibold text-[#181D18] dark:text-[#DFE4DB]">
            Sincronização
          </h2>
        </div>
        <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${isOnline ? 'bg-[#DCFFE3] text-[#00602A] dark:bg-[#1B3A24] dark:text-[#80DA91]' : 'bg-[#FFF1CC] text-[#8A6D1B] dark:bg-[#3A3018] dark:text-[#F2CE73]'}`}>
          {isOnline ? 'Online' : 'Offline'}
        </span>
      </header>

      <p className="text-xs text-[#3F493F] dark:text-[#BECABC]">
        {!servidorConfigurado()
          ? 'Servidor central ainda não configurado — os diagnósticos ficam guardados no telefone e podem ser exportados como cópia de segurança.'
          : pendentes === 0
            ? 'Tudo sincronizado com o servidor central.'
            : `${pendentes} registo(s) à espera de envio ao servidor central.`}
      </p>

      {/* Quando há servidor configurado, mostramos o endereço para onde os
          dados vão — o agricultor/extensionista pode confirmar que é o certo. */}
      {servidorConfigurado() && (
        <p className="text-[11px] text-[#3F493F] dark:text-[#BECABC] break-all">
          <i className="bi bi-hdd-network mr-1" aria-hidden="true"></i>
          Servidor: {enderecoServidor()}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={sincronizar}
          disabled={aSincronizar || !isOnline || pendentes === 0}
          className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[48px] rounded-full bg-[#00602A] dark:bg-[#1B7A3C] text-white hover:opacity-95 transition text-xs font-semibold disabled:opacity-50"
        >
          <i className="bi bi-cloud-arrow-up-fill text-sm" aria-hidden="true"></i>
          <span>{aSincronizar ? 'A sincronizar…' : 'Sincronizar agora'}</span>
        </button>
      </div>
      <p className="text-[11px] text-[#3F493F] dark:text-[#BECABC]">
        Sem conta nem palavra-passe: os diagnósticos são enviados de forma anónima (requer backend em execução).
      </p>
    </article>
  );
}
