// game-state.js — run state for Ember Maze: difficulties, the player,
// fog-of-war exploration, timer/steps bookkeeping, wisps, particles,
// star rating and guarded best-time storage.

(function attachGameState(global) {
  'use strict';

  var DIFFICULTIES = {
    apprentice: {
      id: 'apprentice', label: 'APPRENTICE',
      cols: 15, rows: 11, keyCount: 3, wispCount: 0,
      lanternRadius: 3.1, parTimeSeconds: 75, braidFraction: 0.2
    },
    cartographer: {
      id: 'cartographer', label: 'CARTOGRAPHER',
      cols: 21, rows: 15, keyCount: 3, wispCount: 2,
      lanternRadius: 2.9, parTimeSeconds: 150, braidFraction: 0.16
    },
    master: {
      id: 'master', label: 'MASTER',
      cols: 29, rows: 21, keyCount: 4, wispCount: 3,
      lanternRadius: 2.7, parTimeSeconds: 260, braidFraction: 0.13
    }
  };

  var WISP_TIME_PENALTY_SECONDS = 5;

  function formatClockTime(totalSeconds) {
    var whole = Math.max(0, Math.floor(totalSeconds));
    var minutes = Math.floor(whole / 60);
    var seconds = whole % 60;
    var mm = minutes < 10 ? '0' + minutes : String(minutes);
    var ss = seconds < 10 ? '0' + seconds : String(seconds);
    return mm + ':' + ss;
  }

  // localStorage may be unavailable (file:// in some browsers, privacy
  // modes); best times then live in memory for the session only.
  var memoryBestTimes = {};
  function readBestTimeSeconds(difficultyId) {
    try {
      var stored = global.localStorage.getItem('ember-maze-best-' + difficultyId);
      if (stored !== null) return Number(stored);
    } catch (ignored) { /* fall through to the memory copy */ }
    return memoryBestTimes[difficultyId] === undefined ? null : memoryBestTimes[difficultyId];
  }

  function recordBestTimeSeconds(difficultyId, seconds) {
    var previous = readBestTimeSeconds(difficultyId);
    if (previous !== null && previous <= seconds) return false;
    memoryBestTimes[difficultyId] = seconds;
    try {
      global.localStorage.setItem('ember-maze-best-' + difficultyId, String(seconds));
    } catch (ignored) { /* memory copy above still counts */ }
    return true;
  }

  // A fresh run: generate the maze, seat the player at the start cell,
  // light the first lantern circle and zero every counter.
  function createGameState(difficultyId, seed) {
    var difficulty = DIFFICULTIES[difficultyId] || DIFFICULTIES.cartographer;
    var maze = global.EmberMaze.mazeGenerator.generateMaze(
      difficulty.cols, difficulty.rows, seed,
      {
        keyCount: difficulty.keyCount,
        wispCount: difficulty.wispCount,
        braidFraction: difficulty.braidFraction
      }
    );
    var state = {
      difficulty: difficulty,
      seed: seed,
      maze: maze,
      mode: 'title', // title | playing | paused | won
      player: {
        cellX: maze.start.x, cellY: maze.start.y,
        pixelX: maze.start.x, pixelY: maze.start.y, // in cell units, tweened
        fromX: maze.start.x, fromY: maze.start.y,
        toX: maze.start.x, toY: maze.start.y,
        moveStartedAt: 0, moving: false, facing: 'east'
      },
      queuedPath: [],        // remaining click-to-move cells
      previewPath: [],       // dotted A* preview under the mouse / in shots
      exploredCells: {},     // "x,y" -> true, the filling-in map
      exploredCount: 0,
      exitSeen: false,
      steps: 0,
      keysCollected: 0,
      timerStartedAt: null,  // performance.now() of the first step
      penaltySeconds: 0,     // wisp touches add +5s each
      frozenElapsedSeconds: null, // shot modes pin the clock
      pausedAt: null,
      invulnerableUntil: 0,
      penaltyFlashUntil: 0,
      wisps: maze.wispSpawns.map(function toWisp(spawn, index) {
        return {
          cellX: spawn.x, cellY: spawn.y,
          pixelX: spawn.x, pixelY: spawn.y,
          fromX: spawn.x, fromY: spawn.y, toX: spawn.x, toY: spawn.y,
          moveStartedAt: 0, moving: false,
          nextDecisionAt: 900 + index * 450,
          phase: index * 1.7
        };
      }),
      particles: [],
      floatingLabels: [],
      starsEarned: 0,
      isNewBestTime: false,
      shotMode: null
    };
    revealAroundCell(state, maze.start.x, maze.start.y, difficulty.lanternRadius);
    return state;
  }

  // Fog of war: every cell inside the lantern radius joins the explored
  // map permanently (dimly lit), which is what fills the minimap.
  function revealAroundCell(state, centreX, centreY, radius) {
    var generator = global.EmberMaze.mazeGenerator;
    var reach = Math.ceil(radius);
    var newlyRevealed = 0;
    for (var y = centreY - reach; y <= centreY + reach; y += 1) {
      for (var x = centreX - reach; x <= centreX + reach; x += 1) {
        if (!generator.cellAt(state.maze, x, y)) continue;
        var dx = x - centreX;
        var dy = y - centreY;
        if (Math.sqrt(dx * dx + dy * dy) > radius) continue;
        var key = generator.cellKey(x, y);
        if (!state.exploredCells[key]) {
          state.exploredCells[key] = true;
          state.exploredCount += 1;
          newlyRevealed += 1;
        }
      }
    }
    if (state.exploredCells[generator.cellKey(state.maze.exit.x, state.maze.exit.y)]) {
      state.exitSeen = true;
    }
    return newlyRevealed;
  }

  function exploredPercent(state) {
    var total = state.maze.cols * state.maze.rows;
    return Math.round((state.exploredCount / total) * 100);
  }

  function elapsedSeconds(state, nowMs) {
    if (state.frozenElapsedSeconds !== null) return state.frozenElapsedSeconds;
    if (state.timerStartedAt === null) return state.penaltySeconds;
    var endMs = state.mode === 'paused' && state.pausedAt !== null ? state.pausedAt : nowMs;
    return (endMs - state.timerStartedAt) / 1000 + state.penaltySeconds;
  }

  // Star rating: one star for escaping, a second for beating par time or
  // collecting every key, a third for doing both with an efficient route.
  function computeStarRating(state, finalSeconds) {
    var difficulty = state.difficulty;
    var allKeys = state.keysCollected >= state.maze.keys.length;
    var beatPar = finalSeconds <= difficulty.parTimeSeconds;
    // Key detours legitimately triple the direct route, so the efficiency
    // bar is generous: it only rules out wandering the whole maze twice.
    var efficientRoute = state.steps <= Math.round(state.maze.solutionLength * 3) + 40;
    var stars = 1;
    if (beatPar || allKeys) stars = 2;
    if (beatPar && allKeys && efficientRoute) stars = 3;
    return stars;
  }

  function spawnParticleBurst(state, cellX, cellY, colour, count, nowMs) {
    for (var i = 0; i < count; i += 1) {
      var angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      var speed = 0.7 + Math.random() * 1.6;
      state.particles.push({
        x: cellX + 0.5, y: cellY + 0.5,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 0.5,
        bornAt: nowMs, lifeMs: 650 + Math.random() * 550,
        colour: colour, size: 2.5 + Math.random() * 3.5
      });
    }
  }

  function spawnFloatingLabel(state, cellX, cellY, text, colour, nowMs) {
    state.floatingLabels.push({
      x: cellX + 0.5, y: cellY, text: text, colour: colour, bornAt: nowMs
    });
  }

  // Advance particles and floating labels; called once per animation frame.
  function updateParticles(state, nowMs, deltaSeconds) {
    state.particles = state.particles.filter(function alive(particle) {
      if (nowMs - particle.bornAt > particle.lifeMs) return false;
      particle.x += particle.vx * deltaSeconds;
      particle.y += particle.vy * deltaSeconds;
      particle.vy += 1.4 * deltaSeconds; // gentle ember gravity
      return true;
    });
    state.floatingLabels = state.floatingLabels.filter(function alive(label) {
      return nowMs - label.bornAt < 1500;
    });
  }

  global.EmberMaze = global.EmberMaze || {};
  global.EmberMaze.gameState = {
    DIFFICULTIES: DIFFICULTIES,
    WISP_TIME_PENALTY_SECONDS: WISP_TIME_PENALTY_SECONDS,
    createGameState: createGameState,
    revealAroundCell: revealAroundCell,
    exploredPercent: exploredPercent,
    elapsedSeconds: elapsedSeconds,
    computeStarRating: computeStarRating,
    formatClockTime: formatClockTime,
    readBestTimeSeconds: readBestTimeSeconds,
    recordBestTimeSeconds: recordBestTimeSeconds,
    spawnParticleBurst: spawnParticleBurst,
    spawnFloatingLabel: spawnFloatingLabel,
    updateParticles: updateParticles
  };
})(window);
