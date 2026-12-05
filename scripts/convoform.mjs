import { Participant, Conversation, SaveConversation, LoadConversationById, broadcastConversation, getConvoJournals } from "./convodata.mjs";
import { updateConvoUI } from "./convoui.mjs";
import { updateButtonUI } from "./main.mjs"
import { ParticipantEditForm } from "./participantform.mjs";
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export class CreateConversationForm extends HandlebarsApplicationMixin(ApplicationV2) {
  /** Initial draft state lives on the instance so we can re-render as user adds/removes participants */
  constructor(initial = null, options = {}) {
    super(options);

    const defaults = {
      id: "",
      name: "",
      background: "",
      weather: "scene",
      participants: [],
    };

    this.initial = initial
    this.isEditing = initial !== null

    // Seed from existing or defaults (does not mutate source)
    this._draft = foundry.utils.deepClone(initial ?? defaults);
    //console.log("constructor(): " + this._draft.id)
  }

  static DEFAULT_OPTIONS = {
    id: "create-conversation",
    title: "Create Conversation",
    tag: "form",
    width: 1400,
    height: "auto",
    resizable: true,
    classes: ["kris-convo-ui", "create-conversation"],
    form: {
      handler: CreateConversationForm._handleSubmit,
      submitOnChange: false,
      closeOnSubmit: true
    },
    // Declarative action handlers (elements with [data-action])
    actions: {
      "add-participant": CreateConversationForm._onAddParticipant,
      "edit-participant": CreateConversationForm._onEditParticipant,
      "toggle-reveal": CreateConversationForm._onToggleReveal,
      "remove-participant": CreateConversationForm._onRemoveParticipant,
      "pick-image": CreateConversationForm._onPickImage
    }
  };

  static PARTS = {
    body: { template: "modules/kris-convo-ui/templates/create-conversation.hbs" }
  };

  /** Template context */
  async _prepareContext(_options) {
    const isEditing = this.isEditing

    // Condensed row view-models -- reuses Participant's own getName()/
    // getImage() actor-fallback resolution so the summary list matches
    // exactly what the live conversation UI would display.
    const participantRows = this._draft.participants.map((p, idx) => {
      const resolved = Participant.fromJSON(p);
      return {
        idx,
        name: resolved.getName(),
        image: resolved.getImage(),
        isRevealed: p.isRevealed
      };
    });

    const selectedWeather = this._draft.weather ?? "scene";
    const weatherOptions = [
      { value: "scene", label: "Same as scene" },
      { value: "", label: "None" },
      ...Object.entries(CONFIG.weatherEffects).map(([key, effect]) => ({
        value: key,
        label: game.i18n.localize(effect.label ?? key)
      }))
    ].map(o => ({ ...o, selected: o.value === selectedWeather }));

    return {
      draft: this._draft,
      participantRows,
      weatherOptions,
      isEditing
    };
  }

  // ---------- Actions ----------

static _onAddParticipant(event, target) {
  this._syncDraftFromForm();        // capture what's typed
  new ParticipantEditForm(null, (result) => {
    this._draft.participants ??= [];
    this._draft.participants.push({ ...result, isRevealed: true });
    this.render();
  }).render(true);
}

static _onEditParticipant(event, target) {
  this._syncDraftFromForm();        // capture what's typed
  const idx = Number(target?.dataset?.index ?? -1);
  if (!Number.isInteger(idx) || idx < 0 || idx >= this._draft.participants.length) return;

  const current = this._draft.participants[idx];
  new ParticipantEditForm(current, (result) => {
    this._draft.participants[idx] = { ...this._draft.participants[idx], ...result };
    this.render();
  }).render(true);
}

static _onToggleReveal(event, target) {
  this._syncDraftFromForm();        // capture what's typed
  const idx = Number(target?.dataset?.index ?? -1);
  if (!Number.isInteger(idx) || idx < 0 || idx >= this._draft.participants.length) return;

  const participant = this._draft.participants[idx];
  participant.isRevealed = !participant.isRevealed;
  this.render();
}

static _onRemoveParticipant(event, target) {
  this._syncDraftFromForm();        // capture what's typed
  const idx = Number(target?.dataset?.index ?? -1);
  if (Number.isInteger(idx) && idx >= 0) {
    this._draft.participants.splice(idx, 1);
    this.render();
  }
}

static async _onPickImage(event, target) {
  const selector = target.dataset.target;
  const input = this.element?.querySelector(selector);
  const current = input?.value || "";
  const fp = new FilePicker({
    type: "image",
    current,
    callback: (path) => {
      if (input) input.value = path;
      this._applyInputToDraft(input ?? selector);  // keep draft in sync
      // Optionally reflect immediately (no full re-render):
      //this.render();
    }
  });
  fp.render(true);
}


_formEl() {
	// Because tag: "form", the app root *is* the form
	return /** @type {HTMLFormElement|null} */ (this.element ?? null);
	}

_syncDraftFromForm() {
  const formEl = this._formEl();
  if (!formEl) return;

  const fd = new foundry.applications.ux.FormDataExtended(formEl);
  const obj = fd.object;

  // Sync the simple top-level fields. Participants are managed directly on
  // this._draft.participants via the participant sub-form and row actions
  // above, not parsed from form fields -- they no longer appear in the DOM.
  this._draft.name = obj.name ?? this._draft.name ?? "";
  this._draft.background = obj.background ?? this._draft.background ?? "";
  this._draft.weather = obj.weather ?? this._draft.weather ?? "scene";
  this._draft.id = obj.id ?? this._draft.id ?? "";
}

_applyInputToDraft(inputOrSelector) {
  const formEl = this._formEl();
  if (!formEl) return;

  let el = null;
  if (typeof inputOrSelector === "string") {
    el = formEl.querySelector(inputOrSelector);
  } else if (inputOrSelector instanceof HTMLElement) {
    el = inputOrSelector;
  }
  if (!el) return;

  const name = el.getAttribute("name");
  if (!name) return;

  let value;
  if (el instanceof HTMLInputElement) {
    const type = (el.getAttribute("type") || "").toLowerCase();
    if (type === "checkbox") {
      value = el.checked;
    } else if (type === "number" || type === "range") {
      const v = el.value.trim();
      value = v === "" ? "" : Number(v);
    } else {
      value = el.value;
    }
  } else if (el instanceof HTMLSelectElement) {
    if (el.multiple) {
      value = Array.from(el.selectedOptions).map(o => o.value);
    } else {
      value = el.value;
    }
  } else if (el instanceof HTMLTextAreaElement) {
    value = el.value;
  } else {
    // Fallback: try value property if present
    value = /** @type {any} */ (el).value ?? "";
  }

  foundry.utils.setProperty(this._draft, name, value);
}


  static async _handleSubmit(event, form, formData) {
    const data = formData.object;

    const newConversation = new Conversation([], -1, data.background);
    newConversation.name = data.name ?? ""
    newConversation.weather = data.weather ?? "scene"
    const needsName = newConversation.name === ""

    this._draft.participants.forEach(p => {
      const participant = new Participant(p.name, p.image, p.actor);
      participant.isRevealed = p.isRevealed;
      newConversation.participants.push(participant);
      if (needsName) {
        if (newConversation.name != "") newConversation.name += "|";
        newConversation.name += p.name
      }
    });

    if (this.isEditing) {
      newConversation.id = this.initial.id
      newConversation.speaker = this.initial.speaker

      if (newConversation.speaker >= this._draft.participants.length) {
        newConversation.speaker = -1
      }
    }

    game.krisconvoui.conversation = newConversation;
    // SaveConversation() broadcasts internally, no separate call needed
    await SaveConversation(newConversation);
    updateConvoUI()
    updateButtonUI()
  }
}

export class LoadConversationForm extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "load-conversation-form",
    title: "Load Conversation",
    tag: "form",                // root element is <form>
    width: 400,
    resizable: true,
    classes: ["kris-convo-ui", "convoui-load-form"],
    form: {
      handler: LoadConversationForm._onSubmit,
      submitOnChange: false,
      closeOnSubmit: true
    },
    actions: {
      "refresh-list": LoadConversationForm._onRefresh
    }
  };

  // IMPORTANT: PARTS must be its own static property
  static PARTS = {
    body: { template: "modules/kris-convo-ui/templates/load-conversation.hbs" }
  };

  constructor(options = {}) {
    super(options);

    // We'll cache the choices here so we don't have to re-scan journals on submit.
    // Each entry is { id, name, journalName }
    this._conversations = [];
  }

  /**
   * Build the list of available conversations.
   * This re-runs whenever the app renders.
   */
  async _prepareContext() {
    // find all journal pages flagged as convo-data
    const conversations = [];
    for (const j of getConvoJournals()) {
      for (const p of j.pages) {
        // each page is one conversation chunk
        conversations.push({
          id: p.id,
          name: p.name || "(unnamed conversation)",
          journalName: j.name || "(unnamed journal)"
        });
      }
    }

    // sort them in some stable way (by journal then page name)
    conversations.sort((a, b) => {
      const ja = a.journalName.localeCompare(b.journalName);
      if (ja !== 0) return ja;
      return a.name.localeCompare(b.name);
    });

    // store internally so submit can look them up
    this._conversations = conversations;

    return {
      conversations, // passed to template
    };
  }

  /**
   * Click handler for "Refresh" button (optional convenience).
   * Just re-render to rebuild the list.
   */
  static _onRefresh(event, target) {
    this.render();
  }

  /**
   * Form submit.
   * We expect a `selectedId` from the form.
   */
  static async _onSubmit(event, formEl, formData) {
    const data = formData.object;
    const chosenId = data.selectedId;

    if (!chosenId) {
      ui.notifications?.warn("No conversation selected.");
      return;
    }


    const convo = await LoadConversationById(chosenId)
    game.krisconvoui.conversation = convo
    updateConvoUI()
    updateButtonUI()

    // LoadConversationById() doesn't go through SaveConversation(), so
    // unlike most other conversation changes this one needs an explicit
    // broadcast to sync players onto the newly-loaded conversation.
    broadcastConversation()
  }
}
