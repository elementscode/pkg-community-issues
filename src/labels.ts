import { NotFoundError, ValidationError, db } from "@elements/app";
import { isId, typed } from "./checks";
import { LABEL_COLORS, Label, LabelColor, LabelWithCount, NewLabel } from "./models";

/**
 * Every label in name order, each with the number of issues that have it.
 *
 * @server
 */
export function listLabels(): LabelWithCount[] {
  return db.query<LabelWithCount>`
    select
      l.id,
      l.createdAt,
      l.updatedAt,
      l.name,
      l.color,
      l.description,
      (
        select count(*)
        from communityIssues.issueLabels il
        where il.labelId = l.id
      )::int as issueCount
    from communityIssues.labels l
    order by lower(l.name)
  `.all();
}

/**
 * Adds a label, or with an id changes it. Two labels cannot have the same
 * name, whatever its capitals.
 *
 * @server
 */
export function saveLabel(input: NewLabel): Label {
  const name = (input.name ?? "").trim();
  const color = input.color ?? LabelColor.Neutral;
  const description = typed(input.description);

  if (name === "") {
    throw new ValidationError("A label needs a name.");
  }

  if (name.length > 50) {
    throw new ValidationError("A label's name is 50 characters at most.");
  }

  if (!LABEL_COLORS.includes(color)) {
    throw new ValidationError("That is not a color of a label.");
  }

  return db.tx(() => {
    const taken = db.query<{ id: string }>`
      select l.id
      from communityIssues.labels l
      where lower(l.name) = lower(${name})
    `.first();

    if (taken && taken.id !== input.id) {
      throw new ValidationError(`There is already a label named ${name}.`);
    }

    if (input.id === undefined) {
      return db.query<Label>`
        insert into communityIssues.labels (
          name,
          color,
          description
        ) values (
          ${name},
          ${color}::communityIssues.labelColor,
          ${description}
        )
        returning
          id,
          createdAt,
          updatedAt,
          name,
          color,
          description
      `.firstOrThrow();
    }

    if (!isId(input.id)) {
      throw new NotFoundError("No label has that id.");
    }

    return db.query<Label>`
      update communityIssues.labels
      set
        name = ${name},
        color = ${color}::communityIssues.labelColor,
        description = ${description}
      where id = ${input.id}
      returning
        id,
        createdAt,
        updatedAt,
        name,
        color,
        description
    `.firstOrThrow("No label has that id.");
  });
}

/**
 * Deletes a label. Every issue loses it, and the events that recorded it
 * being added and removed are deleted with it.
 *
 * @server
 */
export function deleteLabel(labelId: string): void {
  if (!isId(labelId)) {
    throw new NotFoundError("No label has that id.");
  }

  db.query`
    delete from communityIssues.labels
    where id = ${labelId}
  `;
}
