import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { AppErrorBoundary } from './components/ErrorBoundary';
import { Toaster } from './components/base/toast/toast';
import { DirectionProvider } from './components/foundations/direction/direction';
import { I18nProvider, useI18n } from './core/i18n';
import './index.css';

const AppRoot: React.FC = () => {
  const { locale } = useI18n();
  return (
    <DirectionProvider locale={locale}>
      <AppErrorBoundary>
        <App />
        <Toaster position="top-center" limit={3} duration={4500} />
      </AppErrorBoundary>
    </DirectionProvider>
  );
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <I18nProvider>
      <AppRoot />
    </I18nProvider>
  </React.StrictMode>
);
