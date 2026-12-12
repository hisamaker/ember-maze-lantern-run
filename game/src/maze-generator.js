// maze-generator.js — procedural stone labyrinth for Ember Maze.
//
// generateMaze() carves a perfect maze with an iterative recursive
// backtracker, then braidMazeLoops() knocks out a share of the remaining
// interior walls so the labyrinth has loops and alternate routes instead
// of one forced corridor. Cells store four wall flags (north/east/south/
// west); neighbours always agree on their shared wall.

(function attachMazeGenerator(global) {
  'use strict';

  var DIRECTIONS = [
    { name: 'north', dx: 0, dy: -1, wall: 'north', opposite: 'south' },
    { name: 'east', dx: 1, dy: 0, wall: 'east', opposite: 'west' },
    { name: 'south', dx: 0, dy: 1, wall: 'south', opposite: 'north' },
    { name: 'west', dx: -1, dy: 0, wall: 'west', opposite: 'east' }
  ];

  function cellKey(x, y) {
    return x + ',' + y;
  }

  function createBlankCells(cols, rows) {
    var cells = [];
    for (var y = 0; y < rows; y += 1) {
      for (var x = 0; x < cols; x += 1) {
        cells.push({
          x: x, y: y,
          walls: { north: true, east: true, south: true, west: true },
          visitedByCarver: false
        });
      }
    }
    return cells;
  }

  function cellAt(maze, x, y) {
    if (x < 0 || y < 0 || x >= maze.cols || y >= maze.rows) return null;
    return maze.cells[y * maze.cols + x];
  }

  // Open neighbours of a cell: the cells reachable without crossing a wall.
  function openNeighbours(maze, x, y) {
    var cell = cellAt(maze, x, y);
    var result = [];
    if (!cell) return result;
    for (var i = 0; i < DIRECTIONS.length; i += 1) {
      var dir = DIRECTIONS[i];
      if (cell.walls[dir.wall]) continue;
      var next = cellAt(maze, x + dir.dx, y + dir.dy);
      if (next) result.push({ x: next.x, y: next.y, direction: dir.name });
    }
    return result;
  }

  function knockDownWall(maze, x, y, direction) {
    var cell = cellAt(maze, x, y);
    var neighbour = cellAt(maze, x + direction.dx, y + direction.dy);
    if (!cell || !neighbour) return false;
    cell.walls[direction.wall] = false;
    neighbour.walls[direction.opposite] = false;
    return true;
  }

  // Iterative recursive backtracker: depth-first carving with an explicit
  // stack, so even the 29x21 MASTER maze never risks call-stack depth.
  function carvePerfectMaze(maze, random) {
    var stack = [{ x: 0, y: maze.rows - 1 }];
    cellAt(maze, 0, maze.rows - 1).visitedByCarver = true;
    var visitedCount = 1;
    var totalCells = maze.cols * maze.rows;

    while (stack.length > 0 && visitedCount < totalCells) {
      var current = stack[stack.length - 1];
      var unvisited = [];
      for (var i = 0; i < DIRECTIONS.length; i += 1) {
        var dir = DIRECTIONS[i];
        var next = cellAt(maze, current.x + dir.dx, current.y + dir.dy);
        if (next && !next.visitedByCarver) unvisited.push({ dir: dir, cell: next });
      }
      if (unvisited.length === 0) {
        stack.pop();
        continue;
      }
      var chosen = random.pick(unvisited);
      knockDownWall(maze, current.x, current.y, chosen.dir);
      chosen.cell.visitedByCarver = true;
      visitedCount += 1;
      stack.push({ x: chosen.cell.x, y: chosen.cell.y });
    }
  }

  // Braiding: remove a fraction of interior walls that still stand between
  // two cells. Loops make click-to-move pathfinding and wisp dodging far
  // more interesting than a tree-shaped perfect maze.
  function braidMazeLoops(maze, random, braidFraction) {
    var standingWalls = [];
    for (var y = 0; y < maze.rows; y += 1) {
      for (var x = 0; x < maze.cols; x += 1) {
        var cell = cellAt(maze, x, y);
        if (cell.walls.east && x + 1 < maze.cols) {
          standingWalls.push({ x: x, y: y, dir: DIRECTIONS[1] });
        }
        if (cell.walls.south && y + 1 < maze.rows) {
          standingWalls.push({ x: x, y: y, dir: DIRECTIONS[2] });
        }
      }
    }
    random.shuffleInPlace(standingWalls);
    var removeCount = Math.floor(standingWalls.length * braidFraction);
    for (var i = 0; i < removeCount; i += 1) {
      knockDownWall(maze, standingWalls[i].x, standingWalls[i].y, standingWalls[i].dir);
    }
    return removeCount;
  }

  // Breadth-first distances from one cell across open passages. Used for
  // key placement (far, spread-out cells) and the exit compass readout.
  function computeDistancesFrom(maze, startX, startY) {
    var distances = {};
    var queue = [{ x: startX, y: startY }];
    distances[cellKey(startX, startY)] = 0;
    for (var head = 0; head < queue.length; head += 1) {
      var current = queue[head];
      var base = distances[cellKey(current.x, current.y)];
      var neighbours = openNeighbours(maze, current.x, current.y);
      for (var i = 0; i < neighbours.length; i += 1) {
        var key = cellKey(neighbours[i].x, neighbours[i].y);
        if (distances[key] === undefined) {
          distances[key] = base + 1;
          queue.push(neighbours[i]);
        }
      }
    }
    return distances;
  }

  function countOpenWalls(cell) {
    var open = 0;
    for (var i = 0; i < DIRECTIONS.length; i += 1) {
      if (!cell.walls[DIRECTIONS[i].wall]) open += 1;
    }
    return open;
  }

  // Choose ember-key cells: far from the start, preferring dead ends, and
  // spread apart so collecting every key means exploring the whole maze.
  function placeEmberKeys(maze, random, keyCount, start, exit) {
    var distances = computeDistancesFrom(maze, start.x, start.y);
    var candidates = [];
    for (var i = 0; i < maze.cells.length; i += 1) {
      var cell = maze.cells[i];
      if ((cell.x === start.x && cell.y === start.y) ||
          (cell.x === exit.x && cell.y === exit.y)) continue;
      var distance = distances[cellKey(cell.x, cell.y)] || 0;
      var deadEndBonus = countOpenWalls(cell) === 1 ? 14 : 0;
      candidates.push({
        x: cell.x, y: cell.y,
        score: distance + deadEndBonus + random.nextFloat() * 10
      });
    }
    candidates.sort(function byScoreDesc(a, b) { return b.score - a.score; });

    var chosen = [];
    var minSeparation = Math.max(4, Math.floor(maze.cols / 4));
    for (var c = 0; c < candidates.length && chosen.length < keyCount; c += 1) {
      var candidate = candidates[c];
      var farEnough = true;
      for (var k = 0; k < chosen.length; k += 1) {
        var gap = Math.abs(chosen[k].x - candidate.x) + Math.abs(chosen[k].y - candidate.y);
        if (gap < minSeparation) { farEnough = false; break; }
      }
      if (farEnough) chosen.push({ x: candidate.x, y: candidate.y, collected: false });
    }
    // Relaxed second pass if the separation rule starved the selection.
    for (var r = 0; r < candidates.length && chosen.length < keyCount; r += 1) {
      var fallback = candidates[r];
      var already = chosen.some(function sameCell(key) {
        return key.x === fallback.x && key.y === fallback.y;
      });
      if (!already) chosen.push({ x: fallback.x, y: fallback.y, collected: false });
    }
    return chosen;
  }

  // Wisp spawn cells: well away from the player start so a run never opens
  // with an unavoidable +5 second penalty.
  function placeWispSpawns(maze, random, wispCount, start) {
    var distances = computeDistancesFrom(maze, start.x, start.y);
    var farCells = maze.cells.filter(function farFromStart(cell) {
      return (distances[cellKey(cell.x, cell.y)] || 0) >= Math.floor(maze.cols * 0.8);
    });
    random.shuffleInPlace(farCells);
    var spawns = [];
    for (var i = 0; i < farCells.length && spawns.length < wispCount; i += 1) {
      spawns.push({ x: farCells[i].x, y: farCells[i].y });
    }
    return spawns;
  }

  // Full pipeline: carve, braid, then place start (bottom-left), exit gate
  // (top-right), ember keys and wisp spawns from derived sub-streams.
  function generateMaze(cols, rows, seed, options) {
    var opts = options || {};
    var seeded = global.EmberMaze.seededRandom;
    var maze = {
      cols: cols,
      rows: rows,
      seed: seed,
      cells: createBlankCells(cols, rows),
      start: { x: 0, y: rows - 1 },
      exit: { x: cols - 1, y: 0 }
    };
    carvePerfectMaze(maze, seeded.createSeededRandom(seed));
    maze.braidedWallCount = braidMazeLoops(
      maze,
      seeded.createSeededRandom(seeded.deriveSubSeed(seed, 11)),
      opts.braidFraction === undefined ? 0.16 : opts.braidFraction
    );
    maze.keys = placeEmberKeys(
      maze,
      seeded.createSeededRandom(seeded.deriveSubSeed(seed, 23)),
      opts.keyCount || 3,
      maze.start,
      maze.exit
    );
    maze.wispSpawns = placeWispSpawns(
      maze,
      seeded.createSeededRandom(seeded.deriveSubSeed(seed, 37)),
      opts.wispCount || 0,
      maze.start
    );
    var fromStart = computeDistancesFrom(maze, maze.start.x, maze.start.y);
    maze.solutionLength = fromStart[cellKey(maze.exit.x, maze.exit.y)] || 0;
    return maze;
  }

  global.EmberMaze = global.EmberMaze || {};
  global.EmberMaze.mazeGenerator = {
    DIRECTIONS: DIRECTIONS,
    generateMaze: generateMaze,
    braidMazeLoops: braidMazeLoops,
    cellAt: cellAt,
    cellKey: cellKey,
    openNeighbours: openNeighbours,
    computeDistancesFrom: computeDistancesFrom,
    placeEmberKeys: placeEmberKeys,
    placeWispSpawns: placeWispSpawns
  };
})(window);
