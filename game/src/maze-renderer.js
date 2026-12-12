// maze-renderer.js — draws the Ember Maze scene on the main canvas.
//
// The whole maze always fits the stage (no camera scrolling), so the exit
// gate is on screen whenever it has been seen. Explored stone stays dimly
// lit, the lantern throws a warm radial glow around the player, and the
// exit, keys and wisps use high-contrast colours with text labels so the
// scene reads clearly at a glance — including in a still screenshot.

(function attachMazeRenderer(global) {
  'use strict';

  var PALETTE = {
    stageBackground: '#0b0f1c',
    floorUnexplored: '#141a30',
    floorUnexploredAlt: '#171e38',
    floorExplored: '#2c3560',
    floorExploredAlt: '#323c6c',
    wallUnexplored: 'rgba(96,110,168,0.34)',
    wallStone: '#7c8ac4',
    wallHighlight: '#c9d4ff',
    wallShadow: '#39477e',
    playerBody: '#ffb84d',
    playerHood: '#e07b2a',
    exitTeal: '#2dd4bf',
    exitDeep: '#0f766e',
    keyGold: '#ffd23e',
    wispPurple: '#c084fc',
    pathDot: '#7fe7dc',
    labelInk: '#0b0f1c'
  };

  // Geometry for one frame: cell size and origin that fit the whole maze
  // under the top banner strip. Shared with the input controller so mouse
  // clicks map back to cells with the exact same maths.
  function computeMazeLayout(canvasWidth, canvasHeight, maze) {
    var bannerHeight = 54;
    var sidePadding = 30;
    var bottomPadding = 24;
    var cellSize = Math.floor(Math.min(
      (canvasWidth - sidePadding * 2) / maze.cols,
      (canvasHeight - bannerHeight - bottomPadding) / maze.rows
    ));
    var mazePixelWidth = cellSize * maze.cols;
    var mazePixelHeight = cellSize * maze.rows;
    return {
      cellSize: cellSize,
      originX: Math.round((canvasWidth - mazePixelWidth) / 2),
      originY: bannerHeight + Math.round(
        (canvasHeight - bannerHeight - bottomPadding - mazePixelHeight) / 2
      ),
      bannerHeight: bannerHeight,
      width: canvasWidth,
      height: canvasHeight
    };
  }

  function cellCentre(layout, cellX, cellY) {
    return {
      x: layout.originX + (cellX + 0.5) * layout.cellSize,
      y: layout.originY + (cellY + 0.5) * layout.cellSize
    };
  }

  function renderMazeScene(ctx, state, layout, nowMs) {
    ctx.fillStyle = PALETTE.stageBackground;
    ctx.fillRect(0, 0, layout.width, layout.height);
    renderFloorTiles(ctx, state, layout);
    renderStoneWalls(ctx, state, layout);
    renderStartMarker(ctx, state, layout);
    renderPathPreviewDots(ctx, state, layout, nowMs);
    renderExitGate(ctx, state, layout, nowMs);
    renderEmberKeys(ctx, state, layout, nowMs);
    renderWisps(ctx, state, layout, nowMs);
    renderLanternGlow(ctx, state, layout, nowMs);
    renderPlayerLanternBearer(ctx, state, layout, nowMs);
    renderParticlesAndLabels(ctx, state, layout, nowMs);
    renderTopBanner(ctx, state, layout);
    if (nowMs < state.penaltyFlashUntil) renderPenaltyFlash(ctx, layout, nowMs, state);
  }

  function renderFloorTiles(ctx, state, layout) {
    var generator = global.EmberMaze.mazeGenerator;
    var maze = state.maze;
    var size = layout.cellSize;
    for (var y = 0; y < maze.rows; y += 1) {
      for (var x = 0; x < maze.cols; x += 1) {
        var explored = Boolean(state.exploredCells[generator.cellKey(x, y)]);
        var alternate = (x + y) % 2 === 0;
        ctx.fillStyle = explored
          ? (alternate ? PALETTE.floorExplored : PALETTE.floorExploredAlt)
          : (alternate ? PALETTE.floorUnexplored : PALETTE.floorUnexploredAlt);
        ctx.fillRect(layout.originX + x * size, layout.originY + y * size, size, size);
      }
    }
  }

  // Start cell marker so the route's origin is visible too. Drawn after
  // the walls, with the label nudged inward at the maze edges.
  function renderStartMarker(ctx, state, layout) {
    var maze = state.maze;
    var size = layout.cellSize;
    var start = cellCentre(layout, maze.start.x, maze.start.y);
    ctx.beginPath();
    ctx.arc(start.x, start.y, size * 0.3, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,184,77,0.85)';
    ctx.lineWidth = 3;
    ctx.stroke();
    var labelX = maze.start.x === 0 ? start.x + size * 0.42 : start.x;
    var labelY = maze.start.y >= maze.rows - 1
      ? start.y - size * 0.58
      : start.y + size * 0.58;
    drawPillLabel(ctx, labelX, labelY, 'START', '#ffb84d', Math.max(11, size * 0.3));
  }

  function renderStoneWalls(ctx, state, layout) {
    var generator = global.EmberMaze.mazeGenerator;
    var maze = state.maze;
    var size = layout.cellSize;
    var thickness = Math.max(5, size * 0.2);

    function wallSegment(x1, y1, x2, y2, explored) {
      ctx.strokeStyle = explored ? PALETTE.wallShadow : 'transparent';
      ctx.lineWidth = thickness + 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.strokeStyle = explored ? PALETTE.wallStone : PALETTE.wallUnexplored;
      ctx.lineWidth = thickness;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      if (explored) {
        ctx.strokeStyle = PALETTE.wallHighlight;
        ctx.lineWidth = Math.max(2, thickness * 0.32);
        ctx.beginPath();
        ctx.moveTo(x1, y1 - thickness * 0.22);
        ctx.lineTo(x2, y2 - thickness * 0.22);
        ctx.stroke();
      }
    }

    for (var y = 0; y < maze.rows; y += 1) {
      for (var x = 0; x < maze.cols; x += 1) {
        var cell = generator.cellAt(maze, x, y);
        var left = layout.originX + x * size;
        var top = layout.originY + y * size;
        var exploredHere = Boolean(state.exploredCells[generator.cellKey(x, y)]);
        var exploredNorth = y > 0 && Boolean(state.exploredCells[generator.cellKey(x, y - 1)]);
        var exploredWest = x > 0 && Boolean(state.exploredCells[generator.cellKey(x - 1, y)]);
        if (cell.walls.north) {
          wallSegment(left, top, left + size, top, exploredHere || exploredNorth);
        }
        if (cell.walls.west) {
          wallSegment(left, top, left, top + size, exploredHere || exploredWest);
        }
        if (x === maze.cols - 1 && cell.walls.east) {
          wallSegment(left + size, top, left + size, top + size, exploredHere);
        }
        if (y === maze.rows - 1 && cell.walls.south) {
          wallSegment(left, top + size, left + size, top + size, exploredHere);
        }
      }
    }
  }

  // The exit: a glowing teal gate arch, a light beacon, and a bold EXIT
  // label pill above it so the goal is unmistakable in any still frame.
  function renderExitGate(ctx, state, layout, nowMs) {
    var maze = state.maze;
    var size = layout.cellSize;
    var centre = cellCentre(layout, maze.exit.x, maze.exit.y);
    var pulse = 0.5 + 0.5 * Math.sin(nowMs / 420);

    if (state.exitSeen) {
      var beacon = ctx.createRadialGradient(centre.x, centre.y, 2, centre.x, centre.y, size * 2.6);
      beacon.addColorStop(0, 'rgba(45,212,191,' + (0.5 + pulse * 0.25) + ')');
      beacon.addColorStop(1, 'rgba(45,212,191,0)');
      ctx.fillStyle = beacon;
      ctx.beginPath();
      ctx.arc(centre.x, centre.y, size * 2.6, 0, Math.PI * 2);
      ctx.fill();
    }

    var gateWidth = size * 0.72;
    var gateHeight = size * 0.86;
    var gateLeft = centre.x - gateWidth / 2;
    var gateTop = centre.y - gateHeight / 2;
    ctx.fillStyle = state.exitSeen ? PALETTE.exitDeep : '#1d3a44';
    ctx.strokeStyle = state.exitSeen ? PALETTE.exitTeal : 'rgba(45,212,191,0.4)';
    ctx.lineWidth = Math.max(3, size * 0.09);
    ctx.beginPath();
    ctx.moveTo(gateLeft, gateTop + gateHeight);
    ctx.lineTo(gateLeft, gateTop + gateHeight * 0.34);
    ctx.quadraticCurveTo(centre.x, gateTop - gateHeight * 0.22, gateLeft + gateWidth, gateTop + gateHeight * 0.34);
    ctx.lineTo(gateLeft + gateWidth, gateTop + gateHeight);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Bright doorway slit with a chevron pointing out.
    ctx.fillStyle = state.exitSeen ? '#ccfff6' : 'rgba(204,255,246,0.35)';
    var slitWidth = gateWidth * 0.34;
    ctx.fillRect(centre.x - slitWidth / 2, gateTop + gateHeight * 0.3, slitWidth, gateHeight * 0.7);
    ctx.fillStyle = PALETTE.exitDeep;
    ctx.beginPath();
    ctx.moveTo(centre.x - size * 0.11, centre.y - size * 0.05);
    ctx.lineTo(centre.x + size * 0.13, centre.y + size * 0.1);
    ctx.lineTo(centre.x - size * 0.11, centre.y + size * 0.25);
    ctx.closePath();
    ctx.fill();

    drawPillLabel(
      ctx, centre.x,
      Math.max(layout.bannerHeight + size * 0.34, gateTop - size * 0.3),
      'EXIT',
      state.exitSeen ? PALETTE.exitTeal : 'rgba(45,212,191,0.55)',
      Math.max(14, size * 0.42)
    );
  }

  function renderEmberKeys(ctx, state, layout, nowMs) {
    var generator = global.EmberMaze.mazeGenerator;
    var size = layout.cellSize;
    state.maze.keys.forEach(function drawKey(key, index) {
      if (key.collected) return;
      var seen = Boolean(state.exploredCells[generator.cellKey(key.x, key.y)]);
      var centre = cellCentre(layout, key.x, key.y);
      var bob = Math.sin(nowMs / 380 + index * 2.1) * size * 0.05;
      var cy = centre.y + bob;
      ctx.save();
      ctx.globalAlpha = seen ? 1 : 0.3;
      var halo = ctx.createRadialGradient(centre.x, cy, 1, centre.x, cy, size * 0.62);
      halo.addColorStop(0, 'rgba(255,210,62,0.55)');
      halo.addColorStop(1, 'rgba(255,210,62,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(centre.x, cy, size * 0.62, 0, Math.PI * 2);
      ctx.fill();
      // Classic key silhouette: ring bow, shaft, two teeth.
      ctx.strokeStyle = PALETTE.keyGold;
      ctx.fillStyle = PALETTE.keyGold;
      ctx.lineWidth = Math.max(3, size * 0.11);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(centre.x - size * 0.16, cy - size * 0.1, size * 0.16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(centre.x - size * 0.05, cy + size * 0.02);
      ctx.lineTo(centre.x + size * 0.3, cy + size * 0.3);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(centre.x + size * 0.18, cy + size * 0.18);
      ctx.lineTo(centre.x + size * 0.3, cy + size * 0.08);
      ctx.moveTo(centre.x + size * 0.28, cy + size * 0.28);
      ctx.lineTo(centre.x + size * 0.4, cy + size * 0.18);
      ctx.stroke();
      ctx.restore();
      if (seen) {
        drawPillLabel(ctx, centre.x, centre.y + size * 0.56, 'KEY', PALETTE.keyGold, Math.max(10, size * 0.28));
      }
    });
  }

  function renderWisps(ctx, state, layout, nowMs) {
    var size = layout.cellSize;
    state.wisps.forEach(function drawWisp(wisp) {
      var centre = {
        x: layout.originX + (wisp.pixelX + 0.5) * size,
        y: layout.originY + (wisp.pixelY + 0.5) * size + Math.sin(nowMs / 300 + wisp.phase) * size * 0.06
      };
      var halo = ctx.createRadialGradient(centre.x, centre.y, 1, centre.x, centre.y, size * 0.85);
      halo.addColorStop(0, 'rgba(192,132,252,0.65)');
      halo.addColorStop(1, 'rgba(192,132,252,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(centre.x, centre.y, size * 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(centre.x, centre.y, size * 0.3, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.wispPurple;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#f3e8ff';
      ctx.stroke();
      // Two pale eyes give the orb a face and a readable "enemy" read.
      ctx.fillStyle = '#2a1052';
      ctx.beginPath();
      ctx.arc(centre.x - size * 0.11, centre.y - size * 0.04, size * 0.055, 0, Math.PI * 2);
      ctx.arc(centre.x + size * 0.11, centre.y - size * 0.04, size * 0.055, 0, Math.PI * 2);
      ctx.fill();
      drawPillLabel(ctx, centre.x, centre.y - size * 0.52, 'WISP +5s', PALETTE.wispPurple, Math.max(10, size * 0.27));
    });
  }

  function renderLanternGlow(ctx, state, layout, nowMs) {
    var size = layout.cellSize;
    var centre = {
      x: layout.originX + (state.player.pixelX + 0.5) * size,
      y: layout.originY + (state.player.pixelY + 0.5) * size
    };
    var flicker = 1 + Math.sin(nowMs / 130) * 0.02 + Math.sin(nowMs / 47) * 0.012;
    var radius = size * state.difficulty.lanternRadius * 1.15 * flicker;
    var glow = ctx.createRadialGradient(centre.x, centre.y, size * 0.2, centre.x, centre.y, radius);
    glow.addColorStop(0, 'rgba(255,196,86,0.42)');
    glow.addColorStop(0.55, 'rgba(255,160,60,0.16)');
    glow.addColorStop(1, 'rgba(255,140,40,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(centre.x, centre.y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  function renderPlayerLanternBearer(ctx, state, layout, nowMs) {
    var size = layout.cellSize;
    var centre = {
      x: layout.originX + (state.player.pixelX + 0.5) * size,
      y: layout.originY + (state.player.pixelY + 0.5) * size
    };
    var invulnerable = nowMs < state.invulnerableUntil;
    ctx.save();
    if (invulnerable && Math.floor(nowMs / 120) % 2 === 0) ctx.globalAlpha = 0.45;

    // Soft shadow, amber cloak body, hood, face, held lantern.
    ctx.beginPath();
    ctx.ellipse(centre.x, centre.y + size * 0.34, size * 0.3, size * 0.12, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(centre.x, centre.y, size * 0.34, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.playerBody;
    ctx.fill();
    ctx.lineWidth = Math.max(3, size * 0.08);
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(centre.x, centre.y - size * 0.1, size * 0.21, Math.PI, Math.PI * 2);
    ctx.fillStyle = PALETTE.playerHood;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(centre.x, centre.y - size * 0.02, size * 0.15, 0, Math.PI * 2);
    ctx.fillStyle = '#ffe3b3';
    ctx.fill();
    ctx.fillStyle = '#3a2410';
    ctx.beginPath();
    ctx.arc(centre.x - size * 0.06, centre.y - size * 0.03, size * 0.028, 0, Math.PI * 2);
    ctx.arc(centre.x + size * 0.06, centre.y - size * 0.03, size * 0.028, 0, Math.PI * 2);
    ctx.fill();

    var facingOffsets = {
      east: { x: 0.42, y: 0.14 }, west: { x: -0.42, y: 0.14 },
      north: { x: 0.3, y: -0.34 }, south: { x: 0.3, y: 0.36 }
    };
    var offset = facingOffsets[state.player.facing] || facingOffsets.east;
    var lanternX = centre.x + offset.x * size;
    var lanternY = centre.y + offset.y * size;
    ctx.fillStyle = '#5a3a12';
    ctx.fillRect(lanternX - size * 0.09, lanternY - size * 0.13, size * 0.18, size * 0.26);
    ctx.fillStyle = '#ffd23e';
    ctx.fillRect(lanternX - size * 0.055, lanternY - size * 0.08, size * 0.11, size * 0.16);
    ctx.restore();

    var youLabelY = state.player.pixelY < 0.6
      ? centre.y + size * 0.62
      : centre.y - size * 0.58;
    drawPillLabel(ctx, centre.x, youLabelY, 'YOU', PALETTE.playerBody, Math.max(11, size * 0.3));
  }

  function renderPathPreviewDots(ctx, state, layout, nowMs) {
    var dots = state.previewPath.length > 0 ? state.previewPath : state.queuedPath;
    if (!dots || dots.length === 0) return;
    var size = layout.cellSize;
    dots.forEach(function drawDot(cell, index) {
      var centre = cellCentre(layout, cell.x, cell.y);
      var pulse = 0.75 + 0.25 * Math.sin(nowMs / 240 - index * 0.7);
      ctx.beginPath();
      ctx.arc(centre.x, centre.y, Math.max(3, size * 0.11) * pulse, 0, Math.PI * 2);
      ctx.fillStyle = index === dots.length - 1 ? '#ffffff' : PALETTE.pathDot;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(11,15,28,0.8)';
      ctx.stroke();
    });
  }

  function renderParticlesAndLabels(ctx, state, layout, nowMs) {
    var size = layout.cellSize;
    state.particles.forEach(function drawParticle(particle) {
      var ageShare = (nowMs - particle.bornAt) / particle.lifeMs;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - ageShare);
      ctx.beginPath();
      ctx.arc(
        layout.originX + particle.x * size,
        layout.originY + particle.y * size,
        particle.size,
        0, Math.PI * 2
      );
      ctx.fillStyle = particle.colour;
      ctx.fill();
      ctx.restore();
    });
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    state.floatingLabels.forEach(function drawLabel(label) {
      var ageMs = nowMs - label.bornAt;
      var rise = (ageMs / 1500) * size * 0.9;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - ageMs / 1500);
      ctx.font = '800 ' + Math.max(15, size * 0.42) + 'px "Segoe UI", Arial, sans-serif';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(11,15,28,0.9)';
      var x = layout.originX + label.x * size;
      var y = layout.originY + label.y * size - rise;
      ctx.strokeText(label.text, x, y);
      ctx.fillStyle = label.colour;
      ctx.fillText(label.text, x, y);
      ctx.restore();
    });
  }

  // Top strip inside the stage: objective on the left, live counters on
  // the right, so a single screenshot carries every required readout.
  function renderTopBanner(ctx, state, layout) {
    var gameState = global.EmberMaze.gameState;
    var seconds = gameState.elapsedSeconds(state, performance.now());
    var leftText = 'FIND THE EXIT GATE';
    var rightText = 'TIME ' + gameState.formatClockTime(seconds) +
      '   STEPS ' + state.steps +
      '   MAP ' + gameState.exploredPercent(state) + '% EXPLORED' +
      '   KEYS ' + state.keysCollected + '/' + state.maze.keys.length;

    ctx.fillStyle = 'rgba(17,23,43,0.92)';
    ctx.fillRect(0, 0, layout.width, layout.bannerHeight);
    ctx.fillStyle = '#39477e';
    ctx.fillRect(0, layout.bannerHeight - 3, layout.width, 3);

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = '800 21px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#7fe7dc';
    ctx.fillText(leftText, 22, layout.bannerHeight / 2);
    ctx.textAlign = 'right';
    ctx.font = '800 20px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(rightText, layout.width - 22, layout.bannerHeight / 2);
  }

  function renderPenaltyFlash(ctx, layout, nowMs, state) {
    var remaining = (state.penaltyFlashUntil - nowMs) / 600;
    ctx.fillStyle = 'rgba(220,38,38,' + (0.22 * Math.max(0, remaining)) + ')';
    ctx.fillRect(0, 0, layout.width, layout.height);
  }

  // Rounded label pill with dark ink text — the workhorse that keeps
  // EXIT / KEY / WISP / YOU / START readable over any floor colour.
  function drawPillLabel(ctx, centreX, centreY, text, background, fontSize) {
    ctx.save();
    ctx.font = '800 ' + fontSize + 'px "Segoe UI", Arial, sans-serif';
    var textWidth = ctx.measureText(text).width;
    var pillWidth = textWidth + fontSize * 0.9;
    var pillHeight = fontSize * 1.45;
    var left = centreX - pillWidth / 2;
    var top = centreY - pillHeight / 2;
    ctx.beginPath();
    var radius = pillHeight / 2;
    ctx.moveTo(left + radius, top);
    ctx.arcTo(left + pillWidth, top, left + pillWidth, top + pillHeight, radius);
    ctx.arcTo(left + pillWidth, top + pillHeight, left, top + pillHeight, radius);
    ctx.arcTo(left, top + pillHeight, left, top, radius);
    ctx.arcTo(left, top, left + pillWidth, top, radius);
    ctx.closePath();
    ctx.fillStyle = background;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(11,15,28,0.85)';
    ctx.stroke();
    ctx.fillStyle = PALETTE.labelInk;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, centreX, centreY + 1);
    ctx.restore();
  }

  global.EmberMaze = global.EmberMaze || {};
  global.EmberMaze.mazeRenderer = {
    computeMazeLayout: computeMazeLayout,
    renderMazeScene: renderMazeScene,
    renderLanternGlow: renderLanternGlow,
    renderExitGate: renderExitGate,
    drawPillLabel: drawPillLabel,
    PALETTE: PALETTE
  };
})(window);
