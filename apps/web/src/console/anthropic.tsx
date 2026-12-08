import { useId, useState } from "react";
import type { FormEvent } from "react";

import { Ago } from "@/reading/ago";
import { useAddTopUp } from "@/reading/data/console";
import type { ConsoleStatus } from "@/reading/data/console";

import { usd } from "./format";
import { anthropicTone } from "./status";
import { BUTTON, CONTROL, PRIMARY, ToneIcon } from "./ui";

// Anthropic's balance in the header (PLAYGROUND-PLAN.md §7): Anthropic has no API for the credit
// left, so it is the top-ups the owner enters here less the cost its Admin API reports since the
// first. The chip opens a short form to add a top-up, and says what the figure rests on.

type Balance = ConsoleStatus["anthropic"];

const figureOf = (balance: Balance): string => {
  if (!balance) {
    return "Unknown";
  }
  if ("left" in balance) {
    return `${usd(balance.left)} left`;
  }
  return {
    key: "No admin key",
    "top-ups": "Add top-ups",
    answer: "Unknown",
  }[balance.missing];
};

const whyOf = (balance: Balance) => {
  if (!balance) {
    return "The pipeline did not answer.";
  }
  if ("left" in balance) {
    return (
      <>
        {usd(balance.topUps)} bought since <Ago at={balance.since} />; Anthropic
        reports {usd(balance.spent)} spent since then.
      </>
    );
  }
  return {
    key: "Anthropic's balance needs an Admin API key, kept as ANTHROPIC_ADMIN_KEY with the other provider keys.",
    "top-ups":
      "Anthropic has no API for the balance: add what you bought, and the cost it reports since is taken off.",
    answer:
      "Anthropic's cost report did not answer; it is asked again in five minutes.",
  }[balance.missing];
};

const TopUpForm = ({ onDone }: { onDone: () => void }) => {
  const add = useAddTopUp();
  const amountId = useId();
  const dateId = useId();
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const value = Number(amount);
  const valid = Number.isFinite(value) && value > 0;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) {
      return;
    }
    add.mutate(
      { amountUsd: value, at: new Date(`${date}T12:00:00Z`).getTime() },
      { onSuccess: onDone }
    );
  };
  return (
    <form onSubmit={submit} className="mt-3 flex flex-wrap items-end gap-2">
      <div>
        <label htmlFor={amountId} className="text-rd-ink-3 block text-[12px]">
          Amount, USD
        </label>
        <input
          id={amountId}
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className={`${CONTROL} mt-1 w-28 tabular-nums`}
          placeholder="50"
        />
      </div>
      <div>
        <label htmlFor={dateId} className="text-rd-ink-3 block text-[12px]">
          Bought on
        </label>
        <input
          id={dateId}
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className={`${CONTROL} mt-1`}
        />
      </div>
      <button
        type="submit"
        disabled={!valid || add.isPending}
        className={PRIMARY}
      >
        Add top-up
      </button>
      <button type="button" onClick={onDone} className={BUTTON}>
        Cancel
      </button>
    </form>
  );
};

export const AnthropicChip = ({ balance }: { balance: Balance }) => {
  const [open, setOpen] = useState(false);
  const tone = anthropicTone(balance);
  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="rd-focus bg-rd-tile text-rd-ink hover:bg-rd-tile-hover inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] whitespace-nowrap"
      >
        <ToneIcon tone={tone} />
        <span className="text-rd-ink-3">Anthropic</span>
        <span className="font-medium">{figureOf(balance)}</span>
      </button>
      {open && (
        <div className="rd-peek absolute top-10 right-0 z-30 w-[22rem] max-w-[calc(100vw-2rem)] rounded-xl p-4">
          <p className="text-rd-ink-2 text-[13px]">{whyOf(balance)}</p>
          <TopUpForm onDone={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
};
