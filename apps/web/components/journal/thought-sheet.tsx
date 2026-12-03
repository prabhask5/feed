"use client";

// A thought on its own (spec 08): at full size, with what can be done with it: edit, pin,
// copy, throw away; and the versions it had before it was edited.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Revision, ThoughtRow } from "@feed/local";
import { diffWords } from "@feed/shared/diff";
import { Drawn, Redrawn } from "@/components/feed/drawn";
import { ThoughtEntry } from "@/components/feed/thought";
import { journal, kick } from "@/lib/client/journal";
import { revisionsOf } from "@/lib/client/revisions";
import { underSky } from "@/lib/journal/sky";
import { toThought } from "@/lib/journal/thought";
import { Doodle } from "@/components/paper/ink";
import { lineOf } from "@/lib/client/answers";
import { echoesOf } from "@/lib/client/meaning";
import { placeNames, refreshPlaceNames } from "@/lib/client/place-names";
import { When } from "./when";

const TIMES = ["", "once", "twice", "three times", "four times", "five times"];
const edits = (n: number) => TIMES[n] ?? `${n} times`;

export function ThoughtSheet({
  id,
  onClose,
  onDeleted,
  onReply,
  onChange,
}: {
  id: string;
  onClose: () => void;
  onDeleted: (row: ThoughtRow) => void;
  /** The owner wants to answer this thought. */
  onReply: (row: ThoughtRow) => void;
  /** Called just before the thought is changed here. */
  onChange: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [row, setRow] = useState<ThoughtRow | null>();
  const [editing, setEditing] = useState(false);
  const [when, setWhen] = useState<number>();
  const [said, setSaid] = useState("");
  /** The owner has asked for less motion: the sketch is shown as it is, and not drawn again. */
  const [still, setStill] = useState(true);
  useEffect(() => setStill(matchMedia("(prefers-reduced-motion: reduce)").matches), []);
  /** The sketch is being drawn again. */
  const [replaying, setReplaying] = useState(false);
  /** The owner's places by id; and the name being given to this thought's place. */
  const [names, setNames] = useState<ReadonlyMap<string, string>>();
  const [renaming, setRenaming] = useState<string>();
  /** The owner is moving the thought to another place: what has been typed to find it. */
  const [moving, setMoving] = useState<string>();
  /** The thread it is in: the thought it answers, and those that answer it. */
  const [thread, setThread] = useState<{ earlier?: ThoughtRow; later: ThoughtRow[] }>();
  /** Thoughts of other days that are near this one in meaning (spec 14), when meaning is on and the server answers. */
  const [echoes, setEchoes] = useState<ThoughtRow[]>();
  useEffect(() => {
    let wanted = true;
    setEchoes(undefined);
    void (async () => {
      const store = await journal();
      if (!(await store.settings()).meaning) return;
      const ids = await echoesOf(id);
      if (!ids || ids.length === 0 || !wanted) return;
      const rows = new Map((await store.many(ids)).map((each) => [each.id, each]));
      const found = ids.flatMap((each) => {
        const one = rows.get(each);
        return one && !one.deleted_at ? [one] : [];
      });
      if (wanted) setEchoes(found);
    })();
    return () => {
      wanted = false;
    };
  }, [id]);
  const [versions, setVersions] = useState<{ revisions: Revision[]; complete: boolean }>();
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let wanted = true;
    let stop: (() => void) | undefined;
    void journal().then((store) => {
      const read = () =>
        void Promise.all([store.get(id), placeNames(), store.repliesTo(id)]).then(
          async ([found, places, later]) => {
            const earlier = found?.reply_to ? await store.get(found.reply_to) : undefined;
            if (!wanted) return;
            setNames(new Map(places));
            setThread({ earlier: earlier && !earlier.deleted_at ? earlier : undefined, later });
            setRow(found ?? null);
          },
        );
      const again = () => void refreshPlaceNames().then(read);
      const stops = [store.onChange(read), store.onPlaces(again)];
      stop = () => stops.forEach((end) => end());
      read();
    });
    return () => {
      wanted = false;
      stop?.();
    };
  }, [id]);
  // Shown once there is something to show: the sheet is not in the page before the thought is read.
  const read = row !== undefined;
  useEffect(() => {
    const sheet = dialog.current;
    if (read && sheet && !sheet.open) sheet.showModal();
  }, [read]);

  const act = useCallback(
    async (what: (store: Awaited<ReturnType<typeof journal>>) => Promise<unknown>) => {
      onChange();
      await what(await journal());
      kick();
    },
    [onChange],
  );
  const save = async () => {
    const body = field.current?.value.trim() ?? "";
    if (!body && !row?.sketch_id) return setSaid("A thought needs some words.");
    const changes = {
      ...(body !== row?.body ? { body } : {}),
      // The moment changes only when the owner has said another.
      ...(when !== undefined ? { written_at: new Date(when).toISOString() } : {}),
    };
    if (Object.keys(changes).length > 0) await act((store) => store.editThought(id, changes));
    setEditing(false);
    setWhen(undefined);
    setSaid("");
    setVersions(undefined);
  };

  if (row === undefined) return null;
  const close = (
    <button type="button" className="chip" onClick={onClose}>
      close
    </button>
  );
  return (
    <dialog
      ref={dialog}
      className="sheet stock stock-plain thought-sheet"
      aria-label="A thought"
      onClose={onClose}
      onCancel={onClose}
    >
      {row === null ? (
        <>
          <p className="sheet-said">
            This thought is not on this device. It may have been deleted for good.
          </p>
          <p className="sheet-keys">{close}</p>
        </>
      ) : editing ? (
        <>
          <label className="sheet-label" htmlFor="edit-thought">
            the words
          </label>
          <textarea
            id="edit-thought"
            ref={field}
            className="sheet-field"
            defaultValue={row.body}
            rows={6}
            autoFocus
          />
          <p className="sheet-said" role="alert">
            {said}
          </p>
          <p className="sheet-keys">
            <When
              moment={when ?? Date.parse(row.written_at)}
              onChange={(moment) => setWhen(moment)}
            />
            <button type="button" className="chip" onClick={() => setEditing(false)}>
              cancel
            </button>
            <button type="button" className="stamp-button" onClick={() => void save()}>
              Save
            </button>
          </p>
        </>
      ) : (
        <>
          <ol className="page sheet-thought">
            <ThoughtEntry
              thought={underSky(toThought(row, names))}
              sketch={(sketchId) =>
                replaying ? (
                  <Redrawn id={sketchId} onEnd={() => setReplaying(false)} />
                ) : (
                  <Drawn id={sketchId} />
                )
              }
            />
          </ol>
          {/* The thread it is in, as a string: what it answers above, what answers it below. */}
          {thread && (thread.earlier || thread.later.length > 0) && (
            <ul className="thread-line" aria-label="Its thread">
              {thread.earlier && (
                <li>
                  answering <a href={`/t/${thread.earlier.id}`}>{lineOf(thread.earlier)}</a>
                </li>
              )}
              {thread.later.map((later) => (
                <li key={later.id}>
                  answered by <a href={`/t/${later.id}`}>{lineOf(later)}</a>
                </li>
              ))}
            </ul>
          )}
          {row.deleted_at && <p className="sheet-said">In the trash.</p>}
          {row.edit_conflict && (
            <p className="sheet-said">Edited on two devices; both versions are kept.</p>
          )}
          {row.revision > 1 && (
            <p className="sheet-said">
              <button
                type="button"
                className="chip"
                aria-expanded={versions !== undefined}
                onClick={() =>
                  versions ? setVersions(undefined) : void revisionsOf(id).then(setVersions)
                }
              >
                edited {edits(row.revision - 1)}
              </button>
            </p>
          )}
          {versions && (
            <ol className="revisions" aria-label="Earlier versions">
              {versions.revisions.map((revision, i) => {
                // Each version beside the one that replaced it: what went, and what came.
                const next = versions.revisions[i + 1]?.body ?? row.body;
                return (
                  <li key={revision.revision}>
                    <p className="revision-when">
                      until{" "}
                      {new Date(revision.replaced_at).toLocaleDateString("en-GB", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}
                    </p>
                    <p className="revision-diff">
                      {diffWords(revision.body, next).map((piece, k) =>
                        piece.kind === "gone" ? (
                          <del key={k}>{piece.text}</del>
                        ) : piece.kind === "new" ? (
                          <ins key={k}>{piece.text}</ins>
                        ) : (
                          piece.text
                        ),
                      )}
                    </p>
                  </li>
                );
              })}
              {!versions.complete && (
                <li className="sheet-said">
                  {versions.revisions.length === 0
                    ? "The earlier versions are on the server, and will be here when there is a network."
                    : "There may be more on the server."}
                </li>
              )}
            </ol>
          )}
          {!row.deleted_at && moving !== undefined && (
            <p className="place-line">
              <input
                aria-label="Which place"
                placeholder="which place"
                value={moving}
                maxLength={200}
                autoFocus
                onChange={(event) => setMoving(event.target.value)}
              />
              {[...(names ?? [])]
                .filter(
                  ([place, name]) =>
                    place !== row.place_id &&
                    name.toLowerCase().includes(moving.trim().toLowerCase()),
                )
                .sort(([, a], [, b]) => a.localeCompare(b))
                .slice(0, 6)
                .map(([place, name]) => (
                  <button
                    key={place}
                    type="button"
                    className="chip"
                    onClick={() =>
                      void act(async (store) =>
                        (await import("@feed/local/places")).placeThought(store, id, place),
                      ).then(() => setMoving(undefined))
                    }
                  >
                    {name}
                  </button>
                ))}
              <button type="button" className="chip" onClick={() => setMoving(undefined)}>
                cancel
              </button>
            </p>
          )}
          {!row.deleted_at && moving === undefined && !row.place_id && (names?.size ?? 0) > 0 && (
            <p className="place-line">
              <button type="button" className="chip" onClick={() => setMoving("")}>
                say where this was
              </button>
            </p>
          )}
          {row.place_id && !row.deleted_at && moving === undefined && (
            <p className="place-line">
              {renaming === undefined ? (
                <>
                  <button
                    type="button"
                    className="chip"
                    onClick={() => setRenaming(names?.get(row.place_id as string) ?? "")}
                  >
                    rename this place
                  </button>
                  {(names?.size ?? 0) > 1 && (
                    <button type="button" className="chip" onClick={() => setMoving("")}>
                      it was somewhere else
                    </button>
                  )}
                  {row.lat !== null && (
                    <>
                      <button
                        type="button"
                        className="chip"
                        onClick={() => void act((store) => store.unlocateThought(id))}
                      >
                        forget where this was
                      </button>
                      <button
                        type="button"
                        className="chip"
                        onClick={() =>
                          void act((store) => store.clearPlace(row.place_id as string))
                        }
                      >
                        forget where this place is
                      </button>
                    </>
                  )}
                </>
              ) : (
                <>
                  <input
                    aria-label="The name of this place"
                    value={renaming}
                    maxLength={200}
                    autoFocus
                    onChange={(event) => setRenaming(event.target.value)}
                  />
                  <button type="button" className="chip" onClick={() => setRenaming(undefined)}>
                    cancel
                  </button>
                  <button
                    type="button"
                    className="chip"
                    disabled={!renaming.trim()}
                    onClick={() =>
                      void act((store) => store.renamePlace(row.place_id as string, renaming)).then(
                        () => setRenaming(undefined),
                      )
                    }
                  >
                    name it
                  </button>
                </>
              )}
            </p>
          )}
          <p className="sheet-keys">
            {!row.deleted_at && (
              <>
                <button type="button" className="chip" onClick={() => setEditing(true)}>
                  <Doodle name="pencil" seed={7} tool="ink" size={24} weight={5} />
                  edit
                </button>
                <button
                  type="button"
                  className="chip"
                  onClick={() => void act((store) => store.pinThought(id, !row.pinned))}
                >
                  <Doodle name="push-pin" seed={7} tool="ink" size={24} weight={5} />
                  {row.pinned ? "unpin" : "pin"}
                </button>
              </>
            )}
            {!row.deleted_at && (
              <button type="button" className="chip" onClick={() => onReply(row)}>
                <Doodle name="curved-arrow" seed={7} tool="ink" size={24} weight={5} />
                reply
              </button>
            )}
            {!row.deleted_at && (
              <a className="chip" href={`/explore?door=echoes&of=${id}`}>
                <Doodle name="waves" seed={7} tool="ink" size={24} weight={5} />
                echoes
              </a>
            )}
            {row.sketch_id && !still && (
              <button
                type="button"
                className="chip chip-steady"
                aria-label={replaying ? "stop" : "watch it drawn"}
                onClick={() => setReplaying((on) => !on)}
              >
                {/* Both wordings take their room, so the row does not move when one gives way to the other. */}
                <Doodle name="loop-arrow" seed={7} tool="ink" size={24} weight={5} />
                <span aria-hidden="true" data-shown={!replaying}>
                  watch it drawn
                </span>
                <span aria-hidden="true" data-shown={replaying}>
                  stop
                </span>
              </button>
            )}
            {row.sketch_id &&
              (["png", "svg"] as const).map((format) => (
                <button
                  key={format}
                  type="button"
                  className="chip"
                  aria-label={`save the drawing as ${format.toUpperCase()}`}
                  onClick={() =>
                    void (async () => {
                      const { sketchFile, save } = await import("@/lib/client/save-sketch");
                      const file = await sketchFile(row.sketch_id as string, format).catch(
                        () => null,
                      );
                      if (!file) return setSaid("The drawing could not be saved just now.");
                      save(file, `sketch-${row.local_date}.${format}`);
                    })()
                  }
                >
                  <Doodle name="down-arrow" seed={7} tool="ink" size={24} weight={5} />
                  {format}
                </button>
              ))}
            <button
              type="button"
              className="chip"
              onClick={() =>
                void navigator.clipboard?.writeText(row.body).then(
                  () => setSaid("copied"),
                  () => setSaid("could not be copied"),
                )
              }
            >
              <Doodle name="note" seed={7} tool="ink" size={24} weight={5} />
              copy
            </button>
            {row.deleted_at ? (
              <button
                type="button"
                className="chip"
                onClick={() => void act((store) => store.restoreThought(id))}
              >
                <Doodle name="curved-arrow" seed={7} tool="ink" size={24} weight={5} />
                take out of the trash
              </button>
            ) : (
              <button
                type="button"
                className="chip"
                onClick={() =>
                  void act((store) => store.deleteThought(id)).then(() => {
                    onDeleted(row);
                    onClose();
                  })
                }
              >
                <Doodle name="eraser" seed={7} tool="ink" size={24} weight={5} />
                throw away
              </button>
            )}
            {close}
          </p>
          <p className="sheet-said" role="status">
            {said}
          </p>
          {/* Echoes come from the server, a moment after the sheet: below everything, so that nothing moves. */}
          {echoes && echoes.length > 0 && (
            <ul className="thread-line echoes" aria-label="Echoes">
              {echoes.map((echo) => (
                <li key={echo.id}>
                  an echo: <a href={`/t/${echo.id}`}>{lineOf(echo)}</a>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </dialog>
  );
}
