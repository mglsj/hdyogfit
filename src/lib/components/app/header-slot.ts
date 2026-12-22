import { createContext, type Snippet } from 'svelte';

type HeaderSlots = {
	/** Before the title: the button that shows or hides the sidebar. */
	start?: Snippet;
	/** At the end: the owner's bell. */
	end?: Snippet;
};

/** The app layout provides these to all page headers. */
const [getSlots, setHeaderSlots] = createContext<() => HeaderSlots>();
export { setHeaderSlots };
export const headerSlots = () => getSlots()();
