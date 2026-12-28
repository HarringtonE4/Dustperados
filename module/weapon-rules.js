// Dustperados/module/weapon-rules.js
//
// The special rules a weapon can have (the "Special Rules" part of the weapon
// window). prepareShot runs before every ranged attack. It asks any questions
// it needs to, and says whether the attack can go ahead.

import { countDamageDice } from "./damage-text.js";

/**
 * When the attacker has targeted more than one token, ask which one
 * this shot is aimed at. Returns the chosen token, or null if cancelled.
 */
export async function chooseTarget(targets) {
    return ask("Choose Target", "Which target is this shot aimed at?",
        targets.map(target => ({ label: target.name, value: target })));
}

/** Shows a question with buttons. Returns the chosen value, or null if closed. */
async function ask(title, question, choices) {
    return foundry.applications.api.DialogV2.wait({
        window: { title },
        content: `<p>${question}</p>`,
        buttons: choices.map(({ label, value }, index) => ({
            action: `choice${index}`,
            label,
            callback: () => value
        })),
        rejectClose: false
    });
}

/**
 * How far the attacker is from the target, using the tokens on the map.
 * Returns null if either of them isn't on the map being viewed.
 */
function measureDistance(actor, target) {
    const tokens = actor.getActiveTokens();
    const attacker = tokens.find(token => token.controlled) ?? tokens[0];
    if (!attacker || !target) return null;
    return canvas.grid.measurePath([attacker.center, target.center]).distance;
}

/** 0 = within the weapon's range, 1 = up to twice as far, 2 = up to three times, and so on. */
function countRangeBands(distance, bandSize) {
    // Rounded first, so a distance like 10.0001 still counts as 10
    return Math.max(0, Math.ceil(Math.round(distance * 100) / 100 / bandSize) - 1);
}

/**
 * Works out a weapon's special rules before a ranged or thrown attack.
 *
 * @returns {Promise<object|null>} null if the attack is refused or cancelled, otherwise:
 *   jinxNotes   reasons for extra jinx, one jinx each
 *   rangeBands  how many damage dice are lost to distance (shotgun)
 *   targetUuid  the target, if one was needed
 */
export async function prepareShot(actor, item, mode) {
    const shot = { jinxNotes: [], rangeBands: 0, targetUuid: "" };
    if (!item || mode !== "ranged") return shot;

    const { thrownJinx, meleeTarget, maxRange, spread, melee } = item.system;

    // Thrown weapons: a ranged attack with something that is also a melee weapon
    if (thrownJinx && melee) shot.jinxNotes.push("Thrown");

    // Only the rules below care about who is being attacked
    if (meleeTarget === "none" && !maxRange && !spread) return shot;

    const targets = Array.from(game.user.targets);
    let target = targets[0] ?? null;
    if (targets.length > 1) {
        target = await chooseTarget(targets);
        if (!target) return null;
    }
    shot.targetUuid = target?.document.uuid ?? "";
    const distance = measureDistance(actor, target);

    // --- Too far away? (Whip, Lasso) ---
    if (maxRange) {
        const inReach = distance !== null
            ? distance <= maxRange
            : await ask(item.name, "How far away is the target?", [
                { label: `Up to ${maxRange}`, value: true },
                { label: `More than ${maxRange}`, value: false }
            ]);
        if (inReach === null || inReach === undefined) return null;
        if (!inReach) {
            ui.notifications.warn(`${item.name} can't reach that far. Its longest range is ${maxRange}.`);
            return null;
        }
    }

    // --- Damage drops with distance (Shotgun) ---
    if (spread) {
        const bandSize = parseInt(item.system.range) || 10;
        const dice = countDamageDice(item.system.damage);
        const bands = distance !== null
            ? countRangeBands(distance, bandSize)
            : await ask(item.name, "How far away is the target?", Array.from({ length: dice }, (_, band) => ({
                label: band === 0 ? `Up to ${bandSize}` : `${band * bandSize + 1} to ${(band + 1) * bandSize}`,
                value: band
            })));
        if (bands === null || bands === undefined) return null;
        if (bands >= dice) {
            ui.notifications.warn(`${item.name} can't do any damage from that far away.`);
            return null;
        }
        shot.rangeBands = bands;
    }

    // --- Target in melee? (Rifle, Bow, Whip, Lasso) ---
    if (meleeTarget !== "none") {
        const inMelee = await ask(item.name, "Is the target in melee?", [
            { label: "No", value: false },
            { label: "Yes", value: true }
        ]);
        if (inMelee === null || inMelee === undefined) return null;
        if (inMelee && meleeTarget === "refuse") {
            ui.notifications.warn(`${item.name} can't be used against a target in melee.`);
            return null;
        }
        if (inMelee) shot.jinxNotes.push("Target in melee");
    }

    return shot;
}
