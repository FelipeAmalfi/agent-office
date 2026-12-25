import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { DemoApp } from './DemoApp';
import '../styles.css';
import './demo.css';

const container = document.getElementById('root');
if (!container) throw new Error('Elemento raiz não encontrado');

createRoot(container).render(<StrictMode><HashRouter><DemoApp /></HashRouter></StrictMode>);
