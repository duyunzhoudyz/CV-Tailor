import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { AppErrorBoundary } from './components/ErrorBoundary';
import { Toaster } from './components/base/toast/toast';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
      <Toaster position="bottom-end" limit={3} duration={4500} />
    </AppErrorBoundary>
  </React.StrictMode>
);
