export const DURATION = 45000;

const courses = [
  {
    id: 'night',
    label: 'Night Shift',
    description: 'A steady opening builds to a faster mix of all four routes.',
    opening: 700,
    targets: [1, 2, 0, 3, 2, 1, 3, 0, 2, 3, 1, 0],
    intervals: [[2200, 2100, 2300], [1790, 1640, 1830], [1390, 1290, 1460]],
  },
  {
    id: 'crosswind',
    label: 'Crosswind',
    description: 'Packets cross between sides in quick succession, with long holds on the same level.',
    opening: 650,
    targets: [2, 0, 2, 1, 3, 1, 3, 0, 2, 0, 3, 1],
    intervals: [[2190, 1900, 2140], [1670, 1520, 1770], [1230, 1400, 1190]],
  },
  {
    id: 'rush',
    label: 'Rush Hour',
    description: 'The tightest spacing, with routes that often change both switches.',
    opening: 600,
    targets: [3, 0, 1, 2, 1, 3, 0, 2, 1, 0, 3, 2],
    intervals: [[1840, 1740, 1920], [1460, 1530, 1370], [1120, 1210, 1180]],
  },
];

export const STAGES = Object.freeze(
  courses.map(({ id, label, description }) => Object.freeze({ id, label, description })),
);

const pace = [
  { until: 14000, preview: 1540, betweenSwitches: 620, afterSecondSwitch: 610 },
  { until: 28000, preview: 1320, betweenSwitches: 580, afterSecondSwitch: 560 },
  { until: DURATION, preview: 1080, betweenSwitches: 520, afterSecondSwitch: 500 },
];

const routes = ['A', 'B', 'C', 'D'];

export function routeName(target) {
  return routes[target];
}

export function createRun(stageId = STAGES[0].id) {
  const course = courses.find(({ id }) => id === stageId) ?? courses[0];
  const packets = [];
  let start = course.opening;

  while (start < DURATION) {
    const index = packets.length;
    const tier = pace.findIndex(({ until }) => start < until);
    const { preview, betweenSwitches, afterSecondSwitch } = pace[tier];
    const first = start + preview;
    const second = first + betweenSwitches;
    const end = second + afterSecondSwitch;
    if (end >= DURATION) break;

    packets.push({
      id: index + 1,
      target: course.targets[index % course.targets.length],
      start,
      first,
      second,
      end,
      group: null,
      level: null,
      hit: null,
    });

    const intervals = course.intervals[tier];
    start += intervals[index % intervals.length];
  }

  return {
    stageId: course.id,
    switches: [0, 0],
    packets,
    elapsed: 0,
    score: 0,
    streak: 0,
    bestStreak: 0,
    hits: 0,
    misses: 0,
    status: 'running',
  };
}

export function advance(run, elapsed) {
  if (run.status === 'ended' || !Number.isFinite(elapsed) || elapsed < run.elapsed) return run;
  run.elapsed = Math.min(elapsed, DURATION);

  for (const packet of run.packets) {
    if (packet.start > run.elapsed) break;
    if (packet.hit !== null) continue;

    // The switches hold their last positions throughout the elapsed interval.
    if (packet.group === null && packet.first <= run.elapsed) packet.group = run.switches[0];
    if (packet.level === null && packet.second <= run.elapsed) packet.level = run.switches[1];
    if (packet.end > run.elapsed) continue;

    packet.hit = packet.target === packet.group * 2 + packet.level;
    if (packet.hit) {
      run.score += 100 + 25 * Math.min(run.streak, 4);
      run.streak += 1;
      run.bestStreak = Math.max(run.bestStreak, run.streak);
      run.hits += 1;
    } else {
      run.streak = 0;
      run.misses += 1;
    }
  }

  if (run.elapsed === DURATION) run.status = 'ended';
  return run;
}

export function flip(run, index, elapsed) {
  advance(run, elapsed);
  if (run.status === 'running' && Number.isFinite(elapsed) && elapsed >= run.elapsed && (index === 0 || index === 1)) {
    run.switches[index] = 1 - run.switches[index];
  }
  return run;
}
