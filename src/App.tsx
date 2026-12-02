import {useState} from 'react';
import {DashboardView} from './components/DashboardView';
import {LandingView} from './components/LandingView';
import {useTheme} from './hooks/useTheme';

// Componente raiz que gere a navegação entre o painel operacional, apresentação, notificações e tema
export default function App() {
  // Abre diretamente no painel operacional de campo — sem tela de login ou cadastro
  const [screen, setScreen] = useState<'dashboard' | 'landing'>('dashboard');
  // Mensagem temporária (toast) exibida no canto inferior direito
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
      {/* Alternância entre o painel principal de campo e a página de apresentação */}
      {screen === 'dashboard' ? (
        <DashboardView
          isDark={isDark}
          onToggleTheme={toggleTheme}
          onOpenLanding={() => setScreen('landing')}
          onNotify={handleNotify}
        />
      ) : (
        <LandingView
          isDark={isDark}
          onToggleTheme={toggleTheme}
          onOpenDashboard={() => setScreen('dashboard')}
        />
      )}

      {/* Aviso flutuante acessível (toast) para feedback imediato ao utilizador */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-5 right-5 z-50 px-4 py-2.5 rounded-full apple-glass-elevated border border-[#BECABC]/40 dark:border-[#3F493F]/60 text-[#181D18] dark:text-[#DFE4DB] text-xs font-semibold flex items-center gap-1.5 shadow-xl"
        >
          <span className="material-symbols-outlined text-sm text-[#00602A] dark:text-[#80DA91]" aria-hidden="true">
            info
          </span>
          <span>{toastMsg}</span>
        </div>
      )}
    </>
  );
}
