// minimap-renderer.js — the HUD minimap that fills in as you explore.
//
// renderExploredMap() paints every explored cell as a lit tile with its
// walls, leaves unexplored cells dark, and marks the player (amber dot),
// collected-route keys (gold dots) and the exit gate (teal square) once
// seen. It is the at-a-glance proof that the map fills in while playing.

(function attachMinimapRenderer(global) {
  'use strict';

  var COLOURS = {
    background: '#0d1226',
    unexplored: '#161d38',
    exploredFloor: '#46538c',
    exploredWall: '#c3cdf2',
    player: '#ffb84d',
    exit: '#2dd4bf',
    key: '#ffd23e',
    wisp: '#c084fc',
    border: '#39477e'
  };

  function renderExploredMap(minimapCanvas, state) {
    var ctx = minimapCanvas.getContext('2d');
    var maze = state.maze;
    var generator = global.EmberMaze.mazeGenerator;
    var width = minimapCanvas.width;
    var height = minimapCanvas.height;

    ctx.fillStyle = COLOURS.background;
    ctx.fillRect(0, 0, width, height);

    var padding = 14;
    var cellSize = Math.min(
      (width - padding * 2) / maze.cols,
      (height - padding * 2) / maze.rows
    );
    var originX = (width - cellSize * maze.cols) / 2;
    var originY = (height - cellSize * maze.rows) / 2;

    // Unexplored cells: a faint checker so the map's full extent is clear
    // even before the lantern has reached it.
    for (var y = 0; y < maze.rows; y += 1) {
      for (var x = 0; x < maze.cols; x += 1) {
        if ((x + y) % 2 === 0) {
          ctx.fillStyle = COLOURS.unexplored;
          ctx.fillRect(originX + x * cellSize, originY + y * cellSize, cellSize, cellSize);
        }
      }
    }

    // Explored cells: lit floor tiles, then their standing walls on top.
    for (var ey = 0; ey < maze.rows; ey += 1) {
      for (var ex = 0; ex < maze.cols; ex += 1) {
        if (!state.exploredCells[generator.cellKey(ex, ey)]) continue;
        ctx.fillStyle = COLOURS.exploredFloor;
        ctx.fillRect(
          originX + ex * cellSize + 0.5, originY + ey * cellSize + 0.5,
          cellSize - 1, cellSize - 1
        );
      }
    }
    ctx.strokeStyle = COLOURS.exploredWall;
    ctx.lineWidth = Math.max(2, cellSize * 0.16);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (var wy = 0; wy < maze.rows; wy += 1) {
      for (var wx = 0; wx < maze.cols; wx += 1) {
        if (!state.exploredCells[generator.cellKey(wx, wy)]) continue;
        var cell = generator.cellAt(maze, wx, wy);
        var left = originX + wx * cellSize;
        var top = originY + wy * cellSize;
        if (cell.walls.north) { ctx.moveTo(left, top); ctx.lineTo(left + cellSize, top); }
        if (cell.walls.west) { ctx.moveTo(left, top); ctx.lineTo(left, top + cellSize); }
        if (cell.walls.east && wx === maze.cols - 1) {
          ctx.moveTo(left + cellSize, top); ctx.lineTo(left + cellSize, top + cellSize);
        }
        if (cell.walls.south && wy === maze.rows - 1) {
          ctx.moveTo(left, top + cellSize); ctx.lineTo(left + cellSize, top + cellSize);
        }
      }
    }
    ctx.stroke();

    // Ember keys still waiting in explored territory.
    maze.keys.forEach(function drawKeyDot(key) {
      if (key.collected) return;
      if (!state.exploredCells[generator.cellKey(key.x, key.y)]) return;
      drawDot(ctx, originX, originY, cellSize, key.x, key.y, COLOURS.key, 0.3);
    });

    // Wisps show on the minimap only inside explored territory.
    state.wisps.forEach(function drawWispDot(wisp) {
      if (!state.exploredCells[generator.cellKey(wisp.cellX, wisp.cellY)]) return;
      drawDot(ctx, originX, originY, cellSize, wisp.cellX, wisp.cellY, COLOURS.wisp, 0.3);
    });

    // The exit gate marker appears once the lantern has seen it.
    if (state.exitSeen) {
      var exitLeft = originX + maze.exit.x * cellSize;
      var exitTop = originY + maze.exit.y * cellSize;
      ctx.fillStyle = COLOURS.exit;
      ctx.fillRect(exitLeft + 1, exitTop + 1, cellSize - 2, cellSize - 2);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(exitLeft + 1, exitTop + 1, cellSize - 2, cellSize - 2);
    }

    // Player dot with a white ring, always on top.
    var playerCentreX = originX + (state.player.pixelX + 0.5) * cellSize;
    var playerCentreY = originY + (state.player.pixelY + 0.5) * cellSize;
    ctx.beginPath();
    ctx.arc(playerCentreX, playerCentreY, Math.max(5, cellSize * 0.42), 0, Math.PI * 2);
    ctx.fillStyle = COLOURS.player;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.strokeStyle = COLOURS.border;
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, width - 3, height - 3);
  }

  function drawDot(ctx, originX, originY, cellSize, cellX, cellY, colour, radiusShare) {
    ctx.beginPath();
    ctx.arc(
      originX + (cellX + 0.5) * cellSize,
      originY + (cellY + 0.5) * cellSize,
      Math.max(3.5, cellSize * radiusShare),
      0, Math.PI * 2
    );
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.stroke();
  }

  global.EmberMaze = global.EmberMaze || {};
  global.EmberMaze.minimapRenderer = {
    renderExploredMap: renderExploredMap
  };
})(window);
