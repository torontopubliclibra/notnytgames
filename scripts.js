async function loadGames() {
    const gameList = document.querySelector(".game-list");
    const filterBar = document.querySelector(".filter-bar");
    const filterTags = filterBar.querySelector(".filter-tags");
    const allTagInput = filterTags.querySelector(".clear-filter input");
    const filterToggle = filterBar.querySelector(".filter-toggle");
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
    mobileScreen.addEventListener("change", syncCategoryVisibility);
    syncCategoryVisibility();

    try {
        const response = await fetch("./games.json");
        if (!response.ok) {
            throw new Error(`Failed to load games: ${response.status}`);
        }

        const { games } = await response.json();
        const tags = [...new Set(games.flatMap((game) => game.tags))].sort();
        const tagInputs = tags.map((tag) => {
            const label = document.createElement("label");
            const input = document.createElement("input");
            input.type = "radio";
            input.name = "tag";
            input.value = tag;
            label.append(input, document.createTextNode(tag));
            filterTags.insertBefore(label, filterTags.querySelector(".clear-filter"));
            return input;
        });

        const entries = games.map((game) => {
            const link = document.createElement("a");
            link.href = game.url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";

            const article = document.createElement("article");
            article.className = "game-item";

            const name = document.createElement("h2");
            name.textContent = game.name;
            const description = document.createElement("p");
            description.textContent = game.description;

            article.append(name, description);
            link.append(article);
            return { game, link };
        });

        const noMatches = document.createElement("article");
        noMatches.textContent = "No games match the selected tag.";
        noMatches.hidden = true;
        gameList.replaceChildren(...entries.map((entry) => entry.link), noMatches);

        let selectedTag = null;

        function updateGames() {
            selectedTag = tagInputs.find((input) => input.checked) || null;
            filterToggle.querySelector(".filter-toggle-category").textContent =
                selectedTag ? selectedTag.value : "all";
            let visibleCount = 0;
            entries.forEach(({ game, link }) => {
                link.hidden = selectedTag ? !game.tags.includes(selectedTag.value) : false;
                if (!link.hidden) visibleCount++;
            });
            noMatches.hidden = visibleCount > 0;
            window.scrollTo({ top: 0, behavior: "smooth" });
        }

        filterBar.addEventListener("change", updateGames);
        document.querySelector("header a.title").addEventListener("click", () => {
            allTagInput.checked = true;
            updateGames();
            if (mobileScreen.matches) syncCategoryVisibility();
        });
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

loadGames();