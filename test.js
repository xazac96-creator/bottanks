#!/usr/bin/env node
"use strict";

const engine = require("./engine.js");

const results = [];
let failed = 0;

function pass(name, detail) {
  results.push({ name: name, ok: true, detail: detail });
  console.log("PASS  " + name + (detail ? " — " + detail : ""));
}

function fail(name, detail) {
  failed++;
  results.push({ name: name, ok: false, detail: detail });
  console.log("FAIL  " + name + " — " + detail);
}

function pct(n) {
  return (n * 100).toFixed(1) + "%";
}

function num(n, d) {
  if (n == null || !isFinite(n)) return "n/a";
  return Number(n).toFixed(d == null ? 3 : d);
}

// 1. A match completes
(function () {
  const res = engine.simulateMatch("solver", "naive", { seed: 7 });
  if (!res.winner || res.leftoverHp.left < 0 || res.leftoverHp.right < 0) {
    fail("match completes", JSON.stringify(res));
    return;
  }
  const ended =
    res.winner === "left" || res.winner === "right" || res.winner === "draw";
  if (!ended) {
    fail("match completes", "bad winner " + res.winner);
    return;
  }
  pass(
    "match completes",
    "winner=" +
      res.winner +
      " shots=" +
      (res.shots.left + res.shots.right) +
      " leftover HP L/R=" +
      num(res.leftoverHp.left, 1) +
      "/" +
      num(res.leftoverHp.right, 1) +
      " seed=" +
      res.seed
  );
})();

// 2. Solver vs Random — Solver should win heavily
const vsRandom = engine.simulateSeries({
  left: "solver",
  right: "random",
  n: 25,
  seed: 42,
});
(function () {
  const wr = vsRandom.winRateLeft;
  const detail =
    "Solver " +
    vsRandom.wins.left +
    " / Random " +
    vsRandom.wins.right +
    " / draws " +
    vsRandom.wins.draw +
    "  (Solver win rate " +
    pct(wr) +
    ")" +
    "  accuracy S/R " +
    pct(vsRandom.accuracy.left) +
    "/" +
    pct(vsRandom.accuracy.right) +
    "  avg shots to first hit " +
    num(vsRandom.avgShotsToFirstHit, 2) +
    "  errors " +
    (vsRandom.errors.left + vsRandom.errors.right) +
    "  timeouts " +
    (vsRandom.timeouts.left + vsRandom.timeouts.right);
  if (wr >= 0.8 && vsRandom.wins.left > vsRandom.wins.right * 3) {
    pass("Solver vs Random", detail);
  } else {
    fail("Solver vs Random", "Solver did not win heavily. " + detail);
  }
})();

// 3. Solver vs Naive — Solver should win heavily
const vsNaive = engine.simulateSeries({
  left: "solver",
  right: "naive",
  n: 25,
  seed: 42,
});
(function () {
  const wr = vsNaive.winRateLeft;
  const detail =
    "Solver " +
    vsNaive.wins.left +
    " / Naive " +
    vsNaive.wins.right +
    " / draws " +
    vsNaive.wins.draw +
    "  (Solver win rate " +
    pct(wr) +
    ")" +
    "  accuracy S/N " +
    pct(vsNaive.accuracy.left) +
    "/" +
    pct(vsNaive.accuracy.right) +
    "  avg shots to first hit " +
    num(vsNaive.avgShotsToFirstHit, 2) +
    "  errors " +
    (vsNaive.errors.left + vsNaive.errors.right) +
    "  timeouts " +
    (vsNaive.timeouts.left + vsNaive.timeouts.right);
  if (wr >= 0.8 && vsNaive.wins.left > vsNaive.wins.right * 3) {
    pass("Solver vs Naive", detail);
  } else {
    fail("Solver vs Naive", "Solver did not win heavily. " + detail);
  }
})();

// 4. Custom bot errors are handled — match still ends, errors counted
(function () {
  const thrower = engine.compileCustom(
    'function(state){ throw new Error("boom"); }'
  );
  const res = engine.simulateMatch(thrower, "naive", { seed: 99 });
  const ended =
    res.winner === "left" || res.winner === "right" || res.winner === "draw";
  const detail =
    "winner=" +
    res.winner +
    " left errors=" +
    res.errors.left +
    " left shots=" +
    res.shots.left +
    " leftover HP L/R=" +
    num(res.leftoverHp.left, 1) +
    "/" +
    num(res.leftoverHp.right, 1);
  if (!ended) {
    fail("custom throw handled", "match did not end. " + detail);
    return;
  }
  if (res.errors.left < 1) {
    fail("custom throw handled", "no errors counted. " + detail);
    return;
  }
  // Thrower wastes every turn; naive or timeout-winner (HP or max turns) should decide
  if (res.shots.left !== 0) {
    fail("custom throw handled", "thrower should not have fired. " + detail);
    return;
  }
  pass("custom throw handled", detail);
})();

// 5. Custom bot timeout is handled
(function () {
  const slow = engine.compileCustom(
    "function(state){ const t = Date.now(); while (Date.now() - t < 80) {} return {angle:50,power:70,weapon:'shell'}; }"
  );
  const res = engine.simulateMatch(slow, "naive", {
    seed: 123,
    timeLimitMs: 15,
  });
  const detail =
    "winner=" +
    res.winner +
    " left timeouts=" +
    res.timeouts.left +
    " left errors=" +
    res.errors.left +
    " left shots=" +
    res.shots.left;
  if (res.timeouts.left < 1) {
    fail("custom timeout handled", "no timeouts counted. " + detail);
    return;
  }
  if (res.shots.left !== 0) {
    fail("custom timeout handled", "slow bot should not have fired. " + detail);
    return;
  }
  pass("custom timeout handled", detail);
})();

// 6. Compile error is treated as a runtime error on the first call (wasted turns)
(function () {
  const bad = engine.compileCustom("function (state) { return {");
  const res = engine.simulateMatch(bad, "random", { seed: 5 });
  const detail =
    "winner=" +
    res.winner +
    " left errors=" +
    res.errors.left +
    " compileError=" +
    (bad.__compileError || "none");
  if (res.errors.left < 1 || !bad.__compileError) {
    fail("custom compile error handled", detail);
    return;
  }
  pass("custom compile error handled", detail);
})();

// ---- Balance: ammo caps + first side -------------------------------------

// 7. Ammo decrements, exhausted weapon misfires in the engine (server rejects with 400 first)
(function () {
  const w = engine.createWorld({ seed: 77 });
  const off = { angle: 175, power: 100 };
  const capsOk = w.left.ammo.triple === 1 && w.left.ammo.blast === 2 && w.left.ammo.shell === null && w.right.ammo.roller === null;
  const r1 = engine.resolveShot(w, Object.assign({ weapon: "triple" }, off), { path: false });
  engine.resolveShot(w, { angle: 5, power: 100, weapon: "shell" }, { path: false });
  const r3 = engine.resolveShot(w, Object.assign({ weapon: "triple" }, off), { path: false });
  const ok =
    capsOk &&
    r1.ammoAfter.left.triple === 0 && !r1.skipped &&
    r3.skipped && /out of ammo/i.test(r3.error || "") && r3.attemptedWeapon === "triple" &&
    w.left.ammo.triple === 0 && !engine.hasAmmo(w.left.ammo, "triple") &&
    engine.availableWeapons(w.left.ammo).join(",") === "shell,blast,roller";
  if (ok) pass("ammo caps decrement and exhausted weapon misfires", "left ammo " + JSON.stringify(w.left.ammo));
  else fail("ammo caps decrement and exhausted weapon misfires", JSON.stringify({ capsOk: capsOk, r1: r1.ammoAfter, r3: r3.error }));
})();

// 8. Built-in bots only choose weapons that still have ammo
(function () {
  const bots = ["random", "naive", "bracketer", "solver", "shaky"];
  let bad = 0;
  let shots = 0;
  const used = {};
  for (let b = 0; b < bots.length; b++) {
    for (let k = 0; k < 6; k++) {
      const w = engine.createWorld({ seed: 500 + b * 31 + k, firstSide: k % 2 ? "right" : "left" });
      const fns = { left: engine.createBot(bots[b], { rng: w.rng }), right: engine.createBot(bots[(b + k) % bots.length], { rng: w.rng }) };
      let guard = 0;
      while (!w.over && guard++ < 90) {
        const side = w.side;
        const snap = engine.snapshotFor(w, side);
        const res = engine.runBot(fns[side], snap, 1000);
        if (res.cmd) {
          shots++;
          used[res.cmd.weapon] = (used[res.cmd.weapon] || 0) + 1;
          if (!engine.hasAmmo(w[side].ammo, res.cmd.weapon)) bad++;
        }
        engine.resolveShot(w, res.cmd, { error: res.error, timeout: res.timeout, path: false });
      }
    }
  }
  if (bad === 0 && shots > 0) pass("built-in bots respect ammo", shots + " bot shots, 0 empty-weapon picks, weapons " + JSON.stringify(used));
  else fail("built-in bots respect ammo", bad + " empty-weapon picks of " + shots);
})();

// 9. firstSide override + deterministic terrain/wind regardless of who opens
(function () {
  const a = engine.createWorld({ seed: 4242 });
  const b = engine.createWorld({ seed: 4242, firstSide: "right" });
  const same = a.wind === b.wind && a.terrain.every(function (v, i) { return v === b.terrain[i]; });
  const r = engine.resolveShot(b, { angle: 5, power: 100, weapon: "shell" }, { path: false });
  let threw = false;
  try { engine.setFirstSide(b, "left"); } catch (e) { threw = true; }
  const res = engine.simulateSeries({ left: "solver", right: "solver", n: 4, seed: 9, firstSide: "alternate" });
  const sides = res.matches.map(function (m) { return m.firstSide; }).join(",");
  if (a.side === "left" && a.firstSide === "left" && b.firstSide === "right" && r.side === "right" && same && threw && sides === "left,right,left,right") {
    pass("firstSide override (default left, 'right', 'alternate')", "series firstSides " + sides);
  } else fail("firstSide override (default left, 'right', 'alternate')", JSON.stringify({ a: a.side, b: b.firstSide, r: r.side, same: same, threw: threw, sides: sides }));
})();

// 10. Balance proof: a damage-greedy perfect opener can't kill in its first two
//     shots with caps (it could without them).
function greedyBot() {
  const R = engine.CONSTANTS.TANK_RADIUS;
  function dmg(events, opp) {
    let d = 0;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.oob && !ev.impact) continue;
      const dist = Math.max(0, Math.hypot(ev.x - opp.x, ev.y - opp.y) - R);
      if (dist < ev.weapon.blast) d += ev.weapon.damage * (1 - dist / ev.weapon.blast);
    }
    return d;
  }
  return function (state) {
    const side = state.own.side;
    const world = {
      width: state.field.width, height: state.field.height, terrain: state.terrain, gravity: state.gravity, wind: state.wind,
      left: side === "left" ? state.own : state.opponent, right: side === "right" ? state.own : state.opponent,
    };
    const toward = state.opponent.x >= state.own.x;
    let best = { d: -1, angle: toward ? 45 : 135, power: 70, weapon: "shell" };
    const weapons = engine.availableWeapons(state.own.ammo);
    function tryCmd(a, p, wpn) {
      const d = dmg(engine.projectilesFor(world, side, { angle: a, power: p, weapon: wpn }, false), state.opponent);
      if (d > best.d) best = { d: d, angle: a, power: p, weapon: wpn };
    }
    for (let wi = 0; wi < weapons.length; wi++) {
      const local = { d: -1 };
      const keep = best;
      best = { d: -1 };
      for (let a = toward ? 8 : 100; a <= (toward ? 80 : 172); a += 3) for (let p = 20; p <= 100; p += 3) tryCmd(a, p, weapons[wi]);
      const c = best;
      for (let a = c.angle - 3; a <= c.angle + 3; a += 0.5) for (let p = c.power - 3; p <= c.power + 3; p += 0.5) tryCmd(a, p, weapons[wi]);
      local.d = best.d;
      if (keep.d > best.d) best = keep;
    }
    best.lastDamage = best.d;
    return { angle: best.angle, power: best.power, weapon: best.weapon };
  };
}
(function () {
  const seeds = [3, 11, 19, 27, 35, 43];
  function run(ammo) {
    let kills = 0;
    let maxTwo = 0;
    for (let i = 0; i < seeds.length; i++) {
      const w = engine.createWorld({ seed: seeds[i], ammo: ammo });
      const g = greedyBot();
      let dealt = 0;
      for (let shot = 0; shot < 2 && !w.over; shot++) {
        const rec = engine.resolveShot(w, g(engine.snapshotFor(w, "left")), { path: false });
        dealt += rec.damageToOpponent;
        if (!w.over) engine.resolveShot(w, null, {}); // passive opponent skips
      }
      if (dealt > maxTwo) maxTwo = dealt;
      if (w.right.hp <= 0) kills++;
    }
    return { kills: kills, maxTwo: maxTwo };
  }
  const capped = run(undefined);
  const uncapped = run({ triple: null, blast: null });
  const theoretical = 3 * engine.WEAPONS.triple.damage * engine.AMMO_CAPS.triple +
    engine.WEAPONS.blast.damage * Math.max(0, 2 - engine.AMMO_CAPS.triple);
  const detail = "capped: kills in 2 shots " + capped.kills + "/" + seeds.length + ", best 2-shot dmg " + num(capped.maxTwo, 1) +
    " (bound " + theoretical + ")  |  uncapped: kills " + uncapped.kills + "/" + seeds.length + ", best " + num(uncapped.maxTwo, 1);
  if (capped.kills === 0 && capped.maxTwo < engine.CONSTANTS.TANK_HP && theoretical < engine.CONSTANTS.TANK_HP) pass("ammo caps stop a perfect opener's 2-shot kill", detail);
  else fail("ammo caps stop a perfect opener's 2-shot kill", detail);
})();

// 11. Classic terrain stays the default; named maps are distinct and deterministic
(function () {
  const classicA = engine.createWorld({ seed: 4242 });
  const classicB = engine.createWorld({ seed: 4242, map: "classic" });
  const sameClassic = classicA.terrain.every(function (v, i) { return v === classicB.terrain[i]; });
  const maps = engine.MAP_IDS;
  const fingerprints = {};
  let distinct = true;
  let named = true;
  for (let i = 0; i < maps.length; i++) {
    const id = maps[i];
    const a = engine.createWorld({ seed: 900 + i, map: id });
    const b = engine.createWorld({ seed: 900 + i, map: id });
    const same = a.terrain.every(function (v, k) { return v === b.terrain[k]; }) && a.wind === b.wind;
    const snap = engine.snapshotFor(a, "left");
    if (a.map !== id || a.mapName !== engine.MAPS[id].name || snap.map !== id) named = false;
    const fp = a.terrain.filter(function (_, idx) { return idx % 40 === 0; }).map(function (v) { return Math.round(v); }).join(",");
    if (fingerprints[fp]) distinct = false;
    fingerprints[fp] = id;
    if (!same) {
      fail("map presets are deterministic and distinct", id + " changed across identical seeds");
      return;
    }
  }
  const fromSeed = engine.mapFromSeed(11);
  if (sameClassic && named && distinct && maps.length === 6 && fromSeed === maps[11 % maps.length]) {
    pass("map presets are deterministic and distinct", maps.join(",") + " seed11=" + fromSeed);
  } else {
    fail("map presets are deterministic and distinct", JSON.stringify({ sameClassic: sameClassic, named: named, distinct: distinct, fromSeed: fromSeed }));
  }
})();

// 12. Wind still shifts after a resolved turn and is exposed on the snapshot
(function () {
  const w = engine.createWorld({ seed: 77, map: "dunes" });
  const before = w.wind;
  const snap = engine.snapshotFor(w, "left");
  engine.resolveShot(w, { angle: 175, power: 100, weapon: "shell" }, { path: false });
  const after = w.wind;
  const shifted = before !== after;
  if (snap.wind === before && typeof after === "number" && isFinite(after) && Math.abs(after) <= engine.CONSTANTS.WIND_MAX + 1e-9) {
    pass("wind is exposed and can shift after a turn", "before=" + before.toFixed(2) + " after=" + after.toFixed(2) + (shifted ? " shifted" : " same"));
  } else {
    fail("wind is exposed and can shift after a turn", JSON.stringify({ snap: snap.wind, before: before, after: after }));
  }
})();

// 13. Ammo-cap TTK still holds on every map preset
(function () {
  let worst = 0;
  let kills = 0;
  const maps = engine.MAP_IDS;
  for (let i = 0; i < maps.length; i++) {
    const w = engine.createWorld({ seed: 19, map: maps[i] });
    const g = greedyBot();
    let dealt = 0;
    for (let shot = 0; shot < 2 && !w.over; shot++) {
      const rec = engine.resolveShot(w, g(engine.snapshotFor(w, "left")), { path: false });
      dealt += rec.damageToOpponent;
      if (!w.over) engine.resolveShot(w, null, {});
    }
    if (dealt > worst) worst = dealt;
    if (w.right.hp <= 0) kills++;
  }
  if (kills === 0 && worst < engine.CONSTANTS.TANK_HP) {
    pass("ammo caps stop a 2-shot kill on every map", "maps=" + maps.length + " best 2-shot dmg " + num(worst, 1));
  } else {
    fail("ammo caps stop a 2-shot kill on every map", "kills=" + kills + " worst=" + worst);
  }
})();

// 14. Starting HP is 250 and KO still uses hp <= 0 against maxHp
(function () {
  const w = engine.createWorld({ seed: 21 });
  const snap = engine.snapshotFor(w, "left");
  const startOk =
    engine.CONSTANTS.TANK_HP === 250 &&
    w.left.hp === 250 && w.left.maxHp === 250 &&
    w.right.hp === 250 && w.right.maxHp === 250 &&
    snap.own.hp === 250 && snap.own.maxHp === 250 &&
    snap.opponent.maxHp === 250;
  w.left.hp = 18;
  w.right.hp = 250;
  const solver = engine.createSolver();
  let guard = 0;
  while (!w.over && guard++ < 20) {
    const side = w.side;
    const cmd = side === "right" ? solver(engine.snapshotFor(w, "right")) : { angle: 175, power: 100, weapon: "shell" };
    engine.resolveShot(w, cmd, { path: false });
  }
  const koOk = w.over && w.left.hp <= 0 && w.left.maxHp === 250 && w.winner === "right";
  if (startOk && koOk) {
    pass("tanks start at 250 HP and KO at 0", "winner=" + w.winner + " hp L/R=" + w.left.hp + "/" + w.right.hp);
  } else {
    fail("tanks start at 250 HP and KO at 0", JSON.stringify({ startOk: startOk, over: w.over, winner: w.winner, hp: { l: w.left.hp, r: w.right.hp } }));
  }
})();

// 15. Shot scatter stays in bounds, is reproducible with a seeded RNG, and
//     good aim still out-damages bad aim.
(function () {
  const spec = engine.scatterSpec();
  const rngA = engine.createRng(123);
  const rngB = engine.createRng(123);
  const samples = [];
  let bounded = true;
  for (let i = 0; i < 40; i++) {
    const a = engine.sampleScatter(rngA);
    const b = engine.sampleScatter(rngB);
    samples.push(a);
    if (a.angle !== b.angle || a.power !== b.power) bounded = false;
    if (Math.abs(a.angle) > spec.angleMax + 1e-12 || Math.abs(a.power) > spec.powerMax + 1e-12) bounded = false;
  }
  const huge = engine.normalizeScatter({ angle: 9, power: -9 });
  const clamped = Math.abs(huge.angle) <= spec.angleMax && Math.abs(huge.power) <= spec.powerMax;

  const wAim = engine.createWorld({ seed: 77, map: "classic" });
  const solver = engine.createSolver();
  const aim = solver(engine.snapshotFor(wAim, "left"));
  let good = 0, goodN = 0, bad = 0, badN = 0;
  const rng = engine.createRng(99);
  for (let i = 0; i < 16; i++) {
    const scatter = engine.sampleScatter(rng);
    const g = engine.createWorld({ seed: 77, map: "classic" });
    const rg = engine.resolveShot(g, aim, { path: false, scatter: scatter });
    goodN++;
    if (rg.damageToOpponent > 0) good++;
    if (Math.abs(rg.scatter.angle) > spec.angleMax + 1e-9 || Math.abs(rg.scatter.power) > spec.powerMax + 1e-9) bounded = false;
    if (Math.abs(rg.actualAngle - rg.aimedAngle - rg.scatter.angle) > 1e-9) bounded = false;
    const bWorld = engine.createWorld({ seed: 77, map: "classic" });
    const rb = engine.resolveShot(bWorld, { angle: aim.angle + 16, power: Math.max(15, aim.power - 22), weapon: "shell" }, { path: false, scatter: scatter });
    badN++;
    if (rb.damageToOpponent > 0) bad++;
  }
  const zero = engine.createWorld({ seed: 77 });
  const plain = engine.resolveShot(engine.createWorld({ seed: 77 }), aim, { path: false });
  const z = engine.resolveShot(zero, aim, { path: false, scatter: { angle: 0, power: 0 } });
  const zeroOk = Math.abs(plain.impactX - z.impactX) < 1e-9 && z.scatter.angle === 0 && z.actualAngle === z.aimedAngle;
  const skillOk = good / goodN >= 0.7 && good > bad;
  if (bounded && clamped && zeroOk && skillOk && spec.angleMax > 0 && spec.powerMax > 0) {
    pass("shot scatter is bounded, reproducible, and skill-sensitive", "goodHits=" + good + "/" + goodN + " badHits=" + bad + "/" + badN + " angleMax=" + spec.angleMax);
  } else {
    fail("shot scatter is bounded, reproducible, and skill-sensitive", JSON.stringify({ bounded: bounded, clamped: clamped, zeroOk: zeroOk, good: good, bad: bad, spec: spec }));
  }
})();

console.log("");
console.log("—— Series details ——");
function dump(label, s) {
  console.log(label);
  console.log(
    "  wins L/R/D: " +
      s.wins.left +
      "/" +
      s.wins.right +
      "/" +
      s.wins.draw +
      "  win rates L/R: " +
      pct(s.winRateLeft) +
      "/" +
      pct(s.winRateRight)
  );
  console.log(
    "  accuracy L/R/all: " +
      pct(s.accuracy.left) +
      "/" +
      pct(s.accuracy.right) +
      "/" +
      pct(s.accuracy.overall)
  );
  console.log(
    "  shots L/R: " +
      s.shots.left +
      "/" +
      s.shots.right +
      "  hits L/R: " +
      s.hits.left +
      "/" +
      s.hits.right
  );
  console.log(
    "  avg shots to first hit: " +
      num(s.avgShotsToFirstHit, 3) +
      "  (n=" +
      s.firstHitMatches +
      ")"
  );
  console.log(
    "  errors L/R: " +
      s.errors.left +
      "/" +
      s.errors.right +
      "  timeouts L/R: " +
      s.timeouts.left +
      "/" +
      s.timeouts.right
  );
}
dump("Solver vs Random (n=25, seed=42)", vsRandom);
dump("Solver vs Naive  (n=25, seed=42)", vsNaive);

console.log("");
console.log(
  failed === 0
    ? "All " + results.length + " tests passed."
    : failed + " of " + results.length + " tests failed."
);
process.exit(failed === 0 ? 0 : 1);
