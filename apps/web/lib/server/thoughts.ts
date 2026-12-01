import { randomBytes } from "node:crypto";
import { type ApiThought, type CreateThoughtRequest, THOUGHT_COLUMNS } from "@feed/shared/api";
import type { Caller } from "./auth";
import { ApiError } from "./http";

/** A UUIDv7 for now: 48 bits of time, then random. */
function uuidv7(): string {
  const bytes = randomBytes(16);
  bytes.writeUIntBE(Date.now(), 0, 6);
  bytes[6] = ((bytes[6] as number) & 0x0f) | 0x70;
  bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const moment = (value: unknown) => (value ? new Date(value as string).toISOString() : null);

function toThought(row: Record<string, unknown>): ApiThought {
  return {
    ...(row as ApiThought),
    written_at: moment(row.written_at) as string,
    created_at: moment(row.created_at) as string,
    updated_at: moment(row.updated_at) as string,
    deleted_at: moment(row.deleted_at),
  };
}

/** Coordinates are kept to five decimal places, about a metre (spec 04). */
const round5 = (value: number | undefined) =>
  value === undefined ? null : Math.round(value * 1e5) / 1e5;

export async function readThought(caller: Caller, id: string): Promise<ApiThought | null> {
  const { data, error } = await caller.supabase
    .from("fd_thoughts")
    .select(THOUGHT_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new ApiError("upstream_error", `Could not read the thought: ${error.message}`);
  return data ? toThought(data as unknown as Record<string, unknown>) : null;
}

/** Writes a thought as the caller. An id that is already there is left as it is. */
export async function createThought(
  caller: Caller,
  input: CreateThoughtRequest,
): Promise<{ thought: ApiThought; created: boolean }> {
  const id = input.id ?? uuidv7();
  if ((input.lat === undefined) !== (input.lng === undefined)) {
    throw new ApiError("bad_request", "Send both lat and lng, or neither.");
  }
  const { data, error } = await caller.supabase
    .from("fd_thoughts")
    .upsert(
      {
        id,
        body: input.body,
        written_at: input.written_at ?? new Date().toISOString(),
        tz: input.tz,
        lat: round5(input.lat),
        lng: round5(input.lng),
        source: input.source ?? "api",
      },
      { onConflict: "id", ignoreDuplicates: true },
    )
    .select("id");
  if (error) {
    // What the database refuses about the thought itself is the caller's to fix.
    if (/^(22|23)/.test(error.code ?? ""))
      throw new ApiError("bad_request", refusal(error.message));
    throw new ApiError("upstream_error", `Could not save the thought: ${error.message}`);
  }
  const thought = await readThought(caller, id);
  if (!thought)
    throw new ApiError("internal_error", "The thought was saved and could not be read back.");
  return { thought, created: (data?.length ?? 0) > 0 };
}

function refusal(message: string): string {
  if (/Unknown time zone/.test(message)) return message;
  if (/fd_thoughts_content_chk/.test(message)) return "A thought needs some text.";
  return "The thought was refused by the database.";
}
