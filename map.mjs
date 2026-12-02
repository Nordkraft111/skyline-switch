import {routeName} from "./engine.mjs";

const WIDTH = 800;
const HEIGHT = 360;
const COLORS = ["#ffc267", "#a1d8ff", "#a8e9c9", "#e2bcff"];
const INBOUND = [[99, 180], [146, 180], [195, 180], [254, 180]];
const LINE_Y = [106, 254];
const GATE_Y = [70, 140, 220, 290];
const LINE_ROUTES = LINE_Y.map(y => [[254, 180], [332, 180], [381, y], [470, y]]);
const GATE_ROUTES = GATE_Y.map((y, i) => {
    const from = LINE_Y[Math.floor(i / 2)];
    return [[470, from], [519, from], [569, y], [634, y]];
});

function track(ctx, path, color, width) {
    const [start, first, second, end] = path;
    ctx.beginPath();
    ctx.moveTo(...start);
    ctx.bezierCurveTo(...first, ...second, ...end);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
}

function point(path, t) {
    const v = 1 - t;
    return [0, 1].map(i => v ** 3 * path[0][i] + 3 * v ** 2 * t * path[1][i] + 3 * v * t ** 2 * path[2][i] + t ** 3 * path[3][i]);
}

function box(ctx, x, y, width, height, fill, stroke) {
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 8);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
}

function label(ctx, text, x, y, size, fill, align = "left") {
    ctx.font = `700 ${size}px Menlo, Consolas, monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = fill;
    ctx.fillText(text, x, y);
}

function pulsePosition(packet, now) {
    if (now < packet.first) return point(INBOUND, (now - packet.start) / (packet.first - packet.start));
    if (now < packet.second) {
        return point(LINE_ROUTES[packet.group], (now - packet.first) / (packet.second - packet.first));
    }
    const choice = packet.group * 2 + packet.level;
    return point(GATE_ROUTES[choice], (now - packet.second) / (packet.end - packet.second));
}

function station(ctx, x, y, tag, engaged) {
    ctx.beginPath();
    ctx.arc(x, y, 15, 0, Math.PI * 2);
    ctx.fillStyle = engaged ? "#234743" : "#1a313c";
    ctx.fill();
    ctx.strokeStyle = engaged ? "#8be9cc" : "#5b818d";
    ctx.lineWidth = 1.6;
    ctx.stroke();
    label(ctx, tag, x, y + 1, 12, "#eaf5ed", "center");
}

export function createMap(canvas) {
    const ctx = canvas.getContext("2d");
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const backing = document.createElement("canvas");
    backing.width = WIDTH;
    backing.height = HEIGHT;
    const grid = backing.getContext("2d");

    grid.fillStyle = "#5e879331";
    for (let y = 15; y < HEIGHT; y += 18) {
        for (let x = 12; x < WIDTH; x += 18) grid.fillRect(x, y, 1.5, 1.5);
    }

    return (run, featured, mode) => {
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
        const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
        if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
        }
        ctx.setTransform(width / WIDTH, 0, 0, height / HEIGHT, 0, 0);
        ctx.clearRect(0, 0, WIDTH, HEIGHT);
        ctx.drawImage(backing, 0, 0);
        ctx.lineCap = "round";
        ctx.lineJoin = "round";

        const [group, level] = run.switches;
        const currentGate = group * 2 + level;
        for (const route of [INBOUND, ...LINE_ROUTES, ...GATE_ROUTES]) {
            track(ctx, route, "#101b23", 15);
            track(ctx, route, "#294856", 10);
        }
        for (const route of [INBOUND, LINE_ROUTES[group], GATE_ROUTES[currentGate]]) {
            track(ctx, route, "#497d79", 8);
            track(ctx, route, "#94dac5", 2.5);
        }

        station(ctx, 254, 180, "1", group === 1);
        station(ctx, 470, LINE_Y[0], "2", group === 0);
        station(ctx, 470, LINE_Y[1], "2", group === 1);
        box(ctx, 45, 159, 53, 42, "#182f3a", "#577682");
        label(ctx, "IN", 71, 181, 16, "#d8ede9", "center");
        label(ctx, "NORTH LINE", 346, 84, 13, "#9eb7bc");
        label(ctx, "SOUTH LINE", 346, 280, 13, "#9eb7bc");
        label(ctx, "DESTINATIONS", 653, 31, 12, "#a4bcc2");

        for (let i = 0; i < GATE_Y.length; i++) {
            const y = GATE_Y[i];
            const requested = featured === i;
            const selected = currentGate === i;
            const color = COLORS[i];
            box(ctx, 634, y - 22, 115, 44,
                requested ? color : selected ? "#254449" : "#152a35",
                requested || selected ? color : "#35515f");
            label(ctx, routeName(i), 656, y + 1, 23, requested ? "#101820" : color, "center");
            label(ctx, i % 2 ? "LOWER" : "UPPER", 679, y + 1, 13, requested ? "#152631" : "#c3d5d7");
        }

        if (mode === "idle") {
            ctx.fillStyle = COLORS[featured] || COLORS[0];
            ctx.beginPath();
            ctx.arc(133, 180, 7, 0, Math.PI * 2);
            ctx.fill();
            return;
        }

        for (const packet of run.packets) {
            if (packet.start > run.elapsed || packet.hit !== null) continue;
            const [x, y] = pulsePosition(packet, run.elapsed);
            ctx.fillStyle = COLORS[packet.target];
            if (!motion.matches) {
                ctx.shadowBlur = 21;
                ctx.shadowColor = COLORS[packet.target];
            }
            ctx.beginPath();
            ctx.arc(x, y, 11, 0, Math.PI * 2);
            ctx.fill();
            ctx.shadowBlur = 0;
            label(ctx, routeName(packet.target), x, y + 1, 11, "#101920", "center");
        }
    };
}
