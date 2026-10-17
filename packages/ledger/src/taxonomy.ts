// Occurrence types adapted from CAMEO/PLOVER, extended with non-political families.
export const taxonomy = {
  diplomacy: {
    label: "Diplomacy",
    types: {
      statement: "Public statement, comment or position",
      consult: "Talks, visits, meetings, negotiations",
      agree: "Agreement, deal, treaty, joint declaration",
      request: "Demand, appeal or call for action",
      accuse: "Accusation, blame, condemnation",
      reject: "Rejection, refusal, veto, walkout",
      concede: "Concession, apology, release, easing",
      recognize: "Recognition or de-recognition of a state or government",
    },
  },
  cooperation: {
    label: "Cooperation",
    types: {
      military: "Military cooperation, arms transfer, basing, alliance step",
      economic: "Economic cooperation, investment, trade agreement",
      intelligence: "Intelligence or security cooperation",
      aid: "Humanitarian, economic or military aid",
    },
  },
  coercion: {
    label: "Coercion",
    types: {
      threaten: "Threat, ultimatum, warning of force",
      sanction: "Sanctions, embargo, tariffs used as pressure, asset freeze",
      mobilize: "Mobilization, deployment, exercise, posture change",
      seize: "Seizure, blockade, interdiction, expulsion",
      arrest: "Arrest, detention, prosecution of a political actor",
      withdraw: "Withdrawal, pull-back, de-escalation step",
    },
  },
  conflict: {
    label: "Conflict",
    types: {
      airstrike: "Air strike",
      missile: "Missile or rocket attack",
      drone: "Drone attack",
      artillery: "Artillery or shelling",
      ground: "Ground assault, raid, advance or capture",
      naval: "Naval engagement or attack on shipping",
      bombing: "Bombing or attack on civilians by non-state actors",
      killing: "Targeted killing or assassination",
      cyber: "Cyber attack or sabotage",
      ceasefire: "Ceasefire, truce or its violation",
      casualties: "Casualty or damage report",
    },
  },
  protest: {
    label: "Protest",
    types: {
      demonstration: "Demonstration or rally",
      strike: "Labour strike",
      riot: "Riot or violent unrest",
    },
  },
  politics: {
    label: "Politics",
    types: {
      election: "Election, referendum or result",
      leadership: "Change of leader or government",
      appointment: "Appointment or dismissal",
      legislation: "Law, decree or regulation",
      judiciary: "Court ruling or investigation",
      coup: "Coup or attempted coup",
      policy: "Policy announcement or reversal",
    },
  },
  economy: {
    label: "Economy",
    types: {
      macro: "Growth, inflation, employment data",
      monetary: "Central bank and monetary policy",
      fiscal: "Budget, debt and fiscal policy",
      trade: "Trade flows, tariffs, export controls",
      markets: "Markets, currencies, commodities",
      corporate: "Corporate deal, earnings, collapse",
    },
  },
  technology: {
    label: "Technology",
    types: {
      capability: "New capability, product or breakthrough",
      industry: "Semiconductors, AI, telecoms, space industry",
      regulation: "Technology regulation or export control",
      incident: "Outage, breach or failure",
    },
  },
  energy: {
    label: "Energy",
    types: {
      supply: "Production, supply or disruption",
      infrastructure: "Pipelines, grids, plants",
      deal: "Energy deal or contract",
      nuclear: "Civil nuclear programme or incident",
    },
  },
  health: {
    label: "Science & health",
    types: {
      outbreak: "Disease outbreak",
      research: "Scientific result",
      policy: "Health policy",
    },
  },
  disaster: {
    label: "Disaster",
    types: {
      earthquake: "Earthquake or volcano",
      storm: "Storm, flood or drought",
      fire: "Wildfire",
      accident: "Industrial or transport accident",
      famine: "Famine or food crisis",
    },
  },
  society: {
    label: "Society",
    types: {
      migration: "Migration and displacement",
      crime: "Crime and security incident",
      rights: "Rights and civil society",
    },
  },
} as const;

export type Family = keyof typeof taxonomy;

export const families = Object.keys(taxonomy) as Family[];

export const occurrenceTypes: string[] = Object.entries(taxonomy).flatMap(
  ([family, { types }]) => Object.keys(types).map((type) => `${family}.${type}`)
);

export const familyOf = (type: string): Family => {
  const [family] = type.split(".");
  return family && family in taxonomy ? (family as Family) : "society";
};

export const isOccurrenceType = (type: string): boolean =>
  occurrenceTypes.includes(type);

export const taxonomyForPrompt = (): string =>
  Object.entries(taxonomy)
    .map(
      ([family, { types }]) =>
        `${family}: ${Object.entries(types)
          .map(([type, description]) => `${family}.${type} (${description})`)
          .join("; ")}`
    )
    .join("\n");
