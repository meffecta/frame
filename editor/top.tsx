import type { ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";

export interface Said {
  text: string;
  bad?: boolean;
}

/** The bar at the top: where you are, how it went, and what to do about it. */
export function Top({ nav, said, children }: { nav: ComponentChildren; said?: Said; children?: ComponentChildren }) {
  return (
    <header class="top">
      <h1>Frame</h1>
      {nav}
      <p class={said?.bad ? "message bad" : "message"} role="status">
        {said?.text}
      </p>
      {children}
    </header>
  );
}

/** Ask before the page is closed with something unsaved in it. */
export function useGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [dirty]);
}
