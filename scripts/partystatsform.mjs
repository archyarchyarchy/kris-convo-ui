import { updatePartyUI } from "./partyui.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** Settings-menu form for the up-to-4 {label, path} party HUD stat slots. */
export class PartyStatsConfigForm extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
        id: "party-stats-config",
        title: "Configure Party Stats",
        tag: "form",
        width: 640,
        height: "auto",
        resizable: true,
        classes: ["kris-convo-ui", "party-stats-config"],
        form: {
            handler: PartyStatsConfigForm._onSubmit,
            submitOnChange: false,
            closeOnSubmit: true
        }
    };

    static PARTS = {
        body: { template: "modules/kris-convo-ui/templates/party-stats-config.hbs" }
    };

    async _prepareContext(_options) {
        const MOD = game.krisconvoui.MODULE;
        const stats = game.settings.get(MOD, "partyStats") ?? [];

        const rows = [1, 2, 3, 4].map(number => ({
            number,
            label: stats[number - 1]?.label ?? "",
            path: stats[number - 1]?.path ?? "",
            path2: stats[number - 1]?.path2 ?? ""
        }));

        return { rows, attributeOptions: this._buildAttributeOptions() };
    }

    /**
     * Union of every numeric "system.*" field defined by the active game
     * system's Actor data models, for the path inputs' <datalist>. This is
     * schema introspection, not actor scanning -- it works before any
     * characters exist, but only surfaces fields declared as NumberField
     * (stats are numbers; strings/booleans/objects aren't useful here).
     */
    _buildAttributeOptions() {
        const { SchemaField, NumberField } = foundry.data.fields;
        const paths = new Set();

        const walk = (schemaField, prefix) => {
            for (const [key, field] of Object.entries(schemaField.fields)) {
                const path = prefix ? `${prefix}.${key}` : key;
                if (field instanceof SchemaField) {
                    walk(field, path);
                } else if (field instanceof NumberField) {
                    paths.add(path);
                }
            }
        };

        const dataModels = CONFIG.Actor.dataModels ?? {};
        // "character" is the near-universal convention for the player-facing
        // actor type (dnd5e, pf2e, and most systems that copy that pattern),
        // but nothing in Foundry enforces it -- fall back to every
        // registered type if this system doesn't use it, rather than
        // silently coming up empty.
        const models = dataModels.character ? [dataModels.character] : Object.values(dataModels);

        for (const model of models) {
            walk(model.schema, "");
        }

        return Array.from(paths).sort().map(key => `system.${key}`);
    }

    static async _onSubmit(event, form, formData) {
        const MOD = game.krisconvoui.MODULE;
        const data = formData.object;

        const stats = [];
        for (let i = 1; i <= 4; i++) {
            const path = (data[`path${i}`] ?? "").trim();
            if (!path) continue;
            stats.push({
                label: (data[`label${i}`] ?? "").trim(),
                path,
                path2: (data[`path2${i}`] ?? "").trim()
            });
        }

        const previous = game.settings.get(MOD, "partyStats") ?? [];
        const changed = JSON.stringify(previous) !== JSON.stringify(stats);

        await game.settings.set(MOD, "partyStats", stats);
        updatePartyUI();

        if (changed) {
            Dialog.confirm({
                title: "Reload Required",
                content: "<p>Party stat attributes have changed. Reload the page to apply changes?</p>",
                yes: () => window.location.reload(),
                no: () => {},
                defaultYes: true
            });
        }
    }
}
