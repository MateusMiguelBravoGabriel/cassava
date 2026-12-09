// Ponto de entrada principal da aplicação React
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Service Worker apenas na versão web (PWA).
// Na app Android nativa (build --mode android via Capacitor) não há PWA:
// sem manifest, sem sw.js e sem cache Workbox dentro do APK.
if (import.meta.env.MODE !== 'android' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', {scope: '/'}).catch(() => {
      // Sem Service Worker (ex.: http simples) a app funciona igual — o offline
      // fica a cargo do Capacitor/WebView no Android e do browser cache na web.
    });
  });
}

// Monta a árvore React no elemento raiz do index.html
createRoot(document.getElementById('root')!).render(<App />);
