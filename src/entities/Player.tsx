/**
 * Player - Player ship entity
 *
 * Handles:
 * - Rendering the player ship (3D model)
 * - Movement via keyboard input (WASD/Arrows)
 * - Shooting via spacebar
 * - Syncing position to store for collision detection
 *
 * PATTERN: Entity with useFrame for updates
 * - useRef for direct group manipulation (no re-renders)
 * - useFrame for per-frame updates on the game clock (so a pause freezes
 *   movement, fire rate, the double-tap window and a roll in progress)
 * - Keyboard state read from useKeyboard hook
 *
 * Stays mounted while paused: position, tilt and any barrel roll in flight
 * are held in refs and simply carry on when play resumes.
 */

import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useKeyboard } from '../hooks/useKeyboard';
import { touchInput } from '../input/touchInput';
import { createTapTracker, forgetTap, registerTap } from '../input/doubleTap';
import { aiInput } from '../ai/aiInput';
import { usePlayerStore } from '../stores/playerStore';
import { usePlayAreaStore } from '../stores/playAreaStore';
import { useGameStore } from '../stores/gameStore';
import { useAiPilotStore } from '../stores/aiPilotStore';
import { useEnemyStore } from '../stores/enemyStore';
import { useBulletStore, createPlayerBullet } from '../stores/bulletStore';
import { GAME_CONFIG } from '../config';
import { gameClock } from '../game/gameClock';
import { ShipModel } from '../ships';
import { playSfx } from '../audio/soundManager';

export function Player() {
  // Ref to the group for direct position updates
  const groupRef = useRef<THREE.Group>(null);

  // Keyboard state (Set of pressed key codes)
  const keysPressed = useKeyboard();

  // Track last shot time for fire rate limiting. All times here are game-clock
  // ms, which start at 0 each run - so "never" has to be -Infinity, not 0, or
  // the first shot would wait out the fire rate.
  const lastShotTime = useRef(-Infinity);

  // Track current roll/pitch for smooth animation
  const currentRoll = useRef(0);
  const currentPitch = useRef(0);

  // Double-tap barrel roll tracking, one tracker per direction (the window
  // logic is in input/doubleTap.ts)
  const leftTap = useRef(createTapTracker());
  const rightTap = useRef(createTapTracker());
  const prevKeysRef = useRef<Set<string>>(new Set());
  const prevTouchLeft = useRef(false);
  const prevTouchRight = useRef(false);
  const barrelRoll = useRef({ active: false, direction: 0, startTime: 0, startX: 0 });

  // False on any frame that isn't gameplay; lets the first frame back spot a resume
  const wasPlaying = useRef(false);

  // AI vernier target lock: the invader id the pilot is committing to, so it
  // doesn't flip-flop between similar-distance targets (drifting through center).
  const lockedTargetId = useRef<string | null>(null);

  // Store state and actions
  const setPosition = usePlayerStore((state) => state.setPosition);
  const isInvulnerable = usePlayerStore((state) => state.isInvulnerable);
  const setBarrelRolling = usePlayerStore((state) => state.setBarrelRolling);
  const selectedShipId = usePlayerStore((state) => state.selectedShipId);
  const addBullet = useBulletStore((state) => state.addBullet);

  // A roll must never outlive the ship: if we unmount mid-roll (quit to menu
  // from the pause screen), don't leave the store saying "invincible"
  useEffect(() => () => setBarrelRolling(false), [setBarrelRolling]);

  // Game loop - runs every frame
  useFrame(() => {
    if (!groupRef.current) return;

    // Live phase (not a render closure): the frame a pause lands on is frozen
    const playing = useGameStore.getState().phase === 'playing';

    // Classic arcade invulnerability strobe after taking a hit. On the game
    // clock so it stops with everything else; while paused the ship is drawn
    // solid rather than left frozen on an "off" beat (invisible).
    if (isInvulnerable && playing) {
      const { invulnBlinkHz } = GAME_CONFIG.UI;
      groupRef.current.visible =
        Math.floor(gameClock.elapsed * invulnBlinkHz * 2) % 2 === 0;
    } else if (!groupRef.current.visible) {
      groupRef.current.visible = true;
    }

    // Don't update when paused or not playing
    if (!playing) {
      wasPlaying.current = false;
      return;
    }

    const { PLAYER_SPEED, PLAYER_TILT, BARREL_ROLL } = GAME_CONFIG;
    // Live play bounds (shrinks on narrow/portrait viewports)
    const PLAYER_BOUNDS = usePlayAreaStore.getState().bounds;
    const keys = keysPressed.current;
    const now = gameClock.elapsed * 1000; // game-clock ms (frozen while paused)
    const delta = gameClock.delta; // clamped game-clock seconds for this frame

    // First frame back from a pause (or of the run). Game time did not move
    // while paused, so a tap from just before the pause would still be inside
    // the double-tap window and the next tap would roll; and a key held across
    // the resume would read as a fresh press. Forget both.
    if (!wasPlaying.current) {
      wasPlaying.current = true;
      forgetTap(leftTap.current);
      forgetTap(rightTap.current);
      prevKeysRef.current = new Set(keys);
      prevTouchLeft.current = touchInput.moveX < -0.6;
      prevTouchRight.current = touchInput.moveX > 0.6;
    }
    const prevKeys = prevKeysRef.current;

    // Calculate input direction (-1..1 for each axis)
    let inputX = 0;
    let inputY = 0;
    let wantFire: boolean;

    // Input source: the AI pilot when engaged, otherwise keyboard + touch.
    const aiOn = useAiPilotStore.getState().enabled;

    if (aiOn) {
      // Autopilot drives movement and fire; the barrel-roll dodge is a one-shot.
      inputX = THREE.MathUtils.clamp(aiInput.moveX, -1, 1);
      inputY = THREE.MathUtils.clamp(aiInput.moveY, -1, 1);
      wantFire = aiInput.firing;

      if (aiInput.dodge && !barrelRoll.current.active) {
        // Roll toward the escape direction (moveX): left/neutral rolls left.
        const direction = aiInput.moveX > 0 ? -1 : 1;
        barrelRoll.current = {
          active: true,
          direction,
          startTime: now,
          startX: groupRef.current.position.x,
        };
        setBarrelRolling(true);
      }
      aiInput.dodge = false; // consume the one-shot regardless

      // Fine-align vernier with TARGET LOCK. Commit to one invader (by id) until
      // it's destroyed instead of re-picking the closest every frame — otherwise
      // two similar-distance invaders make the ship flip-flop through the middle.
      // Within range, steer to the locked invader's exact x/y (proportional) and
      // HOLD (do nothing) once inside the deadzone. With no invaders, hold too.
      if (!barrelRoll.current.active) {
        const { vernierRange, vernierGain, holdDeadzone } = GAME_CONFIG.AI_PILOT;
        const enemies = useEnemyStore.getState().enemies;

        if (enemies.length === 0) {
          // Nothing to chase — stay put rather than coast on a stale decision.
          inputX = 0;
          inputY = 0;
          lockedTargetId.current = null;
        } else {
          let target =
            lockedTargetId.current !== null
              ? enemies.find((e) => e.id === lockedTargetId.current)
              : undefined;
          if (!target) {
            // Lock the most urgent invader (closest to the player plane).
            target = enemies.reduce((best, e) =>
              e.position.z > best.position.z ? e : best
            );
            lockedTargetId.current = target.id;
          }

          const dx = target.position.x - groupRef.current.position.x;
          const dy = target.position.y - groupRef.current.position.y;
          if (Math.hypot(dx, dy) < vernierRange) {
            inputX =
              Math.abs(dx) < holdDeadzone
                ? 0
                : THREE.MathUtils.clamp(dx / vernierGain, -1, 1);
            inputY =
              Math.abs(dy) < holdDeadzone
                ? 0
                : THREE.MathUtils.clamp(dy / vernierGain, -1, 1);
          }
        }
      }
    } else {
      // Horizontal input: keyboard, or joystick deflected past the digital
      // threshold (lets the existing double-tap logic also catch double-flicks)
      const leftPressed =
        keys.has('KeyA') || keys.has('ArrowLeft') || touchInput.moveX < -0.6;
      const rightPressed =
        keys.has('KeyD') || keys.has('ArrowRight') || touchInput.moveX > 0.6;
      const wasLeftPressed = prevKeys.has('KeyA') || prevKeys.has('ArrowLeft') || prevTouchLeft.current;
      const wasRightPressed = prevKeys.has('KeyD') || prevKeys.has('ArrowRight') || prevTouchRight.current;
      prevTouchLeft.current = touchInput.moveX < -0.6;
      prevTouchRight.current = touchInput.moveX > 0.6;

      if (keys.has('KeyA') || keys.has('ArrowLeft')) inputX -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) inputX += 1;

      // Vertical input (W/S or Up/Down arrows)
      if (keys.has('KeyW') || keys.has('ArrowUp')) {
        inputY += 1;
      }
      if (keys.has('KeyS') || keys.has('ArrowDown')) {
        inputY -= 1;
      }

      // Merge analog joystick input
      inputX = THREE.MathUtils.clamp(inputX + touchInput.moveX, -1, 1);
      inputY = THREE.MathUtils.clamp(inputY + touchInput.moveY, -1, 1);

      wantFire = keys.has('Space') || touchInput.firing;

      // Double-tap detection for barrel roll
      if (!barrelRoll.current.active) {
        const currentX = groupRef.current.position.x;
        // Detect new left press
        if (leftPressed && !wasLeftPressed) {
          if (registerTap(leftTap.current, now, BARREL_ROLL.doubleTapThreshold)) {
            // Trigger barrel roll left (direction 1 = roll left, shift left = negative X)
            barrelRoll.current = { active: true, direction: 1, startTime: now, startX: currentX };
            setBarrelRolling(true);
          }
        }
        // Detect new right press
        if (rightPressed && !wasRightPressed) {
          if (registerTap(rightTap.current, now, BARREL_ROLL.doubleTapThreshold)) {
            // Trigger barrel roll right (direction -1 = roll right, shift right = positive X)
            barrelRoll.current = { active: true, direction: -1, startTime: now, startX: currentX };
            setBarrelRolling(true);
          }
        }
      }
    }

    // Update previous keys for next frame
    prevKeysRef.current = new Set(keys);

    // Calculate movement from input (AI moves slower for finer aim / less overshoot)
    const speed = aiOn ? PLAYER_SPEED * GAME_CONFIG.AI_PILOT.aiSpeedScale : PLAYER_SPEED;
    const moveX = inputX * speed * delta;
    const moveY = inputY * speed * delta;

    // Apply movement with bounds clamping
    const newX = THREE.MathUtils.clamp(
      groupRef.current.position.x + moveX,
      PLAYER_BOUNDS.minX,
      PLAYER_BOUNDS.maxX
    );
    const newY = THREE.MathUtils.clamp(
      groupRef.current.position.y + moveY,
      PLAYER_BOUNDS.minY,
      PLAYER_BOUNDS.maxY
    );

    // Update group position directly (no re-render)
    groupRef.current.position.x = newX;
    groupRef.current.position.y = newY;

    // Calculate target roll/pitch based on input direction
    const targetRoll = -inputX * PLAYER_TILT.maxRoll;  // Roll right when moving right
    const targetPitch = inputY * PLAYER_TILT.maxPitch; // Pitch up when moving up

    // Asymmetric easing: fast into roll, slow back to neutral
    const rollSpeed = targetRoll !== 0 ? PLAYER_TILT.easeInSpeed : PLAYER_TILT.easeOutSpeed;
    const pitchSpeed = targetPitch !== 0 ? PLAYER_TILT.easeInSpeed : PLAYER_TILT.easeOutSpeed;

    const rollEase = 1 - Math.exp(-rollSpeed * delta);
    const pitchEase = 1 - Math.exp(-pitchSpeed * delta);

    currentRoll.current = THREE.MathUtils.lerp(currentRoll.current, targetRoll, rollEase);
    currentPitch.current = THREE.MathUtils.lerp(currentPitch.current, targetPitch, pitchEase);

    // Barrel roll animation (rotation + position shift)
    let barrelRollRotation = 0;
    let finalX = newX;
    if (barrelRoll.current.active) {
      const elapsed = now - barrelRoll.current.startTime;
      const progress = Math.min(elapsed / BARREL_ROLL.duration, 1);
      // Ease-out cubic for snappy start, smooth finish
      const eased = 1 - Math.pow(1 - progress, 3);
      barrelRollRotation = barrelRoll.current.direction * Math.PI * 2 * eased;

      // Position shift (opposite of roll direction: roll left = shift left = -X)
      const shiftOffset = -barrelRoll.current.direction * BARREL_ROLL.shiftDistance * eased;
      finalX = THREE.MathUtils.clamp(
        barrelRoll.current.startX + shiftOffset,
        PLAYER_BOUNDS.minX,
        PLAYER_BOUNDS.maxX
      );
      groupRef.current.position.x = finalX;

      if (progress >= 1) {
        barrelRoll.current.active = false;
        setBarrelRolling(false);
      }
    }

    // Apply rotation to ship (tilt + barrel roll)
    groupRef.current.rotation.z = currentRoll.current + barrelRollRotation;
    groupRef.current.rotation.x = currentPitch.current;

    // Sync position to store for collision detection
    setPosition({ x: finalX, y: newY });

    // Shooting (Space key, touch fire button, or AI pilot)
    if (wantFire) {
      if (now - lastShotTime.current > GAME_CONFIG.PLAYER_FIRE_RATE) {
        // Create and add new bullet
        const bullet = createPlayerBullet({
          x: newX,
          y: newY,
          z: GAME_CONFIG.PLAYER_Z,
        });
        addBullet(bullet);
        playSfx('laser');
        lastShotTime.current = now;
      }
    }
  });

  return (
    <group ref={groupRef} position={[0, 1, GAME_CONFIG.PLAYER_Z]}>
      <ShipModel shipId={selectedShipId} />
    </group>
  );
}
