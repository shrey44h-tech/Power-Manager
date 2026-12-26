"use strict";

const GAME_WIDTH = 960;
const GAME_HEIGHT = 540;
const MAX_DELTA_SECONDS = 0.05;
const COLORS = {
  background: "#07131d",
  panel: "#0d1d29",
  panelRaised: "#122633",
  border: "#1c3543",
  text: "#e7f1f5",
  muted: "#78909c",
  cyan: "#43d9ff",
  green: "#55e6ad",
  amber: "#ffca69"
};

const generators = [
  { name: "RIVER HYDRO", type: "GENERATOR 01", output: "50 MW", x: 112, y: 174, color: COLORS.cyan },
  { name: "SOLAR ARRAY", type: "GENERATOR 02", output: "35 MW", x: 112, y: 336, color: COLORS.amber }
];

const consumers = [
  { name: "NORTH DISTRICT", kind: "RESIDENTIAL", load: "24 MW", level: 0.68, y: 160 },
  { name: "EAST WORKS", kind: "INDUSTRIAL", load: "31 MW", level: 0.84, y: 258 },
  { name: "SOUTH QUARTER", kind: "COMMERCIAL", load: "15 MW", level: 0.52, y: 356 }
];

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

function drawText(text, x, y, size, color, weight = "400", align = "left") {
  context.fillStyle = color;
  context.font = `${weight} ${size}px system-ui, sans-serif`;
  context.textAlign = align;
  context.textBaseline = "middle";
  context.fillText(text, x, y);
}

function drawPanel(x, y, width, height, fill = COLORS.panel) {
  context.beginPath();
  context.roundRect(x, y, width, height, 10);
  context.fillStyle = fill;
  context.fill();
  context.strokeStyle = COLORS.border;
  context.lineWidth = 1;
  context.stroke();
}

function drawBackground() {
  const gradient = context.createLinearGradient(0, 0, GAME_WIDTH, GAME_HEIGHT);
  gradient.addColorStop(0, "#0a1a26");
  gradient.addColorStop(1, COLORS.background);
  context.fillStyle = gradient;
  context.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

  context.fillStyle = "rgba(67, 217, 255, 0.025)";
  for (let x = 18; x < GAME_WIDTH; x += 32) {
    context.fillRect(x, 0, 1, GAME_HEIGHT);
  }
}

function drawHeader() {
  context.save();
  context.translate(35, 25);
  context.fillStyle = COLORS.cyan;
  context.beginPath();
  context.moveTo(10, 0);
  context.lineTo(1, 15);
  context.lineTo(9, 15);
  context.lineTo(5, 27);
  context.lineTo(19, 10);
  context.lineTo(11, 10);
  context.closePath();
  context.fill();
  context.restore();

  drawText("GRID / 01", 64, 28, 10, COLORS.cyan, "700");
  drawText("POWER CONTROL", 64, 49, 19, COLORS.text, "700");
  drawText("CITY DISTRIBUTION NETWORK", 286, 39, 10, COLORS.muted, "500");

  drawPanel(817, 22, 119, 32, "#102b2b");
  context.beginPath();
  context.arc(834, 38, 4, 0, Math.PI * 2);
  context.fillStyle = COLORS.green;
  context.fill();
  drawText("GRID ONLINE", 846, 38, 10, COLORS.green, "700");
}

function drawGridBackground() {
  context.save();
  context.beginPath();
  context.rect(34, 116, 606, 330);
  context.clip();

  context.strokeStyle = "rgba(94, 147, 166, 0.10)";
  context.lineWidth = 1;
  for (let x = 40; x <= 640; x += 24) {
    context.beginPath();
    context.moveTo(x, 116);
    context.lineTo(x, 446);
    context.stroke();
  }
  for (let y = 120; y <= 444; y += 24) {
    context.beginPath();
    context.moveTo(34, y);
    context.lineTo(640, y);
    context.stroke();
  }
  context.restore();
}

function drawPowerLine(points, color) {
  context.beginPath();
  context.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i += 1) {
    context.lineTo(points[i][0], points[i][1]);
  }
  context.strokeStyle = "rgba(5, 13, 20, 0.9)";
  context.lineWidth = 8;
  context.lineJoin = "round";
  context.lineCap = "round";
  context.stroke();

  context.strokeStyle = color;
  context.lineWidth = 2;
  context.stroke();

  for (const [x, y] of points.slice(1, -1)) {
    context.beginPath();
    context.arc(x, y, 3, 0, Math.PI * 2);
    context.fillStyle = color;
    context.fill();
  }
}

function drawGenerator(generator) {
  const x = generator.x - 68;
  const y = generator.y - 30;
  drawPanel(x, y, 136, 60, COLORS.panelRaised);

  context.beginPath();
  context.arc(x + 22, generator.y, 12, 0, Math.PI * 2);
  context.fillStyle = "rgba(67, 217, 255, 0.12)";
  context.fill();
  context.strokeStyle = generator.color;
  context.lineWidth = 1.5;
  context.stroke();

  context.beginPath();
  context.moveTo(x + 24, generator.y - 8);
  context.lineTo(x + 18, generator.y + 1);
  context.lineTo(x + 23, generator.y + 1);
  context.lineTo(x + 20, generator.y + 8);
  context.lineTo(x + 27, generator.y - 1);
  context.lineTo(x + 22, generator.y - 1);
  context.closePath();
  context.fillStyle = generator.color;
  context.fill();

  drawText(generator.type, x + 42, y + 15, 8, COLORS.muted, "600");
  drawText(generator.name, x + 42, y + 31, 10, COLORS.text, "700");
  drawText(generator.output, x + 42, y + 47, 10, generator.color, "600");
}

function drawSubstation() {
  drawPanel(310, 221, 72, 68, "#14313e");
  context.strokeStyle = COLORS.cyan;
  context.lineWidth = 1.5;
  context.strokeRect(324, 235, 44, 32);
  context.beginPath();
  context.moveTo(331, 251);
  context.lineTo(340, 242);
  context.lineTo(350, 260);
  context.lineTo(360, 248);
  context.stroke();
  drawText("HUB", 346, 279, 8, COLORS.cyan, "700", "center");
}

function drawConsumer(consumer) {
  const x = 500;
  const y = consumer.y - 28;
  drawPanel(x, y, 140, 56, "#10222e");

  context.beginPath();
  context.arc(x + 13, consumer.y, 4, 0, Math.PI * 2);
  context.fillStyle = COLORS.green;
  context.fill();
  drawText(consumer.name, x + 25, y + 17, 9, COLORS.text, "700");
  drawText(consumer.kind, x + 12, y + 39, 8, COLORS.muted, "500");
  drawText(consumer.load, x + 128, y + 39, 9, COLORS.cyan, "600", "right");
}

function drawGridMap() {
  drawPanel(24, 82, 626, 374);
  drawText("LIVE GRID MAP", 42, 103, 10, COLORS.text, "700");
  drawText("2 GENERATORS  /  3 ZONES", 632, 103, 8, COLORS.muted, "600", "right");
  drawGridBackground();

  drawPowerLine([[180, 174], [230, 174], [230, 255], [310, 255]], COLORS.cyan);
  drawPowerLine([[180, 336], [230, 336], [230, 255]], COLORS.amber);
  drawPowerLine([[382, 255], [430, 255], [430, 160], [500, 160]], COLORS.cyan);
  drawPowerLine([[430, 255], [500, 258]], COLORS.cyan);
  drawPowerLine([[430, 255], [430, 356], [500, 356]], COLORS.cyan);

  for (const generator of generators) {
    drawGenerator(generator);
  }
  drawSubstation();
  for (const consumer of consumers) {
    drawConsumer(consumer);
  }
}

function drawDistributionPanel() {
  drawPanel(664, 82, 272, 374);
  drawText("DISTRIBUTION", 682, 103, 10, COLORS.text, "700");
  drawText("LIVE LOAD", 918, 103, 8, COLORS.muted, "600", "right");

  consumers.forEach((consumer, index) => {
    const y = 124 + index * 84;
    drawPanel(680, y, 240, 74, "#10222e");
    drawText(consumer.name, 694, y + 19, 10, COLORS.text, "700");
    drawText("ONLINE", 906, y + 19, 8, COLORS.green, "700", "right");
    drawText(consumer.kind, 694, y + 42, 8, COLORS.muted, "500");
    drawText(consumer.load, 906, y + 42, 9, COLORS.cyan, "600", "right");

    context.beginPath();
    context.roundRect(694, y + 57, 212, 4, 2);
    context.fillStyle = "#203743";
    context.fill();
    context.beginPath();
    context.roundRect(694, y + 57, 212 * consumer.level, 4, 2);
    context.fillStyle = index === 1 ? COLORS.amber : COLORS.cyan;
    context.fill();
  });

  drawText("TOTAL DEMAND", 684, 393, 8, COLORS.muted, "600");
  drawText("70 MW", 916, 393, 13, COLORS.text, "700", "right");
  drawText("SUPPLIED BY 2 ACTIVE GENERATORS", 684, 421, 8, COLORS.muted, "500");
}

function drawStatusBar() {
  drawPanel(24, 470, 912, 50, "#0c1a24");
  drawText("SYSTEM STATUS", 42, 487, 8, COLORS.muted, "600");
  drawText("STABLE", 42, 505, 11, COLORS.green, "700");

  context.strokeStyle = COLORS.border;
  context.beginPath();
  context.moveTo(174, 481);
  context.lineTo(174, 509);
  context.moveTo(390, 481);
  context.lineTo(390, 509);
  context.moveTo(608, 481);
  context.lineTo(608, 509);
  context.stroke();

  drawText("GRID FREQUENCY", 194, 487, 8, COLORS.muted, "600");
  drawText("60.0 Hz", 194, 505, 11, COLORS.text, "700");
  drawText("AVAILABLE CAPACITY", 410, 487, 8, COLORS.muted, "600");
  drawText("15 MW", 410, 505, 11, COLORS.text, "700");
  drawText("NETWORK", 628, 487, 8, COLORS.muted, "600");
  drawText("6 NODES CONNECTED", 628, 505, 10, COLORS.cyan, "700");
  drawText("SHIFT A  ·  08:00", 916, 497, 9, COLORS.muted, "600", "right");
}

function update() {}

function render() {
  drawBackground();
  drawHeader();
  drawGridMap();
  drawDistributionPanel();
  drawStatusBar();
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
