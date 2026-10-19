import { sql } from "drizzle-orm";

// An event's independent sources: the origin groups of the outlets whose reports it holds, the
// same reports its blocs and "Who's reporting" are counted from, so a page's figures agree.
export const eventOriginGroups = (eventId: string) =>
  sql`(select count(distinct s.origin_group) from event_document ed
    join document d on d.id = ed.document_id
    join source s on s.id = d.source_id
    where ed.event_id = ${eventId})`;
