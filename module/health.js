// Dustperados/module/health.js
//
// How much health each body part has. It comes from two of the stats:
//   each arm and leg   half of Brawn, rounded up
//   body               Resolve
//   head               half of Resolve, rounded up
//
// The numbers are saved on the character, so the GM can still type different
// ones. A maximum of 0 means "this creature doesn't have that part".

/** The stats that health comes from. */
const HEALTH_STATS = ["brawn", "resolve"];

/** The maximum health of each body part for the given Brawn and Resolve. */
export function getHealthFromStats(brawn, resolve) {
    const limb = Math.max(0, Math.ceil(brawn / 2));
    return {
        head: Math.max(0, Math.ceil(resolve / 2)),
        body: Math.max(0, resolve),
        leftArm: limb,
        rightArm: limb,
        leftLeg: limb,
        rightLeg: limb
    };
}

/** True if nobody has filled in any health yet (a brand new character). */
export function isHealthEmpty(health) {
    return Object.values(health).every(part => part.max <= 0);
}

/**
 * A part's health when its maximum changes. The damage it has taken stays the
 * same, and a destroyed part stays destroyed.
 */
function changeMaximum({ value, max }, newMax) {
    if (max > 0 && value <= 0) return { value, max: newMax };
    return { value: Math.min(newMax, Math.max(0, newMax - (max - value))), max: newMax };
}

/**
 * Lists the parts whose maximum doesn't match the stats.
 * Parts the creature doesn't have are left out.
 * @returns {{part: string, before: object, after: object}[]}
 */
export function getHealthChanges(actor, brawn = actor.system.abilities.brawn.value, resolve = actor.system.abilities.resolve.value) {
    const health = actor.system.hitLocations;
    const isNew = isHealthEmpty(health);
    return Object.entries(getHealthFromStats(brawn, resolve))
        .filter(([part, newMax]) => newMax > 0 && newMax !== health[part].max && (isNew || health[part].max > 0))
        .map(([part, newMax]) => ({
            part,
            before: { value: health[part].value, max: health[part].max },
            after: changeMaximum(health[part], newMax)
        }));
}

/** Turns that list into something actor.update() understands. */
export function toHealthUpdates(changes) {
    const updates = {};
    for (const { part, after } of changes) {
        updates[`system.hitLocations.${part}.value`] = after.value;
        updates[`system.hitLocations.${part}.max`] = after.max;
    }
    return updates;
}

/**
 * Runs just before a character is changed. If Brawn or Resolve is changing, the
 * health that came from it changes too. Health that someone typed in (so it
 * doesn't match the old stat) is left alone.
 */
export function updateHealthWithStats(actor, changes) {
    const newStats = changes.system?.abilities;
    if (actor.type !== "character" || !newStats) return;

    const [oldBrawn, oldResolve] = HEALTH_STATS.map(key => actor.system.abilities[key].value);
    const [brawn, resolve] = HEALTH_STATS.map(key => newStats[key]?.value ?? actor.system.abilities[key].value);
    if (brawn === oldBrawn && resolve === oldResolve) return;

    const oldHealth = getHealthFromStats(oldBrawn, oldResolve);
    const newHealth = getHealthFromStats(brawn, resolve);
    for (const [part, current] of Object.entries(actor.system.hitLocations)) {
        const newMax = newHealth[part];
        // Never drop to 0, because that would mean the part doesn't exist
        if (current.max <= 0 || current.max !== oldHealth[part] || newMax <= 0 || newMax === current.max) continue;

        // The same change may already be setting this part's health
        const typed = changes.system.hitLocations?.[part];
        if (typed?.max !== undefined && typed.max !== current.max) continue;

        foundry.utils.mergeObject(changes, {
            system: { hitLocations: { [part]: changeMaximum(current, newMax) } }
        });
    }
}

/** Asks first, then sets every body part's health from the stats. */
export async function setHealthFromStats(actor) {
    const changes = getHealthChanges(actor);
    if (changes.length === 0) return;

    const rows = changes.map(({ part, before, after }) => {
        const label = game.i18n.localize(`DUSTPERADOS.Actor.HitLocations.${part.charAt(0).toUpperCase()}${part.slice(1)}`);
        return `<li>${label}: ${before.value}/${before.max} becomes ${after.value}/${after.max}</li>`;
    });
    const confirmed = await foundry.applications.api.DialogV2.confirm({
        window: { title: "Set Health From Stats" },
        content: `<p>Arms and legs get half of Brawn. The body gets Resolve, and the head gets half of it.</p><ul>${rows.join("")}</ul>`,
        rejectClose: false,
        modal: true
    });
    if (confirmed) await actor.update(toHealthUpdates(changes));
}
