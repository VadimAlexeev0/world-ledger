import { Centered } from "@/components/screen";
import { Body, Serif } from "@/components/type";

// The native reader is rebuilt on the new views (AGENT-LOOP-PLAN.md §11.4, milestone 9).
const Today = () => (
  <Centered>
    <Serif className="text-foreground text-2xl">World Ledger</Serif>
    <Body className="text-muted mt-2 text-center">
      The reader is being rebuilt.
    </Body>
  </Centered>
);

export default Today;
