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
