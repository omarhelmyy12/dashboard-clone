import { createContext, useContext } from "react";

// Referentially-stable actions bag for the Phase 3 two-context split.
// See docs/phase3-architecture.md §1 (design) and §2 (stability proof).
//
// The VALUE placed on this context by App is built once (useMemo([]) over a latest-ref), so its
// identity never changes across renders. Any component that consumes ONLY actions therefore never
// re-renders because of a state change — which is what lets React.memo bail on the extracted views.
export const ActionsContext = createContext(null);

// Hook consumers use to read the stable actions. Throwing on a missing provider turns a wiring
// mistake into a loud error instead of a silent `undefined` destructure (charter failure mode:
// "a view that renders because a value happens to be undefined-tolerant").
export function useActions() {
  const ctx = useContext(ActionsContext);
  if (ctx === null) {
    throw new Error("useActions() must be used within an <ActionsContext.Provider>");
  }
  return ctx;
}
