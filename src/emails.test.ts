import { test, assert, equal } from "@elements/app";
import { issueReceivedData, issueStatusChangedData } from "./emails";
import { IssueReceivedBody } from "./emails/issue-received/template";
import { IssueStatusChangedBody } from "./emails/issue-status-changed/template";
import { closeIssue, setStatus } from "./issues";
import { CloseReason, Issue, IssueReceivedData, IssueStatus, IssueStatusChangedData } from "./models";
import { ADA, STAFF, issue, setUp } from "./test-data";

test("emails", () => {
  test("the received email of a signed-in submitter names the user and has the tracking address", () => {
    setUp(ADA, {}, { siteUrl: "https://example.com/" });

    const filed = issue("Export to CSV drops the last row");

    equal(issueReceivedData(filed), {
      to: null,
      submitterUserId: ADA,
      name: null,
      subject: `We received issue #${filed.number}: Export to CSV drops the last row`,
      number: filed.number,
      title: "Export to CSV drops the last row",
      url: `https://example.com/support/${filed.number}`,
    });
  });

  test("the received email of a submitter with no account goes to the address they gave", () => {
    setUp(null);

    const filed = issue("Order 1042 arrived damaged", {
      submitterUserId: null,
      submitterName: "Lee Wong",
      submitterEmail: "Lee@Example.com",
    });

    const data = issueReceivedData(filed);

    equal([data.to, data.submitterUserId, data.name], ["lee@example.com", null, "Lee Wong"]);
    equal(data.url, `/support/${filed.number}`);
  });

  test("the onOpened hook is given the issue the received email is made from", () => {
    const received: IssueReceivedData[] = [];

    setUp(ADA, {
      onOpened: async (opened: Issue) => {
        received.push(issueReceivedData(opened));
      },
    });

    const filed = issue("Typo on the pricing page");

    equal(received.map((data) => [data.number, data.title]), [[filed.number, "Typo on the pricing page"]]);
  });

  test("the status email says the status an issue had and has, and the reason of a close", () => {
    const changed: IssueStatusChangedData[] = [];

    setUp(ADA, {
      onStatusChanged: async (changedIssue: Issue, from: IssueStatus) => {
        changed.push(issueStatusChangedData(changedIssue, from));
      },
    });

    const filed = issue("Typo on the pricing page");

    setStatus(filed.number, IssueStatus.WaitingOnCustomer, STAFF);
    closeIssue(filed.number, CloseReason.NotPlanned, STAFF);

    equal(changed.map((data) => [data.status, data.fromStatusName, data.statusName, data.closeReasonName]), [
      [IssueStatus.WaitingOnCustomer, "Open", "Waiting on customer", null],
      [IssueStatus.Closed, "Waiting on customer", "Closed", "Not planned"],
    ]);

    equal(changed[1].subject, `Issue #${filed.number} is now closed: Typo on the pricing page`);
    equal([changed[1].to, changed[1].submitterUserId], [null, ADA]);
    equal(changed[1].url, `/support/${filed.number}`);
  });

  test("each body has the link to the issue's page and no html tag of its own", () => {
    setUp(ADA, {}, { siteUrl: "https://example.com" });

    const filed = issue("Typo on the pricing page");
    const url = `https://example.com/support/${filed.number}`;
    const received = new IssueReceivedBody({ data: issueReceivedData(filed) }).toHtml();
    const closed = closeIssue(filed.number, CloseReason.Duplicate, STAFF);
    const changed = new IssueStatusChangedBody({ data: issueStatusChangedData(closed, IssueStatus.Open) }).toHtml();

    for (const body of [received, changed]) {
      assert(body.includes(`href="${url}"`) || body.includes(`href='${url}'`), "the body links to the issue");
      assert(!body.includes("<html"), "the app's template holds the html tag");
    }

    // The renderer leaves a comment between pieces of text.
    assert(changed.replace(/<!--.*?-->/g, "").includes("closed as duplicate"), "a close says its reason");
  });
});
