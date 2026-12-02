import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error'
    };
  }

  handleRecover = () => {
    try {
      Object.keys(localStorage).forEach(k => {
        if (k.startsWith('mae_lpg_')) localStorage.removeItem(k);
      });
    } catch {}
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#FDF9F0] flex items-center justify-center p-6">
          <div className="bg-white border-2 border-amber-300 rounded-2xl shadow-xl max-w-md w-full p-6 text-center space-y-4">
            <h2 className="text-lg font-black text-[#061A48]">
              Maa Ashapura Enterprise CRM
            </h2>
            <p className="text-xs text-slate-600">
              A cached data mismatch occurred after updating the application ({this.state.errorMessage}).
            </p>
            <button
              onClick={this.handleRecover}
              className="px-4 py-2.5 bg-gradient-to-r from-[#DC2626] to-[#EA580C] text-white text-xs font-extrabold rounded-xl shadow-md cursor-pointer"
            >
              Reset Local Cache &amp; Reload CRM
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
