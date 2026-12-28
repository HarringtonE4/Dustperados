// Dustperados/module/roll-abilities.js
//
// Making a new character:
//   1. The die on the sheet rolls 3d6 for each ability, and fills in the health
//      that comes from them.
//   2. The player can swap the numbers by dragging one card onto another.
//   3. Finish Character ends that, and the cards stay where they are. It needs a
//      name, Male or Female, and Right- or Left-handed first.

import { getHealthChanges, getHealthFromStats, isHealthEmpty, toHealthUpdates } from "./health.js";

/** What is rolled for each ability. Change the dice here. */
const ABILITY_DICE = "3d6";

/** Characters whose abilities are being rolled right now (stops double clicks). */
const rolling = new Set();

/** A new character is one whose abilities are all still 0. */
export function needsAbilities(actor) {
    return Object.values(actor.system.abilities).every(ability => ability.value === 0);
}

/**
 * Rolls every ability, fills in the numbers and shows the dice in chat.
 * Does nothing if any ability already has a number, so it can never wipe
 * out an existing character.
 */
export async function rollAbilities(actor) {
    if (!needsAbilities(actor) || rolling.has(actor.uuid)) return;
    rolling.add(actor.uuid);

    try {
        const updates = { "system.creating": true };
        const rolls = [];
        const rows = [];
        for (const key of Object.keys(actor.system.abilities)) {
            const roll = await new Roll(ABILITY_DICE).evaluate();
            rolls.push(roll);
            updates[`system.abilities.${key}.value`] = roll.total;

            const name = game.i18n.localize(`DUSTPERADOS.Actor.Abilities.${key.charAt(0).toUpperCase()}${key.slice(1)}`);
            const dice = roll.dice[0].results.map(die => die.result).join(" + ");
            rows.push(`<tr><td>${name}</td><td>${dice}</td><td><strong>${roll.total}</strong></td></tr>`);
        }

        const brawn = updates["system.abilities.brawn.value"];
        const resolve = updates["system.abilities.resolve.value"];

        // Health that someone already typed in is left alone
        let healthLine = "";
        if (isHealthEmpty(actor.system.hitLocations)) {
            Object.assign(updates, toHealthUpdates(getHealthChanges(actor, brawn, resolve)));
            const health = getHealthFromStats(brawn, resolve);
            healthLine = `<p>Health with these stats: Head ${health.head}, Body ${health.body}, each arm and leg ${health.leftArm}</p>`;
        }

        await actor.update(updates);
        await ChatMessage.create({
            speaker: ChatMessage.getSpeaker({ actor }),
            rolls,
            content: `
                <div class="dustperados-ability-rolls">
                    <h3>${game.i18n.localize("DUSTPERADOS.Actor.NewAbilities")}</h3>
                    <table>${rows.join("")}</table>
                    ${healthLine}
                </div>
            `
        });
    } finally {
        rolling.delete(actor.uuid);
    }
}

/** Can the cards still be swapped? Only between rolling and Finish Character. */
export function canSwapAbilities(actor) {
    return actor.system.creating === true;
}

/**
 * Swaps the numbers of two abilities, such as "brawn" and "wits".
 * Both change in one update, so the health that comes from them is right.
 */
export async function swapAbilities(actor, first, second) {
    const { [first]: a, [second]: b } = actor.system.abilities;
    if (!canSwapAbilities(actor) || !a || !b || first === second) return;
    await actor.update({
        [`system.abilities.${first}.value`]: b.value,
        [`system.abilities.${second}.value`]: a.value
    });
}

/**
 * Runs just before a new character is made. Everyone used to start out
 * right-handed. Now a new one starts with no choice, so the player has to pick.
 * Copies and compendium characters bring their own choice along.
 */
export function clearHandChoice(actor, data) {
    if (actor.type !== "character" || data.system?.dominantHand !== undefined) return;
    actor.updateSource({ "system.dominantHand": "" });
}

/** True while the character still has the name Foundry made up, such as "Character (2)". */
function hasMadeUpName(actor) {
    const madeUp = ["Actor", "New Actor", "Character", "New Character", game.i18n.localize("TYPES.Actor.character")];
    const name = actor.name.trim().replace(/\s*\(\d+\)$/, "").toLowerCase();
    return name === "" || madeUp.some(word => word.toLowerCase() === name);
}

/** What still has to be chosen before the character can be finished. */
export function getMissingChoices(actor) {
    const missing = [];
    if (hasMadeUpName(actor)) missing.push("pick a name");
    if (!actor.system.sex) missing.push("choose Male or Female");
    if (!actor.system.dominantHand) missing.push("choose Right-handed or Left-handed");
    return missing;
}

/**
 * A character is finished once it has stats and nobody is still making it.
 * Older characters, made before there was a Finish Character button, count too.
 */
export function isFinished(actor) {
    return !canSwapAbilities(actor) && !needsAbilities(actor);
}

/**
 * Lets the GM reopen a finished character, to fix a wrong choice. The cards,
 * Male/Female and handedness can change until Finish Character is clicked again.
 */
export async function unlockCharacter(actor) {
    if (!game.user.isGM || !isFinished(actor)) return;
    const confirmed = await foundry.applications.api.DialogV2.confirm({
        window: { title: "Unlock Character" },
        content: "<p>Unlock this character? The stat cards, Male or Female, and the main hand can be changed until Finish Character is clicked again.</p>",
        rejectClose: false,
        modal: true
    });
    if (confirmed) await actor.update({ "system.creating": true });
}

/** Checks that everything is chosen, asks first, then ends character creation. */
export async function finishCharacter(actor) {
    const missing = getMissingChoices(actor);
    if (missing.length > 0) {
        return ui.notifications.warn(`Before you finish this character: ${missing.join(", ")}.`);
    }

    const confirmed = await foundry.applications.api.DialogV2.confirm({
        window: { title: "Finish Character" },
        content: "<p>Is everything the way you want it? You can't swap the cards, or change Male/Female or the main hand, after this.</p>",
        rejectClose: false,
        modal: true
    });
    if (confirmed) await actor.update({ "system.creating": false });
}
