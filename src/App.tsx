/**
 * App - Main application component
 *
 * Orchestrates the game canvas and UI overlays.
 * UI is rendered as HTML on top of the 3D canvas.
 *
 * PATTERN: Layered rendering
 * - Canvas (3D) is the base layer, always visible
 * - HTML overlays render on top based on game phase
 * - This allows smooth transitions without remounting canvas
 */

import { useEffect } from 'react';
import { Game } from './game/Game';
import { CanvasErrorBoundary } from './ui/CanvasErrorBoundary';
import { HUD } from './ui/HUD';
import { AiPilotController } from './ai/AiPilotController';
import { AI_PILOT_UNLOCKED } from './ai/featureFlag';
import { LoadingScreen } from './ui/LoadingScreen';
import { DamageFlash } from './ui/DamageFlash';
import { SectorBanner } from './ui/SectorBanner';
import { TouchControls } from './ui/TouchControls';
import { StartScreen } from './ui/StartScreen';
import { GameOverScreen } from './ui/GameOverScreen';
import { PauseScreen } from './ui/PauseScreen';
import { Watermark } from './ui/Watermark';
import { ShipSelector } from './shipSelector/ShipSelector';
import { useGameStore } from './stores/gameStore';
import { initAudio } from './audio/soundManager';
import './index.css';

function App() {
  // Subscribe to game phase for conditional UI rendering
  const phase = useGameStore((state) => state.phase);
  const pauseGame = useGameStore((state) => state.pauseGame);

  // Initialize audio system once (idempotent; resumes on first game start)
  useEffect(() => {
    initAudio();
  }, []);

  // Listen for Enter key to pause during gameplay
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Enter' && phase === 'playing') {
        event.preventDefault();
        pauseGame();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [phase, pauseGame]);

  return (
    <div className="app">
      {/* 3D Game Canvas - always rendered; boundary catches WebGL
          failure/context loss so users get a message, not a blank page */}
      <CanvasErrorBoundary>
        <Game />
      </CanvasErrorBoundary>

      {/* AI Pilot — hidden feature: headless controller only mounts on /ai-pilot */}
      {AI_PILOT_UNLOCKED && <AiPilotController />}

      {/* HTML UI Overlays - conditionally rendered based on phase */}
      {phase === 'menu' && <StartScreen />}
      {phase === 'shipSelect' && <ShipSelector />}
      {(phase === 'playing' || phase === 'paused') && <HUD />}
      {(phase === 'playing' || phase === 'paused') && <DamageFlash />}
      {/* SECTOR n / SECTOR n CLEAR - mounted through a pause like the HUD, but
          hidden, so a banner that is up resumes as it was instead of making
          its entrance again; its timing is on the game clock */}
      {(phase === 'playing' || phase === 'paused') && (
        <SectorBanner paused={phase === 'paused'} />
      )}
      {phase === 'playing' && <TouchControls />}
      {phase === 'paused' && <PauseScreen />}
      {phase === 'gameOver' && <GameOverScreen />}

      {/* Author signature - non-gameplay screens only, never during play */}
      {(phase === 'menu' || phase === 'shipSelect' || phase === 'gameOver') && <Watermark />}

      {/* Asset loading overlay - covers everything until assets settle */}
      <LoadingScreen />
    </div>
  );
}

export default App;
