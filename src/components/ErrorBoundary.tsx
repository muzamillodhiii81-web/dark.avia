import React from 'react';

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
      message: error.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh bg-[#080a15] text-[#faf6ff] flex items-center justify-center p-6">
          <div className="max-w-lg w-full rounded-2xl border border-white/15 bg-[#151226] p-8 space-y-4">
            <h1 className="font-display text-2xl font-bold text-white">Studio interrupted</h1>
            <p className="text-sm text-[#aca9c5] leading-relaxed">
              Something went wrong while rendering the studio or syncing account data. You can safely reload to continue.
            </p>
            <p className="text-xs font-mono text-rose-300/90 break-words bg-black/30 rounded-lg p-3 border border-rose-500/20">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-xl text-sm font-semibold text-white bg-gradient-to-b from-[#e94477] to-[#970d38] border border-[#ff5a89] hover:brightness-110 transition cursor-pointer"
            >
              Reload Studio
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
