import { NotFoundError, ValidationError, isEmailAddress as isOneMailbox } from "@elements/app";
import { Viewer } from "./models";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Whether a value is a row id as Postgres returns it: text, a UUID in
 * lowercase with its four dashes. Any other value names no row, and is
 * refused before it reaches the database: Postgres would read an id in
 * capitals, in braces or without dashes, and a list holding one id, as
 * that row's id.
 */
export function isId(text: unknown): text is string {
  return typeof text === "string" && ID.test(text);
}

/**
 * The id of a row an rpc function was sent, checked once before the
 * authorize hook is asked, or a NotFoundError with `missing`, the text an
 * id no row has answers.
 */
export function sentId(value: unknown, missing: string): string {
  if (!isId(value)) {
    throw new NotFoundError(missing);
  }

  return value;
}

/** The id, or a ValidationError that says what the id was for. */
export function checkedId(text: unknown, what: string): string {
  if (!isId(text)) {
    throw new ValidationError(`${what} needs an id, a UUID.`);
  }

  return text;
}

/* The number of an issue as a route's parameter holds it: digits, the first not a zero. */
const DIGITS = /^[1-9][0-9]{0,9}$/;

/**
 * The number of an issue: a whole number above zero, or the text of one as
 * a route's parameter holds it, digits alone. Any other value names no
 * issue, so it throws the same NotFoundError as a number no issue has: a
 * list, an object, and text with a space, a sign, a fraction or another
 * base are never converted to a number. Each rpc function, route and page
 * calls it once, before the authorize hook is asked, and passes the number
 * it returns on.
 */
export function checkedNumber(value: unknown): number {
  const number = typeof value === "number" ? value : typeof value === "string" && DIGITS.test(value) ? Number(value) : NaN;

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

/** The most characters an email address has. */
export const EMAIL_MAX = 254;

/** The most characters the name of a submitter or of a comment's author has. */
export const NAME_MAX = 100;

/* The characters one mailbox never has: a comma or a semicolon would make
   it a list of addresses, angle brackets and quotes a name with an address,
   and a space or a control character another line of a message's header. */
const NOT_IN_A_MAILBOX = ",;<>\"()\\";

/**
 * Whether text is one email address: one mailbox of at most EMAIL_MAX
 * characters, with one "@" and text on both sides, and no comma, semicolon,
 * angle bracket, quote, space or control character, so mail to it goes to
 * that address and no other. The length is checked first and each
 * character is read once.
 *
 * This is the package's one check of an address. `isEmailAddress` of
 * `@elements/app` decides that the text is one mailbox. It allows a name
 * with the address, as in "Lee <lee@example.com>", and a submitter's email
 * is the address alone, so the characters are checked here as well.
 */
export function isEmailAddress(email: string): boolean {
  if (email.length > EMAIL_MAX || !isOneMailbox(email)) {
    return false;
  }

  const at = email.indexOf("@");
  let one = at > 0 && at === email.lastIndexOf("@") && at < email.length - 1;

  for (let index = 0; one && index < email.length; index++) {
    const code = email.charCodeAt(index);

    // Up to 32 is a control character or a space, 127 is delete, and 128
    // to 159 are the second set of control characters. The others are the
    // spaces of other alphabets and the line and paragraph separators.
    one = code > 32
      && !(code >= 127 && code <= 160)
      && !(code >= 0x2000 && code <= 0x200f)
      && !(code >= 0x2028 && code <= 0x202f)
      && code !== 0x1680 && code !== 0x205f && code !== 0x3000 && code !== 0xfeff
      && !NOT_IN_A_MAILBOX.includes(email[index]);
  }

  return one;
}

/**
 * An email address trimmed and in lowercase, null when none was given, or
 * a ValidationError for text that is not one email address.
 */
export function checkedEmail(text: unknown): string | null {
  if (typeof text !== "string") {
    return null;
  }

  // Text this long is no address, and is refused before it is trimmed.
  if (text.length > EMAIL_MAX * 4) {
    throw new ValidationError("An email address looks like name@example.com.");
  }

  const email = text.trim().toLowerCase();

  if (email === "") {
    return null;
  }

  if (!isEmailAddress(email)) {
    throw new ValidationError("An email address looks like name@example.com.");
  }

  return email;
}

/**
 * Text with each run of control characters made one space, and trimmed: a
 * title or a name is one line, whatever was sent. Each character is read
 * once.
 */
export function oneLine(text: unknown): string {
  return typeof text === "string" ? text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").trim() : "";
}

/** The most characters of a search that are searched for. */
export const SEARCH_MAX = 200;

/** The most characters the reason an issue or a comment was removed for has. */
export const REASON_MAX = 500;

/** The reason a person typed, or null for none, or a ValidationError for more than REASON_MAX characters. */
export function checkedReason(text: unknown): string | null {
  if (typeof text === "string" && text.length > REASON_MAX * 4) {
    throw new ValidationError(`A reason is ${REASON_MAX} characters at most.`);
  }

  const reason = typed(text);

  if (reason !== null && reason.length > REASON_MAX) {
    throw new ValidationError(`A reason is ${REASON_MAX} characters at most.`);
  }

  return reason;
}

/** The most characters the key a submitting program chose has. */
export const CLIENT_KEY_MAX = 200;

/** The key a submitting program chose, or null for none, or a ValidationError for more than CLIENT_KEY_MAX characters. */
export function checkedClientKey(text: unknown): string | null {
  if (typeof text === "string" && text.length > CLIENT_KEY_MAX * 4) {
    throw new ValidationError(`A key is ${CLIENT_KEY_MAX} characters at most.`);
  }

  const key = typed(text);

  if (key !== null && key.length > CLIENT_KEY_MAX) {
    throw new ValidationError(`A key is ${CLIENT_KEY_MAX} characters at most.`);
  }

  return key;
}

/** The most characters the title of an issue has. */
export const TITLE_MAX = 300;

/**
 * The title of an issue as one line, or a ValidationError for none and
 * for more than TITLE_MAX characters.
 */
export function checkedTitle(text: unknown): string {
  if (typeof text === "string" && text.length > TITLE_MAX * 4) {
    throw new ValidationError(`A title is ${TITLE_MAX} characters at most.`);
  }

  const title = oneLine(text);

  if (title === "") {
    throw new ValidationError("An issue needs a title.");
  }

  if (title.length > TITLE_MAX) {
    throw new ValidationError(`A title is ${TITLE_MAX} characters at most.`);
  }

  return title;
}

/**
 * The name a person typed, as one line, or null when it was left empty. A
 * name of more than NAME_MAX characters is a ValidationError.
 */
export function checkedName(text: unknown): string | null {
  if (typeof text === "string" && text.length > NAME_MAX * 4) {
    throw new ValidationError(`A name is ${NAME_MAX} characters at most.`);
  }

  const name = oneLine(text);

  if (name.length > NAME_MAX) {
    throw new ValidationError(`A name is ${NAME_MAX} characters at most.`);
  }

  return name === "" ? null : name;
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
