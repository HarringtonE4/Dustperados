// Dustperados/module/luck-jinx.js
//
// Keeps the Luck / Jinx icon on a character's token matching the number on
// the character sheet.

/** Characters whose icon is being updated, and whether to check them again. */
const inProgress = new Map();

/**
 * Turns the Luck and Jinx icons on or off to match the character's number.
 * If the number changes while this is still working (quick clicks on + and -),
 * it checks again at the end, so the icon always matches the latest number.
 */
export async function updateLuckJinxIcon(actor) {
    if (inProgress.has(actor.uuid)) {
        inProgress.set(actor.uuid, true); // ask for one more check
        return;
    }

    try {
        do {
            inProgress.set(actor.uuid, false);
            const value = actor.system.condition.luckjinx;
            await setIcon(actor, "luck", value > 0);
            await setIcon(actor, "jinx", value < 0);
        } while (inProgress.get(actor.uuid));
    } finally {
        inProgress.delete(actor.uuid);
    }
}

/** Turns one status icon on or off, if it isn't already right. */
async function setIcon(actor, statusId, active) {
    if (actor.statuses.has(statusId) === active) return;
    await actor.toggleStatusEffect(statusId, { active });
}
