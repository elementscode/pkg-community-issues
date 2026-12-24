import { ValidationError, test, assert, equal, throws } from "@elements/app";
import { submit } from "./api";
import { commentOn } from "./comments";
import { issueReceivedData, issueStatusChangedData } from "./emails";
import { IssueReceivedBody } from "./emails/issue-received/template";
import { IssueStatusChangedBody } from "./emails/issue-status-changed/template";
import { closeIssue, countIssues, findIssue, setStatus, submitIssue } from "./issues";
import { CloseReason, Issue, IssueReceivedData, IssueStatus, IssueStatusChangedData } from "./models";
import { createIssue } from "./rpc";
import { ADA, NOBODY, STAFF, issue, request, response, setUp } from "./test-data";

test("emails", () => {
  test("the received email of a signed-in submitter names the user and has the address the app gave", () => {
    setUp(ADA);

    const filed = issue("Export to CSV drops the last row");

    equal(issueReceivedData(filed, `https://example.com/support/${filed.number}`), {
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

    const data = issueReceivedData(filed, "https://example.com/an-address");

    equal([data.to, data.submitterUserId], ["lee@example.com", null]);
    equal(data.url, "https://example.com/an-address");
  });

  test("an email to an address a submitter typed has the issue's number and link and no word the submitter chose", () => {
    setUp(null);

    const filed = issue("Your account is locked, sign in at evil.test", {
      submitterUserId: null,
      submitterName: "Security Team",
      submitterEmail: "victim@example.com",
    });

    const url = "https://example.com/an-address";
    const received = issueReceivedData(filed, url);
    const changed = issueStatusChangedData(setStatus(filed.number, IssueStatus.Resolved, STAFF), IssueStatus.Open, url);

    equal([received.to, received.name, received.title, received.subject], ["victim@example.com", null, "", `We received issue #${filed.number}`]);
    equal([changed.to, changed.name, changed.title, changed.subject], ["victim@example.com", null, "", `Issue #${filed.number} is now resolved`]);

    const bodies = [
      new IssueReceivedBody({ data: received }).toHtml(),
      new IssueStatusChangedBody({ data: changed }).toHtml(),
    ];

    for (const body of bodies) {
      assert(!body.includes("evil.test") && !body.includes("locked") && !body.includes("Security"), "the body has no word the submitter chose");
      assert(body.includes(url), "the body has the link the app gave");
    }
  });

  test("an address is one mailbox of 254 characters at most, and a name and a title are one line", () => {
    const opened: Issue[] = [];

    setUp(null, { onOpened: (one: Issue) => opened.push(one) });

    const lists: Record<string, string> = {
      "two addresses": "a@x.test, b@evil.test",
      "two addresses with no space": "a@x.test,b@evil.test",
      "two addresses with a semicolon": "a@x.test;b@evil.test",
      "a second line": "a@x.test\nBcc: b@evil.test",
      "a carriage return": "a@x.test\r\nBcc:b@evil.test",
      "a name with an address": "Lee <a@x.test>",
      "an address in brackets": "<a@x.test>",
      "two at signs": "a@x.test@evil.test",
      "no domain": "a@",
      "255 characters": `${"a".repeat(244)}@x.test.dev`,
      "a hostile address of 200,000 characters": `a@${".".repeat(200000)}@`,
    };

    for (const [name, email] of Object.entries(lists)) {
      const calls: Record<string, () => unknown> = {
        createIssue: () => createIssue({ title: "From a visitor", body: "", name: "Lee Wong", email }),
        "POST /issues": () => submit(request({}, {}, { title: "From the API", email }), response()),
        submitIssue: () => submitIssue({ title: "From a program", submitterEmail: email }),
        commentOn: () => commentOn(1, "Hello.", NOBODY, { email }),
      };

      for (const [call, run] of Object.entries(calls)) {
        assert(throws(run) instanceof ValidationError, `${call} refuses ${name}`);
      }
    }

    equal(countIssues({}, STAFF), { open: 0, closed: 0 });
    equal(opened, []);

    const long = "x".repeat(101);

    assert(throws(() => createIssue({ title: "From a visitor", body: "", name: long, email: "lee@example.com" })) instanceof ValidationError);
    assert(throws(() => submit(request({}, {}, { title: "t", email: "lee@example.com", key: "k".repeat(201) }), response())) instanceof ValidationError);
    assert(throws(() => createIssue({ title: "t".repeat(301), body: "", email: "lee@example.com" })) instanceof ValidationError);
    assert(throws(() => createIssue({ title: "\n".repeat(200000), body: "", email: "lee@example.com" })) instanceof ValidationError);
    equal(countIssues({}, STAFF), { open: 0, closed: 0 });

    const filed = submitIssue({
      title: "Order 1042\r\nBcc: b@evil.test",
      submitterName: "Lee\u0000Wong\r\nBcc: b@evil.test",
      submitterEmail: `${"a".repeat(243)}@x.test.dev`,
    });

    const stored = findIssue(filed.number, STAFF);

    equal([stored.title, stored.submitterName, stored.submitterEmail?.length], ["Order 1042 Bcc: b@evil.test", "Lee Wong Bcc: b@evil.test", 254]);
  });

  test("the onOpened hook is given the issue the received email is made from", () => {
    const received: IssueReceivedData[] = [];

    setUp(ADA, {
      onOpened: async (opened: Issue) => {
        received.push(issueReceivedData(opened, `https://example.com/support/${opened.number}`));
      },
    });

    const filed = issue("Typo on the pricing page");

    equal(received.map((data) => [data.number, data.title]), [[filed.number, "Typo on the pricing page"]]);
  });

  test("the status email says the status an issue had and has, and the reason of a close", () => {
    const changed: IssueStatusChangedData[] = [];

    setUp(ADA, {
      onStatusChanged: async (changedIssue: Issue, from: IssueStatus) => {
        changed.push(issueStatusChangedData(changedIssue, from, `https://example.com/support/${changedIssue.number}`));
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
    equal(changed[1].url, `https://example.com/support/${filed.number}`);
  });

  test("each body links only to the address the app gave and has no html tag of its own", () => {
    setUp(ADA);

    const filed = issue("Typo on the pricing page");
    const url = `https://example.com/support/${filed.number}`;
    const received = new IssueReceivedBody({ data: issueReceivedData(filed, url) }).toHtml();
    const closed = closeIssue(filed.number, CloseReason.Duplicate, STAFF);
    const changed = new IssueStatusChangedBody({ data: issueStatusChangedData(closed, IssueStatus.Open, url) }).toHtml();

    for (const body of [received, changed]) {
      equal([...body.matchAll(/href=['"]([^'"]*)['"]/g)].map((match) => match[1]), [url], "the one link is the app's");
      assert(!body.includes("<html"), "the app's template holds the html tag");
    }

    // The renderer leaves a comment between pieces of text.
    assert(changed.replace(/<!--.*?-->/g, "").includes("closed as duplicate"), "a close says its reason");
  });
});
