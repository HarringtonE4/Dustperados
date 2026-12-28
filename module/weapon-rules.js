// Dustperados/module/weapon-rules.js
//
// The rules about distance, and the special rules a weapon can have (the
// "Special Rules" part of the weapon window). prepareShot runs before every
// ranged attack. It asks any questions it needs to, and says whether the attack
// can go ahead.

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
 * A target this close on the map counts as being in melee.
 * All distances are in yards, and one square on the map is 1 yard.
 */
const MELEE_DISTANCE = 1;

/**
 * The middle of every grid square a token covers. Big tokens cover several,
 * so that someone standing right beside a large creature counts as next to it.
 */
function getTokenSpots(token) {
    const { x, y, width, height } = token.document;
    if (!(width > 1 || height > 1)) return [token.center];

    const size = canvas.grid.size;
    const spots = [];
    for (let column = 0; column < width; column++) {
        for (let row = 0; row < height; row++) {
            spots.push({ x: x + (column + 0.5) * size, y: y + (row + 0.5) * size });
        }
    }
    return spots;
}

/**
 * How far the attacker is from the target in yards, using the tokens on the map.
 * Returns null if either of them isn't on the map being viewed.
 */
function measureDistance(actor, target) {
    const tokens = actor.getActiveTokens();
    const attacker = tokens.find(token => token.controlled) ?? tokens[0];
    if (!attacker || !target) return null;

    const distances = getTokenSpots(attacker).flatMap(from =>
        getTokenSpots(target).map(to => canvas.grid.measurePath([from, to]).distance));

    // A map still set up in feet: count its squares instead, 1 yard each
    const isInFeet = /^\s*(ft|feet|foot|')/i.test(canvas.grid.units ?? "");
    const yardsPerUnit = isInFeet ? 1 / canvas.grid.distance : 1;

    return Math.round(Math.min(...distances) * yardsPerUnit); // to the closest yard
}

/** 0 = within the weapon's range, 1 = up to twice as far, 2 = up to three times, and so on. */
function countRangeBands(distance, bandSize) {
    return Math.max(0, Math.ceil(distance / bandSize) - 1);
}

/**
 * Works out the distance and a weapon's special rules before a ranged or thrown
 * attack. A ranged attack gets 1 jinx for each range band past the weapon's range,
 * so a range of 10 means +1 jinx from 11 to 20 yards, +2 from 21 to 30. A shotgun
 * loses a damage die for each band instead.
 *
 * @returns {Promise<object|null>} null if the attack is refused or cancelled, otherwise:
 *   jinxNotes   the extra jinx: a list of { reason, amount }
 *   rangeBands  how many damage dice are lost to distance (shotgun)
 *   targetUuid  the target, if one was needed
 */
export async function prepareShot(actor, item, mode) {
    const shot = { jinxNotes: [], rangeBands: 0, targetUuid: "" };
    if (!item || mode !== "ranged") return shot;

    const { thrownJinx, meleeTarget, maxRange, spread, melee } = item.system;

    // Thrown weapons: a ranged attack with something that is also a melee weapon
    if (thrownJinx && melee) shot.jinxNotes.push({ reason: "Thrown", amount: 1 });

    const targets = Array.from(game.user.targets);
    let target = targets[0] ?? null;
    if (targets.length > 1) {
        target = await chooseTarget(targets);
        if (!target) return null;
    }
    shot.targetUuid = target?.document.uuid ?? "";
    const distance = measureDistance(actor, target);

    // --- Too far away? (Whip, Lasso) ---
    // With no target on the map there is nothing to measure, so roll normally
    if (maxRange && distance !== null && distance > maxRange) {
        ui.notifications.warn(`${item.name} can't reach that far. Its longest range is ${maxRange} yards.`);
        return null;
    }

    // --- Target in melee? (Rifle, Bow, Whip, Lasso) ---
    // Assume not, unless the map shows the target is close
    if (meleeTarget !== "none" && distance !== null && distance <= MELEE_DISTANCE) {
        if (meleeTarget === "refuse") {
            ui.notifications.warn(`${item.name} can't be used against a target in melee (within ${MELEE_DISTANCE} yard).`);
            return null;
        }
        shot.jinxNotes.push({ reason: "Target in melee", amount: 1 });
        ui.notifications.info(`${item.name}: +1 Jinx, because the target is in melee (within ${MELEE_DISTANCE} yard).`);
    }

    const range = parseFloat(item.system.range) || 0;

    // --- Damage drops with distance (Shotgun) ---
    if (spread) {
        const bandSize = range || 10;
        const dice = countDamageDice(item.system.damage);
        const bands = distance !== null
            ? countRangeBands(distance, bandSize)
            : await ask(item.name, "How far away is the target, in yards?", Array.from({ length: dice }, (_, band) => ({
                label: band === 0 ? `Up to ${bandSize}` : `${band * bandSize + 1} to ${(band + 1) * bandSize}`,
                value: band
            })));
        if (bands === null || bands === undefined) return null;
        if (bands >= dice) {
            ui.notifications.warn(`${item.name} can't do any damage from that far away.`);
            return null;
        }
        shot.rangeBands = bands;
        return shot;
    }

    // --- Past the weapon's range (everything else) ---
    // With no target on the map there is nothing to measure, so roll normally
    const bandsPastRange = distance !== null && range > 0 ? countRangeBands(distance, range) : 0;
    if (bandsPastRange > 0) {
        const bandText = `${bandsPastRange} range band${bandsPastRange > 1 ? "s" : ""}`;
        shot.jinxNotes.push({ reason: `Past range (${bandText})`, amount: bandsPastRange });
    }

    return shot;
}
