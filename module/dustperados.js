// Dustperados/module/dustperados.js

import { registerSystemSettings } from "./settings.js";
import { registerChatListeners } from "./chat-damage.js";
import { registerDamageQuery } from "./apply-damage.js";
import { getSlotKeys } from "./combat-actions.js";
import { updateHealthWithStats } from "./health.js";
import { clearHandChoice } from "./roll-abilities.js";
import { updateLuckJinxIcon } from "./luck-jinx.js";
import { DustperadosActorSheet } from "./sheets/actor-sheet.js";
import { DustperadosItemSheet } from "./sheets/item-sheet.js";
import DustperadosCharacter from "./data/actor-character.js";
import DustperadosWeapon from "./data/item-weapon.js";
import DustperadosEquipment from "./data/item-equipment.js";

/**
 * Foundry VTT is initialized.
 * This hook is fired once Foundry has finished its initialization process.
 */
Hooks.once("init", function() {
    console.log("Dustperados | Initializing Dustperados System (Init Hook)");

    registerSystemSettings();

    // Make the "Roll Damage" chat buttons work for everyone
    registerChatListeners();

    // Let players apply damage to characters that belong to the GM
    registerDamageQuery();

    foundry.documents.collections.Actors.registerSheet("dustperados", DustperadosActorSheet, {
        types: ["character"],
        makeDefault: true,
        label: "DUSTPERADOS.SheetTitleCharacter"
    });

    foundry.documents.collections.Items.registerSheet("dustperados", DustperadosItemSheet, {
        types: ["weapon", "equipment"],
        makeDefault: true,
        label: "DUSTPERADOS.SheetTitleItem"
    });

    // Small layouts the character sheet uses many times
    foundry.applications.handlebars.loadTemplates({
        "dustperados.carryItem": "systems/dustperados/templates/carry-item.html",
        "dustperados.carryGrid": "systems/dustperados/templates/carry-grid.html"
    });

    CONFIG.Actor.dataModels = {
        character: DustperadosCharacter
    };

    // Register Item Data Models
    CONFIG.Item.dataModels = {
        weapon: DustperadosWeapon,
        equipment: DustperadosEquipment
    };

    // Define Custom Status Effects
    // (Foundry's combat list needs one called "dead" for its Defeated button.)
    const DUSTPERADOS_STATUS_EFFECTS = [
        {
            id: 'dead',
            name: 'DUSTPERADOS.Condition.Dead',
            img: 'icons/svg/skull.svg'
        },
        {
            id: 'dying',
            name: 'DUSTPERADOS.Condition.Dying',
            img: 'icons/svg/blood.svg'
        },
        {
            id: 'unconscious',
            name: 'DUSTPERADOS.Condition.Unconscious',
            img: 'icons/svg/stoned.svg'
        },
        {
            id: 'leftCover',
            name: 'DUSTPERADOS.Condition.LeftCover',
            img: 'systems/dustperados/icons/left-cover.svg'
        },
        {
            id: 'rightCover',
            name: 'DUSTPERADOS.Condition.RightCover',
            img: 'systems/dustperados/icons/right-cover.svg'
        },
        {
            id: 'lowCover',
            name: 'DUSTPERADOS.Condition.LowCover',
            img: 'icons/svg/barrel.svg'
        },
        {
            id: 'fullCover',
            name: 'DUSTPERADOS.Condition.FullCover',
            img: 'icons/svg/shield.svg'
        },
        {
            id: 'kneeling',
            name: 'DUSTPERADOS.Condition.Kneeling',
            img: 'icons/svg/statue.svg'
        },
        {
            id: 'prone',
            name: 'DUSTPERADOS.Condition.Prone',
            img: 'icons/svg/falling.svg'
        },
        {
            id: 'riding',
            name: 'DUSTPERADOS.Condition.Riding',
            img: 'icons/svg/angel.svg'
        },
        {
            id: 'luck',
            name: 'DUSTPERADOS.Condition.Luck',
            img: 'icons/svg/up.svg'
        },
        {
            id: 'jinx',
            name: 'DUSTPERADOS.Condition.Jinx',
            img: 'icons/svg/down.svg'
        },
    ];

    // Overwrite the default status effects with our custom list
    // "showIcon: 2" means "always show the icon". Foundry 14 otherwise hides
    // the icon of any effect that has no time limit.
    CONFIG.statusEffects = DUSTPERADOS_STATUS_EFFECTS.map(effect => ({ ...effect, showIcon: 2 }));

    // Set initiative formula: d20 + Quicks (less any extra holsters and bandoleers)
    CONFIG.Combat.initiative = {
        formula: "1d20 + @quicks",
        decimals: 2
    };
});

/**
 * Always show Dying as one large icon over the whole token, however it was added.
 */
Hooks.on("preCreateActiveEffect", effect => {
    if (effect.statuses.has("dying")) effect.updateSource({ "flags.core.overlay": true });
});

/** A new character starts with no main hand chosen, so the player has to pick. */
Hooks.on("preCreateActor", clearHandChoice);

/** When Brawn or Resolve changes, the health that comes from it changes too. */
Hooks.on("preUpdateActor", updateHealthWithStats);

/**
 * When an actor's Luck/Jinx value changes, update the Luck/Jinx icon.
 *
 * Every connected player's computer hears about every change. Without the
 * "userId" check below, each computer would try to add the icon at once and
 * you'd get duplicates. Now only the person who made the change does the work.
 */
Hooks.on("updateActor", (actor, updateData, options, userId) => {
    if (userId !== game.user.id) return;

    if (updateData.system?.condition?.luckjinx !== undefined) {
        updateLuckJinxIcon(actor);
    }
});

/**
 * When a weapon is deleted, empty any hand slot that was holding it.
 * This prevents a "ghost" weapon (a slot pointing at something that no
 * longer exists).
 */
Hooks.on("deleteItem", (item, options, userId) => {
    if (userId !== game.user.id) return;

    const actor = item.parent;
    if (!actor || actor.type !== "character") return;

    const equipped = actor.system.equipped;
    const updates = {};
    if (equipped.leftHand === item.id)  updates["system.equipped.leftHand"] = "";
    if (equipped.rightHand === item.id) updates["system.equipped.rightHand"] = "";

    if (Object.keys(updates).length > 0) actor.update(updates);
});

/**
 * When a held weapon is changed between one-handed and two-handed, fix the
 * hand slots to match. A two-handed weapon fills both hands. A weapon that
 * became one-handed stays in the main hand only.
 */
Hooks.on("updateItem", (item, changes, options, userId) => {
    if (userId !== game.user.id) return;
    if (changes.system?.hands === undefined) return;

    const actor = item.parent;
    if (!actor || actor.type !== "character") return;

    const { leftHand, rightHand } = actor.system.equipped;
    if (leftHand !== item.id && rightHand !== item.id) return;

    if (item.system.hands === "two") {
        actor.update({ "system.equipped.leftHand": item.id, "system.equipped.rightHand": item.id });
    } else if (leftHand === rightHand) {
        actor.update({ [`system.equipped.${getSlotKeys(actor).off}`]: "" });
    }
});
