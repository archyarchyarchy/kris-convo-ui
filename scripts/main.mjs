import * as partyUI from "./partyui.mjs";
import * as convoUI from "./convoui.mjs";
import * as convoData from "./convodata.mjs";
import * as settings from "./settings.mjs";
import { CreateConversationForm, LoadConversationForm } from "./convoform.mjs";
import { ParticipantEditForm } from "./participantform.mjs";

Hooks.on('createActor', partyUI.updatePartyUI);
Hooks.on('updateActor', partyUI.updatePartyUI);
Hooks.on('deleteActor', partyUI.updatePartyUI);
//Hooks.on('createJournalEntry', (journal) => onJournalChange(journal));
//Hooks.on('deleteJournalEntry', (journal) => onJournalChange(journal));
//Hooks.on('updateJournalEntry', (journal) => onJournalChange(journal));
//Hooks.on('createJournalEntryPage', (page) => onJournalPageChange(page));
//Hooks.on('updateJournalEntryPage', (page) => onJournalPageChange(page));
//Hooks.on('deleteJournalEntryPage', (page) => onJournalPageChange(page));
Hooks.on("createChatMessage", (message) => { partyUI.showDiceRoll(message) });

Hooks.once("ready", () => {
    const MOD = "kris-convo-ui"
    console.log("[ConvoUI] INFO: Initializing module...");

    game.krisconvoui = {
        FLAG_USE_CONVOUI: true,
        FLAG_USE_PARTYUI: true,
        MODULE: MOD,
        SOCKCHANNEL: `module.${MOD}`,
        conversation: null,
        convoIsCollapsed: false,
        partyIsCollapsed: false,
        partySpeakers: [],
        gmIsSpeaking: false,
        hideConversation: false,
        boardModeActive: false,
        boardModeSavedConvoCollapsed: false,
        boardModeSavedPartyCollapsed: false
    };

    settings.initializeSettings();
    game.krisconvoui.isCollapsed = game.settings.get(MOD, "defaultCollapsed")

    convoUI.initializeConvoUI();

    partyUI.initializePartyUI();

    updateButtonUI();

    initializeSockets();

    if (game.user.isGM) convoData.broadcastConversation();

    if (game.user.isGM && game.settings.get(MOD, "enableDiscordIntegration")) {
        const ws = new WebSocket("ws://127.0.0.1:21999");
        ws.addEventListener("open", () => console.log("Connected to local Discord bot"));
        ws.addEventListener("message", (ev) => {
            const SOCKCHANNEL = game.krisconvoui.SOCKCHANNEL
            const data = JSON.parse(ev.data);

            if (data.name === game.user.name) {
                // The GM is speaking -- highlight whichever conversation
                // participant is currently set as the speaker, rather than
                // tracking a party actor like the player branch below does.
                game.krisconvoui.gmIsSpeaking = (data.t === "start");
                convoUI.refreshSpeakerHighlight();
                game.socket.emit(SOCKCHANNEL, { t: "gm-speaking", data: game.krisconvoui.gmIsSpeaking });
                return;
            }

            var selectedActor = null
            //const ownedActorUserPairs = [];
            for (const user of game.users.contents.filter((user) => !user.isGM)) {
                for (const actor of game.actors.contents) {
                    const userOwnsActor = actor.testUserPermission(user, foundry.CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER, { exact: true });
                    if (userOwnsActor) {
                        if (data.name == user.name) {
                            selectedActor = actor;
                            break;
                        }

                        // TODO: Map to an internal list keeping track of discord usernames + Foundry usernames
                        //ownedActorUserPairs.push({ userName: user.name, actorName: actor.name });
                    }
                }
            }

            if (data.t === "start") {
                if (selectedActor) {
                    if (!game.krisconvoui.partySpeakers.includes(selectedActor.id))
                    game.krisconvoui.partySpeakers.push(selectedActor.id);
                }
            } 
            else if (data.t === "stop") {
                if (selectedActor) {
                    const index = game.krisconvoui.partySpeakers.indexOf(selectedActor.id);
                    if (index !== -1) game.krisconvoui.partySpeakers.splice(index, 1);
                }
            }

            partyUI.refreshSpeakingIndicators()
            game.socket.emit(SOCKCHANNEL, { t: "discord-speakers", data: JSON.stringify(game.krisconvoui.partySpeakers) });
        });

        ws.addEventListener("close", () => console.warn("Lost WS connection to bot"));
    }
});

export function updateButtonUI() {
    const convoIsCollapsed = game.krisconvoui.convoIsCollapsed
    const partyIsCollapsed = game.krisconvoui.partyIsCollapsed

    if (!game.krisconvoui.FLAG_USE_CONVOUI && !game.krisconvoui.FLAG_USE_PARTYUI) return;

    const button_panel = document.getElementById("convoui-panel-buttons")
    button_panel.innerHTML = ""
    if (game.krisconvoui.conversation?.background) {
        button_panel.innerHTML += `<button type="button" id="convoui-hide-bg-button" title="Toggle board mode" class="ui-control plain icon fa-solid ${game.krisconvoui.boardModeActive ? "fa-comments" : "fa-chess-board"}"></button>`
    }
    button_panel.innerHTML += `<button type="button" id="convoui-toggle-button" title="Toggle conversation panel" class="ui-control plain icon fa-solid ${convoIsCollapsed ? "fa-chevron-down" : "fa-chevron-up"}"></button>`
    if (game.user.isGM) {
        button_panel.innerHTML += '<button type="button" id="convoui-load-button" title="Load Conversation" class="ui-control plain icon fa-solid fa-folder-open"></button>'
        button_panel.innerHTML += '<button type="button" id="convoui-new-button" title="Create Conversation" class="ui-control plain icon fa-solid fa-comment-medical"></button>'
        if (game.krisconvoui.conversation !== null) {
            button_panel.innerHTML += '<button type="button" id="convoui-edit-button" title="Edit Conversation" class="ui-control plain icon fa-solid fa-pen-to-square"></button>'
            button_panel.innerHTML += '<button type="button" id="convoui-add-participant-button" title="Add Participant" class="ui-control plain icon fa-solid fa-user-plus"></button>'
            button_panel.innerHTML += '<button type="button" id="convoui-clear-button" title="Close Conversation (keeps it saved)" class="ui-control plain icon fa-solid fa-eject"></button>'
            button_panel.innerHTML += '<button type="button" id="convoui-delete-button" title="Delete Conversation" class="ui-control plain icon fa-solid fa-trash danger"></button>'
        }
    
        const load_button = document.getElementById("convoui-load-button")
        load_button.addEventListener('click', () => {
            new LoadConversationForm().render(true);
        });

        const new_button = document.getElementById("convoui-new-button")
        new_button.addEventListener('click', () => {
            new CreateConversationForm(null).render(true);
        });

        if (game.krisconvoui.conversation !== null) {
            const edit_button = document.getElementById("convoui-edit-button")
            edit_button.addEventListener('click', () => { 
                if (game.krisconvoui.conversation === null) return;
                new CreateConversationForm(game.krisconvoui.conversation).render(true);
            });

            const add_participant_button = document.getElementById("convoui-add-participant-button")
            add_participant_button.addEventListener('click', () => {
                if (game.krisconvoui.conversation === null) return;
                new ParticipantEditForm(null, (result) => {
                    const participant = new convoData.Participant(result.name, result.image, result.actor);
                    // addParticipant() already saves and broadcasts internally.
                    game.krisconvoui.conversation.addParticipant(participant);
                    convoUI.updateConvoUI();
                }).render(true);
            });

            const clear_button = document.getElementById("convoui-clear-button")
            clear_button.addEventListener('click', () => {
                game.krisconvoui.conversation = null;
                convoUI.updateConvoUI();
                updateButtonUI();
                // Direct assignment to null doesn't go through a self-saving
                // mutator, so this needs an explicit broadcast to players.
                convoData.broadcastConversation();
            });

            const delete_button = document.getElementById("convoui-delete-button")
            delete_button.style.color = "#ff0000";
            delete_button.addEventListener('click', () => {
                if (game.krisconvoui.conversation === null) return;

                const confirmed = confirm(`Delete conversation?`);
                if (!confirmed) return;

                convoData.DeleteConversationById(game.krisconvoui.conversation.id)
                game.krisconvoui.conversation = null;
                convoUI.updateConvoUI();
                updateButtonUI();
                // Deletion doesn't go through a self-saving mutator, so this
                // needs an explicit broadcast to players.
                convoData.broadcastConversation();
            });
        }
    }    

    const convo_toggle = document.getElementById("convoui-toggle-button")
    convo_toggle.addEventListener('click', () => {
        game.krisconvoui.convoIsCollapsed = !game.krisconvoui.convoIsCollapsed;
        convoUI.updateConvoUI()
        updateButtonUI()
    });

    const hide_bg_button = document.getElementById("convoui-hide-bg-button")
    hide_bg_button?.addEventListener('click', () => {
        // Local to this client only -- each player chooses independently
        // whether to switch into board mode, so this isn't broadcast to others.
        if (!game.krisconvoui.boardModeActive) {
            // Entering board mode: remember the current collapse states so
            // leaving board mode can restore them instead of always
            // un-collapsing, in case the player already had either collapsed
            // via its own individual toggle beforehand.
            game.krisconvoui.boardModeSavedConvoCollapsed = game.krisconvoui.convoIsCollapsed;
            game.krisconvoui.boardModeSavedPartyCollapsed = game.krisconvoui.partyIsCollapsed;

            game.krisconvoui.boardModeActive = true;
            game.krisconvoui.hideConversation = true;
            game.krisconvoui.convoIsCollapsed = true;
            game.krisconvoui.partyIsCollapsed = true;
        } else {
            game.krisconvoui.boardModeActive = false;
            game.krisconvoui.hideConversation = false;
            game.krisconvoui.convoIsCollapsed = game.krisconvoui.boardModeSavedConvoCollapsed;
            game.krisconvoui.partyIsCollapsed = game.krisconvoui.boardModeSavedPartyCollapsed;
        }

        convoUI.updateConvoUI();
        partyUI.updatePartyUI();
        updateButtonUI();
    });
}

function initializeSockets() {
    console.log("[ConvoUI] INFO: Initializing sockets");
    const SOCKCHANNEL = game.krisconvoui.SOCKCHANNEL

    game.socket.on(SOCKCHANNEL, (msg) => {
        switch (msg.t) {
            case "convo-sync": {
                if (game.user.isGM) break;

                const parsed = JSON.parse(msg.convo)

                if (parsed == null) {
                    game.krisconvoui.conversation = null
                }
                else {
                    game.krisconvoui.conversation = convoData.Conversation.fromJSON(parsed);
                }
                convoUI.updateConvoUI();
                // The board-mode button's visibility depends on whether the
                // synced conversation has a background, so the button panel
                // needs rebuilding here too, not just the conversation panels.
                updateButtonUI();
                break;
            }
            case "request-snapshot": {
                if (!game.user.isGM) break;
                console.log("[ConvoUI] Received request-snapshot")
                // Goes through broadcastConversation() rather than emitting
                // the raw conversation directly, so a newly-joined player
                // gets the same redaction of unrevealed participants as
                // everyone else.
                convoData.broadcastConversation();
                break;
            }
            case "discord-speakers": {
                if (game.user.isGM) break;
                const parsed = JSON.parse(msg.data);

                if (parsed != null && game.krisconvoui.partySpeakers != parsed) {
                    game.krisconvoui.partySpeakers = parsed
                    partyUI.refreshSpeakingIndicators()
                }

                break;
            }
            case "gm-speaking": {
                if (game.user.isGM) break;
                game.krisconvoui.gmIsSpeaking = msg.data;
                convoUI.refreshSpeakerHighlight();
                break;
            }
        }
    });

    if (!game.user.isGM) {
        console.log("[ConvoUI] Emitted request-snapshot")
        game.socket.emit(SOCKCHANNEL,
            { t: "request-snapshot" }
        );
    }
}
