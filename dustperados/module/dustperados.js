// Dustperados/module/dustperados.js

import { registerSystemSettings } from "./settings.js";
import { registerChatListeners } from "./chat-damage.js";
import { DustperadosActorSheet } from "./sheets/actor-sheet.js";
import { DustperadosItemSheet } from "./sheets/item-sheet.js";
import DustperadosCharacter from "./data/actor-character.js";
import DustperadosWeapon from "./data/item-weapon.js";
import DustperadosEquipment from "./data/item-equipment.js";

/**
 * Foundry VTT is initialized.
 * This hook is fired once Foundry has finished its initialization process.
 */
Hooks.once("init", async function() {
    console.log("Dustperados | Initializing Dustperados System (Init Hook)");

    registerSystemSettings();

    // Make the "Roll Damage" chat buttons work for everyone
    registerChatListeners();

    Actors.registerSheet("dustperados", DustperadosActorSheet, {
        types: ["character"],
        makeDefault: true,
        label: "DUSTPERADOS.SheetTitleCharacter"
    });

    Items.registerSheet("dustperados", DustperadosItemSheet, {
        types: ["weapon", "equipment"],
        makeDefault: true,
        label: "DUSTPERADOS.SheetTitleItem"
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
    const DUSTPERADOS_STATUS_EFFECTS = [
        {
            id: 'dying',
            name: 'DUSTPERADOS.Condition.Dying',
            img: 'icons/svg/skull.svg'
        },
        {
            id: 'unconscious',
            name: 'DUSTPERADOS.Condition.Unconscious',
            img: 'icons/svg/stoned.svg'
        },
        {
            id: 'leftCover',
            name: 'DUSTPERADOS.Condition.LeftCover',
            img: 'icons/svg/mage-shield.svg'
        },
        {
            id: 'rightCover',
            name: 'DUSTPERADOS.Condition.RightCover',
            img: 'icons/svg/mage-shield.svg'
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
    CONFIG.statusEffects = DUSTPERADOS_STATUS_EFFECTS;

    // Set initiative formula: d20 + Quickness
    CONFIG.Combat.initiative = {
        formula: "1d20 + @abilities.quickness.value",
        decimals: 2
    };

    // Load any Handlebars partial templates if needed
    const templatePaths = [];
    await foundry.applications.handlebars.loadTemplates(templatePaths);
});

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
        const sheet = actor.sheet;
        if (sheet && sheet._updateLuckJinxIcon) {
            sheet._updateLuckJinxIcon(actor.system.condition.luckjinx);
        }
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