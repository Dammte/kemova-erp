"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import styles from "./TagInput.module.css";

/** «Arañazos, Golpes» ↔ ["Arañazos", "Golpes"]: the server keeps one text. */
export const splitTags = (text: string) =>
  text
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
const joinTags = (tags: string[]) => tags.join(", ");

/**
 * Design R4: a field of tags. Intro or a comma adds what was typed, Backspace
 * on an empty field removes the last tag, and the quick ones below add
 * themselves with a tap. The value stays one comma-separated text.
 */
export function TagInput({
  label,
  value,
  onChange,
  quick = [],
  placeholder,
  maxLength = 500,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  quick?: readonly string[];
  placeholder?: string;
  maxLength?: number;
}) {
  const id = useId();
  const [draft, setDraft] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const tags = splitTags(value);
  const has = (t: string) => tags.some((x) => x.toLowerCase() === t.toLowerCase());

  const add = (text: string) => {
    const fresh = splitTags(text).filter((t) => !has(t));
    if (fresh.length === 0) return;
    const next = joinTags([...tags, ...fresh]);
    if (next.length <= maxLength) onChange(next);
  };
  const remove = (tag: string) => onChange(joinTags(tags.filter((t) => t !== tag)));
  const commit = () => {
    add(draft);
    setDraft("");
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      commit();
    } else if (e.key === "Backspace" && draft === "" && tags.length > 0) {
      e.preventDefault();
      remove(tags[tags.length - 1]);
    }
  };
  const left = quick.filter((q) => !has(q));

  return (
    <div className={styles.group}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      {/* A click on the empty part of the field types in it. */}
      <div className={styles.field} onClick={(e) => e.target === e.currentTarget && inputRef.current?.focus()}>
        <ul className={styles.tags} aria-label={`${label}: añadidas`}>
          {tags.map((t) => (
            <li key={t} className={styles.tag}>
              {t}
              <button type="button" className={styles.remove} aria-label={`Quitar «${t}»`} onClick={() => remove(t)}>
                <X size={14} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        <input
          ref={inputRef}
          id={id}
          className={styles.input}
          autoComplete="off"
          placeholder={tags.length ? undefined : placeholder}
          value={draft}
          onChange={(e) => {
            // A pasted «a, b» becomes two tags at once.
            if (e.target.value.includes(",")) {
              add(e.target.value);
              setDraft("");
            } else setDraft(e.target.value);
          }}
          onKeyDown={onKeyDown}
          onBlur={commit}
        />
      </div>
      {quick.length > 0 && (
        <p className={styles.quick}>
          <span className={styles.muted}>Rápidas:</span>
          {left.length === 0 ? (
            <span className={styles.muted}>todas añadidas</span>
          ) : (
            left.map((q) => (
              <button
                key={q}
                type="button"
                className={styles.quickButton}
                // Keeps the field's focus, so what was being typed is added with it.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  add(`${draft},${q}`);
                  setDraft("");
                }}
              >
                <Plus size={14} aria-hidden />
                {q}
              </button>
            ))
          )}
        </p>
      )}
    </div>
  );
}
