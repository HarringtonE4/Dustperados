// Dustperados/module/combat-actions.js
//
// NEW FILE. This holds the "rules" for the things a player can do in a fight:
// attack, reload, and the Dual-Wield shot. Keeping them here (instead of inside
// the character sheet) makes them easy to find and easy to change later.

import { getHitLocationDie } from "./chat-damage.js";

/* ------------------------------------------------------------------ */
/*  One action at a time                                               */
/* ------------------------------------------------------------------ */

/** Characters whose attack or reload is still being worked out. */
const busyActors = new Set();

/**
 * Runs one action for a character and ignores any extra clicks until it is
 * finished. Without this, a double-click fires twice but uses only one bullet.
 */
async function oneAtATime(actor, action) {
    if (busyActors.has(actor.uuid)) return false;
    busyActors.add(actor.uuid);
    try {
        return await action();
    } finally {
        busyActors.delete(actor.uuid);
    }
}

/** Uses the number if there is one, otherwise the fallback (for empty boxes). */
function numberOr(value, fallback) {
    const number = parseInt(value);
    return Number.isNaN(number) ? fallback : number;
}

/* ------------------------------------------------------------------ */
/*  Hands                                                              */
/* ------------------------------------------------------------------ */

/**
 * Works out which internal hand slot is the Main hand and which is the Off hand.
 * A right-handed character's main hand is the right hand, and vice versa.
 * (The saved data still uses the names "leftHand" and "rightHand".)
 */
export function getSlotKeys(actor) {
    const isLeftHanded = actor.system.dominantHand === "left";
    return {
        main: isLeftHanded ? "leftHand" : "rightHand",
        off:  isLeftHanded ? "rightHand" : "leftHand"
    };
}

/** True if this weapon is being held in the off hand (and not a two-hander). */
function isInOffHand(actor, item) {
    const { main, off } = getSlotKeys(actor);
    const equipped = actor.system.equipped;
    return equipped[off] === item.id && equipped[main] !== item.id;
}

/* ------------------------------------------------------------------ */
/*  Ammo                                                               */
/* ------------------------------------------------------------------ */

/** A weapon uses ammo if its "Max Shots" is more than 0. */
export function weaponUsesAmmo(item) {
    return item?.type === "weapon" && item.system.ammo.max > 0;
}

/** True if the weapon uses ammo and has none left. */
function isOutOfAmmo(item) {
    return weaponUsesAmmo(item) && item.system.ammo.value <= 0;
}

/* ------------------------------------------------------------------ */
/*  Dual-Wield                                                         */
/* ------------------------------------------------------------------ */

/**
 * Can this character use the Dual-Wield shot right now?
 * Both hands must hold a different one-handed weapon.
 *
 * LATER: when feats exist, add a check here that the character
 * actually has the Dual-Wield feat.
 */
export function canDualWield(actor) {
    const { main, off } = getSlotKeys(actor);
    const mainItem = actor.items.get(actor.system.equipped[main]);
    const offItem  = actor.items.get(actor.system.equipped[off]);

    return !!mainItem && !!offItem
        && mainItem.id !== offItem.id
        && mainItem.type === "weapon" && offItem.type === "weapon"
        && mainItem.system.hands === "one" && offItem.system.hands === "one";
}

/**
 * The Dual-Wield shot: fire both weapons with one action.
 * Main hand attack gets +1 jinx, off hand attack gets +1 jinx plus the
 * normal +1 off-hand jinx (so +2 in total).
 */
export function dualWield(actor) {
    return oneAtATime(actor, () => doDualWield(actor));
}

async function doDualWield(actor) {
    if (!canDualWield(actor)) {
        return ui.notifications.warn("Dual-Wield needs a one-handed weapon in each hand.");
    }

    const { main, off } = getSlotKeys(actor);
    const mainItem = actor.items.get(actor.system.equipped[main]);
    const offItem  = actor.items.get(actor.system.equipped[off]);

    // If either weapon is empty, don't fire at all
    for (const weapon of [mainItem, offItem]) {
        if (isOutOfAmmo(weapon)) {
            return ui.notifications.warn(`${weapon.name} is out of ammo! Reload first.`);
        }
    }

    await doAttack(actor, mainItem, { extraJinx: 1, heading: "Dual-Wield (Main Hand)" });
    await doAttack(actor, offItem,  { extraJinx: 1, heading: "Dual-Wield (Off Hand)" });
}

/* ------------------------------------------------------------------ */
/*  Reload                                                             */
/* ------------------------------------------------------------------ */

/**
 * Reload a weapon. Puts back up to "Reload Amount" shots (never more than
 * the weapon's maximum) and tells the chat the player used an action.
 */
export function reload(actor, item) {
    return oneAtATime(actor, () => doReload(actor, item));
}

async function doReload(actor, item) {
    if (!weaponUsesAmmo(item)) {
        return ui.notifications.warn(`${item.name} doesn't use ammo.`);
    }

    const { value, max } = item.system.ammo;
    if (value >= max) {
        return ui.notifications.info(`${item.name} is already fully loaded.`);
    }

    const loaded = Math.min(numberOr(item.system.reload, 6), max - value);
    const newValue = value + loaded;
    await item.update({ "system.ammo.value": newValue });

    await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        content: `
            <div class="dustperados-reload">
                <strong>${actor.name}</strong> reloads <strong>${item.name}</strong>
                (+${loaded}). Ammo: ${newValue}/${max}<br>
                <em>Uses an action.</em>
            </div>
        `
    });
}

/* ------------------------------------------------------------------ */
/*  Attack                                                             */
/* ------------------------------------------------------------------ */

/**
 * Make an attack roll with a weapon.
 *
 * - Blocks the attack if the weapon uses ammo and is empty.
 * - Uses one shot of ammo.
 * - Luck adds dice (keep highest), Jinx adds dice (keep lowest).
 * - An off-hand attack gets +1 jinx.
 * - "extraJinx" adds more jinx on top (used by Dual-Wield).
 *
 * @param {Actor} actor
 * @param {Item} item     the weapon
 * @param {object} [options]
 * @param {number} [options.extraJinx=0]  extra jinx to add to this attack
 * @param {string} [options.heading=""]   extra text for the chat title
 */
export function attack(actor, item, options = {}) {
    return oneAtATime(actor, () => doAttack(actor, item, options));
}

async function doAttack(actor, item, { extraJinx = 0, heading = "" } = {}) {
    if (!item || item.type !== "weapon") return false;

    // Out of ammo? Block the attack.
    if (isOutOfAmmo(item)) {
        ui.notifications.warn(`${item.name} is out of ammo! Reload first.`);
        return false;
    }

    // --- Work out Luck / Jinx -------------------------------------
    // Luck is a positive number, Jinx is negative. Each jinx point
    // we add moves the number down by one.
    const baseLuckJinx = parseInt(actor.system.condition.luckjinx) || 0;
    const offHandJinx = isInOffHand(actor, item) ? 1 : 0;
    const luckJinx = baseLuckJinx - offHandJinx - extraJinx;

    const numDice = 1 + Math.abs(luckJinx);

    let rollFormula;
    let luckJinxText = "";
    if (luckJinx > 0) {
        rollFormula = `${numDice}d20kh`;
        luckJinxText = ` (Luck +${luckJinx}: ${numDice}d20 keep highest)`;
    } else if (luckJinx < 0) {
        rollFormula = `${numDice}d20kl`;
        luckJinxText = ` (Jinx ${luckJinx}: ${numDice}d20 keep lowest)`;
    } else {
        rollFormula = "1d20";
    }

    // Notes explaining where the extra jinx came from
    const jinxNotes = [];
    if (offHandJinx) jinxNotes.push("Off-hand: +1 Jinx");
    if (extraJinx)   jinxNotes.push(`${heading.startsWith("Dual-Wield") ? "Dual-Wield" : "Extra"}: +${extraJinx} Jinx`);
    const jinxNotesHtml = jinxNotes.length
        ? `<div class="jinx-notes"><small>${jinxNotes.join(" | ")}</small></div>`
        : "";

    // --- Roll ------------------------------------------------------
    const roll = await new Roll(rollFormula).evaluate();
    const rollTotal = roll.total;

    const graze = numberOr(actor.system.damageStatus.graze.value, 7);
    const hit   = numberOr(actor.system.damageStatus.hit.value, 14);
    const crit  = numberOr(actor.system.damageStatus.crit.value, 20);

    let resultText = "";
    let resultClass = "";
    let damageType = "miss";

    if (rollTotal >= crit) {
        resultText = "💀 <strong>CRITICAL HIT!</strong> 💀";
        resultClass = "crit-result";
        damageType = "crit";
    } else if (rollTotal >= hit) {
        resultText = "🎯 <strong>It's a HIT!</strong>";
        resultClass = "hit-result";
        damageType = "hit";
    } else if (rollTotal >= graze) {
        resultText = "✨ It was a grazing shot!";
        resultClass = "graze-result";
        damageType = "graze";
    } else {
        resultText = "❌ Miss!";
        resultClass = "miss-result";
        damageType = "miss";
    }

    // --- Roll Damage button (handled in chat-damage.js) ------------
    let damageButton = "";
    if (damageType !== "miss") {
        const weaponDamage = item.system.damage || "1d6";
        const hitLocDie = getHitLocationDie(damageType);

        let damageModText = "";
        if (damageType === "graze") damageModText = " (halved, round up)";
        else if (damageType === "hit") damageModText = " (normal)";
        else if (damageType === "crit") damageModText = " (doubled)";

        damageButton = `
            <button class="roll-damage-btn"
                    data-item-uuid="${item.uuid}"
                    data-damage-type="${damageType}"
                    data-weapon-damage="${weaponDamage}">
                🎲 Roll Damage: ${weaponDamage}${damageModText} + 📍 Hit Location: d${hitLocDie}
            </button>
        `;
    }

    // --- Use one shot of ammo --------------------------------------
    let ammoHtml = "";
    if (weaponUsesAmmo(item)) {
        const shotsLeft = item.system.ammo.value - 1;
        await item.update({ "system.ammo.value": shotsLeft });
        ammoHtml = `<div class="threshold-info"><small>Ammo: ${shotsLeft}/${item.system.ammo.max}</small></div>`;
    }

    const titleExtra = heading ? ` — ${heading}` : "";
    const flavorText = `
        <div class="dustperados-attack-roll">
            <h3>${item.name} - Attack Roll${titleExtra}${luckJinxText}</h3>
            ${jinxNotesHtml}
            <div class="${resultClass}">${resultText}</div>
            <div class="threshold-info">
                <small>Graze: ${graze} | Hit: ${hit} | Crit: ${crit}</small>
            </div>
            ${ammoHtml}
            ${damageButton}
        </div>
    `;

    await roll.toMessage({
        speaker: ChatMessage.getSpeaker({ actor }),
        flavor: flavorText
    });

    return true;
}