// An error of the API has a sentence that can be shown as it is (spec 22).
import * as schemas from "@feed/shared/api";
import { describe, expect, it } from "vitest";
import { sentence, whatIsWrong } from "../../apps/web/lib/server/sentence.ts";

type Schema = typeof schemas.createThoughtRequestSchema;
const said = (schema: unknown, sent: unknown) =>
  whatIsWrong((schema as Schema).safeParse(sent).error!);

describe("what is wrong with a request", () => {
  it.each([
    [schemas.createThoughtRequestSchema, {}, "“body” is missing."],
    [schemas.createThoughtRequestSchema, { body: 3 }, "“body” has to be text."],
    [schemas.createThoughtRequestSchema, [], "What was sent has to be an object."],
    [schemas.createThoughtRequestSchema, undefined, "What was sent has to be an object."],
    [schemas.createTokenRequestSchema, { name: "" }, "“name” is too little: the least is 1."],
    [
      schemas.createTokenRequestSchema,
      { name: "x".repeat(121) },
      "“name” is too much: the most is 120.",
    ],
    [schemas.editThoughtRequestSchema, {}, "Send something to change."],
    [schemas.backPageQuerySchema, { today: "soon" }, "“today” is not a valid date."],
    [
      schemas.createPasscodeRequestSchema,
      { passcode: "abc", confirm: "abc" },
      "A passcode is six to twelve digits.",
    ],
  ])("%#", (schema, sent, words) => expect(said(schema, sent)).toBe(words));

  it("is in plain words for every request there is", () => {
    const requests = Object.entries(schemas).filter(([name]) => /Request|Query|Patch/.test(name));
    expect(requests.length).toBeGreaterThan(12);
    for (const [name, schema] of requests)
      for (const sent of [undefined, [], "x", { ops: [{}], name: 5, id: "x", limit: "many" }]) {
        const { error } = (schema as Schema).safeParse(sent);
        if (error) expect(whatIsWrong(error), name).toMatch(/^(?!.*(nvalid input|received)).+\.$/);
      }
  });

  it("ends as a sentence does, whoever said it", () => {
    expect(sentence("There is no such place")).toBe("There is no such place.");
    expect(sentence("Sure?")).toBe("Sure?");
  });
});
