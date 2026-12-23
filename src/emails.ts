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
   that reports the event, and passes the result to its own email template.
   The app gives each function the full address of the issue's page, which
   it builds from getAppUrl(), its own route and trackingQuery(issue). */

/**
 * What the email to the submitter of a new issue says: the issue's number
 * and title, and `url`, the full address of the page where its status is
 * shown. An app calls it in its `onOpened` hook.
 *
 * @server
 */
export function issueReceivedData(issue: Issue, url: string): IssueReceivedData {
  return {
    to: issue.submitterEmail,
    submitterUserId: issue.submitterUserId,
    name: issue.submitterName,
    subject: `We received issue #${issue.number}: ${issue.title}`,
    number: issue.number,
    title: issue.title,
    url,
  };
}

/**
 * What the email to the submitter of an issue whose status changed says:
 * the status the issue had, the status it has now, the reason when it was
 * closed, and `url`, the full address of the issue's page. An app calls it
 * in its `onStatusChanged` hook with the two values the hook is given.
 *
 * @server
 */
export function issueStatusChangedData(issue: Issue, from: IssueStatus, url: string): IssueStatusChangedData {
  return {
    to: issue.submitterEmail,
    submitterUserId: issue.submitterUserId,
    name: issue.submitterName,
    subject: `Issue #${issue.number} is now ${statusName(issue.status).toLowerCase()}: ${issue.title}`,
    number: issue.number,
    title: issue.title,
    url,
    status: issue.status,
    statusName: statusName(issue.status),
    fromStatusName: statusName(from),
    closeReasonName: issue.closeReason === null ? null : closeReasonName(issue.closeReason),
  };
}
