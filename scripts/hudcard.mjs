/**
 * Builds a ".hud-card" element: the image/banner/side-button portrait card
 * shared by the party HUD, the conversation speaker panel, and the
 * conversation participant panels. Each of those has its own mix of sizing,
 * click behaviour and buttons, so this only builds the DOM skeleton -- click
 * handlers, dim/highlight state, etc. are all passed in per-card.
 *
 * @param {object} options
 * @param {number|string} [options.width] - CSS width; a number is treated as px.
 * @param {number|string} [options.height] - CSS height; a number is treated as px.
 * @param {string} [options.aspectRatio] - CSS aspect-ratio, used instead of a fixed height.
 * @param {boolean} [options.showImage=true] - Whether to render the image area at all.
 * @param {string} [options.image] - Image URL. If falsy, placeholderText is shown instead.
 * @param {string} [options.placeholderText] - Text shown when showImage is true but image is falsy.
 * @param {string} [options.name] - Used as the image alt text and the banner text.
 * @param {boolean} [options.showBanner=true] - Whether to render the name banner.
 * @param {boolean} [options.dimmed=false] - Adds the convoui-npc-dim class.
 * @param {boolean} [options.highlighted=false] - Adds the hud-card-highlight class.
 * @param {object} [options.dataset={}] - Extra data-* attributes to set on the card.
 * @param {{label: string, value: string}[]} [options.stats] - Small badges
 *   overlaid on the top-left of the image (e.g. "HP 12/20"). Ignored when
 *   showImage is false.
 * @param {function} [options.onImageClick] - Click handler for the image area.
 * @param {function} [options.onBannerClick] - Click handler for the name banner.
 * @param {{iconClass: string, onClick: function, danger?: boolean}[]} [options.sideButtons] -
 *   Corner buttons (e.g. hide/reveal, quick-remove), stacked vertically at the
 *   card's edge. Presence of any entries also sets position:relative/
 *   overflow:visible on the card so the group can hover at its edge.
 * @returns {HTMLDivElement} The card element, not yet attached to the DOM.
 */
export function buildHudCard({
    width,
    height,
    aspectRatio,
    showImage = true,
    image,
    placeholderText,
    name,
    showBanner = true,
    dimmed = false,
    highlighted = false,
    dataset = {},
    stats = [],
    onImageClick = null,
    onBannerClick = null,
    sideButtons = []
} = {}) {
    const card = document.createElement("div");
    card.className = "hud-card";

    if (width != null) card.style.width = typeof width === "number" ? `${width}px` : width;
    if (height != null) card.style.height = typeof height === "number" ? `${height}px` : height;
    if (aspectRatio) card.style.aspectRatio = aspectRatio;

    if (dimmed) card.classList.add("convoui-npc-dim");
    if (highlighted) card.classList.add("hud-card-highlight");

    for (const [key, value] of Object.entries(dataset)) {
        card.dataset[key] = value;
    }

    if (showImage) {
        const imageCard = document.createElement("div");
        imageCard.className = "hud-card-main";
        if (onImageClick) imageCard.addEventListener("click", onImageClick);

        if (image) {
            const imgElement = document.createElement("img");
            imgElement.src = image;
            imgElement.alt = name ?? "";
            imageCard.appendChild(imgElement);
        } else if (placeholderText) {
            const placeholder = document.createElement("div");
            placeholder.classList.add("hud-card-empty");
            placeholder.textContent = placeholderText;
            imageCard.appendChild(placeholder);
        }

        if (stats.length) {
            const statsRow = document.createElement("div");
            statsRow.classList.add("hud-card-stats");

            stats.forEach(stat => {
                const badge = document.createElement("div");
                badge.classList.add("hud-card-stat");

                if (stat.label) {
                    const label = document.createElement("span");
                    label.classList.add("hud-card-stat-label");
                    label.textContent = stat.label;
                    badge.appendChild(label);
                }

                const value = document.createElement("span");
                value.classList.add("hud-card-stat-value");
                value.textContent = stat.value;
                badge.appendChild(value);

                statsRow.appendChild(badge);
            });

            imageCard.appendChild(statsRow);
        }

        card.appendChild(imageCard);
    }

    if (showBanner) {
        const banner = document.createElement("div");
        banner.classList.add("hud-card-banner");
        banner.textContent = name ?? "";
        if (onBannerClick) banner.addEventListener("click", onBannerClick);
        card.appendChild(banner);
    }

    if (sideButtons.length) {
        card.style.position = "relative";
        card.style.overflow = "visible";

        const btnGroup = document.createElement("div");
        btnGroup.classList.add("hud-card-sidebtn-group");

        sideButtons.forEach(sideButton => {
            const btn = document.createElement("div");
            // Icon classes go directly on the button element (matching the
            // rest of the module's icon buttons) rather than a nested <i> --
            // a nested icon element isn't reliably centered by the parent's
            // flex centering.
            btn.classList.add("hud-card-sidebtn", "fas", sideButton.iconClass);
            if (sideButton.danger) btn.classList.add("danger");

            btn.addEventListener("click", sideButton.onClick);
            btnGroup.appendChild(btn);
        });

        card.appendChild(btnGroup);
    }

    return card;
}
