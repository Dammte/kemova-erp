"use client";

import { useId, type ReactNode } from "react";
import { Check } from "lucide-react";
import styles from "./Choice.module.css";

/** One option of a single choice. */
export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
  /** «danger» paints the option red when chosen (Urgente). */
  tone?: "danger";
  /** Lines under the label (SelectTile and DeviceCards only). */
  sub?: ReactNode;
}

interface ChoiceProps<T extends string> {
  /** The visible name of the group, read by screen readers too. */
  label: ReactNode;
  /** Shown after the label, in grey. */
  labelNote?: ReactNode;
  options: readonly ChoiceOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  /** The radios' name; one per group on the page. */
  name?: string;
  /**
   * Only when the chosen option comes from a click (not from the arrow keys,
   * which also fire click on a radio).
   */
  onPick?: (value: T) => void;
  /** An extra class on the options' container, for a layout of its own. */
  className?: string;
}

/**
 * Design R4: a single choice drawn without radio circles. They are real
 * radios, hidden: Tab enters the group on the chosen option and the arrows
 * move and choose, as the browser does for any radio group.
 */
type Kind = "segmented" | "tiles" | "cards";
const TRACK: Record<Kind, string> = { segmented: styles.track, tiles: styles.tiles, cards: styles.cards };
const ITEM: Record<Kind, string> = { segmented: styles.segment, tiles: styles.tile, cards: styles.card };

function Choice<T extends string>({
  label,
  labelNote,
  options,
  value,
  onChange,
  name,
  onPick,
  className,
  kind,
  columns,
}: ChoiceProps<T> & { kind: Kind; columns?: number }) {
  const id = useId();
  const group = name ?? id;
  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>
        {label}
        {labelNote && <span className={styles.note}> {labelNote}</span>}
      </legend>
      <div
        className={`${TRACK[kind]} ${className ?? ""}`}
        style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}
      >
        {options.map((o) => (
          <label
            key={o.value}
            className={`${ITEM[kind]} ${o.tone === "danger" ? styles.danger : ""}`}
          >
            <input
              type="radio"
              className={styles.input}
              name={group}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              onClick={(e) => e.detail > 0 && onPick?.(o.value)}
            />
            {o.icon}
            <span className={styles.text}>
              {o.label}
              {o.sub && <span className={styles.sub}>{o.sub}</span>}
            </span>
            {kind !== "segmented" && (
              <span className={styles.check} aria-hidden>
                <Check size={11} strokeWidth={3} />
              </span>
            )}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Design R4: a track of 2-4 short options (Desbloqueo, Prioridad). */
export function SegmentedControl<T extends string>(props: ChoiceProps<T>) {
  return <Choice {...props} kind="segmented" />;
}

/** Design R4: tiles with an icon over the text (device type, payment method). */
export function SelectTiles<T extends string>(props: ChoiceProps<T> & { columns?: number }) {
  return <Choice {...props} kind="tiles" />;
}

/** Design R4: 72 px cards with an icon at the left (a client's devices). */
export function SelectCards<T extends string>(props: ChoiceProps<T>) {
  return <Choice {...props} kind="cards" />;
}

/**
 * Design R4: several choices as 48 px chips with an icon at the left and a ✓
 * when ticked (symptoms). Real checkboxes: Tab goes chip by chip, Space ticks.
 */
export function SelectChips<T extends string>({
  label,
  labelNote,
  options,
  values,
  onToggle,
}: {
  label: ReactNode;
  labelNote?: ReactNode;
  options: readonly ChoiceOption<T>[];
  values: readonly T[];
  onToggle: (value: T) => void;
}) {
  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>
        {label}
        {labelNote && <span className={styles.note}> {labelNote}</span>}
      </legend>
      <div className={styles.chipGrid}>
        {options.map((o) => (
          <label key={o.value} className={styles.chip}>
            <input
              type="checkbox"
              className={styles.input}
              checked={values.includes(o.value)}
              onChange={() => onToggle(o.value)}
            />
            {o.icon}
            <span className={styles.text}>{o.label}</span>
            <span className={styles.check} aria-hidden>
              <Check size={11} strokeWidth={3} />
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
