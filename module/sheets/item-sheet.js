// Dustperados/module/sheets/item-sheet.js

/**
 * The window that opens when you edit a weapon or a piece of equipment.
 * Its layout is in templates/item-sheet.html.
 */
export class DustperadosItemSheet extends foundry.appv1.sheets.ItemSheet {

    /** @override */
    static get defaultOptions() {
        return foundry.utils.mergeObject(super.defaultOptions, {
            classes: ["dustperados", "sheet", "item"],
            template: "systems/dustperados/templates/item-sheet.html",
            width: 520,
            height: 480
        });
    }
}
