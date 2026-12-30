// Dustperados/module/data/carry-fields.js

/**
 * How an item is carried. Weapons and equipment both have these.
 * See carry.js for the rules.
 */
export function carryFields() {
  const fields = foundry.data.fields;
  const squares = () => new fields.NumberField({required: true, nullable: true, initial: null, integer: true, min: 1, max: 10});
  return {
    // Squares across and down. Empty (null) = use the ready-made size.
    size: new fields.SchemaField({ width: squares(), height: squares() }),
    // Empty (null) = nobody has chosen, so the name decides.
    fits: new fields.SchemaField({
      holster: new fields.BooleanField({required: true, nullable: true, initial: null}),
      belt: new fields.BooleanField({required: true, nullable: true, initial: null})
    }),
    // Where it was last put. An empty place = nowhere yet, so it gets packed automatically.
    carry: new fields.SchemaField({
      place: new fields.StringField({required: true, blank: true, initial: ""}),
      x: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true, min: 0}),
      y: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true, min: 0}),
      turned: new fields.BooleanField({initial: false})
    })
  };
}
