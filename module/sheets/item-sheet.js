// Dustperados/module/sheets/item-sheet.js

import { getAttackModes } from "../combat-actions.js";
import { fitsBelt, fitsHolster, getItemSize } from "../carry.js";
import { tidyDamage } from "../damage-text.js";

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
            height: 560
        });
    }

    /** @override */
    getData() {
        const context = super.getData();
        context.size = getItemSize(this.item);
        context.fitsHolster = fitsHolster(this.item);
        context.fitsBelt = fitsBelt(this.item);
        if (this.item.type === "weapon") {
            const modes = getAttackModes(this.item);
            context.isMelee = modes.includes("melee");
            context.isRanged = modes.includes("ranged");
            context.damageText = tidyDamage(this.item.system.damage);
        }
        return context;
    }
}
