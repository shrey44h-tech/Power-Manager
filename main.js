"use strict";

const GAME_WIDTH = 960;
const GAME_HEIGHT = 540;
const MAX_DELTA_SECONDS = 0.05;

const canvas = document.querySelector("#game-canvas");
const context = canvas.getContext("2d");

if (!context) {
  throw new Error("This browser does not support the 2D canvas context.");
}

canvas.width = GAME_WIDTH;
canvas.height = GAME_HEIGHT;

function resizeCanvas() {
  const scale = Math.min(
    window.innerWidth / GAME_WIDTH,
    window.innerHeight / GAME_HEIGHT
  );

  canvas.style.width = `${GAME_WIDTH * scale}px`;
  canvas.style.height = `${GAME_HEIGHT * scale}px`;

  const pixelRatio = window.devicePixelRatio || 1;
  canvas.width = Math.round(GAME_WIDTH * pixelRatio);
  canvas.height = Math.round(GAME_HEIGHT * pixelRatio);
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
}

function update(deltaSeconds) {
  // Add game state updates here.
  void deltaSeconds;
}

function render() {
  context.clearRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
  context.fillStyle = "#172631";
  context.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

  context.fillStyle = "#f3f6f8";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = "600 28px system-ui, sans-serif";
  context.fillText("Canvas game ready", GAME_WIDTH / 2, GAME_HEIGHT / 2);
}

let previousFrameTime;

function gameLoop(timestamp) {
  const deltaSeconds = previousFrameTime === undefined
    ? 0
    : Math.min((timestamp - previousFrameTime) / 1000, MAX_DELTA_SECONDS);

  previousFrameTime = timestamp;
  update(deltaSeconds);
  render();
  window.requestAnimationFrame(gameLoop);
}

window.addEventListener("resize", resizeCanvas);
resizeCanvas();
window.requestAnimationFrame(gameLoop);
