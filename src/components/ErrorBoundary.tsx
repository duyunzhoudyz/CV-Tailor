import React from 'react';
import { Button } from '@/components/base/buttons/button';
import { RiDownloadLine, RiRefreshLine } from '@remixicon/react';
import {
  ACTIVE_RESUME_KEY,
  ACTIVE_RESUME_LAST_GOOD_KEY,
  archiveCorruptPayload,
} from '../core/storageRepository';

export const STORAGE_DOC_KEY = ACTIVE_RESUME_KEY;

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || '页面渲染出现意外异常',
    };
  }

  handleExportBackup = () => {
    try {
      const raw =
        localStorage.getItem(ACTIVE_RESUME_KEY) ||
        localStorage.getItem(ACTIVE_RESUME_LAST_GOOD_KEY) ||
        '{}';
      const blob = new Blob([raw], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `resumemaker-recovery-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  };

  handleResetAndReload = () => {
    try {
      // Preserve raw active payload before clearing both slots so a broken doc cannot loop back from last_good.
      const raw = localStorage.getItem(ACTIVE_RESUME_KEY);
      if (raw !== null && raw.length > 0) {
        archiveCorruptPayload(ACTIVE_RESUME_KEY, raw, 'ERROR_BOUNDARY_RESET');
      }
      localStorage.removeItem(ACTIVE_RESUME_KEY);
      localStorage.removeItem(ACTIVE_RESUME_LAST_GOOD_KEY);
    } catch {
      // ignore
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-background-full p-6">
        <div className="w-full max-w-md rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-card">
          <h1 className="text-title-3-semibold text-text-primary">工作台遇到渲染异常</h1>
          <p className="mt-2 text-body-regular text-text-secondary">
            您的本地简历缓存仍然保留在浏览器中。建议先导出原始 JSON 备份，再重置恢复工作台。
          </p>
          <div className="mt-3 rounded-xl bg-background-secondary-default p-3 font-mono text-caption-1-medium text-text-error-primary">
            {this.state.message}
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button variant="secondary" leadingIcon={RiDownloadLine} onClick={this.handleExportBackup}>
              导出本地备份 JSON
            </Button>
            <Button variant="primary" leadingIcon={RiRefreshLine} onClick={this.handleResetAndReload}>
              重置并重新加载
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
