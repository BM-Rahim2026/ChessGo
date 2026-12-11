import { AI_NAMES, AI_ICONS } from "@/lib/gameLabels";

type TFn = (s: string, vars?: Record<string, string | number>) => string;

const LEVEL_HINT: Record<number, string> = {
  1: "Just learning the moves",
  2: "Takes free pieces",
  3: "Thinks a few moves ahead",
  4: "A strong club player",
  5: "The toughest — good luck!",
};

/** Computer opponent cards (radio "level"). */
export function LevelPicker({ t }: { t: TFn }) {
  return (
    <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <legend className="sr-only">{t("Level")}</legend>
      {[1, 2, 3, 4, 5].map((lv) => (
        <label key={lv} className="cursor-pointer rounded-card border-2 border-ink/10 bg-white p-3 text-center has-[:checked]:border-chess has-[:checked]:bg-chess/10">
          <input type="radio" name="level" value={lv} defaultChecked={lv === 1} className="sr-only" />
          <span className="block text-4xl leading-none text-forest">{AI_ICONS[lv]}</span>
          <span className="mt-1 block font-semibold text-forest">{t(AI_NAMES[lv])}</span>
          <span className="block text-xs text-ink-soft">{t("Level {n}", { n: lv })} · {t(LEVEL_HINT[lv])}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** White / random / black (radio `name`). */
export function ColorPicker({ t, name }: { t: TFn; name: string }) {
  const opts = [["w", "♔", t("White")], ["random", "🎲", t("Random")], ["b", "♚", t("Black")]] as const;
  return (
    <fieldset className="flex overflow-hidden rounded-control border border-ink/15">
      <legend className="sr-only">{t("Your colour")}</legend>
      {opts.map(([v, icon, label]) => (
        <label key={v} className="flex cursor-pointer items-center gap-1 px-3 py-2 text-sm has-[:checked]:bg-forest has-[:checked]:text-white">
          <input type="radio" name={name} value={v} defaultChecked={v === "random"} className="sr-only" />
          <span aria-hidden>{icon}</span>{label}
        </label>
      ))}
    </fieldset>
  );
}
