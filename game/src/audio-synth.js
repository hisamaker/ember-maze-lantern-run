// audio-synth.js — every sound in Ember Maze is synthesised with WebAudio.
//
// No audio files, no network: soft step ticks, a bright ember-key chime,
// a wisp sting, a win arpeggio and a quiet ambient pad. The context is
// created lazily on the first user interaction (browser autoplay rules)
// and a mute toggle silences the master gain.

(function attachAudioSynth(global) {
  'use strict';

  function createAudioSynth() {
    var context = null;
    var masterGain = null;
    var ambientNodes = null;
    var muted = false;
    var stepParity = false;

    function ensureContext() {
      if (context) {
        if (context.state === 'suspended') context.resume();
        return true;
      }
      var AudioCtor = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtor) return false;
      context = new AudioCtor();
      masterGain = context.createGain();
      masterGain.gain.value = muted ? 0 : 0.5;
      masterGain.connect(context.destination);
      startAmbientPad();
      return true;
    }

    // One enveloped oscillator note; the building block for every effect.
    function playTone(frequency, startDelay, duration, type, peakGain, glideTo) {
      if (!context || muted) return;
      var startAt = context.currentTime + startDelay;
      var oscillator = context.createOscillator();
      var gain = context.createGain();
      oscillator.type = type || 'sine';
      oscillator.frequency.setValueAtTime(frequency, startAt);
      if (glideTo) {
        oscillator.frequency.exponentialRampToValueAtTime(glideTo, startAt + duration);
      }
      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(peakGain || 0.2, startAt + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
      oscillator.connect(gain);
      gain.connect(masterGain);
      oscillator.start(startAt);
      oscillator.stop(startAt + duration + 0.05);
    }

    // Two detuned triangle oscillators through a slow filter sweep: a
    // barely-there dungeon hum under the whole run.
    function startAmbientPad() {
      if (!context || ambientNodes) return;
      var padGain = context.createGain();
      padGain.gain.value = 0.035;
      var filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      var low = context.createOscillator();
      low.type = 'triangle';
      low.frequency.value = 110;
      var high = context.createOscillator();
      high.type = 'triangle';
      high.frequency.value = 164.81;
      var lfo = context.createOscillator();
      lfo.frequency.value = 0.07;
      var lfoGain = context.createGain();
      lfoGain.gain.value = 160;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      low.connect(filter);
      high.connect(filter);
      filter.connect(padGain);
      padGain.connect(masterGain);
      low.start();
      high.start();
      lfo.start();
      ambientNodes = { low: low, high: high, lfo: lfo, padGain: padGain };
    }

    function playStepTick() {
      if (!ensureContext()) return;
      stepParity = !stepParity;
      playTone(stepParity ? 190 : 165, 0, 0.07, 'triangle', 0.05, 120);
    }

    function playWallBump() {
      if (!ensureContext()) return;
      playTone(90, 0, 0.1, 'square', 0.045, 60);
    }

    function playKeyChime() {
      if (!ensureContext()) return;
      playTone(1318.5, 0, 0.22, 'sine', 0.16);
      playTone(1760, 0.08, 0.3, 'sine', 0.16);
      playTone(2637, 0.16, 0.38, 'sine', 0.1);
    }

    function playWispSting() {
      if (!ensureContext()) return;
      playTone(880, 0, 0.28, 'sawtooth', 0.09, 220);
      playTone(932, 0.02, 0.28, 'sawtooth', 0.07, 233);
    }

    function playWinArpeggio() {
      if (!ensureContext()) return;
      var notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach(function schedule(note, index) {
        playTone(note, index * 0.13, 0.5, 'triangle', 0.18);
        playTone(note * 2, index * 0.13, 0.35, 'sine', 0.06);
      });
    }

    function playClickBlip() {
      if (!ensureContext()) return;
      playTone(660, 0, 0.08, 'sine', 0.08, 880);
    }

    function playExitBeaconPing() {
      if (!ensureContext()) return;
      playTone(1567.98, 0, 0.35, 'sine', 0.07);
    }

    function setMuted(nextMuted) {
      muted = Boolean(nextMuted);
      if (masterGain && context) {
        masterGain.gain.setValueAtTime(muted ? 0 : 0.5, context.currentTime);
      }
      return muted;
    }

    return {
      ensureContext: ensureContext,
      playStepTick: playStepTick,
      playWallBump: playWallBump,
      playKeyChime: playKeyChime,
      playWispSting: playWispSting,
      playWinArpeggio: playWinArpeggio,
      playClickBlip: playClickBlip,
      playExitBeaconPing: playExitBeaconPing,
      setMuted: setMuted,
      isMuted: function isMuted() { return muted; }
    };
  }

  global.EmberMaze = global.EmberMaze || {};
  global.EmberMaze.audioSynth = {
    createAudioSynth: createAudioSynth
  };
})(window);
