/* Real results from a client's own dashboards (data: RT.proof in content.js).
   [data-proof="full"]    work page: one row per number, with its screenshots
   [data-proof="compact"] home page: the numbers marked `home`, linking to work#results
   Screenshots open in a <dialog> viewer (Esc / backdrop closes, arrows step through). */
(() => {
  const P = window.RT && window.RT.proof;
  if (!P) return;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const src = (s) => `assets/img/proof/${s.src}.webp`;
  const icon = (n, cls = "") => `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
  const where = (it) => `${esc(it.source)}, ${esc(it.period)}`;

  document.querySelectorAll('[data-proof="full"]').forEach((el) => {
    el.innerHTML = P.items.map((it, i) => {
      const s = it.shots[0], n = it.shots.length;
      return `<li class="proof__row">
        <p class="proof__num"><span class="mark">${esc(it.value)}</span></p>
        <div class="proof__body">
          <h3>${esc(it.label)}</h3>
          <p>${esc(it.text)}</p>
          <p class="proof__src">${icon("chart")}${where(it)}</p>
        </div>
        <button class="proof__shot" type="button" data-item="${i}" aria-label="Open the ${esc(it.source)} screenshot${n > 1 ? `s (${n})` : ""} for: ${esc(it.label)}">
          <img src="${it.thumb ? `assets/img/proof/${it.thumb}.webp` : src(s)}" width="760" height="380" alt="" loading="lazy" decoding="async">
          <span class="proof__open">${icon("search")}${n > 1 ? `${n} screenshots` : "View screenshot"}</span>
        </button>
      </li>`;
    }).join("");
  });

  document.querySelectorAll('[data-proof="compact"]').forEach((el) => {
    el.innerHTML = P.items.filter((it) => it.home).map((it) => `<li>
        <p class="proof__num"><span class="mark">${esc(it.value)}</span></p>
        <p class="proof__label">${esc(it.label)}</p>
        <p class="proof__src">${where(it)}</p>
      </li>`).join("");
  });

  /* ---- screenshot viewer ---- */
  if (!document.querySelector(".proof__shot")) return;
  const dlg = document.createElement("dialog");
  dlg.className = "viewer";
  dlg.setAttribute("aria-labelledby", "viewerTitle");
  dlg.innerHTML = `<div class="viewer__bar">
      <p class="viewer__title" id="viewerTitle"></p>
      <button class="viewer__btn" type="button" data-v="close" aria-label="Close">${icon("x")}</button>
    </div>
    <figure class="viewer__fig"><img alt=""><figcaption></figcaption></figure>
    <div class="viewer__nav">
      <button class="viewer__btn" type="button" data-v="prev" aria-label="Previous screenshot">${icon("chev", "icon--left")}</button>
      <span class="viewer__count" aria-live="polite"></span>
      <button class="viewer__btn" type="button" data-v="next" aria-label="Next screenshot">${icon("chev", "icon--right")}</button>
    </div>`;
  document.body.appendChild(dlg);
  const img = dlg.querySelector("img"), cap = dlg.querySelector("figcaption"),
    title = dlg.querySelector(".viewer__title"), count = dlg.querySelector(".viewer__count"),
    nav = dlg.querySelector(".viewer__nav");
  let item = null, at = 0;
  const show = () => {
    const s = item.shots[at];
    img.src = src(s); img.width = s.w; img.height = s.h; img.alt = s.alt;
    cap.textContent = s.alt;
    count.textContent = `${at + 1} of ${item.shots.length}`;
  };
  const lenis = () => window.RT_lenis;
  const open = (i) => {
    item = P.items[i]; at = 0;
    title.textContent = `${P.client}: ${item.source}, ${item.period}`;
    nav.hidden = item.shots.length < 2;
    show();
    dlg.showModal();
    lenis() && lenis().stop();
  };
  const step = (d) => { if (item && item.shots.length > 1) { at = (at + d + item.shots.length) % item.shots.length; show(); } };
  dlg.addEventListener("close", () => { lenis() && lenis().start(); });
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) return dlg.close(); // backdrop
    const b = e.target.closest("[data-v]"); if (!b) return;
    if (b.dataset.v === "close") dlg.close(); else step(b.dataset.v === "next" ? 1 : -1);
  });
  dlg.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") step(1);
    if (e.key === "ArrowLeft") step(-1);
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".proof__shot"); if (b) open(+b.dataset.item);
  });
})();
