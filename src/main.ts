import { Engine } from "./lib/engine";
import { formatTime, parseQueue, parseTracks, type Track } from "./lib/types";

const nowPlayingTitle = document.getElementById("now-playing-title")!;
const nowPlayingMeta = document.getElementById("now-playing-meta")!;
const upNextTitle = document.getElementById("up-next-title")!;
const upNextMeta = document.getElementById("up-next-meta")!;
const statusPosition = document.getElementById("status-position")!;
const statusCrossfade = document.getElementById("status-crossfade")!;
const statusState = document.getElementById("status-state")!;
const statusBpmGap = document.getElementById("status-bpm-gap")!;
const bpmGapPanel = document.getElementById("bpm-gap-panel")!;
const queueList = document.getElementById("queue-list")!;
const startOverlay = document.getElementById("start-overlay")!;
const startStatus = document.getElementById("start-status")!;
const btnStart = document.getElementById("btn-start") as HTMLButtonElement;
const testModeToggle = document.getElementById("test-mode") as HTMLInputElement;
const testModeStart = document.getElementById("test-mode-start") as HTMLInputElement;
const testLeadIn = document.getElementById("test-lead-in") as HTMLInputElement;
const testLeadInValue = document.getElementById("test-lead-in-value")!;
const btnSkipTransition = document.getElementById(
  "btn-skip-transition"
) as HTMLButtonElement;

let engine: Engine;

function showError(message: string): void {
  startOverlay.classList.remove("hidden");
  startStatus.textContent = "Something went wrong";
  const banner = document.createElement("div");
  banner.className = "error-banner";
  banner.innerHTML = message;
  startOverlay.querySelector(".start-card")!.appendChild(banner);
  btnStart.style.display = "none";
}

function trackMeta(track: Track): string {
  return `${track.bpm} BPM · ${track.key} · ${formatTime(track.duration)}`;
}

function updateSkipButton(state: string, index: number, queueLength: number): void {
  btnSkipTransition.disabled =
    state !== "playing" || index >= queueLength - 1;
}

function updateBpmGapPanel(gap: number | null, state: string): void {
  if (state === "crossfading" && gap !== null) {
    bpmGapPanel.classList.remove("hidden");
    statusBpmGap.textContent = `${gap.toFixed(1)} BPM`;
  } else {
    bpmGapPanel.classList.add("hidden");
    statusBpmGap.textContent = "—";
  }
}

function updateNowPlaying(index: number): void {
  const queue = engine.getQueue();
  const trackMap = new Map(engine.getTracks().map((t) => [t.id, t]));

  const currentEntry = queue[index];
  const current = currentEntry ? trackMap.get(currentEntry.track_id) : null;
  const nextEntry = queue[index + 1];
  const next = nextEntry ? trackMap.get(nextEntry.track_id) : null;

  nowPlayingTitle.textContent = current?.title ?? "—";
  nowPlayingMeta.textContent = current ? trackMeta(current) : "";

  upNextTitle.textContent = next?.title ?? "—";
  upNextMeta.textContent = next ? trackMeta(next) : "";

  renderQueue(index);
  updateSkipButton(engine.getStatus().state, index, queue.length);
}

function renderQueue(activeIndex: number): void {
  queueList.innerHTML = "";
  const queue = engine.getQueue();
  const trackMap = new Map(engine.getTracks().map((t) => [t.id, t]));

  queue.forEach((entry, i) => {
    const track = trackMap.get(entry.track_id);
    if (!track) return;

    const li = document.createElement("li");
    if (i === activeIndex) li.classList.add("active");

    const fadeBars = entry.crossfade_bars ?? 8;
    li.innerHTML = `
      <span class="index">${i + 1}</span>
      <span class="title">${track.title}</span>
      <span class="tags">${track.bpm} BPM · ${track.key} · ${fadeBars}-bar mix @ ${formatTime(entry.crossfade_start)}</span>
    `;
    queueList.appendChild(li);
  });
}

async function init(): Promise<void> {
  startOverlay.classList.remove("hidden");

  let tracksRaw: unknown;
  let queueRaw: unknown;

  try {
    const [tracksRes, queueRes] = await Promise.all([
      fetch("/data/tracks.json"),
      fetch("/data/queue.json"),
    ]);

    if (!tracksRes.ok) {
      showError(
        "No tracks found. Run <code>python scripts/run.py --test --serve</code> or pass a playlist URL."
      );
      return;
    }
    if (!queueRes.ok) {
      showError("No queue found. Run <code>python scripts/run.py</code> first.");
      return;
    }

    tracksRaw = await tracksRes.json();
    queueRaw = await queueRes.json();
  } catch (err) {
    showError(`Failed to load data: ${err}`);
    return;
  }

  const tracks = parseTracks(tracksRaw);
  const queue = parseQueue(queueRaw);

  engine = new Engine({
    onTrackChange: updateNowPlaying,
    onStateChange: (state) => {
      statusState.textContent = state;
      updateSkipButton(state, engine.getStatus().currentIndex, queue.length);
    },
    onTick: (status) => {
      statusPosition.textContent = formatTime(status.position);
      statusCrossfade.textContent =
        status.timeUntilCrossfade !== null
          ? formatTime(status.timeUntilCrossfade)
          : "—";
      updateBpmGapPanel(status.bpmGap, status.state);
      updateSkipButton(
        status.state,
        status.currentIndex,
        engine.getQueue().length
      );
    },
  });

  engine.load(tracks, queue);
  engine.setTestLeadIn(parseInt(testLeadIn.value, 10));

  updateNowPlaying(0);
  renderQueue(0);

  const trackCount = queue.length;
  const isSynthetic = tracks.every((t) => t.id.startsWith("test_"));
  startStatus.textContent = isSynthetic
    ? `${trackCount} synthetic test loops loaded (not real music — pipeline check only)`
    : `${trackCount} real tracks loaded from YouTube — beatmatched & ready`;
  btnStart.disabled = false;
}

function syncTestMode(checked: boolean): void {
  testModeToggle.checked = checked;
  testModeStart.checked = checked;
  engine?.setTestMode(checked);
}

btnStart.addEventListener("click", async () => {
  btnStart.disabled = true;
  startStatus.textContent = "Starting…";
  syncTestMode(testModeStart.checked);
  try {
    await engine.start();
    startOverlay.classList.add("hidden");
  } catch (err) {
    console.error(err);
    btnStart.disabled = false;
    startStatus.textContent = "Could not start playback";
    const msg = document.createElement("div");
    msg.className = "error-banner";
    msg.textContent = err instanceof Error ? err.message : String(err);
    startOverlay.querySelector(".start-card")!.appendChild(msg);
  }
});

testModeToggle.addEventListener("change", () => {
  syncTestMode(testModeToggle.checked);
});

testModeStart.addEventListener("change", () => {
  syncTestMode(testModeStart.checked);
});

testLeadIn.addEventListener("input", () => {
  const val = parseInt(testLeadIn.value, 10);
  testLeadInValue.textContent = String(val);
  engine?.setTestLeadIn(val);
});

btnSkipTransition.addEventListener("click", () => {
  engine?.skipToNextTransition().catch(console.error);
});

document.addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
    return;
  }
  if (e.code === "KeyS" && !btnSkipTransition.disabled) {
    engine?.skipToNextTransition().catch(console.error);
  }
});

init().catch((err) => {
  console.error(err);
  showError(err instanceof Error ? err.message : String(err));
});
