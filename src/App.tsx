import {useState} from 'react';
import {DashboardView} from './components/DashboardView';
import {SobreModal} from './components/SobreModal';
import {useTheme} from './hooks/useTheme';

// Componente raiz: painel operacional + modal "Sobre" + notificações + tema
export default function App() {
  // Abre diretamente no painel operacional de campo — sem login, sem ecrã de entrada
  const [sobreAberto, setSobreAberto] = useState(false);
  // Mensagem temporária (toast) exibida no canto inferior
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  // Estado global do modo diurno/noturno persistido localmente
  const {isDark, toggleTheme} = useTheme();

  // Exibe uma notificação rápida e remove-a automaticamente após 3,2 segundos
  const handleNotify = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  return (
    <>
      <DashboardView
        isDark={isDark}
        onToggleTheme={toggleTheme}
        onAbrirSobre={() => setSobreAberto(true)}
        onNotify={handleNotify}
      />

      {sobreAberto && <SobreModal onClose={() => setSobreAberto(false)} />}

      {/* Aviso flutuante acessível (toast) para feedback imediato ao utilizador */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-5 right-5 z-50 px-4 py-2.5 rounded-full apple-glass-elevated border border-[#BECABC]/40 dark:border-[#3F493F]/60 text-[#181D18] dark:text-[#DFE4DB] text-xs font-semibold flex items-center gap-1.5 shadow-xl"
        >
          <i className="bi bi-info-circle text-sm text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
          <span>{toastMsg}</span>
        </div>
      )}
    </>
  );
}
