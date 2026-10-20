import { protectedProcedure } from "../index";

// The reader's views, served from projections (ARCHITECTURE.md §7).
export const readerRouter = {
  status: protectedProcedure.handler(() => ({ ok: true })),
};
