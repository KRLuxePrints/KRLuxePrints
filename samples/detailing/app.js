/* Mirrorcoat sample: the dirty-car wash in the hero, and the page's GSAP motion.
   The dirt is drawn in the browser over the clean photograph; the pointer (or a finger) wipes it away. */
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const hasGsap = !!window.gsap;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* ------------------------------------------------------------------ the wash */
  const car = $("#car"), img = $(".stage__clean", car), dirt = $("#dirt"), fx = $("#fx"), mitt = $("#mitt");
  const dctx = dirt.getContext("2d"), fctx = fx.getContext("2d");
  const AR = 870 / 1448, MW = 240, MH = Math.round(240 * AR);          // low-res record of what has been cleaned
  const mask = document.createElement("canvas"); mask.width = MW; mask.height = MH;
  const mctx = mask.getContext("2d", { willReadFrequently: true });
  let W = 0, H = 0, dpr = 1, done = false, touched = false, last = null, demoTween = null;
  const meterBar = $("#meterBar"), meterNum = $("#meterNum"), hint = $(".hint__text"), redirty = $("#redirty");

  function rng(seed) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }

  // The car's outline in the photograph (fractions of the frame): only the car gets dirty, not the car park.
  const BODY = [[.031,.667],[.024,.494],[.052,.391],[.076,.356],[.331,.264],[.449,.08],[.483,.057],[.69,.052],[.918,.115],[.97,.287],[.981,.46],[.956,.724],[.925,.724],[.863,.713],[.622,.747],[.587,.908],[.525,.943],[.428,.92],[.4,.839],[.076,.782]];
  function bodyPath(c, w, h) { c.beginPath(); BODY.forEach(([x, y], i) => i ? c.lineTo(x * w, y * h) : c.moveTo(x * w, y * h)); c.closePath(); }
  function bodyMask(w, h, blur) {
    const m = document.createElement("canvas"); m.width = w; m.height = h; const c = m.getContext("2d");
    c.filter = `blur(${blur}px)`; c.fillStyle = "#000"; c.strokeStyle = "#000"; c.lineJoin = "round"; c.lineWidth = w * .02;
    bodyPath(c, w, h); c.fill(); c.stroke(); return m;
  }
  // The dirt is the client's own photograph of the same car, muddy, lined up with the clean one underneath.
  const dirtyImg = new Image(); dirtyImg.src = "/samples/detailing/img/rr-dirty.jpg";
  function paintDirt() {
    const c = dctx;
    c.globalCompositeOperation = "source-over"; c.globalAlpha = 1; c.filter = "none";
    c.clearRect(0, 0, W, H);
    c.drawImage(dirtyImg, 0, 0, W, H);
    c.globalCompositeOperation = "destination-in"; c.drawImage(bodyMask(W, H, Math.max(2, W / 200)), 0, 0);
    // what has already been washed stays washed
    c.globalCompositeOperation = "destination-out"; c.imageSmoothingEnabled = true;
    c.drawImage(mask, 0, 0, W, H);
    c.globalCompositeOperation = "source-over";
  }
  // how much of the car's outline counts toward "clean"
  const weight = (() => { const m = bodyMask(MW, MH, 0).getContext("2d").getImageData(0, 0, MW, MH).data; const w = new Float32Array(MW * MH); let t = 0; for (let i = 0; i < w.length; i++) { w[i] = m[i * 4 + 3] / 255; t += w[i]; } return { w, t }; })();

  function size() {
    const r = car.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.round(r.width * dpr); H = Math.round(r.height * dpr);
    if (!W || !H) return;
    dirt.width = fx.width = W; dirt.height = fx.height = H;
    if (img.complete && img.naturalWidth && dirtyImg.complete && dirtyImg.naturalWidth) paintDirt();
  }

  // Washing follows the pointer across the car: everything the line has passed, left to right or right to left, is clean.
  function band(x0, x1) {
    const a = Math.max(0, Math.min(x0, x1)) * dpr, b = Math.min(W, Math.max(x0, x1) * dpr + 1);
    if (b <= a) return;
    dctx.globalCompositeOperation = "destination-out"; dctx.fillStyle = "#000"; dctx.fillRect(a, 0, b - a, H);
    dctx.globalCompositeOperation = "source-over";
    mctx.fillStyle = "#000"; mctx.fillRect(Math.floor(a / W * MW), 0, Math.ceil((b - a) / W * MW) + 1, MH);
  }
  function stroke(x) {
    if (last) {
      band(last.x, x);
      const d = Math.abs(x - last.x);
      if (d > 1) for (let i = 0; i < Math.min(5, 1 + d / 10); i++) foam(x, car.clientHeight * (.15 + Math.random() * .75), 1);
    }
    last = { x };
    measureSoon();
  }
  const moveLine = (x) => { mitt.style.transform = `translateX(${x}px)`; };

  // foam bubbles and spray, drawn on their own canvas
  const parts = []; let raf = 0;
  function foam(x, y, n) {
    if (reduce) return;
    for (let i = 0; i < n && parts.length < 160; i++) {
      const a = Math.random() * Math.PI * 2, s = .4 + Math.random() * 1.8;
      parts.push({ x: x + Math.cos(a) * 18, y: y + Math.sin(a) * 18, vx: Math.cos(a) * s, vy: Math.sin(a) * s - .6, r: 2 + Math.random() * 7, life: 1, drop: Math.random() < .3 });
    }
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function tick() {
    fctx.clearRect(0, 0, W, H);
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.x += p.vx; p.y += p.vy; p.vy += p.drop ? .18 : -.015; p.life -= p.drop ? .03 : .018;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      const X = p.x * dpr, Y = p.y * dpr, R = p.r * dpr * (p.drop ? .5 : 1);
      fctx.globalAlpha = Math.max(0, p.life);
      if (p.drop) { fctx.fillStyle = "rgba(180,225,255,.9)"; fctx.beginPath(); fctx.arc(X, Y, R, 0, Math.PI * 2); fctx.fill(); }
      else {
        fctx.fillStyle = "rgba(255,255,255,.35)"; fctx.strokeStyle = "rgba(255,255,255,.9)"; fctx.lineWidth = dpr;
        fctx.beginPath(); fctx.arc(X, Y, R, 0, Math.PI * 2); fctx.fill(); fctx.stroke();
        fctx.fillStyle = "rgba(255,255,255,.95)"; fctx.beginPath(); fctx.arc(X - R * .35, Y - R * .35, R * .22, 0, Math.PI * 2); fctx.fill();
      }
    }
    fctx.globalAlpha = 1;
    raf = parts.length ? requestAnimationFrame(tick) : 0;
    if (!raf) fctx.clearRect(0, 0, W, H);
  }

  let mT = 0;
  function measureSoon() { if (!mT) mT = setTimeout(() => { mT = 0; measure(); }, 120); }
  function measure() {
    const d = mctx.getImageData(0, 0, MW, MH).data; let sum = 0;
    for (let i = 0; i < weight.w.length; i++) sum += (d[i * 4 + 3] / 255) * weight.w[i];
    const pct = Math.min(1, sum / weight.t), show = Math.min(99, Math.floor(pct * 100));
    meterBar.style.width = show + "%"; meterNum.textContent = show + "%";
    if (!done && pct >= .985) finish();
  }

  function local(e) { const r = car.getBoundingClientRect(); return { x: Math.max(0, Math.min(r.width, e.clientX - r.left)) }; }
  car.addEventListener("pointerenter", (e) => { last = null; moveLine(local(e).x); });
  car.addEventListener("pointermove", (e) => {
    const p = local(e); moveLine(p.x);
    if (done) return;
    if (!touched) { touched = true; if (demoTween) demoTween.kill(); last = null; }
    stroke(p.x);
  });
  car.addEventListener("pointerdown", (e) => { const p = local(e); mitt.classList.add("is-on"); moveLine(p.x); last = null; if (!done) { touched = true; if (demoTween) demoTween.kill(); stroke(p.x); } });
  car.addEventListener("pointerleave", (e) => { if (!done && last) stroke(local(e).x); last = null; mitt.classList.remove("is-on"); });
  car.addEventListener("pointerup", () => { last = null; mitt.classList.remove("is-on"); });

  const lineDirty = $("[data-dirty]"), lineClean = $("[data-clean]"), title = $("#hero-h");
  function finish() {
    done = true;
    meterBar.style.width = "100%"; meterNum.textContent = "100%";
    hint.textContent = "Spotless. That is the whole job.";
    redirty.hidden = false;
    title.setAttribute("aria-label", "Like new.");
    if (!hasGsap || reduce) {
      dirt.style.opacity = 0; lineDirty.style.visibility = "hidden"; lineClean.style.visibility = "visible"; return;
    }
    const tl = gsap.timeline();
    tl.to(dirt, { opacity: 0, duration: 1.1, ease: "power2.out" })
      .fromTo(".stage__shine", { xPercent: -60, opacity: 1 }, { xPercent: 60, duration: 1.5, ease: "power2.inOut" }, 0.15)
      .set(".stage__shine", { opacity: 0 })
      .fromTo(car, { scale: 1 }, { scale: 1.015, duration: .5, yoyo: true, repeat: 1, ease: "sine.inOut" }, 0.2);
    swapTitle(lineDirty, lineClean, tl, 0.1);
    for (let i = 0; i < 40; i++) foam(car.clientWidth * (.1 + Math.random() * .8), car.clientHeight * (.35 + Math.random() * .5), 1);
  }

  function swapTitle(from, to, tl, at) {
    if (!window.SplitText) { from.style.visibility = "hidden"; to.style.visibility = "visible"; return; }
    const a = SplitText.create(from, { type: "chars", mask: "chars" }), b = SplitText.create(to, { type: "chars", mask: "chars" });
    tl.to(a.chars, { yPercent: -110, stagger: .018, duration: .45, ease: "power3.in" }, at)
      .set(from, { visibility: "hidden" })
      .set(to, { visibility: "visible" })
      .fromTo(b.chars, { yPercent: 110 }, { yPercent: 0, stagger: .022, duration: .7, ease: "power4.out", onComplete: () => { a.revert(); b.revert(); } });
  }

  redirty.addEventListener("click", () => {
    mctx.clearRect(0, 0, MW, MH); paintDirt(); done = false; touched = true; last = null;
    meterBar.style.width = "0%"; meterNum.textContent = "0%";
    hint.textContent = matchMedia("(hover: none)").matches ? "Drag across the car to wash it" : "Move across the car to wash it"; redirty.hidden = true;
    title.removeAttribute("aria-label");
    if (!hasGsap || reduce) { dirt.style.opacity = 1; lineDirty.style.visibility = "visible"; lineClean.style.visibility = "hidden"; return; }
    const tl = gsap.timeline();
    tl.fromTo(dirt, { opacity: 0 }, { opacity: 1, duration: .6, ease: "power2.out" });
    swapTitle(lineClean, lineDirty, tl, 0);
  });

  // a first pass the page does by itself, so visitors see what to do
  function demo() {
    if (touched || done || reduce || !hasGsap) return;
    const w = car.clientWidth, o = { t: 0 };
    mitt.classList.add("is-on"); last = null;
    demoTween = gsap.to(o, { t: 1, duration: 1.4, ease: "power2.inOut", onUpdate() { const x = w * .2 * o.t; moveLine(x); stroke(x); },
      onComplete() { mitt.classList.remove("is-on"); last = null; } });
  }


  if (matchMedia("(hover: none)").matches) hint.textContent = "Drag across the car to wash it";
  function start() { size(); measure(); }
  Promise.all([img, dirtyImg].map((i) => i.complete && i.naturalWidth ? 1 : new Promise((r) => i.addEventListener("load", r, { once: true })))).then(start);
  let rT; addEventListener("resize", () => { clearTimeout(rT); rT = setTimeout(() => { if (!done) size(); else { size(); } }, 150); });

  /* ------------------------------------------------------------------ the form (a sample: nothing is sent) */
  const form = $("#form"), status = $("#status");
  form.addEventListener("submit", (e) => {
    e.preventDefault(); let first = null;
    $$(".field", form).forEach((f) => {
      const i = $("input", f), err = $(".err", f); if (!i || !err) return;
      const bad = !i.value.trim(); i.setAttribute("aria-invalid", bad ? "true" : "false"); err.hidden = !bad; if (bad && !first) first = i;
    });
    if (first) { first.focus(); status.textContent = ""; return; }
    status.textContent = "This is a sample site, so nothing was sent. On a real site this goes straight to the detailer.";
  });
  $$("[data-pick]").forEach((a) => a.addEventListener("click", () => { $("#f-pack").value = a.dataset.pick; }));

  /* ------------------------------------------------------------------ page motion */
  const nav = $(".nav");
  const solid = () => nav.classList.toggle("is-solid", scrollY > 30);
  addEventListener("scroll", solid, { passive: true }); solid();

  if (!hasGsap || reduce) return;
  if (window.SplitText) gsap.registerPlugin(SplitText);
  // the only entrance: the hero fades up once, then the mitt shows what to do
  gsap.from([".hero__tag", ".hero__title", car, ".hero__foot"], { y: 18, autoAlpha: 0, duration: .8, stagger: .1, ease: "power3.out", delay: .1, clearProps: "transform", onComplete: () => setTimeout(demo, 400) });

  /* ---- scroll motion: each block plays once as it arrives, nothing is tied to the scroll bar ---- */
  if (!window.ScrollTrigger) return;
  gsap.registerPlugin(ScrollTrigger);
  const once = (trigger, start = "top 82%") => ({ trigger, start, once: true });

  // the services list ticks in, dot by dot
  gsap.from(".strip__list li", { y: 12, autoAlpha: 0, duration: .5, stagger: .06, ease: "power2.out", scrollTrigger: once(".strip", "top 92%") });

  // section headings and their intro lines rise in
  gsap.utils.toArray(".head, .area > div:first-child, .book__grid > div:first-child").forEach((h) => {
    gsap.from(h.children, { y: 32, autoAlpha: 0, duration: .8, stagger: .12, ease: "power3.out", scrollTrigger: once(h) });
  });

  // the three packages come up one after another
  gsap.from(".card", { y: 60, autoAlpha: 0, duration: .8, stagger: .14, ease: "power3.out", clearProps: "transform", scrollTrigger: once(".cards", "top 80%") });

  // process photos are wiped clean left to right, like the hero
  gsap.utils.toArray(".step").forEach((st, i) => {
    const tl = gsap.timeline({ scrollTrigger: once(".steps", "top 78%") , delay: i * .15 });
    tl.from(st.querySelector("img"), { clipPath: "inset(0 100% 0 0 round 14px)", duration: 1, ease: "power3.inOut" })
      .from(st.querySelectorAll("b, h3, p"), { y: 14, autoAlpha: 0, duration: .5, stagger: .07, ease: "power2.out" }, "-=.45");
  });

  // water beading: the photo settles in as the section comes up
  gsap.fromTo(".beads__img", { scale: 1.12 }, { scale: 1, duration: 1.6, ease: "power2.out", scrollTrigger: once(".beads", "top 70%") });
  gsap.from(".beads__title span", { yPercent: 40, autoAlpha: 0, duration: .9, stagger: .15, ease: "power3.out", scrollTrigger: once(".beads__copy", "top 85%") });
  gsap.from(".beads__copy p", { y: 20, autoAlpha: 0, duration: .7, delay: .3, ease: "power2.out", scrollTrigger: once(".beads__copy", "top 85%") });

  // the van drives in from the left and settles
  gsap.from(".van img", { xPercent: -14, autoAlpha: 0, duration: 1.3, ease: "power3.out", scrollTrigger: once(".van", "top 80%") });
  gsap.from(".facts > div", { y: 24, autoAlpha: 0, duration: .6, stagger: .08, ease: "power2.out", scrollTrigger: once(".facts", "top 88%") });

  // booking form fields
  gsap.from(".form > *", { y: 20, autoAlpha: 0, duration: .5, stagger: .05, ease: "power2.out", scrollTrigger: once(".form", "top 85%") });

  addEventListener("load", () => ScrollTrigger.refresh());
})();
