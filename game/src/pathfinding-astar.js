// pathfinding-astar.js — A* search over the maze's open passages.
//
// Powers click-to-move (the player walks the found route cell by cell),
// the dotted path preview under the mouse, the exit compass distance, and
// the deterministic exploration simulation behind the screenshot modes.
// Manhattan distance is an admissible heuristic on a 4-connected grid, so
// the returned route is always a shortest path.

(function attachPathfindingAStar(global) {
  'use strict';

  function manhattanDistance(a, b) {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  }

  // Small binary min-heap keyed by f-score; the MASTER maze has 609 cells,
  // so this is plenty fast while keeping the search honest A*.
  function createMinHeap() {
    var items = [];
    function swap(i, j) {
      var held = items[i]; items[i] = items[j]; items[j] = held;
    }
    return {
      size: function size() { return items.length; },
      push: function push(item) {
        items.push(item);
        var index = items.length - 1;
        while (index > 0) {
          var parent = Math.floor((index - 1) / 2);
          if (items[parent].fScore <= items[index].fScore) break;
          swap(parent, index);
          index = parent;
        }
      },
      pop: function pop() {
        var top = items[0];
        var last = items.pop();
        if (items.length > 0) {
          items[0] = last;
          var index = 0;
          for (;;) {
            var left = index * 2 + 1;
            var right = left + 1;
            var smallest = index;
            if (left < items.length && items[left].fScore < items[smallest].fScore) smallest = left;
            if (right < items.length && items[right].fScore < items[smallest].fScore) smallest = right;
            if (smallest === index) break;
            swap(index, smallest);
            index = smallest;
          }
        }
        return top;
      }
    };
  }

  // findPathAStar(maze, start, goal) -> array of {x, y} cells from the first
  // step after start through goal inclusive, or [] when already there, or
  // null when the goal cannot be reached (should not happen in our mazes).
  function findPathAStar(maze, start, goal) {
    var generator = global.EmberMaze.mazeGenerator;
    if (start.x === goal.x && start.y === goal.y) return [];

    var openHeap = createMinHeap();
    var cameFrom = {};
    var costSoFar = {};
    var startKey = generator.cellKey(start.x, start.y);
    costSoFar[startKey] = 0;
    openHeap.push({ x: start.x, y: start.y, fScore: manhattanDistance(start, goal) });

    while (openHeap.size() > 0) {
      var current = openHeap.pop();
      if (current.x === goal.x && current.y === goal.y) {
        return reconstructPath(cameFrom, current, generator);
      }
      var currentKey = generator.cellKey(current.x, current.y);
      var neighbours = generator.openNeighbours(maze, current.x, current.y);
      for (var i = 0; i < neighbours.length; i += 1) {
        var neighbour = neighbours[i];
        var neighbourKey = generator.cellKey(neighbour.x, neighbour.y);
        var tentativeCost = costSoFar[currentKey] + 1;
        if (costSoFar[neighbourKey] === undefined || tentativeCost < costSoFar[neighbourKey]) {
          costSoFar[neighbourKey] = tentativeCost;
          cameFrom[neighbourKey] = { x: current.x, y: current.y };
          openHeap.push({
            x: neighbour.x,
            y: neighbour.y,
            fScore: tentativeCost + manhattanDistance(neighbour, goal)
          });
        }
      }
    }
    return null;
  }

  function reconstructPath(cameFrom, goalCell, generator) {
    var reversed = [{ x: goalCell.x, y: goalCell.y }];
    var cursor = goalCell;
    for (;;) {
      var previous = cameFrom[generator.cellKey(cursor.x, cursor.y)];
      if (!previous) break;
      reversed.push({ x: previous.x, y: previous.y });
      cursor = previous;
    }
    reversed.reverse();
    reversed.shift(); // drop the start cell; callers want the steps ahead
    return reversed;
  }

  // Shortest walking distance in cells, for the EXIT compass readout.
  function shortestDistanceCells(maze, start, goal) {
    var path = findPathAStar(maze, start, goal);
    return path === null ? manhattanDistance(start, goal) : path.length;
  }

  // Compass bearing label (N, NE, E, ...) from one cell toward another,
  // used beside the compass arrow so direction is readable as text too.
  function compassBearingLabel(from, to) {
    var dx = to.x - from.x;
    var dy = to.y - from.y;
    if (dx === 0 && dy === 0) return 'HERE';
    var angle = Math.atan2(-dy, dx); // screen y grows downward
    var octant = Math.round(angle / (Math.PI / 4));
    var labels = ['E', 'NE', 'N', 'NW', 'W', 'SW', 'S', 'SE'];
    return labels[((octant % 8) + 8) % 8];
  }

  global.EmberMaze = global.EmberMaze || {};
  global.EmberMaze.pathfinding = {
    findPathAStar: findPathAStar,
    shortestDistanceCells: shortestDistanceCells,
    compassBearingLabel: compassBearingLabel,
    manhattanDistance: manhattanDistance
  };
})(window);
