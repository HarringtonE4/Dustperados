export class DustperadosActorSheet extends ActorSheet {

    /** @override */
    static get defaultOptions() {
        return foundry.utils.mergeObject(super.defaultOptions, {
            classes: ["dustperados", "sheet", "actor"],
            template: "systems/dustperados/templates/actor-sheet.html",
            width: 720,
            height: 800,
        });
    }

    /** @override */
    getData() {
        const context = super.getData();
        const system = context.system;

        // Compute visual damage status per hit location
        const thresholds = system.damageStatus;
        context.hitLocations = {};
        for (let [key, loc] of Object.entries(system.hitLocations)) {
            if (typeof loc.value === "number" && typeof loc.max === "number") {
                let status = "healthy"; // default
                if (loc.value >= thresholds.crit.value) status = "crit";
                else if (loc.value >= thresholds.hit.value) status = "hit";
                else if (loc.value >= thresholds.graze.value) status = "graze";

                context.hitLocations[key] = {
                    ...loc,
                    status
                };
            }
        }

        context.system = system;
        return context;
    }


    /** @override */
    activateListeners(html) {
        super.activateListeners(html);
        if (!this.options.editable) return;

        // --- Action Bar Listeners ---
        html.find('.action-bar-btn').click(this._onActionBarClick.bind(this));

        // --- Item Listeners ---
        html.find('.item-edit').click(this._onItemEdit.bind(this));
        html.find('.item-delete').click(this._onItemDelete.bind(this));

        // --- Drag & Drop ---
        const inventoryList = html.find('#inventory-content-container')[0];
        if (inventoryList) {
            inventoryList.addEventListener("dragover", this._onDragOver.bind(this));
            inventoryList.addEventListener("dragleave", this._onDragLeave.bind(this));
            inventoryList.addEventListener("drop", this._onDrop.bind(this));
        }

        html.find("li.item").each((i, li) => {
            if (li.dataset.itemId) li.addEventListener("dragstart", this._onDragStart.bind(this));
        });

        // --- Dynamic Input Listeners ---
        html.find("input[data-dtype='Number']").change(async (event) => {
            const input = event.currentTarget;
            const path = input.name;
            const value = parseInt(input.value, 10) || 0;
            await this.actor.update({ [path]: value });
        });
    }

    /** --- Item Handlers --- */
    _onItemEdit(event) {
        event.preventDefault();
        const itemId = event.currentTarget.closest(".item").dataset.itemId;
        const item = this.actor.items.get(itemId);
        if (item) item.sheet.render(true);
    }

    _onItemDelete(event) {
        event.preventDefault();
        const itemId = event.currentTarget.closest(".item").dataset.itemId;
        Dialog.confirm({
            title: "Confirm Deletion",
            content:
