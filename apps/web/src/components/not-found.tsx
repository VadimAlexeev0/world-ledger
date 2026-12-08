import { NotFoundState } from "@/reading/states";

// Shown for an address the app has no page for (DESIGN.md §8), in the reader's own style: the same
// title, sentence and way back as a story or entity that is not there.
const NotFound = () => (
  <div className="reader bg-rd-bg text-rd-ink min-h-svh">
    <main className="rd-page">
      <NotFoundState
        title="No such page"
        sentence="There is no page at this address."
      />
    </main>
  </div>
);

export default NotFound;
