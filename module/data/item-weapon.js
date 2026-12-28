// Dustperados/module/data/item-weapon.js

export default class DustperadosWeapon extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    const fields = foundry.data.fields;
    return {
      description: new fields.HTMLField({required: false, blank: true}),
      value: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true, min: 0}),
      damage: new fields.StringField({required: true, initial: "1d6", blank: false}),
      range: new fields.StringField({required: true, initial: "30", blank: false}),
      hands: new fields.StringField({required: true, initial: "one", choices: ["one", "two"]}),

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

  /**
   * A weapon can never hold more shots than its maximum.
   * A maximum of 0 means "doesn't use ammo", so the loaded number is left alone.
   * That way it isn't lost when someone fills in Shots Loaded before Max Shots.
   */
  prepareDerivedData() {
    if (this.ammo.max > 0) this.ammo.value = Math.min(this.ammo.value, this.ammo.max);
  }
}