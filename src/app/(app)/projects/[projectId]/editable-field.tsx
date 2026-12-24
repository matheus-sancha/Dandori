"use client";

import { startTransition, useEffect, useEffectEvent, useRef, useState } from "react";
import { Field } from "@/ui/field";
import { notSent } from "../attempt";

/** An empty field isn't the number 0. */
export const parseNumber = (text: string) => (text.trim() ? Number(text) : NaN);

type EditableFieldProps = {
  label: string;
  /** For a field that is clear without its label. Screen readers still say it. */
  hideLabel?: boolean;
  kind: "line" | "number" | "date" | "text";
  value: string;
  /** Answers why the new value was refused, or null when it was saved. */
  save: (text: string) => Promise<string | null>;
};

/** A field that saves when the person leaves it, presses Enter in a single line, or closes what it is in. */
export function EditableField({ label, hideLabel, kind, value, save }: EditableFieldProps) {
  /** What was typed and isn't saved, or null when the field shows the saved value. */
  const [draft, setDraft] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  /** What was typed last. It is sent once, and again when it never arrived. */
  const lastEdit = useRef({ text: value, isSent: true, isRefused: false });

  function send() {
    const edit = lastEdit.current;
    if (edit.isSent) return;
    edit.isSent = true;
    startTransition(async () => {
      const reason = await save(edit.text);
      // Something newer was typed since, and what comes of that is what counts.
      if (lastEdit.current !== edit) return;
      edit.isSent = reason !== notSent;
      edit.isRefused = reason !== null;
      startTransition(() => {
        setRefusal(reason);
        if (!reason) setDraft(null);
      });
    });
  }

  const sendOnClose = useEffectEvent(send);
  useEffect(() => () => sendOnClose(), []);

  const field = {
    value: draft ?? value,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const text = kind === "line" ? event.target.value.replace(/\s*\n\s*/g, " ") : event.target.value;
      setDraft(text);
      lastEdit.current = { text, isSent: false, isRefused: false };
    },
    onBlur: send,
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key !== "Enter" || kind === "text" || event.nativeEvent.isComposing) return;
      event.preventDefault();
      // Asking again for what was refused says again why it can't be.
      if (lastEdit.current.isRefused) lastEdit.current.isSent = false;
      send();
    },
  };
  return (
    <Field label={label} hideLabel={hideLabel} refusal={{ reason: refusal, onClose: () => setRefusal(null) }}>
      {kind === "number" || kind === "date" ? (
        <input type={kind} {...field} />
      ) : (
        <textarea data-kind={kind} rows={1} {...field} />
      )}
    </Field>
  );
}
