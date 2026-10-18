import { useState } from "react";
import type { ReactNode } from "react";
import { View } from "react-native";

import { TextButton } from "@/components/screen";
import { Body, Serif } from "@/components/type";

// Past this length a paragraph opens folded to its first lines (BASELINE §7.6).
const FOLD_CHARS = 320;
const FOLDED_LINES = 3;

/** A long paragraph shown as its first three lines until the reader asks for the rest. */
export const ReadMore = ({
  text,
  more = "Read more",
  serif = false,
}: {
  text: string;
  more?: string;
  serif?: boolean;
}) => {
  const [open, setOpen] = useState(false);
  const foldable = text.length > FOLD_CHARS;
  const Type = serif ? Serif : Body;
  return (
    <View>
      <Type
        className="text-[17px] leading-[26px]"
        numberOfLines={foldable && !open ? FOLDED_LINES : undefined}
        selectable
      >
        {text}
      </Type>
      {foldable ? (
        <TextButton
          label={open ? "Show less" : more}
          expanded={open}
          onPress={() => setOpen(!open)}
        />
      ) : null}
    </View>
  );
};

/** The first few items of a long list; the rest on request. */
export const Capped = <T,>({
  items,
  shown,
  noun,
  children,
}: {
  items: T[];
  shown: number;
  noun: string;
  children: (item: T, index: number) => ReactNode;
}) => {
  const [all, setAll] = useState(false);
  const visible = all ? items : items.slice(0, shown);
  return (
    <>
      {visible.map((item, index) => children(item, index))}
      {items.length > visible.length ? (
        <TextButton
          label={`Show all ${items.length} ${noun}`}
          onPress={() => setAll(true)}
        />
      ) : null}
    </>
  );
};
