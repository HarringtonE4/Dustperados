// Dustperados/module/roll-abilities.js
//
// The die on a new character's sheet: rolls 3d6 for each ability, and fills in
// the health that comes from them.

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
        const updates = {};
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
            healthLine = `<p>Health: Head ${health.head}, Body ${health.body}, each arm and leg ${health.leftArm}</p>`;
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
