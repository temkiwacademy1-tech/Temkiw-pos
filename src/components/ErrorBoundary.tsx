import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.error) {
      let friendlyMessage = 'เกิดข้อผิดพลาดในการเชื่อมต่อฐานข้อมูล กรุณาลองรีเฟรชหน้าเว็บ';
      try {
        const parsed = JSON.parse(this.state.error.message) as { error?: string };
        if (parsed?.error) {
          friendlyMessage = `สิทธิ์การเข้าถึงหรือการบันทึกข้อมูลขัดข้อง: ${parsed.error}`;
        }
      } catch {
        if (this.state.error.message) {
          friendlyMessage = this.state.error.message;
        }
      }

      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-blue-100 rounded-xl p-6 space-y-4 text-center shadow-xs">
            <h1 className="font-display text-lg font-bold text-blue-900">
              TEMKIW ACADEMY POS
            </h1>
            <p className="text-sm text-red-600 break-words">{friendlyMessage}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors"
            >
              โหลดหน้าเว็บใหม่
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
