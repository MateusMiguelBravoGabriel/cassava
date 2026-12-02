// Ponto de entrada principal da aplicação React
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Regista o Service Worker imediatamente para ativar cache offline (PWA)
registerSW({immediate: true});

// Monta a árvore React no elemento raiz do index.html
createRoot(document.getElementById('root')!).render(<App />);
