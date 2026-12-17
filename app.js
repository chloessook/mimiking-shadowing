"use strict";

/* 미미킹 쉐도잉 (GitHub Pages + Supabase)
   데이터는 Supabase shadowing_passages 테이블에서 읽는다.
   ?demo=1 이면 내장 샘플로 화면만 확인한다. */

const $ = (sel) => document.querySelector(sel);

const DEMO_PASSAGES = [
  {
    id: "demo-audio",
    title: "샘플 구절 (음성)",
    date: "2026-12-17",
    kind: "audio",
    sentences: [
      "This is a sample passage for checking the screen.",
      "Tap a sentence and it plays from there.",
      "In sentence mode, one sentence repeats with a pause.",
      "Set a start and an end to loop a range."
    ],
    versions: {
      slow: {
        url: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
        duration: 372,
        starts: [0, 12, 24, 36]
      },
      normal: {
        url: "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3",
        duration: 372,
        starts: [0, 9, 18, 27]
      }
    },
    youtube_id: null,
    audio_url: null
  },
  {
    id: "demo-youtube",
    title: "Day 441 업글영어 (샘플)",
    date: "2026-12-16",
    kind: "youtube",
    sentences: [
      "Sample sentence one.",
      "Sample sentence two.",
      "Sample sentence three."
    ],
    versions: { normal: { starts: [0, 6, 12] } },
    youtube_id: "qvfN4A0JtZk",
    audio_url: null
  }
];

const state = {
  passages: [],
  filter: "all",
  current: null,          // 열린 구절
  mode: "whole",          // whole | sentence
  version: "slow",        // audio: slow | normal
  rate: 1,                // youtube/podcast 속도
  repeat: 1,              // 한 문장 반복 횟수 (1-10)
  range: null,            // {start, end} 문장 번호(0부터)
  rangeLoops: 5,          // 구간 전체 반복 횟수
  rangeInfinite: false,   // 계속 반복
  rangePanelOpen: true,   // 구간 반복 패널 펼침 여부
  rangeCycle: 1,          // 지금 몇 번째 구간 반복인지
  tapped: -1,             // 시작/끝 버튼이 열린 문장
  currentIdx: -1,
  playing: false,
  sentenceJob: null       // {idx, left} 문장 반복 진행 상태
};

const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem("mimiking." + key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem("mimiking." + key, JSON.stringify(value)); } catch (e) {}
  }
};

/* ---------- 데이터 불러오기 ---------- */

async function loadPassages() {
  const params = new URLSearchParams(location.search);
  if (params.get("demo") === "1") return DEMO_PASSAGES;

  const cfg = window.APP_CONFIG || {};
  if (!cfg.supabaseUrl || !cfg.supabasePublishableKey ||
      cfg.supabasePublishableKey === "REPLACE_WITH_PUBLISHABLE_KEY") {
    throw new Error("not-configured");
  }
  const url = cfg.supabaseUrl.replace(/\/$/, "") +
    "/rest/v1/shadowing_passages?select=*&order=date.desc,created_at.desc";
  const res = await fetch(url, {
    headers: {
      apikey: cfg.supabasePublishableKey,
      Authorization: "Bearer " + cfg.supabasePublishableKey
    }
  });
  if (!res.ok) throw new Error("http-" + res.status);
  const rows = await res.json();
  return Array.isArray(rows) ? rows : [];
}

/* ---------- 목록 화면 ---------- */

function kindBadge(p) {
  if (p.kind === "youtube") return "유튜브";
  if (p.kind === "podcast") return "팟캐스트";
  return "";
}

function renderLibrary() {
  const grid = $("#card-grid");
  const status = $("#lib-status");
  grid.innerHTML = "";

  document.querySelectorAll("#filter-chips .chip").forEach((chip) => {
    chip.setAttribute("aria-pressed",
      chip.dataset.filter === state.filter ? "true" : "false");
  });

  const hiddenIds = store.get("hiddenPassageIds", []);
  const visible = state.passages.filter((p) => !hiddenIds.includes(p.id));
  const shown = visible.filter(
    (p) => state.filter === "all" || p.kind === state.filter);

  if (visible.length === 0) {
    status.textContent = "아직 구절이 없어요. Muse에게 책 구절을 주면 음성을 만들어 여기에 넣어줘요.";
    return;
  }
  if (shown.length === 0) {
    status.textContent = "이 종류의 구절은 아직 없어요.";
    return;
  }
  status.textContent = "";

  shown.forEach((p, i) => {
    const card = document.createElement("button");
    card.type = "button";
    const featured = i === 0 && state.filter === "all";
    card.className = "passage-card" +
      (featured ? " featured" : " tone-" + ((i - 1 + 4) % 4));

    if (featured) {
      const kicker = document.createElement("span");
      kicker.className = "card-kicker";
      kicker.textContent = "가장 최근 구절";
      card.appendChild(kicker);
    }
    const title = document.createElement("span");
    title.className = "card-title";
    title.textContent = p.title || "제목 없음";
    card.appendChild(title);

    const date = document.createElement("span");
    date.className = "card-date";
    date.textContent = p.date || "";
    card.appendChild(date);

    const meta = document.createElement("span");
    meta.className = "card-meta";
    const badge = kindBadge(p);
    if (badge) {
      const b = document.createElement("span");
      b.className = "badge";
      b.textContent = badge;
      meta.appendChild(b);
    }
    const count = document.createElement("span");
    count.className = "card-count";
    count.textContent = "문장 " + ((p.sentences || []).length) + "개";
    meta.appendChild(count);
    card.appendChild(meta);

    card.addEventListener("click", () => openPassage(p));
    grid.appendChild(card);
  });

  const lastId = store.get("lastPassageId", null);
  const last = visible.find((p) => p.id === lastId);
  const cont = $("#continue-btn");
  if (last) {
    cont.hidden = false;
    cont.textContent = "이어서 연습: " + (last.title || "제목 없음");
    cont.onclick = () => openPassage(last);
  } else {
    cont.hidden = true;
  }
}

/* ---------- 재생 엔진 ----------
   audio/podcast는 Audio 요소, youtube는 iframe + IFrame API.
   URL이 바뀔 때마다 Audio 요소를 새로 만든다(오래된 src가 남는 문제 방지). */

const player = {
  audio: null,
  audioUrl: null,
  yt: null,            // YT.Player
  ytReady: false,
  ytQueue: [],         // API 준비 전 명령
  tickTimer: null,
  repeatTimer: null,
  ytLoadTimer: null
};

function startsOf(p) {
  if (!p) return [];
  const v = p.versions || {};
  if (p.kind === "audio") {
    const ver = v[state.version] || v.normal || v.slow || {};
    return ver.starts || [];
  }
  if (v.normal && v.normal.starts) return v.normal.starts;
  return p.starts || [];
}

function durationOf(p) {
  const v = (p && p.versions) || {};
  if (p.kind === "audio") {
    const ver = v[state.version] || v.normal || v.slow || {};
    return ver.duration || (player.audio ? player.audio.duration : 0) || 0;
  }
  if (p.kind === "podcast") {
    return (v.normal && v.normal.duration) ||
      (player.audio ? player.audio.duration : 0) || 0;
  }
  if (player.ytReady && player.yt.getDuration) return player.yt.getDuration() || 0;
  return (v.normal && v.normal.duration) || 0;
}

function sentenceEnd(p, idx) {
  const starts = startsOf(p);
  if (idx + 1 < starts.length) return starts[idx + 1];
  const d = durationOf(p);
  return d > 0 ? d : (starts[idx] || 0) + 10;
}

function makeAudio(url) {
  stopAudio();
  const a = new Audio();
  a.preload = "auto";
  a.src = url;
  a.playbackRate = state.current && state.current.kind === "podcast" ? state.rate : 1;
  a.addEventListener("play", () => setPlaying(true));
  a.addEventListener("pause", () => setPlaying(false));
  a.addEventListener("ended", () => setPlaying(false));
  player.audio = a;
  player.audioUrl = url;
  return a;
}

function stopAudio() {
  if (player.audio) {
    player.audio.pause();
    player.audio.removeAttribute("src");
    player.audio.load();
    player.audio = null;
    player.audioUrl = null;
  }
}

function mediaTime() {
  const p = state.current;
  if (!p) return 0;
  if (p.kind === "youtube") {
    return player.ytReady && player.yt.getCurrentTime
      ? player.yt.getCurrentTime() || 0 : 0;
  }
  return player.audio ? player.audio.currentTime || 0 : 0;
}

function mediaSeek(t) {
  const p = state.current;
  if (!p) return;
  if (p.kind === "youtube") {
    ytCommand((yt) => yt.seekTo(t, true));
  } else if (player.audio) {
    try { player.audio.currentTime = t; } catch (e) {}
  }
}

function mediaPlay() {
  const p = state.current;
  if (!p) return;
  if (p.kind === "youtube") {
    ytCommand((yt) => yt.playVideo());
    setPlaying(true);
  } else if (player.audio) {
    player.audio.play().catch(() => {});
  }
}

function mediaPause() {
  const p = state.current;
  if (!p) return;
  if (p.kind === "youtube") {
    if (player.ytReady) player.yt.pauseVideo();
    setPlaying(false);
  } else if (player.audio) {
    player.audio.pause();
  }
}

function haltAll() {
  clearTimeout(player.repeatTimer);
  state.sentenceJob = null;
  stopTicking();
  stopAudio();
  if (player.ytReady && player.yt.pauseVideo) {
    try { player.yt.pauseVideo(); } catch (e) {}
  }
  setPlaying(false);
}

/* 유튜브 IFrame API: 필요할 때만 불러온다(문장 이동, 속도, 재생 버튼).
   처음 열 때는 평범한 임베드 그대로 둔다. */
let ytApiLoading = false;
function ensureYtApi() {
  if (player.ytReady || ytApiLoading) return;
  ytApiLoading = true;
  window.onYouTubeIframeAPIReady = () => {
    player.yt = new window.YT.Player("yt-frame", {
      events: {
        onReady: () => {
          stopYtStatus();
          player.ytReady = true;
          if (state.rate !== 1) player.yt.setPlaybackRate(state.rate);
          const queue = player.ytQueue.splice(0);
          queue.forEach((fn) => fn(player.yt));
        },
        onStateChange: (e) => {
          if (e.data === window.YT.PlayerState.PLAYING) setPlaying(true);
          if (e.data === window.YT.PlayerState.PAUSED ||
              e.data === window.YT.PlayerState.ENDED) setPlaying(false);
        }
      }
    });
  };
  const script = document.createElement("script");
  script.src = "https://www.youtube.com/iframe_api";
  document.head.appendChild(script);
}

function ytCommand(fn) {
  if (player.ytReady) fn(player.yt);
  else {
    player.ytQueue.push(fn);
    ensureYtApi();
  }
}

/* ---------- 연습 화면 ---------- */

function formatDateKo(date) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date || "");
  return m ? m[1] + "년 " + Number(m[2]) + "월 " + Number(m[3]) + "일" : (date || "");
}
function formatDuration(sec) {
  if (!sec || !isFinite(sec)) return "";
  const m = Math.floor(sec / 60), ss = Math.floor(sec % 60);
  return m + ":" + String(ss).padStart(2, "0");
}
function passageMeta(p) {
  const parts = [formatDateKo(p.date), "문장 " + ((p.sentences || []).length) + "개"];
  const v = p.versions || {};
  const dur = (v.normal && v.normal.duration) || (v.slow && v.slow.duration) || p.duration;
  if (dur) parts.push(formatDuration(dur));
  parts.push(p.kind === "youtube" ? "원본 영상" : p.kind === "podcast" ? "원본 음성" : "음성");
  return parts.filter(Boolean).join(" · ");
}
function updatePosition() {
  const total = (state.current && state.current.sentences || []).length;
  const cur = Math.min(Math.max(state.currentIdx + 1, 1), Math.max(total, 1));
  $("#sentence-position").textContent = total
    ? total + "문장 중 " + cur + "번" + (state.playing ? " 재생 중" : "") : "";
}
function stopYtStatus() {
  if (player.ytLoadTimer) clearInterval(player.ytLoadTimer);
  player.ytLoadTimer = null;
  const el = $("#media-status");
  if (el) el.hidden = true;
}
function startYtStatus() {
  stopYtStatus();
  const el = $("#media-status");
  const t0 = Date.now();
  const draw = () => {
    const sec = Math.floor((Date.now() - t0) / 1000);
    el.hidden = false;
    el.textContent = "영상을 불러오는 중이에요. PC에서는 1분쯤 걸릴 수 있어요. · " + sec + "초";
  };
  draw();
  player.ytLoadTimer = setInterval(draw, 1000);
}

function openPassage(p) {
  haltAll();
  state.current = p;
  state.range = null;
  state.rangeCycle = 1;
  state.tapped = -1;
  state.currentIdx = 0;
  state.sentenceJob = null;
  store.set("lastPassageId", p.id);

  $("#library").hidden = true;
  $("#practice").hidden = false;
  window.scrollTo(0, 0);

  $("#practice-name").textContent = p.title || "제목 없음";
  $("#practice-date").textContent = passageMeta(p);
  const badge = $("#practice-badge");
  badge.textContent = kindBadge(p);
  badge.hidden = !kindBadge(p);
  badge.classList.toggle("podcast", p.kind === "podcast");
  $("#speed-label").textContent = p.kind === "audio" ? "" : "속도";
  const ext = $("#external-link");
  if (p.kind === "youtube" && p.youtube_id) {
    ext.href = "https://www.youtube.com/watch?v=" + encodeURIComponent(p.youtube_id);
    ext.textContent = "유튜브에서 열기";
    ext.hidden = false;
  } else if (p.kind === "podcast" && p.audio_url) {
    ext.href = p.audio_url;
    ext.textContent = "원본 열기";
    ext.hidden = false;
  } else {
    ext.hidden = true;
  }
  updatePosition();

  $("#version-seg").hidden = p.kind !== "audio";
  $("#rate-seg").hidden = p.kind === "audio";
  syncControls();

  const mediaBox = $("#media-box");
  mediaBox.innerHTML = "";
  if (p.kind === "youtube" && p.youtube_id) {
    mediaBox.hidden = false;
    const iframe = document.createElement("iframe");
    iframe.id = "yt-frame";
    // enablejsapi는 문장 이동과 속도 조절에 필요하다
    iframe.src = "https://www.youtube.com/embed/" +
      encodeURIComponent(p.youtube_id) +
      "?playsinline=1&rel=0&controls=1&enablejsapi=1&origin=" +
      encodeURIComponent(location.origin);
    iframe.allow =
      "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
    iframe.setAttribute("allowfullscreen", "");
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    iframe.title = p.title || "유튜브 영상";
    iframe.addEventListener("load", stopYtStatus);
    mediaBox.appendChild(iframe);
    startYtStatus();
    player.yt = null;
    player.ytReady = false;
    player.ytQueue = [];
    ytApiLoading = false;
  } else {
    stopYtStatus();
    mediaBox.hidden = true;
    const url = p.kind === "podcast"
      ? p.audio_url
      : ((p.versions || {})[state.version] || {}).url ||
        ((p.versions || {}).normal || {}).url ||
        ((p.versions || {}).slow || {}).url;
    if (url) makeAudio(url);
  }

  renderSentences();
  renderRangePanel();
  // 이전 구절의 스크롤 위치가 남지 않게 처음으로 돌리고 현재 문장을 보여준다
  $("#sentence-list").scrollTop = 0;
  requestAnimationFrame(() => scrollCurrentIntoView({ instant: true, force: true }));
  updateTimeLabel(0);
  startTicking();
}

function closePassage() {
  stopYtStatus();
  haltAll();
  state.current = null;
  $("#practice").hidden = true;
  $("#library").hidden = false;
  $("#media-box").innerHTML = "";
  player.yt = null;
  player.ytReady = false;
  player.ytQueue = [];
  ytApiLoading = false;
  renderLibrary();
}

function renderSentences() {
  const list = $("#sentence-list");
  list.innerHTML = "";
  const sentences = (state.current && state.current.sentences) || [];
  sentences.forEach((text, idx) => {
    const li = document.createElement("li");
    li.className = "sentence";
    li.dataset.idx = String(idx);
    li.tabIndex = 0;
    li.setAttribute("role", "button");
    li.setAttribute("aria-label", (idx + 1) + "번 문장");

    const span = document.createElement("span");
    span.textContent = text;
    li.appendChild(span);
    if (state.range && idx === state.range.start) {
      const b = document.createElement("span");
      b.className = "sentence-badge start";
      b.textContent = "시작";
      li.appendChild(b);
    }
    if (state.range && idx === state.range.end) {
      const b = document.createElement("span");
      b.className = "sentence-badge end";
      b.textContent = "끝";
      li.appendChild(b);
    }

    if (idx === state.tapped) {
      const btns = document.createElement("div");
      btns.className = "range-btns";
      const label = document.createElement("span");
      label.className = "tapped-label";
      label.textContent = (idx + 1) + "번 문장";
      btns.appendChild(label);
      const startBtn = document.createElement("button");
      startBtn.type = "button";
      startBtn.className = "btn-start";
      startBtn.textContent = "시작";
      startBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        setRangeStart(idx);
      });
      const endBtn = document.createElement("button");
      endBtn.type = "button";
      endBtn.className = "btn-end";
      endBtn.textContent = "끝";
      endBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        setRangeEnd(idx);
      });
      btns.appendChild(startBtn);
      btns.appendChild(endBtn);
      li.appendChild(btns);
    }

    li.addEventListener("click", () => tapSentence(idx));
    li.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        tapSentence(idx);
      }
    });
    list.appendChild(li);
  });
  paintSentences();
}

function paintSentences() {
  document.querySelectorAll("#sentence-list .sentence").forEach((li) => {
    const idx = Number(li.dataset.idx);
    li.classList.toggle("current", idx === state.currentIdx);
    li.classList.toggle("in-range",
      !!state.range && idx >= state.range.start && idx <= state.range.end);
    li.classList.toggle("range-start", !!state.range && idx === state.range.start);
    li.classList.toggle("range-end", !!state.range && idx === state.range.end);
  });
  updatePosition();
}

/* 지금 읽는 문장이 가려지지 않게 문장 목록 안에서 직접 스크롤한다.
   scrollIntoView는 페이지 전체를 움직이거나 문장 위쪽이 잘린 채 멈출 수 있어
   목록 컨테이너 기준으로 위치를 계산한다. 시작/끝 버튼 줄까지 포함해
   문장 전체가 보이는지 확인하고, 이미 다 보이면 손대지 않는다
   (사용자가 직접 스크롤해 읽는 중일 때 방해하지 않기 위해). */
function visibleListHeight(list) {
  const listRect = list.getBoundingClientRect();
  let visibleBottom = listRect.bottom;
  // 플로팅 구간 패널이 펼쳐져 목록 아래쪽을 덮으면 그만큼 보이는 높이가 준다
  document.querySelectorAll(
    "#range-panel:not([hidden]):not(.collapsed) .range-body," +
    "#whole-panel:not([hidden]):not(.collapsed) .range-body"
  ).forEach((body) => {
    const r = body.getBoundingClientRect();
    if (r.height > 0 && r.top < visibleBottom && r.bottom > listRect.top) {
      visibleBottom = Math.min(visibleBottom, r.top - 8);
    }
  });
  return Math.max(visibleBottom - listRect.top, 0);
}

function scrollSentenceIntoView(idx, opts) {
  const options = opts || {};
  const list = $("#sentence-list");
  if (!list || idx === undefined || idx < 0) return;
  const el = list.querySelector('.sentence[data-idx="' + idx + '"]');
  if (!el) return;

  const listRect = list.getBoundingClientRect();
  const elRect = el.getBoundingClientRect();
  // 목록 콘텐츠 좌표계에서의 문장 위치 (버튼 줄 포함 전체 높이)
  const elTop = list.scrollTop + (elRect.top - listRect.top);
  const elBottom = elTop + elRect.height;
  const visibleHeight = visibleListHeight(list);
  const viewTop = list.scrollTop;
  const viewBottom = viewTop + visibleHeight;

  const fullyVisible = elTop >= viewTop + 4 && elBottom <= viewBottom - 4;
  if (fullyVisible && !options.force) return;

  // 문장 위쪽에 24px 여백을 두고 목록 위쪽에 붙인다.
  // 문장이 보이는 영역보다 길어도 위쪽부터 읽을 수 있게 같은 위치로 간다.
  const maxScroll = Math.max(list.scrollHeight - list.clientHeight, 0);
  const target = Math.min(Math.max(elTop - 24, 0), maxScroll);
  if (Math.abs(list.scrollTop - target) < 2) return;

  const reduceMotion = window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  list.scrollTo({
    top: target,
    behavior: options.instant || reduceMotion ? "auto" : "smooth"
  });
}

function scrollCurrentIntoView(opts) {
  scrollSentenceIntoView(state.currentIdx, opts);
}

function tapSentence(idx) {
  const p = state.current;
  if (!p) return;
  const starts = startsOf(p);
  state.tapped = idx;
  state.rangeCycle = 1;
  renderSentences();
  // 시작/끝 버튼 줄이 생겨 문장이 길어졌으므로 전체가 보이는지 다시 확인한다
  scrollSentenceIntoView(idx);
  if (starts[idx] === undefined) return;

  if (state.mode === "sentence") {
    playSentence(idx, state.repeat);
  } else {
    clearTimeout(player.repeatTimer);
    state.sentenceJob = null;
    mediaSeek(starts[idx]);
    mediaPlay();
  }
}

function playSentence(idx, times) {
  const p = state.current;
  const starts = startsOf(p);
  if (starts[idx] === undefined) return;
  clearTimeout(player.repeatTimer);
  state.sentenceJob = { idx: idx, left: times };
  state.currentIdx = idx;
  paintSentences();
  scrollSentenceIntoView(idx);
  mediaSeek(starts[idx]);
  mediaPlay();
}

/* 구간 반복 */
function setRangeStart(idx) {
  const end = state.range && state.range.end >= idx ? state.range.end : idx;
  state.range = { start: idx, end: end };
  state.rangeCycle = 1;
  renderRangePanel();
  renderSentences();
}
function setRangeEnd(idx) {
  const start = state.range && state.range.start <= idx ? state.range.start : idx;
  state.range = { start: start, end: idx };
  state.rangeCycle = 1;
  renderRangePanel();
  renderSentences();
}
function panelTargetIdx() {
  const sentences = (state.current && state.current.sentences) || [];
  let idx = state.tapped >= 0 ? state.tapped
    : (state.currentIdx >= 0 ? state.currentIdx : 0);
  return Math.min(Math.max(idx, 0), Math.max(sentences.length - 1, 0));
}
function renderRangePanel() {
  $("#range-start-val").textContent = state.range
    ? (state.range.start + 1) + "번" : "아직 없음";
  $("#range-end-val").textContent = state.range
    ? (state.range.end + 1) + "번" : "아직 없음";
  $("#range-clear").hidden = !state.range;
  $("#range-loops").value = String(state.rangeLoops);
  $("#range-infinite").checked = state.rangeInfinite;
  $("#repeat-count").value = String(state.repeat);
  $("#ab-start-val").textContent = state.range ? (state.range.start + 1) + "번" : "아직 없음";
  $("#ab-end-val").textContent = state.range ? (state.range.end + 1) + "번" : "아직 없음";
  $("#ab-clear").hidden = !state.range;
  $("#ab-loops").value = String(state.rangeLoops);
  $("#ab-infinite").checked = state.rangeInfinite;
  const summary = $("#range-summary");
  summary.hidden = state.rangePanelOpen;
  summary.textContent = state.range
    ? (window.innerWidth < 640
        ? (state.range.start + 1) + "–" + (state.range.end + 1) + "번 · " +
          (state.rangeInfinite ? "계속 반복" : state.rangeLoops + "번 반복")
        : (state.range.start + 1) + "번부터 " + (state.range.end + 1) + "번 문장까지 " +
          (state.rangeInfinite ? "계속 반복" : state.rangeLoops + "번 반복"))
    : "반복할 구간을 정해보세요";
}

function applyRangePanelOpen() {
  $("#range-panel").classList.toggle("collapsed", !state.rangePanelOpen);
  $("#range-toggle").setAttribute("aria-expanded", String(state.rangePanelOpen));
  renderRangePanel();
}

function closeRangePanel() {
  if (!state.rangePanelOpen) return;
  state.rangePanelOpen = false;
  store.set("rangePanelOpenA", false);
  applyRangePanelOpen();
}

function closeWholePanel() {
  const panel = $("#whole-panel");
  if (panel.classList.contains("collapsed")) return;
  panel.classList.add("collapsed");
  $("#whole-toggle").setAttribute("aria-expanded", "false");
}

/* 재생 위치 따라가기 */
function startTicking() {
  stopTicking();
  player.tickTimer = setInterval(tick, 200);
}
function stopTicking() {
  if (player.tickTimer) clearInterval(player.tickTimer);
  player.tickTimer = null;
}

function tick() {
  const p = state.current;
  if (!p) return;
  const t = mediaTime();
  updateTimeLabel(t);
  updatePlaybackBar(t);
  if (!state.playing) return;

  const starts = startsOf(p);
  if (starts.length === 0) return;

  // 문장 모드: 문장이 끝나면 멈추고, 반복이 남았으면 쉬었다가 다시
  if (state.mode === "sentence" && state.sentenceJob) {
    const job = state.sentenceJob;
    if (t >= sentenceEnd(p, job.idx) - 0.05) {
      mediaPause();
      job.left -= 1;
      if (job.left > 0) {
        const len = sentenceEnd(p, job.idx) - (starts[job.idx] || 0);
        const pauseMs = Math.min(Math.max(len, 1), 3) * 1000;
        player.repeatTimer = setTimeout(() => {
          if (state.sentenceJob === job) {
            mediaSeek(starts[job.idx]);
            mediaPlay();
          }
        }, pauseMs);
      } else if (state.range &&
          job.idx >= state.range.start && job.idx <= state.range.end) {
        // 문장 모드 구간 반복: 구간 안 문장을 차례로, 끝에서 처음으로.
        // 구간을 한 바퀴 돌면 1회로 세고, 정한 횟수만큼만 돈다.
        const wraps = job.idx >= state.range.end;
        if (wraps && !state.rangeInfinite &&
            state.rangeCycle >= state.rangeLoops) {
          state.sentenceJob = null;
          state.rangeCycle = 1;
        } else {
          if (wraps) state.rangeCycle += 1;
          const next = wraps ? state.range.start : job.idx + 1;
          const len = sentenceEnd(p, job.idx) - (starts[job.idx] || 0);
          const pauseMs = Math.min(Math.max(len, 1), 3) * 1000;
          state.sentenceJob = null;
          player.repeatTimer = setTimeout(() => {
            if (!state.sentenceJob && state.mode === "sentence") {
              playSentence(next, state.repeat);
            }
          }, pauseMs);
        }
      } else {
        state.sentenceJob = null;
      }
    }
    return;
  }

  // 통째로: 구간 반복 (정한 횟수만큼만, 계속 반복이면 무한)
  if (state.mode === "whole" && state.range) {
    if (t >= sentenceEnd(p, state.range.end) - 0.05) {
      if (!state.rangeInfinite && state.rangeCycle >= state.rangeLoops) {
        mediaPause();
        state.rangeCycle = 1;
        return;
      }
      state.rangeCycle += 1;
      mediaSeek(starts[state.range.start] || 0);
    }
  }

  let idx = -1;
  for (let i = 0; i < starts.length; i++) {
    if (t >= starts[i]) idx = i;
    else break;
  }
  if (idx !== state.currentIdx) {
    state.currentIdx = idx;
    paintSentences();
    if (idx >= 0) scrollSentenceIntoView(idx);
  }
}

function updatePlaybackBar(t) {
  const total = durationOf(state.current) || 0;
  const slider = $("#play-slider");
  if (slider && document.activeElement !== slider) {
    slider.max = String(total || 0);
    slider.value = String(Math.min(t || 0, total || t || 0));
  }
  const cur = $("#play-current"), tot = $("#play-total");
  if (cur) cur.textContent = formatDuration(t || 0) || "0:00";
  if (tot) tot.textContent = formatDuration(total) || "0:00";
}
function updateTimeLabel(t) {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const el = $("#time-label");
  if (el) el.textContent = m + ":" + String(s).padStart(2, "0");
}

function setPlaying(on) {
  state.playing = on;
  const btn = $("#play-btn");
  btn.textContent = on ? "⏸" : "▶";
  btn.setAttribute("aria-label", on ? "일시정지" : "재생");
  updatePosition();
}

/* ---------- 컨트롤 ---------- */

function syncControls() {
  $("#range-panel").hidden = state.mode !== "sentence";
  $("#whole-panel").hidden = state.mode !== "whole";
  document.querySelectorAll("#mode-seg button").forEach((b) => {
    b.setAttribute("aria-pressed", b.dataset.mode === state.mode ? "true" : "false");
  });
  document.querySelectorAll("#version-seg button").forEach((b) => {
    b.setAttribute("aria-pressed", b.dataset.version === state.version ? "true" : "false");
  });
  document.querySelectorAll("#rate-seg button").forEach((b) => {
    b.setAttribute("aria-pressed",
      Number(b.dataset.rate) === state.rate ? "true" : "false");
  });
  renderRangePanel();
}

function switchVersion(next) {
  const p = state.current;
  if (!p || p.kind !== "audio" || next === state.version) {
    state.version = next;
    store.set("version", next);
    syncControls();
    return;
  }
  // 지금 문장과 그 문장 안에서의 위치 비율을 유지한다
  const oldStarts = startsOf(p);
  const t = mediaTime();
  let idx = 0;
  for (let i = 0; i < oldStarts.length; i++) {
    if (t >= oldStarts[i]) idx = i;
  }
  const oldLen = Math.max(sentenceEnd(p, idx) - (oldStarts[idx] || 0), 0.1);
  const ratio = Math.min(Math.max((t - (oldStarts[idx] || 0)) / oldLen, 0), 1);
  const wasPlaying = state.playing;

  state.version = next;
  store.set("version", next);
  syncControls();

  const ver = (p.versions || {})[next] || {};
  if (!ver.url) return;
  makeAudio(ver.url);
  const newStarts = startsOf(p);
  const newLen = Math.max(sentenceEnd(p, idx) - (newStarts[idx] || 0), 0.1);
  const seekTo = (newStarts[idx] || 0) + ratio * newLen;
  const apply = () => { mediaSeek(seekTo); if (wasPlaying) mediaPlay(); };
  if (player.audio.readyState >= 1) apply();
  else player.audio.addEventListener("loadedmetadata", apply, { once: true });
}

function setRate(rate) {
  state.rate = rate;
  store.set("rate", rate);
  syncControls();
  const p = state.current;
  if (!p) return;
  if (p.kind === "youtube") ytCommand((yt) => yt.setPlaybackRate(rate));
  else if (p.kind === "podcast" && player.audio) player.audio.playbackRate = rate;
}

function bindControls() {
  document.querySelectorAll("#filter-chips .chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      state.filter = chip.dataset.filter;
      store.set("filter", state.filter);
      renderLibrary();
    });
  });

  $("#back-btn").addEventListener("click", closePassage);
  $("#delete-btn").addEventListener("click", () => {
    const p = state.current;
    if (!p) return;
    if (!window.confirm("이 구절을 이 기기 목록에서 숨길까요?")) return;
    const hiddenIds = store.get("hiddenPassageIds", []);
    if (!hiddenIds.includes(p.id)) hiddenIds.push(p.id);
    store.set("hiddenPassageIds", hiddenIds);
    closePassage();
    window.alert("이 기기 목록에서 숨겼어요.");
  });

  document.querySelectorAll("#mode-seg button").forEach((b) => {
    b.addEventListener("click", () => {
      state.mode = b.dataset.mode;
      store.set("mode", state.mode);
      clearTimeout(player.repeatTimer);
      state.sentenceJob = null;
      state.rangeCycle = 1;
      syncControls();
      // 패널이 바뀌어 목록 높이가 달라질 수 있으니 현재 문장을 다시 보여준다
      requestAnimationFrame(() => scrollCurrentIntoView());
    });
  });
  document.querySelectorAll("#version-seg button").forEach((b) => {
    b.addEventListener("click", () => switchVersion(b.dataset.version));
  });
  document.querySelectorAll("#rate-seg button").forEach((b) => {
    b.addEventListener("click", () => setRate(Number(b.dataset.rate)));
  });
  const setRepeat = (n) => {
    state.repeat = Math.min(Math.max(Math.round(n) || 1, 1), 20);
    store.set("repeat", state.repeat);
    $("#repeat-count").value = String(state.repeat);
  };
  $("#repeat-count").addEventListener("change", (e) => setRepeat(Number(e.target.value)));
  $("#repeat-minus").addEventListener("click", () => setRepeat(state.repeat - 1));
  $("#repeat-plus").addEventListener("click", () => setRepeat(state.repeat + 1));

  $("#range-loops").addEventListener("change", (e) => {
    state.rangeLoops = Math.min(Math.max(Math.round(Number(e.target.value)) || 1, 1), 99);
    store.set("rangeLoops", state.rangeLoops);
    state.rangeCycle = 1;
    e.target.value = String(state.rangeLoops);
    renderRangePanel();
  });
  $("#range-infinite").addEventListener("change", (e) => {
    state.rangeInfinite = e.target.checked;
    store.set("rangeInfinite", state.rangeInfinite);
    state.rangeCycle = 1;
    renderRangePanel();
  });

  $("#range-toggle").addEventListener("click", () => {
    state.rangePanelOpen = !state.rangePanelOpen;
    store.set("rangePanelOpenA", state.rangePanelOpen);
    applyRangePanelOpen();
    // 플로팅 패널이 현재 문장을 덮으면 가려지지 않는 쪽으로 옮긴다
    if (state.rangePanelOpen) {
      requestAnimationFrame(() => scrollCurrentIntoView());
    }
  });

  $("#panel-start-btn").addEventListener("click", () => {
    const idx = panelTargetIdx();
    state.tapped = idx;
    setRangeStart(idx);
    renderSentences();
  });
  $("#panel-end-btn").addEventListener("click", () => {
    const idx = panelTargetIdx();
    state.tapped = idx;
    setRangeEnd(idx);
    renderSentences();
  });

  const clearRange = () => {
    state.range = null;
    state.rangeCycle = 1;
    renderRangePanel();
    renderSentences();
  };
  $("#range-clear").addEventListener("click", clearRange);
  $("#ab-clear").addEventListener("click", clearRange);
  $("#whole-toggle").addEventListener("click", () => {
    const panel = $("#whole-panel");
    const collapsed = panel.classList.toggle("collapsed");
    $("#whole-toggle").setAttribute("aria-expanded", String(!collapsed));
    if (!collapsed) requestAnimationFrame(() => scrollCurrentIntoView());
  });

  // 플로팅 패널: 바깥을 누르거나 Esc를 누르면 접힌다.
  // 제목 줄을 다시 누르는 토글은 패널 안쪽 클릭이라 여기서 닫히지 않는다.
  document.addEventListener("click", (e) => {
    if (state.rangePanelOpen && !e.target.closest("#range-panel")) {
      closeRangePanel();
    }
    const whole = $("#whole-panel");
    if (!whole.hidden && !whole.classList.contains("collapsed") &&
        !e.target.closest("#whole-panel")) {
      closeWholePanel();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    closeRangePanel();
    closeWholePanel();
  });
  const abIdx = () => {
    const sentences = (state.current && state.current.sentences) || [];
    const idx = state.currentIdx >= 0 ? state.currentIdx : 0;
    return Math.min(Math.max(idx, 0), Math.max(sentences.length - 1, 0));
  };
  $("#ab-start-btn").addEventListener("click", () => setRangeStart(abIdx()));
  $("#ab-end-btn").addEventListener("click", () => setRangeEnd(abIdx()));
  $("#ab-loops").addEventListener("change", (e) => {
    state.rangeLoops = Math.min(Math.max(Math.round(Number(e.target.value)) || 1, 1), 99);
    store.set("rangeLoops", state.rangeLoops);
    state.rangeCycle = 1;
    renderRangePanel();
  });
  $("#ab-infinite").addEventListener("change", (e) => {
    state.rangeInfinite = e.target.checked;
    store.set("rangeInfinite", state.rangeInfinite);
    state.rangeCycle = 1;
    renderRangePanel();
  });
  $("#play-slider").addEventListener("input", (e) => {
    mediaSeek(Number(e.target.value) || 0);
  });

  $("#play-btn").addEventListener("click", () => {
    const p = state.current;
    if (!p) return;
    if (state.playing) {
      clearTimeout(player.repeatTimer);
      state.sentenceJob = null;
      mediaPause();
      return;
    }
    state.rangeCycle = 1;
    if (state.mode === "sentence") {
      let idx = state.currentIdx >= 0 ? state.currentIdx : 0;
      if (state.range &&
          (idx < state.range.start || idx > state.range.end)) {
        idx = state.range.start;
      }
      playSentence(idx, state.repeat);
      return;
    }
    // 구간 반복 중이고 위치가 구간 밖이면 구간 처음부터
    if (state.range) {
      const starts = startsOf(p);
      const t = mediaTime();
      if (t < (starts[state.range.start] || 0) ||
          t >= sentenceEnd(p, state.range.end)) {
        mediaSeek(starts[state.range.start] || 0);
        state.currentIdx = state.range.start;
        paintSentences();
      }
    }
    scrollCurrentIntoView();
    mediaPlay();
  });

  const step = (delta) => {
    const p = state.current;
    if (!p) return;
    const starts = startsOf(p);
    const base = state.currentIdx >= 0 ? state.currentIdx : 0;
    const idx = Math.min(Math.max(base + delta, 0), starts.length - 1);
    if (starts[idx] === undefined) return;
    state.tapped = idx;
    state.rangeCycle = 1;
    renderSentences();
    if (state.mode === "sentence") playSentence(idx, state.repeat);
    else {
      state.currentIdx = idx;
      paintSentences();
      scrollSentenceIntoView(idx);
      mediaSeek(starts[idx]);
      mediaPlay();
    }
  };
  $("#prev-btn").addEventListener("click", () => step(-1));
  $("#next-btn").addEventListener("click", () => step(1));
  $("#stop-btn").addEventListener("click", () => {
    const p = state.current;
    if (!p) return;
    clearTimeout(player.repeatTimer);
    state.sentenceJob = null;
    state.rangeCycle = 1;
    mediaPause();
    const starts = startsOf(p);
    const idx = state.range ? state.range.start : 0;
    if (starts[idx] !== undefined) mediaSeek(starts[idx]);
    state.currentIdx = idx;
    paintSentences();
    scrollSentenceIntoView(idx);
    updateTimeLabel(starts[idx] || 0);
  });

  const modal = $("#help-modal");
  const openHelp = () => { modal.hidden = false; $("#help-close").focus(); };
  const closeHelp = () => { modal.hidden = true; };
  $("#help-btn").addEventListener("click", openHelp);
  $("#help-btn-2").addEventListener("click", openHelp);
  $("#help-btn-3").addEventListener("click", openHelp);

  const moreBtn = $("#more-btn");
  const moreMenu = $("#more-menu");
  const closeMore = () => {
    moreMenu.hidden = true;
    moreBtn.setAttribute("aria-expanded", "false");
  };
  moreBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const open = moreMenu.hidden;
    moreMenu.hidden = !open;
    moreBtn.setAttribute("aria-expanded", String(open));
  });
  moreMenu.addEventListener("click", closeMore);
  document.addEventListener("click", (e) => {
    if (!moreMenu.hidden && !e.target.closest(".more-wrap")) closeMore();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMore();
  });
  $("#help-close").addEventListener("click", closeHelp);
  modal.addEventListener("click", (e) => { if (e.target === modal) closeHelp(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.hidden) closeHelp();
  });
}

/* ---------- 시작 ---------- */

async function init() {
  state.filter = store.get("filter", "all");
  state.mode = store.get("mode", "whole");
  state.version = store.get("version", "slow");
  state.rate = store.get("rate", 1);
  state.repeat = Math.min(Math.max(store.get("repeat", 1), 1), 20);
  state.rangeLoops = Math.min(Math.max(store.get("rangeLoops", 5), 1), 99);
  state.rangeInfinite = !!store.get("rangeInfinite", false);
  state.rangePanelOpen = store.get("rangePanelOpenA", false) === true;
  applyRangePanelOpen();

  bindControls();
  $("#lib-status").textContent = "구절을 불러오는 중이에요.";

  try {
    state.passages = await loadPassages();
    renderLibrary();
    // 딥링크: ?passage=<구절 id> 또는 ?passage=<유튜브 영상 id>
    const wanted = new URLSearchParams(location.search).get("passage");
    if (wanted) {
      const target =
        state.passages.find((p) => p.id === wanted) ||
        state.passages.find((p) => p.youtube_id === wanted);
      if (target) openPassage(target);
    }
  } catch (e) {
    state.passages = [];
    $("#card-grid").innerHTML = "";
    $("#lib-status").textContent =
      "구절을 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요.";
  }
}

init();
