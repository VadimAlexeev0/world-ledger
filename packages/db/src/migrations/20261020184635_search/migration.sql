-- Full-text search over names, aliases, titles, headlines and propositions (ARCHITECTURE.md §3).
-- The Ledger writer keeps it in step: a subject's rows are replaced whenever its text changes.
CREATE VIRTUAL TABLE `search` USING fts5(
  `kind` UNINDEXED,
  `id` UNINDEXED,
  `text`,
  tokenize = 'unicode61 remove_diacritics 2'
);
