import { createHmac, timingSafeEqual } from "#crypto";
import { issuesOptions } from "./configure";
import { Issue } from "./models";

/* The tracking key of an issue lets a submitter with no account open their
   issue's page. The app puts it in the link it emails the submitter, and
   whoever holds the link reads the issue as its submitter. */

/** What a tracking key is made from and checked against. */
export type KeyedIssue = Pick<Issue, "id" | "number" | "submitterUserId">;

/* The HMAC-SHA256 of an issue's id with the app's secret, in base64url. */
function signature(issueId: string, secret: string): string {
  return createHmac("sha256", secret).update(issueId.toLowerCase()).digest("base64url");
}

/**
 * The tracking key of an issue, or "" when it has none: the app set no
 * trackingSecret, or the submitter is a signed-in user, who signs in to
 * read the issue.
 *
 * @server
 */
export function trackingKey(issue: KeyedIssue): string {
  const secret = issuesOptions().trackingSecret;

  if (typeof secret !== "string" || secret.trim() === "" || issue.submitterUserId !== null) {
    return "";
  }

  return signature(issue.id, secret);
}

/**
 * Whether a key is the tracking key of an issue. An issue with no key has
 * none that is right. The keys are compared in constant time.
 *
 * @server
 */
export function isTrackingKey(issue: KeyedIssue, key: unknown): boolean {
  const expected = trackingKey(issue);

  if (typeof key !== "string" || key === "" || expected === "") {
    return false;
  }

  const sent = Buffer.from(key);
  const made = Buffer.from(expected);

  return sent.length === made.length && timingSafeEqual(sent, made);
}

/**
 * What the address of an issue's page ends with for its submitter:
 * `?key=<key>` when the issue has a tracking key, and "" when it has none.
 * An app writes it after its own address of the issue's page, in the link
 * it emails the submitter. It goes only to the submitter.
 *
 * @server
 */
export function trackingQuery(issue: KeyedIssue): string {
  const key = trackingKey(issue);

  return key === "" ? "" : `?key=${key}`;
}
