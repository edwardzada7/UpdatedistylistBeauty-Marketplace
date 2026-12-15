import React from "react";
import { isChunkLoadError, reloadOnceForChunkError } from "@/utils/lazyWithRetry";

/**
 * Catches render/load errors so the app never shows a blank white page.
 * A failed screen chunk triggers one automatic reload; anything else shows a Reload card.
 */
export default class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("AppErrorBoundary caught:", error, info);
    if (isChunkLoadError(error)) reloadOnceForChunkError();
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50 p-6" data-testid="app-error-boundary">
        <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-lg">
          <h2 className="text-lg font-semibold text-gray-900">Something went wrong loading this page</h2>
          <p className="mt-2 text-sm text-gray-600">Please reload to try again.</p>
          <div className="mt-4 flex gap-2">
            <button className="flex-1 rounded-full bg-pink-500 py-2 font-semibold text-white" onClick={() => window.location.reload()}>
              Reload
            </button>
            <button
              className="flex-1 rounded-full bg-purple-100 py-2 font-semibold text-purple-700"
              onClick={() => { window.location.href = "/"; }}
            >
              Go home
            </button>
          </div>
        </div>
      </div>
    );
  }
}
