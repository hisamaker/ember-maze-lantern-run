// input-controller.js — keyboard and mouse controls for Ember Maze.
//
// WASD / arrow keys move one cell per tween and can be held to keep
// walking. Clicking a maze cell runs A* pathfinding and walks the route;
// hovering previews that route as dotted cells. P/Esc pauses, R restarts,
// N deals a new maze, M mutes. All game effects go through callbacks so
// this module never owns run state.

(function attachInputController(global) {
  'use strict';

  var KEY_DIRECTIONS = {
    arrowup: 'north', w: 'north',
    arrowdown: 'south', s: 'south',
    arrowleft: 'west', a: 'west',
    arrowright: 'east', d: 'east'
  };

  function attachKeyboardControls(callbacks) {
    var heldDirections = [];

    function onKeyDown(event) {
      var key = String(event.key || '').toLowerCase();
      var direction = KEY_DIRECTIONS[key];
      if (direction) {
        event.preventDefault();
        if (heldDirections.indexOf(direction) === -1) heldDirections.push(direction);
        callbacks.onDirectionPressed(direction);
        return;
      }
      if (key === 'p' || key === 'escape') callbacks.onPauseToggle();
      else if (key === 'r') callbacks.onRestart();
      else if (key === 'n') callbacks.onNewMaze();
      else if (key === 'm') callbacks.onMuteToggle();
      else if (key === 'enter' || key === ' ') {
        event.preventDefault();
        callbacks.onConfirm();
      }
    }

    function onKeyUp(event) {
      var direction = KEY_DIRECTIONS[String(event.key || '').toLowerCase()];
      if (!direction) return;
      var index = heldDirections.indexOf(direction);
      if (index !== -1) heldDirections.splice(index, 1);
    }

    function onWindowBlur() {
      heldDirections.length = 0;
    }

    global.addEventListener('keydown', onKeyDown);
    global.addEventListener('keyup', onKeyUp);
    global.addEventListener('blur', onWindowBlur);

    return {
      // Most recently pressed still-held direction, for hold-to-walk.
      currentHeldDirection: function currentHeldDirection() {
        return heldDirections.length > 0 ? heldDirections[heldDirections.length - 1] : null;
      },
      clearHeldDirections: function clearHeldDirections() {
        heldDirections.length = 0;
      }
    };
  }

  // Convert a mouse event on the canvas into maze cell coordinates using
  // the renderer's layout, accounting for CSS scaling of the canvas.
  function canvasEventToCell(canvas, layout, event) {
    var rect = canvas.getBoundingClientRect();
    var scaleX = canvas.width / rect.width;
    var scaleY = canvas.height / rect.height;
    var pixelX = (event.clientX - rect.left) * scaleX;
    var pixelY = (event.clientY - rect.top) * scaleY;
    return {
      cellX: Math.floor((pixelX - layout.originX) / layout.cellSize),
      cellY: Math.floor((pixelY - layout.originY) / layout.cellSize),
      pixelX: pixelX,
      pixelY: pixelY
    };
  }

  function attachMousePathfinding(canvas, getLayout, callbacks) {
    var lastHoverCellKey = null;

    canvas.addEventListener('mousemove', function onMouseMove(event) {
      var cell = canvasEventToCell(canvas, getLayout(), event);
      var key = cell.cellX + ',' + cell.cellY;
      if (key === lastHoverCellKey) return;
      lastHoverCellKey = key;
      callbacks.onHoverCell(cell.cellX, cell.cellY);
    });

    canvas.addEventListener('mouseleave', function onMouseLeave() {
      lastHoverCellKey = null;
      callbacks.onHoverCell(null, null);
    });

    canvas.addEventListener('click', function onClick(event) {
      var cell = canvasEventToCell(canvas, getLayout(), event);
      callbacks.onClickCell(cell.cellX, cell.cellY);
    });

    // Touch taps behave like clicks so the game is playable on tablets.
    canvas.addEventListener('touchstart', function onTouchStart(event) {
      if (event.touches.length !== 1) return;
      event.preventDefault();
      var cell = canvasEventToCell(canvas, getLayout(), event.touches[0]);
      callbacks.onClickCell(cell.cellX, cell.cellY);
    }, { passive: false });
  }

  function attachButton(buttonId, handler) {
    var button = document.getElementById(buttonId);
    if (button) button.addEventListener('click', handler);
    return button;
  }

  global.EmberMaze = global.EmberMaze || {};
  global.EmberMaze.inputController = {
    attachKeyboardControls: attachKeyboardControls,
    attachMousePathfinding: attachMousePathfinding,
    attachButton: attachButton,
    canvasEventToCell: canvasEventToCell,
    KEY_DIRECTIONS: KEY_DIRECTIONS
  };
})(window);
