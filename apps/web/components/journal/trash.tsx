"use client";

// The trash (spec 08): what was thrown away, to be taken back or deleted for good. It empties
// itself of what has been in it for thirty days.
import { useEffect, useRef, useState } from "react";
import type { ThoughtRow } from "@feed/local";
import { Empty } from "@/components/ui/empty";
import { journal, kick } from "@/lib/client/journal";

const firstWords = (text: string) => (text.length > 90 ? `${text.slice(0, 88).trimEnd()}…` : text);

export function Trash({ onClose, onChange }: { onClose: () => void; onChange: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<ThoughtRow[]>();
  /** The thought about to be deleted for good, once the owner has said so twice. */
  const [sure, setSure] = useState<string>();

  useEffect(() => {
    let wanted = true;
    let stop: (() => void) | undefined;
    void journal().then((store) => {
      const read = () => void store.trash().then((found) => wanted && setRows(found));
      stop = store.onChange(read);
      read();
    });
    const sheet = dialog.current;
    if (sheet && !sheet.open) sheet.showModal();
    return () => {
      wanted = false;
      stop?.();
    };
  }, []);

  const act = async (what: (store: Awaited<ReturnType<typeof journal>>) => Promise<unknown>) => {
    onChange();
    await what(await journal());
    setSure(undefined);
    kick();
  };

  return (
    <dialog
      ref={dialog}
      className="sheet stock stock-plain trash"
      aria-label="The trash"
      onClose={onClose}
      onCancel={onClose}
    >
      <h2>The trash</h2>
      <p className="sheet-said">
        What is thrown away stays here for thirty days, and is then gone for good.
      </p>
      <ol className="trash-list">
        {rows?.map((row) => (
          <li key={row.id}>
            <p>{firstWords(row.body) || "a sketch"}</p>
            <p className="sheet-keys">
              <button
                type="button"
                className="chip"
                onClick={() => void act((store) => store.restoreThought(row.id))}
              >
                take back
              </button>
              {sure === row.id ? (
                <button
                  type="button"
                  className="chip danger"
                  onClick={() => void act((store) => store.purgeThought(row.id))}
                >
                  yes, for good
                </button>
              ) : (
                <button type="button" className="chip" onClick={() => setSure(row.id)}>
                  delete for good
                </button>
              )}
            </p>
          </li>
        ))}
      </ol>
      {rows?.length === 0 && (
        <Empty icon="eraser" title="Nothing is in the trash." wash={3}>
          A thought thrown away waits here for thirty days, and can be taken back.
        </Empty>
      )}
      <p className="sheet-keys">
        <button type="button" className="chip" onClick={onClose}>
          close
        </button>
      </p>
    </dialog>
  );
}
