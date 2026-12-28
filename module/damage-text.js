// Dustperados/module/damage-text.js
//
// Lets a weapon's Damage box use plain words, such as "1d6 + Brawn".
// Foundry itself needs the longer code "@abilities.brawn.value", so these
// two helpers swap between them.

const ABILITIES = ["Brawn", "Quickness", "Resolve", "Charm", "Wits"];

/** Turns the code into plain words: "1d6 + @abilities.brawn.value" → "1d6 + Brawn" */
export function tidyDamage(text) {
    let result = String(text ?? "");
    for (const name of ABILITIES) {
        result = result.replace(new RegExp(`@abilities\\.${name}\\.value\\b`, "gi"), name);
    }
    return result;
}

/** Turns plain words back into code Foundry can roll: "1d6 + Brawn" → "1d6 + @abilities.brawn.value" */
export function damageToFormula(text) {
    let result = tidyDamage(text);
    for (const name of ABILITIES) {
        result = result.replace(new RegExp(`(?<![@.\\w])${name}\\b`, "gi"), `@abilities.${name.toLowerCase()}.value`);
    }
    return result;
}

/** Plain words with the character's numbers: "1d6 + Brawn" → "1d6 + Brawn (2)" */
export function describeDamage(text, actor) {
    let result = tidyDamage(text);
    for (const name of ABILITIES) {
        const value = actor?.system.abilities[name.toLowerCase()]?.value ?? 0;
        result = result.replace(new RegExp(`(?<![@.\\w])${name}\\b`, "gi"), `${name} (${value})`);
    }
    return result;
}

/** How many dice the damage starts with: "4d4" → 4, "d6 + 1" → 1, "5" → 0 */
export function countDamageDice(text) {
    const match = String(text ?? "").match(/^\s*(\d*)d\d+/i);
    if (!match) return 0;
    return match[1] === "" ? 1 : Number(match[1]);
}

/** Takes dice off the start of the damage: ("4d4", 1) → "3d4" */
export function removeDamageDice(text, amount) {
    const count = Math.max(0, countDamageDice(text) - amount);
    return String(text ?? "").replace(/^(\s*)\d*(?=d\d+)/i, `$1${count}`);
}
