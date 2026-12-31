// The words are in the page, which there is one of for each language.

/** Show another picture on a board, with the dark and light flash of an e-paper panel. */
function show(board, src, alt) {
  const img = board.querySelector("img");
  const next = new Image();
  next.src = src;
  board.dataset.next = src;
  next
    .decode()
    .catch(() => {})
    .then(() => {
      // Another choice was made while this one loaded.
      if (board.dataset.next !== src) return;
      img.src = src;
      img.alt = alt;
      board.classList.remove("refresh");
      void board.offsetWidth;
      board.classList.add("refresh");
    });
}
for (const board of document.querySelectorAll(".board")) {
  board.addEventListener("animationend", () => board.classList.remove("refresh"));
}

// The hero: the board and the band across the page at each wake time.
const hero = document.querySelector(".hero");
function wake() {
  const { value: time, dataset } = hero.querySelector("input:checked");
  if (hero.dataset.time === time) return;
  hero.dataset.time = time;
  hero.querySelector(".now").textContent = dataset.now;
  show(document.querySelector("#hero-board"), `boards/today-${time}.png`, dataset.alt);
}
hero.addEventListener("change", wake);
// Browsers restore the chosen radio button when you come back to the page.
wake();

// The layout file next to the board it draws.
const pick = document.querySelector(".pick");
const code = document.querySelector("#layout-code");
const board = document.querySelector("#layout-board");
const mark = board.querySelector(".mark");

function point(button, row) {
  for (const b of code.querySelectorAll("button")) {
    b.classList.toggle("on", b === button);
    b.setAttribute("aria-pressed", String(b === button));
  }
  mark.hidden = false;
  // Just outside the row, so the line does not cover its text. The panel is 1600 pixels high.
  mark.style.top = `${Math.max(0, row.y - 20) / 16}%`;
  mark.style.height = `${(Math.min(1600, row.y + row.h + 20) - Math.max(0, row.y - 20)) / 16}%`;
}

function drawLayout() {
  const { value: id, dataset } = pick.querySelector("input:checked");
  const layout = window.LAYOUTS.find((l) => l.id === id);
  let next = 0;
  const lines = layout.source.split("\n").map((line) => {
    const text = line.trimStart();
    const row = text.startsWith('{ "height"') ? layout.rows[next++] : undefined;
    const el = document.createElement(row ? "button" : "div");
    el.textContent = text;
    el.style.setProperty("--in", `${line.length - text.length}ch`);
    if (row) {
      el.type = "button";
      for (const event of ["pointerenter", "focus", "click"]) el.addEventListener(event, () => point(el, row));
    }
    return el;
  });
  code.replaceChildren(...lines);
  point(code.querySelector("button"), layout.rows[0]);
  if (board.querySelector("img").getAttribute("src") !== layout.image) {
    show(board, layout.image, dataset.alt);
  }
}
pick.hidden = false;
pick.addEventListener("change", drawLayout);
drawLayout();

// The menu of languages closes when you click beside it or press Escape.
const languages = document.querySelector(".languages");
document.addEventListener("click", (e) => {
  if (!languages.contains(e.target)) languages.open = false;
});
languages.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !languages.open) return;
  languages.open = false;
  languages.querySelector("summary").focus();
});
