// Ponto de entrada principal da aplicação React — app nativa (Capacitor) + web
import {createRoot} from 'react-dom/client';
import 'bootstrap-icons/font/bootstrap-icons.css';
import App from './App.tsx';
import './index.css';

// Na app Android nativa, barra de estado sólida verde da marca (sem transparência)
import {Capacitor} from '@capacitor/core';
if (Capacitor.isNativePlatform()) {
  import('@capacitor/status-bar')
    .then(async ({StatusBar, Style}) => {
      await StatusBar.setBackgroundColor({color: '#14532d'});
      await StatusBar.setStyle({style: Style.Dark});
    })
    .catch(() => {
      // Sem barra de estado disponível: segue sem interromper a app
    });
}

// Monta a árvore React no elemento raiz do index.html
createRoot(document.getElementById('root')!).render(<App />);
