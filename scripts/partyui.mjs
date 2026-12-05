import { openSheetForName } from "./sheetlookup.mjs";
import { buildHudCard } from "./hudcard.mjs";

/** Reads the up-to-4 configured {label, path} stat slots (set via the Party Stats config form). */
function getStatConfig(MOD) {
    return (game.settings.get(MOD, "partyStats") ?? []).filter(s => s.path);
}

/**
 * Resolves a dot-notation attribute path against an actor. System-agnostic:
 * doesn't assume any particular data model. Objects aren't displayable and
 * resolve to null -- point the path at the primitive field itself (e.g.
 * "system.attributes.hp.value", not "system.attributes.hp").
 */
function resolvePrimitive(actor, path) {
    if (!path) return null;
    const raw = foundry.utils.getProperty(actor, path);
    if (raw == null || typeof raw === "object") return null;
    return String(raw);
}

/** Combines a stat's primary/secondary paths into "value1" or "value1/value2". */
function resolveStatValue(actor, path, path2) {
    const primary = resolvePrimitive(actor, path);
    if (primary == null) return null;
    if (!path2) return primary;

    const secondary = resolvePrimitive(actor, path2);
    return secondary == null ? primary : `${primary}/${secondary}`;
}

export function initializePartyUI() {
    if (!game.krisconvoui.FLAG_USE_PARTYUI) return;

    console.log("[ConvoUI] INFO: Setting up a party...")

    // CREATE WRAPPER DIV
    const wrapper = document.createElement("div");
    wrapper.classList.add("convoui-party-wrapper");
    wrapper.id = "convoui-party-wrapper"
  
    // APPEND WRAPPER
    const target = document.getElementById("ui-bottom") ?? document.body
    target.insertBefore(wrapper, target.children[0])

    // FILL IN PARTY
    updatePartyUI();
}

export function updatePartyUI() {
    const MOD = game.krisconvoui.MODULE;
    const isCollapsed = game.krisconvoui.partyIsCollapsed;

    const party_wrapper = document.getElementById('convoui-party-wrapper');
    party_wrapper.innerHTML = '';

    const statConfig = getStatConfig(MOD);

    // LOOP THROUGH ACTORS OWNED BY PLAYERS
    const pcs = game.actors.filter(actor => actor.hasPlayerOwner);

    // Sort actors by their owning player's name (non-GMs only)
    const sortedActors = pcs.sort((a, b) => {
        const ownerA = getOwningPlayer(a);
        const ownerB = getOwningPlayer(b);

        // If one has an owner and the other doesn't, unowned go last
        if (!ownerA && ownerB) return 1;
        if (ownerA && !ownerB) return -1;

        // If both have owners, compare by user name
        if (ownerA && ownerB) {
            return ownerA.name.localeCompare(ownerB.name, undefined, { sensitivity: 'base' });
        }

        // If neither have owners, sort alphabetically by actor name
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });

    sortedActors.forEach(actor => {
        const portraitWidth = game.settings.get(MOD, "portraitWidth");
        const portraitHeight = isCollapsed ? 24 : game.settings.get(MOD, "portraitHeight");
        const isCharacter = actor.type.toUpperCase() === "CHARACTER";

        // Non-character actors (vehicles, etc.) get rendered at half size;
        // when collapsed everyone uses the same small fixed height.
        const width = isCharacter ? portraitWidth : portraitWidth / 2;
        const height = isCharacter || isCollapsed ? portraitHeight : portraitHeight / 2;

        const stats = statConfig
            .map(s => ({ label: s.label, value: resolveStatValue(actor, s.path, s.path2) }))
            .filter(s => s.value != null);

        const character_card = buildHudCard({
            width,
            height,
            showImage: !isCollapsed,
            image: actor.img,
            name: actor.name,
            showBanner: game.settings.get(MOD, "enableNameBar"),
            highlighted: actor.testUserPermission(game.user, "OWNER") && !game.user.isGM,
            stats
        });

        character_card.id = "convoui-" + actor.id;
        const discordEnabled = game.settings.get(MOD, "enableDiscordIntegration");
        const isSpeaking = discordEnabled && game.krisconvoui.partySpeakers.includes(actor.id);
        character_card.classList.toggle("convoui-silent", discordEnabled && !isSpeaking);
        character_card.classList.toggle("hud-card-talking", isSpeaking);

        // Add to wrapper
        party_wrapper.appendChild(character_card);

        // Unlike the conversation panels, the whole party card (not just
        // the image or banner) opens the sheet when clicked.
        if (game.settings.get(MOD, "enableSheetClick")) {
            character_card.addEventListener('click', (event) => {
                openSheetForName(event, actor, actor.name);
            });
        }
    });

    // Add a toggle button for PartyUI
    const party_toggle = document.createElement("button");
    party_toggle.id = "partyui-toggle-button";
    party_toggle.classList.add("ui-control");
    party_toggle.classList.add("plain");
    party_toggle.classList.add("icon");
    party_toggle.classList.add("fa-solid");
    party_toggle.classList.add(isCollapsed ? "fa-chevron-down" : "fa-chevron-up")
    party_toggle.title = "Toggle party bar";
    party_toggle.style.pointerEvents = "all";
    party_wrapper.appendChild(party_toggle);

    party_toggle.addEventListener('click', () => {
        game.krisconvoui.partyIsCollapsed = !game.krisconvoui.partyIsCollapsed;
        updatePartyUI();
    });
};

/**
 * Toggles the "currently speaking" indicator on existing party cards
 * without rebuilding the party HUD. Cheaper than updatePartyUI() for
 * the high-frequency start/stop events relayed from the Discord bot,
 * which don't change who's in the party, only who's speaking.
 */
export function refreshSpeakingIndicators() {
    const party_wrapper = document.getElementById('convoui-party-wrapper');
    if (!party_wrapper) return;

    const discordEnabled = game.settings.get(game.krisconvoui.MODULE, "enableDiscordIntegration");

    party_wrapper.querySelectorAll('[id^="convoui-"]').forEach(card => {
        const actorId = card.id.slice("convoui-".length);
        const isSpeaking = discordEnabled && game.krisconvoui.partySpeakers.includes(actorId);
        card.classList.toggle("convoui-silent", discordEnabled && !isSpeaking);
        card.classList.toggle("hud-card-talking", isSpeaking);
    });
}

export function showDiceRoll(message) {
    // Only handle rolls
    if (!message.isRoll) return;

    const speaker = message.speaker;
    if (!speaker?.actor) return;

    const actor = game.actors.get(speaker.actor);
    if (!actor) return;

    // Find the portrait in the HUD
    const portrait = document.getElementById("convoui-" + actor.id);
    //const portrait = document.querySelector(
    //  `.convoui-rectangle .character-panel[data-actor-id="${actor.id}"]`
    //);
    if (!portrait) return;

    // Extract roll result
    const rollTotal = message.rolls?.[0]?.total ?? null;
    if (rollTotal === null) return;

    // Create overlay
    const overlay = document.createElement("div");
    overlay.classList.add("convoui-roll-overlay");
    overlay.innerText = rollTotal;
    portrait.appendChild(overlay);

    // Animate + remove after 2 seconds
    setTimeout(() => {
    overlay.classList.add("fade-out");
    setTimeout(() => overlay.remove(), 500);
    }, 1500);
}

function getOwningPlayer(actor) {
  for (const [userId, level] of Object.entries(actor.ownership)) {
    const user = game.users.get(userId);
    if (!user || user.isGM) continue; // skip GMs
    if (level >= 3) return user;
  }
  return null;
}