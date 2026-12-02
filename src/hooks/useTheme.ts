import {useEffect, useState} from 'react';

// Modos visuais disponíveis na aplicação (diurno e noturno)
export type ThemeMode = 'light' | 'dark';

// Lê o tema inicial a partir da classe do HTML, localStorage ou preferência do sistema
function getInitialTheme(): ThemeMode {
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
    return 'dark';
  }
  try {
    const saved = localStorage.getItem('agrodoenca_tema_v1');
    if (saved === 'dark' || saved === 'light') return saved;
    if (window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
  } catch {
    // Ignora falhas de acesso ao armazenamento em modo privado restrito
  }
  return 'light';
}

// Hook responsável por aplicar, alternar e guardar o modo diurno/noturno
export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);

  useEffect(() => {
    const root = document.documentElement;
    const isDark = theme === 'dark';
    // Ativa ou remove a classe .dark na raiz do documento
    root.classList.toggle('dark', isDark);

    // Atualiza a cor da barra de estado móvel (PWA / navegador)
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#101510' : '#00602A');
    }

    // Persiste a escolha no dispositivo
    try {
      localStorage.setItem('agrodoenca_tema_v1', theme);
    } catch {
      // Ignora erro caso o navegador bloqueie localStorage
    }
  }, [theme]);

  // Alterna entre modo claro e modo escuro
  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  return {theme, isDark: theme === 'dark', setTheme, toggleTheme};
}
