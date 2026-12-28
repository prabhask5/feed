// What is wrong with a request, in a sentence that can be shown as it is (spec 22). What a schema
// says by itself is meant for whoever wrote the schema.
import type { ZodError } from "zod";

const KINDS: Record<string, string> = {
  string: "text",
  number: "a number",
  int: "a whole number",
  boolean: "true or false",
  array: "a list",
  object: "an object",
  record: "an object",
};

/** Every message ends as a sentence does. */
export const sentence = (message: string): string =>
  /[.?!]$/.test(message.trimEnd()) ? message.trimEnd() : `${message.trimEnd()}.`;

export function whatIsWrong({ issues }: Pick<ZodError, "issues">): string {
  const issue = issues[0];
  if (!issue) return "The request was not valid.";
  // What a schema of Feed's own says is a sentence already.
  if (/^[A-Z].*\.$/.test(issue.message)) return issue.message;
  const what = issue.path.length > 0 ? `“${issue.path.join(".")}”` : "What was sent";
  switch (issue.code) {
    case "invalid_type":
      return issue.message.endsWith("received undefined") && issue.path.length > 0
        ? `${what} is missing.`
        : `${what} has to be ${KINDS[issue.expected] ?? `a ${issue.expected}`}.`;
    case "invalid_value":
      return `${what} can only be ${issue.values.join(", ")}.`;
    case "too_big":
      return `${what} is too much: the most is ${issue.maximum}.`;
    case "too_small":
      return `${what} is too little: the least is ${issue.minimum}.`;
    case "unrecognized_keys":
      return `Feed does not know “${issue.keys.join("”, “")}” here.`;
    case "invalid_format":
      return `${what} is not a valid ${issue.format}.`;
    default:
      return `${what} is not right.`;
  }
}
