// seeded-random.js — deterministic pseudo-random numbers for Ember Maze.
//
// Every maze, key placement and wisp spawn is derived from one integer seed,
// so a seed shown on the HUD always rebuilds the exact same labyrinth.
// The generator is a mulberry32-style 32-bit hash mixer: tiny, fast, and
// identical in every browser, which the screenshot shot modes rely on.

(function attachSeededRandom(global) {
  'use strict';

  // Normalise any user supplied seed (URL parameter, typed number, float)
  // into a non-zero unsigned 32-bit integer.
  function normaliseSeed(rawSeed) {
    var value = Math.floor(Math.abs(Number(rawSeed) || 0)) % 4294967296;
    if (value === 0) value = 2654435769; // golden-ratio constant, never zero
    return value >>> 0;
  }

  // Create a seeded random stream. nextFloat() returns [0, 1),
  // nextInt(n) returns an integer in [0, n), pick() chooses an array item.
  function createSeededRandom(seed) {
    var state = normaliseSeed(seed);
    var draws = 0;

    function nextUint32() {
      draws += 1;
      state = (state + 0x6d2b79f5) >>> 0;
      var mixed = state;
      mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
      return (mixed ^ (mixed >>> 14)) >>> 0;
    }

    function nextFloat() {
      return nextUint32() / 4294967296;
    }

    function nextInt(exclusiveMax) {
      if (exclusiveMax <= 0) return 0;
      return Math.floor(nextFloat() * exclusiveMax);
    }

    function nextRange(minInclusive, maxInclusive) {
      return minInclusive + nextInt(maxInclusive - minInclusive + 1);
    }

    function pick(items) {
      return items[nextInt(items.length)];
    }

    function shuffleInPlace(items) {
      for (var i = items.length - 1; i > 0; i -= 1) {
        var j = nextInt(i + 1);
        var held = items[i];
        items[i] = items[j];
        items[j] = held;
      }
      return items;
    }

    function chance(probability) {
      return nextFloat() < probability;
    }

    return {
      seed: normaliseSeed(seed),
      nextUint32: nextUint32,
      nextFloat: nextFloat,
      nextInt: nextInt,
      nextRange: nextRange,
      pick: pick,
      shuffleInPlace: shuffleInPlace,
      chance: chance,
      drawCount: function drawCount() { return draws; }
    };
  }

  // Derive an independent sub-stream seed (keys, wisps, decoration) from the
  // maze seed so changing one system never reshuffles the others.
  function deriveSubSeed(seed, salt) {
    var mixed = normaliseSeed(seed) ^ normaliseSeed(salt * 2246822519);
    mixed = Math.imul(mixed ^ (mixed >>> 13), 3266489917);
    return normaliseSeed(mixed ^ (mixed >>> 16));
  }

  // Read ?seed=1234 from the page URL. Returns null when absent or invalid,
  // so the caller can fall back to a fresh random seed for normal play.
  function readSeedFromUrl(searchText) {
    var match = /[?&]seed=(-?\d+)/.exec(searchText || '');
    if (!match) return null;
    return normaliseSeed(parseInt(match[1], 10));
  }

  // A fresh seed for NEW MAZE when the player did not pin one in the URL.
  function randomFreshSeed() {
    return normaliseSeed(Math.floor(Math.random() * 900000) + 1000);
  }

  global.EmberMaze = global.EmberMaze || {};
  global.EmberMaze.seededRandom = {
    createSeededRandom: createSeededRandom,
    deriveSubSeed: deriveSubSeed,
    normaliseSeed: normaliseSeed,
    readSeedFromUrl: readSeedFromUrl,
    randomFreshSeed: randomFreshSeed
  };
})(window);
