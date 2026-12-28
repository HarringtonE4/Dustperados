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
            await setIcon(actor, "luck", Math.max(value, 0));
            await setIcon(actor, "jinx", Math.max(-value, 0));
        } while (inProgress.get(actor.uuid));
    } finally {
        inProgress.delete(actor.uuid);
    }
}

/**
 * Shows, changes or removes one icon. Each number from 1 to 5 has its own
 * picture in the icons folder, such as icons/luck-3.svg.
 * @param {string} statusId   "luck" or "jinx"
 * @param {number} amount     the number to show, or 0 for no icon
 */
async function setIcon(actor, statusId, amount) {
    const existing = actor.effects.filter(effect => effect.statuses.has(statusId));

    if (amount === 0) {
        const ids = existing.map(effect => effect.id);
        if (ids.length > 0) await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
        return;
    }

    const look = {
        name: `${statusId === "luck" ? "Luck" : "Jinx"} ${amount}`,
        img: `systems/dustperados/icons/${statusId}-${amount}.svg`
    };
    if (existing.length === 0) {
        // showIcon 2 = always show it on the token (needed in Foundry 14)
        await actor.createEmbeddedDocuments("ActiveEffect", [{ ...look, statuses: [statusId], showIcon: 2 }]);
    } else if (existing[0].img !== look.img) {
        await existing[0].update(look);
    }
}
