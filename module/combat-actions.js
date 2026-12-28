// Dustperados/module/combat-actions.js
//
// NEW FILE. This holds the "rules" for the things a player can do in a fight:
// attack, reload, and the Dual-Wield shot. Keeping them here (instead of inside
// the character sheet) makes them easy to find and easy to change later.

import { getHitLocationDie } from "./chat-damage.js";
import { removeDamageDice, tidyDamage } from "./damage-text.js";
import { prepareShot } from "./weapon-rules.js";

/* ------------------------------------------------------------------ */
/*  One action at a time                                               */
/* ------------------------------------------------------------------ */

/** Extra clicks within this many milliseconds of the last click are ignored. */
const CLICK_PAUSE = 1000;

/** Characters whose attack or reload is still being worked out. */
const busyActors = new Set();

/** When each character's button was last clicked. */
const lastClicks = new Map();

/**
 * Runs one action for a character and ignores quick extra clicks. A click only
 * counts if a full second has passed since the click before it, so tapping a
 * button many times in a row makes one attack.
 * @param {string} name   "attack" or "reload", so one doesn't hold up the other
 */
async function oneAtATime(actor, name, action) {
    const key = `${actor.uuid} ${name}`;
    const now = Date.now();
    const tooSoon = now - (lastClicks.get(key) ?? 0) < CLICK_PAUSE;
    lastClicks.set(key, now);

    if (tooSoon || busyActors.has(actor.uuid)) return false;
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
/*  Melee or ranged                                                    */
/* ------------------------------------------------------------------ */

/**
 * The ways a weapon can attack: ["melee"], ["ranged"] or both.
 * Weapons made before the Melee and Ranged boxes existed have neither set, so
 * those with Max Shots above 0 count as ranged and the rest as melee.
 */
export function getAttackModes(item) {
    const modes = [];
    if (item.system.melee) modes.push("melee");
    if (item.system.ranged) modes.push("ranged");
    if (modes.length === 0) modes.push(item.system.ammo?.max > 0 ? "ranged" : "melee");
    return modes;
}

/** True if this weapon was thrown and hasn't been picked up yet. Warns the player. */
function isStillThrown(item) {
    if (!item.system.thrown) return false;
    ui.notifications.warn(`${item.name} was thrown. Click Recover to pick it up first.`);
    return true;
}

/** Pick up a thrown weapon, so it can be used again. */
export function recover(item) {
    return item.update({ "system.thrown": false });
}

/** The weapon's range with its unit: "50 yd". Text that isn't just a number is left as typed. */
function getRangeInYards(item) {
    const range = String(item.system.range).trim();
    return /^\d+(\.\d+)?$/.test(range) ? `${range} yd` : range;
}

/** The range shown on the sheet: "50 yd", "Melee", or "Melee (20 yd)" if it can be thrown. */
export function getRangeText(item) {
    const modes = getAttackModes(item);
    if (!modes.includes("melee")) return getRangeInYards(item);
    return modes.includes("ranged") ? `Melee (${getRangeInYards(item)})` : "Melee";
}

/**
 * Decides how this attack is made. Asks only if the weapon can do both.
 * Returns "melee", "ranged", or null if the player closed the question.
 */
async function chooseMode(item) {
    const modes = getAttackModes(item);
    if (modes.length === 1) return modes[0];

    return foundry.applications.api.DialogV2.wait({
        window: { title: item.name },
        content: "<p>How are you attacking?</p>",
        buttons: [
            { action: "melee", label: "Up close (melee)", default: true, callback: () => "melee" },
            { action: "ranged", label: `From range (${foundry.utils.escapeHTML(getRangeInYards(item))})`, callback: () => "ranged" }
        ],
        rejectClose: false
    });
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
    return oneAtATime(actor, "attack", () => doDualWield(actor));
}

async function doDualWield(actor) {
    if (!canDualWield(actor)) {
        return ui.notifications.warn("Dual-Wield needs a one-handed weapon in each hand.");
    }

    const { main, off } = getSlotKeys(actor);
    const mainItem = actor.items.get(actor.system.equipped[main]);
    const offItem  = actor.items.get(actor.system.equipped[off]);

    if (isStillThrown(mainItem) || isStillThrown(offItem)) return;

    const mainMode = await chooseMode(mainItem);
    if (!mainMode) return;
    const offMode = await chooseMode(offItem);
    if (!offMode) return;

    // If either weapon is empty, don't fire at all
    for (const [weapon, mode] of [[mainItem, mainMode], [offItem, offMode]]) {
        if (mode === "ranged" && isOutOfAmmo(weapon)) {
            return ui.notifications.warn(`${weapon.name} is out of ammo! Reload first.`);
        }
    }

    // Work out each weapon's special rules (this may ask a question)
    const mainShot = await prepareShot(actor, mainItem, mainMode);
    if (!mainShot) return;
    const offShot = await prepareShot(actor, offItem, offMode);
    if (!offShot) return;

    // Two separate attack rolls, shown together on one chat card
    const attacks = [
        await rollAttack(actor, mainItem, mainMode, { shot: mainShot, extraJinx: 1, heading: "Main Hand" }),
        await rollAttack(actor, offItem, offMode, { shot: offShot, extraJinx: 1, heading: "Off Hand" })
    ];

    const halves = [];
    for (const { roll, html } of attacks) {
        halves.push(`<div class="dual-wield-half">${html}${await roll.render()}</div>`);
    }
    const content = `
        <div class="dustperados-dual-wield">
            <h2>Dual-Wield Shot</h2>
            ${halves.join("")}
        </div>
    `;

    // Let Foundry prepare the message for the first roll (this respects the
    // public/private setting in chat), then add the second roll to it.
    const messageData = await attacks[0].roll.toMessage(
        { speaker: ChatMessage.getSpeaker({ actor }), content },
        { create: false }
    );
    messageData.rolls = attacks.map(({ roll }) => JSON.stringify(roll));
    await ChatMessage.create(messageData);
}

/* ------------------------------------------------------------------ */
/*  Reload                                                             */
/* ------------------------------------------------------------------ */

/**
 * Reload a weapon. Puts back up to "Reload Amount" shots (never more than
 * the weapon's maximum) and tells the chat the player used an action.
 */
export function reload(actor, item) {
    return oneAtATime(actor, "reload", () => doReload(actor, item));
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

/** What a character with empty hands attacks with. Change the damage here. */
const FIST = { name: "Fist", damage: "1 + Brawn" };

/** Attack with a weapon and post the result to chat. */
export function attack(actor, item) {
    return oneAtATime(actor, "attack", async () => {
        if (!item || item.type !== "weapon") return false;
        if (isStillThrown(item)) return false;

        const mode = await chooseMode(item);
        if (!mode) return false;

        if (mode === "ranged" && isOutOfAmmo(item)) {
            ui.notifications.warn(`${item.name} is out of ammo! Reload first.`);
            return false;
        }

        // Work out the weapon's special rules (this may ask a question)
        const shot = await prepareShot(actor, item, mode);
        if (!shot) return false;

        await postAttack(actor, await rollAttack(actor, item, mode, { shot }));
        return true;
    });
}

/**
 * Hit someone with the stock of a gun, using it as a club. This is a melee
 * attack: it uses no ammo, works with an empty gun, and cover doesn't stop it.
 */
export function stockStrike(actor, item) {
    return oneAtATime(actor, "attack", async () => {
        if (!item?.system.stockDamage) return false;
        await postAttack(actor, await rollAttack(actor, item, "melee", { withStock: true }));
        return true;
    });
}

/** Attack with bare fists (used when no weapon is equipped). */
export function fistAttack(actor) {
    return oneAtATime(actor, "attack", async () => {
        await postAttack(actor, await rollAttack(actor, null, "melee"));
        return true;
    });
}

/** Post a single attack to chat. */
async function postAttack(actor, { roll, html }) {
    await roll.toMessage({
        speaker: ChatMessage.getSpeaker({ actor }),
        flavor: html
    });
}

/**
 * Make one attack roll and build its part of the chat card.
 *
 * - A ranged attack uses one shot, if the weapon uses ammo. Melee never does.
 * - Luck adds dice (keep highest), Jinx adds dice (keep lowest).
 * - An off-hand attack gets +1 jinx.
 * - "extraJinx" adds more jinx on top (used by Dual-Wield).
 *
 * @param {Actor} actor
 * @param {Item|null} item   the weapon, or null for a fist
 * @param {string} mode      "melee" or "ranged"
 * @param {object} [options]
 * @param {object} [options.shot]         the weapon's special rules, from prepareShot
 * @param {boolean} [options.withStock]    true to club with the gun's stock
 * @param {number} [options.extraJinx=0]  extra jinx to add to this attack
 * @param {string} [options.heading=""]   extra text for the chat title
 * @returns {Promise<{roll: Roll, html: string}>}
 */
async function rollAttack(actor, item, mode, { shot = {}, withStock = false, extraJinx = 0, heading = "" } = {}) {
    const escape = text => foundry.utils.escapeHTML(String(text));
    const name = !item ? FIST.name : withStock ? `${item.name} (Gun Stock)` : item.name;

    // --- Work out Luck / Jinx -------------------------------------
    // Luck is a positive number, Jinx is negative. Each jinx point
    // we add moves the number down by one.
    const baseLuckJinx = parseInt(actor.system.condition.luckjinx) || 0;
    const offHandJinx = item && isInOffHand(actor, item) ? 1 : 0;
    const { jinxNotes: weaponJinx = [], rangeBands = 0, targetUuid = "" } = shot;
    const luckJinx = baseLuckJinx - offHandJinx - extraJinx
        - weaponJinx.reduce((total, { amount }) => total + amount, 0);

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
    if (extraJinx)   jinxNotes.push(`Dual-Wield: +${extraJinx} Jinx`);
    for (const { reason, amount } of weaponJinx) jinxNotes.push(`${reason}: +${amount} Jinx`);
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
        const weaponDamage = escape(tidyDamage(
            !item ? FIST.damage
            : withStock ? item.system.stockDamage
            : removeDamageDice(item.system.damage, rangeBands)));
        const hitLocDie = getHitLocationDie(damageType);

        let damageModText = "";
        if (damageType === "graze") damageModText = " (halved, round up)";
        else if (damageType === "hit") damageModText = " (normal)";
        else if (damageType === "crit") damageModText = " (doubled)";

        const locationText = `📍 Hit Location: d${hitLocDie}`;
        const buttonText = weaponDamage.trim()
            ? `🎲 Roll Damage: ${weaponDamage}${damageModText} + ${locationText}`
            : `Roll ${locationText}`; // no damage, such as a lasso

        damageButton = `
            <button type="button" class="roll-damage-btn"
                    ${item ? `data-item-uuid="${item.uuid}"` : `data-actor-uuid="${actor.uuid}"`}
                    data-weapon-name="${escape(name)}"
                    data-attack-mode="${mode}"
                    data-target-uuid="${targetUuid}"
                    data-spread="${item?.system.spread && mode === "ranged" ? "yes" : ""}"
                    data-damage-type="${damageType}"
                    data-weapon-damage="${weaponDamage}">
                ${buttonText}
            </button>
        `;
    }

    // --- Use one shot of ammo --------------------------------------
    let ammoHtml = "";
    if (mode === "ranged" && weaponUsesAmmo(item)) {
        const shotsLeft = item.system.ammo.value - 1;
        await item.update({ "system.ammo.value": shotsLeft });
        ammoHtml = `<div class="threshold-info"><small>Ammo: ${shotsLeft}/${item.system.ammo.max}</small></div>`;
    }

    // --- Throwing a melee weapon leaves it out of reach ------------
    if (item && mode === "ranged" && getAttackModes(item).includes("melee")) {
        await item.update({ "system.thrown": true });
    }

    // Say how it was used if the weapon can do both
    const modeText = item && !withStock && getAttackModes(item).length > 1 ? (mode === "melee" ? " (up close)" : " (thrown)") : "";
    // The notes are about shooting, so leave them out when clubbing with the stock
    const notesHtml = item?.system.notes && !withStock
        ? `<div class="weapon-notes"><small><strong>Note:</strong> ${escape(item.system.notes)}</small></div>`
        : "";
    const distanceHtml = rangeBands > 0
        ? `<div class="threshold-info"><small>Distance: ${rangeBands} range band${rangeBands > 1 ? "s" : ""} away, so ${rangeBands} fewer damage ${rangeBands > 1 ? "dice" : "die"}</small></div>`
        : "";
    const titleExtra = heading ? ` — ${heading}` : "";
    const html = `
        <div class="dustperados-attack-roll">
            <h3>${escape(name)}${modeText} - Attack Roll${titleExtra}${luckJinxText}</h3>
            ${jinxNotesHtml}
            <div class="${resultClass}">${resultText}</div>
            <div class="threshold-info">
                <small>Graze: ${graze} | Hit: ${hit} | Crit: ${crit}</small>
            </div>
            ${ammoHtml}
            ${distanceHtml}
            ${notesHtml}
            ${damageButton}
        </div>
    `;

    return { roll, html };
}
