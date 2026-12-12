/* Homepage motion, kept subtle: a short hero entrance, then sections and cards fade up gently as they
   scroll into view. Uses GSAP + ScrollTrigger (loaded before this file). Visitors who ask their system
   for reduced motion get no animation, and if GSAP fails to load the page simply shows as normal. */
(() => {
  const root = document.documentElement;
  const done = () => root.classList.remove("mo");
  if (!window.gsap || !window.ScrollTrigger || matchMedia("(prefers-reduced-motion: reduce)").matches) { done(); return; }
  gsap.registerPlugin(ScrollTrigger);
  gsap.defaults({ ease: "power2.out", duration: 0.6 });
  const $$ = (s) => [...document.querySelectorAll(s)];

  /* ---------- hero entrance ---------- */
  const hero = document.querySelector(".hero");
  if (hero) {
    const parts = [hero.querySelector("h1"), hero.querySelector(".cta"), hero.querySelector(".lede"), hero.querySelector(".stats"), hero.querySelector(".devices")].filter(Boolean);
    gsap.fromTo(parts, { autoAlpha: 0, y: 14 }, { autoAlpha: 1, y: 0, stagger: 0.08, duration: 0.7, onStart: done, clearProps: "transform" });
  }

  /* ---------- sections and cards fade up as they scroll in ---------- */
  const els = $$([
    "main > section:not(.hero) .head", "#faq .wrap > div:first-child", ".contact .close-head",
    "#work-grid .feat", "#work-grid .more-h", "#work-grid .work > *",
    ".plans .plan", ".byo", ".cares .care", ".steps .step", "#svc article", ".turnkey", ".redo",
    "#inc > div", "#compare .scroll", "#faq details",
  ].join(","));
  gsap.set(els, { autoAlpha: 0, y: 16 });
  ScrollTrigger.batch(els, {
    start: "top 90%", once: true,
    onEnter: (b) => gsap.to(b, { autoAlpha: 1, y: 0, stagger: 0.07, overwrite: true, clearProps: "transform" }),
  });

  addEventListener("load", () => ScrollTrigger.refresh());
  setTimeout(done, 100);
})();
