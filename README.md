# Dustperados (Foundry VTT v14)

A Western-themed game system for Foundry VTT. Rolls use a **d20** with
**Luck/Jinx** and three **damage thresholds** (Graze / Hit / Crit).

## Install (Development)
1. Put this folder in your Foundry data folder under `Data/systems/dustperados`.
2. Start Foundry v14 and pick **Dustperados** as the game system.

## How the rules work in the system
- **Attack roll:** roll 1d20 and compare to the character's Graze / Hit / Crit numbers
  (defaults 7 / 14 / 20).
- **Luck / Jinx (-5 to +5):** slide the belt buckle on the sheet, or use + and -. Each point adds an extra d20. Luck keeps the highest die,
  Jinx keeps the lowest.
- **Damage:** after a Graze, Hit or Crit, click **Roll Damage** in chat. Graze = half damage
  (rounded up), Hit = normal, Crit = double. A hit location die rolls at the same time
  (Graze d6, Hit d8, Crit d10).
- **Apply Damage:** a button on the damage card takes the damage off the body part that was hit (no lower
  than 0). If that arm or leg is already destroyed, or the creature doesn't have that part, the damage goes to
  the body. Leftover damage from a hit that destroys an arm or leg goes to the body too. A head or body at 0 makes the target Dying. Undo Damage puts it all back. A GM must be online for players to use it on characters they don't own.
- **Initiative:** 1d20 + Quicks.
- **Distances:** everything is in yards, and one square on the map is 1 yard. New scenes start out that way.
- **Long shots:** each range band past a weapon's range adds 1 Jinx. A band is one more length of that range,
  so a Pistol (10) gets +1 from 11 to 20 yards and +2 from 21 to 30. With no target, nothing is added.
  A shotgun loses a damage die per band instead.
- **Thrown weapons:** after a melee weapon is thrown, it shows as Thrown on the sheet and can't be used until
  someone clicks Recover.
- **New characters:** while every ability is 0, a die to the left of the cards rolls 3d6 for each one
  and fills in the health.
- **Health:** each arm and leg has half of Brawn, the body has Resolve, and the head has half of Resolve (rounded
  up). It changes along with those stats, unless someone typed in a different number. A Set From Stats button
  appears when the numbers don't match. A maximum of 0 means the creature doesn't have that part.
- **Rearranging stats:** after rolling, drag one card onto another to swap them. Finish Character ends that.
  It first needs a name, Male or Female, and Right- or Left-handed,
  which then lock too. The GM can reopen a finished character with the small lock under its name.
- **Movement:** half of Quicks, rounded up (shown on the sheet), less 2 while wearing a backpack with something in it
  (but never below 1).
- **Inventory tab:** every item takes up squares (a pistol 2 by 3, a rifle 5 by 3, a knife 3 by 1). Items lie in a
  hand, a holster (2 by 3), the belt or a bandoleer (4 by 1), the backpack (10 by 6) or the saddlebags (6 by 6).
  Drag to move, right-click to turn. The backpack can be dropped. Items that don't fit are shown on the ground.
- **Holsters and bandoleers:** the belt and one holster are free. A second holster and each bandoleer (up to 2) take
  1 off Quicks while worn, which also counts for initiative and Movement.
- **Hands:** each character is right- or left-handed. The dominant hand is the **Main hand**.
  Attacking with the **Off hand** adds +1 Jinx. Two-handed weapons use both hands.
- **Ammo:** weapons have Shots Loaded, Max Shots (0 = no ammo needed) and a Reload Amount.
  Each attack uses 1 shot. A weapon at 0 shots cannot attack until reloaded.
- **Attacks:** a Main Attack and an Off Attack button appear for each hand holding a weapon.
- **Melee and Ranged:** tick one or both on a weapon. With both (a knife you can throw), the game asks
  how you are attacking. Melee never uses ammo.
- **Gun Stock:** a weapon with gun stock damage (Rifle, Shotgun) gets a Gun Stock button. It is a melee
  attack that uses no ammo.
- **Fists:** with no weapon in either hand, a Fist Attack button appears (1d4 damage, melee).
- **Damage box:** plain dice, such as `1d6`. No ready-made weapon adds an ability to its damage, but a
  homemade one can, such as `1d6 + Brawn`.
- **Special Rules:** a note on each weapon shows in chat as a reminder. The boxes under it are applied
  by the game: +1 Jinx when thrown, +1 Jinx or no attack if the target is in melee
  (within 1 yard on the map; with no target, it is assumed not to be), a longest range,
  and the shotgun rule (one damage die fewer for each range band past the first, and damage split
  between the part that was hit and the body, which takes the extra point).
- **No damage:** leave the Damage box empty (a lasso) to roll only where it hits.
- **Reload:** the reload button next to a weapon restores shots and
  announces in chat that the player used an action.
- **Cover:** target an enemy before clicking **Roll Damage**. If the body part roll lands on a
  number their cover blocks, the shot hits the cover and does no damage. Left Cover blocks 1, 2, 5.
  Right Cover blocks 3, 4, 6. Low Cover blocks 1 to 4. Several covers add together.
  Cover only stops ranged attacks. Melee attacks and fists ignore it.
- **Dual-Wield shot:** with a one-handed weapon in each hand, one action fires both.
  The main hand shot gets +1 Jinx, the off hand shot gets +2 Jinx.

The same rules, in simple terms and with links, are in the game: open the **Rules** compendium.

## Folder map
- `system.json` – the system's "ID card" that Foundry reads first
- `module/dustperados.js` – startup code
- `module/chat-damage.js` – the Roll Damage chat button and hit locations
- `module/apply-damage.js` – the Apply Damage and Undo buttons
- `module/combat-actions.js` – attack, reload and Dual-Wield rules
- `module/roll-abilities.js` – the die that rolls a new character's abilities
- `module/carry.js` – the inventory: item sizes, places, holsters and the backpack
- `module/health.js` – works out health from Brawn and Resolve
- `module/luck-jinx.js` – keeps the Luck/Jinx icon matching the number
- `module/weapon-rules.js` – the special rules checked before a ranged attack
- `module/damage-text.js` – turns `1d6 + Brawn` into something Foundry can roll
- `module/sheets/` – the character and item sheet code
- `module/data/` – what information each character / item stores
- `templates/` – the layout (HTML) of the sheets
- `css/actor-sheet.css` – the look of the character sheet
- `css/dustperados.css` – the look of item windows and chat cards
- `fonts/` – the two fonts on the character sheet (free to share, see the OFL files beside them)
- `icons/` – pictures for items, characters and status effects, and the drawings on the character sheet (`icons/sheet`) and items on the Inventory tab (`icons/carry`) (see `icons/CREDITS.md`)
- `packs/` – the linked rules journal, and the ready-made weapons, equipment and sample characters
- `packs-source/` – the same things as readable text, used to build `packs/`
- `lang/en.json` – English text

## License
MIT. See `license.txt`.