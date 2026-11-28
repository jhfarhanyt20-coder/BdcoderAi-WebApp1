import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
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
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('BdcoderAI ErrorBoundary caught:', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090C12] p-6 text-slate-100">
        <div className="w-full max-w-md rounded-xl border border-slate-800 bg-[#111622] p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-red-400">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <h1 className="text-base font-semibold">Something went wrong</h1>
          </div>
          <p className="text-xs leading-relaxed text-slate-400 break-words">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 transition-colors"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Reload BdcoderAI</span>
          </button>
        </div>
      </div>
    );
  }
}
