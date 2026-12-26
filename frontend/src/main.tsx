import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { App } from './app/App';
import './document.css';

const container = document.getElementById('root');
if (!container) throw new Error('Elemento raiz não encontrado');

createRoot(container).render(
  <StrictMode>
    <HashRouter>
      <App apiBaseUrl={import.meta.env.VITE_API_BASE_URL} />
    </HashRouter>
  </StrictMode>,
);
