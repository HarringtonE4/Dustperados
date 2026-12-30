// Dustperados/module/sheets/actor-sheet.js

import { PLACES, countUsedSquares, drawWeapon, findProblem, getFreeHand, getItemSize, getLayout, getPlaceName, hasPlace, holdWeapon, makeSpot, moveItem, putAway, toggleBackpack, turnItem, wearGear } from "../carry.js";
import { getSlotKeys, canDualWield, getRangeText, attack, fistAttack, stockStrike, reload, recover, dualWield } from "../combat-actions.js";
import { getHealthChanges, setHealthFromStats } from "../health.js";
import { canSwapAbilities, finishCharacter, isFinished, needsAbilities, rollAbilities, swapAbilities, unlockCharacter } from "../roll-abilities.js";
import { tidyDamage } from "../damage-text.js";

/** The sheet's design size. It is made bigger or smaller to fit the window. */
const DESIGN_WIDTH = 1100;
const DESIGN_HEIGHT = 1130;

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

/** One square on the Inventory tab, in design pixels. */
const SQUARE = 50;

/** Items on the ground, and pictures on the Main tab, are drawn smaller. */
const SMALL_SQUARE = 30;

/** Clicking the same item twice this fast (in milliseconds) opens it. */
const DOUBLE_CLICK = 400;

/** The ready-made items have a second picture, cut out to lie on the squares. */
const getCarryPicture = img => img.replace("systems/dustperados/icons/items/", "systems/dustperados/icons/carry/");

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
            scrollY: [".window-content", ".quick-list", ".editor-content"],
            // Tell Foundry which rows can be dragged. Foundry then handles
            // dragging items around and dropping new items onto the sheet.
            dragDrop: [{ dragSelector: ".carry-item, .quick-item", dropSelector: null }]
        });
    }

    /** @override */
    getData() {
        const context = super.getData();
        context.system = this.actor.system;
        context.tab = this._tab ?? "main";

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
            value: context.system.abilities[card.key].value,
            // Extra holsters and bandoleers make the Quicks card show less
            cost: card.key === "quickness" ? context.system.gearCost : 0,
            total: context.system.quicks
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

        Object.assign(context, this._getCarryData(context.equippedSlots));
        return context;
    }

    /**
     * Collects what the Inventory tab needs, and the "Quick to Grab" and
     * "Carrying" parts of the Main tab.
     */
    _getCarryData(handSlots) {
        const { system } = this.actor;
        const layout = getLayout(this.actor);
        const inPlace = place => Array.from(layout.spots)
            .filter(([, spot]) => spot.place === place)
            .sort(([, a], [, b]) => a.y - b.y || a.x - b.x)
            .map(([id, spot]) => this._buildCarryItem(this.actor.items.get(id), SQUARE, spot));

        const places = {};
        for (const [key, { columns, rows }] of Object.entries(PLACES)) {
            const used = countUsedSquares(layout, key);
            places[key] = {
                key, columns, rows, used,
                total: columns * rows,
                percent: Math.round(100 * used / (columns * rows)),
                worn: hasPlace(system, key),
                label: getPlaceName(system, key),
                items: inPlace(key)
            };
        }

        const { holsters, bandoleers, backpackDropped } = system.gear;
        const choices = (counts, current) => counts.map(count => ({ count, on: count === current }));
        const onYou = ["holster1", "holster2", "belt", "bandoleer1", "bandoleer2"];

        // The item that was clicked on, with its buttons
        const picked = this.actor.items.get(this._pickedId);
        const isHeld = !!picked && handSlots.some(slot => slot.item?.id === picked.id);
        const isPacked = !!picked && layout.spots.has(picked.id);

        return {
            places,
            holsters: [places.holster1, places.holster2],
            straps: [places.belt, places.bandoleer1, places.bandoleer2],
            hands: handSlots.map(slot => {
                const item = this.actor.items.get(slot.item?.id);
                const isTwoHanded = item?.system.hands === "two";
                return {
                    ...slot,
                    isTwoHanded,
                    label: isTwoHanded ? game.i18n.localize("DUSTPERADOS.Carry.BothHands") : slot.label,
                    carry: item ? this._buildCarryItem(item, SQUARE, null, isTwoHanded ? [5, 3] : [2.5, 3]) : null
                };
            }),
            bags: [{ ...places.backpack, dropped: backpackDropped }, places.saddlebags],
            ground: layout.ground.map(id => this._buildCarryItem(this.actor.items.get(id), SMALL_SQUARE)),
            backpackDropped,
            holsterChoices: choices([1, 2], holsters),
            bandoleerChoices: choices([0, 1, 2], bandoleers),
            gearCost: system.gearCost,
            slowed: !backpackDropped && places.backpack.used > 0,
            picked: picked ? {
                id: picked.id,
                name: picked.name,
                about: this._describe(picked),
                canDraw: picked.type === "weapon" && isPacked,
                canPutAway: isHeld,
                canTurn: isPacked,
                thrown: picked.system.thrown
            } : null,
            quick: onYou.flatMap(key => places[key].items.map(carry => {
                const item = this.actor.items.get(carry.id);
                return {
                    ...this._buildCarryItem(item, SMALL_SQUARE, null, [2, 1.3], true),
                    place: places[key].label,
                    isWeapon: item.type === "weapon",
                    canDraw: item.type === "weapon" && getFreeHand(this.actor, item) !== null
                };
            }))
        };
    }

    /** A short line about an item, such as "1d6, 10 yd. Takes 2 by 3 squares." */
    _describe(item) {
        const { width, height } = getItemSize(item);
        const squares = `Takes ${width} by ${height} squares.`;
        if (item.type !== "weapon") return squares;
        return `${tidyDamage(item.system.damage) || "No damage"}, ${getRangeText(item)}. ${squares}`;
    }

    /**
     * Collects what the template needs to draw one item lying on squares.
     * @param {number} square   how big one square is drawn
     * @param {object} [spot]   where it lies. Without one, it's drawn on its own
     * @param {number[]} [room]   the most squares its picture may cover, across and down
     * @param {boolean} [flat]   lay a tall item on its side
     */
    _buildCarryItem(item, square, spot = null, room = null, flat = false) {
        const { width, height } = getItemSize(item);
        const turned = spot ? spot.turned : flat && height > width;
        const [across, down] = turned ? [height, width] : [width, height];
        const shrink = room ? Math.min(1, room[0] / across, room[1] / down) : 1;
        const quantity = item.system.quantity ?? 1;
        return {
            id: item.id,
            name: item.name,
            img: getCarryPicture(item.img),
            title: `${item.name}\n${this._describe(item)}`,
            picked: item.id === this._pickedId,
            thrown: item.system.thrown,
            quantity: quantity !== 1 ? quantity : null,
            turned,
            x: (spot?.x ?? 0) * square,
            y: (spot?.y ?? 0) * square,
            width: across * square * shrink,
            height: down * square * shrink,
            // The picture before it's turned
            imgWidth: width * square * shrink,
            imgHeight: height * square * shrink
        };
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
                art: this._buildCarryItem(item, SMALL_SQUARE, null, [2.7, 1.8], true),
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

        // Looking around works for everyone who can see the sheet
        html.find('.tab-btn').on('click', this._onTabClick.bind(this));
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
        html.find('.equipped-unequip').on('click', this._onUnequip.bind(this));

        // Inventory tab
        html.find('.carry-item').on('click', this._onItemClick.bind(this));
        html.find('.carry-item').on('contextmenu', this._onItemTurn.bind(this));
        html.find('.item-turn').on('click', this._onItemTurn.bind(this));
        html.find('.item-draw').on('click', event => drawWeapon(this.actor, this._getItem(event)));
        html.find('.item-put-away').on('click', event => putAway(this.actor, this._getItem(event)));
        html.find('.gear-choice').on('click', this._onGearChoice.bind(this));
        html.find('.toggle-backpack').on('click', () => toggleBackpack(this.actor));
        html.find('.carry-grid').on('dragover', this._onGridDragOver.bind(this));
        html.find('.carry-grid').on('dragleave', event => this._showAim(event.currentTarget, null));
        html.find('.carry-grid').on('drop', this._onGridDrop.bind(this));

        // Hand slots
        html.find('.hand-drop').on('dragover', this._onHandDragOver.bind(this));
        html.find('.hand-drop').on('dragleave', event => event.currentTarget.classList.remove("drag-over"));
        html.find('.hand-drop').on('drop', this._onHandDrop.bind(this));
    }

    /** The item that the clicked button or picture belongs to. */
    _getItem(event) {
        return this.actor.items.get(event.currentTarget.closest("[data-item-id]").dataset.itemId);
    }

    /**
     * Handle editing an existing Item.
     */
    _onItemEdit(event) {
        event.preventDefault();
        this._getItem(event)?.sheet.render(true);
    }

    /**
     * Handle deleting an existing Item (asks "are you sure?" first).
     */
    async _onItemDelete(event) {
        event.preventDefault();
        const item = this._getItem(event);
        if (!item) return;

        const confirmed = await foundry.applications.api.DialogV2.confirm({
            window: { title: "Confirm Deletion" },
            content: `<p>Are you sure you want to delete ${foundry.utils.escapeHTML(item.name)}?</p>`,
            rejectClose: false,
            modal: true
        });

        if (confirmed) {
            await this.actor.deleteEmbeddedDocuments("Item", [item.id]);
        }
    }

    /** Put away the weapon in this hand (the × button). */
    async _onUnequip(event) {
        event.preventDefault();
        const item = this.actor.items.get(this.actor.system.equipped[event.currentTarget.dataset.slot]);
        if (item) await putAway(this.actor, item);
    }

    /* ----------------------------- Inventory tab ----------------------------- */

    /** Switch between the Main and Inventory tabs. */
    _onTabClick(event) {
        event.preventDefault();
        this._tab = event.currentTarget.dataset.tab;
        this.form.dataset.tab = this._tab;
        this._fitToWindow();
    }

    /** One click picks an item, so its buttons show. A second quick click opens it. */
    _onItemClick(event) {
        if (event.target.closest("button, .item-delete")) return; // Recover, or the red ×
        const item = this._getItem(event);
        const now = Date.now();
        const isDouble = this._pickedId === item.id && now - (this._pickedAt ?? 0) < DOUBLE_CLICK;
        this._pickedAt = now;
        this._pickedId = item.id;
        if (isDouble) item.sheet.render(true);
        else this.render(false);
    }

    /** Right-click, or the Turn button. */
    async _onItemTurn(event) {
        event.preventDefault();
        event.stopPropagation();
        const item = this._getItem(event);
        this._pickedId = item.id;
        await turnItem(this.actor, item);
    }

    /** One of the numbers beside Holsters or Bandoleers. */
    async _onGearChoice(event) {
        const { gear, count } = event.currentTarget.dataset;
        const { holsters, bandoleers } = this.actor.system.gear;
        await wearGear(this.actor,
            gear === "holsters" ? Number(count) : holsters,
            gear === "bandoleers" ? Number(count) : bandoleers);
    }

    /**
     * Remembers which item is being dragged, and where on it the mouse is.
     * Foundry does the rest, so items can also be dragged to other characters.
     * @override
     */
    _onDragStart(event) {
        super._onDragStart(event);
        const element = event.currentTarget;
        const box = element.getBoundingClientRect();
        this._dragged = {
            id: element.dataset.itemId,
            // From 0 (left or top edge) to 1 (right or bottom edge)
            x: (event.clientX - box.left) / box.width,
            y: (event.clientY - box.top) / box.height
        };
        element.addEventListener("dragend", () => { this._dragged = null; }, { once: true });
    }

    /**
     * The spot under the mouse for an item being dropped on some squares.
     * On your body, the item turns and shifts by itself if that makes it fit.
     */
    _getSpotUnderMouse(event, item) {
        const grid = event.currentTarget;
        const { columns, rows, holds } = PLACES[grid.dataset.place];
        const box = grid.getBoundingClientRect();
        const grab = this._dragged?.id === item.id ? this._dragged : { x: 0.5, y: 0.5 };
        const wasTurned = getLayout(this.actor).spots.get(item.id)?.turned ?? false;

        let spot = makeSpot(item, grid.dataset.place, 0, 0, wasTurned);
        const isWorn = holds !== "all";
        if (isWorn && (spot.width > columns || spot.height > rows)) spot = makeSpot(item, spot.place, 0, 0, !wasTurned);

        const { clientX, clientY } = event.originalEvent;
        spot.x = Math.round((clientX - box.left) / box.width * columns - grab.x * spot.width);
        spot.y = Math.round((clientY - box.top) / box.height * rows - grab.y * spot.height);
        if (isWorn) {
            spot.x = Math.max(0, Math.min(columns - spot.width, spot.x));
            spot.y = Math.max(0, Math.min(rows - spot.height, spot.y));
        }
        return spot;
    }

    /** Lights up the squares an item would land on: gold if it fits, red if not. */
    _showAim(grid, spot, fits = true) {
        const aim = grid.querySelector(".carry-aim");
        aim.hidden = !spot;
        if (!spot) return;
        const { columns, rows } = PLACES[grid.dataset.place];
        const left = Math.max(0, spot.x);
        const top = Math.max(0, spot.y);
        aim.style.left = `${left * SQUARE}px`;
        aim.style.top = `${top * SQUARE}px`;
        aim.style.width = `${Math.max(0, Math.min(columns, spot.x + spot.width) - left) * SQUARE}px`;
        aim.style.height = `${Math.max(0, Math.min(rows, spot.y + spot.height) - top) * SQUARE}px`;
        aim.classList.toggle("carry-aim--no", !fits);
    }

    _onGridDragOver(event) {
        event.preventDefault();
        const item = this.actor.items.get(this._dragged?.id);
        if (!item) return; // from outside this sheet, so its size isn't known yet
        const spot = this._getSpotUnderMouse(event, item);
        this._showAim(event.currentTarget, spot, !findProblem(this.actor, getLayout(this.actor), item, spot));
    }

    /** An item was dropped on some squares. */
    async _onGridDrop(event) {
        const item = this.actor.items.get(this._dragged?.id);
        this._showAim(event.currentTarget, null);
        // Something from outside this sheet: Foundry adds it to the character, and
        // it's packed into the first free squares.
        if (!item) return;

        event.preventDefault();
        event.stopPropagation(); // so Foundry doesn't handle this drop too
        const spot = this._getSpotUnderMouse(event, item);
        this._dragged = null;
        this._pickedId = item.id;
        await moveItem(this.actor, item, spot);
    }

    /** A new item never brings along its place in someone else's bags. @override */
    async _onDropItemCreate(itemData, event) {
        const list = Array.isArray(itemData) ? itemData : [itemData];
        for (const data of list) {
            if (data.system) delete data.system.carry;
        }
        return super._onDropItemCreate(list, event);
    }

    _onHandDragOver(event) {
        event.preventDefault();
        event.originalEvent.dataTransfer.dropEffect = "move";
        event.currentTarget.classList.add("drag-over");
    }

    /** A weapon was dropped on a hand. */
    async _onHandDrop(event) {
        const slot = event.currentTarget;
        slot.classList.remove("drag-over");
        const item = this.actor.items.get(this._dragged?.id);
        if (!item) return; // from outside this sheet: Foundry adds it to the character

        event.preventDefault();
        event.stopPropagation();
        this._dragged = null;
        this._pickedId = item.id;
        await holdWeapon(this.actor, item, slot.dataset.slot);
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
