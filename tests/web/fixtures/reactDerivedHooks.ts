import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/** Derived hooks for fixtures that render a single hook tree without a browser. */
export function fixtureDerivedHooks(slots: any[], nextSlot: () => number) {
  function useMemo<T>(compute: () => T, deps: readonly unknown[]) {
    const index = nextSlot();
    const previous = slots[index];
    if (
      !previous ||
      deps.length !== previous.deps.length ||
      deps.some((v, i) => !Object.is(v, previous.deps[i]))
    )
      slots[index] = { deps, value: compute() };
    return slots[index].value as T;
  }
  return {
    useMemo,
    useCallback<T>(callback: T, deps: readonly unknown[]) {
      return useMemo(() => callback, deps);
    },
    useContext<T>(context: React.Context<T>) {
      let value!: T;
      function ReadContext() {
        value = React.useContext(context);
        return null;
      }
      renderToStaticMarkup(React.createElement(ReadContext));
      return value;
    },
  };
}
