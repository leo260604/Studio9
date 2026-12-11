import { Component, type ErrorInfo, type ReactNode } from "react";

/** Fängt unerwartete Render-Fehler ab, damit statt einer leeren weißen Seite ein Hinweis erscheint. */
export class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Studio 9: unerwarteter Fehler", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas p-6">
        <div className="max-w-lg rounded-2xl border border-silver bg-white p-8 shadow-pop">
          <h1 className="text-xl font-semibold text-strong">Da ist etwas schiefgelaufen</h1>
          <p className="mt-2 text-sm text-muted">
            Die Seite konnte nicht angezeigt werden. Lade sie neu. Bleibt der Fehler, hilft die Meldung unten (und die Browser-Konsole, F12) bei der Analyse.
          </p>
          <pre className="mt-4 overflow-auto rounded-lg bg-light p-3 text-xs text-brand">{this.state.error.message}</pre>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-navy"
          >
            Neu laden
          </button>
        </div>
      </div>
    );
  }
}
