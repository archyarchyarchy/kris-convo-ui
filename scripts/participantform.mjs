const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/**
 * Single-participant editor, opened from CreateConversationForm's "Add
 * Participant" button or by clicking an existing condensed row to edit it.
 * Hands the result back via onSave rather than touching conversation state
 * directly -- the parent form owns the draft participants array.
 */
export class ParticipantEditForm extends HandlebarsApplicationMixin(ApplicationV2) {
  constructor(initial, onSave, options = {}) {
    super(options);
    this.isEditing = initial !== null;
    this._draft = foundry.utils.deepClone(initial ?? { name: "", image: "", actor: "" });
    this._onSave = onSave;
  }

  static DEFAULT_OPTIONS = {
    id: "edit-participant",
    title: "Add Participant",
    tag: "form",
    width: 420,
    height: "auto",
    resizable: false,
    classes: ["kris-convo-ui", "edit-participant"],
    form: {
      handler: ParticipantEditForm._onSubmit,
      submitOnChange: false,
      closeOnSubmit: true
    },
    actions: {
      "pick-image": ParticipantEditForm._onPickImage
    }
  };

  static PARTS = {
    body: { template: "modules/kris-convo-ui/templates/edit-participant.hbs" }
  };

  async _prepareContext(_options) {
    const actors = game.actors.contents.map(a => ({
      uuid: a.uuid,
      name: a.name,
      type: a.type
    })).sort((a, b) => a.name.localeCompare(b.name));

    return {
      draft: this._draft,
      actors
    };
  }

  static async _onPickImage(event, target) {
    const selector = target.dataset.target;
    const input = this.element?.querySelector(selector);
    const current = input?.value || "";
    const fp = new FilePicker({
      type: "image",
      current,
      callback: (path) => {
        this._draft.image = path;
        this.render();
      }
    });
    fp.render(true);
  }

  static async _onSubmit(event, form, formData) {
    const data = formData.object;
    this._onSave({
      name: (data.name ?? "").trim(),
      image: data.image ?? "",
      actor: data.actor ?? ""
    });
  }
}
