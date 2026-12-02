import {DURATION, STAGES, createRun, advance, flip, routeName} from "./engine.mjs";
import {createMap} from "./map.mjs";

const get = id => document.getElementById(id);
const els = Object.fromEntries([
    "station", "time", "score", "streak", "incoming-label", "destination", "next", "map", "yard-note", "last-delivery",
    "switch-one", "switch-two", "group", "level", "group-action", "level-action", "direction", "secondary", "primary", "restart", "sound",
    "course", "course-detail", "best", "announcement",
].map(id => [id, get(id)]));
const switches = [els["switch-one"], els["switch-two"]];
const altitude = ["Upper", "Lower"];
const lines = ["North", "South"];
const paintMap = createMap(els.map);
const root = document.querySelector("main");
const keyName = {KeyA: 0, KeyL: 1};

let run;
let mode = "idle";
let startedAt = 0;
let frame = 0;
let sound = false;
let audio;
let latestResult;
let bests = loadBests();

function loadBests() {
    try {
        const saved = JSON.parse(localStorage.getItem("skyline-switch-best-v1")) || {};
        return Object.fromEntries(STAGES.map(({id}) => [id, clampScore(saved[id])]));
    } catch {
        return {};
    }
}

function clampScore(value) {
    return Number.isInteger(value) && value >= 0 && value <= 20_000 ? value : 0;
}

function saveBest() {
    const previous = bests[run.stageId] || 0;
    if (run.score <= previous) return;
    bests[run.stageId] = run.score;
    try {
        localStorage.setItem("skyline-switch-best-v1", JSON.stringify(bests));
    } catch { /* local best for this page still works */
    }
}

function setText(node, text) {
    const value = String(text);
    if (node.textContent !== value) node.textContent = value;
}

function announce(text) {
    setText(els.announcement, text);
}

function tone(hit) {
    if (!sound || !audio || audio.state !== "running") return;
    const wave = audio.createOscillator();
    const gain = audio.createGain();
    const time = audio.currentTime;
    wave.type = "sine";
    wave.frequency.setValueAtTime(hit ? 550 : 161, time);
    wave.frequency.exponentialRampToValueAtTime(hit ? 822 : 102, time + .095);
    gain.gain.setValueAtTime(.0001, time);
    gain.gain.exponentialRampToValueAtTime(.095, time + .019);
    gain.gain.exponentialRampToValueAtTime(.0001, time + .14);
    wave.connect(gain);
    gain.connect(audio.destination);
    wave.start();
    wave.stop(time + .15);
}

function fixtureTitle(target) {
    return `${routeName(target)} · ${lines[Math.floor(target / 2)]} · ${altitude[target % 2]}`;
}

function describeSwitch(index, current, desired, locked, canRoute) {
    const names = index === 0 ? lines : altitude;
    const hint = index === 0 ? els["group-action"] : els["level-action"];
    const mustChange = canRoute && !locked && current !== desired;
    const state = !canRoute ? "" : locked ? "Locked for this packet" : mustChange
        ? `Switch to ${names[desired]}` : "Ready for this packet";
    const control = index === 0 ? "line" : "gate";
    switches[index].dataset.action = mustChange ? "change" : canRoute && !locked ? "ready" : "";
    const label = `Player ${index + 1}, ${control}. ${names[current]}. ${state} Shortcut ${index === 0 ? "A" : "L"}.`;
    if (switches[index].getAttribute("aria-label") !== label) switches[index].setAttribute("aria-label", label);
    setText(hint, state);
}

function render() {
    const [group, level] = run.switches;
    const remaining = run.packets.filter(p => p.hit === null);
    const openRoutes = remaining.filter(p => p.level === null);
    const focus = openRoutes[0] ?? remaining[0];
    const next = openRoutes[1];
    const featured = focus?.target ?? -1;
    const elapsed = run.elapsed;
    const event = run.packets.findLast(p => p.hit !== null);
    const end = mode === "ended";

    setText(els.time, Math.max(0, (DURATION - elapsed) / 1000).toFixed(1));
    setText(els.score, run.score);
    setText(els.streak, run.streak);
    setText(els.group, lines[group]);
    setText(els.level, altitude[level]);
    const canRoute = Boolean(focus) && (mode === "idle" || mode === "running");
    describeSwitch(0, group, Math.floor(featured / 2), focus?.group !== null, canRoute);
    describeSwitch(1, level, featured % 2, focus?.level !== null, canRoute);
    switches.forEach(button => {
        button.disabled = mode === "paused" || end;
    });

    const lead = mode === "idle" ? "First delivery" : remaining.length ? "Route to" : "Yard clear";
    setText(els["incoming-label"], lead);
    setText(els.destination, focus ? fixtureTitle(featured) : "All packets processed");
    els.destination.dataset.gate = featured;
    els.next.hidden = mode === "idle" || !next;
    setText(els.next, next ? `On deck · ${fixtureTitle(next.target)}` : "");

    let note = "Set both switches to the lit gate.";
    if (focus && mode === "running") {
        const targetLine = lines[Math.floor(featured / 2)];
        const floor = altitude[featured % 2];
        note = focus.group === null ? `${routeName(featured)} needs ${targetLine} line + ${floor} gate.`
            : focus.level === null ? `Line locked · ${lines[focus.group]}. Gate target · ${floor}.`
                : `Route locked · heading for ${routeName(focus.group * 2 + focus.level)}.`;
    } else if (!focus) {
        note = "All deliveries counted.";
    } else if (mode === "paused") {
        note = "Switchyard paused.";
    }
    setText(els["yard-note"], note);
    const verdict = els["last-delivery"];
    verdict.hidden = !event || elapsed - event.end > 950;
    if (event) {
        verdict.dataset.hit = event.hit;
        setText(verdict, event.hit ? `Delivered · ${routeName(event.target)}` : `Missed · ${routeName(event.target)}`);
    }
    paintMap(run, featured, mode);
}

function setMode(nextMode) {
    mode = nextMode;
    const copy = {
        idle: ["Yard ready", "Start run", "Switch line first, then gate. Deliver the lit letter.", "Share the keys or play solo."],
        running: ["Yard live", "Pause", "Guide each packet to its lit gate.", "A switches line. L switches gate."],
        paused: ["Paused", "Resume", "The clock is paused.", "Resume when both players are ready."],
        ended: ["Run complete", "Run again", `${run.hits} delivered · ${run.misses} missed`, `Best streak ${run.bestStreak}. Change course or replay.`],
    }[mode];
    setText(els.station, copy[0]);
    els.station.parentElement.dataset.state = mode;
    els.primary.replaceChildren(document.createTextNode(copy[1] + " "));
    const arrow = document.createElement("span");
    arrow.textContent = mode === "running" ? "Ⅱ" : "→";
    arrow.setAttribute("aria-hidden", "true");
    els.primary.append(arrow);
    setText(els.direction, copy[2]);
    setText(els.secondary, copy[3]);
    els.restart.hidden = mode !== "paused";
    els.course.disabled = mode === "running" || mode === "paused";
    setText(els.best, bests[run.stageId] ? bests[run.stageId] : "—");
    render();
}

function reset() {
    cancelAnimationFrame(frame);
    run = createRun(els.course.value);
    latestResult = null;
    setMode("idle");
}

function evaluateNow(now) {
    advance(run, now - startedAt);
    const recent = run.packets.findLast(p => p.hit !== null);
    if (recent && recent.id !== latestResult) {
        latestResult = recent.id;
        tone(recent.hit);
    }

    if (run.status === "ended") {
        saveBest();
        setMode("ended");
        announce(`Run complete. ${run.hits} delivered, ${run.misses} missed. Score ${run.score}.`);
        return false;
    }
    return true;
}

function tick(now) {
    if (mode !== "running" || !evaluateNow(now)) return;
    render();
    frame = requestAnimationFrame(tick);
}

function play() {
    if (mode === "ended") reset();
    startedAt = performance.now() - run.elapsed;
    setMode("running");
    els.primary.focus({preventScroll: true});
    announce("Run started. A switches the line. L switches the gate.");
    frame = requestAnimationFrame(tick);
}

function pause() {
    if (mode !== "running") return;
    cancelAnimationFrame(frame);
    if (!evaluateNow(performance.now())) return;
    setMode("paused");
    announce("Run paused.");
}

function toggle(which) {
    if (mode === "idle") {
        flip(run, which, 0);
    } else if (mode === "running") {
        const now = performance.now();
        if (evaluateNow(now)) flip(run, which, now - startedAt);
    }
    render();
}

for (const stage of STAGES) {
    const option = document.createElement("option");
    option.value = stage.id;
    option.textContent = stage.label;
    els.course.append(option);
}

function courseChanged() {
    setText(els["course-detail"], STAGES.find(stage => stage.id === els.course.value)?.description || "");
    reset();
}

els.course.addEventListener("change", courseChanged);
els.primary.addEventListener("click", () => mode === "running" ? pause() : play());
els.restart.addEventListener("click", () => {
    reset();
    els.primary.focus({preventScroll: true});
});
switches.forEach((button, i) => button.addEventListener("click", () => toggle(i)));
const yard = document.querySelector(".yard");
root.addEventListener("click", event => {
    if (mode === "running" && !event.target.closest("button, select, a, input")) {
        yard.focus({preventScroll: true});
    }
});

root.addEventListener("keydown", event => {
    if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.target instanceof HTMLSelectElement) return;
    if (event.code in keyName && (mode === "idle" || mode === "running")) {
        event.preventDefault();
        toggle(keyName[event.code]);
    } else if (event.code === "Escape" && mode === "running") {
        pause();
        els.primary.focus({preventScroll: true});
    }
});

els.sound.addEventListener("click", async () => {
    if (!sound) {
        try {
            audio ??= new AudioContext();
            await audio.resume();
        } catch {
            announce("Sound is unavailable in this browser.");
            return;
        }
    }
    sound = !sound;
    els.sound.setAttribute("aria-pressed", sound);
    if (sound) tone(true);
});

document.addEventListener("visibilitychange", () => {
    if (document.hidden) pause();
});
window.addEventListener("resize", render);
courseChanged();
