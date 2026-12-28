// Dustperados/module/data/actor-character.js

export default class DustperadosCharacter extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    const fields = foundry.data.fields;
    return {
      description: new fields.HTMLField({required: false, blank: true}),
      abilities: new fields.SchemaField({
        brawn: new fields.SchemaField({
          value: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true})
        }),
        quickness: new fields.SchemaField({
          value: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true})
        }),
        resolve: new fields.SchemaField({
          value: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true})
        }),
        charm: new fields.SchemaField({
          value: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true})
        }),
        wits: new fields.SchemaField({
          value: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true})
        })
      }),
      hitLocations: new fields.SchemaField({
        head: new fields.SchemaField({
          value: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true}),
          max: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true})
        }),
        body: new fields.SchemaField({
          value: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true}),
          max: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true})
        }),
        leftArm: new fields.SchemaField({
          value: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true}),
          max: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true})
        }),
        rightArm: new fields.SchemaField({
          value: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true}),
          max: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true})
        }),
        leftLeg: new fields.SchemaField({
          value: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true}),
          max: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true})
        }),
        rightLeg: new fields.SchemaField({
          value: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true}),
          max: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true})
        })
      }),
      damageStatus: new fields.SchemaField({
        graze: new fields.SchemaField({
          value: new fields.NumberField({required: true, nullable: false, initial: 7, integer: true})
        }),
        hit: new fields.SchemaField({
          value: new fields.NumberField({required: true, nullable: false, initial: 14, integer: true})
        }),
        crit: new fields.SchemaField({
          value: new fields.NumberField({required: true, nullable: false, initial: 20, integer: true})
        })
      }),
      condition: new fields.SchemaField({
        luckjinx: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true, min: -5, max: 5})
      }),
      equipped: new fields.SchemaField({
        leftHand:  new fields.StringField({required: false, initial: "", blank: true}),
        rightHand: new fields.StringField({required: false, initial: "", blank: true})
      }),
      // True from rolling the stats until Finish Character is clicked. While it
      // is true, the stat cards can be swapped. Older characters count as finished.
      creating: new fields.BooleanField({initial: false}),
      // Which hand is the player's "main" hand
      // (empty = not chosen yet, which only a brand new character has. It counts as right.)
      dominantHand: new fields.StringField({required: true, blank: true, initial: "right", choices: ["", "right", "left"]}),
      // Male or female (empty = not chosen). It changes nothing in the rules.
      sex: new fields.StringField({required: true, blank: true, initial: "", choices: ["", "male", "female"]})
    };
  }

  /**
   * Numbers worked out from other numbers (never typed in by hand).
   * Movement = half of Quicks, rounded up.
   */
  prepareDerivedData() {
    this.movement = Math.max(0, Math.ceil(this.abilities.quickness.value / 2));
  }
}
