import { t } from "../i18n";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { Logo } from "./Brand/Logo";

type Props = { children: ReactNode; /** Only a part of INChat is inside: the rest stays, and this part can be opened again. */ part?: boolean };
type State = { hasError: boolean };

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("INChat could not render this screen:", error, info.componentStack);
    // A page that this version loads only when it is opened is gone once a newer version is live: the newer one is opened then.
    if (!/dynamically imported module|module script failed|preload CSS/i.test(error.message)) return;
    let last = Date.now();
    try { last = Number(sessionStorage.getItem("inchat-renewed") ?? 0); sessionStorage.setItem("inchat-renewed", String(Date.now())); } catch { /* not kept: the button is there */ }
    if (Date.now() - last > 60_000) window.location.reload();
  }

  render() {
    if (this.state.hasError && this.props.part) {
      return <div className="so-empty part-error" role="alert"><strong>{t("This part stopped working")}</strong><p>{t("The rest of INChat still works.")}</p>
        <button type="button" className="so-primary" onClick={() => this.setState({ hasError: false })}>{t("Try again")}</button></div>;
    }
    if (this.state.hasError) {
      return <main className="render-error-screen" role="alert">
        <section className="render-error-card">
          <Logo height={132} full />
          <h1>{t("This screen could not be displayed")}</h1>
          <p>{t("Your saved account and messages are unchanged. Reload INChat to try again.")}</p>
          <button type="button" className="primary-button" onClick={() => window.location.reload()}>{t("Reload INChat")}</button>
        </section>
      </main>;
    }

    return this.props.children;
  }
}
