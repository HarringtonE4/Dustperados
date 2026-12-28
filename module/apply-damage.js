// Dustperados/module/apply-damage.js
//
// The "Apply Damage" button on damage cards. It takes the damage off the body
// part that was hit, and an Undo button puts it back.
//
// Players aren't allowed to change the GM's characters, so when a player clicks
// the button, the GM's computer is asked to make the change.
//
// What the button needs to know is saved on the chat message itself:
//   targetUuid  who was hit ("" if nobody was targeted)
//   hits        the damage for each body part, such as [{ part: "body", amount: 3 }]
//   applied     what was really taken off, or null if it hasn't been applied
//   madeDying   true if this damage gave the target the Dying condition
//
// The rules it follows:
// - Damage to an arm or leg that is already destroyed (at 0) goes to the body.
// - When a hit destroys an arm or leg, the leftover damage goes to the body.
// - Damage to a part the creature doesn't have (a maximum of 0) goes to the body.
// - When the head or body reaches 0, the target is Dying.

import { chooseTarget } from "./weapon-rules.js";

/** The name of each body part, by the name it is saved under. */
const BODY_PARTS = {
    head: "Head",
    body: "Body",
    leftArm: "Left Arm",
    rightArm: "Right Arm",
    leftLeg: "Left Leg",
    rightLeg: "Right Leg"
};

/** The target is Dying when one of these reaches 0. */
const VITAL_PARTS = ["head", "body"];

const LIMBS = ["leftArm", "rightArm", "leftLeg", "rightLeg"];

/** The name of the request a player's computer sends to the GM's. */
const QUERY = "dustperados.applyDamage";

/** Messages being worked on right now, so two quick clicks don't count twice. */
const busyMessages = new Set();

/**
 * Prepares the information saved on a damage message.
 * @param {TokenDocument|Token|null} target
 * @param {object} damageByPart   body part name → damage, such as { "Left Leg": 3 }
 */
export function prepareDamageFlags(target, damageByPart) {
    const hits = Object.entries(BODY_PARTS)
        .filter(([, label]) => damageByPart[label] > 0)
        .map(([part, label]) => ({ part, amount: damageByPart[label] }));
    if (hits.length === 0) return {};

    // Targets can arrive as a token on the map or as its saved document
    const targetUuid = (target?.document ?? target)?.uuid ?? "";
    return { dustperados: { damage: { targetUuid, hits, applied: null } } };
}

/** Called once from dustperados.js, so the GM's computer answers requests. */
export function registerDamageQuery() {
    CONFIG.queries[QUERY] = async ({ messageId, targetUuid, undo }) => {
        const message = game.messages.get(messageId);
        return message ? changeDamage(message, targetUuid, undo) : "That chat message is gone.";
    };
}

/* ------------------------------------------------------------------ */
/*  The button                                                         */
/* ------------------------------------------------------------------ */

/** Adds the Apply Damage or Undo button to a damage card, each time it is drawn. */
export function addDamageButtons(message, html) {
    const damage = message.flags?.dustperados?.damage;
    const card = html.querySelector(".dustperados-damage-roll");
    if (!damage || !card) return;

    const target = damage.targetUuid ? fromUuidSync(damage.targetUuid) : null;
    const ownsTarget = !!target?.actor?.isOwner;

    const section = document.createElement("div");
    section.classList.add("apply-damage");

    if (damage.applied) {
        const result = document.createElement("div");
        result.classList.add("apply-damage-result");
        for (const line of describeResult(target, damage, ownsTarget)) {
            const row = document.createElement("div");
            row.textContent = line;
            result.append(row);
        }
        section.append(result);
    }

    // The attacker, the target's owner and the GM can use the button
    if (game.user.isGM || message.isAuthor || ownsTarget) {
        const button = document.createElement("button");
        button.type = "button";
        button.classList.add(damage.applied ? "undo-damage-btn" : "apply-damage-btn");
        button.textContent = damage.applied ? "Undo Damage"
            : `Apply Damage${target ? ` to ${target.name}` : ""}`;
        button.addEventListener("click", event => {
            event.preventDefault();
            onClick(message, !!damage.applied);
        });
        section.append(button);
    }

    if (section.childElementCount > 0) card.append(section);
}

/**
 * Says what happened. Only people who can open the target's sheet see its
 * health, so an enemy's health stays secret from the players.
 */
function describeResult(target, { applied, madeDying }, showHealth) {
    const name = target?.name ?? "Target";
    const lines = applied.map(({ part, amount, before, after, redirect }) => {
        let line = `${name}: ${amount} damage to ${BODY_PARTS[part]}`;
        if (showHealth) {
            const extra = amount - (before - after);
            line += ` (${before} → ${after}${extra > 0 ? `, ${extra} more than it had left` : ""})`;
        }
        if (redirect) {
            const aimedPart = BODY_PARTS[redirect.from];
            if (redirect.missing) line += `, because it has no ${aimedPart}`;
            else if (redirect.leftover) line += `, left over from the ${aimedPart}`;
            else line += `, because the ${aimedPart} is already destroyed`;
        }
        return line;
    });
    if (madeDying) lines.push(`${name} is Dying`);
    return lines;
}

async function onClick(message, undo) {
    let targetUuid = message.flags.dustperados.damage.targetUuid;

    // Nobody was targeted when the damage was rolled, so use the target now
    if (!targetUuid) {
        const targets = Array.from(game.user.targets);
        if (targets.length === 0) {
            return ui.notifications.warn("Target someone first, then click Apply Damage again.");
        }
        const target = targets.length === 1 ? targets[0] : await chooseTarget(targets);
        if (!target) return;
        targetUuid = target.document.uuid;
    }

    const target = await fromUuid(targetUuid);
    if (!target?.actor) return ui.notifications.warn("That target is no longer on the map.");

    let problem;
    if (target.actor.isOwner && message.canUserModify(game.user, "update")) {
        problem = await changeDamage(message, targetUuid, undo);
    } else {
        const gm = game.users.activeGM;
        if (!gm) return ui.notifications.warn("The GM needs to be online to change this character's health.");
        try {
            problem = await gm.query(QUERY, { messageId: message.id, targetUuid, undo }, { timeout: 10000 });
        } catch (err) {
            console.error("Dustperados | The GM's computer didn't apply the damage:", err);
            problem = "The GM's computer didn't answer. Check the target's health before trying again.";
        }
    }
    if (problem) ui.notifications.warn(problem);
}

/* ------------------------------------------------------------------ */
/*  Changing the health                                                */
/* ------------------------------------------------------------------ */

/**
 * Decides which body parts really take a hit. Usually that is the part that was
 * hit, but some or all of the damage can move on to the body.
 * @returns {{part: string, amount: number, redirect: object|null}[]}
 *          "redirect" says why the damage moved to the body
 */
function spreadHit({ part, amount }, health) {
    const { value, max } = health[part];
    if (part === "body") return [{ part, amount, redirect: null }];
    if (max <= 0) return [{ part: "body", amount, redirect: { from: part, missing: true } }];
    if (!LIMBS.includes(part)) return [{ part, amount, redirect: null }];
    if (value <= 0) return [{ part: "body", amount, redirect: { from: part } }];
    if (amount <= value) return [{ part, amount, redirect: null }];
    return [
        { part, amount: value, redirect: null },
        { part: "body", amount: amount - value, redirect: { from: part, leftover: true } }
    ];
}

/**
 * Takes the damage off the target, or puts it back.
 * Runs on the computer of someone who is allowed to change the target.
 * @returns {Promise<string>}   what went wrong, or "" if it worked
 */
async function changeDamage(message, targetUuid, undo) {
    if (busyMessages.has(message.id)) return "";
    busyMessages.add(message.id);
    try {
        const damage = message.flags?.dustperados?.damage;
        // Someone else may have clicked first
        if (!damage || !!damage.applied !== undo) return "";

        const actor = (await fromUuid(targetUuid))?.actor;
        const health = actor?.system.hitLocations;
        if (!health) return "That target has no body parts to damage.";

        // Each part's health, changed step by step below. (A shotgun can hit the
        // body twice, once directly and once through a destroyed limb.)
        const newHealth = Object.fromEntries(Object.keys(BODY_PARTS).map(part => [part, health[part].value]));
        let applied = null;
        if (undo) {
            // Put back only what was taken off, in case the health changed since
            for (const { part, before, after } of damage.applied) newHealth[part] += before - after;
        } else {
            applied = damage.hits.flatMap(hit => spreadHit(hit, health)).map(({ part, amount, redirect }) => {
                const before = newHealth[part];
                // Health stops at 0. (If it was already below 0, leave it there.)
                const after = Math.min(before, Math.max(0, before - amount));
                newHealth[part] = after;
                return { part, amount, before, after, redirect };
            });
        }

        const updates = {};
        for (const { part } of applied ?? damage.applied) {
            updates[`system.hitLocations.${part}.value`] = newHealth[part];
        }
        await actor.update(updates);

        // A destroyed head or body means Dying. Undo takes that away again, but only
        // if this damage caused it and both are back above 0.
        const isDestroyed = part => health[part].max > 0 && newHealth[part] <= 0;
        let madeDying = false;
        if (undo) {
            if (damage.madeDying && !VITAL_PARTS.some(isDestroyed)) {
                await actor.toggleStatusEffect("dying", { active: false });
            }
        } else if (applied.some(({ part }) => VITAL_PARTS.includes(part) && isDestroyed(part))
            && !actor.statuses.has("dying") && !actor.statuses.has("dead")) {
            await actor.toggleStatusEffect("dying", { active: true, overlay: true });
            madeDying = true;
        }

        await message.update({
            "flags.dustperados.damage.applied": applied,
            "flags.dustperados.damage.madeDying": madeDying,
            "flags.dustperados.damage.targetUuid": targetUuid
        });
        return "";
    } finally {
        busyMessages.delete(message.id);
    }
}
