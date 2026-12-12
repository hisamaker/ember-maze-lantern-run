// main.js — Ember Maze boot, game loop, movement, HUD wiring, shot modes.
//
// Movement is grid-based with a short pixel tween between cells. Keyboard
// input and A* click-to-move share the same step pipeline, so steps, the
// timer, key pickup, wisp penalties and the win check behave identically
// however the player chooses to move. Deterministic ?shot= states render
// fixed scenes for the entry screenshots without any input.

(function bootEmberMaze(global) {
  'use strict';

  var seededRandom = global.EmberMaze.seededRandom;
  var mazeGenerator = global.EmberMaze.mazeGenerator;
  var pathfinding = global.EmberMaze.pathfinding;
  var gameStateModule = global.EmberMaze.gameState;
  var minimapRenderer = global.EmberMaze.minimapRenderer;
  var mazeRenderer = global.EmberMaze.mazeRenderer;
  var inputController = global.EmberMaze.inputController;

  var STEP_TWEEN_MS = 148;
  var WISP_TWEEN_MS = 430;

  var elements = {};
  [
    'mazeCanvas', 'minimapCanvas', 'timeValue', 'stepsValue', 'mapPercentValue',
    'mapProgressFill', 'keysRow', 'keysValue', 'compassArrow', 'exitDistanceValue',
    'difficultyValue', 'seedValue', 'bestTimeValue', 'soundButton',
    'titleOverlay', 'pauseOverlay', 'winOverlay', 'titleBestTimes',
    'pauseStatsLine', 'winStars', 'winTimeValue', 'winStepsValue',
    'winKeysValue', 'winMapValue', 'winBestLine'
  ].forEach(function cacheElement(id) {
    elements[id] = document.getElementById(id);
  });

  var audio = global.EmberMaze.audioSynth.createAudioSynth();
  var state = null;
  var currentLayout = null;
  var cachedExitDistance = null;
  var cachedExitDistanceCellKey = '';
  var lastKeysHudSignature = '';
  var exitPingPlayed = false;
  var lastFrameMs = performance.now();

  function readUrlParameter(name) {
    var match = new RegExp('[?&]' + name + '=([^&]+)').exec(global.location.search || '');
    return match ? decodeURIComponent(match[1]) : null;
  }

  // ---------- run lifecycle ----------

  function startRun(difficultyId, seed, mode) {
    state = gameStateModule.createGameState(difficultyId, seed);
    state.mode = mode;
    cachedExitDistance = null;
    cachedExitDistanceCellKey = '';
    lastKeysHudSignature = '';
    exitPingPlayed = false;
    syncOverlays();
    syncDifficultyButtons();
    updateHud(performance.now());
  }

  function restartSameMaze() {
    audio.playClickBlip();
    startRun(state.difficulty.id, state.seed, 'playing');
  }

  function dealNewMaze() {
    audio.playClickBlip();
    startRun(state.difficulty.id, seededRandom.randomFreshSeed(), 'playing');
  }

  function showTitle() {
    audio.playClickBlip();
    state.mode = 'title';
    syncOverlays();
    syncTitleBestTimes();
  }

  function togglePause() {
    if (state.mode === 'playing') {
      state.mode = 'paused';
      state.pausedAt = performance.now();
      elements.pauseStatsLine.textContent =
        'TIME ' + gameStateModule.formatClockTime(gameStateModule.elapsedSeconds(state, performance.now())) +
        ' · STEPS ' + state.steps +
        ' · MAP ' + gameStateModule.exploredPercent(state) + '% EXPLORED';
    } else if (state.mode === 'paused') {
      if (state.timerStartedAt !== null && state.pausedAt !== null) {
        state.timerStartedAt += performance.now() - state.pausedAt;
      }
      state.pausedAt = null;
      state.mode = 'playing';
    }
    syncOverlays();
  }

  function syncOverlays() {
    elements.titleOverlay.classList.toggle('visible', state.mode === 'title');
    elements.pauseOverlay.classList.toggle('visible', state.mode === 'paused');
    elements.winOverlay.classList.toggle('visible', state.mode === 'won');
  }

  function syncDifficultyButtons() {
    var buttons = document.querySelectorAll('.difficultyButton');
    buttons.forEach(function markSelected(button) {
      button.classList.toggle(
        'selected',
        button.getAttribute('data-difficulty') === state.difficulty.id
      );
    });
  }

  function syncTitleBestTimes() {
    var parts = Object.keys(gameStateModule.DIFFICULTIES).map(function bestPart(id) {
      var best = gameStateModule.readBestTimeSeconds(id);
      return gameStateModule.DIFFICULTIES[id].label + ' BEST ' +
        (best === null ? '--:--' : gameStateModule.formatClockTime(best));
    });
    elements.titleBestTimes.textContent = parts.join('   ·   ');
  }

  function finishRun(nowMs) {
    var finalSeconds = gameStateModule.elapsedSeconds(state, nowMs);
    state.frozenElapsedSeconds = finalSeconds;
    state.mode = 'won';
    state.starsEarned = gameStateModule.computeStarRating(state, finalSeconds);
    state.isNewBestTime = gameStateModule.recordBestTimeSeconds(
      state.difficulty.id, Math.round(finalSeconds)
    );
    elements.winStars.innerHTML = [1, 2, 3].map(function starSpan(position) {
      return position <= state.starsEarned ? '★' : '<span class="dimStar">★</span>';
    }).join('');
    elements.winTimeValue.textContent = gameStateModule.formatClockTime(finalSeconds);
    elements.winStepsValue.textContent = String(state.steps);
    elements.winKeysValue.textContent = state.keysCollected + '/' + state.maze.keys.length;
    elements.winMapValue.textContent = gameStateModule.exploredPercent(state) + '%';
    elements.winBestLine.textContent = state.isNewBestTime
      ? 'NEW BEST TIME FOR ' + state.difficulty.label + '!'
      : 'BEST TIME ' + gameStateModule.formatClockTime(
          gameStateModule.readBestTimeSeconds(state.difficulty.id) || finalSeconds
        ) + ' · SEED #' + state.seed;
    gameStateModule.spawnParticleBurst(state, state.maze.exit.x, state.maze.exit.y, '#2dd4bf', 46, nowMs);
    gameStateModule.spawnParticleBurst(state, state.player.cellX, state.player.cellY, '#ffd23e', 34, nowMs);
    audio.playWinArpeggio();
    syncOverlays();
  }

  // ---------- movement pipeline ----------

  function directionDelta(direction) {
    for (var i = 0; i < mazeGenerator.DIRECTIONS.length; i += 1) {
      if (mazeGenerator.DIRECTIONS[i].name === direction) return mazeGenerator.DIRECTIONS[i];
    }
    return null;
  }

  function tryStepInDirection(direction, nowMs) {
    if (state.mode !== 'playing' || state.player.moving) return false;
    var delta = directionDelta(direction);
    var cell = mazeGenerator.cellAt(state.maze, state.player.cellX, state.player.cellY);
    if (!delta || !cell || cell.walls[delta.wall]) {
      audio.playWallBump();
      return false;
    }
    beginPlayerTween(state.player.cellX + delta.dx, state.player.cellY + delta.dy, direction, nowMs);
    return true;
  }

  function beginPlayerTween(toX, toY, facing, nowMs) {
    var player = state.player;
    player.fromX = player.cellX;
    player.fromY = player.cellY;
    player.toX = toX;
    player.toY = toY;
    player.moveStartedAt = nowMs;
    player.moving = true;
    player.facing = facing;
    if (state.timerStartedAt === null && state.frozenElapsedSeconds === null) {
      state.timerStartedAt = nowMs;
    }
    audio.playStepTick();
  }

  function arriveAtPlayerCell(nowMs) {
    var player = state.player;
    player.cellX = player.toX;
    player.cellY = player.toY;
    player.pixelX = player.toX;
    player.pixelY = player.toY;
    player.moving = false;
    state.steps += 1;
    gameStateModule.revealAroundCell(
      state, player.cellX, player.cellY, state.difficulty.lanternRadius
    );
    if (state.exitSeen && !exitPingPlayed) {
      exitPingPlayed = true;
      audio.playExitBeaconPing();
    }
    collectKeyAtPlayerCell(nowMs);
    if (player.cellX === state.maze.exit.x && player.cellY === state.maze.exit.y) {
      state.queuedPath = [];
      finishRun(nowMs);
      return;
    }
    continueQueuedMovement(nowMs);
  }

  function collectKeyAtPlayerCell(nowMs) {
    state.maze.keys.forEach(function checkKey(key) {
      if (key.collected) return;
      if (key.x !== state.player.cellX || key.y !== state.player.cellY) return;
      key.collected = true;
      state.keysCollected += 1;
      gameStateModule.spawnParticleBurst(state, key.x, key.y, '#ffd23e', 26, nowMs);
      gameStateModule.spawnFloatingLabel(state, key.x, key.y, 'KEY ' + state.keysCollected + '/' + state.maze.keys.length + '!', '#ffd23e', nowMs);
      audio.playKeyChime();
    });
  }

  function continueQueuedMovement(nowMs) {
    if (state.mode !== 'playing' || state.player.moving) return;
    if (state.queuedPath.length > 0) {
      var next = state.queuedPath[0];
      var dx = next.x - state.player.cellX;
      var dy = next.y - state.player.cellY;
      if (Math.abs(dx) + Math.abs(dy) !== 1) {
        state.queuedPath = [];
        return;
      }
      state.queuedPath.shift();
      var facing = dx === 1 ? 'east' : dx === -1 ? 'west' : dy === 1 ? 'south' : 'north';
      beginPlayerTween(next.x, next.y, facing, nowMs);
      return;
    }
    var held = keyboard.currentHeldDirection();
    if (held) tryStepInDirection(held, nowMs);
  }

  function updatePlayerTween(nowMs) {
    var player = state.player;
    if (!player.moving) return;
    var share = Math.min(1, (nowMs - player.moveStartedAt) / STEP_TWEEN_MS);
    var eased = share * share * (3 - 2 * share); // smoothstep
    player.pixelX = player.fromX + (player.toX - player.fromX) * eased;
    player.pixelY = player.fromY + (player.toY - player.fromY) * eased;
    if (share >= 1) arriveAtPlayerCell(nowMs);
  }

  // ---------- wisps ----------

  function updateWisps(nowMs) {
    if (state.mode !== 'playing' || state.shotMode) return;
    state.wisps.forEach(function updateWisp(wisp) {
      if (wisp.moving) {
        var share = Math.min(1, (nowMs - wisp.moveStartedAt) / WISP_TWEEN_MS);
        var eased = share * share * (3 - 2 * share);
        wisp.pixelX = wisp.fromX + (wisp.toX - wisp.fromX) * eased;
        wisp.pixelY = wisp.fromY + (wisp.toY - wisp.fromY) * eased;
        if (share >= 1) {
          wisp.cellX = wisp.toX;
          wisp.cellY = wisp.toY;
          wisp.moving = false;
          wisp.nextDecisionAt = nowMs + 260 + Math.random() * 420;
        }
        return;
      }
      if (nowMs < wisp.nextDecisionAt) return;
      var neighbours = mazeGenerator.openNeighbours(state.maze, wisp.cellX, wisp.cellY);
      if (neighbours.length === 0) return;
      var chosen;
      if (Math.random() < 0.38) {
        // Drift toward the lantern bearer, but never perfectly.
        neighbours.sort(function byPlayerDistance(a, b) {
          return pathfinding.manhattanDistance(a, { x: state.player.cellX, y: state.player.cellY }) -
                 pathfinding.manhattanDistance(b, { x: state.player.cellX, y: state.player.cellY });
        });
        chosen = neighbours[0];
      } else {
        chosen = neighbours[Math.floor(Math.random() * neighbours.length)];
      }
      wisp.fromX = wisp.cellX;
      wisp.fromY = wisp.cellY;
      wisp.toX = chosen.x;
      wisp.toY = chosen.y;
      wisp.moveStartedAt = nowMs;
      wisp.moving = true;
    });
    checkWispTouch(nowMs);
  }

  function checkWispTouch(nowMs) {
    if (nowMs < state.invulnerableUntil) return;
    for (var i = 0; i < state.wisps.length; i += 1) {
      var wisp = state.wisps[i];
      var dx = wisp.pixelX - state.player.pixelX;
      var dy = wisp.pixelY - state.player.pixelY;
      if (Math.sqrt(dx * dx + dy * dy) > 0.45) continue;
      state.penaltySeconds += gameStateModule.WISP_TIME_PENALTY_SECONDS;
      state.penaltyFlashUntil = nowMs + 600;
      state.invulnerableUntil = nowMs + 2500;
      gameStateModule.spawnParticleBurst(state, state.player.cellX, state.player.cellY, '#c084fc', 22, nowMs);
      gameStateModule.spawnFloatingLabel(
        state, state.player.cellX, state.player.cellY,
        '+' + gameStateModule.WISP_TIME_PENALTY_SECONDS + 's WISP!', '#c084fc', nowMs
      );
      audio.playWispSting();
      // Banish the wisp to its spawn so one touch cannot chain into three.
      var spawn = state.maze.wispSpawns[i];
      wisp.cellX = spawn.x; wisp.cellY = spawn.y;
      wisp.pixelX = spawn.x; wisp.pixelY = spawn.y;
      wisp.moving = false;
      wisp.nextDecisionAt = nowMs + 1400;
      break;
    }
  }

  // ---------- HUD ----------

  function updateHud(nowMs) {
    var seconds = gameStateModule.elapsedSeconds(state, nowMs);
    elements.timeValue.textContent = gameStateModule.formatClockTime(seconds);
    elements.stepsValue.textContent = String(state.steps);
    var percent = gameStateModule.exploredPercent(state);
    elements.mapPercentValue.textContent = percent + '% EXPLORED';
    elements.mapProgressFill.style.width = percent + '%';
    elements.difficultyValue.textContent = state.difficulty.label;
    elements.seedValue.textContent = '#' + state.seed;
    var best = gameStateModule.readBestTimeSeconds(state.difficulty.id);
    elements.bestTimeValue.textContent =
      best === null ? '--:--' : gameStateModule.formatClockTime(best);

    var keysSignature = state.keysCollected + '/' + state.maze.keys.length;
    if (keysSignature !== lastKeysHudSignature) {
      lastKeysHudSignature = keysSignature;
      elements.keysValue.textContent = keysSignature;
      elements.keysRow.innerHTML = state.maze.keys.map(function keyIcon(key) {
        return '<span class="keyIcon' + (key.collected ? ' collected' : '') + '">K</span>';
      }).join('');
    }

    var playerCellKey = state.player.cellX + ',' + state.player.cellY;
    if (playerCellKey !== cachedExitDistanceCellKey) {
      cachedExitDistanceCellKey = playerCellKey;
      cachedExitDistance = pathfinding.shortestDistanceCells(
        state.maze,
        { x: state.player.cellX, y: state.player.cellY },
        state.maze.exit
      );
    }
    var bearing = pathfinding.compassBearingLabel(
      { x: state.player.cellX, y: state.player.cellY }, state.maze.exit
    );
    elements.exitDistanceValue.textContent = cachedExitDistance === 0
      ? 'AT THE EXIT'
      : 'EXIT ' + cachedExitDistance + ' CELLS ' + bearing;
    var exitDx = state.maze.exit.x - state.player.pixelX;
    var exitDy = state.maze.exit.y - state.player.pixelY;
    var angle = (exitDx === 0 && exitDy === 0) ? 0 : Math.atan2(exitDx, -exitDy);
    elements.compassArrow.style.transform =
      'rotate(' + (angle * 180 / Math.PI) + 'deg)';
  }

  // ---------- input wiring ----------

  var keyboard = inputController.attachKeyboardControls({
    onDirectionPressed: function onDirectionPressed(direction) {
      audio.ensureContext();
      if (state.mode === 'playing') {
        state.queuedPath = [];
        state.previewPath = [];
        tryStepInDirection(direction, performance.now());
      }
    },
    onPauseToggle: function onPauseToggle() { togglePause(); },
    onRestart: function onRestart() { if (state.mode !== 'title') restartSameMaze(); },
    onNewMaze: function onNewMaze() { if (state.mode !== 'title') dealNewMaze(); },
    onMuteToggle: function onMuteToggle() { toggleMute(); },
    onConfirm: function onConfirm() {
      audio.ensureContext();
      if (state.mode === 'title') startRun(state.difficulty.id, state.seed, 'playing');
      else if (state.mode === 'won') restartSameMaze();
      else if (state.mode === 'paused') togglePause();
    }
  });

  function toggleMute() {
    var muted = audio.setMuted(!audio.isMuted());
    elements.soundButton.textContent = muted ? 'SOUND OFF' : 'SOUND ON';
  }

  inputController.attachMousePathfinding(
    elements.mazeCanvas,
    function getLayout() { return currentLayout; },
    {
      onHoverCell: function onHoverCell(cellX, cellY) {
        if (state.mode !== 'playing' || cellX === null) {
          state.previewPath = [];
          return;
        }
        if (!mazeGenerator.cellAt(state.maze, cellX, cellY)) {
          state.previewPath = [];
          return;
        }
        var path = pathfinding.findPathAStar(
          state.maze,
          { x: state.player.cellX, y: state.player.cellY },
          { x: cellX, y: cellY }
        );
        state.previewPath = path || [];
      },
      onClickCell: function onClickCell(cellX, cellY) {
        audio.ensureContext();
        if (state.mode !== 'playing') return;
        if (!mazeGenerator.cellAt(state.maze, cellX, cellY)) return;
        var path = pathfinding.findPathAStar(
          state.maze,
          { x: state.player.cellX, y: state.player.cellY },
          { x: cellX, y: cellY }
        );
        if (!path || path.length === 0) return;
        state.queuedPath = path.slice();
        state.previewPath = path.slice();
        continueQueuedMovement(performance.now());
      }
    }
  );

  inputController.attachButton('pauseButton', function onPauseButton() {
    audio.ensureContext();
    if (state.mode === 'playing' || state.mode === 'paused') togglePause();
  });
  inputController.attachButton('restartButton', restartSameMaze);
  inputController.attachButton('newMazeButton', dealNewMaze);
  inputController.attachButton('soundButton', function onSoundButton() {
    audio.ensureContext();
    toggleMute();
  });
  inputController.attachButton('resumeButton', togglePause);
  inputController.attachButton('pauseRestartButton', restartSameMaze);
  inputController.attachButton('pauseTitleButton', showTitle);
  inputController.attachButton('playAgainButton', restartSameMaze);
  inputController.attachButton('winNewMazeButton', dealNewMaze);
  inputController.attachButton('winTitleButton', showTitle);

  document.querySelectorAll('.difficultyButton').forEach(function wireDifficulty(button) {
    button.addEventListener('click', function onDifficultyChosen() {
      audio.ensureContext();
      audio.playClickBlip();
      startRun(button.getAttribute('data-difficulty'), state.seed, 'playing');
    });
  });

  global.addEventListener('pointerdown', function unlockAudio() {
    audio.ensureContext();
  }, { once: true });

  // ---------- canvas sizing ----------

  function resizeCanvasToStage() {
    var stage = elements.mazeCanvas.parentElement;
    var width = Math.max(480, stage.clientWidth);
    var height = Math.max(480, stage.clientHeight);
    if (elements.mazeCanvas.width !== width) elements.mazeCanvas.width = width;
    if (elements.mazeCanvas.height !== height) elements.mazeCanvas.height = height;
  }
  global.addEventListener('resize', resizeCanvasToStage);

  // ---------- deterministic screenshot states ----------

  function revealAlongRoute(route, uptoIndex, radius) {
    for (var i = 0; i <= uptoIndex && i < route.length; i += 1) {
      gameStateModule.revealAroundCell(state, route[i].x, route[i].y, radius);
    }
  }

  function placePlayerAtCell(cell) {
    var player = state.player;
    player.cellX = cell.x; player.cellY = cell.y;
    player.pixelX = cell.x; player.pixelY = cell.y;
    player.fromX = cell.x; player.fromY = cell.y;
    player.toX = cell.x; player.toY = cell.y;
    player.moving = false;
    player.facing = 'east';
    gameStateModule.revealAroundCell(state, cell.x, cell.y, state.difficulty.lanternRadius);
  }

  function placeWispAtCell(index, cell) {
    var wisp = state.wisps[index];
    if (!wisp || !cell) return;
    wisp.cellX = cell.x; wisp.cellY = cell.y;
    wisp.pixelX = cell.x; wisp.pixelY = cell.y;
    wisp.fromX = cell.x; wisp.fromY = cell.y;
    wisp.toX = cell.x; wisp.toY = cell.y;
    wisp.moving = false;
  }

  function markKeysCollected(count) {
    state.maze.keys.forEach(function mark(key, index) {
      key.collected = index < count;
    });
    state.keysCollected = Math.min(count, state.maze.keys.length);
    lastKeysHudSignature = '';
  }

  function solutionRoute() {
    var path = pathfinding.findPathAStar(state.maze, state.maze.start, state.maze.exit);
    return [{ x: state.maze.start.x, y: state.maze.start.y }].concat(path || []);
  }

  function setupShotMode(shotName) {
    state.shotMode = shotName;
    var route = solutionRoute();
    var nowMs = performance.now();

    if (shotName === 'title') {
      var titleIndex = Math.floor(route.length * 0.35);
      revealAlongRoute(route, titleIndex, 2.4);
      placePlayerAtCell(route[Math.floor(route.length * 0.2)]);
      state.frozenElapsedSeconds = 0;
      state.steps = 0;
      state.mode = 'title';
      syncTitleBestTimes();
    } else if (shotName === 'cover') {
      var coverIndex = Math.floor(route.length * 0.55);
      revealAlongRoute(route, coverIndex, 3.3);
      // The two collected keys were visited on the way, so their routes
      // are explored too.
      state.maze.keys.slice(0, 2).forEach(function revealCollectedKeyRoute(key) {
        var keyPath = pathfinding.findPathAStar(state.maze, state.maze.start, key) || [];
        revealAlongRoute([{ x: state.maze.start.x, y: state.maze.start.y }].concat(keyPath),
          keyPath.length, 2.7);
      });
      placePlayerAtCell(route[coverIndex]);
      gameStateModule.revealAroundCell(state, state.maze.exit.x, state.maze.exit.y, 2.3);
      state.exitSeen = true;
      markKeysCollected(2);
      var lastKey = state.maze.keys[state.maze.keys.length - 1];
      gameStateModule.revealAroundCell(state, lastKey.x, lastKey.y, 1.7);
      state.steps = 148;
      state.frozenElapsedSeconds = 83;
      state.previewPath = route.slice(coverIndex + 1, coverIndex + 18);
      placeWispAtCell(0, route[Math.max(0, coverIndex - 7)]);
      placeWispAtCell(1, route[Math.min(route.length - 2, coverIndex + 11)]);
      state.mode = 'playing';
    } else if (shotName === 'explore') {
      var exploreIndex = Math.floor(route.length * 0.82);
      revealAlongRoute(route, exploreIndex, 3.5);
      state.maze.keys.forEach(function revealKeyRoute(key) {
        var keyPath = pathfinding.findPathAStar(state.maze, state.maze.start, key) || [];
        revealAlongRoute([{ x: state.maze.start.x, y: state.maze.start.y }].concat(keyPath),
          keyPath.length, 2.9);
      });
      placePlayerAtCell(route[exploreIndex]);
      gameStateModule.revealAroundCell(state, state.maze.exit.x, state.maze.exit.y, 2.4);
      state.exitSeen = true;
      markKeysCollected(state.maze.keys.length);
      state.steps = 386;
      state.frozenElapsedSeconds = 214;
      state.previewPath = route.slice(exploreIndex + 1, exploreIndex + 14);
      placeWispAtCell(0, route[Math.max(0, exploreIndex - 9)]);
      placeWispAtCell(1, route[Math.min(route.length - 2, exploreIndex + 8)]);
      placeWispAtCell(2, route[Math.floor(route.length * 0.4)]);
      state.mode = 'playing';
    } else if (shotName === 'win') {
      revealAlongRoute(route, route.length - 1, 3.8);
      state.maze.keys.forEach(function revealWinKeyRoute(key) {
        var keyPath = pathfinding.findPathAStar(state.maze, state.maze.start, key) || [];
        revealAlongRoute([{ x: state.maze.start.x, y: state.maze.start.y }].concat(keyPath),
          keyPath.length, 3.1);
      });
      placePlayerAtCell(state.maze.exit);
      state.exitSeen = true;
      markKeysCollected(state.maze.keys.length);
      state.steps = 112;
      state.frozenElapsedSeconds = 96;
      state.mode = 'playing';
      finishRun(nowMs);
      state.frozenElapsedSeconds = 96;
    }
    syncOverlays();
    updateHud(nowMs);
  }

  // ---------- main loop ----------

  function animationFrame(nowMs) {
    var deltaSeconds = Math.min(0.05, (nowMs - lastFrameMs) / 1000);
    lastFrameMs = nowMs;
    resizeCanvasToStage();
    currentLayout = mazeRenderer.computeMazeLayout(
      elements.mazeCanvas.width, elements.mazeCanvas.height, state.maze
    );
    if (!state.shotMode) {
      if (state.mode === 'playing') {
        updatePlayerTween(nowMs);
        updateWisps(nowMs);
        if (!state.player.moving && state.queuedPath.length === 0) {
          continueQueuedMovement(nowMs);
        }
      }
      gameStateModule.updateParticles(state, nowMs, deltaSeconds);
    } else {
      // Keep shot-mode particles at a fixed, photogenic age.
      state.particles.forEach(function refreshParticle(particle) {
        particle.bornAt = nowMs - 260;
      });
    }
    var ctx = elements.mazeCanvas.getContext('2d');
    mazeRenderer.renderMazeScene(ctx, state, currentLayout, nowMs);
    minimapRenderer.renderExploredMap(elements.minimapCanvas, state);
    updateHud(nowMs);
    global.requestAnimationFrame(animationFrame);
  }

  // ---------- boot ----------

  var shotName = readUrlParameter('shot');
  var urlSeed = seededRandom.readSeedFromUrl(global.location.search);
  var bootSeed = urlSeed !== null ? urlSeed : (shotName ? 7 : seededRandom.randomFreshSeed());
  var bootDifficulty = shotName === 'explore' ? 'master' : 'cartographer';
  var requestedDifficulty = readUrlParameter('difficulty');
  if (requestedDifficulty && gameStateModule.DIFFICULTIES[requestedDifficulty]) {
    bootDifficulty = requestedDifficulty;
  }
  resizeCanvasToStage();
  startRun(bootDifficulty, bootSeed, shotName ? 'playing' : 'title');
  if (shotName) setupShotMode(shotName);
  else syncTitleBestTimes();
  global.requestAnimationFrame(animationFrame);

  // Small handle for automated checks; not used by the game itself.
  global.EmberMaze.debugHandle = {
    getState: function getState() { return state; },
    startRun: startRun,
    setupShotMode: setupShotMode
  };
})(window);
