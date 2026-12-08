// 데스크톱에서는 페이지 전체가 zoom으로 축소·확대된다(index.html 머리 스크립트).
// 화면 좌표(innerHeight·getBoundingClientRect·포인터)는 실제 픽셀, CSS 값과 offset*은 디자인 픽셀이므로 이 배율로 서로 바꾼다.
const pageZoom = () => window.__pageZoom || 1;

const story = document.querySelector(".story");

if (story && "IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
  story.classList.add("story--reveal-ready");

  const observer = new IntersectionObserver((entries) => {
    story.classList.toggle("story--visible", entries[0].isIntersecting);
  }, { rootMargin: "0px 0px -10% 0px", threshold: 0 });

  observer.observe(story);

  const photoObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      entry.target.classList.toggle("story__photo--visible", entry.isIntersecting);
    });
  }, { rootMargin: "0px 0px -10% 0px", threshold: 0 });

  story.querySelectorAll(".story__photo").forEach((photo) => photoObserver.observe(photo));

  // 상단 제목·소개 문단은 문구 자체가 화면에 들어올 때 애니메이션을 시작한다
  const storyIntro = story.querySelector(".story__intro");
  new IntersectionObserver((entries) => {
    storyIntro.classList.toggle("story__intro--visible", entries[0].isIntersecting);
  }, { rootMargin: "0px 0px -10% 0px", threshold: 0 }).observe(storyIntro);

  const storyCanvas = story.querySelector(".story__canvas");
  const storyDetail = story.querySelector(".story__detail");
  const storyItems = [...storyDetail.querySelectorAll(".story__detail-item")];
  // 첫 구간 아래쪽 향수병 사진이 1번 장면 사진 자리로 그대로 옮겨 간다
  const entryPhoto = story.querySelector(".story__photo--bottom");
  // 장면 사진: Figma `2-1` 기준 (1번은 첫 구간 아래 향수병 사진, 4번은 기존 2섹션 사진, 2·3번은 장면 전용 사진)
  const scenePhotos = [
    "./assets/story-photo-bottle.png",
    "./assets/story-scene-mildo-ii.png",
    "./assets/story-scene-pine.jpg",
    "./assets/section2-photo-bottom.png",
  ];
  const track = document.createElement("div");
  track.className = "story__showcase-track";
  track.setAttribute("aria-hidden", "true");

  const showcase = document.createElement("div");
  showcase.className = "story__showcase";
  track.append(showcase);

  const scenes = storyItems.map((item, index) => {
    const scene = document.createElement("div");
    scene.className = "story__scene";

    const media = document.createElement("div");
    media.className = "story__scene-media";
    const imageFrame = document.createElement("div");
    imageFrame.className = "story__scene-frame";
    const photo = document.createElement("img");
    photo.src = scenePhotos[index];
    photo.alt = "";
    photo.decoding = "async";
    imageFrame.append(photo);
    media.append(imageFrame);

    const copy = document.createElement("div");
    copy.className = "story__scene-copy";
    copy.append(item.querySelector("h3").cloneNode(true), item.querySelector("p").cloneNode(true));
    // 1·3번 장면은 Figma처럼 붓 자국 배경을 깐다
    if (index === 0 || index === 2) {
      const brush = document.createElement("div");
      brush.className = "story__scene-brush";
      const brushImage = document.createElement("img");
      brushImage.src = "./assets/story-scene-brush.png";
      brushImage.alt = "";
      brushImage.decoding = "async";
      brush.append(brushImage);
      scene.append(brush);
    }
    scene.append(media, copy);
    showcase.append(scene);
    return scene;
  });

  story.append(track);

  const stops = [
    { enter: 0, imageEnd: 0.115, textStart: 0.087, textEnd: 0.156 },
    { enter: 0.22, imageEnd: 0.360, textStart: 0.340, textEnd: 0.409 },
    { enter: 0.47, imageEnd: 0.610, textStart: 0.588, textEnd: 0.660 },
    { enter: 0.71, imageEnd: 0.835, textStart: 0.811, textEnd: 0.875 },
  ];
  const firstMedia = scenes[0].querySelector(".story__scene-media");
  let storyPinStart = 0;
  let storyPinDuration = 0;
  let viewportHeight = 0;
  let entryBounds = [];
  let activeIndex = -1;
  let frame = 0;
  let visualProgress = null;
  let lastFrameTime = 0;
  let completion = null;
  let previousPosition = window.scrollY;
  let touchDown = false;
  let pendingStop = null;
  let lastWheelTime = -Infinity;
  let absorbMomentum = false;
  let finishedAt = -Infinity;
  let showcaseStarted = false;
  let showcaseCovered = false;

  // 숨겼던 요소를 전환 효과 없이 바로 다시 보이게 한다(다음 두 프레임 뒤에 원래 전환 효과로 되돌림).
  const showInstantly = (element) => {
    element.style.transition = "none";
    requestAnimationFrame(() => requestAnimationFrame(() => { element.style.transition = ""; }));
  };

  storyItems.forEach((item) => item.setAttribute("aria-hidden", "true"));
  story.classList.add("story--pin-ready");

  const ease = (value, start, end) => {
    const progress = Math.max(0, Math.min(1, (value - start) / (end - start)));
    return progress * progress * (3 - 2 * progress);
  };

  const updateStoryScroll = (time) => {
    frame = 0;
    const distance = window.scrollY - storyPinStart;
    // 고정 구간 위로 벗어나도 장면은 0까지 부드럽게 되감긴다(바로 0으로 튀지 않게).
    const target = Math.max(0, Math.min(1, distance / storyPinDuration));
    const elapsed = lastFrameTime ? Math.min(50, time - lastFrameTime) : 16.7;

    if (completion) {
      visualProgress = completion.visual;
    } else if (visualProgress === null ||
        distance > storyPinDuration + viewportHeight || Math.abs(target - visualProgress) > 0.65) {
      visualProgress = target;
    } else {
      const remaining = target - visualProgress;
      const step = remaining * (1 - Math.exp(-elapsed / 180));
      // 내려갈 때만: 한 장면 안에서 휠이나 스와이프가 몰려도 사진이 단번에 열리지 않게 속도를 제한한다.
      // 올라갈 때는 제한하지 않아 화면이 스크롤을 늦지 않게 따라온다.
      const maxStep = elapsed * 0.00013;
      visualProgress += remaining > 0 && remaining <= 0.25 ? Math.min(maxStep, step) : step;
    }

    const moving = !completion && Math.abs(target - visualProgress) > 0.001;
    if (!moving && !completion) visualProgress = target;
    const progress = visualProgress;
    lastFrameTime = moving ? time : 0;
    const opening = ease(progress, 0, stops[0].imageEnd);
    const backdrop = Math.max(opening, ease(progress, 0, 0.076));

    // 장면이 완전히 처음 상태(사진이 원래 자리)로 돌아온 뒤에만 장면을 끄고 원래 사진을 보여 준다.
    const started = distance >= 0 || progress > 0;
    const covered = backdrop === 1;
    // 되돌아올 때는 원래 사진·첫 구간을 페이드 없이 바로 보여 줘야 장면과 이어진다.
    if (started !== showcaseStarted && !started) showInstantly(entryPhoto);
    if (covered !== showcaseCovered && !covered) showInstantly(storyCanvas);
    showcaseStarted = started;
    showcaseCovered = covered;
    story.classList.toggle("story--showcase-started", started);
    story.classList.toggle("story--showcase-covered", covered);
    showcase.style.setProperty("--showcase-visibility", started ? "visible" : "hidden");
    showcase.style.setProperty("--showcase-backdrop", String(backdrop));

    // 첫 사진은 원본 사각형에서 출발해 새 프레임 크기와 위치로 이동한다.
    firstMedia.style.setProperty("--entry-progress", String(opening));
  for (const [name, start, end] of entryBounds) {
      firstMedia.style.setProperty(name, `${start + (end - start) * opening}px`);
    }

    scenes.forEach((scene, index) => {
      const stop = stops[index];
      const next = stops[index + 1];
      const media = ease(progress, stop.enter, stop.imageEnd);
      const copy = ease(progress, stop.textStart, stop.textEnd);
      const exit = next ? ease(progress, next.enter + 0.020, next.imageEnd) : 0;
      const copyExit = next ? ease(progress, next.enter - 0.015, next.enter + 0.043) : 0;
      const opacity = index === 0 ? 1 : ease(progress, stop.enter, stop.enter + 0.042);

      scene.style.setProperty("--scene-opacity", String(opacity * (1 - exit)));
      scene.style.setProperty("--scene-mask", `${(1 - media) * 100}%`);
      const scale = 1 + (1 - media) * 0.08;
      scene.style.setProperty("--scene-scale", String(index === 0 || index === 3 ? 1 : scale));
      scene.style.setProperty("--copy-opacity", String(copy * (1 - copyExit)));
      scene.style.setProperty("--copy-offset", `${(1 - copy) * 16}px`);
      if (index === 1) scene.style.setProperty("--spray-exit", `${-exit * 38}%`);
    });

    const nextIndex = distance < -viewportHeight * 0.12
      ? -1
      : stops.findLastIndex((stop, index) => index === 0 || progress >= stop.textStart);
    if (nextIndex !== activeIndex) {
      storyItems[activeIndex]?.classList.remove("story__detail-item--active");
      storyItems[activeIndex]?.setAttribute("aria-hidden", "true");
      storyItems[nextIndex]?.classList.add("story__detail-item--active");
      storyItems[nextIndex]?.removeAttribute("aria-hidden");
      activeIndex = nextIndex;
    }

    if (moving) scheduleStoryScroll();
  };

  const scheduleStoryScroll = () => {
    if (!frame) frame = requestAnimationFrame(updateStoryScroll);
  };

  const cancelCompletion = () => {
    if (completion) cancelAnimationFrame(completion.frame);
    completion = null;
    pendingStop = null;
    absorbMomentum = false;
    previousPosition = window.scrollY;
  };

  const finishScene = (stop) => {
    const from = window.scrollY;
    const to = Math.ceil(storyPinStart + stop.textEnd * storyPinDuration);
    if (to <= from) return;
    const initialVisual = visualProgress ?? (from - storyPinStart) / storyPinDuration;
    const startTime = performance.now();
    completion = { frame: 0, visual: initialVisual };
    absorbMomentum = true;
    const advance = (time) => {
      const fraction = Math.min(1, (time - startTime) / 1120);
      const amount = ease(fraction, 0, 1);
      completion.visual = initialVisual + (stop.textEnd - initialVisual) * amount;
      window.scrollTo({ top: from + (to - from) * amount, behavior: "instant" });
      previousPosition = window.scrollY;
      if (fraction === 1) {
        visualProgress = stop.textEnd;
        finishedAt = time;
        completion = null;
      } else {
        completion.frame = requestAnimationFrame(advance);
      }
      scheduleStoryScroll();
    };
    completion.frame = requestAnimationFrame(advance);
  };

  const onStoryScroll = () => {
    const current = window.scrollY;
    const previous = previousPosition;
    previousPosition = current;
    scheduleStoryScroll();
    if (current === previous) return;
    if (completion) {
      // 자동 전환 도중 외부 이동이 발생하면 사용자의 새 위치를 우선한다.
      cancelCompletion();
      return;
    }
    if (current < previous) {
      pendingStop = null;
      return;
    }
    for (const stop of stops) {
      const halfway = storyPinStart + (stop.enter + stop.textEnd) * 0.5 * storyPinDuration;
      const end = storyPinStart + stop.textEnd * storyPinDuration;
      if (previous < halfway && current >= halfway && current < end) {
        if (touchDown) pendingStop = stop;
        else finishScene(stop);
        break;
      }
    }
  };

  window.addEventListener("wheel", event => {
    if (event.ctrlKey || !event.deltaY) return;
    if (window.scrollY < storyPinStart || window.scrollY >= storyPinStart + storyPinDuration) return;
    const now = performance.now();
    const continuing = now - lastWheelTime < 160;
    lastWheelTime = now;
    if (event.deltaY > 0 && (completion || (absorbMomentum && continuing && now - finishedAt < 160))) {
      if (event.cancelable) event.preventDefault();
      return;
    }
    if (completion || absorbMomentum) cancelCompletion();
    if (event.deltaY < 0 || !event.cancelable) return;
    const current = window.scrollY;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewportHeight : 1;
    for (const stop of stops) {
      const halfway = storyPinStart + (stop.enter + stop.textEnd) * 0.5 * storyPinDuration;
      const end = storyPinStart + stop.textEnd * storyPinDuration;
      if (current < halfway && current + event.deltaY * unit >= end) {
        event.preventDefault();
        window.scrollTo({ top: Math.ceil(halfway), behavior: "instant" });
        finishScene(stop);
        break;
      }
    }
  }, { passive: false });

  window.addEventListener("touchstart", () => {
    cancelCompletion();
    touchDown = true;
  }, { passive: true });
  window.addEventListener("touchend", () => {
    touchDown = false;
    if (pendingStop) finishScene(pendingStop);
    pendingStop = null;
  }, { passive: true });
  window.addEventListener("touchcancel", () => {
    touchDown = false;
    pendingStop = null;
  }, { passive: true });
  window.addEventListener("pointerdown", cancelCompletion, { passive: true });
  window.addEventListener("keydown", cancelCompletion);
  window.addEventListener("hashchange", cancelCompletion);

  const refreshStoryPin = () => {
    cancelCompletion();
    visualProgress = null;
    lastFrameTime = 0;
    viewportHeight = window.innerHeight;
    // 데스크톱 zoom 배율: 스크롤·화면 높이는 실제 픽셀, CSS 값과 offset*은 디자인 픽셀
    const zoom = pageZoom();
    const designViewport = viewportHeight / zoom;
    storyPinDuration = Math.max(1850, viewportHeight * 4.2);
    showcase.style.setProperty("--showcase-height", `${designViewport}px`);
    // 첫 화면을 조금 더 내린 뒤(섹션 아래쪽이 화면 아래에 닿을 때) 고정하고 장면을 시작한다.
    // 이때 위로 일부 올라간 첫 화면 사진 자리에서 1번 장면 사진이 화면 안 제자리로 내려온다.
    const pinTop = Math.min(0, designViewport - storyCanvas.offsetHeight);
    const stageStart = -pinTop;

    story.style.setProperty("--story-pin-top", `${pinTop}px`);
    track.style.setProperty("--showcase-start", `${stageStart}px`);
    story.style.height = `${stageStart + storyPinDuration / zoom + designViewport}px`;
    storyPinStart = story.getBoundingClientRect().top + window.scrollY + stageStart * zoom;

    const sourceLeft = storyCanvas.offsetLeft + entryPhoto.offsetLeft - showcase.offsetLeft;
    entryBounds = [
      ["--entry-x", sourceLeft - firstMedia.offsetLeft, 0],
      ["--entry-y", entryPhoto.offsetTop + pinTop - firstMedia.offsetTop, 0],
      ["--entry-width", entryPhoto.offsetWidth, firstMedia.offsetWidth],
      ["--entry-height", entryPhoto.offsetHeight, firstMedia.offsetHeight],
    ];
    scheduleStoryScroll();
  };

  window.addEventListener("scroll", onStoryScroll, { passive: true });
  window.addEventListener("resize", refreshStoryPin);
  document.fonts.ready.then(refreshStoryPin);
  refreshStoryPin();
}

const process = document.querySelector(".process");

if (process && "IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
  process.classList.add("process--motion-ready");

  const processObserver = new IntersectionObserver((entries) => {
    process.classList.toggle("process--visible", entries[0].isIntersecting);
  }, { rootMargin: "0px 0px -10% 0px", threshold: 0 });
  processObserver.observe(process);

  const textObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      entry.target.classList.toggle("process__text--visible", entry.isIntersecting);
    });
  }, { rootMargin: "0px 0px -12% 0px", threshold: 0 });
  process.querySelectorAll(".process__text").forEach((item) => textObserver.observe(item));

  const processPhotoFrames = process.querySelectorAll(".process__photo-frame");
  let zoomFrame = 0;

  // 이미지가 화면에 1/3 드러나기 전에는 작은 상태로 가만히 있다가, 1/3이 넘으면 그때부터 스크롤에 맞춰 커지고,
  // 이미지 전체가 화면 안에 들어오면(아래 여백 5%) 최대 크기가 된다. 스크롤을 다시 올리면 같은 비율로 다시 작아진다.
  // 이미지는 작은 크기(72%)로 틀 아래쪽에 붙어 있으므로, 틀이 아니라 실제로 보이는 작은 이미지 기준으로 1/3을 잰다.
  const minScale = 0.72;
  const maxScale = 1.12;
  const updateProcessZoom = () => {
    zoomFrame = 0;
    const viewportHeight = window.innerHeight;

    processPhotoFrames.forEach((frame) => {
      const bounds = frame.getBoundingClientRect();
      const smallHeight = bounds.height * minScale;
      const smallTop = bounds.bottom - smallHeight;
      const shownHeight = viewportHeight - smallTop;
      const zoomDistance = smallHeight * (2 / 3) + viewportHeight * 0.05;
      const progress = Math.max(0, Math.min(1, (shownHeight - smallHeight / 3) / zoomDistance));
      frame.querySelector(".process__photo").style.setProperty("--process-photo-scale", (minScale + progress * (maxScale - minScale)).toFixed(3));
    });
  };

  const scheduleProcessZoom = () => {
    if (!zoomFrame) zoomFrame = requestAnimationFrame(updateProcessZoom);
  };

  window.addEventListener("scroll", scheduleProcessZoom, { passive: true });
  window.addEventListener("resize", scheduleProcessZoom);
  scheduleProcessZoom();
}

const scentSystem = document.querySelector(".scent-system");

if (scentSystem && "IntersectionObserver" in window && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
  scentSystem.classList.add("scent-system--reveal-ready");

  const scentObserver = new IntersectionObserver((entries) => {
    scentSystem.classList.toggle("scent-system--visible", entries[0].isIntersecting);
  }, { rootMargin: "0px 0px -10% 0px", threshold: 0 });
  scentObserver.observe(scentSystem);

  const cardsObserver = new IntersectionObserver((entries) => {
    scentSystem.classList.toggle("scent-system--cards-visible", entries[0].isIntersecting);
  }, { rootMargin: "0px 0px -15% 0px", threshold: 0 });
  cardsObserver.observe(scentSystem.querySelector(".scent-system__cards"));
}

/* ───── 애니메이션: Figma `애니메이션` 섹션 주석 + 요청 반영 ───── */
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const canAnimate = !reduceMotion && "IntersectionObserver" in window;
const clamp01 = (value) => Math.max(0, Math.min(1, value));

if (canAnimate) document.documentElement.classList.add("motion");

// 탑바: 밝은 배경 위에 있으면 글자·아이콘을 어둡게
const siteHeader = document.querySelector(".site-header");
const lightAreas = [...document.querySelectorAll('[data-header-tone="light"]')];
let headerFrame = 0;

const updateHeaderTone = () => {
  headerFrame = 0;
  const line = siteHeader.getBoundingClientRect().top + siteHeader.offsetHeight * pageZoom() / 2;
  const onLight = lightAreas.some((area) => {
    const bounds = area.getBoundingClientRect();
    return bounds.top <= line && bounds.bottom >= line;
  });
  siteHeader.classList.toggle("site-header--dark", onLight);
};

if (siteHeader) {
  const scheduleHeaderTone = () => { if (!headerFrame) headerFrame = requestAnimationFrame(updateHeaderTone); };
  window.addEventListener("scroll", scheduleHeaderTone, { passive: true });
  window.addEventListener("resize", scheduleHeaderTone);
  updateHeaderTone();
}

// 1섹션: 접속하면 커튼형 장면 전환 → 제목 글자가 하나씩 나타나고 → 아래 캡션이 페이드 업 (스크롤과 무관)
const hero = document.querySelector(".hero");
const heroChars = [];

if (canAnimate && hero) {
  hero.classList.add("hero--animate");
  const heroTitle = hero.querySelector("h1");
  const splitText = (node) => {
    [...node.childNodes].forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        const fragment = document.createDocumentFragment();
        [...child.textContent].forEach((char) => {
          if (char.trim() === "") {
            fragment.append(char);
            return;
          }
          const span = document.createElement("span");
          span.className = "hero__char";
          span.setAttribute("aria-hidden", "true");
          span.textContent = char;
          span.style.setProperty("--char-delay", `${700 + heroChars.length * 70}ms`);
          heroChars.push(span);
          fragment.append(span);
        });
        child.replaceWith(fragment);
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        splitText(child);
      }
    });
  };
  splitText(heroTitle);
  hero.style.setProperty("--caption-delay", `${700 + heroChars.length * 70 + 300}ms`);

  const curtains = ["left", "right"].map((side) => {
    const curtain = document.createElement("div");
    curtain.className = `hero__curtain hero__curtain--${side}`;
    curtain.setAttribute("aria-hidden", "true");
    hero.append(curtain);
    return curtain;
  });

  requestAnimationFrame(() => requestAnimationFrame(() => {
    hero.classList.add("hero--open", "hero--play");
    setTimeout(() => curtains.forEach((curtain) => curtain.remove()), 1700);
  }));
}

// 공통 등장 효과 (IntersectionObserver)
const revealTargets = [
  [".discovery__intro h2", "text"],
  [".discovery__tags", "text", 120],
  [".fragrance-story__rail", "slide-right"],
  [".fragrance-story__card", "slide-right", 750, -250],
  [".lifestyle__heading", "text"],
  [".lifestyle__row--atelier", "slide-left"],
  [".lifestyle__row--gift", "slide-right"],
  [".lifestyle__row--guasha", "slide-left"],
  [".site-footer__poem", "fade"],
  [".site-footer__panel", "fade", 250, 250],
  [".site-footer__wordmark", "fade", 1000],
  [".site-footer__est", "fade", 1200],
  [".site-footer__info", "fade-up"],
];

if (canAnimate) {
  const revealObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => entry.target.classList.toggle("is-revealed", entry.isIntersecting));
  }, { rootMargin: "0px 0px -12% 0px", threshold: 0 });

  revealTargets.forEach(([selector, type, delay = 0, step = 0]) => {
    document.querySelectorAll(selector).forEach((element, index) => {
      element.dataset.reveal = type;
      element.style.setProperty("--reveal-delay", `${delay + index * step}ms`);
      revealObserver.observe(element);
    });
  });

  // 8섹션 디스커버리 킷: 섹션이 화면에 보이자마자 텍스트가 나타난다
  const discovery = document.querySelector(".discovery");
  if (discovery) {
    const discoveryTexts = discovery.querySelectorAll(".discovery__intro [data-reveal]");
    discoveryTexts.forEach((element) => revealObserver.unobserve(element));
    new IntersectionObserver((entries) => {
      discoveryTexts.forEach((element) => element.classList.toggle("is-revealed", entries[0].isIntersecting));
    }, { threshold: 0 }).observe(discovery);
  }

  // 5~7섹션: 카드가 화면 중간까지 올라왔을 때 왼쪽 칸은 왼쪽에서, 오른쪽 칸은 오른쪽에서 들어온다
  const halfwayObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      entry.target.querySelectorAll("[data-reveal]").forEach((column) => column.classList.toggle("is-revealed", entry.isIntersecting));
      entry.target.dispatchEvent(new CustomEvent(entry.isIntersecting ? "mapea:shown" : "mapea:hidden"));
    });
  }, { rootMargin: "0px 0px -50% 0px", threshold: 0 });

  document.querySelectorAll(".mapea-feature__canvas").forEach((canvas) => {
    canvas.firstElementChild.dataset.reveal = "slide-left";
    canvas.lastElementChild.dataset.reveal = "slide-right";
    canvas.lastElementChild.style.setProperty("--reveal-delay", "120ms");
    halfwayObserver.observe(canvas);
  });

  // 10섹션: 화면 중간쯤 오면 위 이미지가 차례로 나타나고, 위 이미지가 절반쯤 나타났을 때 아래 제품 이미지가 차례로 나타난다
  const gallery = document.querySelector(".product-gallery");
  if (gallery) {
    const scenes = [...gallery.querySelectorAll(".product-gallery__scene")];
    const products = [...gallery.querySelectorAll(".product-gallery__product")];
    const step = 200;
    const scenesHalfway = ((scenes.length - 1) * step + 1100) / 2;
    scenes.forEach((scene, index) => {
      scene.dataset.reveal = "fade-up";
      scene.style.setProperty("--reveal-delay", `${index * step}ms`);
    });
    products.forEach((product, index) => {
      product.dataset.reveal = "fade-up";
      product.style.setProperty("--reveal-delay", `${scenesHalfway + index * step}ms`);
    });
    const galleryItems = [...scenes, ...products];
    // 화면 중간선에 닿으면 순서대로 나타남
    new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) galleryItems.forEach((element) => element.classList.add("is-revealed"));
    }, { rootMargin: "0px 0px -50% 0px", threshold: 0 }).observe(gallery);
    // 섹션이 화면 아래로 완전히 내려갔을 때만 초기화 → 위에서 다시 내려오면 처음부터 다시 재생
    new IntersectionObserver((entries) => {
      const entry = entries[0];
      if (!entry.isIntersecting && entry.boundingClientRect.top > 0) galleryItems.forEach((element) => element.classList.remove("is-revealed"));
    }, { threshold: 0 }).observe(gallery);
  }
}

// 4섹션: 1·2·3마패가 항상 이 순서로 놓이고, 펼친 카드만 넓어진다(나머지는 좌우 너비가 줄어 접힘).
//        접힌 카드를 누르면 펼쳐지고, 펼친 2·3마패를 다시 누르면 처음 모습(1마패 펼침)으로 돌아간다.
const scentCards = document.querySelector(".scent-system__cards");

if (scentCards) {
  const tiers = [...scentCards.querySelectorAll(".scent-system__tier")];
  const dots = [...document.querySelectorAll(".scent-system__indicators button")];

  const setTier = (tierNumber) => {
    scentCards.dataset.active = String(tierNumber);
    tiers.forEach((tier, index) => {
      const active = index + 1 === tierNumber;
      tier.classList.toggle("is-active", active);
      tier.querySelector(".scent-system__card").inert = !active;
      tier.querySelector(".scent-system__sliver").setAttribute("aria-expanded", String(active));
    });
    dots.forEach((dot, index) => dot.setAttribute("aria-pressed", String(index + 1 === tierNumber)));
  };

  const toggleTier = (tierNumber) => {
    const current = Number(scentCards.dataset.active);
    setTier(current === tierNumber && tierNumber !== 1 ? 1 : tierNumber);
  };

  tiers.forEach((tier, index) => {
    tier.querySelector(".scent-system__sliver").addEventListener("click", () => toggleTier(index + 1));
    if (index > 0) tier.querySelector(".scent-system__card").addEventListener("click", () => toggleTier(index + 1));
  });
  dots.forEach((dot, index) => dot.addEventListener("click", () => toggleTier(index + 1)));
  setTier(1);
}

// 5~7섹션: 제품 이미지 ↔ 원료 이미지(Figma `N마패 시그니처-2`) 슬라이드.
//   양 끝에 복제 이미지를 두어, 마지막에서 넘기면 첫 번째로(첫 번째에서 되돌리면 마지막으로) 끊김 없이 이어진다.
document.querySelectorAll(".mapea-feature__visual").forEach((visual) => {
  const canvas = visual.closest(".mapea-feature__canvas");
  const track = visual.querySelector(".mapea-feature__slides");
  const slides = [...track.querySelectorAll(".mapea-feature__slide")];
  const buttons = [...visual.querySelectorAll(".mapea-feature__indicators button")];
  const total = slides.length;
  const headClone = slides[total - 1].cloneNode(true);
  const tailClone = slides[0].cloneNode(true);
  [headClone, tailClone].forEach((clone) => {
    clone.setAttribute("aria-hidden", "true");
    clone.classList.add("mapea-feature__slide--clone");
    clone.querySelectorAll("img").forEach((img) => { img.alt = ""; img.loading = "eager"; });
  });
  track.prepend(headClone);
  track.append(tailClone);

  let position = 1; // 트랙 안 위치: 0 = 마지막 복제, 1..total = 실제, total+1 = 첫 번째 복제
  let timer = 0;
  let shown = !canAnimate;
  let paused = false;
  let dragId = null;
  let startX = 0;
  let dragX = 0;

  const current = () => ((position - 1) % total + total) % total + 1;

  const render = (animate = true) => {
    if (!animate) track.style.transition = "none";
    visual.style.setProperty("--slide", String(position + 1));
    visual.dataset.slide = String(current());
    if (!animate) {
      track.getBoundingClientRect();
      track.style.transition = "";
    }
    slides.forEach((slide, index) => slide.setAttribute("aria-hidden", String(index + 1 !== current())));
    buttons.forEach((button, index) => button.setAttribute("aria-pressed", String(index + 1 === current())));
  };

  const move = (step) => {
    if (position <= 0 || position >= total + 1) {
      position = position <= 0 ? total : 1;
      render(false);
    }
    position += step;
    render(canAnimate);
    if (!canAnimate) settle();
  };

  const settle = () => {
    if (position === total + 1) { position = 1; render(false); }
    else if (position === 0) { position = total; render(false); }
  };

  track.addEventListener("transitionend", (event) => { if (event.target === track) settle(); });

  const schedule = (delay = 4000) => {
    clearTimeout(timer);
    if (canAnimate && shown && !paused) {
      timer = setTimeout(() => { move(1); schedule(); }, delay);
    }
  };

  buttons.forEach((button, index) => button.addEventListener("click", () => { position = index + 1; render(canAnimate); schedule(); }));

  // 마우스·터치로 끌어서 넘기기: 끄는 동안 이미지가 따라오고, 놓으면 다음/이전 이미지로 (끝에서는 처음으로 이어짐)
  track.querySelectorAll("img").forEach((img) => { img.draggable = false; });
  track.addEventListener("dragstart", (event) => event.preventDefault());
  track.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    settle();
    dragId = event.pointerId;
    startX = event.clientX;
    dragX = 0;
    track.setPointerCapture(dragId);
    visual.classList.add("is-dragging");
  });
  track.addEventListener("pointermove", (event) => {
    if (event.pointerId !== dragId) return;
    dragX = event.clientX - startX;
    visual.style.setProperty("--drag", `${dragX / pageZoom()}px`);
  });
  const endDrag = (event) => {
    if (event.pointerId !== dragId) return;
    dragId = null;
    visual.classList.remove("is-dragging");
    visual.style.setProperty("--drag", "0px");
    const threshold = Math.min(120, visual.offsetWidth * pageZoom() * .12);
    if (dragX <= -threshold) move(1);
    else if (dragX >= threshold) move(-1);
    schedule();
  };
  track.addEventListener("pointerup", endDrag);
  track.addEventListener("pointercancel", endDrag);

  visual.addEventListener("pointerenter", () => { paused = true; schedule(); });
  visual.addEventListener("pointerleave", () => { paused = false; schedule(); });
  canvas.addEventListener("mapea:shown", () => { shown = true; schedule(1500); });
  canvas.addEventListener("mapea:hidden", () => { shown = false; schedule(); position = 1; render(false); });

  render(false);
});

// 스크롤 연동: 카드 쌓기 · 라이프스타일 풀 스크린 확장
if (canAnimate) {
  const stackSections = [...document.querySelectorAll(".mapea-stack > .mapea-feature")];
  const expandSections = [...document.querySelectorAll(".lifestyle__stage")];
  let scrollFrame = 0;

  const updateScrollMotion = () => {
    scrollFrame = 0;
    const viewport = window.innerHeight;

    stackSections.forEach((section, index) => {
      section.style.setProperty("--stick-top", `${Math.min(0, viewport / pageZoom() - section.offsetHeight)}px`);
      const next = stackSections[index + 1];
      const progress = next ? clamp01(1 - next.getBoundingClientRect().top / viewport) : 0;
      section.style.setProperty("--stack-progress", progress.toFixed(3));
    });

    expandSections.forEach((element) => {
      const top = element.getBoundingClientRect().top;
      const progress = clamp01((viewport - top) / (viewport * .85));
      element.style.setProperty("--expand-shrink", (1 - progress).toFixed(3));
    });

  };

  const scheduleScrollMotion = () => {
    if (!scrollFrame) scrollFrame = requestAnimationFrame(updateScrollMotion);
  };

  window.addEventListener("scroll", scheduleScrollMotion, { passive: true });
  window.addEventListener("resize", scheduleScrollMotion);
  updateScrollMotion();
}

// 맨 위로 버튼: 100px 이상 내려가면 우측 하단에 나타나고, 누르면 맨 위로 이동한다
const upButton = document.querySelector(".up-btn");

if (upButton) {
  upButton.hidden = false;
  let upFrame = 0;
  const updateUpButton = () => {
    upFrame = 0;
    upButton.classList.toggle("up-btn--visible", window.scrollY > 100);
  };
  window.addEventListener("scroll", () => {
    if (!upFrame) upFrame = requestAnimationFrame(updateUpButton);
  }, { passive: true });
  updateUpButton();

  upButton.addEventListener("click", () => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  });
}
