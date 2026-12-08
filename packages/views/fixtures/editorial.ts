import type { Sentence } from "../src/contract";
import type { FixtureEditorial } from "./legacy";

// What the story and entity editors would write about the fixture's records, written by hand:
// every sentence cites real claims, and checks show the final review turn's result.

const E = {
  egypt: "ent_0mve8zcr4982e6d8831",
  saudi: "ent_0mve8zczvee4ec02174",
  houthis: "ent_0mve8zd4mcb76b82277",
  coalition: "ent_0mve8ze554794646023",
  iran: "ent_0mve8zc87fb9ce834e1",
  sisi: "ent_0mve8zcve4e31591ff8",
  parliament: "ent_0mve8zrm75e988cf846",
  ndc: "ent_0mve8zcjr31386960bd",
  mbs: "ent_0mve8zlyx488c5f251e",
  kingSalman: "ent_0mve91v0g47dee45996",
  makkah: "ent_0mve8zf7pac0276359f",
  turkey: "ent_0mve8zff40d71d194b0",
  pakistan: "ent_0mve8zfma01bac4c610",
  abdelatty: "ent_0mve8zfrz2ad5f99789",
  alRaei: "ent_0mve8zdsl4570658215",
  unsc: "ent_0mve8zgjue0909b28e3",
  riyadh: "ent_0mve8zfwl2cc59c923d",
  aden: "ent_0mve90b7232216dca5f",
  govYemen: "ent_0mve90au215b3472920",
  cairo: "ent_0mve8ze0r2dcb15aa6f",
  najran: "ent_0mve8zpyh976adf7a24",
  khamis: "ent_0mve8zv6z4a881b5678",
  taiz: "ent_0mve93b4404630a2b96",
  dhamar: "ent_0mve93b01438f9abb0d",
  sanaa: "ent_0mve8zdxi1036fea9c1",
  araghchi: "ent_0mve92gnjaf0733be16",
  russia: "ent_0mve8ze2zb6632cac93",
  ukraine: "ent_0mve8ze7548faa3be37",
  zelensky: "ent_0mve8zcn0635e31c078",
  trump: "ent_0mve8zbvbacb851f580",
  putin: "ent_0mve8zajcb8fba135ad",
  stPetersburg: "ent_0mve8zgogd9ba448561",
  leningrad: "ent_0mve92m3z523876ea75",
  kyiv: "ent_0mve92zrp09da146354",
  kherson: "ent_0mve8zfhpde0796af7c",
  zaporizhzhia: "ent_0mve92zaceafdf8f9ca",
  volyn: "ent_0mve920559fdfc4f59b",
  khmelnytskyi: "ent_0mvgepgfsab94669114",
  kovel: "ent_0mvgepgtt64de62ebda",
  odesa: "ent_0mvgeph9m892c2b94d1",
  rostov: "ent_0mve94cm454a1239738",
  us: "ent_0mve8zc33758030249d",
  starlink: "ent_0mve8zfa2a23036486e",
  musk: "ent_0mve92n9z90c4d193ee",
  witkoff: "ent_0mve8zn12e735528699",
  kushner: "ent_0mve8znde37227f11bc",
  netanyahu: "ent_0mve8zbxtc52d0643fe",
  israel: "ent_0mve8zc57ee52bf4cfa",
  france: "ent_0mvfe7okj9df3913884",
  macron: "ent_0mvfxjyhb1ed26d256e",
  paris: "ent_0mvfxjy24eb8b2c5d87",
  alberta: "ent_0mve8zfu5397a4d1691",
  canada: "ent_0mve927oj38f6c31da2",
  carney: "ent_0mve8zfci044e192e86",
  pope: "ent_0mve8za9b0bfdfb2af5",
  wainwright: "ent_0mve8zfoy342b39f69d",
} as const;

const ok = { status: "confirmed" } as const;

const s = (
  text: string,
  cites: string[],
  check: Sentence["check"] = ok
): Sentence => ({
  text,
  cites,
  check,
});

const link = (label: string, id: string) => `[${label}](${id})`;

export const editorial: FixtureEditorial = {
  stories: [
    {
      id: "st_egypt_saudi",
      title: "Egypt moves toward defending Saudi Arabia against the Houthis",
      template: "diplomacy",
      status: "developing",
      significance: 5,
      standfirst: [
        s(
          `${link("Sisi", E.sisi)} asked ${link("Egypt's parliament", E.parliament)} to authorise the defence of ${link("Saudi Arabia", E.saudi)} if the kingdom asks for help, saying only defence, not attack, is on the table.`,
          ["cl_0mve934bj27e4a57f45", "cl_0mve934bj4e511fde92"]
        ),
        s(
          `A day later ${link("Egypt's National Defence Council", E.ndc)} pledged "all necessary and possible forms of support", while MPs postponed their vote and asked what the army would actually do.`,
          [
            "cl_0mve9786m97df789d36",
            "cl_0mve9eoe05a25ccd723",
            "cl_0mve9eoe0e3995aad18",
          ],
          {
            status: "revised",
            reason:
              "Mada Masr reports a postponed vote, not a refusal; the first draft overstated what parliament did.",
            before:
              "A day later Egypt's National Defence Council pledged support, but parliament refused to vote until it knew what the army would do.",
          }
        ),
      ],
      blocks: [
        {
          kind: "actors",
          caption: "Who stands where",
          entityIds: [
            E.egypt,
            E.saudi,
            E.houthis,
            E.iran,
            E.coalition,
            E.makkah,
            E.pakistan,
            E.turkey,
            E.unsc,
          ],
          relationIds: [],
        },
        {
          kind: "facts",
          title: "What we know",
          sentences: [
            s(
              `${link("Sisi", E.sisi)} says Egypt stands ready to defend ${link("Saudi Arabia", E.saudi)} if asked, acting under the directives of ${link("King Salman", E.kingSalman)} and ${link("Mohammed bin Salman", E.mbs)}.`,
              ["cl_0mve934bj185cc2e034", "cl_0mve934bjc7f5c3058c"]
            ),
            s(
              "He says Egypt seeks no role in regional conflicts and that only defence is being discussed.",
              ["cl_0mve934bj82b76e626c", "cl_0mve934bj4e511fde92"]
            ),
            s(
              `Under Article 152 of the constitution, sending troops on a combat mission abroad needs the ${link("National Defence Council", E.ndc)} and a two-thirds vote in ${link("parliament", E.parliament)}.`,
              ["cl_0mve96l2f423c81a6cb"]
            ),
            s(
              "The House opened an emergency session on 18 October; three lawmakers say MPs demanded details of the army's role, and the session was extended by two days.",
              [
                "cl_0mve96l2fcad5d0468a",
                "cl_0mve9eoe0e3995aad18",
                "cl_0mve9eoe03a6368b5a3",
              ]
            ),
            s(
              'Mostafa Bakry, an MP close to the state, says the council approved sending forces on "a defensive mission"; the council\'s own statement does not mention troops.',
              ["cl_0mve9cqa7489c60f733", "cl_0mve9cqa7f7c87a7c8e"]
            ),
            s(
              "A senior judicial source calls a mandate that leaves the mission undefined unconstitutional.",
              ["cl_0mve9fe2a25b71e11e1"]
            ),
          ],
        },
        {
          kind: "rival_accounts",
          caption: "Where accounts differ",
          disputes: [
            {
              question: "Did the council approve sending troops?",
              accounts: [
                {
                  claimId: "cl_0mve9cqa7489c60f733",
                  party: "Mostafa Bakry, MP",
                },
                {
                  claimId: "cl_0mve9cqa7f7c87a7c8e",
                  party: "The National, on the official statement",
                },
              ],
            },
            {
              question: "Is Egypt being drawn into a war that is not its own?",
              accounts: [
                { claimId: "cl_0mve934bj82b76e626c", party: "Sisi" },
                {
                  claimId: "cl_0mvedl5z29d853f5bee",
                  party: "Yahya Al Raei, Houthi-run parliament",
                },
              ],
            },
          ],
        },
        {
          kind: "quotes",
          caption: "In their words",
          assertionIds: [
            "as_0mve9fe4m2000eab209",
            "as_0mvedl5zjdfc20b19a7",
            "as_0mve9eoef7b4e48cf4e",
            "as_0mve9cqanbf07269ad3",
          ],
        },
        {
          kind: "timeline",
          caption: "How it unfolded",
          eventIds: [
            "ev_9a33b28670af75ba71a5da67",
            "ev_46cd92d21b901bd70f6f1e0e",
            "ev_9da6343f507b6050348efa60",
            "ev_76a50956e2aaa768bfc54fa6",
            "ev_7dc59bd3b262ece280fd0daa",
            "ev_264f852f3f7e0d31c9e99f66",
            "ev_289b2609fad1a05572ecd87f",
            "ev_6c3cbc0b8ae13af9258127cd",
            "ev_7431533d990675a921e799bf",
            "ev_dabfeb554a55f827d708b1f0",
            "ev_4ec00222823cb6331e89b509",
            "ev_64eb762a6f9e51fed6e9e560",
          ],
        },
        {
          kind: "whats_next",
          caption: "What's next",
          items: [
            {
              at: "2026-10-20",
              precision: "day",
              label:
                "Parliament's vote on the mandate, after the session was extended by two days",
              cites: ["cl_0mve9eoe03a6368b5a3"],
            },
            {
              at: "2026-10-31",
              precision: "month",
              label:
                "$5.3bn in Saudi deposits at Egypt's central bank fall due; renewal not yet agreed",
              cites: ["cl_0mvedmkpr6015fc8b03", "cl_0mvedmkpr15f96d4082"],
            },
          ],
        },
        {
          kind: "key_figures",
          caption: "The stakes in numbers",
          items: [
            {
              claimId: "cl_0mvedmkpr6015fc8b03",
              label: "Saudi deposits at Egypt's central bank, due this month",
            },
            {
              claimId: "cl_0mvedlnw63d3bf4c5c7",
              label: "Suez Canal revenue lost to Houthi attacks since 2023",
            },
            {
              claimId: "cl_0mvedmkxhb808292434",
              label: "Egyptian troops in Yemen at the height of the 1960s war",
            },
          ],
        },
        {
          kind: "analysis",
          sentences: [
            s(
              `Cairo's pledge comes as it negotiates the renewal of $5.3 billion in Saudi deposits, and after Houthi attacks cost the Suez Canal about $11 billion in revenue.`,
              ["cl_0mvedmkpr6015fc8b03", "cl_0mvedlnw63d3bf4c5c7"]
            ),
            s(
              `Egypt has stayed out of the ${link("Makkah alliance", E.makkah)}, whose members treat an attack on one as an attack on all; officials in Cairo see it as a Saudi-authored bloc that would narrow Egypt's room to manoeuvre.`,
              [
                "cl_0mvedj736e1c047d060",
                "cl_0mvedj7363b5b9868d0",
                "cl_0mvedj736d86df8e21b",
              ]
            ),
            s(
              "A conditional, defence-only mandate lets Cairo bank Saudi goodwill without committing troops to Yemen, where its 1960s intervention grew to around 70,000 soldiers.",
              ["cl_0mvedmkxhb808292434", "cl_0mve94a7e1f56a65422"]
            ),
          ],
        },
        { kind: "sources" },
      ],
      eventHeadlines: {
        ev_6c3cbc0b8ae13af9258127cd:
          "Sisi asks parliament to authorise the defence of Saudi Arabia",
        ev_dabfeb554a55f827d708b1f0:
          "National Defence Council pledges 'all necessary' support",
        ev_4ec00222823cb6331e89b509:
          "Parliament opens emergency session, then postpones its vote",
        ev_7431533d990675a921e799bf:
          "Houthi parliament speaker warns Egypt not to be 'dragged in'",
        ev_9da6343f507b6050348efa60:
          "Saudi Arabia, Pakistan and Turkey sign the Makkah Defence Alliance",
        ev_289b2609fad1a05572ecd87f:
          "Cairo seeks renewal of $5.3bn in Saudi deposits",
        ev_9a33b28670af75ba71a5da67: "Egypt fights in North Yemen's civil war",
        ev_264f852f3f7e0d31c9e99f66:
          "Abdelatty: joining the Makkah pact under 'serious consideration'",
      },
    },
    {
      id: "st_houthi_strikes",
      title: "Houthi missiles and Saudi air strikes widen the war",
      template: "conflict",
      status: "developing",
      significance: 5,
      standfirst: [
        s(
          `${link("Houthi", E.houthis)} missiles and drones are striking ${link("Saudi Arabia", E.saudi)} and government-held ${link("Aden", E.aden)} almost daily, while the ${link("Saudi-led coalition", E.coalition)} bombs Houthi-held Yemen.`,
          [
            "cl_0mve9bf8e2d517f5e3d",
            "cl_0mve9cq0ne761a1b07c",
            "cl_0mve9bcm0ed0cf6ee75",
            "cl_0mve9cg6ubed494aef9",
          ]
        ),
        s(
          "The Houthi-run health ministry puts Yemen's killed and injured at 536; the coalition reports its first military deaths, two officers in a helicopter crash it blames on a malfunction and the Houthis say they shot down.",
          [
            "cl_0mvg0qnam74af9c8405",
            "cl_0mve9a06s0e15ec7bc5",
            "cl_0mve9a06s3da77e7dc8",
            "cl_0mve9a06s58f01a00f7",
          ],
          {
            status: "revised",
            reason:
              "The 536 toll rests on the Houthi-run health ministry alone; the draft stated it as established.",
            before:
              "The escalation has killed or injured 536 people in Yemen, and the coalition has lost two officers in Najran.",
          }
        ),
      ],
      blocks: [
        {
          kind: "map",
          caption: "Where the strikes landed, 10–20 October",
          places: [
            {
              entityId: E.riyadh,
              label: "Riyadh",
              eventIds: [
                "ev_b5e71e76bd848543c73f3094",
                "ev_4d5158440234a33cd85f3e62",
              ],
            },
            {
              entityId: E.khamis,
              label: "Khamis Mushait",
              eventIds: ["ev_c6faf08eeef5de225b372252"],
            },
            {
              entityId: E.najran,
              label: "Najran",
              eventIds: ["ev_9746650573ea3f593d87d5d5"],
            },
            {
              entityId: E.aden,
              label: "Aden",
              eventIds: [
                "ev_ccc645b3be39a45636fd717c",
                "ev_9e4eeb5aef41a05b8bd3ed81",
              ],
            },
            {
              entityId: E.sanaa,
              label: "Sanaa",
              eventIds: ["ev_8f5481dab341ce0140e62127"],
            },
            {
              entityId: E.taiz,
              label: "Taiz",
              eventIds: [
                "ev_5a0e1ae93eb4b868106d41fa",
                "ev_8899379c5af688625f2fc56b",
              ],
            },
            {
              entityId: E.dhamar,
              label: "Dhamar",
              eventIds: ["ev_8f5481dab341ce0140e62127"],
            },
          ],
        },
        {
          kind: "key_figures",
          caption: "The toll, and who gives it",
          items: [
            {
              claimId: "cl_0mvedd06w9598600b1c",
              label: "Killed at Riyadh's main airport, 10 October",
            },
            {
              claimId: "cl_0mve9bcm0ed0cf6ee75",
              label: "Killed at Aden's presidential palace",
            },
            {
              claimId: "cl_0mve9a06s0e15ec7bc5",
              label: "Saudi officers killed in the Najran crash",
            },
            {
              claimId: "cl_0mve9cg6u28ce33577f",
              label: "Killed by Saudi strikes on 17 October",
            },
            {
              claimId: "cl_0mvg0qnam74af9c8405",
              label: "Killed or injured in Yemen since the escalation",
            },
            {
              claimId: "cl_0mve9am0d97c2a73d02",
              label: "Houthi fighters the Yemeni army says it 'neutralised'",
            },
          ],
        },
        {
          kind: "rival_accounts",
          caption: "Where accounts differ",
          disputes: [
            {
              question: "How many died at Riyadh airport?",
              accounts: [
                { claimId: "cl_0mvedd06w9598600b1c", party: "Most reports" },
                { claimId: "cl_0mvedd06wa7b8ef3a64", party: "The National" },
                { claimId: "cl_0mveddavce50e58dfec", party: "Mada Masr" },
              ],
            },
            {
              question: "Why did the Saudi helicopter come down in Najran?",
              accounts: [
                {
                  claimId: "cl_0mve9a06s3da77e7dc8",
                  party: "Saudi-led coalition",
                },
                { claimId: "cl_0mve9a06s58f01a00f7", party: "Houthis" },
              ],
            },
            {
              question: "Is Iran behind the escalation?",
              accounts: [
                { claimId: "cl_0mvedmmul38b2c4e874", party: "Saudi Arabia" },
                { claimId: "cl_0mve9bq0yf8236645f0", party: "Iran" },
              ],
            },
          ],
        },
        {
          kind: "facts",
          title: "What we know",
          sentences: [
            s(
              `A Houthi strike on ${link("Riyadh", E.riyadh)}'s main airport on 10 October killed 13 people, the deadliest attack in the kingdom in over a decade.`,
              ["cl_0mvedd06w9598600b1c", "cl_0mvedd06we22463f23e"]
            ),
            s(
              `Five people were killed when the ${link("Houthis", E.houthis)} struck ${link("Aden", E.aden)}'s Al Maashiq palace; a day later missiles landed about 500 metres from a Yemenia jet preparing to take off.`,
              [
                "cl_0mve9bcm0ed0cf6ee75",
                "cl_0mve9fqmb2c4cde87da",
                "cl_0mve9bf8e42e4c6d33e",
              ]
            ),
            s(
              `The coalition says it intercepted four drones over ${link("Riyadh", E.riyadh)}, the Eastern Province and the south on 17 October, and two ballistic missiles aimed at ${link("Khamis Mushait", E.khamis)}.`,
              ["cl_0mve9cq0ne761a1b07c", "cl_0mve9a0kob304595ee2"]
            ),
            s(
              `Houthi media say Saudi strikes killed 12 people on 17 October, three of them children, and accuse Saudi forces of using cluster bombs; the coalition has not commented.`,
              [
                "cl_0mve9cg6u28ce33577f",
                "cl_0mve9cg6u35642d7101",
                "cl_0mve9cg6u33b662a222",
              ]
            ),
            s(
              `The ${link("UN Security Council", E.unsc)} affirmed Saudi Arabia's right to self-defence in a presidential statement on 15 October.`,
              ["cl_0mve9cg0a6613c916ff"]
            ),
            s(
              `${link("Iran", E.iran)} renewed its offer to mediate; Yemen's foreign minister rejected it, calling Tehran "a party to the war".`,
              [
                "cl_0mve9cqsxaff75e9ddc",
                "cl_0mve9cqsx18b6e2856f",
                "cl_0mve9cqsx92611d69fe",
              ]
            ),
          ],
        },
        {
          kind: "timeline",
          caption: "Escalation",
          eventIds: [
            "ev_0102b51eaad639bb8e645cf0",
            "ev_b5e71e76bd848543c73f3094",
            "ev_ccc645b3be39a45636fd717c",
            "ev_8dcb0df73461d1de73f10715",
            "ev_9e4eeb5aef41a05b8bd3ed81",
            "ev_7461e4039312d8764412d9f4",
            "ev_1b0b816d3c167ea5aa81d279",
            "ev_8f5481dab341ce0140e62127",
            "ev_7a9c9d33c71449d1dbe7d406",
            "ev_4d5158440234a33cd85f3e62",
            "ev_9746650573ea3f593d87d5d5",
            "ev_c6faf08eeef5de225b372252",
            "ev_5a0e1ae93eb4b868106d41fa",
            "ev_30f86a85eaf296289ae30bd5",
          ],
        },
        {
          kind: "quotes",
          caption: "In their words",
          assertionIds: [
            "as_0mve9cqt6bca4ab6bf0",
            "as_0mve9cqt6ac83418907",
            "as_0mve9bq1g57e2813fb2",
            "as_0mve9bf8wc20de874c6",
          ],
        },
        {
          kind: "actors",
          caption: "The parties",
          entityIds: [
            E.houthis,
            E.saudi,
            E.coalition,
            E.iran,
            E.govYemen,
            E.unsc,
            E.egypt,
          ],
          relationIds: [],
        },
        {
          kind: "analysis",
          sentences: [
            s(
              "Strikes on airports and the postponed investment conference test the kingdom's pitch as a safe home for capital, the theme Houthi outlets press hardest.",
              [
                "cl_0mvgewrue94098dd4e5",
                "cl_0mvgj5tb3bc4fc400a2",
                "cl_0mvgewrueda6ad8815b",
              ]
            ),
            s(
              `Riyadh answers on two fronts: air strikes in Yemen, and diplomacy that names ${link("Iran", E.iran)} as the patron, casting the war as Tehran's and drawing in partners such as ${link("Egypt", E.egypt)}.`,
              [
                "cl_0mvedmmul38b2c4e874",
                "cl_0mve9cg6ubed494aef9",
                "cl_0mve9786m97df789d36",
              ]
            ),
          ],
        },
        { kind: "sources" },
      ],
      eventHeadlines: {
        ev_b5e71e76bd848543c73f3094: "Houthi strike on Riyadh airport kills 13",
        ev_0102b51eaad639bb8e645cf0:
          "Houthis declare a maritime blockade of Saudi Arabia",
        ev_9746650573ea3f593d87d5d5:
          "Saudi helicopter down in Najran: malfunction or shootdown",
        ev_c6faf08eeef5de225b372252:
          "Coalition intercepts missiles aimed at Khamis Mushait",
        ev_4d5158440234a33cd85f3e62:
          "Coalition downs four drones over Riyadh and the east",
        ev_30f86a85eaf296289ae30bd5:
          "Saudi investment conference postponed, Al-Masirah says",
        ev_5a0e1ae93eb4b868106d41fa:
          "Al-Masirah: 'Saudi enemy' strikes hit Ibb, Taiz and Sa'adah",
        ev_7461e4039312d8764412d9f4:
          "Tehran denies backing the Houthis as Riyadh blames it",
        ev_7a9c9d33c71449d1dbe7d406:
          "Iran offers to mediate; Yemen's government refuses",
      },
    },
    {
      id: "st_energy_war",
      title: "Russia pounds Ukraine's grid as Ukrainian drones hit Russian oil",
      template: "conflict",
      status: "developing",
      significance: 4,
      standfirst: [
        s(
          `${link("Russia", E.russia)} struck more than 15 Ukrainian power sites overnight into 17 October, one of its largest attacks on the grid, ${link("Zelensky", E.zelensky)} says.`,
          ["cl_0mve9b3gyd2cc00d054", "cl_0mve9b3gy711a9e23e2"]
        ),
        s(
          `A day later Ukrainian drones set fire to an oil terminal in ${link("St Petersburg", E.stPetersburg)}, a week after ${link("Donald Trump", E.trump)} announced an "energy ceasefire" that neither side says it agreed to.`,
          [
            "cl_0mve968y306754e8a87",
            "cl_0mve968y385bb861344",
            "cl_0mvedcueba7ae652044",
            "cl_0mvedcueb5e1a24f12c",
          ],
          {
            status: "revised",
            reason:
              "The sources say neither side agreed to the ceasefire, so there was no truce for Ukraine to break.",
            before:
              "A day later Ukraine broke Trump's energy ceasefire with drones on a St Petersburg oil terminal.",
          }
        ),
      ],
      blocks: [
        {
          kind: "map",
          caption: "Strikes on energy and logistics, 12–20 October",
          places: [
            {
              entityId: E.kyiv,
              label: "Kyiv",
              eventIds: ["ev_97e3c40de465a9226c4570e4"],
            },
            {
              entityId: E.kherson,
              label: "Kherson",
              eventIds: ["ev_532c8b606b832a51d78bec76"],
            },
            {
              entityId: E.zaporizhzhia,
              label: "Zaporizhzhia",
              eventIds: ["ev_044021a39ed890cc274fcc87"],
            },
            {
              entityId: E.volyn,
              label: "Volyn",
              eventIds: ["ev_880cf1c80f2de270829f9b87"],
            },
            {
              entityId: E.khmelnytskyi,
              label: "Khmelnytskyi",
              eventIds: ["ev_6dc2ad0e53f54995a0b92ce3"],
            },
            {
              entityId: E.odesa,
              label: "Reni, Odesa",
              eventIds: ["ev_6dc2ad0e53f54995a0b92ce3"],
            },
            {
              entityId: E.stPetersburg,
              label: "St Petersburg",
              eventIds: [
                "ev_85cfd5b5148a9fa0a12c6ac6",
                "ev_8fe28a259fa95b96f4d79ae6",
              ],
            },
            {
              entityId: E.rostov,
              label: "Rostov",
              eventIds: ["ev_4074d1d63ee63656ee9e7a2e"],
            },
          ],
        },
        {
          kind: "key_figures",
          caption: "The week in numbers",
          items: [
            {
              claimId: "cl_0mve9806zf394e36b6c",
              label:
                "Russian strikes on Ukraine's energy sector since the 'ceasefire'",
            },
            {
              claimId: "cl_0mvedff8a19599631ff",
              label: "Russian drones launched in the week to 18 October",
            },
            {
              claimId: "cl_0mve9b3gy12a4887e51",
              label:
                "Drones downed of 332 launched overnight, Ukraine's air force says",
            },
            {
              claimId: "cl_0mve9bldq70506b7af8",
              label: "Ukrainian drones Russia says it downed in one night",
            },
            {
              claimId: "cl_0mve9bldqbb0c961300",
              label: "Left without power after the Leningrad raid",
            },
          ],
        },
        {
          kind: "figures_over_time",
          caption: "Deaths reported each day",
          measure: "people killed",
          series: [
            {
              name: "In Ukraine, per Ukrainian officials",
              partyId: E.ukraine,
              claimIds: [
                "cl_0mve92p1i8f268f76e6",
                "cl_0mve9b3gy6f02a9d1fd",
                "cl_0mve9axgu401b73764c",
              ],
            },
            {
              name: "In Russia, per Russian officials",
              partyId: E.russia,
              claimIds: ["cl_0mve968y36ac655c90b"],
            },
          ],
        },
        {
          kind: "rival_accounts",
          caption: "Where accounts differ",
          disputes: [
            {
              question: "Was there an energy ceasefire?",
              accounts: [
                { claimId: "cl_0mvedcueb0e54fb3da5", party: "Donald Trump" },
                {
                  claimId: "cl_0mvedcueb5e1a24f12c",
                  party: "Russia and Ukraine, per CNA, The Guardian, France 24",
                },
              ],
            },
            {
              question: "What is Russia hitting?",
              accounts: [
                {
                  claimId: "cl_0mvgercyz0c106a422c",
                  party: "Russian Ministry of Defence",
                },
                { claimId: "cl_0mve9axgu3c2b287a01", party: "Zelensky" },
              ],
            },
          ],
        },
        {
          kind: "quotes",
          caption: "In their words",
          assertionIds: [
            "as_0mve9b3hl170edafeae",
            "as_0mvgerczf29357cd5fe",
            "as_0mve9axhr6dfc8ce8d4",
            "as_0mvedcuev184716062c",
          ],
        },
        {
          kind: "timeline",
          caption: "How it unfolded",
          eventIds: [
            "ev_1695e24e1aa7d5e6b46091a2",
            "ev_97e3c40de465a9226c4570e4",
            "ev_532c8b606b832a51d78bec76",
            "ev_4074d1d63ee63656ee9e7a2e",
            "ev_cd6785818ae0e2a30c7a695b",
            "ev_cf67fcc0164c1f87eaf6dcfb",
            "ev_592bacac5bee0985641fe32d",
            "ev_85cfd5b5148a9fa0a12c6ac6",
            "ev_8fe28a259fa95b96f4d79ae6",
            "ev_b47c55d00479aa456a10b8e0",
            "ev_6dc2ad0e53f54995a0b92ce3",
          ],
        },
        {
          kind: "analysis",
          sentences: [
            s(
              "Each side now aims at the other's energy economy: Moscow at the grid that heats Ukraine through winter, Kyiv at the refineries and terminals that fund Russia's war.",
              [
                "cl_0mve9axgu3c2b287a01",
                "cl_0mve968y306754e8a87",
                "cl_0mve9bldq51a9e26bc0",
              ]
            ),
            s(
              `Washington's truce served its own aim, cheaper diesel through a deal with ${link("Putin", E.putin)}; without either side's consent it has restrained neither.`,
              [
                "cl_0mvedcueb37fe8e2ce4",
                "cl_0mvedcueb5e1a24f12c",
                "cl_0mvedcueb17533913b5",
              ]
            ),
          ],
        },
        { kind: "sources" },
      ],
      eventHeadlines: {
        ev_1695e24e1aa7d5e6b46091a2:
          "Trump announces an 'energy ceasefire' to ease Russian diesel exports",
        ev_97e3c40de465a9226c4570e4:
          "Five S-400 missiles strike Kyiv; sirens sound only afterwards",
        ev_cf67fcc0164c1f87eaf6dcfb:
          "Overnight strikes hit 15 energy sites and cut power",
        ev_85cfd5b5148a9fa0a12c6ac6:
          "Drones set St Petersburg oil terminal ablaze; one killed",
        ev_6dc2ad0e53f54995a0b92ce3:
          "Russia says it hit logistics hubs in Khmelnytskyi, Kovel and Reni",
        ev_8fe28a259fa95b96f4d79ae6:
          "Ukraine sends over 1,000 drones at Russian oil and datacentres",
      },
    },
    {
      id: "st_kyiv_washington",
      title:
        "Kyiv and Washington at odds over warnings, Starlink and who negotiates",
      template: "diplomacy",
      status: "developing",
      significance: 3,
      standfirst: [
        s(
          `Washington resumed warning ${link("Ukraine", E.ukraine)} of Russian ballistic missile launches after a pause of several days, while a cap on ${link("Starlink", E.starlink)} speeds still limits Ukrainian drones, ${link("Zelensky", E.zelensky)} says.`,
          ["cl_0mve9a6cf7de8e50c47", "cl_0mve9a6cfe472fc8534"]
        ),
        s(
          `${link("Donald Trump", E.trump)} says it is high time someone other than Zelensky negotiated peace for Ukraine.`,
          ["cl_0mvfxut4v4ffaa06f36"]
        ),
      ],
      blocks: [
        {
          kind: "rival_accounts",
          caption: "Where accounts differ",
          disputes: [
            {
              question: "Who throttled Starlink, and why?",
              accounts: [
                { claimId: "cl_0mve9ef8d1787ac3805", party: "Zelensky" },
                {
                  claimId: "cl_0mve9ef8d302fa5a61b",
                  party: "US Treasury Secretary Scott Bessent",
                },
              ],
            },
            {
              question: "Has Russia held back in Ukraine?",
              accounts: [
                { claimId: "cl_0mvfxy97veb4acc7383", party: "Donald Trump" },
                { claimId: "cl_0mve9806zf394e36b6c", party: "Zelensky" },
              ],
            },
          ],
        },
        {
          kind: "facts",
          title: "What we know",
          sentences: [
            s(
              "Ukraine received no US warning of Russian ballistic attacks for three days before sharing resumed, and Washington gave no explanation.",
              ["cl_0mve9a6cfd84da96131", "cl_0mvfxy8s4432a0c6bc9"]
            ),
            s(
              `${link("Zelensky", E.zelensky)} spoke with ${link("Steve Witkoff", E.witkoff)} and ${link("Jared Kushner", E.kushner)} on 18 October and says a meeting could follow on 20 or 21 October.`,
              ["cl_0mve98051a01e3187fd", "cl_0mve9a6cf644bceea99"]
            ),
            s(
              'He says a US choice to side with Russia would be a "historic mistake" for Washington.',
              ["cl_0mve9a6cf7a481de8ea"]
            ),
          ],
        },
        {
          kind: "timeline",
          caption: "How it unfolded",
          eventIds: [
            "ev_62ab79debd05200b4d313bc8",
            "ev_b9408f2e44001f1f516df857",
            "ev_da8d45368f4298057027321b",
            "ev_d1f156d2915ded58de304fe4",
            "ev_bc7d6390642ec8a97ec0cf27",
          ],
        },
        { kind: "sources" },
      ],
      eventHeadlines: {},
    },
    {
      id: "st_sanctions_thaw",
      title: "Washington eases sanctions on Moscow and buys Russian diesel",
      template: "economy",
      status: "developing",
      significance: 4,
      standfirst: [
        s(
          `${link("Donald Trump", E.trump)} suspended some US sanctions on ${link("Russia", E.russia)} by executive order on 16 October, calling it in the national interest.`,
          ["cl_0mve92p1eff018d5809", "cl_0mve92p1e02951ce299"]
        ),
        s(
          `He also blocked a package of new sanctions aimed at ${link("Putin", E.putin)} and Russia's energy and defence sectors, days after striking a deal to import Russian diesel.`,
          ["cl_0mve9b52u245c6e03bc", "cl_0mvedclqp08065b661b"]
        ),
      ],
      blocks: [
        {
          kind: "rival_accounts",
          caption: "Why suspend sanctions?",
          disputes: [
            {
              question: "What is the suspension for?",
              accounts: [
                {
                  claimId: "cl_0mve92p1e02951ce299",
                  party: "Trump's executive order",
                },
                { claimId: "cl_0mvfeeeoy2a26cc2ecb", party: "Reuters" },
              ],
            },
          ],
        },
        {
          kind: "facts",
          title: "What we know",
          sentences: [
            s(
              "Trump announced a plan to buy Russian diesel to bring down domestic fuel prices, saying on 9 October he had made a deal with Putin.",
              ["cl_0mvedclqp7df46d0579", "cl_0mvedclqp4bad0457e9"]
            ),
            s(
              "Secretary of State Marco Rubio says the suspension is a 60-day pause while the administration analyses its options.",
              ["cl_0mve92p1e04ca306ec7"]
            ),
            s(
              `${link("France", E.france)} secured diesel from Saudi Arabia, the UAE and Bahrain during ${link("Macron", E.macron)}'s Gulf tour, equal to a tenth of its consumption.`,
              ["cl_0mvgevxdn6af9cf0346", "cl_0mvgevxdnaba435eb6d"]
            ),
          ],
        },
        {
          kind: "whats_next",
          caption: "What's next",
          items: [
            {
              at: "2026-12-15",
              precision: "week",
              label: "The 60-day sanctions pause Rubio describes runs out",
              cites: ["cl_0mve92p1e04ca306ec7"],
            },
          ],
        },
        {
          kind: "timeline",
          caption: "How it unfolded",
          eventIds: [
            "ev_7f94ed0ca4999f097f27fbb8",
            "ev_947f98b25e80c0e095d35a1b",
            "ev_5256b2616a276ca734b49745",
          ],
        },
        { kind: "sources" },
      ],
      eventHeadlines: {},
    },
    {
      id: "st_israel_election",
      title: "Trump endorses Netanyahu a week before Israel votes",
      template: "election",
      status: "developing",
      significance: 3,
      standfirst: [
        s(
          `${link("Israel", E.israel)} votes on 27 October, and ${link("Donald Trump", E.trump)} has endorsed ${link("Benjamin Netanyahu", E.netanyahu)}, calling him a "great warrior prime minister".`,
          [
            "cl_0mve90b6bd3b82bdf85",
            "cl_0mve90b6u6ab8bf13a4",
            "cl_0mve90b6uc668ec73d3",
          ]
        ),
      ],
      blocks: [
        {
          kind: "whats_next",
          caption: "What's next",
          items: [
            {
              at: "2026-10-27",
              precision: "day",
              label: "Israel's general election",
              cites: ["cl_0mve90b6bd3b82bdf85"],
            },
          ],
        },
        {
          kind: "facts",
          title: "What we know",
          sentences: [
            s(
              "Trump says America would have to do the work itself if Israel had a different leader, and that he is not inclined to.",
              ["cl_0mve96k8oe0e5291fbf"]
            ),
            s(
              'Netanyahu thanked him: "Together we will complete the mission!"',
              ["cl_0mve90b6u3937068fa0", "cl_0mve90b6u0151c6128f"]
            ),
          ],
        },
        { kind: "sources" },
      ],
      eventHeadlines: {},
    },
    {
      id: "st_france_protests",
      title: "France imposes curfews after a weekend of cost-of-living riots",
      template: "dispute",
      status: "developing",
      significance: 3,
      standfirst: [
        s(
          `About 500,000 people marched across ${link("France", E.france)} on 17 October against the cost of living; rioters looted at least 200 shops and nearly 1,000 police and gendarmes were injured.`,
          [
            "cl_0mvfxw8m48c0abe276f",
            "cl_0mvfiid0x5d6c0dee5d",
            "cl_0mvfxw8m45462fb202d",
          ]
        ),
      ],
      blocks: [
        {
          kind: "key_figures",
          caption: "The weekend in numbers",
          items: [
            { claimId: "cl_0mvfxw8m48c0abe276f", label: "Marched on Saturday" },
            { claimId: "cl_0mvfxw8m42385c0885f", label: "Shops damaged" },
            { claimId: "cl_0mvfiid0x5d6c0dee5d", label: "Shops looted" },
            {
              claimId: "cl_0mvfxw8m45462fb202d",
              label: "Police and gendarmes injured",
            },
          ],
        },
        {
          kind: "facts",
          title: "What we know",
          sentences: [
            s(
              `Partial curfews ran from Monday evening to Tuesday morning in ${link("Paris", E.paris)}, Lille, Lyon and other cities.`,
              ["cl_0mvfxtnwa9991b56e97", "cl_0mvfxtnwa7afe2d61ec"]
            ),
          ],
        },
        { kind: "sources" },
      ],
      eventHeadlines: {},
    },
    {
      id: "st_alberta_vote",
      title: "Alberta rejects a binding independence referendum",
      template: "election",
      status: "settled",
      significance: 3,
      standfirst: [
        s(
          `${link("Alberta", E.alberta)} voters rejected a binding independence referendum, with more than 76% backing national unity in official results.`,
          ["cl_0mvgew9pfe5fd81f910", "cl_0mvgew9pf26bc5645c8"]
        ),
      ],
      blocks: [
        {
          kind: "key_figures",
          caption: "The result",
          items: [
            {
              claimId: "cl_0mvgew9pf26bc5645c8",
              label: "Support for national unity",
            },
          ],
        },
        {
          kind: "facts",
          title: "What we know",
          sentences: [
            s(`${link("Mark Carney", E.carney)} welcomed the result.`, [
              "cl_0mvgew9pf7423cf896b",
            ]),
            s(
              "France 24 calls the vote a setback for separatists backed by allies of Donald Trump.",
              ["cl_0mvgew9pf9611f52cd9"]
            ),
          ],
        },
        { kind: "sources" },
      ],
      eventHeadlines: {},
    },
    {
      id: "st_pope_health",
      title: "Pope Leo XIV leaves hospital after lung cancer surgery",
      template: "science",
      status: "developing",
      significance: 2,
      standfirst: [
        s(
          `${link("Pope Leo XIV", E.pope)} left Rome's Gemelli Hospital four days after surgery that removed the lower lobe of his right lung and confirmed adenocarcinoma.`,
          [
            "cl_0mve909w238557f77b2",
            "cl_0mve935xib4a501a800",
            "cl_0mve935xi07ec39ea8f",
          ]
        ),
      ],
      blocks: [
        {
          kind: "whats_next",
          caption: "What's next",
          items: [
            {
              at: "2026-11-06",
              precision: "day",
              label: "Trip to Uruguay, Argentina and Peru, 6–17 November",
              cites: ["cl_0mve92t7s38a0365d0e"],
            },
          ],
        },
        {
          kind: "facts",
          title: "What we know",
          sentences: [
            s("He plans to return to his usual duties gradually.", [
              "cl_0mve92yeifef9677283",
            ]),
          ],
        },
        { kind: "sources" },
      ],
      eventHeadlines: {},
    },
    {
      id: "st_wainwright_fire",
      title: "Fire at Canadian Forces Base Wainwright kills four",
      template: "disaster",
      status: "developing",
      significance: 2,
      standfirst: [
        s(
          `A fire at ${link("Canadian Forces Base Wainwright", E.wainwright)} in ${link("Alberta", E.alberta)} killed four service members and seriously injured dozens; its cause is under investigation.`,
          ["cl_0mve90tvfd6ce64b036", "cl_0mve90tvf14ca4f7271"]
        ),
      ],
      blocks: [
        {
          kind: "key_figures",
          caption: "The toll",
          items: [
            {
              claimId: "cl_0mve90tvfd6ce64b036",
              label: "Service members killed",
            },
          ],
        },
        {
          kind: "facts",
          title: "What we know",
          sentences: [
            s(
              `${link("Mark Carney", E.carney)} calls it one of the worst peacetime tragedies for Canada's military on home soil.`,
              ["cl_0mve90tvf33b18e06a5"]
            ),
            s("The fire spread beyond the base's perimeter.", [
              "cl_0mve96ls67d9666c362",
            ]),
          ],
        },
        {
          kind: "map",
          caption: "Where",
          places: [
            {
              entityId: E.wainwright,
              label: "CFB Wainwright",
              eventIds: ["ev_5cb350e9341b51ef4c25b1e9"],
            },
          ],
        },
        { kind: "sources" },
      ],
      eventHeadlines: {},
    },
  ],
  relations: [
    {
      id: "rel_egypt_saudi_allied",
      subjectId: E.egypt,
      type: "allied_with",
      objectId: E.saudi,
      validFrom: null,
      validTo: null,
      claims: [
        { claimId: "cl_0mve9cqa75f6ecf730f", stance: "backs" },
        { claimId: "cl_0mve9786m5c8c63107d", stance: "backs" },
      ],
      proposedType: null,
    },
    {
      id: "rel_egypt_coalition_member",
      subjectId: E.egypt,
      type: "member_of",
      objectId: E.coalition,
      validFrom: "2026-08-13",
      validTo: null,
      claims: [{ claimId: "cl_0mvedl13d62c1cf0220", stance: "backs" }],
      proposedType: null,
    },
    {
      id: "rel_egypt_saudi_deposits",
      subjectId: E.egypt,
      type: "negotiates_with",
      objectId: E.saudi,
      validFrom: "2026-10",
      validTo: null,
      claims: [{ claimId: "cl_0mvedmkpr6015fc8b03", stance: "backs" }],
      proposedType: null,
    },
    {
      id: "rel_houthis_saudi_war",
      subjectId: E.houthis,
      type: "at_war_with",
      objectId: E.saudi,
      validFrom: "2026-07",
      validTo: null,
      claims: [
        { claimId: "cl_0mvedh92j5b0a65a9c0", stance: "backs" },
        { claimId: "cl_0mvedd06w9598600b1c", stance: "backs" },
      ],
      proposedType: null,
    },
    {
      id: "rel_coalition_houthis_war",
      subjectId: E.coalition,
      type: "at_war_with",
      objectId: E.houthis,
      validFrom: "2026-10",
      validTo: null,
      claims: [{ claimId: "cl_0mve9cg6ubed494aef9", stance: "backs" }],
      proposedType: null,
    },
    {
      id: "rel_govyemen_houthis_war",
      subjectId: E.govYemen,
      type: "at_war_with",
      objectId: E.houthis,
      validFrom: "2026-09",
      validTo: null,
      claims: [{ claimId: "cl_0mve9bcm0c91e6773b8", stance: "backs" }],
      proposedType: null,
    },
    {
      id: "rel_iran_houthis_backs",
      subjectId: E.iran,
      type: "backs",
      objectId: E.houthis,
      validFrom: null,
      validTo: null,
      claims: [
        { claimId: "cl_0mvedmmul38b2c4e874", stance: "backs" },
        { claimId: "cl_0mve934bj11c7b8e374", stance: "backs" },
        { claimId: "cl_0mve9bq0yf8236645f0", stance: "disputes" },
      ],
      proposedType: null,
    },
    {
      id: "rel_iran_mediation",
      subjectId: E.iran,
      type: "offers_mediation_to",
      objectId: E.saudi,
      validFrom: "2026-10-17",
      validTo: null,
      claims: [{ claimId: "cl_0mve9cqsxaff75e9ddc", stance: "backs" }],
      proposedType: {
        reason:
          "A standing offer to mediate is neither backing nor negotiation; no listed type fits.",
      },
    },
    {
      id: "rel_saudi_makkah",
      subjectId: E.saudi,
      type: "member_of",
      objectId: E.makkah,
      validFrom: "2026-08-07",
      validTo: null,
      claims: [{ claimId: "cl_0mvedj736e1c047d060", stance: "backs" }],
      proposedType: null,
    },
    {
      id: "rel_pakistan_makkah",
      subjectId: E.pakistan,
      type: "member_of",
      objectId: E.makkah,
      validFrom: "2026-08-07",
      validTo: null,
      claims: [{ claimId: "cl_0mvedj736e1c047d060", stance: "backs" }],
      proposedType: null,
    },
    {
      id: "rel_turkey_makkah",
      subjectId: E.turkey,
      type: "member_of",
      objectId: E.makkah,
      validFrom: "2026-08-07",
      validTo: null,
      claims: [{ claimId: "cl_0mvedj736e1c047d060", stance: "backs" }],
      proposedType: null,
    },
    {
      id: "rel_unsc_saudi",
      subjectId: E.unsc,
      type: "backs",
      objectId: E.saudi,
      validFrom: "2026-10-15",
      validTo: null,
      claims: [{ claimId: "cl_0mve9cg0a6613c916ff", stance: "backs" }],
      proposedType: null,
    },
    {
      id: "rel_russia_ukraine_war",
      subjectId: E.russia,
      type: "at_war_with",
      objectId: E.ukraine,
      validFrom: "2022-02",
      validTo: null,
      claims: [
        { claimId: "cl_0mve9b3gyd2cc00d054", stance: "backs" },
        { claimId: "cl_0mve968y306754e8a87", stance: "backs" },
      ],
      proposedType: null,
    },
    {
      id: "rel_us_russia_diesel",
      subjectId: E.us,
      type: "negotiates_with",
      objectId: E.russia,
      validFrom: "2026-10",
      validTo: null,
      claims: [
        { claimId: "cl_0mvedclqp4bad0457e9", stance: "backs" },
        { claimId: "cl_0mvedclqp08065b661b", stance: "backs" },
      ],
      proposedType: null,
    },
    {
      id: "rel_trump_netanyahu",
      subjectId: E.trump,
      type: "backs",
      objectId: E.netanyahu,
      validFrom: "2026-10-18",
      validTo: null,
      claims: [{ claimId: "cl_0mve90b6u6ab8bf13a4", stance: "backs" }],
      proposedType: null,
    },
  ],
  entities: [
    {
      id: E.houthis,
      profile: [
        s(
          `The Houthis declared a maritime blockade of Saudi ports in July 2026 and have since struck ${link("Riyadh", E.riyadh)}'s main airport and government-held ${link("Aden", E.aden)}.`,
          [
            "cl_0mvedh92j5b0a65a9c0",
            "cl_0mvedd06w9598600b1c",
            "cl_0mve9bcm0ed0cf6ee75",
          ]
        ),
        s(
          `${link("Saudi Arabia", E.saudi)} says ${link("Iran", E.iran)} encouraged their escalation; Tehran says they act on their own assessments.`,
          ["cl_0mvedmmul38b2c4e874", "cl_0mve9bq0yf8236645f0"]
        ),
      ],
    },
    {
      id: E.egypt,
      profile: [
        s(
          `Egypt is weighing whether to help defend ${link("Saudi Arabia", E.saudi)} against Houthi attacks, a decision its constitution leaves to a two-thirds vote in parliament.`,
          ["cl_0mve934bj27e4a57f45", "cl_0mve96l2f423c81a6cb"]
        ),
      ],
    },
    {
      id: E.sisi,
      profile: [
        s(
          "Egypt's president has asked parliament for authority to defend Saudi Arabia if the kingdom requests it, while insisting Egypt seeks no role in regional wars.",
          ["cl_0mve934bj27e4a57f45", "cl_0mve934bj82b76e626c"]
        ),
      ],
    },
    {
      id: E.saudi,
      profile: [
        s(
          `The kingdom has faced near-daily ${link("Houthi", E.houthis)} missile and drone attacks since October, including a strike on Riyadh's main airport that killed 13 people.`,
          ["cl_0mve9bf8e2d517f5e3d", "cl_0mvedd06w9598600b1c"]
        ),
      ],
    },
    {
      id: E.iran,
      profile: [
        s(
          "Iran denies a role in Houthi operations and has renewed an offer to mediate, which Yemen's government rejects.",
          [
            "cl_0mve9bq0yf8236645f0",
            "cl_0mve9cqsxaff75e9ddc",
            "cl_0mve9cqsx18b6e2856f",
          ]
        ),
      ],
    },
  ],
};
