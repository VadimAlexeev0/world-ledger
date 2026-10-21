import { MoonIcon, SunIcon } from "lucide-react";

import { useDark } from "@/lib/use-dark";

const ThemeToggle = () => {
  const [dark, setDark] = useDark();
  return (
    <button
      type="button"
      onClick={() => setDark(!dark)}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      className="text-muted-foreground hover:border-border hover:text-foreground flex size-8 items-center justify-center border border-transparent"
    >
      <SunIcon aria-hidden="true" className="hidden size-4 dark:block" />
      <MoonIcon aria-hidden="true" className="size-4 dark:hidden" />
    </button>
  );
};

export default ThemeToggle;
