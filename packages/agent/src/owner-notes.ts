// The owner's notes to an editor (LEARNING-PLAN.md §4, "Redo with my note"): what the owner said
// when asking for the run again, set after the opening as an instruction for this run only.

/** The notes as a block after the opening; nothing when there are none. */
export const ownerNotesBlock = (notes: readonly string[]): string =>
  notes.length === 0
    ? ""
    : `\n\n<owner_notes>
The owner asked for this run, and said why:
${notes.map((n) => `- "${n.replaceAll("\n", " ").trim()}"`).join("\n")}
Put right what the owner names, within your rules: the rules still hold, so where a note asks for something they do not allow, follow the rules and say so in your last reason.
</owner_notes>`;
