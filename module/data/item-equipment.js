// Dustperados/module/data/item-equipment.js

export default class DustperadosEquipment extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    const fields = foundry.data.fields;
    return {
      description: new fields.HTMLField({required: false, blank: true}),
      value: new fields.NumberField({required: true, nullable: false, initial: 0, integer: true, min: 0}),
      weight: new fields.NumberField({required: true, nullable: false, initial: 0, min: 0}),
      quantity: new fields.NumberField({required: true, nullable: false, initial: 1, integer: true, min: 0})
    };
  }
}