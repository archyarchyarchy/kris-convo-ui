import { Participant, Conversation, LoadConversationById } from "./convodata.mjs";
import { openSheetForName } from "./sheetlookup.mjs";
import { buildHudCard } from "./hudcard.mjs";
import { updateConvoWeather } from "./convoweather.mjs";

/** GM-only quick-remove side button, shared by the revealed and hidden participant cards. */
function buildRemoveButton(conversation, participant) {
    return {
        iconClass: "fa-trash",
        danger: true,
        onClick: (ev) => {
            ev.stopPropagation();
            const confirmed = confirm(`Remove ${participant.getName()} from the conversation?`);
            if (!confirmed) return;
            // removeParticipant() already saves and broadcasts via save()
            conversation.removeParticipant(participant);
            updateConvoUI();
        }
    };
}

export async function initializeConvoUI() {
    const MOD = game.krisconvoui.MODULE

    // Create the journal entry to hold the data - Currently done in SaveConversation()
    /*
    if (!game.journal.getName("ConvoUI")) {
        await JournalEntry.create({ 
            name: "ConvoUI",
            flags: { MOD: { type: "convo-data" } },
            ownership: { [game.user.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER },
        });
    }
    */
    

    // Avoid double-injecting on hot reloads
    if (document.getElementById("convui-convo-wrapper")) {
        return;
    }

    console.log("[ConvoUI] INFO: Engaging in conversation...")

    // Prefer attaching under #interface; fallback to <body>
    const wrapper = document.createElement("div");
    wrapper.id = "convoui-convo-wrapper";
    wrapper.classList.add("convoui-convo-wrapper")
    
    const left_panel = document.createElement("div")
    left_panel.classList.add("convoui-left")
    left_panel.id = "convoui-panel-buttons"
    wrapper.appendChild(left_panel)

    const center_panel = document.createElement("div")
    center_panel.classList.add("convoui-center")
    center_panel.id = "convoui-panel-speaker"
    wrapper.appendChild(center_panel)

    const right_panel = document.createElement("div")
    right_panel.classList.add("convoui-right")
    right_panel.id = "convoui-panel-participant"
    wrapper.appendChild(right_panel)

    const root = document.getElementById("ui-middle") ?? document.body
    root.insertBefore(wrapper, document.getElementById("ui-bottom"));

    updateConvoUI()
}

/** Rebuilds just the speaker card. Shared by updateConvoUI() (full rebuild)
 *  and refreshSpeakerHighlight() (speaker-only updates). */
function renderSpeakerPanel(conversation) {
    const speaker_panel = document.getElementById("convoui-panel-speaker")
    speaker_panel.innerHTML = ""

    if (conversation != null && conversation.getSpeaker() && !game.krisconvoui.convoIsCollapsed) {
        const speaker = conversation.getSpeaker()

        const speaker_card = buildHudCard({
            width: "350px",
            aspectRatio: "3 / 4",
            image: speaker?.getImage(),
            placeholderText: "No Speaker",
            name: speaker?.getName(),
            showBanner: Boolean(speaker),
            onImageClick: game.user.isGM ? () => {
                conversation.clearSpeaker()
                refreshSpeakerHighlight()
            } : null,
            onBannerClick: (event) => {
                const currentSpeaker = game.krisconvoui.conversation.getSpeaker();
                if (!currentSpeaker) return;

                const actor = fromUuidSync(currentSpeaker.actor);
                openSheetForName(event, actor, currentSpeaker.getName());
            }
        });

        speaker_card.classList.toggle("hud-card-talking", !!game.krisconvoui.gmIsSpeaking);

        speaker_panel.appendChild(speaker_card);
    }
}

/**
 * Recomputes and applies "isCollapsed"-dependent visual state: background
 * brightness, whether NPC panels are hidden, and the button panel's anchor
 * width. isCollapsed depends on whether there's a current speaker (not just
 * the manual collapse toggle), so this needs to re-run on every speaker
 * change, not just on the manual collapse button and full rebuilds.
 */
function applyCollapsedState(conversation) {
    const isCollapsed = game.krisconvoui.convoIsCollapsed || conversation == null || !conversation.getSpeaker()

    // Dim the weather overlay together with the background it sits on
    const brightness = !isCollapsed ? "brightness(0.6)" : "brightness(1.0)";
    for (const id of ["convoui-background", "convoui-weather"]) {
        const element = document.getElementById(id);
        if (element) element.style.filter = brightness;
    }

    const participant_panels = document.querySelectorAll(".convoui-speakernpc");
    participant_panels.forEach(panel => {
        panel.toggleAttribute("hidden", (isCollapsed || !game.krisconvoui.FLAG_USE_CONVOUI))
    });

    const buttons_panel = document.getElementById("convoui-panel-buttons")
    if (buttons_panel) {
        buttons_panel.style.width = isCollapsed || conversation === null || !game.krisconvoui.FLAG_USE_CONVOUI ? "auto" : "100%"
    }
}

/**
 * Rebuilds the speaker card and toggles dim/highlight classes on the
 * existing participant cards, without rebuilding the participant panel.
 * Safe to use in place of updateConvoUI() specifically for setSpeaker()/
 * clearSpeaker() -- it does NOT handle participants being added, removed,
 * revealed, or hidden, since those change which cards need to exist at all.
 */
export function refreshSpeakerHighlight() {
    if (!game.krisconvoui.FLAG_USE_CONVOUI) return;

    const conversation = game.krisconvoui.conversation;
    renderSpeakerPanel(conversation);
    applyCollapsedState(conversation);

    const participant_panel = document.getElementById("convoui-panel-participant");
    if (!participant_panel) return;

    const speaker = conversation?.getSpeaker();
    participant_panel.querySelectorAll("[data-index]").forEach(card => {
        const participant = conversation?.participants[Number(card.dataset.index)];
        card.classList.toggle("convoui-npc-dim", !!speaker && speaker !== participant);
        card.classList.toggle("hud-card-highlight", !!speaker && speaker === participant);
        card.classList.toggle("hud-card-talking", !!speaker && speaker === participant && !!game.krisconvoui.gmIsSpeaking);
    });
}

export function updateConvoUI() {
    const conversation = game.krisconvoui.conversation

    if (!game.krisconvoui.FLAG_USE_CONVOUI) {
        return;
    }

    // DISPLAY BACKGROUND
    if (conversation) {
        var background_element = document.getElementById("convoui-background");

        if (background_element === null) {
            background_element = document.createElement("img");
            background_element.id = "convoui-background";
            background_element.classList.add("convoui-background");
            document.body.appendChild(background_element);
        }
        else {
            background_element.innerHTML = ""
        }

        background_element.src = conversation.background;
        background_element.toggleAttribute("hidden", conversation.background == "");
    }


    if (!conversation || conversation.background === "" || game.krisconvoui.hideConversation) {
        // Hide Background
        var background_element = document.getElementById("convoui-background");
        if (background_element !== null) {
            background_element.toggleAttribute("hidden", true);
        }
    }

    // DISPLAY WEATHER (on top of the background, below the panels)
    updateConvoWeather();

    // DISPLAY SPEAKER
    renderSpeakerPanel(conversation);

    // DISPLAY PARTICIPANTS
    const participant_panel = document.getElementById("convoui-panel-participant")
    participant_panel.innerHTML = ""

    if (conversation != null) {
        conversation.participants.forEach((participant, index) => {
            if (!participant.isRevealed) return;

            const speaker = conversation.getSpeaker();

            const character_card = buildHudCard({
                width: 100,
                height: 124,
                image: participant.getImage(),
                name: participant.getName(),
                dimmed: !!speaker && speaker !== participant,
                highlighted: speaker === participant,
                dataset: { actor: participant?.actor || "", name: participant.getName(), index },
                onImageClick: game.user.isGM ? () => {
                    const idx = conversation.participants.indexOf(participant);
                    if (idx != null) {
                        if (idx == conversation.speaker) {
                            conversation.clearSpeaker()
                        }
                        else {
                            conversation.setSpeaker(idx)
                        }

                        refreshSpeakerHighlight()
                    }
                } : null,
                onBannerClick: (event) => {
                    const actor = fromUuidSync(participant.actor);
                    openSheetForName(event, actor, participant.getName());
                },
                sideButtons: game.user.isGM ? [
                    {
                        iconClass: "fa-eye-slash",
                        onClick: (ev) => {
                            ev.stopPropagation();
                            // hideParticipant()/clearSpeaker() already broadcast via save()
                            conversation.hideParticipant(participant);
                            if (conversation.getSpeaker() === participant) {
                                conversation.clearSpeaker();
                            }
                            updateConvoUI();
                        }
                    },
                    buildRemoveButton(conversation, participant)
                ] : []
            });

            character_card.classList.toggle("hud-card-talking", speaker === participant && !!game.krisconvoui.gmIsSpeaking);

            participant_panel.appendChild(character_card);
        });

        // Hidden Participants for the GM
        if (game.user.isGM) {
            conversation.participants.forEach(participant => {
                if (participant.isRevealed) return;

                const character_card = buildHudCard({
                    width: 100,
                    height: 24,
                    showImage: false,
                    name: participant.getName(),
                    onBannerClick: (event) => {
                        const actor = fromUuidSync(participant.actor);
                        openSheetForName(event, actor, participant.getName());
                    },
                    sideButtons: [
                        {
                            iconClass: "fa-eye",
                            onClick: (ev) => {
                                ev.stopPropagation();
                                // revealParticipant()/clearSpeaker() already broadcast via save()
                                conversation.revealParticipant(participant);
                                if (conversation.getSpeaker() === participant) {
                                    conversation.clearSpeaker();
                                }
                                updateConvoUI();
                            }
                        },
                        buildRemoveButton(conversation, participant)
                    ]
                });

                participant_panel.appendChild(character_card);
            });
        }
    }

    applyCollapsedState(conversation);
}