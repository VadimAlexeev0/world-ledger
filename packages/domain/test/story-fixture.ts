import type { StoryView } from "../src/contracts/story";

// A small story for the editor's contracts: a strike near Aram with a disputed target and a toll,
// and a postponed vote. Times are fixed, so what counts as young is fixed too.

export const LOADED = Date.UTC(2026, 2, 3, 12);
const HOUR = 3_600_000;
const FILED = LOADED - HOUR;

const sources: StoryView["sources"] = [
  {
    id: "reuters",
    name: "Reuters",
    kind: "wire",
    bloc: "west",
    originGroup: "thomson-reuters",
    country: "GB",
  },
  {
    id: "kna",
    name: "KNA",
    kind: "state_media",
    bloc: "kestria",
    originGroup: "ke-state",
    country: "KE",
  },
  {
    id: "herald",
    name: "Kestria Herald",
    kind: "outlet",
    bloc: "kestria",
    originGroup: "ke-herald",
    country: "KE",
  },
];

const assertion = (
  id: string,
  claimId: string,
  sourceId: string,
  actorLabel: string,
  stance: StoryView["assertions"][number]["stance"] = "asserts",
  actorEntityId: string | null = null
): StoryView["assertions"][number] => ({
  id,
  claimId,
  documentId: `doc_${sourceId}`,
  sourceId,
  stance,
  actorEntityId,
  actorLabel,
  via: [],
  text: `${actorLabel} said something about ${claimId}.`,
  textEnglish: null,
  quoted: false,
  publishedAt: FILED,
});

const claim = (
  id: string,
  eventId: string,
  proposition: string,
  extra: Partial<StoryView["claims"][number]> = {}
): StoryView["claims"][number] => ({
  id,
  eventId,
  proposition,
  modality: "fact",
  central: true,
  selfAttested: false,
  highImpact: null,
  quantity: null,
  time: null,
  label: null,
  judgedKey: null,
  judged: null,
  createdAt: FILED,
  rivals: [],
  ...extra,
});

export const storyView = (): StoryView => ({
  story: {
    id: "st_a",
    title: "Strike near Aram",
    status: "developing",
    significance: 2,
    revision: 0,
    createdAt: FILED,
    lastMaterialAt: FILED,
  },
  edition: null,
  editedAt: null,
  clock: 5,
  loadedAt: LOADED,
  events: [
    {
      id: "ev_strike",
      headline:
        "Kestrian strike on a fuel depot near the Velorian port of Aram kills two workers",
      type: "conflict.airstrike",
      time: { start: Date.UTC(2026, 2, 2), precision: "day" },
      placeLabel: "Aram",
      placeEntityId: "ent_aram",
      country: "VE",
      impact: "medium",
      scheduled: false,
      background: false,
      createdAt: FILED,
      participants: [{ entityId: "ent_kestria", role: "actor" }],
    },
    {
      id: "ev_vote",
      headline: "Parliament postpones vote",
      type: "politics.legislation",
      time: { start: Date.UTC(2026, 2, 3), precision: "day" },
      placeLabel: null,
      placeEntityId: null,
      country: "VE",
      impact: "low",
      scheduled: false,
      background: false,
      createdAt: FILED,
      participants: [],
    },
  ],
  claims: [
    claim(
      "cl_struck",
      "ev_strike",
      "Kestrian forces struck a fuel depot near Aram"
    ),
    claim(
      "cl_toll",
      "ev_strike",
      "Two workers were killed in the strike near Aram",
      {
        quantity: {
          value: 2,
          upper: null,
          bound: "exact",
          measure: "workers killed",
        },
        time: { start: Date.UTC(2026, 2, 2), precision: "day" },
      }
    ),
    claim(
      "cl_hub",
      "ev_strike",
      "The site Kestrian forces struck near Aram was a military logistics hub"
    ),
    claim(
      "cl_civilian",
      "ev_strike",
      "Kestrian forces targeted a civilian site near Aram",
      {
        modality: "allegation",
      }
    ),
    claim(
      "cl_postponed",
      "ev_vote",
      "Veloria's parliament postponed a vote on emergency powers",
      {
        selfAttested: true,
      }
    ),
    claim(
      "cl_struck2",
      "ev_strike",
      "Kestria struck a fuel depot near the port of Aram"
    ),
  ],
  assertions: [
    assertion(
      "as_1",
      "cl_struck",
      "reuters",
      "the Velorian defence ministry",
      "asserts",
      "ent_mod"
    ),
    assertion(
      "as_2",
      "cl_toll",
      "reuters",
      "the Velorian defence ministry",
      "asserts",
      "ent_mod"
    ),
    assertion(
      "as_3",
      "cl_hub",
      "kna",
      "Kestria's military",
      "asserts",
      "ent_kestria"
    ),
    assertion(
      "as_4",
      "cl_civilian",
      "reuters",
      "the Velorian defence ministry",
      "asserts",
      "ent_mod"
    ),
    assertion(
      "as_5",
      "cl_civilian",
      "kna",
      "Kestria's military",
      "denies",
      "ent_kestria"
    ),
    assertion("as_6", "cl_postponed", "reuters", "Reuters"),
    assertion("as_7", "cl_postponed", "herald", "Kestria Herald"),
    assertion(
      "as_8",
      "cl_struck2",
      "herald",
      "the Velorian defence ministry",
      "asserts",
      "ent_mod"
    ),
  ],
  sources,
  entities: [
    {
      id: "ent_aram",
      name: "Aram",
      type: "place",
      description: "Port city",
      country: "VE",
      hasCoords: true,
    },
    {
      id: "ent_kestria",
      name: "Kestria Armed Forces",
      type: "organization",
      description: null,
      country: "KE",
      hasCoords: false,
    },
    {
      id: "ent_mod",
      name: "Ministry of Defence of Veloria",
      type: "organization",
      description: null,
      country: "VE",
      hasCoords: false,
    },
  ],
  relations: [
    {
      id: "rel_1",
      subjectId: "ent_kestria",
      type: "opposes",
      objectId: "ent_mod",
      label: null,
      validFrom: null,
      validTo: null,
      claims: [{ claimId: "cl_struck", stance: "backs", label: null }],
    },
  ],
  outside: [],
  related: [
    {
      id: "st_b",
      title: "Kestria strikes Aram depot",
      status: "developing",
      revision: 0,
      createdAt: FILED,
      editedAt: null,
      total: 1,
      events: [
        {
          id: "ev_dup",
          headline: "Kestrian strike near Aram",
          type: "conflict.airstrike",
          time: { start: Date.UTC(2026, 2, 2), precision: "day" },
          placeLabel: "Aram",
          background: false,
          scheduled: false,
          createdAt: FILED,
          claims: 2,
          participants: ["ent_kestria"],
          gist: "Kestrian forces struck a fuel depot near Aram",
        },
      ],
      shared: ["Aram"],
    },
  ],
  topics: [
    {
      id: "tp_war",
      slug: "the-veloria-kestria-war",
      name: "The Veloria–Kestria war",
      stories: 3,
    },
  ],
  storyTopics: [],
  storyLinks: [],
});
