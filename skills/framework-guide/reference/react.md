# React: rules

Generated from `rules/react/` by `agent-skills manifest --write`; change the rule files, not this one.

- **react/create-root** (high, 19+): The app mounts with `createRoot` or `hydrateRoot` from `react-dom/client`. Fix: Create the root once and call `render` on it. [source](https://react.dev/blog/2024/04/25/react-19-upgrade-guide)
- **react/removed-legacy** (high, 19+): Code uses `useRef` or callback refs and `createContext`, never string refs or `contextTypes`. Fix: Replace string refs with `useRef` or a callback ref and legacy context with `createContext`. [source](https://react.dev/blog/2024/04/25/react-19-upgrade-guide)
- **react/use-action-state** (high, 19+): Form action state uses `useActionState` from `react`, not `useFormState` from `react-dom`. Fix: Import `useActionState` from `react`; the arguments stay the action and the initial state. [source](https://react.dev/blog/2024/12/05/react-19)
- **react/no-proptypes** (medium, 19+): Function components do not rely on `propTypes` or `defaultProps`. Fix: Type props with TypeScript and give defaults as default parameters. [source](https://react.dev/blog/2024/04/25/react-19-upgrade-guide)
- **react/ref-prop** (medium, 19+): A new React 19 function component takes `ref` as a prop instead of using `forwardRef`. Fix: Destructure `ref` from the props in new components; leave existing `forwardRef` code until you touch it. [source](https://react.dev/blog/2024/04/25/react-19-upgrade-guide)
- **react/act-import** (low, 19+): Tests import `act` from `react`, not `react-dom/test-utils`. Fix: Change the import; the call stays the same. [source](https://react.dev/blog/2024/04/25/react-19-upgrade-guide)
