import { trackingUrl } from "./key";
import {
  Issue,
  IssueReceivedData,
  IssueStatus,
  IssueStatusChangedData,
  closeReasonName,
  statusName,
} from "./models";

/* The package writes the body of each email and the app sends it. Each
   function here returns what one body says. An app calls it in the hook
   that reports the event, and passes the result to its own email template. */

/**
 * What the email to the submitter of a new issue says: the issue's number
 * and title, and the address of the page where its status is shown, which
 * ends with the tracking key of an issue that has one. An app calls it in
 * its `onOpened` hook.
 *
 * @server
 */
export function issueReceivedData(issue: Issue): IssueReceivedData {
  return {
    to: issue.submitterEmail,
    submitterUserId: issue.submitterUserId,
    name: issue.submitterName,
    subject: `We received issue #${issue.number}: ${issue.title}`,
    number: issue.number,
    title: issue.title,
    url: trackingUrl(issue),
  };
}

/**
 * What the email to the submitter of an issue whose status changed says:
 * the status the issue had, the status it has now, and the reason when it
 * was closed. An app calls it in its `onStatusChanged` hook with the two
 * values the hook is given.
 *
 * @server
 */
export function issueStatusChangedData(issue: Issue, from: IssueStatus): IssueStatusChangedData {
  return {
    to: issue.submitterEmail,
    submitterUserId: issue.submitterUserId,
    name: issue.submitterName,
    subject: `Issue #${issue.number} is now ${statusName(issue.status).toLowerCase()}: ${issue.title}`,
    number: issue.number,
    title: issue.title,
    url: trackingUrl(issue),
    status: issue.status,
    statusName: statusName(issue.status),
    fromStatusName: statusName(from),
    closeReasonName: issue.closeReason === null ? null : closeReasonName(issue.closeReason),
  };
}
