/* Mirrorcoat sample: the dirty-car wash in the hero, and the page's GSAP motion.
   The dirt is drawn in the browser over the clean photograph; the pointer (or a finger) wipes it away. */
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const hasGsap = !!(window.gsap && window.ScrollTrigger);
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* ------------------------------------------------------------------ the wash */
  const car = $("#car"), img = $(".stage__clean", car), dirt = $("#dirt"), fx = $("#fx"), mitt = $("#mitt");
  const dctx = dirt.getContext("2d"), fctx = fx.getContext("2d");
  const MW = 240, MH = Math.round(240 * 1164 / 2400);          // low-res record of what has been cleaned
  const mask = document.createElement("canvas"); mask.width = MW; mask.height = MH;
  const mctx = mask.getContext("2d", { willReadFrequently: true });
  let W = 0, H = 0, dpr = 1, done = false, touched = false, last = null, demoTween = null;
  const meterBar = $("#meterBar"), meterNum = $("#meterNum"), hint = $(".hint__text"), redirty = $("#redirty");

  function rng(seed) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }

  function paintDirt() {
    const c = dctx, r = rng(20261212), k = W / 1400;
    c.globalCompositeOperation = "source-over"; c.globalAlpha = 1;
    c.clearRect(0, 0, W, H);
    c.drawImage(img, 0, 0, W, H);
    // road film: a brown cast that gets heavier towards the sills and wheels
    c.globalCompositeOperation = "multiply";
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "rgba(170,150,120,.55)"); g.addColorStop(.45, "rgba(150,120,85,.85)"); g.addColorStop(1, "rgba(105,80,52,1)");
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = "saturation"; c.globalAlpha = .55; c.fillStyle = "#808080"; c.fillRect(0, 0, W, H);
    c.globalAlpha = 1; c.globalCompositeOperation = "source-over";
    c.fillStyle = "rgba(118,98,70,.22)"; c.fillRect(0, 0, W, H);
    // caked mud along the bottom
    for (let i = 0; i < 26; i++) {
      const x = r() * W, y = H * (.72 + r() * .26), rad = (60 + r() * 160) * k;
      const rg = c.createRadialGradient(x, y, 0, x, y, rad);
      rg.addColorStop(0, `rgba(${62 + r() * 20},${46 + r() * 12},${28 + r() * 8},.75)`); rg.addColorStop(1, "rgba(60,45,28,0)");
      c.fillStyle = rg; c.beginPath(); c.ellipse(x, y, rad * 1.6, rad, 0, 0, Math.PI * 2); c.fill();
    }
    // splatter, thicker low down
    for (let i = 0; i < 1400; i++) {
      const y = H * (.28 + .72 * Math.pow(r(), .55)), x = r() * W, s = (1 + r() * r() * 9) * k;
      c.fillStyle = `rgba(${58 + r() * 30},${42 + r() * 18},${26 + r() * 12},${.25 + r() * .5 * (y / H)})`;
      c.beginPath(); c.ellipse(x, y, s * (1 + r()), s, r() * Math.PI, 0, Math.PI * 2); c.fill();
    }
    // drips under the windows and the spoiler
    c.lineCap = "round";
    for (let i = 0; i < 120; i++) {
      const x = r() * W, y = H * (.3 + r() * .3), len = (20 + r() * 90) * k;
      c.strokeStyle = `rgba(70,52,34,${.18 + r() * .25})`; c.lineWidth = (1 + r() * 2.5) * k;
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + (r() - .5) * 6 * k, y + len / 2, x + (r() - .5) * 4 * k, y + len); c.stroke();
    }
    // dust and dried water spots
    for (let i = 0; i < 2600; i++) { c.fillStyle = `rgba(214,196,166,${.08 + r() * .22})`; c.fillRect(r() * W, H * (.15 + r() * .85), (.6 + r()) * k * 1.4, (.6 + r()) * k * 1.4); }
    for (let i = 0; i < 90; i++) {
      const x = r() * W, y = H * (.25 + r() * .55), s = (3 + r() * 9) * k;
      c.strokeStyle = `rgba(232,222,200,${.12 + r() * .2})`; c.lineWidth = Math.max(1, k);
      c.beginPath(); c.arc(x, y, s, 0, Math.PI * 2); c.stroke();
    }
    // the sky and the fence above the car stay as they are
    c.globalCompositeOperation = "destination-in";
    const t = c.createLinearGradient(0, 0, 0, H);
    t.addColorStop(0, "rgba(0,0,0,.0)"); t.addColorStop(.14, "rgba(0,0,0,.35)"); t.addColorStop(.24, "rgba(0,0,0,1)"); t.addColorStop(1, "rgba(0,0,0,1)");
    c.fillStyle = t; c.fillRect(0, 0, W, H);
    // what has already been washed stays washed
    c.globalCompositeOperation = "destination-out"; c.imageSmoothingEnabled = true;
    c.drawImage(mask, 0, 0, W, H);
    c.globalCompositeOperation = "source-over";
  }

  function size() {
    const r = car.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.round(r.width * dpr); H = Math.round(r.height * dpr);
    if (!W || !H) return;
    dirt.width = fx.width = W; dirt.height = fx.height = H;
    if (img.complete && img.naturalWidth) paintDirt();
  }

  function dab(x, y, R, a) {                      // x, y in CSS px inside the car box
    const X = x * dpr, Y = y * dpr, RR = R * dpr;
    let g = dctx.createRadialGradient(X, Y, 0, X, Y, RR);
    g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(.6, `rgba(0,0,0,${a * .7})`); g.addColorStop(1, "rgba(0,0,0,0)");
    dctx.globalCompositeOperation = "destination-out"; dctx.fillStyle = g;
    dctx.beginPath(); dctx.arc(X, Y, RR, 0, Math.PI * 2); dctx.fill();
    dctx.globalCompositeOperation = "source-over";
    const mx = X / W * MW, my = Y / H * MH, mr = RR / W * MW;
    g = mctx.createRadialGradient(mx, my, 0, mx, my, mr);
    g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(.6, `rgba(0,0,0,${a * .7})`); g.addColorStop(1, "rgba(0,0,0,0)");
    mctx.fillStyle = g; mctx.beginPath(); mctx.arc(mx, my, mr, 0, Math.PI * 2); mctx.fill();
  }

  function stroke(x, y) {
    const R = Math.max(22, car.clientWidth * (car.clientWidth < 700 ? .085 : .075));
    if (last) {
      const dx = x - last.x, dy = y - last.y, d = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(d / (R * .3)));
      for (let i = 1; i <= n; i++) dab(last.x + dx * i / n, last.y + dy * i / n, R, .55);
      if (d > 2) foam(x, y, Math.min(6, 1 + d / 12));
    } else dab(x, y, R, .55);
    last = { x, y };
    measureSoon();
  }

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

  // how much of the car is clean (the lower 76% of the frame, where the dirt is)
  let mT = 0;
  function measureSoon() { if (!mT) mT = setTimeout(() => { mT = 0; measure(); }, 120); }
  function measure() {
    const top = Math.round(MH * .24), d = mctx.getImageData(0, top, MW, MH - top).data;
    let sum = 0; for (let i = 3; i < d.length; i += 4) sum += d[i];
    const pct = Math.min(1, sum / (255 * (d.length / 4)) * 1.08);
    const show = Math.round(pct * 100);
    meterBar.style.width = show + "%"; meterNum.textContent = show + "%";
    if (!done && pct >= .7) finish();
  }

  function local(e) { const r = car.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  car.addEventListener("pointermove", (e) => {
    const p = local(e);
    mitt.style.transform = `translate(${p.x}px, ${p.y}px)`;
    if (done) return;
    if (!touched) { touched = true; if (demoTween) demoTween.kill(); last = null; }
    if (e.pointerType === "touch" || e.buttons || e.pointerType === "mouse" || e.pointerType === "pen") stroke(p.x, p.y);
  });
  car.addEventListener("pointerdown", (e) => { const p = local(e); mitt.classList.add("is-on"); mitt.style.transform = `translate(${p.x}px, ${p.y}px)`; last = null; if (!done) { touched = true; if (demoTween) demoTween.kill(); stroke(p.x, p.y); } });
  car.addEventListener("pointerleave", () => { last = null; mitt.classList.remove("is-on"); });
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
    hint.textContent = matchMedia("(hover: none)").matches ? "Swipe across the car to wash it" : "Move over the car to wash it"; redirty.hidden = true;
    title.removeAttribute("aria-label");
    if (!hasGsap || reduce) { dirt.style.opacity = 1; lineDirty.style.visibility = "visible"; lineClean.style.visibility = "hidden"; return; }
    const tl = gsap.timeline();
    tl.fromTo(dirt, { opacity: 0 }, { opacity: 1, duration: .6, ease: "power2.out" });
    swapTitle(lineClean, lineDirty, tl, 0);
  });

  // a first pass the page does by itself, so visitors see what to do
  function demo() {
    if (touched || done || reduce || !hasGsap) return;
    const w = car.clientWidth, h = car.clientHeight, o = { t: 0 };
    mitt.classList.add("is-on"); last = null;
    demoTween = gsap.to(o, { t: 1, duration: 1.3, ease: "power1.inOut", onUpdate() {
      const x = w * (.18 + .3 * o.t), y = h * (.6 + .06 * Math.sin(o.t * Math.PI * 2));
      mitt.style.transform = `translate(${x}px, ${y}px)`; stroke(x, y);
    }, onComplete() { mitt.classList.remove("is-on"); last = null; } });
  }

  if (matchMedia("(hover: none)").matches) hint.textContent = "Swipe across the car to wash it";
  function start() { size(); measure(); }
  if (img.complete && img.naturalWidth) start(); else img.addEventListener("load", start, { once: true });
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

  // card spotlight follows the pointer
  $$(".card").forEach((c) => c.addEventListener("pointermove", (e) => {
    const r = c.getBoundingClientRect(); c.style.setProperty("--mx", (e.clientX - r.left) + "px"); c.style.setProperty("--my", (e.clientY - r.top) + "px");
  }));

  /* ------------------------------------------------------------------ page motion */
  const nav = $(".nav");
  const solid = () => nav.classList.toggle("is-solid", scrollY > 30);
  addEventListener("scroll", solid, { passive: true }); solid();

  if (!hasGsap || reduce) {
    // reduced motion: everything visible and still; the process shows every step
    $$(".step").forEach((s) => s.classList.add("is-on"));
    return;
  }
  gsap.registerPlugin(ScrollTrigger); if (window.SplitText) gsap.registerPlugin(SplitText);
  gsap.defaults({ ease: "power3.out" });

  // hero intro
  const intro = gsap.timeline({ delay: .1, onComplete: () => setTimeout(demo, 500) });
  intro.from(".nav__bar > *", { y: -20, autoAlpha: 0, stagger: .06, duration: .6, clearProps: "transform" })
    .from(".hero__tag", { y: 12, autoAlpha: 0, duration: .5 }, "<.1");
  if (window.SplitText) {
    const s = SplitText.create(lineDirty, { type: "chars", mask: "chars" });
    intro.from(s.chars, { yPercent: 115, stagger: .025, duration: .8, ease: "power4.out", onComplete: () => s.revert() }, "<.05");
  }
  intro.from(car, { y: 60, scale: .94, autoAlpha: 0, filter: "blur(12px)", duration: 1.2, clearProps: "filter" }, "<.25")
    .from(".hero__foot > *", { y: 16, autoAlpha: 0, stagger: .08, duration: .6 }, "<.5");

  // marquee: always moving, faster while the page scrolls
  const mq = gsap.to(".marquee__track", { xPercent: -50, ease: "none", duration: 26, repeat: -1 });
  ScrollTrigger.create({ onUpdate: (self) => { const v = Math.min(4, 1 + Math.abs(self.getVelocity()) / 600); gsap.to(mq, { timeScale: self.direction < 0 ? -v : v, duration: .3, overwrite: true }); } });

  // section titles rise word by word
  $$(".reveal-title").forEach((t) => {
    if (!window.SplitText) return;
    const s = SplitText.create(t, { type: "words", mask: "words" });
    gsap.from(s.words, { yPercent: 110, stagger: .06, duration: .9, ease: "power4.out", scrollTrigger: { trigger: t, start: "top 85%", once: true } });
  });
  gsap.utils.toArray(".lede").forEach((p) => gsap.from(p, { y: 24, autoAlpha: 0, duration: .8, scrollTrigger: { trigger: p, start: "top 88%", once: true } }));

  // packages deal in
  gsap.from(".card", { y: 80, rotateX: 12, transformPerspective: 900, autoAlpha: 0, stagger: .12, duration: 1, clearProps: "transform", scrollTrigger: { trigger: ".cards", start: "top 82%", once: true } });
  gsap.utils.toArray(".card__price").forEach((p) => {
    const t = p.lastChild, end = +t.textContent.replace(/,/g, ""), o = { v: 0 };
    gsap.to(o, { v: end, duration: 1.4, ease: "power2.out", onUpdate: () => { t.textContent = Math.round(o.v).toLocaleString("en-US"); }, onComplete: () => { t.textContent = end.toLocaleString("en-US"); }, scrollTrigger: { trigger: p, start: "top 90%", once: true } });
  });

  // the process: pinned, one step per stretch of scroll
  const mm = gsap.matchMedia();
  const steps = $$(".step"), pics = $$(".pm"), rail = $("#rail");
  const setStep = (i) => { steps.forEach((s, k) => s.classList.toggle("is-on", k === i)); pics.forEach((p, k) => p.classList.toggle("is-on", k === i)); };
  mm.add("(min-width: 901px)", () => {
    ScrollTrigger.create({ trigger: ".process", start: "top top", end: "+=240%", pin: ".process__pin", scrub: true,
      onUpdate: (self) => { const i = Math.min(3, Math.floor(self.progress * 4)); setStep(i); rail.style.width = (25 + self.progress * 75) + "%"; } });
  });
  mm.add("(max-width: 900px)", () => {
    steps.forEach((s, i) => ScrollTrigger.create({ trigger: s, start: "top 70%", end: "bottom 40%", onToggle: (self) => { if (self.isActive) { setStep(i); rail.style.width = (25 * (i + 1)) + "%"; } } }));
  });

  // water beading: the photo drifts, the words slide in from both sides
  gsap.fromTo(".beads__img", { yPercent: -8 }, { yPercent: 8, ease: "none", scrollTrigger: { trigger: ".beads", start: "top bottom", end: "bottom top", scrub: true } });
  const bt = $$(".beads__title span");
  gsap.fromTo(bt[0], { xPercent: -30, autoAlpha: 0 }, { xPercent: 0, autoAlpha: 1, ease: "none", scrollTrigger: { trigger: ".beads", start: "top 80%", end: "center center", scrub: .6 } });
  gsap.fromTo(bt[1], { xPercent: 30, autoAlpha: 0 }, { xPercent: 0, autoAlpha: 1, ease: "none", scrollTrigger: { trigger: ".beads", start: "top 70%", end: "center 45%", scrub: .6 } });
  gsap.from(".beads__copy p", { y: 30, autoAlpha: 0, duration: .9, scrollTrigger: { trigger: ".beads__copy p", start: "top 92%", once: true } });

  // service area and booking
  gsap.from(".facts > div", { y: 30, autoAlpha: 0, stagger: .08, duration: .7, scrollTrigger: { trigger: ".facts", start: "top 85%", once: true } });
  gsap.from(".form > *", { y: 24, autoAlpha: 0, stagger: .05, duration: .6, scrollTrigger: { trigger: ".form", start: "top 85%", once: true } });

  // the name in the footer opens up as it arrives
  gsap.fromTo(".footer__word", { letterSpacing: "-0.12em", xPercent: -4 }, { letterSpacing: "-0.05em", xPercent: 0, ease: "none", scrollTrigger: { trigger: ".footer", start: "top bottom", end: "bottom bottom", scrub: true } });

  addEventListener("load", () => ScrollTrigger.refresh());
})();
