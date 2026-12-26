import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('WORLDNEXA UI error boundary caught:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let friendly = 'Something went wrong while loading this view.';
    try {
      const parsed = JSON.parse(this.state.message) as { error?: string; path?: string };
      if (parsed.error) {
        friendly = `Access or data error${parsed.path ? ` (${parsed.path})` : ''}: ${parsed.error}`;
      }
    } catch {
      friendly = this.state.message || friendly;
    }

    return (
      <div className="min-h-screen bg-[#F6F8FB] flex items-center justify-center px-6 py-16">
        <div className="max-w-lg w-full bg-white border border-slate-200 rounded-lg p-8">
          <p className="text-xs font-medium text-blue-700 mb-2">WORLDNEXA</p>
          <h1 className="text-2xl font-semibold text-[#0B1F3A] mb-3">Unable to display this page</h1>
          <p className="text-sm text-slate-600 leading-relaxed mb-6">{friendly}</p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, message: '' });
              window.location.href = '/';
            }}
            className="px-4 py-2 text-sm font-medium bg-[#0B1F3A] text-white rounded-md hover:bg-[#132C4E] transition-colors"
          >
            Return to Homepage
          </button>
        </div>
      </div>
    );
  }
}
