import React from 'react';

import ReactDOM from 'react-dom/client';

import './index.css';
import './styles/scoreboard.css';
import './styles/summary.css';
import App from './App';
import { initSentry } from './lib/sentry';
import reportWebVitals from './reportWebVitals';

initSentry();

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

reportWebVitals(import.meta.env.DEV ? console.log : undefined);
