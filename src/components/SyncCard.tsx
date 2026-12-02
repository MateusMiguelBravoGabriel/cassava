// Cartão de Sessão & Sincronização (Fase 3)
// Login/registro JWT, envio manual e contagem de registos pendentes.
import {useState} from 'react';
import {apiLogin, apiRegister, getPapel, getToken, setPapel, setToken, syncPending, marcarSincronizados} from '../utils/syncService';
import type {HistoryRecord} from '../types/agro';

interface SyncCardProps {
  history: HistoryRecord[];
  persistHistory: (items: HistoryRecord[]) => void;
  onNotify: (msg: string) => void;
  isOnline: boolean;
  onSessaoMudou?: () => void;
}

export function SyncCard({history, persistHistory, onNotify, isOnline, onSessaoMudou}: SyncCardProps) {
  const [temToken, setTemToken] = useState<boolean>(() => getToken() !== null);
  const [modo, setModo] = useState<'login' | 'registo'>('login');
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [aSincronizar, setASincronizar] = useState(false);

  const pendentes = history.filter((h) => !h.synced).length;

  async function submeter(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (modo === 'registo') {
        await apiRegister(nome, email, password);
        onNotify('Conta criada. Agora entre com email e palavra-passe.');
        setModo('login');
        return;
      }
      const resposta = await apiLogin(email, password);
      setToken(resposta.access_token);
      setPapel(resposta.papel);
      setTemToken(true);
      onNotify('Sessão iniciada. Sincronização automática ativa.');
      onSessaoMudou?.();
      await sincronizar();
    } catch (ex) {
      onNotify(ex instanceof Error ? ex.message : 'Erro na autenticação.');
    }
  }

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

      {temToken ? (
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
          <button
            type="button"
            onClick={() => {
              setToken(null);
              setPapel(null);
              setTemToken(false);
              onSessaoMudou?.();
              onNotify('Sessão terminada.');
            }}
            className="px-4 py-2 rounded-full apple-pill-btn text-xs font-semibold"
          >
            Terminar sessão
          </button>
        </div>
      ) : (
        <form onSubmit={submeter} className="flex flex-col gap-2">
          {modo === 'registo' && (
            <input
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Nome completo"
              required
              className="px-4 py-2 rounded-2xl apple-glass-well border-0 text-sm text-[#181D18] dark:text-[#DFE4DB] placeholder:text-[#3F493F] dark:placeholder:text-[#899487] focus:outline-none focus:ring-2 focus:ring-[#00602A]/30"
            />
          )}
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email"
            required
            className="px-4 py-2 rounded-2xl apple-glass-well border-0 text-sm text-[#181D18] dark:text-[#DFE4DB] placeholder:text-[#3F493F] dark:placeholder:text-[#899487] focus:outline-none focus:ring-2 focus:ring-[#00602A]/30"
          />
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Palavra-passe (mín. 8 caracteres)"
            minLength={8}
            required
            className="px-4 py-2 rounded-2xl apple-glass-well border-0 text-sm text-[#181D18] dark:text-[#DFE4DB] placeholder:text-[#3F493F] dark:placeholder:text-[#899487] focus:outline-none focus:ring-2 focus:ring-[#00602A]/30"
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#00602A] dark:bg-[#1B7A3C] text-white hover:opacity-95 transition text-xs font-semibold"
            >
              <span className="material-symbols-outlined text-sm" aria-hidden="true">login</span>
              <span>{modo === 'login' ? 'Entrar' : 'Criar conta'}</span>
            </button>
            <button
              type="button"
              onClick={() => setModo(modo === 'login' ? 'registo' : 'login')}
              className="px-4 py-2 rounded-full apple-pill-btn text-xs font-semibold"
            >
              {modo === 'login' ? 'Não tem conta? Criar' : 'Já tem conta? Entrar'}
            </button>
          </div>
          <p className="text-[11px] text-[#3F493F] dark:text-[#BECABC]">
            A sessão ativa a sincronização automática com o servidor (requer backend em execução).
          </p>
        </form>
      )}
    </article>
  );
}
