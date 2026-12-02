import assert from 'node:assert/strict';
import test from 'node:test';
import { advance, createRun, DURATION, flip, routeName, STAGES } from './engine.mjs';

function decisionEvents(run, jitter = () => 0) {
  return run.packets.flatMap(({ target, first, second }) => [
    { index: 0, value: target >> 1, time: first + jitter() },
    { index: 1, value: target % 2, time: second + jitter() },
  ]).sort((a, b) => a.time - b.time);
}

function finishIntentional(run, jitter = () => -1) {
  for (const { index, value, time } of decisionEvents(run, jitter)) {
    if (run.switches[index] !== value) flip(run, index, time);
    else advance(run, time);
  }
  return advance(run, DURATION);
}

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
}

test('the run lasts 45 seconds and exposes four distinct routes', () => {
  assert.equal(DURATION, 45000);
  assert.deepEqual([0, 1, 2, 3].map(routeName), ['A', 'B', 'C', 'D']);
  assert.equal(STAGES.length, 3);
  assert.equal(STAGES[0].id, 'night');
  assert.equal(new Set(STAGES.map(({ id }) => id)).size, 3);
  assert.equal(createRun().stageId, 'night');
});

test('each deterministic course offers a different, accelerating and playable schedule', () => {
  const schedules = STAGES.map(({ id }) => {
    const run = createRun(id);
    const { packets } = run;
    assert.deepEqual(run, createRun(id));
    assert.ok(packets.length >= 19);
    assert.equal(new Set(packets.map(({ id }) => id)).size, packets.length);
    assert.deepEqual([...new Set(packets.map(({ target }) => target))].sort(), [0, 1, 2, 3]);

    const firstGaps = [];
    const lastGaps = [];
    for (const [index, packet] of packets.entries()) {
      const { start, first, second, end, target } = packet;
      assert.ok(0 < start && start < first && first < second && second < end && end < DURATION);
      assert.ok(first - start >= 1000);
      assert.ok(first - start >= 1500 || start >= 14000);
      assert.ok(second - first >= 500);
      assert.ok(end - second >= 450);
      assert.ok(packets.filter((other) => other.start <= start && start < other.end).length <= 2);

      const previous = packets[index - 1];
      if (!previous) continue;
      assert.notEqual(target, previous.target);
      assert.ok(first > previous.first);
      assert.ok(second > previous.second);
      assert.ok(end > previous.end);
      if ((target >> 1) !== (previous.target >> 1)) {
        assert.ok(first - Math.max(start, previous.first) >= 290);
      }
      if ((target % 2) !== (previous.target % 2)) {
        assert.ok(second - Math.max(start, previous.second) >= 290);
      }

      if (start < 14000) firstGaps.push(start - previous.start);
      if (previous.start >= 28000) lastGaps.push(start - previous.start);
    }
    assert.ok(new Set(firstGaps).size > 1);
    assert.ok(new Set(lastGaps).size > 1);
    assert.ok(Math.max(...lastGaps) < Math.min(...firstGaps));
    return packets.map(({ target, start }) => [target, start]);
  });
  assert.equal(new Set(schedules.map((schedule) => JSON.stringify(schedule))).size, STAGES.length);
});

test('junctions lock at the exact timestamp and the verdict waits until arrival', () => {
  const run = createRun();
  const packet = run.packets[0];
  advance(run, packet.first - 1);
  assert.equal(packet.group, null);

  assert.equal(flip(run, 0, packet.first), run);
  assert.equal(packet.group, 0);
  assert.equal(run.switches[0], 1);
  advance(run, packet.second - 1);
  assert.equal(packet.level, null);

  flip(run, 1, packet.second - 1);
  assert.equal(advance(run, packet.second), run);
  assert.equal(packet.level, 1);
  flip(run, 1, packet.second);
  advance(run, packet.end - 1);
  assert.equal(packet.hit, null);
  assert.equal(run.hits + run.misses, 0);

  advance(run, packet.end);
  assert.equal(packet.hit, packet.target === 1);
  assert.equal(run.hits + run.misses, 1);
  const snapshot = structuredClone(run);
  advance(run, packet.first);
  advance(run, packet.end);
  assert.deepEqual(run, snapshot);
});

test('intentional routing hits every packet, even with early presses and large frame gaps', () => {
  for (const { id } of STAGES) {
    const exact = finishIntentional(createRun(id));
    const random = seededRandom(9021);
    const early = finishIntentional(createRun(id), () => -30 - Math.floor(385 * random()));
    const count = exact.packets.length;
    const expectedScore = 100 + 125 + 150 + 175 + (count - 4) * 200;
    for (const run of [exact, early]) {
      assert.equal(run.status, 'ended');
      assert.equal(run.hits, count);
      assert.equal(run.misses, 0);
      assert.equal(run.streak, count);
      assert.equal(run.bestStreak, count);
      assert.equal(run.score, expectedScore);
    }
    assert.deepEqual(early, exact);
  }
});

test('a miss breaks the live streak while preserving the best streak and prior score', () => {
  const run = createRun();
  const [first, second, third, fourth] = run.packets;
  const scripted = { ...run, packets: [first, second, third, fourth] };
  for (const { index, value, time } of decisionEvents(scripted, () => -1)) {
    const intended = time === third.first - 1 ? 1 - value : value;
    if (run.switches[index] !== intended) flip(run, index, time);
    else advance(run, time);
  }
  advance(run, third.end);
  assert.equal(run.hits, 2);
  assert.equal(run.misses, 1);
  assert.equal(run.score, 225);
  assert.equal(run.streak, 0);
  assert.equal(run.bestStreak, 2);
  advance(run, fourth.end);
  assert.equal(run.hits, 3);
  assert.equal(run.score, 325);
  assert.equal(run.streak, 1);
  assert.equal(run.bestStreak, 2);
});

test('blind keyboard spam does substantially worse than playing the preview', () => {
  for (const { id } of STAGES) {
    const perfect = finishIntentional(createRun(id));
    const idle = advance(createRun(id), DURATION);
    assert.equal(idle.hits, idle.packets.filter(({ target }) => target === 0).length);
    assert.ok(idle.score < perfect.score / 3);

    let total = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const run = createRun(id);
      const random = seededRandom(seed);
      for (let time = 20; time < DURATION; time += 45 + Math.floor(random() * 120)) {
        flip(run, Math.floor(random() * 2), time);
      }
      advance(run, DURATION);
      assert.ok(run.score < perfect.score * 0.65);
      total += run.score;
    }
    assert.ok(total / 100 < perfect.score / 3);
  }
});

test('ended runs cannot change, and a fresh run resets switches, packets, and score', () => {
  const run = createRun();
  flip(run, 0, 10);
  flip(run, 1, 11);
  assert.deepEqual(run.switches, [1, 1]);
  flip(run, 0, 9);
  flip(run, 1, NaN);
  flip(run, 2, 12);
  assert.deepEqual(run.switches, [1, 1]);
  assert.equal(run.elapsed, 12);
  assert.equal(advance(run, DURATION - 1).status, 'running');
  flip(run, 0, DURATION);
  assert.deepEqual(run.switches, [1, 1]);
  assert.equal(run.status, 'ended');
  const snapshot = structuredClone(run);
  advance(run, DURATION + 300);
  flip(run, 1, 30);
  assert.deepEqual(run, snapshot);

  const fresh = createRun(run.stageId);
  assert.deepEqual(fresh, createRun());
  assert.deepEqual(fresh.switches, [0, 0]);
  assert.equal(fresh.elapsed, 0);
  assert.equal(fresh.score, 0);
  assert.ok(fresh.packets.every(({ group, level, hit }) => group === null && level === null && hit === null));
});
