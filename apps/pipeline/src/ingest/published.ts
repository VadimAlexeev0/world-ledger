// A publication time is no later than the moment the item was first seen (21 Oct 2026). Some feeds
// label local time as UTC: The Wire's sitemap stamps India's time "+00:00" and Daily Maverick's feed
// at times South Africa's "GMT", which put articles up to five and a half hours in the future, out of
// order in the feed and dated wrongly in their events. A time past the first sighting cannot be
// true; the sighting stands in, and the five-minute discovery keeps it within minutes of publication.

// Clocks differ a little between a source's server and ours.
const CLOCK_SKEW_MS = 10 * 60_000;

export const plausiblePublished = (
  published: Date | null,
  seenAt: Date
): Date | null =>
  published && published.getTime() > seenAt.getTime() + CLOCK_SKEW_MS
    ? seenAt
    : published;
