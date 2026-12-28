// Dustperados/module/chat-damage.js
//
// This handles the "Roll Damage" button that appears in the chat
// after an attack roll. It lives here (instead of inside the character sheet)
// so the button keeps working for every player, even after a page refresh
// and even when the character sheet is closed.

import { addDamageButtons, prepareDamageFlags } from "./apply-damage.js";
import { getAttackModes } from "./combat-actions.js";
import { damageToFormula, describeDamage } from "./damage-text.js";
import { chooseTarget } from "./weapon-rules.js";

/**
 * Cover rules. Each cover lists the hit location die results it blocks.
 * To change a rule later, just edit the numbers here.
 * The names on the left (leftCover etc.) must match the status ids
 * in dustperados.js.
 */
const COVER_RULES = {
    leftCover:  { label: "Left Cover",  blocks: [1, 2, 5] },
    rightCover: { label: "Right Cover", blocks: [3, 4, 6] },
    lowCover:   { label: "Low Cover",   blocks: [1, 2, 3, 4] }
};

/**
 * Maps a hit location die result to a body part name.
 * Table: 1-2 = Left Leg, 3-4 = Right Leg, 5 = Left Arm,
 *        6 = Right Arm, 7-9 = Body, 10+ = Head
 */
export function getHitLocation(result) {
    if (result >= 10) return "Head";
    if (result >= 7)  return "Body";
    if (result === 6) return "Right Arm";
    if (result === 5) return "Left Arm";
    if (result >= 3)  return "Right Leg";
    return "Left Leg";
}

/**
 * Returns the hit location die size for a damage type.
 * Graze = d6, Hit = d8, Crit = d10
 */
export function getHitLocationDie(damageType) {
    if (damageType === "crit") return 10;
    if (damageType === "hit")  return 8;
    return 6; // graze
}

/**
 * Tell Foundry: "every time a chat message is drawn on screen,
 * look for Roll Damage buttons inside it and make them clickable, and
 * add an Apply Damage button to damage cards."
 * Called once from dustperados.js when the game starts.
 */
export function registerChatListeners() {
    Hooks.on("renderChatMessageHTML", (message, html) => {
        for (const button of html.querySelectorAll(".roll-damage-btn")) {
            button.addEventListener("click", onDamageButtonClick);
        }
        addDamageButtons(message, html);
    });
}

/** Runs when someone clicks a Roll Damage button in chat. */
async function onDamageButtonClick(event) {
    event.preventDefault();
    const button = event.currentTarget;
    const { itemUuid, actorUuid, weaponName, attackMode, damageType, weaponDamage, targetUuid, spread } = button.dataset;

    if (!itemUuid && !actorUuid) {
        return ui.notifications.warn("This damage button is from an older version and can't be used.");
    }

    // Find the weapon, wherever it lives (even on an NPC token).
    // A fist isn't an item, so its button points at the character instead.
    const source = await fromUuid(itemUuid ?? actorUuid);
    if (!source) {
        return ui.notifications.warn("Could not find that weapon. It may have been deleted.");
    }

    // Only the character's owner (or the GM) may roll its damage
    if (!source.isOwner) {
        return ui.notifications.warn("Only the owner of this weapon (or the GM) can roll its damage.");
    }

    await rollDamage({
        name: weaponName ?? source.name,
        actor: itemUuid ? source.actor : source,
        // Buttons from before 0.2.0 don't say how the attack was made
        mode: attackMode ?? getAttackModes(source)[0],
        damageType,
        weaponDamage,
        // The target picked during the attack, if the weapon's rules needed one
        knownTarget: targetUuid ? await fromUuid(targetUuid) : null,
        spread: spread === "yes"
    });
}

/**
 * Rolls weapon damage and a hit location die together, works out the final
 * damage (graze = half, hit = normal, crit = double) and posts it to chat.
 * If the target has a cover that blocks the hit location, the shot hits
 * the cover instead and no damage is dealt.
 *
 * @param {object} attack
 * @param {string} attack.name          the weapon's name, or "Fist"
 * @param {Actor} attack.actor          who is attacking
 * @param {string} attack.mode          "melee" or "ranged"
 * @param {string} attack.damageType    "graze", "hit" or "crit"
 * @param {string} attack.weaponDamage  for example "1d6 + Brawn"
 * @param {TokenDocument} [attack.knownTarget]   the target, if already chosen
 * @param {boolean} [attack.spread]     true if damage is split between limb and body
 */
async function rollDamage({ name, actor, mode, damageType, weaponDamage, knownTarget = null, spread = false }) {
    const escape = text => foundry.utils.escapeHTML(String(text));
    const locationDie = `1d${getHitLocationDie(damageType)}`;

    // Work out who is being shot at.
    // If the attack already picked a target, keep it. Otherwise:
    // 0 targets = no cover check, 1 target = use it, 2+ targets = ask.
    let target = knownTarget;
    const targets = Array.from(game.user.targets);
    if (target) {
        // already known
    } else if (targets.length === 1) {
        target = targets[0];
    } else if (targets.length > 1) {
        target = await chooseTarget(targets);
        if (!target) return; // The player closed the pop-up, so cancel the roll
    }

    // Roll the weapon damage and the hit location die as ONE roll so
    // Dice So Nice shows all the dice together.
    // "rollData" lets a Damage box use the character's numbers (1d6 + Brawn).
    const rollData = actor?.getRollData() ?? {};
    // A weapon with an empty Damage box (a lasso) only rolls where it hits.
    const hasDamage = !!weaponDamage?.trim();
    let combinedRoll;
    try {
        combinedRoll = await new Roll(hasDamage ? `${damageToFormula(weaponDamage)} + ${locationDie}` : locationDie, rollData).evaluate();
    } catch (err) {
        console.error("Dustperados | Bad damage formula:", weaponDamage, err);
        return ui.notifications.error(`"${weaponDamage}" is not a valid damage roll. Check the weapon's Damage field.`);
    }

    // The last piece of the roll is the hit location die
    const terms = combinedRoll.terms;
    const hitLocResult = terms[terms.length - 1].total;
    const hitLocation = getHitLocation(hitLocResult);

    // Check whether the target has a cover that blocks this location roll.
    // Cover only stops ranged attacks (guns, bows, thrown knives), not melee.
    let blockingCovers = [];
    if (mode === "ranged" && target?.actor) {
        blockingCovers = Object.entries(COVER_RULES)
            .filter(([statusId, rule]) =>
                target.actor.statuses.has(statusId) && rule.blocks.includes(hitLocResult))
            .map(([statusId, rule]) => rule.label);
    }
    const targetText = target ? ` → ${escape(target.name)}` : "";

    // If cover blocks the shot, show a "hit the cover" message and stop here
    if (blockingCovers.length > 0) {
        const coverContent = `
            <div class="dustperados-damage-roll">
                <h3>${escape(name)} - Hit Location${targetText}</h3>
                <div class="hit-location-result">
                    <div class="hit-location-die-info">
                        <small>Hit Location: ${locationDie} → rolled ${hitLocResult} (${hitLocation})</small>
                    </div>
                    <div class="hit-location-name">
                        🧱 <strong>The shot hits the cover!</strong>
                    </div>
                    <div class="hit-location-die-info">
                        <small>Blocked by: ${blockingCovers.join(", ")}</small>
                    </div>
                </div>
                <div class="final-damage">
                    <strong>No damage</strong>
                </div>
            </div>
        `;
        // The message goes in "content" (not "flavor") so Foundry doesn't add its own
        // big total underneath, which would mix the damage and body part dice together.
        await combinedRoll.toMessage({
            speaker: ChatMessage.getSpeaker({ actor }),
            content: coverContent
        });
        return;
    }

    // ---- Normal damage (no cover in the way) ----

    // Base damage = everything except the location die
    const baseDamage = combinedRoll.total - hitLocResult;

    // Show what each damage die rolled, for example "(dice: 3, 5)"
    const diceRolled = combinedRoll.dice.slice(0, -1).flatMap(die => die.results.map(r => r.result));
    const diceText = diceRolled.length ? ` <small>(dice: ${diceRolled.join(", ")})</small>` : "";

    let finalDamage;
    let modifierText;
    let calculationText;

    if (damageType === "graze") {
        finalDamage = Math.ceil(baseDamage / 2);
        modifierText = "Graze (÷2, round up)";
        calculationText = `${baseDamage} ÷ 2 = ${finalDamage}`;
    } else if (damageType === "hit") {
        finalDamage = baseDamage;
        modifierText = "Hit (normal damage)";
        calculationText = `${baseDamage}`;
    } else if (damageType === "crit") {
        finalDamage = baseDamage * 2;
        modifierText = "Critical (×2)";
        calculationText = `${baseDamage} × 2 = ${finalDamage}`;
    } else {
        return ui.notifications.warn("Unknown damage type on this button.");
    }

    // Shotgun pellets: half to the limb (or head) that was hit, and half to the
    // body, which takes the extra point. If the body was hit, it takes it all.
    let splitHtml = "";
    let damageByPart = { [hitLocation]: finalDamage };
    if (spread && hasDamage && hitLocation !== "Body") {
        const toBody = Math.ceil(finalDamage / 2);
        splitHtml = `<div class="damage-split">Body: ${toBody} | ${hitLocation}: ${finalDamage - toBody}</div>`;
        damageByPart = { Body: toBody, [hitLocation]: finalDamage - toBody };
    }

    const damageHtml = hasDamage ? `
            <div class="damage-calculation">
                <div><strong>Base Roll:</strong> ${escape(describeDamage(weaponDamage, actor))} = ${baseDamage}${diceText}</div>
                <div><strong>Modifier:</strong> ${modifierText}</div>
                <div class="calculation">${calculationText}</div>
            </div>
            <div class="final-damage">
                <strong>💥 Final Damage: ${finalDamage}</strong>
                ${splitHtml}
            </div>
    ` : "";

    const content = `
        <div class="dustperados-damage-roll">
            <h3>${escape(name)} - ${hasDamage ? "Damage &amp; " : ""}Hit Location${targetText}</h3>
            ${damageHtml}
            <div class="hit-location-result">
                <div class="hit-location-die-info">
                    <small>Hit Location: ${locationDie} → rolled ${hitLocResult}</small>
                </div>
                <div class="hit-location-name">
                    📍 <strong>${hitLocation}</strong>
                </div>
            </div>
        </div>
    `;

    // As above: "content" keeps Foundry from adding a misleading total.
    await combinedRoll.toMessage({
        speaker: ChatMessage.getSpeaker({ actor }),
        content,
        // Remember the damage, so the Apply Damage button knows what to do
        flags: hasDamage ? prepareDamageFlags(target, damageByPart) : {}
    });
}