"use client";

import { useId, type ReactNode } from "react";
import { Check, Minus } from "lucide-react";
import styles from "./Toggle.module.css";

/**
 * Design R5 A·03 «Switch»: a yes/no that takes effect at once («Cuenta en
 * Finanzas», «Disponible»). The label sits at the right and the help under it.
 * A track of 40 × 24 with an 18 px knob, in a 44 px touch area.
 */
export function Switch({
  label,
  help,
  checked,
  onChange,
  disabled = false,
  className,
}: {
  label: ReactNode;
  help?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={`${styles.switchRow} ${className ?? ""}`}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-l`}
        aria-describedby={help ? `${id}-h` : undefined}
        disabled={disabled}
        className={styles.switch}
        onClick={() => onChange(!checked)}
      >
        <span className={styles.track} aria-hidden>
          <span className={styles.knob} />
        </span>
      </button>
      <span className={styles.switchText}>
        <span
          id={`${id}-l`}
          className={styles.switchLabel}
          onClick={() => !disabled && onChange(!checked)}
        >
          {label}
        </span>
        {help && (
          <span id={`${id}-h`} className={styles.help}>
            {help}
          </span>
        )}
      </span>
    </div>
  );
}

/**
 * Design R5 A·03 «Checkbox»: only to select table rows. Form options use
 * SelectChips or Switch. «mixed» is the header when only some are selected.
 */
export function Checkbox({
  label,
  checked,
  onChange,
  disabled = false,
}: {
  /** Read by screen readers: «Seleccionar MP-0142». */
  label: string;
  checked: boolean | "mixed";
  onChange: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={styles.checkbox}
      onClick={(e) => {
        e.stopPropagation();
        onChange();
      }}
    >
      <span className={styles.box} aria-hidden>
        {checked === "mixed" ? (
          <Minus size={12} strokeWidth={3.5} />
        ) : checked ? (
          <Check size={12} strokeWidth={3.5} />
        ) : null}
      </span>
    </button>
  );
}
