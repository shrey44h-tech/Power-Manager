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

function createGameObject(type, x, y, width, height, properties = {}) {
  const hitboxInset = 4;
  return {
    type,
    x,
    y,
    width,
    height,
    collisionBounds: {
      x: x + hitboxInset,
      y: y + hitboxInset,
      width: width - hitboxInset * 2,
      height: height - hitboxInset * 2
    },
    ...properties
  };
}

const generators = [
  createGameObject("generator", 44, 144, 136, 60, {
    id: "hydro",
    name: "RIVER HYDRO",
    label: "GENERATOR 01",
    active: true,
    outputMW: 50,
    maxOutputMW: 60,
    color: COLORS.cyan
  }),
  createGameObject("generator", 44, 306, 136, 60, {
    id: "solar",
    name: "SOLAR ARRAY",
    label: "GENERATOR 02",
    active: true,
    outputMW: 35,
    maxOutputMW: 45,
    color: COLORS.amber
  })
];

const storage = createGameObject("storage", 306, 132, 80, 58, {
  name: "BATTERY BANK",
  capacity: "12 MWh"
});

const distributionHub = createGameObject("distribution", 310, 221, 72, 68, {
  name: "CITY HUB"
});

const powerLines = [
  { sourceId: "hydro", points: [[180, 174], [230, 174], [230, 255], [310, 255]], color: COLORS.cyan },
  { sourceId: "solar", points: [[180, 336], [230, 336], [230, 255]], color: COLORS.amber },
  { points: [[346, 190], [346, 221]], color: COLORS.green },
  { distribution: true, points: [[382, 255], [430, 255], [430, 160], [500, 160]], color: COLORS.cyan },
  { distribution: true, points: [[430, 255], [500, 258]], color: COLORS.cyan },
  { distribution: true, points: [[430, 255], [430, 356], [500, 356]], color: COLORS.cyan }
];

const consumers = [
  createGameObject("consumer", 500, 132, 140, 56, {
    name: "NORTH DISTRICT",
    kind: "RESIDENTIAL",
    demandMW: 24
  }),
  createGameObject("consumer", 500, 230, 140, 56, {
    name: "EAST WORKS",
    kind: "INDUSTRIAL",
    demandMW: 31
  }),
  createGameObject("consumer", 500, 328, 140, 56, {
    name: "SOUTH QUARTER",
    kind: "COMMERCIAL",
    demandMW: 15
  })
];

const CONTROL_BUTTON_BOUNDS = { x: 682, y: 180, width: 236, height: 40 };
const OUTPUT_SLIDER_BOUNDS = { x: 694, y: 258, width: 212, height: 20 };
let selectedGeneratorId = null;
let draggingOutputSlider = false;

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

function pointInBounds(x, y, bounds) {
  return x >= bounds.x
    && x <= bounds.x + bounds.width
    && y >= bounds.y
    && y <= bounds.y + bounds.height;
}

function getSelectedGenerator() {
  return generators.find(generator => generator.id === selectedGeneratorId) || null;
}

function getGeneratorOutput(generator) {
  return generator.active ? generator.outputMW : 0;
}

function getGeneratorStatus(generator) {
  if (!generator.active) {
    return { label: "OFFLINE", color: COLORS.muted };
  }

  if (generator.outputMW === 0) {
    return { label: "STANDBY", color: COLORS.amber };
  }

  return { label: "GENERATING", color: COLORS.green };
}

function getTotalGenerationMW() {
  return generators.reduce((total, generator) => total + getGeneratorOutput(generator), 0);
}

function getTotalDemandMW() {
  return consumers.reduce((total, consumer) => total + consumer.demandMW, 0);
}

function getMaximumConsumerDemandMW() {
  return Math.max(...consumers.map(consumer => consumer.demandMW), 1);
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

  const gridOnline = getTotalGenerationMW() > 0;
  const gridColor = gridOnline ? COLORS.green : COLORS.muted;
  drawPanel(817, 22, 119, 32, gridOnline ? "#102b2b" : "#202932");
  context.beginPath();
  context.arc(834, 38, 4, 0, Math.PI * 2);
  context.fillStyle = gridColor;
  context.fill();
  drawText(gridOnline ? "GRID ONLINE" : "GRID OFFLINE", 846, 38, 9, gridColor, "700");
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
  const { x, y, width, height } = generator;
  const centerY = y + height / 2;
  const isSelected = generator.id === selectedGeneratorId;
  const isGenerating = getGeneratorOutput(generator) > 0;
  const status = getGeneratorStatus(generator);
  drawPanel(x, y, width, height, isSelected ? "#15313e" : COLORS.panelRaised);

  if (isSelected) {
    context.beginPath();
    context.roundRect(x + 1, y + 1, width - 2, height - 2, 9);
    context.strokeStyle = COLORS.cyan;
    context.lineWidth = 2;
    context.stroke();
  }

  context.beginPath();
  context.arc(x + 22, centerY, 12, 0, Math.PI * 2);
  context.fillStyle = !isGenerating
    ? "rgba(120, 144, 156, 0.12)"
    : generator.color === COLORS.amber
    ? "rgba(255, 202, 105, 0.12)"
    : "rgba(67, 217, 255, 0.12)";
  context.fill();
  context.strokeStyle = isGenerating ? generator.color : status.color;
  context.lineWidth = 1.5;
  context.stroke();

  context.beginPath();
  context.moveTo(x + 24, centerY - 8);
  context.lineTo(x + 18, centerY + 1);
  context.lineTo(x + 23, centerY + 1);
  context.lineTo(x + 20, centerY + 8);
  context.lineTo(x + 27, centerY - 1);
  context.lineTo(x + 22, centerY - 1);
  context.closePath();
  context.fillStyle = isGenerating ? generator.color : status.color;
  context.fill();

  drawText(generator.label, x + 42, y + 15, 8, COLORS.muted, "600");
  drawText(generator.name, x + 42, y + 31, 10, COLORS.text, "700");
  const outputColor = isGenerating ? generator.color : status.color;
  drawText(`${getGeneratorOutput(generator)} MW`, x + 42, y + 47, 10, outputColor, "600");
}

function drawStorageSprite(object) {
  const { x, y, width } = object;
  drawPanel(x, y, width, object.height, "#112b30");
  context.fillStyle = "rgba(85, 230, 173, 0.12)";
  context.strokeStyle = COLORS.green;
  context.lineWidth = 1.5;
  context.beginPath();
  context.roundRect(x + 18, y + 10, 38, 24, 4);
  context.fill();
  context.stroke();
  context.fillRect(x + 56, y + 17, 4, 10);

  for (let index = 0; index < 3; index += 1) {
    context.fillStyle = index < 2 ? COLORS.green : "#31524f";
    context.fillRect(x + 23 + index * 9, y + 17, 5, 10);
  }

  drawText(object.name, x + width / 2, y + 42, 8, COLORS.text, "700", "center");
  drawText(object.capacity, x + width / 2, y + 52, 7, COLORS.green, "600", "center");
}

function drawDistributionSprite(object) {
  const { x, y, width } = object;
  drawPanel(x, y, width, object.height, "#14313e");
  context.strokeStyle = COLORS.cyan;
  context.lineWidth = 1.5;
  context.strokeRect(x + 14, y + 14, width - 28, 32);
  context.beginPath();
  context.moveTo(x + 21, y + 30);
  context.lineTo(x + 30, y + 21);
  context.lineTo(x + 40, y + 39);
  context.lineTo(x + 50, y + 27);
  context.stroke();
  drawText(object.name, x + width / 2, y + 58, 8, COLORS.cyan, "700", "center");
}

function drawBuildingSprite(consumer) {
  const x = consumer.x + 6;
  const y = consumer.y + 12;
  const accent = consumer.kind === "INDUSTRIAL" ? COLORS.amber : COLORS.cyan;

  context.fillStyle = "#17313e";
  context.strokeStyle = accent;
  context.lineWidth = 1.25;

  if (consumer.kind === "RESIDENTIAL") {
    context.beginPath();
    context.moveTo(x, y + 14);
    context.lineTo(x + 11, y + 3);
    context.lineTo(x + 22, y + 14);
    context.closePath();
    context.fill();
    context.stroke();
    context.fillRect(x + 3, y + 14, 16, 16);
    context.strokeRect(x + 3, y + 14, 16, 16);
    context.fillStyle = accent;
    context.fillRect(x + 6, y + 18, 3, 3);
    context.fillRect(x + 13, y + 18, 3, 3);
    context.fillRect(x + 9, y + 24, 4, 6);
    return;
  }

  if (consumer.kind === "INDUSTRIAL") {
    context.fillRect(x + 1, y + 14, 23, 16);
    context.strokeRect(x + 1, y + 14, 23, 16);
    context.fillRect(x + 17, y + 3, 4, 12);
    context.beginPath();
    context.moveTo(x + 1, y + 14);
    context.lineTo(x + 1, y + 9);
    context.lineTo(x + 8, y + 14);
    context.lineTo(x + 8, y + 9);
    context.lineTo(x + 15, y + 14);
    context.stroke();
    context.fillStyle = accent;
    context.fillRect(x + 5, y + 20, 3, 3);
    context.fillRect(x + 12, y + 20, 3, 3);
    context.fillRect(x + 19, y + 20, 3, 3);
    return;
  }

  context.beginPath();
  context.roundRect(x + 4, y, 18, 30, 2);
  context.fill();
  context.stroke();
  context.fillStyle = accent;
  for (let row = 0; row < 4; row += 1) {
    context.fillRect(x + 8, y + 4 + row * 6, 3, 3);
    context.fillRect(x + 15, y + 4 + row * 6, 3, 3);
  }
}

function drawConsumer(consumer) {
  const { x, y, width, height } = consumer;
  drawPanel(x, y, width, height, "#10222e");

  drawBuildingSprite(consumer);
  drawText(consumer.name, x + 34, y + 17, 9, COLORS.text, "700");
  drawText(consumer.kind, x + 34, y + 39, 8, COLORS.muted, "500");
  drawText(`${consumer.demandMW} MW`, x + width - 12, y + 39, 9, COLORS.cyan, "600", "right");
}

function drawGridMap() {
  drawPanel(24, 82, 626, 374);
  drawText("LIVE GRID MAP", 42, 103, 10, COLORS.text, "700");
  drawText("2 GENERATORS  /  3 ZONES", 632, 103, 8, COLORS.muted, "600", "right");
  drawGridBackground();

  for (const line of powerLines) {
    const source = generators.find(generator => generator.id === line.sourceId);
    const lineIsUnpowered = (source && getGeneratorOutput(source) === 0)
      || (line.distribution && getTotalGenerationMW() === 0);
    const lineColor = lineIsUnpowered ? "#3d515c" : line.color;
    drawPowerLine(line.points, lineColor);
  }

  for (const generator of generators) {
    drawGenerator(generator);
  }
  drawStorageSprite(storage);
  drawDistributionSprite(distributionHub);
  for (const consumer of consumers) {
    drawConsumer(consumer);
  }
}

function drawDistributionPanel() {
  drawPanel(664, 82, 272, 374);
  const selectedGenerator = getSelectedGenerator();

  if (selectedGenerator) {
    drawGeneratorControls(selectedGenerator);
    return;
  }

  drawText("DISTRIBUTION", 682, 103, 10, COLORS.text, "700");
  drawText("LIVE LOAD", 918, 103, 8, COLORS.muted, "600", "right");

  const maxDemandMW = getMaximumConsumerDemandMW();
  consumers.forEach((consumer, index) => {
    const y = 124 + index * 84;
    drawPanel(680, y, 240, 74, "#10222e");
    drawText(consumer.name, 694, y + 19, 10, COLORS.text, "700");
    drawText("ONLINE", 906, y + 19, 8, COLORS.green, "700", "right");
    drawText(consumer.kind, 694, y + 42, 8, COLORS.muted, "500");
    drawText(`${consumer.demandMW} MW`, 906, y + 42, 9, COLORS.cyan, "600", "right");

    context.beginPath();
    context.roundRect(694, y + 57, 212, 4, 2);
    context.fillStyle = "#203743";
    context.fill();
    context.beginPath();
    context.roundRect(694, y + 57, 212 * consumer.demandMW / maxDemandMW, 4, 2);
    context.fillStyle = index === 1 ? COLORS.amber : COLORS.cyan;
    context.fill();
  });

  drawText("TOTAL DEMAND", 684, 393, 8, COLORS.muted, "600");
  drawText(`${getTotalDemandMW()} MW`, 916, 393, 13, COLORS.text, "700", "right");
  drawText("SELECT A GENERATOR TO ADJUST OUTPUT", 684, 421, 8, COLORS.cyan, "600");
}

function drawGeneratorControls(generator) {
  const status = getGeneratorStatus(generator);
  drawText("GENERATOR CONTROL", 682, 103, 10, COLORS.text, "700");
  drawText(generator.name, 684, 140, 11, COLORS.text, "700");
  drawText(generator.label, 684, 160, 8, COLORS.muted, "600");

  const statusBackground = status.label === "GENERATING"
    ? "#102b2b"
    : status.label === "STANDBY"
      ? "#332c1c"
      : "#282b30";
  drawPanel(812, 125, 106, 28, statusBackground);
  context.beginPath();
  context.arc(825, 139, 3, 0, Math.PI * 2);
  context.fillStyle = status.color;
  context.fill();
  drawText(status.label, 835, 139, 8, status.color, "700");

  drawPanel(682, 180, 236, 40, generator.active ? "#382c1b" : "#10332a");
  drawText(
    generator.active ? "DEACTIVATE GENERATOR" : "ACTIVATE GENERATOR",
    800,
    200,
    10,
    generator.active ? COLORS.amber : COLORS.green,
    "700",
    "center"
  );

  drawText("SET OUTPUT", 694, 244, 8, COLORS.muted, "600");
  drawText(`${generator.outputMW} MW`, 906, 244, 11, COLORS.text, "700", "right");

  const sliderX = OUTPUT_SLIDER_BOUNDS.x;
  const sliderY = OUTPUT_SLIDER_BOUNDS.y + OUTPUT_SLIDER_BOUNDS.height / 2;
  const ratio = generator.outputMW / generator.maxOutputMW;
  context.beginPath();
  context.roundRect(sliderX, sliderY - 2, OUTPUT_SLIDER_BOUNDS.width, 4, 2);
  context.fillStyle = "#203743";
  context.fill();
  context.beginPath();
  context.roundRect(sliderX, sliderY - 2, OUTPUT_SLIDER_BOUNDS.width * ratio, 4, 2);
  context.fillStyle = generator.color;
  context.fill();
  context.beginPath();
  context.arc(sliderX + OUTPUT_SLIDER_BOUNDS.width * ratio, sliderY, 7, 0, Math.PI * 2);
  context.fillStyle = COLORS.text;
  context.fill();
  context.strokeStyle = generator.color;
  context.lineWidth = 2;
  context.stroke();

  drawText("0 MW", sliderX, 287, 8, COLORS.muted, "500");
  drawText(`${generator.maxOutputMW} MW MAX`, sliderX + OUTPUT_SLIDER_BOUNDS.width, 287,
    8, COLORS.muted, "500", "right");

  context.strokeStyle = COLORS.border;
  context.beginPath();
  context.moveTo(684, 307);
  context.lineTo(916, 307);
  context.stroke();
  drawText("MAX OUTPUT", 684, 330, 8, COLORS.muted, "600");
  drawText(`${generator.maxOutputMW} MW`, 916, 330, 9, COLORS.text, "600", "right");
  drawText("CURRENT DELIVERY", 684, 358, 8, COLORS.muted, "600");
  drawText(`${getGeneratorOutput(generator)} MW`, 916, 358, 9,
    generator.active ? generator.color : COLORS.muted, "700", "right");
  drawText("DRAG THE SLIDER TO SET OUTPUT", 684, 421, 8, COLORS.cyan, "600");
}

function drawStatusBar() {
  const netCapacityMW = getTotalGenerationMW() - getTotalDemandMW();
  const hasShortfall = netCapacityMW < 0;
  drawPanel(24, 470, 912, 50, "#0c1a24");
  drawText("SYSTEM STATUS", 42, 487, 8, COLORS.muted, "600");
  drawText(hasShortfall ? "CAPACITY SHORTFALL" : "STABLE", 42, 505, 11,
    hasShortfall ? COLORS.amber : COLORS.green, "700");

  context.strokeStyle = COLORS.border;
  context.beginPath();
  context.moveTo(174, 481);
  context.lineTo(174, 509);
  context.moveTo(390, 481);
  context.lineTo(390, 509);
  context.moveTo(608, 481);
  context.lineTo(608, 509);
  context.stroke();

  drawText("TOTAL GENERATED", 194, 487, 8, COLORS.muted, "600");
  drawText(`${getTotalGenerationMW()} MW`, 194, 505, 11, COLORS.text, "700");
  drawText(hasShortfall ? "CAPACITY DEFICIT" : "AVAILABLE CAPACITY", 410, 487, 8, COLORS.muted, "600");
  drawText(`${netCapacityMW} MW`, 410, 505, 11, hasShortfall ? COLORS.amber : COLORS.text, "700");
  drawText("TOTAL DEMAND", 628, 487, 8, COLORS.muted, "600");
  drawText(`${getTotalDemandMW()} MW`, 628, 505, 11, COLORS.text, "700");
  drawText("SHIFT A  ·  08:00", 916, 497, 9, COLORS.muted, "600", "right");
}

function getCanvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) {
    return null;
  }

  return {
    x: (event.clientX - rect.left) * GAME_WIDTH / rect.width,
    y: (event.clientY - rect.top) * GAME_HEIGHT / rect.height
  };
}

function setGeneratorOutputFromPoint(generator, pointX) {
  const ratio = Math.max(0, Math.min(
    1,
    (pointX - OUTPUT_SLIDER_BOUNDS.x) / OUTPUT_SLIDER_BOUNDS.width
  ));
  generator.outputMW = Math.round(generator.maxOutputMW * ratio);
}

function handlePointerDown(event) {
  if (event.pointerType === "mouse" && event.button !== 0) {
    return;
  }

  const point = getCanvasPoint(event);
  if (!point) {
    return;
  }

  const selectedGenerator = getSelectedGenerator();
  if (selectedGenerator && pointInBounds(point.x, point.y, CONTROL_BUTTON_BOUNDS)) {
    selectedGenerator.active = !selectedGenerator.active;
  } else if (selectedGenerator && pointInBounds(point.x, point.y, OUTPUT_SLIDER_BOUNDS)) {
    draggingOutputSlider = true;
    setGeneratorOutputFromPoint(selectedGenerator, point.x);
    canvas.setPointerCapture(event.pointerId);
  } else {
    const clickedGenerator = generators.find(generator =>
      pointInBounds(point.x, point.y, generator.collisionBounds)
    );
    selectedGeneratorId = clickedGenerator ? clickedGenerator.id : null;
  }

  event.preventDefault();
  render();
}

function handlePointerMove(event) {
  if (!draggingOutputSlider) {
    return;
  }

  const point = getCanvasPoint(event);
  const selectedGenerator = getSelectedGenerator();
  if (point && selectedGenerator) {
    setGeneratorOutputFromPoint(selectedGenerator, point.x);
    render();
  }
}

function stopDraggingOutput() {
  draggingOutputSlider = false;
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
canvas.addEventListener("pointerdown", handlePointerDown);
canvas.addEventListener("pointermove", handlePointerMove);
canvas.addEventListener("pointerup", stopDraggingOutput);
canvas.addEventListener("pointercancel", stopDraggingOutput);
resizeCanvas();
window.requestAnimationFrame(gameLoop);
