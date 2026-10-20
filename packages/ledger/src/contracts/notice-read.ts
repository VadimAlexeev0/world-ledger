import { EARLIER, absoluteDates, relativeDates } from "../date-phrases";
import type { DatePhrase } from "../date-phrases";
import { publicationDay } from "../local-time";
import type { DocumentSentence } from "../sentences";
import type { ResolvedClaim, ResolvedRead, ResolvedTime } from "./check-read";

// What code can see in a read that is often wrong, put to the reader in its self-check as
// questions: speech carried in the outlet's voice, a relay left out, a date that disagrees with
// the words of its sentence, a range or approximation recorded as exact, an accusation recorded
// as fact, something still to come with no scheduled occurrence, a confirmation or denial recorded
// as a claim instead of a stance, a day the text names kept only to its month. Each may be fine;
// the reader decides. They cost no turn: the self-check happens anyway.

export interface NoticeContext {
  sentences: DocumentSentence[];
  publishedAt: Date;
  // The publisher's time zone: its calendar is what the text's dates count from.
  zone: string;
  // The publishing outlet's name, as an assertion would label it.
  outlet: string;
}

const SPEECH =
  /\b(?:said|says|told|tells|asked|asking|asks|called (?:for|on)|calling (?:for|on)|described|describing|stressed|added|warned|warning|urged|urging|accused|accusing|announced|declared|wrote|stated|explained|insisted|claimed|denied|criticized|criticised|echoed|appealed|pledged|demanded|according to|quoted|citing|cited|expected|expects|believes|argued|vowed|threatened|view)\b/iu;
const RELAY = /\b(?:citing|cited)\b/iu;
const REPORTED = /\breport(?:ed|s)\b/iu;
const ACCUSE = /\b(?:accus(?:ed|es|ing)|alleg(?:ed|es|ing|ation|ations))\b/iu;
const RANGE =
  /\b\d[\d,.]*\s*(?:-|–|—|to)\s*\d[\d,.]*\b|\bbetween \d[\d,.]* and \d/iu;
const APPROX =
  /\b(?:around|about|nearly|almost|some|roughly|approximately|more than|over|at least|up to|fewer than|less than)\s+(?:\S+\s+)?\d/iu;
// An amount in words with no number: not a quantity at all.
const VAGUE =
  /\b(?:dozens|hundreds|thousands|scores|tens of thousands|millions)\b/iu;
const DIGIT = /\d/u;
// Words of a view or a request, which an intention (a party's plan for its own act) is not.
const VIEW_OR_REQUEST =
  /\b(?:demanded|demanding|asked|asking|appealed|urged|urging|called (?:on|for)|should|believes?|thinks?|hopes?|expects?)\b/iu;
const SCHEDULING =
  /\b(?:until after|until (?:next )?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|postponed|put(?:ting)? (?:it )?off|delayed (?:until|to)|set for|scheduled for|due to (?:vote|meet|be held)|will be held|to be held)\b/iu;

// A party confirming or denying what is reported: a stance on that claim, not a claim of its own.
const CONFIRM_OR_DENY =
  /\b(?:confirm(?:ed|s|ing)|acknowledg(?:ed|es|ing)|den(?:ied|ies|ying)|dismissed|rejected)\b/iu;
const STANCES = new Set(["supports", "denies"]);
const COARSE = new Set(["month", "week", "year"]);

const DAY_MS = 86_400_000;
const THE = /^the /u;
const BACKGROUND_AFTER_DAYS = 30;
const EXCERPT = 90;
const MAX_NOTICES = 30;

const day = (start: number) => new Date(start).toISOString().slice(0, 10);
const month = (start: number) => new Date(start).toISOString().slice(0, 7);

const excerpt = (text: string, match: RegExpExecArray | null): string => {
  if (!match) {
    return text.length > EXCERPT ? `${text.slice(0, EXCERPT)}…` : text;
  }
  const from = Math.max(0, match.index - EXCERPT / 2);
  const to = Math.min(text.length, match.index + match[0].length + EXCERPT / 2);
  return `${from > 0 ? "…" : ""}${text.slice(from, to)}${to < text.length ? "…" : ""}`;
};

const folded = (text: string) =>
  text
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Whether a recorded time agrees with a date the text names. */
const agrees = (time: ResolvedTime, phrase: DatePhrase): boolean => {
  const starts = [phrase.start, ...(phrase.ahead ? [phrase.ahead] : [])];
  if (time.precision === "year") {
    return starts.some(
      (s) =>
        new Date(s).getUTCFullYear() === new Date(time.start).getUTCFullYear()
    );
  }
  if (
    time.precision === "month" ||
    time.precision === "week" ||
    phrase.precision === "month"
  ) {
    return starts.some((s) => month(s) === month(time.start));
  }
  return starts.some((s) => day(s) === day(time.start));
};

const describe = (phrase: DatePhrase) =>
  phrase.precision === "month"
    ? month(phrase.start)
    : `${day(phrase.start)}${phrase.ahead ? `, or ${day(phrase.ahead)} if still to come` : ""}`;

const cited = (claim: ResolvedClaim): number[] => [
  ...new Set(claim.assertions.flatMap((a) => a.span.sentences)),
];

class Noticer {
  readonly notes: string[] = [];
  readonly byNumber: Map<number, DocumentSentence>;
  // Dates each sentence names, with shifts resolved from the date just before.
  readonly dates = new Map<number, DatePhrase[]>();
  // The publisher's calendar day, as UTC midnight.
  readonly today: Date;

  readonly read: ResolvedRead;
  readonly ctx: NoticeContext;

  constructor(read: ResolvedRead, ctx: NoticeContext) {
    this.read = read;
    this.ctx = ctx;
    this.byNumber = new Map(ctx.sentences.map((s) => [s.n, s]));
    this.today = publicationDay(ctx.publishedAt, ctx.zone);
    let anchor: number | null = null;
    for (const s of ctx.sentences) {
      const named: DatePhrase[] = absoluteDates(s.text, this.today);
      const shifted: DatePhrase[] =
        anchor === null ? [] : relativeDates(s.text, anchor);
      const all: DatePhrase[] = [...named, ...shifted];
      this.dates.set(s.n, all);
      const last: DatePhrase | undefined = all.at(-1);
      if (last) {
        anchor = last.start;
      }
    }
  }

  text(n: number): string {
    return this.byNumber.get(n)?.text ?? "";
  }

  /** Whether an assertion is the outlet's own: labelled with its name, or its entity. */
  isOutlet(label: string, actor: string | null | undefined): boolean {
    const outlet = folded(this.ctx.outlet);
    const own = (text: string) => {
      const f = folded(text).replace(THE, "");
      return f === outlet || f === "the outlet" || f === "outlet";
    };
    const name = actor
      ? (this.read.entities.find((e) => e.key === actor)?.name ?? "")
      : "";
    return own(label) || (name !== "" && own(name));
  }

  voice(claim: ResolvedClaim) {
    for (const a of claim.assertions) {
      if (!this.isOutlet(a.actor_label, a.actor)) {
        continue;
      }
      for (const n of a.span.sentences) {
        const match = SPEECH.exec(this.text(n));
        if (match) {
          this.notes.push(
            `${claim.key} is asserted by ${a.actor_label}, the outlet, and s${n} reports someone's words or view ("${excerpt(this.text(n), match)}"): if the claim is what they said or hold, they assert it; an act the outlet reports in its own voice stays the outlet's.`
          );
          return;
        }
      }
    }
  }

  relay(claim: ResolvedClaim) {
    for (const a of claim.assertions) {
      if (a.via.length > 0 || this.isOutlet(a.actor_label, a.actor)) {
        continue;
      }
      for (const n of a.span.sentences) {
        const match = RELAY.exec(this.text(n));
        if (match) {
          this.notes.push(
            `${claim.key}: s${n} says it was passed on ("${excerpt(this.text(n), match)}"), but its assertion by ${a.actor_label} has no via.`
          );
          return;
        }
      }
    }
  }

  /** A time that none of its sentences' dates agree with, or the report's date given to what it reports. */
  time(key: string, time: ResolvedTime, sentences: number[]) {
    for (const n of sentences) {
      const phrases = this.dates.get(n) ?? [];
      // A date that differs from the publication day was worked out on purpose; one that equals it
      // is often the fallback for "no date given", which the sentence's own dates may correct.
      const fallback = Math.abs(time.start - this.today.getTime()) < DAY_MS;
      if (
        fallback &&
        phrases.length > 0 &&
        !phrases.some((p) => agrees(time, p))
      ) {
        this.notes.push(
          `${key} is dated ${day(time.start)} (${time.precision}); s${n} names "${phrases.map((p) => p.phrase).join('", "')}" (${phrases.map(describe).join("; ")}): if that is when ${key} happened, re-date it; if it dates something else, keep it.`
        );
        return;
      }
      const report = REPORTED.exec(this.text(n));
      const same = phrases.find(
        (p) => p.precision === "day" && agrees(time, p)
      );
      if (report && same && time.precision === "day") {
        this.notes.push(
          `${key} carries ${day(same.start)}, but in s${n} that date may be when it was reported ("${excerpt(this.text(n), report)}"), not when it happened.`
        );
        return;
      }
      const earlier = EARLIER.exec(this.text(n));
      if (earlier && Math.abs(time.start - this.today.getTime()) < DAY_MS) {
        this.notes.push(
          `${key} is dated the day of publication, but s${n} says "${earlier[0]}": date it when it happened, as far as the document says, or more widely.`
        );
        return;
      }
    }
  }

  quantity(claim: ResolvedClaim) {
    const q = claim.quantity;
    if (!q) {
      return;
    }
    for (const n of cited(claim)) {
      const vague = VAGUE.exec(this.text(n));
      if (vague && !DIGIT.test(this.text(n))) {
        this.notes.push(
          `${claim.key}: s${n} gives no number ("${vague[0]}"), so it has no quantity: keep the word in the proposition and set quantity null.`
        );
        return;
      }
      const range = RANGE.exec(this.text(n));
      if (range && (q.upper ?? null) === null) {
        this.notes.push(
          `${claim.key}: s${n} gives a range ("${range[0]}"), but its quantity has no upper.`
        );
        return;
      }
      const approx = APPROX.exec(this.text(n));
      if (approx && q.bound === "exact") {
        this.notes.push(
          `${claim.key}: s${n} says "${approx[0].trim()}", but its quantity is exact.`
        );
        return;
      }
    }
  }

  modality(claim: ResolvedClaim) {
    if (claim.modality === "intention") {
      for (const n of cited(claim)) {
        const match = VIEW_OR_REQUEST.exec(this.text(n));
        if (match) {
          this.notes.push(
            `${claim.key} is an intention, but s${n} reads as a view or a request ("${excerpt(this.text(n), match)}"): an intention is a party's plan for its own act; a view is an evaluation, in the speaker's own words, and a request made is a fact.`
          );
          return;
        }
      }
      return;
    }
    if (claim.modality !== "fact") {
      return;
    }
    for (const n of cited(claim)) {
      const match = ACCUSE.exec(this.text(n));
      if (match) {
        this.notes.push(
          `${claim.key} is a fact, but s${n} speaks of an accusation ("${excerpt(this.text(n), match)}"): is it an allegation?`
        );
        return;
      }
    }
  }

  /** A sentence where someone confirms or denies, cited by no assertion with that stance. */
  stances() {
    const withStance = new Set(
      this.read.claims.flatMap((c) =>
        c.assertions
          .filter((a) => STANCES.has(a.stance))
          .flatMap((a) => a.span.sentences)
      )
    );
    const shown = new Set<number>();
    for (const n of this.read.claims.flatMap((c) => cited(c))) {
      const match = CONFIRM_OR_DENY.exec(this.text(n));
      if (!match || withStance.has(n) || shown.has(n)) {
        continue;
      }
      shown.add(n);
      this.notes.push(
        `s${n} says someone confirms or denies ("${excerpt(this.text(n), match)}"): when it confirms or denies something reported elsewhere, record it as that party's stance (supports or denies) on that claim, citing s${n}; only what it adds is a claim of its own.`
      );
    }
  }

  /** An occurrence kept to its month or year while its sentences name the day. */
  precision(key: string, time: ResolvedTime, sentences: number[]) {
    if (!COARSE.has(time.precision)) {
      return;
    }
    for (const n of sentences) {
      const named = (this.dates.get(n) ?? []).find(
        (p) => p.precision === "day" && agrees(time, p)
      );
      if (named) {
        this.notes.push(
          `${key} is dated ${month(time.start)} (${time.precision}), but s${n} names "${named.phrase}" (${day(named.start)}): if that is the day it happened, give the day; if it is the day it was reported, the report is its own occurrence on that day.`
        );
        return;
      }
    }
  }

  occurrences() {
    const published = this.ctx.publishedAt.getTime();
    const scheduledCites = new Set(
      this.read.claims
        .filter(
          (c) =>
            this.read.occurrences.find((o) => o.key === c.occurrence)?.scheduled
        )
        .flatMap((c) => cited(c))
    );
    const flagged = new Set<number>();
    for (const o of this.read.occurrences) {
      const claims = this.read.claims.filter((c) => c.occurrence === o.key);
      const sentences = [...new Set(claims.flatMap((c) => cited(c)))];
      // An occurrence's date is checked against what its central claims rest on, not its context.
      const central = claims.filter((c) => c.central);
      const grounds = [
        ...new Set(
          (central.length > 0 ? central : claims).flatMap((c) => cited(c))
        ),
      ];
      this.time(o.key, o.time, grounds);
      this.precision(o.key, o.time, grounds);
      if (
        !(o.background || o.scheduled) &&
        o.time.start < published - BACKGROUND_AFTER_DAYS * DAY_MS
      ) {
        this.notes.push(
          `${o.key} is dated ${day(o.time.start)}, well before publication, and not marked background: is it news in this document?`
        );
      }
      for (const n of sentences) {
        const match = SCHEDULING.exec(this.text(n));
        if (match && !scheduledCites.has(n) && !flagged.has(n)) {
          flagged.add(n);
          this.notes.push(
            `s${n} speaks of something still to come ("${excerpt(this.text(n), match)}"), and no scheduled occurrence rests on it: is the coming happening an occurrence of its own?`
          );
        }
      }
    }
  }

  claims() {
    for (const c of this.read.claims) {
      this.voice(c);
      this.relay(c);
      if (c.time) {
        this.time(c.key, c.time, cited(c));
      }
      this.quantity(c);
      this.modality(c);
    }
  }
}

/** Questions for the self-check, at most a screenful, most telling first. */
export const noticeRead = (
  read: ResolvedRead,
  ctx: NoticeContext
): string[] => {
  const noticer = new Noticer(read, ctx);
  noticer.claims();
  noticer.stances();
  noticer.occurrences();
  return noticer.notes.slice(0, MAX_NOTICES);
};
