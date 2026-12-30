// Dustperados/module/carry.js
//
// Carrying things. Every item takes up squares, such as 2 by 3 for a pistol, and
// lies in one place: a hand, a holster, the belt, a bandoleer, the backpack or
// the saddlebags. The Inventory tab of the character sheet shows all of it.
//
// Weapons in hand are saved on the character (system.equipped). Everything else
// is saved on the item (system.carry). An item with no saved place, or one that
// no longer fits there, is packed into the first free squares. If there are
// none, it lies on the ground.

import { getSlotKeys } from "./combat-actions.js";

/* ------------------------------------------------------------------ */
/*  Numbers to change here                                             */
/* ------------------------------------------------------------------ */

/** Every place with squares: how many across and down, and what it holds. */
export const PLACES = {
    holster1: { columns: 2, rows: 3, holds: "holster" },
    holster2: { columns: 2, rows: 3, holds: "holster" },
    belt: { columns: 4, rows: 1, holds: "belt" },
    bandoleer1: { columns: 4, rows: 1, holds: "belt" },
    bandoleer2: { columns: 4, rows: 1, holds: "belt" },
    backpack: { columns: 10, rows: 6, holds: "all" },
    saddlebags: { columns: 6, rows: 6, holds: "all" }
};

/** Movement lost while wearing a backpack with something in it. */
export const BACKPACK_SLOWDOWN = 2;

/** Everyone gets this many holsters for free. Each one after that costs 1 Quicks. */
const FREE_HOLSTERS = 1;

/** Squares across and down for the ready-made items. */
const ITEM_SIZES = {
    // Weapons
    "Pistol": [2, 3], "Rifle": [5, 3], "Derringer": [2, 2], "Shotgun": [5, 2], "Bow": [3, 3],
    "Whip": [2, 2], "Lasso": [2, 2], "Knife": [3, 1], "Saber": [5, 1], "Tomahawk": [2, 3],
    "Spear": [6, 1], "Club or Improvised Weapon": [4, 1],
    // Equipment
    "Bag/Sack": [2, 2], "Bedroll": [3, 2], "Binoculars": [2, 1], "Branding Iron": [3, 1], "Canteen": [2, 2],
    "Cards (Deck)": [1, 1], "Compass": [1, 1], "Crowbar": [3, 1], "Cooking Gear": [3, 3], "Mess Kit": [2, 1],
    "Fire Starter Kit": [1, 1], "Fishing Line and Hooks": [1, 1], "Flask": [1, 2], "Gold Pan": [2, 2],
    "Grappling Hook": [2, 2], "Gun Oil": [1, 1], "Gunpowder": [1, 1], "Hacksaw": [3, 1], "Hammer": [2, 1], "Nails": [1, 1],
    "Handcuffs": [2, 1], "Hardtack": [1, 1], "Horseshoes": [2, 2], "Lantern": [2, 2], "Laudanum": [1, 1],
    "Lockpicks": [1, 1], "Magnifying Glass": [1, 1], "Map": [1, 1], "Matches": [1, 1], "Mortar and Pestle": [2, 2],
    "Oil Skin": [1, 1], "Oil Lamp": [2, 2], "Paper (and Pencil)": [1, 1], "Pickaxe": [3, 3], "Pocket Watch": [1, 1],
    "Rope (15 yards)": [2, 2], "Saddle": [4, 4], "Saddlebags": [3, 2], "Shovel": [5, 1], "Spittoon": [2, 2],
    "Stethoscope": [2, 1], "Tent": [4, 3], "Tobacco Pouch": [1, 1], "Wanted Poster": [1, 1], "Whistle": [1, 1],
    "Wire Cutters": [3, 1], "Bandages": [1, 1], "Doctor's Bag": [3, 2], "Box of Bullets": [1, 1], "Holster": [2, 2],
    "Whiskey": [1, 2], "Spyglass": [2, 1], "Western Hat": [2, 2], "Bandana": [1, 1], "Sheriff's Badge": [1, 1],
    // No longer in the compendium, but older characters may still have them
    "Hammer (and Nails)": [2, 2], "Rope (17 yards)": [2, 2]
};

/** The old small Knife, a tool that is no longer in the compendium. It shares its name with the weapon. */
const TOOL_KNIFE_SIZE = [2, 1];

/* ------------------------------------------------------------------ */
/*  About one item                                                     */
/* ------------------------------------------------------------------ */

/** The ready-made size, or a guess for homemade items. */
function guessSize(item) {
    const { hands, melee, weight = 0 } = item.system;
    if (item.type === "equipment" && item.name === "Knife") return TOOL_KNIFE_SIZE;
    if (Object.hasOwn(ITEM_SIZES, item.name)) return ITEM_SIZES[item.name];

    if (item.type === "weapon") {
        if (hands === "two") return ITEM_SIZES.Rifle;
        return melee ? ITEM_SIZES.Knife : ITEM_SIZES.Pistol;
    }
    if (weight <= 1) return [1, 1];
    if (weight <= 5) return [2, 2];
    return weight <= 15 ? [3, 3] : [4, 4];
}

/** How many squares an item takes: { width, height }. */
export function getItemSize(item) {
    const [width, height] = guessSize(item);
    return { width: item.system.size?.width ?? width, height: item.system.size?.height ?? height };
}

/** Can it go in a holster? Pistols, derringers and knives can. */
export function fitsHolster(item) {
    if (typeof item.system.fits?.holster === "boolean") return item.system.fits.holster;
    if (item.type !== "weapon" || item.system.hands !== "one") return false;
    const { width, height } = getItemSize(item);
    return /pistol|revolver|derringer|knife/i.test(item.name) || (item.system.ammo?.max > 0 && width <= 2 && height <= 3);
}

/** Can it go on the belt or a bandoleer? Bullets and knives can. */
export function fitsBelt(item) {
    if (typeof item.system.fits?.belt === "boolean") return item.system.fits.belt;
    return /knife|bullet|cartridge|shotgun shell|\bammo\b/i.test(item.name);
}

/* ------------------------------------------------------------------ */
/*  About one character                                                */
/* ------------------------------------------------------------------ */

/** Quicks lost to extra gear: the second holster, and every bandoleer. */
export function getGearCost(system) {
    return Math.max(0, system.gear.holsters - FREE_HOLSTERS) + system.gear.bandoleers;
}

/** Is the character wearing this holster, bandoleer or bag at all? */
export function hasPlace(system, place) {
    if (place === "holster2") return system.gear.holsters >= 2;
    if (place === "bandoleer1") return system.gear.bandoleers >= 1;
    if (place === "bandoleer2") return system.gear.bandoleers >= 2;
    return Object.hasOwn(PLACES, place);
}

/** The name of a place, such as "Left Holster". With one holster, it's just "Holster". */
export function getPlaceName(system, place) {
    if (place === "holster1" && system.gear.holsters < 2) return game.i18n.localize("DUSTPERADOS.Carry.Holster");
    return game.i18n.localize(`DUSTPERADOS.Carry.${place.charAt(0).toUpperCase()}${place.slice(1)}`);
}

const HANDS = ["leftHand", "rightHand"];

/** The ids of the items in hand. */
const getHeldIds = system => new Set(HANDS.map(hand => system.equipped[hand]).filter(Boolean));

/**
 * Where everything is.
 * @returns {{spots: Map<string, object>, ground: string[]}}
 *   spots   item id → { place, x, y, turned, width, height } (already turned)
 *   ground  ids of items that fit nowhere, or that were thrown
 *   Weapons in hand are in neither.
 */
export function getLayout(actor) {
    const system = actor.system;
    const layout = { spots: new Map(), ground: [] };
    const held = getHeldIds(system);
    const unplaced = [];

    const items = Array.from(actor.items).filter(item => !held.has(item.id)).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
    for (const item of items) {
        if (item.system.thrown) {
            layout.ground.push(item.id);
            continue;
        }
        const saved = getSavedSpot(item);
        // A dropped backpack still holds what was in it
        if (saved && !findProblem(actor, layout, item, saved, { ignoreDropped: true })) layout.spots.set(item.id, saved);
        else unplaced.push(item);
    }
    for (const item of unplaced) {
        const spot = findSpot(actor, layout, item, ["backpack", "saddlebags"]);
        if (spot) layout.spots.set(item.id, spot);
        else layout.ground.push(item.id);
    }
    return layout;
}

/** Makes a spot, with the width and height swapped if the item is turned. */
export function makeSpot(item, place, x, y, turned) {
    const { width, height } = getItemSize(item);
    return { place, x, y, turned, width: turned ? height : width, height: turned ? width : height };
}

function getSavedSpot(item) {
    const { place, x, y, turned } = item.system.carry ?? {};
    return place ? makeSpot(item, place, x, y, turned) : null;
}

/** Do two spots share a square? */
function overlaps(a, b) {
    return a.place === b.place
        && a.x < b.x + b.width && b.x < a.x + a.width
        && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * Says in plain words why an item can't go in a spot. Empty text means it can.
 */
export function findProblem(actor, layout, item, spot, { ignoreDropped = false } = {}) {
    const place = PLACES[spot.place];
    if (!place || !hasPlace(actor.system, spot.place)) return "You aren't wearing that.";
    if (spot.place === "backpack" && actor.system.gear.backpackDropped && !ignoreDropped) {
        return "The backpack is on the ground. Pick it up first.";
    }
    if (place.holds === "holster" && !fitsHolster(item)) return `${item.name} doesn't go in a holster. Pistols and knives do.`;
    if (place.holds === "belt" && !fitsBelt(item)) return `${item.name} doesn't go on a belt or bandoleer. Bullets and knives do.`;
    if (spot.x < 0 || spot.y < 0 || spot.x + spot.width > place.columns || spot.y + spot.height > place.rows) {
        return `${item.name} doesn't fit there.`;
    }
    for (const [id, other] of layout.spots) {
        if (id !== item.id && overlaps(spot, other)) return `${actor.items.get(id)?.name ?? "Something"} is in the way.`;
    }
    return "";
}

/** The first free spot in any of these places, turning the item if needed. */
export function findSpot(actor, layout, item, places) {
    for (const place of places) {
        if (!hasPlace(actor.system, place)) continue;
        for (const turned of [false, true]) {
            for (let y = 0; y < PLACES[place].rows; y++) {
                for (let x = 0; x < PLACES[place].columns; x++) {
                    const spot = makeSpot(item, place, x, y, turned);
                    if (!findProblem(actor, layout, item, spot)) return spot;
                }
            }
        }
    }
    return null;
}

/** How many squares of a place are taken. */
export function countUsedSquares(layout, place) {
    let used = 0;
    for (const spot of layout.spots.values()) {
        if (spot.place === place) used += spot.width * spot.height;
    }
    return used;
}

/** Movement: half of Quicks, rounded up. A backpack with something in it slows you, but never below 1. */
export function getMovement(actor, quicks) {
    const isSlowed = !actor.system.gear.backpackDropped && countUsedSquares(getLayout(actor), "backpack") > 0;
    const movement = Math.max(0, Math.ceil(quicks / 2));
    return isSlowed ? Math.max(Math.min(movement, 1), movement - BACKPACK_SLOWDOWN) : movement;
}

/* ------------------------------------------------------------------ */
/*  Moving things                                                      */
/* ------------------------------------------------------------------ */

/**
 * Saves where everything is, and any change to the character that goes with it.
 * Items that were packed automatically get their place saved here too, so they
 * don't shift around later.
 */
async function saveLayout(actor, layout, actorChanges = null) {
    const updates = [];
    for (const [id, { place, x, y, turned }] of layout.spots) {
        const saved = actor.items.get(id).system.carry;
        if (saved.place !== place || saved.x !== x || saved.y !== y || saved.turned !== turned) {
            updates.push({ _id: id, "system.carry": { place, x, y, turned } });
        }
    }
    // Draw the sheet once, after the last change
    if (updates.length > 0) await actor.updateEmbeddedDocuments("Item", updates, { render: !actorChanges });
    if (actorChanges) await actor.update(actorChanges);
}

/** The change that takes an item out of whichever hands hold it. */
function emptyHands(actor, id) {
    const changes = {};
    for (const hand of HANDS) {
        if (actor.system.equipped[hand] === id) changes[`system.equipped.${hand}`] = "";
    }
    return Object.keys(changes).length > 0 ? changes : null;
}

/** Puts an item in a spot. Warns and does nothing if it can't go there. */
export async function moveItem(actor, item, spot) {
    if (item.system.thrown) return ui.notifications.warn(`${item.name} was thrown. Click Recover to pick it up first.`);
    const layout = getLayout(actor);
    const from = layout.spots.get(item.id);
    if (from?.place === "backpack" && actor.system.gear.backpackDropped) {
        return ui.notifications.warn("The backpack is on the ground. Pick it up first.");
    }
    const problem = findProblem(actor, layout, item, spot);
    if (problem) return ui.notifications.warn(problem);

    layout.spots.set(item.id, spot);
    await saveLayout(actor, layout, emptyHands(actor, item.id));
}

/** Turns an item on its side, moving it a little if it has to. */
export async function turnItem(actor, item) {
    const layout = getLayout(actor);
    const from = layout.spots.get(item.id);
    if (!from) return;
    if (from.place === "backpack" && actor.system.gear.backpackDropped) {
        return ui.notifications.warn("The backpack is on the ground. Pick it up first.");
    }

    // Try the same corner first, then squares farther and farther away
    const tries = [];
    for (let x = 0; x < PLACES[from.place].columns; x++) {
        for (let y = 0; y < PLACES[from.place].rows; y++) {
            tries.push({ x, y, distance: Math.hypot(x - from.x, y - from.y) });
        }
    }
    tries.sort((a, b) => a.distance - b.distance);
    for (const { x, y } of tries) {
        const spot = makeSpot(item, from.place, x, y, !from.turned);
        if (findProblem(actor, layout, item, spot)) continue;
        layout.spots.set(item.id, spot);
        return saveLayout(actor, layout);
    }
    ui.notifications.warn(`There is no room to turn ${item.name} there.`);
}

/**
 * Finds a place for a weapon that leaves a hand: where it was before, then a
 * holster, the belt or a bandoleer, then a bag. Otherwise it lands on the ground.
 */
function putInLayout(actor, layout, item) {
    if (item.system.thrown) return; // it's lying wherever it was thrown
    const before = getSavedSpot(item);
    const spot = before && !findProblem(actor, layout, item, before) ? before : findSpot(actor, layout, item, Object.keys(PLACES));
    if (spot) layout.spots.set(item.id, spot);
    else ui.notifications.warn(`There is no room for ${item.name}, so it's on the ground.`);
}

/** Puts a weapon in hand away. */
export async function putAway(actor, item) {
    const changes = emptyHands(actor, item.id);
    if (!changes) return;
    const layout = getLayout(actor);
    putInLayout(actor, layout, item);
    await saveLayout(actor, layout, changes);
}

/**
 * Takes a weapon in hand. A two-handed weapon uses both hands. Whatever the
 * hand was holding is put away, or swaps hands with the new weapon.
 * @param {string} hand   "leftHand" or "rightHand"
 */
export async function holdWeapon(actor, item, hand) {
    if (item.type !== "weapon") return ui.notifications.warn("Only weapons can be held in a hand slot.");
    const { equipped, gear } = actor.system;
    const wasHeld = getHeldIds(actor.system);
    if (!wasHeld.has(item.id) && item.system.thrown) {
        return ui.notifications.warn(`${item.name} was thrown. Click Recover to pick it up first.`);
    }

    const layout = getLayout(actor);
    if (layout.spots.get(item.id)?.place === "backpack" && gear.backpackDropped) {
        return ui.notifications.warn("The backpack is on the ground. Pick it up first.");
    }

    const other = hand === "leftHand" ? "rightHand" : "leftHand";
    const next = { [hand]: item.id, [other]: equipped[other] };
    if (item.system.hands === "two") next[other] = item.id;
    else if (equipped[other] === item.id) next[other] = equipped[hand] === item.id ? "" : equipped[hand];
    else if (equipped[other] === equipped[hand]) next[other] = ""; // a two-handed weapon was put away

    // Leaving the holster makes room for what was in the hand
    if (layout.spots.has(item.id)) {
        await saveLayout(actor, layout, {}); // remember where it came from
        layout.spots.delete(item.id);
    }
    layout.ground = layout.ground.filter(id => id !== item.id);
    for (const id of wasHeld) {
        const old = actor.items.get(id);
        if (old && id !== next.leftHand && id !== next.rightHand) putInLayout(actor, layout, old);
    }
    await saveLayout(actor, layout, {
        "system.equipped.leftHand": next.leftHand,
        "system.equipped.rightHand": next.rightHand
    });
}

/** Can this weapon be drawn without putting another one away? Returns the free hand, or null. */
export function getFreeHand(actor, item) {
    const { main, off } = getSlotKeys(actor);
    // A thrown weapon isn't in the hand any more
    const isFree = hand => {
        const held = actor.items.get(actor.system.equipped[hand]);
        return !held || held.system.thrown;
    };
    if (item.system.hands === "two") return isFree(main) && isFree(off) ? main : null;
    return [main, off].find(isFree) ?? null;
}

/** The Draw button: takes a weapon in a free hand. */
export async function drawWeapon(actor, item) {
    const hand = getFreeHand(actor, item);
    if (!hand) return ui.notifications.warn("Your hands are full. Put something away first.");
    await holdWeapon(actor, item, hand);
}

/** Changes how many holsters or bandoleers are worn. What they held goes in the backpack. */
export async function wearGear(actor, holsters, bandoleers) {
    const { gear } = actor.system;
    const layout = getLayout(actor);
    const gone = [holsters < 2 && "holster2", bandoleers < 1 && "bandoleer1", bandoleers < 2 && "bandoleer2"].filter(Boolean);

    for (const [id, spot] of Array.from(layout.spots)) {
        if (!gone.includes(spot.place)) continue;
        const item = actor.items.get(id);
        layout.spots.delete(id);
        const newSpot = findSpot(actor, layout, item, ["backpack"]);
        if (!newSpot) {
            return ui.notifications.warn(gear.backpackDropped
                ? "Empty it first. Your backpack is on the ground."
                : "Empty it first. There is no room in your backpack.");
        }
        layout.spots.set(id, newSpot);
    }
    await saveLayout(actor, layout, { "system.gear.holsters": holsters, "system.gear.bandoleers": bandoleers });
}

/** Drops the backpack with everything in it, or picks it up again. */
export async function toggleBackpack(actor) {
    await saveLayout(actor, getLayout(actor), { "system.gear.backpackDropped": !actor.system.gear.backpackDropped });
}
