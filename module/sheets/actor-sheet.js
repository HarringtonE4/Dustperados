// Dustperados/module/sheets/actor-sheet.js

import { getSlotKeys, canDualWield, getRangeText, attack, fistAttack, stockStrike, reload, recover, dualWield } from "../combat-actions.js";
import { getHealthChanges, setHealthFromStats } from "../health.js";
import { canSwapAbilities, finishCharacter, isFinished, needsAbilities, rollAbilities, swapAbilities, unlockCharacter } from "../roll-abilities.js";
import { tidyDamage } from "../damage-text.js";

/** The sheet's design size. It is made bigger or smaller to fit the window. */
const DESIGN_WIDTH = 1100;
const DESIGN_HEIGHT = 1036;

/** The order of the ability cards, and the card each ability is drawn on. */
const ABILITY_CARDS = [
    { key: "brawn", suit: "club", label: "DUSTPERADOS.Actor.Abilities.Brawn" },
    { key: "quickness", suit: "spade", label: "DUSTPERADOS.Actor.Abilities.Quickness" },
    { key: "resolve", suit: "heart", label: "DUSTPERADOS.Actor.Abilities.Resolve" },
    { key: "charm", suit: "diamond", label: "DUSTPERADOS.Actor.Abilities.Charm" },
    { key: "wits", suit: "joker", label: "DUSTPERADOS.Actor.Abilities.Wits" }
];

/** The plates around the figure. */
const BODY_PARTS = [
    { key: "head", label: "DUSTPERADOS.Actor.HitLocations.Head" },
    { key: "leftArm", label: "DUSTPERADOS.Actor.HitLocations.LeftArm" },
    { key: "body", label: "DUSTPERADOS.Actor.HitLocations.Body" },
    { key: "rightArm", label: "DUSTPERADOS.Actor.HitLocations.RightArm" },
    { key: "leftLeg", label: "DUSTPERADOS.Actor.HitLocations.LeftLeg" },
    { key: "rightLeg", label: "DUSTPERADOS.Actor.HitLocations.RightLeg" }
];

/** Weapons holding more shots than this show only the number, not little bullets. */
const MOST_BULLETS_DRAWN = 10;

/** Turns 2 into "+2". */
const withSign = number => (number > 0 ? `+${number}` : `${number}`);

export class DustperadosActorSheet extends foundry.appv1.sheets.ActorSheet {

    /** @override */
    static get defaultOptions() {
        // Open as large as the screen allows, up to the full design size
        const header = 40;
        const scale = Math.clamp(Math.min(
            (window.innerHeight - 40 - header) / DESIGN_HEIGHT,
            (window.innerWidth - 40) / DESIGN_WIDTH
        ), 0.7, 1);

        return foundry.utils.mergeObject(super.defaultOptions, {
            classes: ["dustperados", "sheet", "actor"],
            template: "systems/dustperados/templates/actor-sheet.html",
            width: Math.round(DESIGN_WIDTH * scale),
            height: Math.round(DESIGN_HEIGHT * scale) + header,
            resizable: true,
            // Keep these where they were scrolled to when the sheet updates
            scrollY: [".window-content", ".item-list", ".editor-content"],
            // Tell Foundry which rows can be dragged. Foundry then handles
            // dragging items around and dropping new items onto the sheet.
            dragDrop: [{ dragSelector: ".item-list .item", dropSelector: null }]
        });
    }

    /** @override */
    getData() {
        const context = super.getData();
        context.system = this.actor.system;

        // Once the character is finished, these choices are plain words. An older
        // character that never chose can still choose once.
        const { sex, dominantHand } = context.system;
        const finished = isFinished(this.actor);
        context.lockedSex = finished && sex
            ? game.i18n.localize(sex === "male" ? "DUSTPERADOS.Actor.Male" : "DUSTPERADOS.Actor.Female") : "";
        context.lockedHand = finished && dominantHand
            ? game.i18n.localize(dominantHand === "left" ? "DUSTPERADOS.Equipped.LeftHanded" : "DUSTPERADOS.Equipped.RightHanded") : "";
        context.canUnlock = finished && this.options.editable && game.user.isGM;

        context.abilityCards = ABILITY_CARDS.map(card => ({
            ...card,
            label: game.i18n.localize(card.label),
            joker: card.suit === "joker",
            value: context.system.abilities[card.key].value
        }));

        // The die that rolls the abilities is only for new characters
        context.canRollAbilities = this.options.editable && needsAbilities(this.actor);

        // After rolling, the cards can be swapped until Finish Character is clicked
        context.canSwapAbilities = this.options.editable && !context.canRollAbilities && canSwapAbilities(this.actor);

        // Offered when the health doesn't match Brawn and Resolve
        context.canSetHealth = this.options.editable && getHealthChanges(this.actor).length > 0;

        context.bodyParts = BODY_PARTS.map(part => {
            const { value, max } = context.system.hitLocations[part.key];
            return { key: part.key, label: game.i18n.localize(part.label), value, max, destroyed: max > 0 && value <= 0 };
        });

        const luck = context.system.condition.luckjinx;
        context.luck = {
            value: luck,
            text: withSign(luck),
            holes: Array.from({ length: 11 }, (_, i) => ({ value: i - 5, text: withSign(i - 5) }))
        };

        // Build the two hand slots (Main first, then Off) for the template
        const { main, off } = getSlotKeys(this.actor);
        const equipped = this.actor.system.equipped;
        const twoHandedLock = !!equipped[main] && equipped[main] === equipped[off];
        context.equippedSlots = [
            this._buildSlot(main, "main", false),
            this._buildSlot(off, "off", twoHandedLock)
        ];

        // With no weapon in either hand, show a Fist Attack button instead.
        // A thrown weapon is no longer in the hand.
        const inHand = context.equippedSlots.filter(slot => slot.item && !slot.item.thrown);
        context.unarmed = inHand.length === 0;

        // Show the Dual-Wield button only when it can be used
        context.canDualWield = canDualWield(this.actor) && inHand.length === 2;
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
                damage: tidyDamage(item.system.damage) || "No damage",
                notes: item.system.notes,
                thrown: item.system.thrown,
                range: getRangeText(item),
                stockDamage: tidyDamage(item.system.stockDamage),
                usesAmmo: item.system.ammo?.max > 0,
                ammoValue: item.system.ammo?.value,
                ammoMax: item.system.ammo?.max,
                bullets: this._buildBullets(item.system.ammo)
            } : null
        };
    }

    /**
     * One entry per little bullet picture: true = loaded, false = spent.
     */
    _buildBullets(ammo) {
        if (!(ammo?.max > 0) || ammo.max > MOST_BULLETS_DRAWN) return [];
        return Array.from({ length: ammo.max }, (_, i) => i < ammo.value);
    }

    /** @override */
    setPosition(position = {}) {
        const result = super.setPosition(position);
        this._fitToWindow();
        return result;
    }

    /** @override */
    async maximize() {
        await super.maximize();
        this._fitToWindow();
    }

    /**
     * Makes the sheet bigger or smaller so its width fills the window.
     * If the window is taller than the sheet, the panels stretch to fill it.
     */
    _fitToWindow() {
        const sheet = this.form;
        const content = sheet?.closest(".window-content");
        if (!content || this._minimized || content.clientWidth === 0) return;

        const fit = () => {
            const scale = content.clientWidth / DESIGN_WIDTH;
            sheet.style.zoom = scale;
            sheet.style.minHeight = `${Math.max(DESIGN_HEIGHT, Math.floor(content.clientHeight / scale))}px`;
        };
        const widthBefore = content.clientWidth;
        fit();
        // A scroll bar appeared or went away, which changes the width. Fit once more.
        if (content.clientWidth !== widthBefore) fit();

        this._fitName();
    }

    /**
     * Shrinks the letters of a long name until it fits.
     */
    _fitName() {
        const input = this.form?.querySelector(".name-input");
        if (!input) return;
        let size = 74;
        input.style.fontSize = "";
        while (size > 22 && input.scrollWidth > input.clientWidth + 1) {
            size -= 2;
            input.style.fontSize = `${size}px`;
        }
    }

    /** @override */
    activateListeners(html) {
        super.activateListeners(html);
        if (!this.options.editable) return;

        // Action Bar (Luck/Jinx) Button Listeners
        html.find('.luck-jinx-btn').on('click', this._onActionBarClick.bind(this));
        html.find('.luck-slider').on('input', this._onLuckSlide.bind(this));
        html.find('.luck-slider').on('change', this._onLuckSliderChange.bind(this));
        html.find('.set-health').on('click', () => setHealthFromStats(this.actor));
        html.find('.roll-abilities').on('click', () => rollAbilities(this.actor));
        html.find('.finish-character').on('click', () => finishCharacter(this.actor));
        html.find('.unlock-character').on('click', () => unlockCharacter(this.actor));
        html.find('.ability-card--movable').on('pointerdown', this._onCardPress.bind(this));
        html.find('.ability-card--movable').on('dragstart', event => event.preventDefault());
        html.find('.name-input').on('input', this._fitName.bind(this));
        document.fonts.load('74px "Dustperados Title"').then(() => this._fitName());

        // The sheet is redrawn after each change. Pick the slider up again so
        // the arrow keys can keep moving it.
        if (this._sliderInUse) {
            this._sliderInUse = false;
            html.find('.luck-slider').trigger('focus');
        }

        html.find('.editor-edit').on('click', this._showWritingArea.bind(this));
        html.find('.save-description').on('click', this._onSaveDescription.bind(this));

        // Item Management Listeners
        html.find('.item-edit').on('click', this._onItemEdit.bind(this));
        html.find('.item-delete').on('click', this._onItemDelete.bind(this));
        html.find('.attack-btn').on('click', this._onSlotAttack.bind(this));
        html.find('.item-reload').on('click', this._onItemReload.bind(this));
        html.find('.item-recover').on('click', this._onItemRecover.bind(this));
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
     * Handle clicking the equip button on a weapon inventory row.
     * Two-handed weapons fill both slots with the same item ID.
     * One-handed weapons cycle: unequipped → main hand → off hand → unequipped.
     */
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
                const updates = { [`system.equipped.${slot}`]: actorItem.id };

                // If this weapon was already in the other hand, move it instead
                // of copying it. Whatever was in this hand swaps places with it.
                const otherSlot = slot === "leftHand" ? "rightHand" : "leftHand";
                const equipped = this.actor.system.equipped;
                if (equipped[otherSlot] === actorItem.id) {
                    updates[`system.equipped.${otherSlot}`] = equipped[slot];
                }
                await this.actor.update(updates);
            }
        }
    }

    /**
     * Attack with the weapon in the Main hand or the Off hand.
     * The rules (ammo, off-hand jinx, etc.) live in combat-actions.js.
     */
    async _onSlotAttack(event) {
        event.preventDefault();
        const role = event.currentTarget.dataset.role; // "main", "off" or "fist"
        if (role === "fist") return fistAttack(this.actor);

        const { main, off } = getSlotKeys(this.actor);
        const itemId = this.actor.system.equipped[role === "main" ? main : off];
        const item = itemId ? this.actor.items.get(itemId) : null;
        if (!item) return ui.notifications.warn("There is no weapon in that hand.");

        // The Gun Stock button uses the same weapon as a club
        if (event.currentTarget.dataset.stock) return stockStrike(this.actor, item);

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
     * Pick up a weapon that was thrown.
     */
    async _onItemRecover(event) {
        event.preventDefault();
        const item = this.actor.items.get(event.currentTarget.dataset.itemId);
        if (item) await recover(item);
    }

    /**
     * The Dual-Wield shot: fire both weapons with one action.
     */
    async _onDualWield(event) {
        event.preventDefault();
        await dualWield(this.actor);
    }

    /**
     * In a short window, scroll so the writing area and its Save button show.
     */
    _showWritingArea() {
        const content = this.form.closest(".window-content");
        const area = this.form.querySelector(".panels");
        content.scrollTop += area.getBoundingClientRect().top - content.getBoundingClientRect().top - 10;
    }

    /**
     * Save the description and close the writing tools.
     */
    async _onSaveDescription(event) {
        event.preventDefault();
        if (this.editors["system.description"]?.active) await this.saveEditor("system.description");
    }

    /**
     * The mouse (or a finger) went down on a stat card of a new character.
     * If it moves, the card follows it. Letting go over another card swaps
     * their numbers. If it doesn't move, it's a normal click to type a number.
     */
    _onCardPress(event) {
        const start = event.originalEvent;
        if (start.button !== 0) return;
        const card = event.currentTarget;
        const scale = Number(this.form.style.zoom) || 1;
        let dragging = false;
        let target = null;

        const setTarget = newTarget => {
            target?.classList.remove("ability-card--target");
            target = newTarget;
            target?.classList.add("ability-card--target");
        };

        const move = ev => {
            if (ev.pointerId !== start.pointerId) return;
            const x = ev.clientX - start.clientX;
            const y = ev.clientY - start.clientY;
            if (!dragging) {
                if (Math.hypot(x, y) < 6) return; // still just a click
                dragging = true;
                document.activeElement?.blur();
                card.classList.add("ability-card--dragging");
            }
            card.style.translate = `${x / scale}px ${y / scale}px`;
            const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest(".ability-card--movable");
            setTarget(under && under !== card && this.form.contains(under) ? under : null);
        };

        const stop = async ev => {
            if (ev.pointerId !== start.pointerId) return;
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", stop);
            window.removeEventListener("pointercancel", stop);
            if (!dragging) return;

            const other = ev.type === "pointerup" ? target : null;
            setTarget(null);
            card.classList.remove("ability-card--dragging");
            card.style.translate = "";
            if (other) await swapAbilities(this.actor, card.dataset.ability, other.dataset.ability);
        };

        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", stop);
        window.addEventListener("pointercancel", stop);
    }

    /**
     * While the buckle is being dragged, move it and show the number.
     * Nothing is saved until it is let go.
     */
    _onLuckSlide(event) {
        const slider = event.currentTarget;
        const belt = slider.closest(".luck-belt");
        belt.style.setProperty("--luck", slider.value);
        belt.querySelector(".luck-number").textContent = withSign(Number(slider.value));
    }

    /**
     * The buckle was let go: save the new Luck/Jinx number.
     */
    async _onLuckSliderChange(event) {
        // Stop Foundry from also saving the whole sheet for this same change
        event.stopPropagation();
        const newValue = Number(event.currentTarget.value);
        if (newValue === this.actor.system.condition.luckjinx) return;
        this._sliderInUse = true;
        await this.actor.update({ 'system.condition.luckjinx': newValue });
    }

    /**
     * Handle clicks on the Luck/Jinx +/- buttons.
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
}
