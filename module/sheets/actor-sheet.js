// Dustperados/module/sheets/actor-sheet.js

import { getSlotKeys, canDualWield, attack, reload, dualWield } from "../combat-actions.js";

/**
 * Cover rules. Each cover lists the hit location die results it blocks.
 * To change a rule later, just edit the numbers here.
 */
const COVER_RULES = {
    leftCover:  { label: "Left Cover",  blocks: [1, 2, 5] },
    rightCover: { label: "Right Cover", blocks: [3, 4, 6] },
    lowCover:   { label: "Low Cover",   blocks: [1, 2, 3, 4] }
};

export class DustperadosActorSheet extends ActorSheet {

    /** @override */
    static get defaultOptions() {
        return foundry.utils.mergeObject(super.defaultOptions, {
            classes: ["dustperados", "sheet", "actor"],
            template: "systems/dustperados/templates/actor-sheet.html",
            width: 720,
            height: 800,
            // Tell Foundry which rows can be dragged. Foundry then handles
            // dragging items around and dropping new items onto the sheet.
            dragDrop: [{ dragSelector: ".item-list .item", dropSelector: null }]
        });
    }

    /** @override */
    getData() {
        const context = super.getData();
        context.system = this.actor.system;

        // Build the two hand slots (Main first, then Off) for the template
        const { main, off } = getSlotKeys(this.actor);
        const equipped = this.actor.system.equipped;
        const twoHandedLock = !!equipped[main] && equipped[main] === equipped[off];
        context.equippedSlots = [
            this._buildSlot(main, "main", false),
            this._buildSlot(off, "off", twoHandedLock)
        ];

        // Show the Dual-Wield button only when it can be used
        context.canDualWield = canDualWield(this.actor);
        return context;
    }

    /**
     * Collects what the template needs to draw one hand slot.
     * @param {string} key    "leftHand" or "rightHand"
     * @param {string} role   "main" or "off"
     * @param {boolean} locked   true if a two-handed weapon blocks this slot
     */
    _buildSlot(key, role, locked) {
        const itemId = this.actor.system.equipped[key];
        const item = itemId ? this.actor.items.get(itemId) : null;

        return {
            key,
            role,
            label: game.i18n.localize(role === "main" ? "DUSTPERADOS.Equipped.MainHand" : "DUSTPERADOS.Equipped.OffHand"),
            attackLabel: game.i18n.localize(role === "main" ? "DUSTPERADOS.Equipped.MainAttack" : "DUSTPERADOS.Equipped.OffAttack"),
            locked,
            // A locked slot shows no weapon (the two-hander is shown in the main slot)
            item: item && !locked ? {
                id: item.id,
                name: item.name,
                img: item.img,
                damage: item.system.damage,
                range: item.system.range,
                usesAmmo: item.system.ammo?.max > 0,
                ammoValue: item.system.ammo?.value,
                ammoMax: item.system.ammo?.max
            } : null
        };
    }

    /** @override */
    activateListeners(html) {
        super.activateListeners(html);
        if (!this.options.editable) return;

        // Action Bar (Luck/Jinx) Button Listeners
        html.find('.luck-jinx-btn').on('click', this._onActionBarClick.bind(this));

        // Item Management Listeners
        html.find('.item-edit').on('click', this._onItemEdit.bind(this));
        html.find('.item-delete').on('click', this._onItemDelete.bind(this));
        html.find('.attack-btn').on('click', this._onSlotAttack.bind(this));
        html.find('.item-reload').on('click', this._onItemReload.bind(this));
        html.find('.dual-wield-btn').on('click', this._onDualWield.bind(this));
        html.find('.item-equip').on('click', this._onItemEquip.bind(this));
        html.find('.equipped-unequip').on('click', this._onUnequip.bind(this));

        // Equipped slot drag-and-drop
        html.find('.equipped-slot').on('dragover', this._onEquippedSlotDragOver.bind(this));
        html.find('.equipped-slot').on('dragleave', this._onEquippedSlotDragLeave.bind(this));
        html.find('.equipped-slot').on('drop', this._onEquippedSlotDrop.bind(this));
    }

    /**
     * Handle editing an existing Item.
     */
    _onItemEdit(event) {
        event.preventDefault();
        const itemId = event.currentTarget.closest(".item").dataset.itemId;
        const item = this.actor.items.get(itemId);
        item.sheet.render(true);
    }

    /**
     * Handle deleting an existing Item (asks "are you sure?" first).
     */
    async _onItemDelete(event) {
        event.preventDefault();
        const itemId = event.currentTarget.closest(".item").dataset.itemId;

        const confirmed = await foundry.applications.api.DialogV2.confirm({
            window: { title: "Confirm Deletion" },
            content: "<p>Are you sure you want to delete this item?</p>",
            rejectClose: false,
            modal: true
        });

        if (confirmed) {
            await this.actor.deleteEmbeddedDocuments("Item", [itemId]);
        }
    }

    /**
     * When the attacker has targeted more than one token, ask which one
     * this shot is aimed at. Returns the chosen token, or null if cancelled.
     * @param {Token[]} targets
     * @private
     */
    async _chooseTarget(targets) {
        const buttons = targets.map(t => ({
            action: t.id,
            label: t.name,
            callback: () => t
        }));
        return foundry.applications.api.DialogV2.wait({
            window: { title: "Choose Target" },
            content: "<p>Which target is this shot aimed at?</p>",
            buttons: buttons,
            rejectClose: false
        });
    }
    
    /**
     * Handle clicking the equip button on a weapon inventory row.
     * Two-handed weapons fill both slots with the same item ID.
     * One-handed weapons cycle: unequipped → main hand → off hand → unequipped.
     */
    async _onDamageRoll(event) {
        event.preventDefault();
        const button = event.currentTarget;
        const itemId = button.dataset.itemId;
        const damageType = button.dataset.damageType;
        const weaponDamage = button.dataset.weaponDamage;

        const item = this.actor.items.get(itemId);
        if (!item) return;

        // NEW: Work out who is being shot at.
        // 0 targets = no cover check, 1 target = use it, 2+ targets = ask.
        let target = null;
        const targets = Array.from(game.user.targets);
        if (targets.length === 1) {
            target = targets[0];
        } else if (targets.length > 1) {
            target = await this._chooseTarget(targets);
            if (!target) return; // The player closed the pop-up, so cancel the roll
        }

        // Determine the hit location die size for this result type
        let locationDie;
        if (damageType === "graze")     locationDie = "1d6";
        else if (damageType === "hit")  locationDie = "1d8";
        else if (damageType === "crit") locationDie = "1d10";

        const combinedRoll = await new Roll(`${weaponDamage} + ${locationDie}`).evaluate();

        const terms = combinedRoll.terms;
        const locationTerm = terms[terms.length - 1];
        const hitLocResult = locationTerm.total;
        const hitLocation  = this._getHitLocation(hitLocResult);

        // NEW: Check whether the target has a cover that blocks this location roll
        let blockingCovers = [];
        if (target?.actor) {
            blockingCovers = Object.entries(COVER_RULES)
                .filter(([statusId, rule]) =>
                    target.actor.statuses.has(statusId) && rule.blocks.includes(hitLocResult))
                .map(([statusId, rule]) => rule.label);
        }
        const targetText = target ? ` → ${target.name}` : "";

        // NEW: If cover blocks the shot, show a "hit the cover" message and stop here
        if (blockingCovers.length > 0) {
            const coverFlavorText = `
                <div class="dustperados-damage-roll">
                    <h3>${item.name} - Hit Location${targetText}</h3>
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
            combinedRoll.toMessage({
                speaker: ChatMessage.getSpeaker({ actor: this.actor }),
                flavor: coverFlavorText
            });
            return;
        }

        // ---- Normal damage (no cover in the way), same as before ----
        const baseDamage = combinedRoll.total - hitLocResult;

        let finalDamage;
        let modifierText;
        let calculationText;

        if (damageType === "graze") {
            finalDamage     = Math.ceil(baseDamage / 2);
            modifierText    = "Graze (÷2, round up)";
            calculationText = `${baseDamage} ÷ 2 = ${finalDamage}`;
        } else if (damageType === "hit") {
            finalDamage     = baseDamage;
            modifierText    = "Hit (normal damage)";
            calculationText = `${baseDamage}`;
        } else if (damageType === "crit") {
            finalDamage     = baseDamage * 2;
            modifierText    = "Critical (×2)";
            calculationText = `${baseDamage} × 2 = ${finalDamage}`;
        }

        const damageFlavorText = `
            <div class="dustperados-damage-roll">
                <h3>${item.name} - Damage &amp; Hit Location${targetText}</h3>

                <div class="damage-calculation">
                    <div><strong>Base Roll:</strong> ${weaponDamage} = ${baseDamage}</div>
                    <div><strong>Modifier:</strong> ${modifierText}</div>
                    <div class="calculation">${calculationText}</div>
                </div>
                <div class="final-damage">
                    <strong>💥 Final Damage: ${finalDamage}</strong>
                </div>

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

        combinedRoll.toMessage({
            speaker: ChatMessage.getSpeaker({ actor: this.actor }),
            flavor: damageFlavorText
        });
    }
    async _onItemEquip(event) {
        event.preventDefault();
        const itemId = event.currentTarget.dataset.itemId;
        const item = this.actor.items.get(itemId);
        if (!item || item.type !== "weapon") return;

        const { main, off } = getSlotKeys(this.actor);
        const equipped = this.actor.system.equipped;
        const mainId = equipped[main];
        const offId = equipped[off];

        // Small helper: set what's in the main hand and the off hand
        const setSlots = (newMain, newOff) => this.actor.update({
            [`system.equipped.${main}`]: newMain,
            [`system.equipped.${off}`]: newOff
        });

        const inMain = mainId === itemId;
        const inOff = offId === itemId;
        const lockedByTwoHander = !!mainId && mainId === offId;

        if (item.system.hands === "two") {
            if (inMain && inOff) {
                await setSlots("", "");          // already two-handed: unequip
            } else {
                await setSlots(itemId, itemId);  // use both hands
            }
        } else if (inMain && inOff) {
            await setSlots("", "");              // safety: clear both
        } else if (inMain) {
            await setSlots(offId, itemId);       // main → off (swap with whatever was in the off hand)
        } else if (inOff) {
            await setSlots(mainId, "");          // off → unequipped
        } else if (!mainId || lockedByTwoHander) {
            await setSlots(itemId, lockedByTwoHander ? "" : offId);  // take the main hand
        } else if (!offId) {
            await setSlots(mainId, itemId);      // take the free off hand
        } else {
            await setSlots(itemId, offId);       // both busy: replace main hand
        }
    }

    /**
     * Handle clicking the × button on an equipped weapon slot to unequip it.
     * If the slot holds a two-handed weapon (both slots same ID), clears both.
     */
    async _onUnequip(event) {
        event.preventDefault();
        const slot = event.currentTarget.dataset.slot;
        const { leftHand, rightHand } = this.actor.system.equipped;

        // If both slots share the same ID it is a two-handed weapon — clear both
        if (leftHand && leftHand === rightHand) {
            await this.actor.update({ "system.equipped.leftHand": "", "system.equipped.rightHand": "" });
        } else {
            await this.actor.update({ [`system.equipped.${slot}`]: "" });
        }
    }

    /**
     * Allow dragging over an equipped weapon slot (highlights it).
     */
    _onEquippedSlotDragOver(event) {
        event.preventDefault();
        event.originalEvent.dataTransfer.dropEffect = "move";
        event.currentTarget.classList.add("drag-over");
    }

    /**
     * Remove the highlight when the drag moves away.
     */
    _onEquippedSlotDragLeave(event) {
        event.currentTarget.classList.remove("drag-over");
    }

    /**
     * Handle dropping a weapon from the inventory onto an equipped slot.
     */
    async _onEquippedSlotDrop(event) {
        event.preventDefault();
        // Stop Foundry's normal "dropped something on the sheet" handling
        // from ALSO running for this same drop.
        event.stopPropagation();

        // Grab the slot now, before any waiting happens below.
        const slotElement = event.currentTarget;
        slotElement.classList.remove("drag-over");
        const slot = slotElement.dataset.slot; // "leftHand" or "rightHand"

        let data;
        try {
            data = JSON.parse(event.originalEvent.dataTransfer.getData("text/plain"));
        } catch (err) {
            return;
        }

        if (!data || data.type !== "Item") return;

        const item = await fromUuid(data.uuid);
        if (!item || item.type !== "weapon") {
            return ui.notifications.warn("Only weapons can be equipped in a hand slot.");
        }

        // Ensure the item actually belongs to this actor
        const actorItem = this.actor.items.get(item.id);
        if (!actorItem) {
            return ui.notifications.warn("You can only equip weapons already in this character's inventory.");
        }

        const isTwoHanded = actorItem.system.hands === "two";

        if (isTwoHanded) {
            // Two-handed weapon always occupies both slots
            await this.actor.update({ "system.equipped.leftHand": actorItem.id, "system.equipped.rightHand": actorItem.id });
        } else {
            // One-handed: if the target slot is locked by a two-hander, clear both first
            const { leftHand, rightHand } = this.actor.system.equipped;
            if (leftHand && leftHand === rightHand) {
                await this.actor.update({ "system.equipped.leftHand": slot === "leftHand" ? actorItem.id : "", "system.equipped.rightHand": slot === "rightHand" ? actorItem.id : "" });
            } else {
                await this.actor.update({ [`system.equipped.${slot}`]: actorItem.id });
            }
        }
    }

    /**
     * Attack with the weapon in the Main hand or the Off hand.
     * The rules (ammo, off-hand jinx, etc.) live in combat-actions.js.
     */
    async _onSlotAttack(event) {
        event.preventDefault();
        const role = event.currentTarget.dataset.role; // "main" or "off"
        const { main, off } = getSlotKeys(this.actor);
        const itemId = this.actor.system.equipped[role === "main" ? main : off];
        const item = itemId ? this.actor.items.get(itemId) : null;
        if (!item) return ui.notifications.warn("There is no weapon in that hand.");

        await attack(this.actor, item);
    }

    /**
     * Reload a weapon (uses an action).
     */
    async _onItemReload(event) {
        event.preventDefault();
        const item = this.actor.items.get(event.currentTarget.dataset.itemId);
        if (!item) return;

        await reload(this.actor, item);
    }

    /**
     * The Dual-Wield shot: fire both weapons with one action.
     */
    async _onDualWield(event) {
        event.preventDefault();
        await dualWield(this.actor);
    }

    /**
     * Handle clicks on the Action Bar +/- buttons.
     * @param {Event} event The originating click event
     * @private
     */
    async _onActionBarClick(event) {
        event.preventDefault();
        const action = event.currentTarget.dataset.action;
        const currentValue = parseInt(this.actor.system.condition.luckjinx) || 0;
        const min = -5;
        const max = 5;

        let newValue;
        if (action === "increase-luck") {
            newValue = Math.min(currentValue + 1, max);
        } else if (action === "decrease-luck") {
            newValue = Math.max(currentValue - 1, min);
        } else {
            return;
        }

        // Only update if the value has changed
        if (newValue !== currentValue) {
            await this.actor.update({ 'system.condition.luckjinx': newValue });
        }
    }

    /**
     * Automatically toggles the Luck or Jinx icon on the actor's token
     * by creating or removing an Active Effect.
     * @param {number} currentValue The new value of the luckjinx attribute
     * @private
     */
    async _updateLuckJinxIcon(currentValue) {
        // Prevent concurrent executions with a flag
        if (this._updatingLuckJinx) return;
        this._updatingLuckJinx = true;

        try {
            // Foundry now calls the effect's picture "img" (it used to be "icon")
            const luckEffectData = {
                name: 'Luck',
                img: 'icons/svg/up.svg',
                statuses: ['luck']
            };
            const jinxEffectData = {
                name: 'Jinx',
                img: 'icons/svg/down.svg',
                statuses: ['jinx']
            };

            // Find existing effects on the actor
            const existingLuck = this.actor.effects.find(e => e.statuses.has('luck'));
            const existingJinx = this.actor.effects.find(e => e.statuses.has('jinx'));

            const effectsToDelete = [];

            if (currentValue > 0) {
                // Remove jinx if present, add luck if missing
                if (existingJinx) effectsToDelete.push(existingJinx.id);
                if (!existingLuck) {
                    await ActiveEffect.create(luckEffectData, { parent: this.actor });
                }
            } else if (currentValue < 0) {
                // Remove luck if present, add jinx if missing
                if (existingLuck) effectsToDelete.push(existingLuck.id);
                if (!existingJinx) {
                    await ActiveEffect.create(jinxEffectData, { parent: this.actor });
                }
            } else {
                // Zero: remove both
                if (existingLuck) effectsToDelete.push(existingLuck.id);
                if (existingJinx) effectsToDelete.push(existingJinx.id);
            }

            // Delete all effects at once to avoid timing issues
            if (effectsToDelete.length > 0) {
                await this.actor.deleteEmbeddedDocuments("ActiveEffect", effectsToDelete);
            }
        } finally {
            this._updatingLuckJinx = false;
        }
    }
}