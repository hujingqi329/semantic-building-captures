document.querySelectorAll("[data-button-group]").forEach((group) => {
  group.addEventListener("click", (event) => {
    const button = event.target.closest("button");

    if (!button || !group.contains(button)) return;

    group.querySelectorAll("button").forEach((item) => {
      item.classList.toggle("is-active", item === button);
    });
  });
});

const scrollProgress = document.querySelector(".page-scroll-progress");

function activeScrollContainer() {
  const preview = document.querySelector(".site-preview");
  if (preview.classList.contains("is-about")) return document.querySelector(".about-page");
  if (preview.classList.contains("is-prototype")) return document.querySelector(".prototype-page");
  if (preview.classList.contains("is-archives")) return document.querySelector(".content-scroll");
  return null;
}

function updatePageScrollProgress() {
  const container = activeScrollContainer();
  if (!container || !scrollProgress) return;
  const available = container.scrollHeight - container.clientHeight;
  const progress = available > 0 ? container.scrollTop / available : 1;
  const percentage = Math.max(0, Math.min(1, progress)) * 100;
  scrollProgress.style.setProperty("--scroll-progress", `${percentage}%`);
}

document.querySelectorAll(".about-page, .prototype-page, .content-scroll").forEach((container) => {
  container.addEventListener("scroll", updatePageScrollProgress, { passive: true });
});

const archiveAiButton = document.querySelector(".archive-ai-button");
const archiveAiPanel = document.querySelector(".archive-ai-panel");
const archiveAiClose = document.querySelector(".archive-ai-close");
const archiveAiMessages = document.querySelector(".archive-ai-messages");

function normalizeArchiveAiReply(text) {
  return String(text || "")
    .replace(/\*\*/g, "")
    .replace(/__/g, "")
    .replace(/`{1,3}/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
const archiveAiForm = document.querySelector(".archive-ai-form");
const archiveAiInput = archiveAiForm?.querySelector("textarea");
const archiveAiContextTitle = document.querySelector(".archive-ai-context-title");
const archiveAiPrompts = document.querySelector(".archive-ai-prompts");
const archiveAiHistory = [];
let archiveAiModeKey = "";

function updateArchiveAiMode() {
  const detailOpen = document.querySelector(".detail-overlay")?.classList.contains("is-open");
  const record = detailOpen ? activeDetailRecord : null;
  const modeKey = record ? `capture:${currentPlace}:${record.number}` : `archive:${currentPlace}`;
  const promptTexts = record
    ? [
        "What is visible in this capture?",
        "What is being preserved here?",
        "Why was it classified this way?",
      ]
    : [
        "Compare the three regeneration models.",
        "Show captures with strong Life Traces.",
        `What patterns appear in ${placeRecords[currentPlace]?.[0]?.location || "this site"}?`,
      ];
  archiveAiContextTitle.textContent = record
    ? `Ask about Capture ${record.number}`
    : "Explore the Field Archive";
  archiveAiButton.setAttribute(
    "aria-label",
    record ? `Ask AI about Capture ${record.number}` : "Explore the Field Archive with AI"
  );
  archiveAiPrompts.querySelectorAll("button").forEach((button, index) => {
    button.textContent = promptTexts[index];
  });
  if (archiveAiModeKey === modeKey) return;
  archiveAiModeKey = modeKey;
  archiveAiHistory.length = 0;
  archiveAiMessages.replaceChildren();
  addArchiveAiMessage(
    record
      ? `Ask me about Capture ${record.number}, its visible layers, sensor data, or relationship to the other sites.`
      : "Ask me to compare sites, identify patterns, or guide you through the field archive.",
    "assistant"
  );
}

function setArchiveAiOpen(open) {
  if (open) updateArchiveAiMode();
  archiveAiPanel?.classList.toggle("is-open", open);
  archiveAiPanel?.setAttribute("aria-hidden", String(!open));
  archiveAiButton?.classList.toggle("is-active", open);
  archiveAiButton?.setAttribute("aria-expanded", String(open));
  if (open) window.setTimeout(() => archiveAiInput?.focus(), 180);
}

function addArchiveAiMessage(text, role, extraClass = "") {
  const message = document.createElement("article");
  message.className = `${role === "user" ? "is-user" : "is-assistant"} ${extraClass}`.trim();
  message.textContent = text;
  archiveAiMessages?.appendChild(message);
  archiveAiMessages?.scrollTo({ top: archiveAiMessages.scrollHeight, behavior: "smooth" });
  return message;
}

function archiveAiContext() {
  const detailOpen = document.querySelector(".detail-overlay")?.classList.contains("is-open");
  const record = detailOpen ? activeDetailRecord : null;
  return {
    currentPlace,
    placeSummary: placeDescriptions[currentPlace],
    activeCategory: currentImageSet,
    activeCapture: record ? {
      number: record.number,
      sourceFilename: record.sourceFilename,
      location: record.location,
      time: record.time,
      gps: record.gps,
      light: record.light,
      aiDescription: record.aiDescription,
      urbanSelection: record.urbanSelection,
      updateType: record.updateType,
      currentFunction: record.currentFunction,
    } : null,
  };
}

async function askArchiveAi(question) {
  const cleanQuestion = question.trim();
  if (!cleanQuestion) return;
  addArchiveAiMessage(cleanQuestion, "user");
  archiveAiHistory.push({ role: "user", content: cleanQuestion });
  archiveAiInput.value = "";
  const loading = addArchiveAiMessage("Reading the archive…", "assistant", "is-loading");
  const endpoint = globalThis.ARCHIVE_AI_ENDPOINT;
  if (!endpoint) {
    loading.classList.remove("is-loading");
    loading.textContent = "The Archive Interpreter interface is ready. Connect the secure AI endpoint to begin live conversations.";
    return;
  }
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: archiveAiHistory.slice(-10),
        context: archiveAiContext(),
      }),
    });
    if (!response.ok) throw new Error(`AI request failed (${response.status})`);
    const payload = await response.json();
    const reply = normalizeArchiveAiReply(payload.reply || "I could not produce an archive interpretation.");
    loading.classList.remove("is-loading");
    loading.textContent = reply;
    archiveAiHistory.push({ role: "assistant", content: reply });
  } catch (error) {
    loading.classList.remove("is-loading");
    loading.textContent = "The Archive Interpreter is temporarily unavailable. Please try again shortly.";
  }
}

archiveAiButton?.addEventListener("click", () => {
  setArchiveAiOpen(!archiveAiPanel.classList.contains("is-open"));
});
archiveAiClose?.addEventListener("click", () => setArchiveAiOpen(false));
archiveAiForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  askArchiveAi(archiveAiInput.value);
});
archiveAiInput?.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    archiveAiForm.requestSubmit();
  }
});
archiveAiPrompts?.addEventListener("click", (event) => {
  const prompt = event.target.closest("button")?.textContent;
  if (prompt) askArchiveAi(prompt);
});

// Curated originals are grouped by place. Source filenames stay unchanged,
// while each place receives its own display sequence beginning at 001.
const CATEGORY_KEYS = ["architecture", "commerce", "life_traces"];
const PLACE_MAP_CENTERS = {
  xintiandi: { latitude: 31.22220, longitude: 121.47050 },
  tianzifang: { latitude: 31.21000, longitude: 121.46415 },
  bugaoli: { latitude: 31.20900, longitude: 121.45787 },
};

// Walkable lane geometry derived from OpenStreetMap. Capture coordinates are
// distributed along these paths, never freely scattered across building lots.
const PLACE_CAPTURE_ROUTES = {
  xintiandi: [
    [[31.223299,121.469853],[31.222941,121.470021],[31.222367,121.470234],[31.222030,121.470314],[31.221811,121.470390]],
    [[31.221811,121.470390],[31.221508,121.470504],[31.221182,121.470634],[31.221120,121.470725],[31.221160,121.470896],[31.221232,121.471154]],
    [[31.221662,121.469810],[31.221811,121.470390],[31.221901,121.470751],[31.221983,121.471065]],
    [[31.223288,121.470483],[31.223109,121.470383],[31.222755,121.470499],[31.222229,121.470683],[31.222139,121.470302]],
    [[31.222641,121.471403],[31.222387,121.471431],[31.222077,121.471518],[31.221813,121.471603],[31.221582,121.471633]],
  ],
  tianzifang: [
    [[31.210922,121.463276],[31.210511,121.463498],[31.210442,121.463729],[31.210494,121.463914],[31.210190,121.464027],[31.209884,121.464206]],
    [[31.209533,121.463551],[31.209591,121.463760],[31.209725,121.464262],[31.209776,121.464441]],
    [[31.210943,121.464325],[31.210697,121.464404],[31.210455,121.464523],[31.209964,121.464762],[31.209670,121.464843]],
    [[31.210206,121.464100],[31.210366,121.464165],[31.210539,121.464102],[31.210494,121.463914]],
    [[31.209695,121.465474],[31.209535,121.465524],[31.209422,121.465424],[31.209387,121.465199],[31.209326,121.464972],[31.209287,121.464670]],
    [[31.209923,121.463629],[31.209958,121.463484],[31.209898,121.463339],[31.209844,121.463132]],
    [[31.210383,121.464220],[31.210411,121.464310],[31.210455,121.464523],[31.210435,121.464871]],
  ],
  bugaoli: [
    [[31.209340,121.457790],[31.209170,121.457875],[31.209000,121.457960],[31.208830,121.458045],[31.208671,121.458126]],
    [[31.209235,121.457560],[31.209070,121.457645],[31.208900,121.457730],[31.208735,121.457815],[31.208585,121.457890]],
    [[31.209420,121.457985],[31.209255,121.458070],[31.209090,121.458155],[31.208920,121.458240],[31.208770,121.458315]],
    [[31.209300,121.457675],[31.209135,121.457760],[31.208970,121.457845],[31.208805,121.457930],[31.208650,121.458005]],
  ],
};
const cardGrid = document.querySelector(".card-grid");
let cardElements = [];
const PLACE_CONFIG = {
  xintiandi: {
    label: "Xintiandi",
    updateType: "Government-led Redevelopment",
    currentFunction: "Commercial, Cultural & Tourism District",
    files: [
      "capture063.jpg", "capture064.jpg", "capture065.jpg", "capture066.jpg",
      "capture067.jpg", "capture068.jpg", "capture069.jpg", "capture073.jpg",
      "capture074.jpg", "capture075.jpg", "capture076.jpg", "capture077.jpg",
      "capture078.jpg", "capture079.jpg", "capture080.jpg", "capture081.jpg",
      "capture082.jpg", "capture083.jpg", "capture084.jpg",
    ],
  },
  tianzifang: {
    label: "Tianzifang",
    updateType: "Bottom-up Incremental Adaptation",
    currentFunction: "Creative Retail, Tourism & Mixed Use",
    files: [
      "capture015.jpg", "capture017.jpg", "capture018.jpg", "capture019.jpg",
      "capture020.jpg", "capture021.jpg", "capture022.jpg", "capture024.jpg",
      "capture025.jpg", "capture026.jpg", "capture027.jpg", "capture029.jpg",
      "capture030.jpg", "capture031.jpg", "capture032.jpg", "capture033.jpg",
      "capture034.jpg", "capture036.jpg", "capture037.jpg", "capture038.jpg",
      "capture039.jpg", "capture040.jpg", "capture105.jpg", "capture106.jpg",
      "capture108.jpg", "capture109.jpg", "capture110.jpg", "capture112.jpg",
      "capture113.jpg", "capture115.jpg", "capture116.jpg", "capture117.jpg",
      "capture118.jpg", "capture119.jpg", "capture120.jpg",
    ],
  },
  bugaoli: {
    label: "Bugao Li",
    updateType: "Living Heritage Rehabilitation",
    currentFunction: "Residential Community",
    files: [
      "capture041.jpg", "capture042.jpg", "capture043.jpg", "capture044.jpg",
      "capture045.jpg", "capture046.jpg", "capture047.jpg", "capture048.jpg",
      "capture049.jpg", "capture050.jpg", "capture051.jpg", "capture052.jpg",
      "capture053.jpg", "capture055.jpg", "capture056.jpg",
      "capture057.jpg", "capture059.jpg", "capture060.jpg", "capture061.jpg",
      "capture090.jpg", "capture094.jpg", "capture096.jpg", "capture097.jpg",
      "capture099.jpg", "capture101.jpg", "capture102.jpg", "capture103.jpg",
      "capture104.jpg",
    ],
  },
};

function seededUnit(value) {
  let hash = 2166136261;
  for (const character of value) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967295;
}

function pointAlongRoute(route, progress) {
  const lengths = route.slice(1).map((point, index) => {
    const previous = route[index];
    const lat = point[0] - previous[0];
    const lon = (point[1] - previous[1]) * Math.cos(point[0] * Math.PI / 180);
    return Math.hypot(lat, lon);
  });
  const total = lengths.reduce((sum, length) => sum + length, 0);
  let remaining = progress * total;
  for (let index = 0; index < lengths.length; index += 1) {
    if (remaining <= lengths[index]) {
      const ratio = lengths[index] ? remaining / lengths[index] : 0;
      return [
        route[index][0] + (route[index + 1][0] - route[index][0]) * ratio,
        route[index][1] + (route[index + 1][1] - route[index][1]) * ratio,
      ];
    }
    remaining -= lengths[index];
  }
  return route.at(-1);
}

function generatedGps(placeKey, filename) {
  const routes = PLACE_CAPTURE_ROUTES[placeKey];
  const routeIndex = Math.floor(seededUnit(`${placeKey}:${filename}:route`) * routes.length);
  const progress = 0.06 + seededUnit(`${placeKey}:${filename}:distance`) * 0.88;
  const [latitude, longitude] = pointAlongRoute(routes[routeIndex], progress);
  return {
    latitude: Number(latitude.toFixed(6)),
    longitude: Number(longitude.toFixed(6)),
  };
}

// Selected archive entry with completed interpretive and sensor metadata.
const FEATURED_CAPTURE_DETAILS = {
  "tianzifang/capture018.jpg": {
    audio: "captures/audio/0003.wav",
    time: "2026-11-27T14:32:00+08:00",
    light: 642,
    aiDescription:
      "A dense souvenir storefront extends into the alley through signs, displays and hanging merchandise, while pedestrians animate the narrow shared passage. Historic residential fabric remains visible beneath layers of small-scale commercial adaptation.",
    urbanSelection: {
      preserved: 7,
      removed: 2,
      reconstructed: 5,
    },
    updateType: "Bottom-up Incremental Adaptation",
    currentFunction: "Creative Retail / Tourism",
  },
};

function buildPlaceRecord(placeKey, filename, index) {
  const place = PLACE_CONFIG[placeKey];
  const stem = filename.replace(/\.[^.]+$/, "");
  const analysis = globalThis.CAPTURE_ANALYSIS?.[`${placeKey}/${filename}`] || {};
  const sensorData = globalThis.CAPTURE_SENSORS?.[`${placeKey}/${filename}`] || {};
  const featuredDetails = FEATURED_CAPTURE_DETAILS[`${placeKey}/${filename}`] || {};
  return {
    number: String(index + 1).padStart(3, "0"),
    sourceFilename: filename,
    origin: `captures/selected/${placeKey}/${filename}`,
    layers: Object.fromEntries(
      CATEGORY_KEYS.map((category) => [
        category,
        `captures/selected/${placeKey}/layers/${category}/${stem}.png`,
      ])
    ),
    audio: null,
    time: null,
    gps: generatedGps(placeKey, filename),
    light: null,
    aiDescription: null,
    urbanSelection: null,
    updateType: place.updateType,
    currentFunction: place.currentFunction,
    location: place.label,
    ...analysis,
    ...featuredDetails,
    ...sensorData,
  };
}

const placeRecords = Object.fromEntries(
  Object.entries(PLACE_CONFIG).map(([placeKey, place]) => [
    placeKey,
    place.files.map((filename, index) => buildPlaceRecord(placeKey, filename, index)),
  ])
);

const placeSets = Object.fromEntries(
  Object.entries(placeRecords).map(([placeKey, records]) => [
    placeKey,
    {
      all: records.map((record) => record.origin),
      architecture: records.map((record) => record.layers.architecture),
      commerce: records.map((record) => record.layers.commerce),
      life_traces: records.map((record) => record.layers.life_traces),
    },
  ])
);

let currentPlace = "xintiandi";
let currentRecords = placeRecords[currentPlace];
let imageSets = placeSets[currentPlace];
let currentImageSet = "all";
let activeDetailRecord = null;
let activeDetailView = "architecture";

const audio001 = document.querySelector("#audio-001");
const detailPlayButton = document.querySelector(".play-button");
const detailSoundWave = document.querySelector(".sound-wave");
let speakingCardButton = null;
let audioContext = null;
let audioGain = null;

function ensureAudioBoost() {
  if (!audio001 || audioGain) {
    audioContext?.resume?.();
    return;
  }
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    audio001.volume = 1;
    return;
  }
  audioContext = new AudioContextClass();
  const source = audioContext.createMediaElementSource(audio001);
  audioGain = audioContext.createGain();
  const compressor = audioContext.createDynamicsCompressor();
  audioGain.gain.value = 3;
  compressor.threshold.value = -12;
  compressor.knee.value = 18;
  compressor.ratio.value = 5;
  compressor.attack.value = 0.005;
  compressor.release.value = 0.18;
  source.connect(audioGain).connect(compressor).connect(audioContext.destination);
  audioContext.resume();
}

function syncAudioProgress() {
  if (!audio001 || !detailSoundWave) return;
  const duration = Number.isFinite(audio001.duration) ? audio001.duration : 0;
  const progress = duration > 0
    ? Math.min(100, Math.max(0, (audio001.currentTime / duration) * 100))
    : 0;
  detailSoundWave.style.setProperty("--audio-progress", `${progress}%`);
  detailSoundWave.setAttribute("aria-valuenow", String(Math.round(progress)));
  detailSoundWave.setAttribute(
    "aria-valuetext",
    `${Math.round(audio001.currentTime || 0)} seconds of ${Math.round(duration || 0)} seconds`
  );
}

function seekDetailAudio(clientX) {
  if (!audio001 || !detailSoundWave || !Number.isFinite(audio001.duration)) return;
  const bounds = detailSoundWave.getBoundingClientRect();
  const ratio = Math.min(1, Math.max(0, (clientX - bounds.left) / bounds.width));
  audio001.currentTime = ratio * audio001.duration;
  syncAudioProgress();
}

function createCard() {
  const card = document.createElement("article");
  card.className = "image-card";
  card.innerHTML = `
    <div class="card-visual">
      <img class="card-origin-image" alt="Field capture" />
      <div class="card-color-mask is-architecture" data-card-mask="architecture"></div>
      <div class="card-color-mask is-commerce" data-card-mask="commerce"></div>
      <div class="card-color-mask is-life-traces" data-card-mask="life_traces"></div>
    </div>
    <footer>
      <span class="card-info">
        <span class="card-number"></span>
        <span class="card-divider" aria-hidden="true"></span>
        <span class="card-location"></span>
      </span>
      <button class="card-audio-button" type="button"
              aria-label="Play capture audio" aria-pressed="false">
        <img src="icon/sound icon.svg" alt="" />
      </button>
    </footer>`;
  card.querySelectorAll(".card-visual img").forEach((image) => {
    image.addEventListener("error", () => image.classList.add("is-missing"));
    image.addEventListener("load", () => image.classList.remove("is-missing"));
  });
  return card;
}

function ensureCardCount(count) {
  while (cardElements.length < count) {
    const card = createCard();
    cardGrid.appendChild(card);
    cardElements.push(card);
  }
  while (cardElements.length > count) {
    cardElements.pop().remove();
  }
}

function showImageSet(setName) {
  const paths = imageSets[setName];
  if (!paths) return;
  audio001?.pause();
  speakingCardButton = null;
  ensureCardCount(paths.length);

  cardElements.forEach((card, index) => {
    const visual = card.querySelector(".card-visual");
    const originImage = card.querySelector(".card-origin-image");
    const path = paths[index];
    const record = currentRecords[index];
    // Every archive card can temporarily reveal the untouched source image.
    card.classList.toggle("is-hover-reveal-original", Boolean(path && record));
    visual.style.setProperty(
      "--card-base-opacity",
      currentPlace === "tianzifang" ? "0.5" : "0.75"
    );
    originImage.classList.remove("is-missing");
    card.classList.toggle("is-openable", Boolean(path && record));
    card.dataset.recordIndex = path && record ? String(index) : "";
    if (!path) {
      originImage.removeAttribute("src");
      visual.classList.remove("is-layered");
      originImage.classList.add("is-missing");
      return;
    }
    visual.dataset.view = setName;
    visual.querySelectorAll("[data-card-mask]").forEach((mask) => {
      const category = mask.dataset.cardMask;
      const maskPath = record.layers[category];
      mask.style.setProperty("--mask-image", `url("${maskPath}")`);
      mask.hidden = setName !== "all" && category !== setName;
    });
    if (setName === "all") {
      visual.classList.remove("is-layered");
      originImage.src = record.origin;
    } else {
      visual.classList.add("is-layered");
      originImage.src = record.origin;
    }
    card.querySelector(".card-number").textContent = record.number.slice(-3);
    card.querySelector(".card-location").textContent = record.location;
    card.querySelector(".card-audio-button").hidden = !record.audio;
  });

  currentImageSet = setName;
  document.querySelectorAll(".category-nav [data-image-set]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.imageSet === setName);
  });
}

// Build the initial curated-original grid.
showImageSet(currentImageSet);

document.querySelector(".category-nav")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-image-set]");
  if (button) showImageSet(button.dataset.imageSet);
});

const placeDescriptions = {
  xintiandi: "Located in the former Taipingqiao Shikumen neighborhood, Xintiandi was redeveloped between the late 1990s and early 2000s as part of Shanghai's large-scale urban renewal strategy. Led by the government in collaboration with private developers, the project preserved the architectural appearance of Shikumen while replacing its original residential functions with commercial, cultural, and tourism programs. It represents a top-down redevelopment model, where historic architecture became a catalyst for urban branding and economic revitalization.",
  tianzifang: "Originally a residential Shikumen neighborhood built in the 1930s, Tianzifang gradually transformed from the late 1990s through the spontaneous involvement of residents, artists, and small businesses. Rather than large-scale redevelopment, it evolved through incremental adaptation while retaining much of its original alleyway network and everyday urban life. It represents a bottom-up regeneration model, where creative industries, commerce, and local communities continue to coexist.",
  bugaoli: "Built in the 1930s, Bugaoli remains a largely residential Shikumen neighborhood. Its renewal has focused on improving infrastructure and living conditions while retaining the original alley structure, residential function, and much of its everyday community life. It represents a conservation-oriented model centered on living heritage and spatial continuity.",
};

document.querySelector(".place-nav")?.addEventListener("click", (event) => {
  const pageButton = event.target.closest("[data-page]");
  if (pageButton) {
    const preview = document.querySelector(".site-preview");
    preview.classList.remove("is-about", "is-prototype", "is-archives", "is-map");
    preview.classList.add(`is-${pageButton.dataset.page}`);
    if (pageButton.dataset.page === "map") initializeMapPage();
    if (pageButton.dataset.page !== "archives") setArchiveAiOpen(false);
    window.requestAnimationFrame(updatePageScrollProgress);
  }
});

document.querySelector(".archive-place-tabs")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-place]");
  if (!button) return;

  currentPlace = button.dataset.place;
  currentRecords = placeRecords[currentPlace];
  imageSets = placeSets[currentPlace];
  currentImageSet = "all";
  showImageSet(currentImageSet);

  // Card footers are static HTML - keep their location text in sync with
  // the selected place instead of showing a hard-coded "Xintiandi, Lane123".
  const placeLocations = {
    xintiandi: "Xintiandi, Lane123",
    tianzifang: "Tianzifang, Lane210",
    bugaoli: "Bugao Li, Shanghai",
  };
  document.querySelectorAll(".card-location").forEach((el) => {
    el.textContent = placeLocations[currentPlace] || currentPlace;
  });

  document.querySelector(".place-description").textContent =
    placeDescriptions[button.dataset.place];
});

imageSets.all.forEach((path) => {
  const image = new Image();
  image.src = path;
});

// Category cutouts may be absent for a capture. createCard() installs image
// error handling on every card, including cards created after the first batch.

const detailOverlay = document.querySelector(".detail-overlay");
const detailVisual = document.querySelector(".detail-visual");
const detailOriginImage = document.querySelector(".detail-origin-image");
const mapExplorer = document.querySelector(".archive-map-explorer");
let smallMap = null;
let smallMarker = null;
let archiveMap = null;
let mapPage = null;
const mapPageLayers = {};

function markerIcon(placeKey, number = "") {
  return L.divIcon({
    className: "",
    html: `<span class="archive-map-pin is-${placeKey}"><span>${number}</span></span>`,
    iconSize: [24, 24],
    iconAnchor: [12, 24],
  });
}

function markerPreview(record) {
  return `<span class="archive-map-preview"><img src="${record.origin}" alt=""><span><strong>${record.number}</strong>${record.location}</span></span>`;
}

function openMappedRecord(placeKey, index) {
  const preview = document.querySelector(".site-preview");
  const preserveMapPage = preview.classList.contains("is-map");
  currentPlace = placeKey;
  currentRecords = placeRecords[placeKey];
  imageSets = placeSets[placeKey];
  currentImageSet = "all";
  if (!preserveMapPage) {
    preview.classList.remove("is-about", "is-prototype", "is-map");
    preview.classList.add("is-archives");
    document.querySelectorAll(".place-nav [data-page]").forEach((button) => {
      button.classList.toggle("is-active", button.dataset.page === "archives");
    });
    document.querySelectorAll(".archive-place-tabs [data-place]").forEach((button) => {
      button.classList.toggle("is-active", button.dataset.place === placeKey);
    });
    document.querySelector(".place-description").textContent = placeDescriptions[placeKey];
    showImageSet("all");
  }
  renderDetails(currentRecords[index], "origin");
  detailOverlay.classList.add("is-open");
  detailOverlay.setAttribute("aria-hidden", "false");
  preview.classList.add("has-open-detail");
  updateArchiveAiMode();
  mapExplorer.hidden = true;
}

function initializeMapPage() {
  if (!mapPage) {
    mapPage = L.map(document.querySelector(".map-page-canvas"), {
      zoomControl: true,
      attributionControl: true,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap",
      maxZoom: 19,
    }).addTo(mapPage);
    Object.entries(placeRecords).forEach(([placeKey, records]) => {
      const layer = L.layerGroup();
      mapPageLayers[placeKey] = layer;
      records.forEach((record, index) => {
        const gps = normalizeGps(record.gps);
        if (!gps) return;
        const marker = L.marker([gps.latitude, gps.longitude], {
          icon: markerIcon(placeKey),
          title: `${record.location} ${record.number}`,
        });
        marker.bindTooltip(markerPreview(record), {
          direction: "top",
          offset: [0, -19],
          opacity: 1,
          className: "archive-map-tooltip",
        });
        marker.on("click", () => openMappedRecord(placeKey, index));
        marker.addTo(layer);
      });
      layer.addTo(mapPage);
    });
    mapPage.setView([31.2154, 121.4643], 15);
  }
  setTimeout(() => mapPage.invalidateSize(), 0);
}

document.querySelector(".map-page-filters")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-map-place]");
  if (!button || !mapPage) return;
  const selected = button.dataset.mapPlace;
  document.querySelectorAll("[data-map-place]").forEach((item) => {
    item.classList.toggle("is-active", item === button);
  });
  Object.entries(mapPageLayers).forEach(([placeKey, layer]) => {
    const visible = selected === "all" || selected === placeKey;
    if (visible && !mapPage.hasLayer(layer)) layer.addTo(mapPage);
    if (!visible && mapPage.hasLayer(layer)) layer.removeFrom(mapPage);
  });
  if (selected === "all") mapPage.setView([31.2154, 121.4643], 15);
  else {
    const center = PLACE_MAP_CENTERS[selected];
    mapPage.setView([center.latitude, center.longitude], 17);
  }
});

function signedCoordinate(value) {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return null;
  const match = value.trim().match(/^(-?\d+(?:\.\d+)?)\s*([NSEW])?$/i);
  if (!match) return null;
  let coordinate = Number(match[1]);
  if (["S", "W"].includes((match[2] || "").toUpperCase())) coordinate *= -1;
  return Number.isFinite(coordinate) ? coordinate : null;
}

function normalizeGps(gps) {
  let latitude;
  let longitude;
  if (Array.isArray(gps)) [latitude, longitude] = gps;
  else if (gps && typeof gps === "object") {
    latitude = gps.lat ?? gps.latitude;
    longitude = gps.lon ?? gps.lng ?? gps.longitude;
  } else if (typeof gps === "string") {
    [latitude, longitude] = gps.split(/[ ,]+/);
  }
  latitude = signedCoordinate(latitude);
  longitude = signedCoordinate(longitude);
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    ? { latitude, longitude }
    : null;
}

function formatCaptureTime(value) {
  if (!value) return "Time unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const datePart = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  const timePart = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return `${datePart.replaceAll("-", ".")}  ${timePart}`;
}

function updateRating(rating, label, value) {
  rating.replaceChildren();
  const score = Number(value);
  const available = Number.isFinite(score);
  const filledCount = available ? Math.max(0, Math.min(10, Math.round(score))) : 0;
  for (let index = 0; index < 10; index += 1) {
    const cell = document.createElement("span");
    cell.className = "rating-cell";
    cell.classList.toggle("is-filled", available && index < filledCount);
    cell.setAttribute("aria-hidden", "true");
    rating.appendChild(cell);
  }
  rating.setAttribute(
    "aria-label",
    available ? `${label} ${filledCount} out of 10` : `${label} awaiting AI rating`
  );
}

function renderMap(gps) {
  const mapElement = document.querySelector(".location-map");
  const empty = document.querySelector(".map-empty");
  const link = document.querySelector(".map-link");
  const value = document.querySelector(".gps-value");
  if (!gps) {
    mapElement.hidden = true;
    empty.hidden = false;
    link.hidden = true;
    value.textContent = "No GPS fix";
    return;
  }
  const { latitude, longitude } = gps;
  mapElement.hidden = false;
  empty.hidden = true;
  link.hidden = false;
  value.textContent = `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;

  if (!smallMap) {
    smallMap = L.map(mapElement, {
      zoomControl: true,
      attributionControl: true,
      dragging: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
      tap: false,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap",
      maxZoom: 19,
    }).addTo(smallMap);
  }
  if (smallMarker) smallMarker.remove();
  smallMarker = L.marker([latitude, longitude], {
    icon: markerIcon(currentPlace),
    interactive: false,
  }).addTo(smallMap);
  smallMap.setView([latitude, longitude], 18, { animate: false });
  setTimeout(() => smallMap.invalidateSize(), 0);
}

function openArchiveMap() {
  mapExplorer.hidden = false;
  if (!archiveMap) {
    archiveMap = L.map(document.querySelector(".archive-map-full"), {
      zoomControl: true,
      attributionControl: true,
    });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap",
      maxZoom: 19,
    }).addTo(archiveMap);
    const bounds = [];
    Object.entries(placeRecords).forEach(([placeKey, records]) => {
      records.forEach((record, index) => {
        const gps = normalizeGps(record.gps);
        if (!gps) return;
        const point = [gps.latitude, gps.longitude];
        bounds.push(point);
        const marker = L.marker(point, {
          icon: markerIcon(placeKey, record.number.slice(-3)),
          title: `${record.location} ${record.number}`,
        }).addTo(archiveMap);
        marker.bindTooltip(markerPreview(record), {
          direction: "top",
          offset: [0, -19],
          opacity: 1,
          className: "archive-map-tooltip",
        });
        marker.on("click", () => {
          openMappedRecord(placeKey, index);
        });
      });
    });
  }
  const activeGps = normalizeGps(activeDetailRecord?.gps);
  const center = activeGps || PLACE_MAP_CENTERS[currentPlace];
  archiveMap.setView([center.latitude, center.longitude], 17, { animate: false });
  setTimeout(() => archiveMap.invalidateSize(), 0);
}

document.querySelector(".map-link")?.addEventListener("click", openArchiveMap);
document.querySelector(".map-open-hit")?.addEventListener("click", openArchiveMap);
document.querySelector(".archive-map-close")?.addEventListener("click", () => {
  mapExplorer.hidden = true;
});

function renderDetailLayer(view) {
  if (!activeDetailRecord) return;
  activeDetailView = view;
  detailVisual.dataset.view = view;
  const layerPath = view === "origin" ? null : activeDetailRecord.layers[view];
  detailVisual.classList.toggle("is-origin", view === "origin");
  detailOriginImage.src = activeDetailRecord.origin;
  detailVisual.querySelectorAll("[data-detail-mask]").forEach((mask) => {
    const category = mask.dataset.detailMask;
    const maskPath = activeDetailRecord.layers[category];
    mask.style.setProperty("--mask-image", `url("${maskPath}")`);
    mask.hidden = view !== "origin" && category !== view;
  });
  document.querySelector(".detail-layer-note").textContent =
    view !== "origin" && !layerPath ? "No pixels detected for this category" : "";
  document.querySelectorAll("[data-detail-view]").forEach((button) => {
    button.classList.toggle("is-selected", button.dataset.detailView === view);
  });
}

function renderDetails(record, initialView) {
  activeDetailRecord = record;
  renderDetailLayer(initialView);
  document.querySelector(".detail-number").textContent = record.number.slice(-3);
  document.querySelector(".detail-meta strong").textContent = record.location;
  document.querySelector(".detail-meta span").textContent = formatCaptureTime(record.time);
  document.querySelector(".ai-description").textContent =
    record.aiDescription || "Awaiting AI visual description.";
  document.querySelector(".research-notes dd:first-of-type").textContent =
    record.updateType || "To be reviewed manually";
  document.querySelector(".research-notes dd:last-of-type").textContent =
    record.currentFunction || "To be reviewed manually";

  const selection = record.urbanSelection || {};
  document.querySelectorAll(".rating").forEach((rating) => {
    const key = rating.dataset.rating;
    updateRating(rating, key[0].toUpperCase() + key.slice(1), selection[key]);
  });
  document.querySelector(".urban-analysis-status").textContent =
    Object.values(selection).some((value) => Number.isFinite(Number(value)))
      ? "AI-assisted visual assessment · 0–10"
      : "Awaiting AI rating";

  const light = record.light === null || record.light === undefined
    ? Number.NaN
    : Number(record.light);
  document.querySelector(".light-value").textContent = Number.isFinite(light)
    ? `${Math.round(light)} lx`
    : "Unavailable";
  renderMap(normalizeGps(record.gps));

  audio001.pause();
  audio001.src = record.audio || "";
  audio001.currentTime = 0;
  syncAudioProgress();
  speakingCardButton = null;
  document.querySelector(".sound-time").textContent = "00:08";
  document.querySelector(".detail-modal").setAttribute(
    "aria-label",
    `Capture ${record.number} details`
  );
}

function openDetails(index) {
  const record = currentRecords[index];
  if (!record) return;
  const initialView = currentImageSet === "all" ? "origin" : currentImageSet;
  renderDetails(record, initialView in record.layers || initialView === "origin"
    ? initialView
    : "origin");
  detailOverlay.classList.add("is-open");
  detailOverlay.setAttribute("aria-hidden", "false");
  document.querySelector(".site-preview").classList.add("has-open-detail");
  updateArchiveAiMode();
}

function closeDetails() {
  mapExplorer.hidden = true;
  detailOverlay.classList.remove("is-open");
  detailOverlay.setAttribute("aria-hidden", "true");
  document.querySelector(".site-preview").classList.remove("has-open-detail");
  updateArchiveAiMode();
}

detailOverlay?.addEventListener("click", (event) => {
  if (event.target === detailOverlay) closeDetails();
});

cardGrid?.addEventListener("click", (event) => {
  const card = event.target.closest(".image-card");
  if (!card || !cardGrid.contains(card)) return;
  const index = Number(card.dataset.recordIndex);
  if (!Number.isInteger(index)) return;

  const audioButton = event.target.closest(".card-audio-button");
  if (audioButton) {
    event.stopPropagation();
    const record = currentRecords[index];
    if (!record?.audio) return;
    if (speakingCardButton === audioButton && !audio001.paused) {
      audio001.pause();
      return;
    }
    audio001.pause();
    audio001.src = record.audio;
    audio001.currentTime = 0;
    speakingCardButton = audioButton;
    ensureAudioBoost();
    audio001.play().catch(() => syncAudioButtons());
    return;
  }

  if (card.classList.contains("is-openable")) openDetails(index);
});

document.querySelector(".detail-back")?.addEventListener("click", closeDetails);

document.querySelectorAll("[data-detail-view]").forEach((button) => {
  button.addEventListener("click", () => {
    renderDetailLayer(button.dataset.detailView);
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && detailOverlay.classList.contains("is-open")) closeDetails();
});

const timelineCards = document.querySelector(".timeline-cards");
const timelineTrigger = timelineCards?.querySelector("article:first-child p");
const timelineDetailCard = document.querySelector(".timeline-detail-card");
const timelineArticles = timelineCards?.querySelectorAll(":scope > article") ?? [];
const timelineNodes = document.querySelectorAll(".approach-line svg circle");

const timelineDescriptions = [
  "Large-scale urban redevelopment was launched across Shanghai. Many historic neighborhoods faced demolition or relocation, triggering discussions on heritage conservation.",
  "A landmark top-down redevelopment project. Shikumen buildings were restored and integrated with new commercial, cultural and leisure functions.",
  "Gradual, organic transformation driven by residents and artists. Shikumen alleys evolved into a cultural and creative district while retaining daily life and community.",
  "Comprehensive rehabilitation of a living Shikumen community. Infrastructure and living conditions were improved while much of the historic fabric and residential function were retained.",
  "A large-scale conservation-led renewal project. Historical buildings and spatial structures are carefully restored and reused for contemporary public, cultural and commercial purposes.",
  "A 7,500-ton Shikumen complex was temporarily relocated and later returned to its original site, demonstrating a new preservation approach that accommodates contemporary urban infrastructure.",
];

const timelineCardPositions = [84, 312, 531, 754, 968, 1187];
const timelineCaseShowers = [];
let hasTimelineInteraction = false;
let activeTimelineCaseIndex = 0;

timelineArticles.forEach((article, index) => {
  const image = article.querySelector("img");
  image.style.setProperty("--timeline-index", index);

  const showCase = () => {
    if (!timelineDetailCard) return;
    activeTimelineCaseIndex = index;
    timelineNodes.forEach((node, nodeIndex) => {
      node.classList.toggle("is-active", nodeIndex === index);
    });

    timelineDetailCard.querySelector("small").textContent =
      article.querySelector("small").textContent;
    timelineDetailCard.querySelector("h3").textContent =
      article.querySelector("h3").textContent;
    timelineDetailCard.querySelector(".detail-header p").textContent =
      article.querySelector("p").textContent;

    const detailImage = timelineDetailCard.querySelector(".detail-photo img");
    detailImage.src = `about/Timeline of Urban Regeneration/${index + 1}.jpg`;
    detailImage.alt = `${article.querySelector("h3").textContent} detail photo`;
    timelineDetailCard.querySelector(".detail-description").textContent =
      timelineDescriptions[index];
    timelineDetailCard.style.setProperty(
      "--timeline-card-left",
      `${timelineCardPositions[index]}px`
    );
    timelineDetailCard.classList.add("is-visible");
  };

  timelineCaseShowers[index] = showCase;
  article.addEventListener("mouseenter", () => {
    hasTimelineInteraction = true;
    showCase();
  });
  article.addEventListener("focusin", () => {
    hasTimelineInteraction = true;
    showCase();
  });
});

function cycleTimelineCard(direction) {
  if (!timelineCaseShowers.length) return;

  hasTimelineInteraction = true;
  const nextIndex =
    (activeTimelineCaseIndex + direction + timelineCaseShowers.length) %
    timelineCaseShowers.length;
  timelineCaseShowers[nextIndex]?.();
}

timelineDetailCard
  ?.querySelector(".detail-arrow.is-prev")
  ?.addEventListener("click", () => cycleTimelineCard(-1));

timelineDetailCard
  ?.querySelector(".detail-arrow.is-next")
  ?.addEventListener("click", () => cycleTimelineCard(1));

function showInitialTimelineCard(delay = 1100) {
  window.setTimeout(() => {
    if (!hasTimelineInteraction) timelineCaseShowers[0]?.();
  }, delay);
}

if (timelineCards && timelineTrigger) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    timelineCards.classList.add("is-revealed");
    showInitialTimelineCard(0);
  } else {
    const timelineObserver = new IntersectionObserver(
      (entries, observer) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;

        timelineCards.classList.add("is-revealed");
        showInitialTimelineCard();
        observer.disconnect();
      },
      {
        root: document.querySelector(".about-page"),
        threshold: 0.25,
      }
    );

    timelineObserver.observe(timelineTrigger);
  }
}

function syncAudioButtons() {
  const isPlaying = !audio001.paused && !audio001.ended;
  document.querySelectorAll(".card-audio-button").forEach((button) => {
    const isThis = isPlaying && button === speakingCardButton;
    button.classList.toggle("is-playing", isThis);
    button.setAttribute("aria-pressed", String(isThis));
    button.setAttribute("aria-label", isThis ? "Pause capture audio" : "Play capture audio");
  });
  detailPlayButton.classList.toggle("is-playing", isPlaying);
  detailPlayButton.textContent = isPlaying ? "Ⅱ" : "▶";
}

detailPlayButton.addEventListener("click", () => {
  if (!activeDetailRecord?.audio) return;
  const source = new URL(activeDetailRecord.audio, window.location.href).href;
  if (audio001.src !== source) {
    audio001.src = activeDetailRecord.audio;
    audio001.currentTime = 0;
  }
  speakingCardButton = null;
  if (audio001.paused || audio001.ended) {
    if (audio001.ended) audio001.currentTime = 0;
    ensureAudioBoost();
    audio001.play().catch(() => syncAudioButtons());
  } else {
    audio001.pause();
  }
});
audio001.addEventListener("play", syncAudioButtons);
audio001.addEventListener("pause", syncAudioButtons);
audio001.addEventListener("timeupdate", syncAudioProgress);
audio001.addEventListener("durationchange", syncAudioProgress);
audio001.addEventListener("ended", () => {
  syncAudioButtons();
  syncAudioProgress();
});
audio001.addEventListener("loadedmetadata", () => {
  if (!Number.isFinite(audio001.duration)) return;
  const seconds = Math.round(audio001.duration);
  document.querySelector(".sound-time").textContent =
    `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  syncAudioProgress();
});

detailSoundWave?.addEventListener("pointerdown", (event) => {
  detailSoundWave.setPointerCapture?.(event.pointerId);
  seekDetailAudio(event.clientX);
});

detailSoundWave?.addEventListener("pointermove", (event) => {
  if (event.buttons !== 1) return;
  seekDetailAudio(event.clientX);
});

detailSoundWave?.addEventListener("keydown", (event) => {
  if (!Number.isFinite(audio001.duration)) return;
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  const direction = event.key === "ArrowRight" ? 1 : -1;
  audio001.currentTime = Math.min(
    audio001.duration,
    Math.max(0, audio001.currentTime + direction * 2)
  );
  syncAudioProgress();
});
syncAudioButtons();
syncAudioProgress();

window.addEventListener("resize", () => {
  window.setTimeout(() => {
    smallMap?.invalidateSize();
    archiveMap?.invalidateSize();
    mapPage?.invalidateSize();
    updatePageScrollProgress();
  }, 80);
});
updatePageScrollProgress();

