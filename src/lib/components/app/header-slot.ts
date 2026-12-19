import { createContext, type Snippet } from 'svelte';

/** The app layout provides the owner's bell to all page headers. */
const [getExtra, setHeaderExtra] = createContext<() => Snippet | undefined>();
export { setHeaderExtra };
export const headerExtra = () => getExtra()();
