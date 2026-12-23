import { NotFoundError, ValidationError, test, assert, equal, throws } from "@elements/app";
import { findIssue, listEvents, setLabels } from "./issues";
import { deleteLabel, listLabels, saveLabel } from "./labels";
import { LabelColor } from "./models";
import { NO_ID, STAFF, issue, setUp } from "./test-data";

test("labels", () => {
  test("saveLabel adds a label and changes one, and listLabels counts the issues of each", () => {
    setUp();

    const bug = saveLabel({ name: " bug ", color: LabelColor.Danger, description: " Something is broken " });

    equal([bug.name, bug.color, bug.description], ["bug", LabelColor.Danger, "Something is broken"]);
    equal(saveLabel({ name: "question" }).color, LabelColor.Neutral);

    const renamed = saveLabel({ id: bug.id, name: "Bug", color: LabelColor.Warning, description: "" });

    equal([renamed.id, renamed.name, renamed.color, renamed.description], [bug.id, "Bug", LabelColor.Warning, null]);

    setLabels(issue().number, [bug.id], STAFF);
    setLabels(issue("Second").number, [bug.id], STAFF);

    equal(listLabels().map((label) => [label.name, label.issueCount]), [["Bug", 2], ["question", 0]]);
  });

  test("saveLabel refuses no name, a long name, a color outside the enum and a name already taken", () => {
    setUp();

    const bug = saveLabel({ name: "bug" });
    const other = saveLabel({ name: "billing" });

    assert(throws(() => saveLabel({ name: "  " })) instanceof ValidationError);
    assert(throws(() => saveLabel({ name: "x".repeat(51) })) instanceof ValidationError);
    assert(throws(() => saveLabel({ name: "pink", color: "pink" as LabelColor })) instanceof ValidationError);
    assert(throws(() => saveLabel({ name: "BUG" })) instanceof ValidationError);
    assert(throws(() => saveLabel({ id: other.id, name: "Bug" })) instanceof ValidationError);
    assert(throws(() => saveLabel({ id: NO_ID, name: "new" })) instanceof NotFoundError);
    assert(throws(() => saveLabel({ id: "abc", name: "newer" })) instanceof NotFoundError);
    equal(saveLabel({ id: bug.id, name: "BUG" }).name, "BUG");
    equal(listLabels().length, 2);
  });

  test("deleteLabel takes the label off every issue and deletes its events", () => {
    setUp();

    const bug = saveLabel({ name: "bug" });
    const keep = saveLabel({ name: "billing" });
    const filed = issue();

    setLabels(filed.number, [bug.id, keep.id], STAFF);
    deleteLabel(bug.id);

    equal(listLabels().map((label) => label.name), ["billing"]);
    equal(findIssue(filed.number, STAFF).labels.map((label) => label.name), ["billing"]);
    equal(listEvents(filed.number, STAFF).map((event) => event.labelName), ["billing"]);
    assert(throws(() => deleteLabel("abc")) instanceof NotFoundError);
  });
});
