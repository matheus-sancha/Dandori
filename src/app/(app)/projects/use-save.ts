import { useState, useTransition } from "react";

/** Makes changes one at a time, and keeps why the last one was refused. A change answers that, or null when it was saved. */
export function useSave() {
  const [isSaving, startSaving] = useTransition();
  const [refusal, setRefusal] = useState<string | null>(null);
  const save = (change: () => Promise<string | null>, onSaved?: () => void) =>
    startSaving(async () => {
      const reason = await change();
      startSaving(() => {
        setRefusal(reason);
        if (!reason) onSaved?.();
      });
    });
  return { isSaving, refusal, save, clearRefusal: () => setRefusal(null) };
}
