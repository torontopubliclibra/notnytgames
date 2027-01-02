const BOOKMARKS_KEY = "bookmarkedGames";

// Storage can be unavailable (e.g. blocked by privacy settings) or hold bad data.
function readBookmarks() {
    try {
        const saved = JSON.parse(localStorage.getItem(BOOKMARKS_KEY));
        return new Set(Array.isArray(saved) ? saved : []);
    } catch {
        return new Set();
    }
}

function saveBookmarks(bookmarks) {
    try {
        if (bookmarks.size) {
            localStorage.setItem(BOOKMARKS_KEY, JSON.stringify([...bookmarks]));
        } else {
            localStorage.removeItem(BOOKMARKS_KEY);
        }
    } catch (error) {
        console.warn("Could not save bookmarks:", error);
    }
}

function onMediaChange(media, callback) {
    if (typeof media.addEventListener === "function") {
        media.addEventListener("change", callback);
    } else {
        media.addListener(callback);
    }
}

async function loadGames() {
    const gameList = document.querySelector(".game-list");
    const filterBar = document.querySelector(".filter-bar");
    const filterTags = filterBar.querySelector(".filter-tags");
    const allTagInput = filterTags.querySelector(".clear-filter input");
    const filterToggle = filterBar.querySelector(".filter-toggle");
    const bookmarksFilter = filterBar.querySelector(".bookmarks-filter");
    const mobileScreen = window.matchMedia("(max-width: 768px)");

    function syncCategoryVisibility() {
        const isCollapsed = mobileScreen.matches;
        filterBar.classList.toggle("is-collapsed", isCollapsed);
        filterToggle.setAttribute("aria-expanded", String(!isCollapsed));
    }

    filterToggle.addEventListener("click", () => {
        const isCollapsed = filterBar.classList.toggle("is-collapsed");
        filterToggle.setAttribute("aria-expanded", String(!isCollapsed));
    });
    onMediaChange(mobileScreen, syncCategoryVisibility);
    syncCategoryVisibility();

    try {
        const response = await fetch("./games.json");
        if (!response.ok) {
            throw new Error(`Failed to load games: ${response.status}`);
        }

        const { games } = await response.json();
        if (!Array.isArray(games)) {
            throw new Error("Invalid games data");
        }

        const validGames = games.filter((game) =>
            game
            && typeof game.name === "string"
            && typeof game.url === "string"
            && typeof game.description === "string"
            && Array.isArray(game.tags)
            && game.tags.every((tag) => typeof tag === "string")
        );
        if (!validGames.length) {
            throw new Error("Games data contains no valid games");
        }

        const tags = [...new Set(validGames.flatMap((game) => game.tags))].sort();
        const tagInputs = tags.map((tag) => {
            const label = document.createElement("label");
            const input = document.createElement("input");
            input.type = "radio";
            input.name = "tag";
            input.value = tag;
            label.append(document.createTextNode(tag), input);
            filterTags.insertBefore(label, filterTags.querySelector(".clear-filter"));
            return input;
        });

        // The bookmarks view ignores categories, so none is highlighted in it.
        function syncTagSelection() {
            const current = selectedTag || allTagInput;
            [allTagInput, ...tagInputs].forEach((input) => {
                input.checked = !showBookmarksOnly && input === current;
                input.closest("label").classList.toggle("is-selected", input.checked);
            });
            filterTags.closest("fieldset").disabled = showBookmarksOnly;
            filterToggle.disabled = showBookmarksOnly;
            if (showBookmarksOnly && mobileScreen.matches) syncCategoryVisibility();
        }

        const savedBookmarks = readBookmarks();
        const gameNames = new Set(validGames.map((game) => game.name));
        const bookmarks = new Set([...savedBookmarks].filter((name) => gameNames.has(name)));
        if (bookmarks.size !== savedBookmarks.size) {
            saveBookmarks(bookmarks);
        }

        // Bookmarked games come first, in the user's order; the rest are alphabetical.
        function sortEntries(list) {
            const order = [...bookmarks];
            const rank = new Map(order.map((name, index) => [name, index]));
            return [...list].sort((a, b) =>
                bookmarks.has(b.game.name) - bookmarks.has(a.game.name)
                || (rank.get(a.game.name) ?? Number.MAX_SAFE_INTEGER)
                    - (rank.get(b.game.name) ?? Number.MAX_SAFE_INTEGER)
                || a.game.name.localeCompare(b.game.name));
        }

        // Moves only this card so the others don't replay their entrance animation.
        function placeCard(entry) {
            const sorted = sortEntries(entries);
            const index = sorted.indexOf(entry);
            const previous = sorted[index - 1];
            const next = sorted[index + 1];
            // The last bookmark goes after its neighbour, to stay above the button and divider.
            if (previous && bookmarks.has(entry.game.name) && !(next && bookmarks.has(next.game.name))) {
                previous.card.after(entry.card);
            } else {
                gameList.insertBefore(entry.card, next ? next.card : noMatches);
            }
        }

        let reorderAnimations = [];

        function moveBookmark(entry, target) {
            const positions = window.matchMedia("(prefers-reduced-motion: reduce)").matches
                ? []
                : visibleBookmarks().map(({ card }) => ({ card, rect: card.getBoundingClientRect() }));
            reorderAnimations.forEach((animation) => animation.cancel());
            const order = [...bookmarks];
            const targetIndex = order.indexOf(target.game.name);
            order.splice(order.indexOf(entry.game.name), 1);
            order.splice(targetIndex, 0, entry.game.name);
            bookmarks.clear();
            order.forEach((name) => bookmarks.add(name));
            saveBookmarks(bookmarks);
            placeCard(entry);
            syncReorderControls();
            reorderAnimations = positions.flatMap(({ card, rect }) => {
                const current = card.getBoundingClientRect();
                const x = rect.left - current.left;
                const y = rect.top - current.top;
                return x || y
                    ? [card.animate(
                        [{ transform: `translate(${x}px, ${y}px)` }, { transform: "translate(0, 0)" }],
                        { duration: 220, easing: "ease-out" }
                    )]
                    : [];
            });
        }

        function visibleBookmarks() {
            return sortEntries(entries).filter(({ game, card }) => bookmarks.has(game.name) && !card.hidden);
        }

        function startDrag(entry, event) {
            if (event.button !== 0) return;
            event.preventDefault();

            const { pointerId } = event;
            let { clientX, clientY } = event;
            let lastTarget = null;
            let frame;
            // The class stays on so that moving the card doesn't restart its animations.
            entry.card.classList.add("was-dragged", "is-dragging");
            document.body.classList.add("is-reordering");

            function reorderUnderPointer() {
                const card = document.elementFromPoint(clientX, clientY)?.closest(".game-card");
                if (card === entry.card) return;
                // Wait for the pointer to leave a card before swapping with it again.
                if (card === lastTarget) return;
                lastTarget = card;
                const target = visibleBookmarks().find((other) => other.card === card);
                if (target) moveBookmark(entry, target);
            }

            function autoScroll() {
                const top = document.querySelector("header").getBoundingClientRect().bottom + 40;
                const step = clientY < top ? -10 : clientY > window.innerHeight - 60 ? 10 : 0;
                if (step) {
                    window.scrollBy(0, step);
                    reorderUnderPointer();
                }
                frame = requestAnimationFrame(autoScroll);
            }

            function move(moveEvent) {
                if (moveEvent.pointerId !== pointerId) return;
                ({ clientX, clientY } = moveEvent);
                reorderUnderPointer();
            }

            function end(endEvent) {
                if (endEvent.pointerId !== pointerId) return;
                cancelAnimationFrame(frame);
                window.removeEventListener("pointermove", move);
                window.removeEventListener("pointerup", end);
                window.removeEventListener("pointercancel", end);
                entry.card.classList.remove("is-dragging");
                document.body.classList.remove("is-reordering");
            }

            // Listen on window: moving the card releases any pointer capture on its handle.
            window.addEventListener("pointermove", move);
            window.addEventListener("pointerup", end);
            window.addEventListener("pointercancel", end);
            frame = requestAnimationFrame(autoScroll);
        }

        function reorderWithKeys(entry, handle, event) {
            const offset = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
            if (!offset) return;
            event.preventDefault();

            const visible = visibleBookmarks();
            const target = visible[visible.indexOf(entry) + offset];
            if (!target) return;
            entry.card.classList.add("was-dragged");
            moveBookmark(entry, target);
            handle.focus();
        }

        function createDragHandle(game) {
            const handle = document.createElement("button");
            handle.type = "button";
            handle.className = "drag-handle";
            handle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01"/></svg>';
            handle.setAttribute("aria-label", `Reorder ${game.name}. Use arrow keys to move.`);
            handle.title = "Drag to reorder";
            handle.hidden = true;
            return handle;
        }

        function createBookmarkArrows(entry) {
            const arrows = document.createElement("div");
            arrows.className = "bookmark-arrows";
            arrows.hidden = true;
            [-1, 1].forEach((offset) => {
                const button = document.createElement("button");
                const direction = offset < 0 ? "up" : "down";
                button.type = "button";
                button.setAttribute("aria-label", `Move ${entry.game.name} ${direction}`);
                button.innerHTML = offset < 0
                    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15l7-7 7 7"/></svg>'
                    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg>';
                button.addEventListener("click", () => {
                    const visible = visibleBookmarks();
                    const target = visible[visible.indexOf(entry) + offset];
                    if (!target) return;
                    entry.card.classList.add("was-dragged");
                    moveBookmark(entry, target);
                    button.focus({ preventScroll: true });
                });
                arrows.append(button);
            });
            return arrows;
        }

        function createBookmarkButton(game) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "bookmark-toggle";
            button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-6-4.5L6 21z"/></svg>';
            button.setAttribute("aria-label", `Bookmark ${game.name}`);
            syncBookmarkButton(button, game);
            return button;
        }

        function syncBookmarkButton(button, game) {
            const isBookmarked = bookmarks.has(game.name);
            button.setAttribute("aria-pressed", String(isBookmarked));
            button.title = isBookmarked ? "Remove bookmark" : "Bookmark";
        }

        const entries = validGames.map((game) => {
            const link = document.createElement("a");
            link.href = game.url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";

            const article = document.createElement("article");
            article.className = "game-item";

            if (game.image) {
                const image = document.createElement("img");
                image.className = "game-image";
                image.src = `./assets/${game.image}`;
                image.alt = game.name;
                article.append(image);
            }

            const name = document.createElement("h2");
            name.textContent = game.name;
            const description = document.createElement("p");
            description.textContent = game.description;

            article.append(name, description);
            link.append(article);

            const card = document.createElement("div");
            card.className = "game-card";
            const bookmarkButton = createBookmarkButton(game);
            const dragHandle = createDragHandle(game);
            const entry = { game, card, dragHandle };
            const arrows = createBookmarkArrows(entry);
            entry.arrows = arrows;
            card.append(link, bookmarkButton, dragHandle, arrows);
            bookmarkButton.addEventListener("click", () => toggleBookmark(entry, bookmarkButton));
            dragHandle.addEventListener("pointerdown", (event) => startDrag(entry, event));
            dragHandle.addEventListener("keydown", (event) => reorderWithKeys(entry, dragHandle, event));
            return entry;
        });

        const noMatches = document.createElement("article");
        noMatches.textContent = "No games match the selected tag.";
        noMatches.hidden = true;
        const bookmarkDivider = document.createElement("hr");
        bookmarkDivider.className = "bookmark-divider";
        bookmarkDivider.setAttribute("aria-hidden", "true");
        bookmarkDivider.hidden = true;
        const clearBookmarks = document.createElement("div");
        clearBookmarks.className = "clear-bookmarks";
        clearBookmarks.hidden = true;
        const clearBookmarksButton = document.createElement("button");
        clearBookmarksButton.type = "button";
        clearBookmarksButton.textContent = "Clear bookmarks";
        clearBookmarksButton.addEventListener("click", removeAllBookmarks);
        clearBookmarks.append(clearBookmarksButton);
        gameList.replaceChildren(...sortEntries(entries).map((entry) => entry.card), clearBookmarks, bookmarkDivider, noMatches);

        function removeAllBookmarks() {
            if (!window.confirm("Are you sure you want to clear your bookmarks?")) return;

            const removed = entries.filter(({ game }) => bookmarks.has(game.name));
            bookmarks.clear();
            saveBookmarks(bookmarks);
            entries.forEach(({ game, card }) => syncBookmarkButton(card.querySelector(".bookmark-toggle"), game));
            // Last first, so each card's next neighbour is already in place.
            sortEntries(removed).reverse().forEach(placeCard);
            applyFilters();
            gameList.querySelector(".game-card:not([hidden]) .bookmark-toggle")?.focus({ preventScroll: true });
            scrollToTop();
        }

        function syncBookmarkDivider() {
            const visible = sortEntries(entries).filter(({ card }) => !card.hidden);
            const firstOther = visible.find(({ game }) => !bookmarks.has(game.name));
            const bookmarkCount = visible.filter(({ game }) => bookmarks.has(game.name)).length;
            const boundary = firstOther ? firstOther.card : noMatches;
            clearBookmarks.hidden = !showBookmarksOnly || !bookmarkCount;
            bookmarkDivider.hidden = !firstOther || !bookmarkCount;
            // Only move what is out of place, as reinserting an element replays its animation.
            if (bookmarkDivider.nextSibling !== boundary) gameList.insertBefore(bookmarkDivider, boundary);
            // The button sits above the bookmarks on mobile and below them on desktop.
            if (mobileScreen.matches) {
                if (gameList.firstChild !== clearBookmarks) gameList.prepend(clearBookmarks);
            } else if (clearBookmarks.nextSibling !== bookmarkDivider) {
                gameList.insertBefore(clearBookmarks, bookmarkDivider);
            }
        }

        onMediaChange(mobileScreen, syncBookmarkDivider);

        function syncReorderControls() {
            const visible = visibleBookmarks();
            entries.forEach(({ game, card, dragHandle, arrows }) => {
                const index = visible.findIndex((entry) => entry.card === card);
                const canReorder = visible.length > 1 && bookmarks.has(game.name);
                dragHandle.hidden = !canReorder;
                arrows.hidden = !canReorder;
                card.classList.toggle("can-reorder", canReorder);
                arrows.children[0].setAttribute("aria-disabled", String(index <= 0));
                arrows.children[1].setAttribute("aria-disabled", String(index < 0 || index === visible.length - 1));
            });
        }

        function toggleBookmark(entry, button) {
            const { name } = entry.game;
            if (!bookmarks.delete(name)) bookmarks.add(name);
            saveBookmarks(bookmarks);
            syncBookmarkButton(button, entry.game);
            placeCard(entry);
            applyFilters();
            // Removing a bookmark in the bookmarks view hides the card, so focus the filter instead.
            (entry.card.hidden ? bookmarksFilter : button).focus({ preventScroll: true });
            if (bookmarks.has(name)) scrollToCard(entry.card);
        }

        let selectedTag = null;
        let showBookmarksOnly = false;

        function applyFilters() {
            const hasBookmarks = entries.some(({ game }) => bookmarks.has(game.name));
            showBookmarksOnly = showBookmarksOnly && hasBookmarks;
            bookmarksFilter.hidden = !hasBookmarks;
            bookmarksFilter.setAttribute("aria-pressed", String(showBookmarksOnly));
            bookmarksFilter.title = showBookmarksOnly ? "Show all games" : "Show bookmarks";

            let visibleCount = 0;
            entries.forEach(({ game, card }) => {
                const matchesTag = !selectedTag || game.tags.includes(selectedTag.value);
                card.hidden = showBookmarksOnly ? !bookmarks.has(game.name) : !matchesTag;
                if (!card.hidden) visibleCount++;
            });
            syncTagSelection();
            syncBookmarkDivider();
            syncReorderControls();
            noMatches.hidden = visibleCount > 0;
        }

        function updateGames() {
            selectedTag = tagInputs.find((input) => input.checked) || null;
            filterToggle.querySelector(".filter-toggle-category").textContent =
                selectedTag ? selectedTag.value : "all";
            if (mobileScreen.matches) {
                filterBar.classList.add("is-collapsed");
                filterToggle.setAttribute("aria-expanded", "false");
            }
            applyFilters();
            scrollToTop();
        }

        filterBar.addEventListener("change", updateGames);
        document.querySelector("header a.title").addEventListener("click", (event) => {
            event.preventDefault();
            allTagInput.checked = true;
            showBookmarksOnly = false;
            updateGames();
            if (mobileScreen.matches) syncCategoryVisibility();
        });
        bookmarksFilter.addEventListener("click", () => {
            showBookmarksOnly = !showBookmarksOnly;
            if (showBookmarksOnly) {
                selectedTag = null;
                filterToggle.querySelector(".filter-toggle-category").textContent = "all";
            }
            applyFilters();
            scrollToTop();
        });
        applyFilters();
        tagInputs.forEach((input) => {
            input.addEventListener("click", () => {
                if (selectedTag !== input) return;

                input.checked = false;
                allTagInput.checked = true;
                updateGames();
            });
        });
        filterBar.hidden = false;
    } catch (error) {
        console.error("Could not load games:", error);
        const message = document.createElement("article");
        message.textContent = "Could not load games. Please try again later.";
        gameList.replaceChildren(message);
    }
}

async function loadLastUpdated() {
    try {
        const response = await fetch("./sitemap.xml");
        if (!response.ok) {
            throw new Error(`Failed to load sitemap: ${response.status}`);
        }

        const sitemap = new DOMParser().parseFromString(await response.text(), "application/xml");
        if (sitemap.querySelector("parsererror")) {
            throw new Error("Invalid sitemap XML");
        }
        const siteUrl = new URL(document.querySelector('meta[property="og:url"]').content).href;
        const home = [...sitemap.getElementsByTagNameNS("*", "url")].find((entry) => {
            const loc = entry.getElementsByTagNameNS("*", "loc")[0]?.textContent.trim();
            return loc && new URL(loc).href === siteUrl;
        });
        const lastmod = home?.getElementsByTagNameNS("*", "lastmod")[0]?.textContent.trim();
        const date = new Date(lastmod);
        if (!lastmod || Number.isNaN(date.getTime())) {
            throw new Error("Sitemap has no valid last modification date for the home page");
        }

        const container = document.querySelector(".last-updated");
        const time = container.querySelector("time");
        time.dateTime = lastmod;
        time.textContent = new Intl.DateTimeFormat(undefined, {
            year: "numeric",
            month: "long",
            day: "numeric",
            timeZone: "UTC"
        }).format(date);
        container.hidden = false;
    } catch (error) {
        console.warn("Could not load last updated date:", error);
    }
}

let returningToTop = false;

function scrollToCard(card) {
    returningToTop = false;
    card.scrollIntoView({ block: "center", behavior: "smooth" });
}

// Opens the header as the scroll starts, rather than popping it open on arrival.
function scrollToTop() {
    returningToTop = window.scrollY >= 5;
    document.querySelector("header").classList.remove("is-scrolled");
    window.scrollTo({ top: 0, behavior: "smooth" });
}

// Separate hide and show points stop the header's change in height from causing flicker.
function syncHeaderScroll() {
    if (returningToTop) {
        returningToTop = window.scrollY >= 5;
        return;
    }
    const header = document.querySelector("header");
    const scrollable = document.documentElement.scrollHeight - window.innerHeight;
    // The hide point must exceed the height the header loses, or it would bounce back open.
    if (window.scrollY > 140 && scrollable > 280) {
        header.classList.add("is-scrolled");
    } else if (window.scrollY < 5) {
        header.classList.remove("is-scrolled");
    }
}

window.addEventListener("scroll", syncHeaderScroll, { passive: true });
// Scrolling by hand takes over from an automatic return to the top.
["wheel", "touchstart", "keydown"].forEach((type) => {
    window.addEventListener(type, () => { returningToTop = false; }, { passive: true });
});
syncHeaderScroll();
loadGames();
loadLastUpdated();