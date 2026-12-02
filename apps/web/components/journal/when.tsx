"use client";

// The moment a thought is stamped with: now, unless the owner says it was written at another
// time (spec 08). A thought given an earlier moment goes on that day's page.
import { useRef, useState } from "react";

const pad = (n: number) => String(n).padStart(2, "0");
/** A moment as the two fields hold it, on this device's clock. */
const fields = (moment: number) => {
  const d = new Date(moment);
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A moment in a few words, the same in every browser: "15 Jan 2026, 08:30". */
const words = (moment: number) => {
  const d = new Date(moment);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export function When({
  moment,
  onChange,
}: {
  moment: number | undefined;
  onChange: (moment: number | undefined) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [said, setSaid] = useState("");

  const day = useRef<HTMLInputElement>(null);
  const clock = useRef<HTMLInputElement>(null);
  const choose = () => {
    const [date, time] = [day.current?.value ?? "", clock.current?.value ?? ""];
    const chosen = new Date(`${date}T${time || "12:00"}`).getTime();
    if (!date || Number.isNaN(chosen)) return setSaid("That is not a date.");
    if (chosen > Date.now()) return setSaid("That has not happened yet.");
    setSaid("");
    onChange(chosen);
    dialog.current?.close();
  };

  return (
    <>
      <button
        type="button"
        className="chip"
        aria-label={
          moment ? `Written ${words(moment)}. Change the moment` : "Written now. Change the moment"
        }
        onClick={() => dialog.current?.showModal()}
      >
        {moment ? words(moment) : "now"}
      </button>
      <dialog
        ref={dialog}
        className="sheet stock stock-plain when"
        aria-label="When it was written"
      >
        {/* Not a form of its own: the chip, and so this sheet, is inside the composer's. */}
        <div
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            choose();
          }}
        >
          <h2>When was it written?</h2>
          {/* Each time the sheet opens it starts from the moment in hand. */}
          <label>
            <span>the day</span>
            <input
              className="line-field"
              type="date"
              ref={day}
              name="date"
              required
              defaultValue={fields(moment ?? Date.now()).date}
              key={`d${moment}`}
            />
          </label>
          <label>
            <span>the time</span>
            <input
              className="line-field"
              type="time"
              ref={clock}
              name="time"
              defaultValue={fields(moment ?? Date.now()).time}
              key={`t${moment}`}
            />
          </label>
          <p className="when-said" role="alert">
            {said}
          </p>
          <p className="when-keys">
            <button type="button" className="stamp-button" onClick={choose}>
              Then
            </button>
            <button
              type="button"
              className="chip"
              onClick={() => {
                setSaid("");
                onChange(undefined);
                dialog.current?.close();
              }}
            >
              now
            </button>
          </p>
        </div>
      </dialog>
    </>
  );
}
