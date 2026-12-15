const catalog = document.querySelector(".catalog");
const controls = catalog.querySelector(".catalog-toolbar");
const buttons = [...controls.querySelectorAll("[data-category]")];
const search = controls.querySelector("input");
const countLabel = catalog.querySelector(".catalog-count");
const sections = [...catalog.querySelectorAll(".catalog-section")];
const enemyRules = catalog.querySelector(".enemy-rules");
let selectedCategory = "buildings";

function updateCatalog() {
  const terms = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const searching = terms.length > 0;
  let count = 0;
  catalog.classList.toggle("searching", searching);
  if (searching) enemyRules.open = true;

  for (const section of sections) {
    const showSection = searching || section.id === selectedCategory;
    let matches = 0;
    for (const entry of section.querySelectorAll(".catalog-entry")) {
      const haystack = (entry.textContent + " " + (entry.dataset.key || "")).toLowerCase();
      entry.hidden = !terms.every(term => haystack.includes(term));
      if (showSection && !entry.hidden) {
        entry.parentElement.dataset.tint = String((count + matches) % 5);
        matches += 1;
      }
    }
    section.hidden = !showSection || matches === 0;
    if (!section.hidden) count += matches;
  }

  for (const button of buttons) {
    button.setAttribute("aria-pressed", String(!searching && button.dataset.category === selectedCategory));
  }

  countLabel.hidden = !searching;
  countLabel.textContent = count
    ? count + (count === 1 ? " entry" : " entries")
    : "No entries match. Try a different name, role or resource.";
}

for (const button of buttons) {
  button.addEventListener("click", () => {
    selectedCategory = button.dataset.category;
    search.value = "";
    enemyRules.open = true;
    history.replaceState(null, "", "#" + selectedCategory);
    updateCatalog();
  });
}

function showLinkedEntry() {
  const destination = document.getElementById(location.hash.slice(1));
  const section = destination && destination.closest(".catalog-section");
  if (section) {
    selectedCategory = section.id;
    search.value = "";
  }
  updateCatalog();
  if (destination === section && section) {
    section.scrollIntoView({ block: "start" });
  } else if (destination && destination.classList.contains("catalog-entry")) {
    if (enemyRules.contains(destination)) enemyRules.open = true;
    destination.open = true;
    destination.scrollIntoView({ block: "start" });
  }
}

// A second click on the current fragment does not fire hashchange.
catalog.addEventListener("click", event => {
  const link = event.target.closest('a[href^="#"]');
  if (link && location.hash === link.hash && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    showLinkedEntry();
  }
});

search.addEventListener("input", updateCatalog);
window.addEventListener("hashchange", showLinkedEntry);
controls.hidden = false;
showLinkedEntry();
