// Dustperados/module/data/item-weapon.js

import { carryFields } from "./carry-fields.js";

export default class DustperadosWeapon extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    const fields = foundry.data.fields;
    return {
      ...carryFields(),
      description: new fields.HTMLField({required: false, blank: true}),

      // A short reminder of special rules, shown on the chat card of every attack
      notes: new fields.StringField({required: true, initial: "", blank: true}),

      // --- Special rules the game applies by itself (see weapon-rules.js) ---
      // +1 jinx when a melee weapon is thrown
      thrownJinx: new fields.BooleanField({required: true, initial: false}),
      // What happens if the target is within 1 yard: nothing, +1 jinx, or no attack
      meleeTarget: new fields.StringField({required: true, initial: "none", choices: ["none", "jinx", "refuse"]}),
      // The attack is refused beyond this distance in yards (0 = no limit)
      maxRange: new fields.NumberField({required: true, nullable: false, initial: 0, min: 0}),
      // Shotgun: loses a damage die per range band, and splits damage between limb and body
      spread: new fields.BooleanField({required: true, initial: false}),

      // True after a melee weapon is thrown, until someone picks it up again
      thrown: new fields.BooleanField({required: true, initial: false}),

      // Damage when a gun's stock is used as a club, such as "1d4". Empty = it can't be.
      stockDamage: new fields.StringField({required: true, initial: "", blank: true}),

      // Price in dollars. Cents are allowed (0.5 = 50 cents).
      value: new fields.NumberField({required: true, nullable: false, initial: 0, min: 0}),

      // Leave damage empty for a weapon that does none, such as a lasso
      damage: new fields.StringField({required: true, initial: "1d6", blank: true}),
      // In yards
      range: new fields.StringField({required: true, initial: "30", blank: false}),
      hands: new fields.StringField({required: true, initial: "one", choices: ["one", "two"]}),

      // How the weapon is used. A knife or axe can be both (stab it or throw it).
      // Empty (null) means nobody has chosen yet: see getAttackModes in combat-actions.js.
      melee: new fields.BooleanField({required: true, nullable: true, initial: null}),
      ranged: new fields.BooleanField({required: true, nullable: true, initial: null}),

      // Ammo: "value" = shots loaded right now, "max" = how many it holds.
      // A max of 0 means the weapon doesn't use ammo (melee weapons).
      ammo: new fields.SchemaField({
        value: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true, min: 0}),
        max: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true, min: 0})
      }),

      // How many shots one Reload action puts back into the weapon.
      // (Feats or weapon types can change this later.)
      reload: new fields.NumberField({required: true, nullable: false, initial: 6, integer: true, min: 1})
    };
  }

  /** Brand new weapons start out as ranged. */
  async _preCreate(data, options, user) {
    const allowed = await super._preCreate(data, options, user);
    if (allowed === false) return false;
    // A copy given to someone else starts out in their hands
    if (this.thrown) this.parent.updateSource({ "system.thrown": false });
    if (data.system?.melee === undefined && data.system?.ranged === undefined) {
      this.parent.updateSource({ "system.melee": false, "system.ranged": true });
    }
  }

  /**
   * A weapon can never hold more shots than its maximum.
   * A maximum of 0 means "doesn't use ammo", so the loaded number is left alone.
   * That way it isn't lost when someone fills in Shots Loaded before Max Shots.
   */
  prepareDerivedData() {
    if (this.ammo.max > 0) this.ammo.value = Math.min(this.ammo.value, this.ammo.max);
  }
}
