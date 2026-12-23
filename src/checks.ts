import { NotFoundError, ValidationError } from "@elements/app";
import { Viewer } from "./models";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether text has the shape of a row id. Any other text names no row, and
 * is refused before it reaches the database as a malformed id.
 */
export function isId(text: unknown): text is string {
  return typeof text === "string" && ID.test(text);
}

/** The id, or a ValidationError that says what the id was for. */
export function checkedId(text: unknown, what: string): string {
  if (!isId(text)) {
    throw new ValidationError(`${what} needs an id, a UUID.`);
  }

  return text;
}

/**
 * The number of an issue from a route param, a query or a JSON body. Text
 * that is not a whole number above zero names no issue, so it throws the
 * same NotFoundError as a number no issue has.
 */
export function checkedNumber(value: unknown): number {
  const number = typeof value === "number" ? value : Number(String(value ?? "").trim() || "x");

  if (!Number.isInteger(number) || number < 1 || number > 2147483647) {
    throw new NotFoundError("No issue has that number.");
  }

  return number;
}

/** What a person typed in an optional text field, or null when it was left empty. */
export function typed(text: unknown): string | null {
  const trimmed = typeof text === "string" ? text.trim() : "";

  return trimmed === "" ? null : trimmed;
}

/** An email address trimmed and in lowercase, null when none was given, or a ValidationError. */
export function checkedEmail(text: unknown): string | null {
  const email = typed(text)?.toLowerCase() ?? null;

  if (email !== null && !/^[^@\s]+@[^@\s]+$/.test(email)) {
    throw new ValidationError("An email address looks like name@example.com.");
  }

  return email;
}

/**
 * The viewer with a user id that has the shape of an id, or nobody. The id
 * of the issue whose tracking key the viewer holds is kept when it has the
 * shape of an id.
 */
export function checkedViewer(viewer: Viewer): Viewer {
  const checked: Viewer = {
    userId: isId(viewer?.userId) ? viewer.userId : null,
    staff: viewer?.staff === true,
  };

  if (isId(viewer?.keyIssueId)) {
    checked.keyIssueId = viewer.keyIssueId;
  }

  return checked;
}
