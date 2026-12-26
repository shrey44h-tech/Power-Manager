"use strict";

const GAME_WIDTH = 960;
const GAME_HEIGHT = 540;
const MAX_DELTA_SECONDS = 0.05;
const TARGET_FRAME_INTERVAL_MS = 1000 / 60;
const MAX_CANVAS_PIXEL_RATIO = 2;
const IMBALANCE_FAILURE_SECONDS = 60;
const BALANCED_LEVEL_POINTS = 100;
const DUAL_TARGET_POINTS_PER_SECOND = 10;
const PRECISION_BONUS_POINTS = 25;
const PEAK_START_DELAY_SECONDS = 30;
const PEAK_BALANCE_DURATION_SECONDS = 20;
const SUCCESS_EFFECT_SECONDS = 1.2;
const HAZARD_WARNING_SECONDS = 2;
const HAZARD_WARNING_STEP_SECONDS = 0.1;
const HAZARD_TRANSFER_EFFICIENCY = 0.92;
const COLLISION_VALIDATION_STEP_SECONDS = 0.05;
const GENERATOR_PULSE_SECONDS = 0.65;
const OUTPUT_STEP_MW = 1;
const GAME_STATES = Object.freeze({
  START: "start",
  PLAYING: "playing",
  PAUSED: "paused",
  COMPLETED: "completed",
  FAILED: "failed"
});
const GAME_STATE_TRANSITIONS = {
  [GAME_STATES.START]: [GAME_STATES.PLAYING],
  [GAME_STATES.PLAYING]: [
    GAME_STATES.PAUSED,
    GAME_STATES.COMPLETED,
    GAME_STATES.FAILED
  ],
  [GAME_STATES.PAUSED]: [GAME_STATES.PLAYING, GAME_STATES.START],
  [GAME_STATES.COMPLETED]: [GAME_STATES.START],
  [GAME_STATES.FAILED]: [GAME_STATES.START]
};
const BEST_SCORE_STORAGE_KEY = "power-manager-best-score";
const COLORS = {
  background: "#07131d",
  panel: "#0d1d29",
  panelRaised: "#122633",
  border: "#1c3543",
  text: "#e7f1f5",
  muted: "#78909c",
  cyan: "#43d9ff",
  green: "#55e6ad",
  amber: "#ffca69",
  red: "#ff7483"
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

function createHazard(id, width, height, pattern) {
  const { type: movementPattern, ...patternSettings } = pattern;
  let initialPosition;
  let pathLength = 0;
  if (movementPattern === "sweep") {
    initialPosition = patternSettings.start;
    pathLength = Math.hypot(
      patternSettings.end.x - patternSettings.start.x,
      patternSettings.end.y - patternSettings.start.y
    );
    if (pathLength === 0 || patternSettings.speed <= 0) {
      throw new Error(`Hazard "${id}" requires a non-zero path and positive speed.`);
    }
  } else if (movementPattern === "orbit") {
    initialPosition = {
      x: patternSettings.center.x
        + Math.cos(patternSettings.phase) * patternSettings.radiusX,
      y: patternSettings.center.y
        + Math.sin(patternSettings.phase) * patternSettings.radiusY
    };
    if (patternSettings.radiusX <= 0
      || patternSettings.radiusY <= 0
      || patternSettings.angularSpeed <= 0) {
      throw new Error(`Hazard "${id}" requires positive orbit radii and angular speed.`);
    }
  } else {
    throw new Error(`Hazard "${id}" has an unsupported movement pattern.`);
  }

  return createGameObject("hazard", initialPosition.x, initialPosition.y, width, height, {
    id,
    active: true,
    initiallyActive: true,
    movementPattern,
    ...patternSettings,
    pathLength,
    pathDistance: 0,
    direction: 1,
    initialPhase: patternSettings.phase || 0,
    initialX: initialPosition.x,
    initialY: initialPosition.y
  });
}

const generators = [
  createGameObject("generator", 44, 225, 136, 60, {
    id: "hydro",
    name: "RIVER HYDRO",
    label: "GENERATOR 01",
    active: false,
    initialOutputMW: 30,
    outputMW: 30,
    normalTargetOutputMW: 32,
    targetOutputMW: 32,
    peakTargetOutputMW: 32,
    maxOutputMW: 32,
    color: COLORS.cyan,
    activationAnimationSeconds: 0,
    activationAnimationColor: COLORS.green
  }),
  createGameObject("generator", 44, 360, 136, 60, {
    id: "wind",
    name: "WIND FARM",
    label: "GENERATOR 02",
    active: false,
    initialOutputMW: 20,
    outputMW: 20,
    normalTargetOutputMW: 22,
    targetOutputMW: 22,
    peakTargetOutputMW: 23,
    maxOutputMW: 30,
    color: COLORS.amber,
    activationAnimationSeconds: 0,
    activationAnimationColor: COLORS.green
  })
];

const storage = createGameObject("storage", 306, 132, 80, 58, {
  name: "BATTERY BANK",
  capacity: "12 MWh"
});

const distributionHub = createGameObject("distribution", 310, 221, 72, 68, {
  id: "city-hub",
  name: "CITY HUB"
});

const consumers = [
  createGameObject("consumer", 500, 120, 140, 56, {
    id: "north",
    name: "NORTH DISTRICT",
    kind: "RESIDENTIAL",
    priorityTarget: "A",
    acceptablePowerRange: { minimumMW: 10, maximumMW: 12 },
    demandMW: 12
  }),
  createGameObject("consumer", 500, 204, 140, 56, {
    id: "east",
    name: "EAST CLINIC",
    kind: "PUBLIC SERVICES",
    priorityTarget: "B",
    acceptablePowerRange: { minimumMW: 8, maximumMW: 10 },
    demandMW: 10
  }),
  createGameObject("consumer", 500, 288, 140, 56, {
    id: "south",
    name: "SOUTH QUARTER",
    kind: "COMMERCIAL",
    demandMW: 18
  }),
  createGameObject("consumer", 500, 372, 140, 56, {
    id: "west",
    name: "WEST INDUSTRIAL",
    kind: "INDUSTRIAL",
    demandMW: 14
  })
];

const priorityTargets = consumers.filter(consumer => consumer.priorityTarget);
let totalDemandMW = consumers.reduce((total, consumer) => total + consumer.demandMW, 0);

const LEVEL_CONFIGURATIONS = [
  {
    difficulty: "EASY",
    generators: {
      hydro: { normalTargetMW: 32, peakTargetMW: 32, maxOutputMW: 32 },
      wind: { normalTargetMW: 22, peakTargetMW: 23, maxOutputMW: 30 }
    },
    consumers: {
      north: {
        normalDemandMW: 12,
        peakDemandMW: 13,
        normalRange: { minimumMW: 10, maximumMW: 12 },
        peakRange: { minimumMW: 11, maximumMW: 13 }
      },
      east: {
        normalDemandMW: 10,
        peakDemandMW: 10,
        normalRange: { minimumMW: 8, maximumMW: 10 },
        peakRange: { minimumMW: 9, maximumMW: 10 }
      },
      south: { normalDemandMW: 18, peakDemandMW: 18 },
      west: { normalDemandMW: 14, peakDemandMW: 14 }
    }
  },
  {
    difficulty: "EASY",
    generators: {
      hydro: { normalTargetMW: 32, peakTargetMW: 32, maxOutputMW: 32 },
      wind: { normalTargetMW: 23, peakTargetMW: 24, maxOutputMW: 31 }
    },
    consumers: {
      north: {
        normalDemandMW: 13,
        peakDemandMW: 13,
        normalRange: { minimumMW: 11, maximumMW: 13 },
        peakRange: { minimumMW: 12, maximumMW: 13 }
      },
      east: {
        normalDemandMW: 10,
        peakDemandMW: 10,
        normalRange: { minimumMW: 9, maximumMW: 10 },
        peakRange: { minimumMW: 9, maximumMW: 10 }
      },
      south: { normalDemandMW: 18, peakDemandMW: 19 },
      west: { normalDemandMW: 14, peakDemandMW: 14 }
    }
  }
];

const JUNCTION_ID = "distribution-junction";
const connections = [
  {
    id: "hydro-feed",
    from: "hydro",
    to: distributionHub.id,
    points: [[180, 255], [310, 255]],
    color: COLORS.amber,
    blocked: false
  },
  {
    id: "wind-feed",
    from: "wind",
    to: distributionHub.id,
    points: [[180, 390], [230, 390], [230, 280], [310, 255]],
    color: COLORS.cyan,
    blocked: false
  },
  {
    id: "hub-trunk",
    warningLabel: "MAIN TRUNK",
    from: distributionHub.id,
    to: JUNCTION_ID,
    points: [[382, 255], [430, 255]],
    color: COLORS.cyan,
    blocked: false
  },
  {
    id: "north-feed",
    from: JUNCTION_ID,
    to: "north",
    points: [[430, 255], [430, 148], [500, 148]],
    color: COLORS.cyan,
    blocked: false
  },
  {
    id: "east-feed",
    from: JUNCTION_ID,
    to: "east",
    points: [[430, 255], [500, 232]],
    color: COLORS.cyan,
    blocked: true,
    initiallyBlocked: true
  },
  {
    id: "south-feed",
    warningLabel: "SOUTH FEED",
    from: JUNCTION_ID,
    to: "south",
    points: [[430, 255], [430, 316], [500, 316]],
    color: COLORS.cyan,
    blocked: false
  },
  {
    id: "west-feed",
    from: JUNCTION_ID,
    to: "west",
    points: [[430, 255], [430, 400], [500, 400]],
    color: COLORS.cyan,
    blocked: false
  }
];

function getPolylineMetrics(points) {
  const segments = [];
  let length = 0;
  let minimumX = Infinity;
  let minimumY = Infinity;
  let maximumX = -Infinity;
  let maximumY = -Infinity;

  for (const [x, y] of points) {
    minimumX = Math.min(minimumX, x);
    minimumY = Math.min(minimumY, y);
    maximumX = Math.max(maximumX, x);
    maximumY = Math.max(maximumY, y);
  }

  for (let index = 1; index < points.length; index += 1) {
    const start = points[index - 1];
    const end = points[index];
    const segmentLength = Math.hypot(end[0] - start[0], end[1] - start[1]);
    segments.push({
      start,
      end,
      length: segmentLength,
      startDistance: length,
      minimumX: Math.min(start[0], end[0]),
      minimumY: Math.min(start[1], end[1]),
      maximumX: Math.max(start[0], end[0]),
      maximumY: Math.max(start[1], end[1])
    });
    length += segmentLength;
  }

  return {
    points,
    segments,
    length,
    bounds: { minimumX, minimumY, maximumX, maximumY }
  };
}

const connectionsById = new Map();
const connectionsByFrom = new Map();
for (const connection of connections) {
  connection.pathMetrics = getPolylineMetrics(connection.points);
  connectionsById.set(connection.id, connection);
  if (!connectionsByFrom.has(connection.from)) {
    connectionsByFrom.set(connection.from, []);
  }
  connectionsByFrom.get(connection.from).push(connection);
}

const hazards = [
  createHazard("storm-sweep", 18, 18, {
    type: "sweep",
    start: { x: 396, y: 220 },
    end: { x: 396, y: 280 },
    speed: 30,
    warningConnectionIds: ["hub-trunk"],
    color: COLORS.red
  }),
  createHazard("magnetic-orbit", 18, 18, {
    type: "orbit",
    center: { x: 454, y: 316 },
    radiusX: 16,
    radiusY: 26,
    angularSpeed: 1.1,
    phase: 0,
    warningConnectionIds: ["south-feed"],
    color: COLORS.amber
  })
];

const obstacles = [
  createGameObject("obstacle", 268, 198, 28, 28, {
    id: "north-cooling-tower",
    kind: "COOLING TOWER"
  }),
  createGameObject("obstacle", 268, 300, 30, 28, {
    id: "south-rocks",
    kind: "ROCK FORMATION"
  }),
  createGameObject("obstacle", 456, 196, 28, 28, {
    id: "east-tower",
    kind: "RESTRICTED TOWER"
  })
];

const interactiveObjects = [
  ...generators,
  storage,
  distributionHub,
  ...consumers
];

function boundsOverlap(first, second) {
  return first.x < second.x + second.width
    && first.x + first.width > second.x
    && first.y < second.y + second.height
    && first.y + first.height > second.y;
}

function getHazardMovementBounds(hazard) {
  if (hazard.movementPattern === "sweep") {
    return {
      x: Math.min(hazard.start.x, hazard.end.x),
      y: Math.min(hazard.start.y, hazard.end.y),
      width: Math.abs(hazard.end.x - hazard.start.x) + hazard.width,
      height: Math.abs(hazard.end.y - hazard.start.y) + hazard.height
    };
  }
  return {
    x: hazard.center.x - hazard.radiusX,
    y: hazard.center.y - hazard.radiusY,
    width: hazard.radiusX * 2 + hazard.width,
    height: hazard.radiusY * 2 + hazard.height
  };
}

function hazardPeriodSeconds(hazard) {
  return hazard.movementPattern === "sweep"
    ? 2 * hazard.pathLength / hazard.speed
    : Math.PI * 2 / hazard.angularSpeed;
}

function hazardIntersectsConnectionDuringCycle(hazard, connection) {
  const periodSeconds = hazardPeriodSeconds(hazard);
  const stepCount = Math.ceil(periodSeconds / COLLISION_VALIDATION_STEP_SECONDS);
  for (let step = 0; step <= stepCount; step += 1) {
    const elapsedSeconds = Math.min(
      step * COLLISION_VALIDATION_STEP_SECONDS,
      periodSeconds
    );
    const position = getHazardPositionAfter(hazard, elapsedSeconds);
    if (connectionIntersectsBounds(
      connection,
      getHazardCollisionBounds(hazard, position)
    )) {
      return true;
    }
  }
  return false;
}

function validateSceneGeometry() {
  const sceneObjects = [...interactiveObjects, ...obstacles];
  for (const object of sceneObjects) {
    if (object.x < 0 || object.y < 0
      || object.x + object.width > GAME_WIDTH
      || object.y + object.height > GAME_HEIGHT) {
      throw new Error(`Object "${object.id || object.name}" extends beyond the game screen.`);
    }
  }

  for (let firstIndex = 0; firstIndex < sceneObjects.length; firstIndex += 1) {
    for (let secondIndex = firstIndex + 1;
      secondIndex < sceneObjects.length;
      secondIndex += 1) {
      const first = sceneObjects[firstIndex];
      const second = sceneObjects[secondIndex];
      if (boundsOverlap(first.collisionBounds, second.collisionBounds)) {
        throw new Error(
          `Object "${first.id || first.name}" overlaps "${second.id || second.name}".`
        );
      }
    }
  }

  const hazardMovementBounds = [];
  for (const hazard of hazards) {
    const movementBounds = getHazardMovementBounds(hazard);
    if (movementBounds.x < 0 || movementBounds.y < 0
      || movementBounds.x + movementBounds.width > GAME_WIDTH
      || movementBounds.y + movementBounds.height > GAME_HEIGHT) {
      throw new Error(`Hazard "${hazard.id}" moves beyond the game screen.`);
    }

    for (const object of sceneObjects) {
      if (boundsOverlap(movementBounds, object.collisionBounds)) {
        throw new Error(
          `Hazard "${hazard.id}" can overlap "${object.id || object.name}".`
        );
      }
    }
    hazardMovementBounds.push({ hazard, bounds: movementBounds });
  }

  for (let firstIndex = 0; firstIndex < hazardMovementBounds.length; firstIndex += 1) {
    for (let secondIndex = firstIndex + 1;
      secondIndex < hazardMovementBounds.length;
      secondIndex += 1) {
      const first = hazardMovementBounds[firstIndex];
      const second = hazardMovementBounds[secondIndex];
      if (boundsOverlap(first.bounds, second.bounds)) {
        throw new Error(`Hazards "${first.hazard.id}" and "${second.hazard.id}" may overlap.`);
      }
    }
  }

  const nodeIds = new Set([
    ...generators.map(generator => generator.id),
    distributionHub.id,
    JUNCTION_ID,
    ...consumers.map(consumer => consumer.id)
  ]);
  const connectionIds = new Set();
  for (const connection of connections) {
    if (connectionIds.has(connection.id)) {
      throw new Error(`Duplicate connection id "${connection.id}".`);
    }
    connectionIds.add(connection.id);

    if (!nodeIds.has(connection.from) || !nodeIds.has(connection.to)
      || !Array.isArray(connection.points) || connection.points.length < 2) {
      throw new Error(`Connection "${connection.id}" has invalid endpoints.`);
    }
    for (const point of connection.points) {
      if (!Array.isArray(point) || point.length < 2
        || !Number.isFinite(point[0]) || !Number.isFinite(point[1])
        || point[0] < 0 || point[0] > GAME_WIDTH
        || point[1] < 0 || point[1] > GAME_HEIGHT) {
        throw new Error(`Connection "${connection.id}" has an invalid point.`);
      }
    }

    for (const object of sceneObjects) {
      if (object.id !== connection.from && object.id !== connection.to
        && connectionIntersectsBounds(connection, object.collisionBounds)) {
        throw new Error(
          `Connection "${connection.id}" intersects "${object.id || object.name}".`
        );
      }
    }
  }

  for (const hazard of hazards) {
    if (!Array.isArray(hazard.warningConnectionIds)
      || hazard.warningConnectionIds.length === 0) {
      throw new Error(`Hazard "${hazard.id}" has no warning connections.`);
    }
    const warningConnectionIds = new Set(hazard.warningConnectionIds);
    for (const connectionId of warningConnectionIds) {
      const connection = connections.find(candidate => candidate.id === connectionId);
      if (!connection || !connection.warningLabel) {
        throw new Error(
          `Hazard "${hazard.id}" references an invalid warning connection "${connectionId}".`
        );
      }
    }
    for (const connection of connections) {
      const intersectsDuringCycle = hazardIntersectsConnectionDuringCycle(hazard, connection);
      if (intersectsDuringCycle !== warningConnectionIds.has(connection.id)) {
        throw new Error(
          `Hazard "${hazard.id}" has invalid connection coverage for "${connection.id}".`
        );
      }
    }
  }
}

validateSceneGeometry();

const obstacleBlockedConnectionIds = new Set();
const hazardsByConnection = new Map(
  connections.map(connection => [connection.id, []])
);
for (const connection of connections) {
  if (obstacles.some(obstacle => connectionIntersectsObstacle(connection, obstacle))) {
    obstacleBlockedConnectionIds.add(connection.id);
  }
}
for (const hazard of hazards) {
  hazard.warningConnections = hazard.warningConnectionIds.map(connectionId => {
    const connection = connectionsById.get(connectionId);
    if (!connection) {
      throw new Error(`Hazard "${hazard.id}" references an unknown connection.`);
    }
    hazardsByConnection.get(connectionId).push(hazard);
    return connection;
  });
}

const CONTROL_BUTTON_BOUNDS = { x: 682, y: 180, width: 236, height: 40 };
const OUTPUT_DECREMENT_BOUNDS = { x: 694, y: 258, width: 24, height: 20 };
const OUTPUT_SLIDER_BOUNDS = { x: 734, y: 258, width: 130, height: 20 };
const OUTPUT_INCREMENT_BOUNDS = { x: 880, y: 258, width: 24, height: 20 };
const PAUSE_BUTTON_BOUNDS = { x: 747, y: 22, width: 58, height: 32 };
const PRIMARY_OVERLAY_BUTTON_BOUNDS = { x: 370, y: 320, width: 220, height: 46 };
const SECONDARY_OVERLAY_BUTTON_BOUNDS = { x: 370, y: 374, width: 220, height: 38 };
let selectedGeneratorId = null;
let draggingOutputSlider = false;
let currentLevel = 1;
let gameState = GAME_STATES.START;
let imbalanceTimerStarted = false;
let imbalanceSeconds = 0;
let currentScore = 0;
let peakHourActive = false;
let peakCountdownSeconds = PEAK_START_DELAY_SECONDS;
let peakBalanceSecondsRemaining = PEAK_BALANCE_DURATION_SECONDS;
let successEffectSecondsRemaining = 0;
let scorePersistenceAvailable = true;
let dualTargetStreakSeconds = 0;
let longestDualTargetStreakSeconds = 0;
let rewardedTargetStreakSeconds = 0;
let precisionBonusAwarded = false;
let precisionBonusCount = 0;
let balanceCompletions = 0;
let animationTime = 0;
let previousPowerFlowActive = false;
let previousGridWarning = null;
let audioContext = null;
let outputAtDragStart = null;
let needsRender = true;
let lastDistribution;

function loadBestScore() {
  try {
    const savedScore = window.localStorage.getItem(BEST_SCORE_STORAGE_KEY);
    if (savedScore === null) {
      return 0;
    }

    const parsedScore = Number(savedScore);
    if (!/^\d+$/.test(savedScore) || !Number.isSafeInteger(parsedScore)) {
      console.error("Saved best score is invalid; ignoring it.");
      return 0;
    }
    return parsedScore;
  } catch (error) {
    scorePersistenceAvailable = false;
    console.error("Unable to load the saved best score.", error);
    return 0;
  }
}

let bestScore = loadBestScore();

function persistBestScore() {
  if (!scorePersistenceAvailable) {
    return;
  }
  try {
    window.localStorage.setItem(BEST_SCORE_STORAGE_KEY, String(bestScore));
  } catch (error) {
    scorePersistenceAvailable = false;
    console.error("Unable to save the best score.", error);
  }
}

function awardPoints(points) {
  currentScore += points;
  if (currentScore > bestScore) {
    bestScore = currentScore;
    persistBestScore();
  }
}

function getCurrentLevelConfiguration() {
  const configuration = LEVEL_CONFIGURATIONS[currentLevel - 1];
  if (!configuration) {
    throw new Error(`No configuration is defined for level ${currentLevel}.`);
  }
  return configuration;
}

function setPeakHourActive(active) {
  const configuration = getCurrentLevelConfiguration();
  peakHourActive = active;
  for (const generator of generators) {
    const levelGenerator = configuration.generators[generator.id];
    if (!levelGenerator) {
      throw new Error(`Level ${currentLevel} has no configuration for "${generator.id}".`);
    }
    generator.normalTargetOutputMW = levelGenerator.normalTargetMW;
    generator.peakTargetOutputMW = levelGenerator.peakTargetMW;
    generator.maxOutputMW = levelGenerator.maxOutputMW;
    generator.targetOutputMW = active
      ? levelGenerator.peakTargetMW
      : levelGenerator.normalTargetMW;
  }
  for (const consumer of consumers) {
    const levelConsumer = configuration.consumers[consumer.id];
    if (!levelConsumer) {
      throw new Error(`Level ${currentLevel} has no configuration for "${consumer.id}".`);
    }
    consumer.demandMW = active
      ? levelConsumer.peakDemandMW
      : levelConsumer.normalDemandMW;
    const acceptablePowerRange = active
      ? levelConsumer.peakRange
      : levelConsumer.normalRange;
    if (acceptablePowerRange) {
      consumer.acceptablePowerRange = { ...acceptablePowerRange };
    }
  }
  totalDemandMW = consumers.reduce((total, consumer) => total + consumer.demandMW, 0);
  if (active) {
    peakBalanceSecondsRemaining = PEAK_BALANCE_DURATION_SECONDS;
  }
}

function updatePeakSchedule(deltaSeconds) {
  if (peakHourActive) {
    return false;
  }
  const secondsUntilPeak = peakCountdownSeconds - deltaSeconds;
  peakCountdownSeconds = secondsUntilPeak <= 1e-6 ? 0 : secondsUntilPeak;
  if (peakCountdownSeconds === 0) {
    setPeakHourActive(true);
    return true;
  }
  return false;
}

function transitionGameState(nextState) {
  if (nextState === gameState) {
    return;
  }
  const allowedTransitions = GAME_STATE_TRANSITIONS[gameState];
  if (!allowedTransitions || !allowedTransitions.includes(nextState)) {
    throw new Error(`Invalid game-state transition: ${gameState} -> ${nextState}.`);
  }
  if (nextState === GAME_STATES.PAUSED) {
    draggingOutputSlider = false;
    outputAtDragStart = null;
  }
  gameState = nextState;
  needsRender = true;
}

const canvas = document.querySelector("#game-canvas");
const context = canvas.getContext("2d");
let backgroundGradient;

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

  const pixelRatio = getCanvasPixelRatio(scale);
  canvas.width = Math.round(GAME_WIDTH * pixelRatio);
  canvas.height = Math.round(GAME_HEIGHT * pixelRatio);
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  backgroundGradient = context.createLinearGradient(0, 0, GAME_WIDTH, GAME_HEIGHT);
  backgroundGradient.addColorStop(0, "#0a1a26");
  backgroundGradient.addColorStop(1, COLORS.background);
  needsRender = true;
}

function getCanvasPixelRatio(scale, devicePixelRatio = window.devicePixelRatio || 1) {
  return Math.min(scale * devicePixelRatio, MAX_CANVAS_PIXEL_RATIO);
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
    return { label: "OFFLINE", shortLabel: "OFF", color: COLORS.muted };
  }

  if (generator.outputMW === 0) {
    return { label: "STANDBY", shortLabel: "IDLE", color: COLORS.amber };
  }

  return { label: "GENERATING", shortLabel: "RUN", color: COLORS.green };
}

function getGeneratorTargetStatus(generator) {
  if (!generator.active) {
    return { label: "OFFLINE", color: COLORS.muted };
  }
  if (generator.outputMW === generator.targetOutputMW) {
    return { label: "ON TARGET", color: COLORS.green };
  }
  if (generator.outputMW < generator.targetOutputMW) {
    return { label: "LOW", color: COLORS.red };
  }
  return { label: "HIGH", color: COLORS.amber };
}

function getTotalGenerationMW() {
  return generators.reduce((total, generator) => total + getGeneratorOutput(generator), 0);
}

function getTotalDemandMW() {
  return totalDemandMW;
}

function formatMW(value) {
  const roundedValue = Math.round(value * 10) / 10;
  return Number.isInteger(roundedValue)
    ? `${roundedValue}`
    : roundedValue.toFixed(1);
}

function getGeneratorSetpointCount() {
  return generators.filter(generator =>
    generator.active && generator.outputMW === generator.targetOutputMW
  ).length;
}

function areGeneratorSetpointsOnTarget() {
  return generators.length > 0 && getGeneratorSetpointCount() === generators.length;
}

function getPriorityTargets() {
  return priorityTargets;
}

function getPriorityTargetStatus(consumer, distribution) {
  const delivery = distribution.deliveryByConsumer[consumer.id];
  const range = consumer.acceptablePowerRange;
  const inRange = delivery.deliveredMW >= range.minimumMW
    && delivery.deliveredMW <= range.maximumMW;
  return {
    inRange,
    label: inRange
      ? "IN RANGE"
      : delivery.blocked
        ? "BLOCKED"
        : delivery.deliveredMW < range.minimumMW
          ? "LOW"
          : "HIGH",
    deliveredMW: delivery.deliveredMW,
    minimumMW: range.minimumMW,
    maximumMW: range.maximumMW,
    color: inRange
      ? COLORS.green
      : delivery.blocked || delivery.deliveredMW < range.minimumMW
        ? COLORS.red
        : COLORS.amber
  };
}

function getPriorityTargetCount(distribution) {
  let count = 0;
  for (const consumer of priorityTargets) {
    if (getPriorityTargetStatus(consumer, distribution).inRange) {
      count += 1;
    }
  }
  return count;
}

function arePriorityTargetsInRange(distribution) {
  const targets = getPriorityTargets();
  return targets.length === 2 && getPriorityTargetCount(distribution) === targets.length;
}

function isGridBalanced(distribution) {
  const demandMW = getTotalDemandMW();
  return distribution.totalDeliveredMW >= demandMW
    && getTotalGenerationMW() === demandMW
    && arePriorityTargetsInRange(distribution)
    && areGeneratorSetpointsOnTarget();
}

function updatePerformance(deltaSeconds, distribution) {
  if (arePriorityTargetsInRange(distribution)) {
    dualTargetStreakSeconds += deltaSeconds;
    longestDualTargetStreakSeconds = Math.max(
      longestDualTargetStreakSeconds,
      dualTargetStreakSeconds
    );
    const earnedWholeSeconds = Math.floor(dualTargetStreakSeconds + 1e-9);
    const newlyEarnedSeconds = earnedWholeSeconds - rewardedTargetStreakSeconds;
    if (newlyEarnedSeconds > 0) {
      awardPoints(newlyEarnedSeconds * DUAL_TARGET_POINTS_PER_SECOND);
      rewardedTargetStreakSeconds = earnedWholeSeconds;
    }
  } else {
    dualTargetStreakSeconds = 0;
    rewardedTargetStreakSeconds = 0;
  }

  const levelGenerators = getCurrentLevelConfiguration().generators;
  const normalGenerationMW = generators.reduce((total, generator) =>
    total + levelGenerators[generator.id].normalTargetMW, 0);
  const preciseGeneration = getTotalGenerationMW() === normalGenerationMW
    && generators.every(generator =>
      generator.active
      && generator.outputMW === levelGenerators[generator.id].normalTargetMW
    );
  if (!precisionBonusAwarded && preciseGeneration) {
    precisionBonusAwarded = true;
    precisionBonusCount += 1;
    awardPoints(PRECISION_BONUS_POINTS);
  }
}

function playFeedbackTone(frequency, duration, type = "sine", offset = 0, volume = 0.045) {
  const now = audioContext.currentTime + offset;
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.start(now);
  oscillator.stop(now + duration);
}

function playFeedbackSequence(notes) {
  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextConstructor) {
    return;
  }

  try {
    if (!audioContext) {
      audioContext = new AudioContextConstructor();
    }
    const playNotes = () => {
      for (const note of notes) {
        playFeedbackTone(
          note.frequency,
          note.duration,
          note.type,
          note.offset,
          note.volume
        );
      }
    };
    if (audioContext.state === "suspended") {
      audioContext.resume()
        .then(playNotes)
        .catch(error => console.error("Unable to resume game audio.", error));
      return;
    }

    playNotes();
  } catch (error) {
    console.error("Unable to play game audio feedback.", error);
  }
}

function playFeedbackSound(frequency, duration = 0.14) {
  playFeedbackSequence([{ frequency, duration }]);
}

function playGeneratorActivationSound(active) {
  playFeedbackSequence(active
    ? [
      { frequency: 440, duration: 0.09, type: "triangle", volume: 0.035 },
      { frequency: 680, duration: 0.16, offset: 0.08, volume: 0.04 }
    ]
    : [
      { frequency: 390, duration: 0.09, type: "triangle", volume: 0.035 },
      { frequency: 250, duration: 0.18, offset: 0.08, volume: 0.04 }
    ]);
}

function playDistributionSound(energized, startOffset = 0) {
  playFeedbackSequence(energized
    ? [
      {
        frequency: 560,
        duration: 0.07,
        type: "triangle",
        offset: startOffset,
        volume: 0.025
      },
      {
        frequency: 820,
        duration: 0.13,
        offset: startOffset + 0.07,
        volume: 0.025
      }
    ]
    : [
      {
        frequency: 420,
        duration: 0.08,
        type: "triangle",
        offset: startOffset,
        volume: 0.025
      },
      {
        frequency: 310,
        duration: 0.12,
        offset: startOffset + 0.08,
        volume: 0.025
      }
    ]);
}

function playGridWarningSound(status) {
  const notes = status === "OVERLOADED"
    ? [
      {
        frequency: 720,
        duration: 0.1,
        type: "triangle",
        offset: 0.25,
        volume: 0.025
      },
      { frequency: 520, duration: 0.14, offset: 0.38, volume: 0.025 }
    ]
    : [
      {
        frequency: 410,
        duration: 0.12,
        type: "triangle",
        offset: 0.25,
        volume: 0.025
      },
      { frequency: 330, duration: 0.15, offset: 0.39, volume: 0.025 }
    ];
  playFeedbackSequence(notes);
}

function playLevelCompletionSound() {
  playFeedbackSequence([
    { frequency: 660, duration: 0.1, type: "triangle", volume: 0.04 },
    { frequency: 820, duration: 0.12, offset: 0.11, volume: 0.04 },
    { frequency: 1040, duration: 0.24, offset: 0.24, volume: 0.045 }
  ]);
}

function playLevelFailureSound() {
  playFeedbackSequence([
    { frequency: 360, duration: 0.15, type: "triangle", volume: 0.04 },
    { frequency: 260, duration: 0.18, offset: 0.15, volume: 0.04 },
    { frequency: 180, duration: 0.28, offset: 0.33, volume: 0.045 }
  ]);
}

function segmentIntersectsBounds(start, end, bounds) {
  const deltaX = end[0] - start[0];
  const deltaY = end[1] - start[1];
  const p = [-deltaX, deltaX, -deltaY, deltaY];
  const q = [
    start[0] - bounds.x,
    bounds.x + bounds.width - start[0],
    start[1] - bounds.y,
    bounds.y + bounds.height - start[1]
  ];
  let minimum = 0;
  let maximum = 1;

  for (let index = 0; index < p.length; index += 1) {
    if (p[index] === 0) {
      if (q[index] < 0) {
        return false;
      }
      continue;
    }

    const ratio = q[index] / p[index];
    if (p[index] < 0) {
      minimum = Math.max(minimum, ratio);
    } else {
      maximum = Math.min(maximum, ratio);
    }
    if (minimum > maximum) {
      return false;
    }
  }

  return true;
}

function connectionIntersectsBounds(connection, bounds) {
  const metrics = connection.pathMetrics;
  if (bounds.x > metrics.bounds.maximumX
    || bounds.x + bounds.width < metrics.bounds.minimumX
    || bounds.y > metrics.bounds.maximumY
    || bounds.y + bounds.height < metrics.bounds.minimumY) {
    return false;
  }

  for (const segment of metrics.segments) {
    if (bounds.x > segment.maximumX
      || bounds.x + bounds.width < segment.minimumX
      || bounds.y > segment.maximumY
      || bounds.y + bounds.height < segment.minimumY) {
      continue;
    }
    if (segmentIntersectsBounds(
      segment.start,
      segment.end,
      bounds
    )) {
      return true;
    }
  }
  return false;
}

function connectionIntersectsObstacle(connection, obstacle) {
  return connectionIntersectsBounds(connection, obstacle.collisionBounds);
}

function isConnectionBlocked(connection) {
  return connection.blocked
    || obstacleBlockedConnectionIds.has(connection.id);
}

function isConnectionAffectedByHazard(connection) {
  for (const hazard of hazardsByConnection.get(connection.id)) {
    if (hazard.active && connectionIntersectsBounds(connection, hazard.collisionBounds)) {
      return true;
    }
  }
  return false;
}

function getConnectionCollisionStates() {
  const states = new Map();
  for (const connection of connections) {
    const blocked = isConnectionBlocked(connection);
    states.set(connection.id, {
      blocked,
      interfered: !blocked && isConnectionAffectedByHazard(connection)
    });
  }
  return states;
}

function getHazardPositionAfter(hazard, elapsedSeconds) {
  if (hazard.movementPattern === "sweep") {
    let pathDistance = hazard.pathDistance;
    let direction = hazard.direction;
    let remainingDistance = hazard.speed * elapsedSeconds;
    while (remainingDistance > 0) {
      const distanceToEnd = direction > 0
        ? hazard.pathLength - pathDistance
        : pathDistance;
      const distance = Math.min(remainingDistance, distanceToEnd);
      pathDistance += direction * distance;
      remainingDistance -= distance;
      if (distance === distanceToEnd) {
        direction *= -1;
      }
    }

    const progress = pathDistance / hazard.pathLength;
    return {
      x: hazard.start.x + (hazard.end.x - hazard.start.x) * progress,
      y: hazard.start.y + (hazard.end.y - hazard.start.y) * progress
    };
  }
  if (hazard.movementPattern === "orbit") {
    const phase = (hazard.phase + hazard.angularSpeed * elapsedSeconds)
      % (Math.PI * 2);
    return {
      x: hazard.center.x + Math.cos(phase) * hazard.radiusX,
      y: hazard.center.y + Math.sin(phase) * hazard.radiusY
    };
  }

  throw new Error(`Hazard "${hazard.id}" has an unsupported movement pattern.`);
}

function getHazardCollisionBounds(hazard, position) {
  return {
    x: position.x + 4,
    y: position.y + 4,
    width: hazard.width - 8,
    height: hazard.height - 8
  };
}

function getHazardImpactTime(hazard, connection) {
  const stepCount = Math.ceil(HAZARD_WARNING_SECONDS / HAZARD_WARNING_STEP_SECONDS);
  for (let step = 1; step <= stepCount; step += 1) {
    const elapsedSeconds = Math.min(
      step * HAZARD_WARNING_STEP_SECONDS,
      HAZARD_WARNING_SECONDS
    );
    const position = getHazardPositionAfter(hazard, elapsedSeconds);
    if (connectionIntersectsBounds(
      connection,
      getHazardCollisionBounds(hazard, position)
    )) {
      return elapsedSeconds;
    }
  }
  return null;
}

function getHazardWarnings(connectionStates) {
  const warnings = new Map();
  for (const hazard of hazards) {
    if (!hazard.active) {
      continue;
    }

    for (const connection of hazard.warningConnections) {
      const connectionState = connectionStates.get(connection.id);
      if (connectionState.blocked || connectionState.interfered) {
        continue;
      }

      const secondsUntilImpact = getHazardImpactTime(hazard, connection);
      if (secondsUntilImpact === null) {
        continue;
      }

      const currentWarning = warnings.get(connection.id);
      if (!currentWarning || secondsUntilImpact < currentWarning.secondsUntilImpact) {
        warnings.set(connection.id, {
          connection,
          secondsUntilImpact
        });
      }
    }
  }
  return warnings;
}

function updateHazards(deltaSeconds) {
  for (const hazard of hazards) {
    if (!hazard.active) {
      continue;
    }

    if (hazard.movementPattern === "sweep") {
      let remainingDistance = hazard.speed * deltaSeconds;
      while (remainingDistance > 0) {
        const distanceToEnd = hazard.direction > 0
          ? hazard.pathLength - hazard.pathDistance
          : hazard.pathDistance;
        const distance = Math.min(remainingDistance, distanceToEnd);
        hazard.pathDistance += hazard.direction * distance;
        remainingDistance -= distance;
        if (distance === distanceToEnd) {
          hazard.direction *= -1;
        }
      }

      const progress = hazard.pathDistance / hazard.pathLength;
      hazard.x = hazard.start.x + (hazard.end.x - hazard.start.x) * progress;
      hazard.y = hazard.start.y + (hazard.end.y - hazard.start.y) * progress;
    } else if (hazard.movementPattern === "orbit") {
      hazard.phase = (hazard.phase + hazard.angularSpeed * deltaSeconds) % (Math.PI * 2);
      hazard.x = hazard.center.x + Math.cos(hazard.phase) * hazard.radiusX;
      hazard.y = hazard.center.y + Math.sin(hazard.phase) * hazard.radiusY;
    } else {
      throw new Error(`Hazard "${hazard.id}" has an unsupported movement pattern.`);
    }

    hazard.collisionBounds.x = hazard.x + 4;
    hazard.collisionBounds.y = hazard.y + 4;
  }
}

function findUnblockedPaths(from, connectionStates) {
  const paths = new Map([[from, []]]);
  const pending = [from];

  for (let index = 0; index < pending.length; index += 1) {
    const node = pending[index];
    const outgoingConnections = connectionsByFrom.get(node);
    if (!outgoingConnections) {
      continue;
    }
    for (const connection of outgoingConnections) {
      if (connectionStates.get(connection.id).blocked
        || paths.has(connection.to)) {
        continue;
      }

      paths.set(connection.to, [...paths.get(node), connection]);
      pending.push(connection.to);
    }
  }

  return paths;
}

function calculateDistribution() {
  const connectionStates = getConnectionCollisionStates();
  const sources = generators.map(generator => ({
    generator,
    remainingMW: getGeneratorOutput(generator)
  }));
  const pathsBySource = sources.map(source =>
    findUnblockedPaths(source.generator.id, connectionStates)
  );
  const deliveryByConsumer = {};
  const flowByConnection = {};
  let totalDeliveredMW = 0;

  for (const connection of connections) {
    flowByConnection[connection.id] = 0;
  }

  for (const consumer of consumers) {
    const routes = sources.map((source, sourceIndex) => ({
      source,
      path: pathsBySource[sourceIndex].get(consumer.id) || null
    }));
    const hasRoute = routes.some(route => route.path !== null);
    let unservedMW = consumer.demandMW;

    if (hasRoute) {
      for (const route of routes) {
        if (!route.path || route.source.remainingMW === 0 || unservedMW === 0) {
          continue;
        }

        const transferEfficiency = route.path.reduce((efficiency, connection) =>
          efficiency * (connectionStates.get(connection.id).interfered
            ? HAZARD_TRANSFER_EFFICIENCY
            : 1), 1);
        const generatedMW = Math.min(
          route.source.remainingMW,
          unservedMW / transferEfficiency
        );
        const deliveredMW = Math.min(
          unservedMW,
          Math.floor(generatedMW * transferEfficiency * 10 + 1e-9) / 10
        );
        const consumedMW = Math.min(route.source.remainingMW, deliveredMW / transferEfficiency);
        route.source.remainingMW = Math.max(0, route.source.remainingMW - consumedMW);
        unservedMW = Math.max(0, Math.round((unservedMW - deliveredMW) * 10) / 10);
        for (const connection of route.path) {
          flowByConnection[connection.id] += deliveredMW;
        }
      }
    }

    const deliveredMW = consumer.demandMW - unservedMW;
    deliveryByConsumer[consumer.id] = {
      deliveredMW,
      unservedMW,
      blocked: !hasRoute
    };
    totalDeliveredMW += deliveredMW;
  }

  return {
    deliveryByConsumer,
    flowByConnection,
    connectionStates,
    totalDeliveredMW: Math.round(totalDeliveredMW * 10) / 10
  };
}

function getGridStatus(distribution) {
  const balanceMW = getTotalGenerationMW() - getTotalDemandMW();
  if (distribution.totalDeliveredMW < getTotalDemandMW()) {
    return { label: "UNDERPOWERED", color: COLORS.red, balanceMW };
  }
  if (balanceMW > 0) {
    return { label: "OVERLOADED", color: COLORS.amber, balanceMW };
  }
  if (balanceMW < 0) {
    return { label: "UNDERPOWERED", color: COLORS.red, balanceMW };
  }
  if (!areGeneratorSetpointsOnTarget()) {
    return { label: "SETPOINT MISMATCH", color: COLORS.amber, balanceMW };
  }
  return { label: "BALANCED", color: COLORS.green, balanceMW };
}

function updateGridWarningAudio(distribution) {
  const status = gameState === GAME_STATES.PLAYING && imbalanceTimerStarted
    ? getGridStatus(distribution).label
    : null;
  const warning = status === "UNDERPOWERED" || status === "OVERLOADED"
    ? status
    : null;
  if (warning && warning !== previousGridWarning) {
    playGridWarningSound(warning);
  }
  previousGridWarning = warning;
}

function updateDistributionAudio(distribution) {
  const powerFlowActive = Object.values(distribution.flowByConnection)
    .some(flowMW => flowMW > 0);
  if (powerFlowActive && !previousPowerFlowActive) {
    playDistributionSound(true, 0.58);
  }
  previousPowerFlowActive = powerFlowActive;
}

function getLevelProgress(distribution) {
  const demandMW = getTotalDemandMW();
  const generationMW = getTotalGenerationMW();
  const inactiveGenerator = generators.find(generator => !generator.active);
  const unmatchedGenerator = generators.find(generator =>
    generator.outputMW !== generator.targetOutputMW
  );

  if (inactiveGenerator) {
    const selectedGenerator = getSelectedGenerator();
    return {
      step: "STEP 1 OF 2",
      instruction: !selectedGenerator
        ? "SELECT AND ACTIVATE BOTH GENERATORS"
        : !selectedGenerator.active
          ? `ACTIVATE ${selectedGenerator.name}`
          : `ACTIVATE ${inactiveGenerator.name}`,
      color: COLORS.cyan
    };
  }

  const hasBlockedConsumer = consumers.some(consumer =>
    distribution.deliveryByConsumer[consumer.id].blocked
  );
  if (hasBlockedConsumer) {
    return {
      step: "STEP 1 OF 2",
      instruction: connections.some(connection => connection.blocked)
        ? "RESTORE BLOCKED ROUTES"
        : "WAIT FOR HAZARD TO CLEAR",
      color: COLORS.amber
    };
  }

  if (generationMW !== demandMW
    || distribution.totalDeliveredMW < demandMW
    || !arePriorityTargetsInRange(distribution)
    || !areGeneratorSetpointsOnTarget()) {
    const adjustment = unmatchedGenerator
      ? unmatchedGenerator.outputMW < unmatchedGenerator.targetOutputMW
        ? "RAISE"
        : "LOWER"
      : null;
    const instruction = unmatchedGenerator
      ? `${adjustment} ${unmatchedGenerator.name} TO ${unmatchedGenerator.targetOutputMW} MW`
      : generationMW < demandMW
        ? `RAISE OUTPUT TO ${demandMW} MW`
        : generationMW > demandMW
          ? `REDUCE OUTPUT TO ${demandMW} MW`
          : "CHECK CONSUMER CONNECTIONS";
    return {
      step: "STEP 2 OF 2",
      instruction,
      color: COLORS.cyan
    };
  }

  if (!peakHourActive) {
    return {
      step: "STEP 2 OF 2",
      instruction: `PEAK IN ${Math.ceil(peakCountdownSeconds)}s · PREPARE`,
      color: COLORS.amber
    };
  }

  if (peakBalanceSecondsRemaining > 0) {
    return {
      step: "STEP 2 OF 2",
      instruction: `HOLD BALANCE ${Math.ceil(peakBalanceSecondsRemaining)}s`,
      color: COLORS.amber
    };
  }

  return {
    step: "STEP 2 OF 2",
    instruction: "PEAK BALANCE MAINTAINED",
    color: COLORS.green
  };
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

function drawPulsingOutline(x, y, width, height, color, pulse, expansion = 0) {
  context.save();
  context.globalAlpha = 0.2 + pulse * 0.5;
  context.strokeStyle = color;
  context.lineWidth = 1 + pulse;
  context.beginPath();
  context.roundRect(
    x - expansion,
    y - expansion,
    width + expansion * 2,
    height + expansion * 2,
    10 + expansion
  );
  context.stroke();
  context.restore();
}

function drawBackground() {
  context.fillStyle = backgroundGradient;
  context.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

  context.fillStyle = "rgba(67, 217, 255, 0.025)";
  for (let x = 18; x < GAME_WIDTH; x += 32) {
    context.fillRect(x, 0, 1, GAME_HEIGHT);
  }
}

function drawHeader(progress, hazardWarnings, interferedConnections) {
  const levelConfiguration = getCurrentLevelConfiguration();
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
  const progressColor = gameState === GAME_STATES.COMPLETED
    ? COLORS.green
    : COLORS.muted;
  drawText(`LEVEL ${String(currentLevel).padStart(2, "0")} · ${levelConfiguration.difficulty} | ${progress.step}: ${progress.instruction}`,
    286, 39, 11, progressColor, "500");

  let nextHazardWarning = null;
  for (const warning of hazardWarnings.values()) {
    if (!nextHazardWarning
      || warning.secondsUntilImpact < nextHazardWarning.secondsUntilImpact) {
      nextHazardWarning = warning;
    }
  }
  const warningPulse = (Math.sin(animationTime * 8) + 1) / 2;
  if (interferedConnections.length > 0) {
    const affectedRoutes = interferedConnections
      .map(connection => connection.warningLabel)
      .join(" + ");
    drawPanel(282, 51, 500, 24, "#38212a");
    drawPulsingOutline(282, 51, 500, 24, COLORS.red, warningPulse, 1);
    drawText(
      `INTERFERENCE: ${affectedRoutes} · BOOST OUTPUT TO COVER 8% LOSS`,
      292,
      63,
      8,
      COLORS.red,
      "700"
    );
  } else if (nextHazardWarning) {
    drawPanel(282, 51, 500, 24, "#332c1c");
    drawPulsingOutline(282, 51, 500, 24, COLORS.amber, warningPulse, 1);
    drawText(
      `WARNING: ${nextHazardWarning.connection.warningLabel} INTERFERENCE IN ${nextHazardWarning.secondsUntilImpact.toFixed(1)}s · PREPARE OUTPUT`,
      292,
      63,
      8,
      COLORS.amber,
      "700"
    );
  }

  const gridOnline = getTotalGenerationMW() > 0;
  const gridColor = gridOnline ? COLORS.green : COLORS.muted;
  drawPanel(817, 22, 119, 32, gridOnline ? "#102b2b" : "#202932");
  context.beginPath();
  context.arc(834, 38, 4, 0, Math.PI * 2);
  context.fillStyle = gridColor;
  context.fill();
  drawText(gridOnline ? "GRID ONLINE" : "GRID OFFLINE", 846, 38, 9, gridColor, "700");

  if (gameState === GAME_STATES.PLAYING) {
    drawPanel(PAUSE_BUTTON_BOUNDS.x, PAUSE_BUTTON_BOUNDS.y,
      PAUSE_BUTTON_BOUNDS.width, PAUSE_BUTTON_BOUNDS.height, "#142b36");
    drawText("PAUSE", PAUSE_BUTTON_BOUNDS.x + PAUSE_BUTTON_BOUNDS.width / 2,
      PAUSE_BUTTON_BOUNDS.y + PAUSE_BUTTON_BOUNDS.height / 2,
      8, COLORS.text, "700", "center");
  }
}

function drawGridBackground() {
  context.save();
  context.beginPath();
  context.rect(34, 116, 606, 330);
  context.clip();

  context.strokeStyle = "rgba(94, 147, 166, 0.10)";
  context.lineWidth = 1;
  context.beginPath();
  for (let x = 40; x <= 640; x += 24) {
    context.moveTo(x, 116);
    context.lineTo(x, 446);
  }
  for (let y = 120; y <= 444; y += 24) {
    context.moveTo(34, y);
    context.lineTo(640, y);
  }
  context.stroke();
  context.restore();
}

function getPointAlongPolyline(metrics, distance) {
  for (const segment of metrics.segments) {
    if (segment.length > 0 && distance <= segment.startDistance + segment.length) {
      const progress = (distance - segment.startDistance) / segment.length;
      return {
        x: segment.start[0] + (segment.end[0] - segment.start[0]) * progress,
        y: segment.start[1] + (segment.end[1] - segment.start[1]) * progress
      };
    }
  }
  const lastPoint = metrics.points[metrics.points.length - 1];
  return metrics.length > 0
    ? { x: lastPoint[0], y: lastPoint[1] }
    : { x: metrics.points[0][0], y: metrics.points[0][1] };
}

function drawFlowParticles(metrics, flowMW, color, interfered) {
  const pathLength = metrics.length;
  if (pathLength === 0) {
    return;
  }
  const particleCount = Math.min(4, Math.max(1, Math.ceil(flowMW / 14)));
  context.save();
  for (let index = 0; index < particleCount; index += 1) {
    const distance = (animationTime * 52 + pathLength * index / particleCount)
      % pathLength;
    const point = getPointAlongPolyline(metrics, distance);
    const pulse = (Math.sin(animationTime * 9 + index * 1.7) + 1) / 2;
    context.globalAlpha = 0.7 + pulse * 0.3;
    context.beginPath();
    context.arc(point.x, point.y, 3, 0, Math.PI * 2);
    context.strokeStyle = color;
    context.lineWidth = 1;
    context.stroke();
    context.beginPath();
    context.arc(point.x, point.y, 1.5, 0, Math.PI * 2);
    context.fillStyle = interfered ? "#fff0d0" : "#e7fbff";
    context.fill();
  }
  context.restore();
}

function drawInterruptionSparks(metrics) {
  const pathLength = metrics.length;
  if (pathLength === 0) {
    return;
  }
  const center = getPointAlongPolyline(metrics, pathLength / 2);
  const pulse = (Math.sin(animationTime * 20 + center.x * 0.04) + 1) / 2;
  if (pulse < 0.2) {
    return;
  }

  context.save();
  context.globalAlpha = 0.3 + pulse * 0.6;
  context.strokeStyle = COLORS.amber;
  context.lineWidth = 1.2;
  context.lineCap = "round";
  for (let index = 0; index < 3; index += 1) {
    const offset = (index - 1) * 5;
    context.beginPath();
    context.moveTo(center.x + offset - 2, center.y + 3);
    context.lineTo(center.x + offset + 1, center.y);
    context.lineTo(center.x + offset - 1, center.y - 3);
    context.lineTo(center.x + offset + 2, center.y - 6);
    context.stroke();
  }
  context.restore();
}

function drawPowerLine(points, color, blocked = false, flowMW = 0,
  interfered = false, warning = false, pathMetrics = null) {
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

  const disrupted = blocked || interfered;
  const lineColor = disrupted ? COLORS.red : warning ? COLORS.amber : color;
  context.setLineDash(disrupted || warning ? [6, 5] : []);
  context.lineDashOffset = -animationTime * (disrupted ? 42 : warning ? 26 : 0);
  context.strokeStyle = lineColor;
  context.lineWidth = 2;
  context.stroke();
  context.setLineDash([]);
  context.lineDashOffset = 0;

  if (!blocked && flowMW > 0) {
    context.save();
    context.setLineDash([2, 9]);
    context.lineDashOffset = -animationTime * 34;
    context.strokeStyle = "#e7fbff";
    context.globalAlpha = 0.45 + Math.min(flowMW / 40, 1) * 0.4;
    context.lineWidth = 2;
    context.stroke();
    context.restore();
    drawFlowParticles(pathMetrics || getPolylineMetrics(points),
      flowMW, lineColor, interfered);
  }

  if (interfered) {
    drawInterruptionSparks(pathMetrics || getPolylineMetrics(points));
  }

  for (let index = 1; index < points.length - 1; index += 1) {
    const [x, y] = points[index];
    context.beginPath();
    context.arc(x, y, 3, 0, Math.PI * 2);
    context.fillStyle = lineColor;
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

  if (isGenerating) {
    const glow = 0.1 + (Math.sin(animationTime * 5) + 1) * 0.035;
    context.save();
    context.globalAlpha = glow;
    context.beginPath();
    context.arc(x + 22, centerY, 16, 0, Math.PI * 2);
    context.fillStyle = generator.color;
    context.fill();
    context.restore();

    const rotorAngle = animationTime * (3 + generator.outputMW / 20);
    context.save();
    context.globalAlpha = 0.55;
    context.strokeStyle = generator.color;
    context.lineWidth = 1;
    context.setLineDash([5, 4]);
    context.lineDashOffset = -animationTime * 18;
    context.beginPath();
    context.arc(x + 22, centerY, 15, 0, Math.PI * 2);
    context.stroke();
    context.setLineDash([]);
    context.beginPath();
    context.arc(
      x + 22 + Math.cos(rotorAngle) * 15,
      centerY + Math.sin(rotorAngle) * 15,
      2,
      0,
      Math.PI * 2
    );
    context.fillStyle = generator.color;
    context.fill();
    context.restore();
  }

  if (generator.activationAnimationSeconds > 0) {
    const progress = 1 - generator.activationAnimationSeconds / GENERATOR_PULSE_SECONDS;
    context.save();
    context.globalAlpha = 0.65 * (1 - progress);
    context.beginPath();
    context.roundRect(
      x - 3 - progress * 4,
      y - 3 - progress * 4,
      width + 6 + progress * 8,
      height + 6 + progress * 8,
      12
    );
    context.strokeStyle = generator.activationAnimationColor;
    context.lineWidth = 2;
    context.stroke();
    context.restore();
  }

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
  drawText(status.shortLabel, x + width - 8, y + 15, 7,
    status.color, "700", "right");
  drawText(generator.name, x + 42, y + 31, 10, COLORS.text, "700");
  const outputColor = isGenerating ? generator.color : status.color;
  drawText(`${generator.outputMW}/${generator.targetOutputMW} MW`,
    x + 42, y + 47, 10, outputColor, "600");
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

function drawObstacle(obstacle) {
  const { x, y, width, height } = obstacle;
  drawPanel(x, y, width, height, "#202a32");
  context.strokeStyle = "#6f5660";
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(x + 6, y + 6);
  context.lineTo(x + width - 6, y + height - 6);
  context.moveTo(x + width - 6, y + 6);
  context.lineTo(x + 6, y + height - 6);
  context.stroke();
  drawText("!", x + width / 2, y + height / 2, 13, COLORS.amber, "700", "center");
}

function drawHazards() {
  for (const hazard of hazards) {
    if (!hazard.active) {
      continue;
    }

    const pulse = (Math.sin(animationTime * 7) + 1) / 2;
    context.save();
    context.globalAlpha = 0.08 + pulse * 0.12;
    context.beginPath();
    context.arc(hazard.x + hazard.width / 2, hazard.y + hazard.height / 2,
      hazard.width * 0.8 + pulse * 5, 0, Math.PI * 2);
    context.fillStyle = hazard.color;
    context.fill();
    context.globalAlpha = 0.25 + pulse * 0.35;
    context.strokeStyle = hazard.color;
    context.lineWidth = 1;
    context.stroke();
    context.restore();

    drawPanel(hazard.x, hazard.y, hazard.width, hazard.height, "#3a1c26");
    context.save();
    context.globalAlpha = 0.65 + pulse * 0.35;
    context.strokeStyle = hazard.color;
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(hazard.x + 7, hazard.y + hazard.height / 2);
    context.lineTo(hazard.x + hazard.width - 7, hazard.y + hazard.height / 2);
    context.moveTo(hazard.x + hazard.width / 2, hazard.y + 7);
    context.lineTo(hazard.x + hazard.width / 2, hazard.y + hazard.height - 7);
    context.stroke();
    context.restore();
  }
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

function getConsumerDeliveryStatus(delivery) {
  if (delivery.blocked) {
    return { label: "BLOCKED", color: COLORS.red };
  }
  if (delivery.unservedMW > 0) {
    return {
      label: delivery.deliveredMW > 0 ? "PARTIAL" : "UNSERVED",
      color: COLORS.amber
    };
  }
  return { label: "SERVED", color: COLORS.green };
}

function drawConsumer(consumer, delivery) {
  const { x, y, width, height } = consumer;
  const deliveryStatus = getConsumerDeliveryStatus(delivery);
  drawPanel(x, y, width, height, "#10222e");

  context.globalAlpha = 0.8;
  context.fillStyle = deliveryStatus.color;
  context.fillRect(x + 1, y + 10, 2, height - 20);
  context.globalAlpha = 1;
  drawBuildingSprite(consumer);
  drawText(consumer.name, x + 34, y + 17, 10, COLORS.text, "700");
  if (consumer.priorityTarget) {
    context.beginPath();
    context.arc(x + width - 12, y + 16, 5, 0, Math.PI * 2);
    context.fillStyle = "#172631";
    context.fill();
    context.strokeStyle = COLORS.amber;
    context.lineWidth = 1;
    context.stroke();
    drawText(consumer.priorityTarget, x + width - 12, y + 16, 6,
      COLORS.amber, "700", "center");
  }
  drawText(consumer.kind, x + 34, y + 39, 8, COLORS.muted, "500");
  drawText(`${formatMW(delivery.deliveredMW)}/${consumer.demandMW} MW`,
    x + width - 12, y + 39, 8, deliveryStatus.color, "700", "right");
}

function drawPriorityTargetIndicators(distribution) {
  getPriorityTargets().forEach((target, index) => {
    const status = getPriorityTargetStatus(target, distribution);
    const x = 420 + index * 104;
    const pulse = (Math.sin(animationTime * 5 + index * 1.7) + 1) / 2;
    const background = status.inRange
      ? "#102b2b"
      : status.label === "BLOCKED" || status.label === "LOW"
        ? "#30202a"
        : "#332c1c";
    context.save();
    context.globalAlpha = 0.08 + pulse * 0.1;
    context.fillStyle = status.color;
    context.beginPath();
    context.roundRect(x - 2, 89, 104, 28, 10);
    context.fill();
    context.restore();
    drawPanel(x, 91, 100, 24, background);
    drawPulsingOutline(x, 91, 100, 24, status.color, pulse, 1);
    drawText(`${target.priorityTarget}: ${status.label}`, x + 6, 103,
      7, status.color, "700");
    drawText(`${formatMW(status.deliveredMW)}/${status.minimumMW}-${status.maximumMW} MW`,
      x + 94, 103, 7, status.color, "600", "right");
  });
}

function drawGridMap(distribution, hazardWarnings) {
  drawPanel(24, 82, 626, 374);
  drawText("LIVE GRID MAP", 42, 103, 11, COLORS.text, "700");
  drawText(`SCORE ${currentScore} · BEST ${bestScore}`, 402, 103,
    8, COLORS.amber, "700", "right");
  drawPriorityTargetIndicators(distribution);
  drawGridBackground();

  for (const connection of connections) {
    const hasFlow = distribution.flowByConnection[connection.id] > 0;
    const lineColor = hasFlow ? connection.color : COLORS.muted;
    const connectionState = distribution.connectionStates.get(connection.id);
    drawPowerLine(
      connection.points,
      lineColor,
      connectionState.blocked,
      distribution.flowByConnection[connection.id],
      connectionState.interfered,
      hazardWarnings.has(connection.id),
      connection.pathMetrics
    );
  }
  drawPowerLine([[346, 190], [346, 221]], COLORS.green);

  for (const obstacle of obstacles) {
    drawObstacle(obstacle);
  }
  drawHazards();

  for (const generator of generators) {
    drawGenerator(generator);
  }
  drawStorageSprite(storage);
  drawDistributionSprite(distributionHub);
  for (const consumer of consumers) {
    drawConsumer(consumer, distribution.deliveryByConsumer[consumer.id]);
  }
}

function drawPerformanceStats() {
  const currentStreak = Math.floor(dualTargetStreakSeconds);
  const longestStreak = Math.floor(longestDualTargetStreakSeconds);
  drawText(
    `DUAL ${currentStreak}/${longestStreak}s · PREC ${precisionBonusCount} · CLEAR ${balanceCompletions}`,
    684,
    445,
    7,
    COLORS.muted,
    "600"
  );
}

function drawDistributionPanel(distribution, progress) {
  drawPanel(664, 82, 272, 374);
  const selectedGenerator = getSelectedGenerator();
  const targetCount = getPriorityTargetCount(distribution);
  const targetTotal = getPriorityTargets().length;
  const targetColor = targetCount === targetTotal ? COLORS.green : COLORS.amber;
  drawText(`IN RANGE ${targetCount}/${targetTotal}`, 918, 103, 8,
    targetColor, "700", "right");

  if (selectedGenerator) {
    drawGeneratorControls(selectedGenerator, distribution, progress);
    drawPerformanceStats();
    return;
  }

  drawText("DISTRIBUTION", 682, 103, 10, COLORS.text, "700");
  consumers.forEach((consumer, index) => {
    const delivery = distribution.deliveryByConsumer[consumer.id];
    const deliveryStatus = getConsumerDeliveryStatus(delivery);
    const y = 120 + index * 62;
    drawPanel(680, y, 240, 56, "#10222e");
    drawText(consumer.name, 694, y + 14, 10, COLORS.text, "700");
    drawText(deliveryStatus.label, 906, y + 14, 8, deliveryStatus.color, "700", "right");
    const consumerLabel = consumer.priorityTarget
      ? `TARGET ${consumer.priorityTarget} · ${consumer.kind}`
      : consumer.kind;
    drawText(consumerLabel, 694, y + 33, 8, COLORS.muted, "500");
    drawText(`${formatMW(delivery.deliveredMW)}/${consumer.demandMW} MW`,
      906, y + 33, 9, deliveryStatus.color, "600", "right");

    context.beginPath();
    context.roundRect(694, y + 47, 212, 4, 2);
    context.fillStyle = "#203743";
    context.fill();
    context.beginPath();
    const deliveryRatio = consumer.demandMW === 0
      ? 0
      : delivery.deliveredMW / consumer.demandMW;
    context.roundRect(694, y + 47,
      212 * deliveryRatio, 4, 2);
    context.fillStyle = deliveryStatus.color;
    context.fill();
  });

  drawText("TOTAL DELIVERED", 684, 391, 9, COLORS.muted, "600");
  drawText(`${formatMW(distribution.totalDeliveredMW)} MW`,
    916, 391, 12, COLORS.text, "700", "right");
  drawText("TOTAL DEMAND", 684, 419, 9, COLORS.muted, "600");
  drawText(`${getTotalDemandMW()} MW`, 916, 419, 12, COLORS.text, "700", "right");
  drawPerformanceStats();
}

function drawGeneratorControls(generator, distribution, progress) {
  const status = getGeneratorStatus(generator);
  const targetStatus = getGeneratorTargetStatus(generator);
  drawText("GENERATOR CONTROL", 682, 103, 11, COLORS.text, "700");
  drawText(generator.name, 684, 140, 12, COLORS.text, "700");
  drawText(generator.label, 684, 160, 9, COLORS.muted, "600");
  drawText(`TARGET ${generator.targetOutputMW} MW · ${targetStatus.label}`,
    916, 160, 8, targetStatus.color, "700", "right");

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
  drawText(status.label, 835, 139, 9, status.color, "700");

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

  drawText("SET OUTPUT", 694, 244, 9, COLORS.muted, "600");
  drawText(`${generator.outputMW} / ${generator.targetOutputMW} MW`,
    906, 244, 11, COLORS.text, "700", "right");

  drawPanel(OUTPUT_DECREMENT_BOUNDS.x, OUTPUT_DECREMENT_BOUNDS.y,
    OUTPUT_DECREMENT_BOUNDS.width, OUTPUT_DECREMENT_BOUNDS.height, "#152d38");
  drawText("-1", OUTPUT_DECREMENT_BOUNDS.x + OUTPUT_DECREMENT_BOUNDS.width / 2,
    OUTPUT_DECREMENT_BOUNDS.y + OUTPUT_DECREMENT_BOUNDS.height / 2,
    8, COLORS.text, "700", "center");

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

  drawPanel(OUTPUT_INCREMENT_BOUNDS.x, OUTPUT_INCREMENT_BOUNDS.y,
    OUTPUT_INCREMENT_BOUNDS.width, OUTPUT_INCREMENT_BOUNDS.height, "#152d38");
  drawText("+1", OUTPUT_INCREMENT_BOUNDS.x + OUTPUT_INCREMENT_BOUNDS.width / 2,
    OUTPUT_INCREMENT_BOUNDS.y + OUTPUT_INCREMENT_BOUNDS.height / 2,
    8, COLORS.text, "700", "center");

  drawText("0 MW", sliderX, 287, 8, COLORS.muted, "500");
  drawText(`${generator.maxOutputMW} MW MAX`, sliderX + OUTPUT_SLIDER_BOUNDS.width, 287,
    8, COLORS.muted, "500", "right");

  context.strokeStyle = COLORS.border;
  context.beginPath();
  context.moveTo(684, 307);
  context.lineTo(916, 307);
  context.stroke();
  drawText("MAX OUTPUT", 684, 330, 9, COLORS.muted, "600");
  drawText(`${generator.maxOutputMW} MW`, 916, 330, 9, COLORS.text, "600", "right");
  drawText("CURRENT DELIVERY", 684, 358, 9, COLORS.muted, "600");
  drawText(`${getGeneratorOutput(generator)} MW`, 916, 358, 9,
    generator.active ? generator.color : COLORS.muted, "700", "right");
  context.strokeStyle = COLORS.border;
  context.beginPath();
  context.moveTo(684, 382);
  context.lineTo(916, 382);
  context.stroke();
  drawText("GRID DELIVERY", 684, 400, 9, COLORS.muted, "600");
  drawText(`${formatMW(distribution.totalDeliveredMW)}/${getTotalDemandMW()} MW`,
    916, 400, 10, COLORS.text, "700", "right");
  drawText(`${progress.step}: ${progress.instruction}`, 684, 421, 9, progress.color, "600");
}

function drawStatusBar(distribution) {
  const gridStatus = getGridStatus(distribution);
  const generationShortfallMW = Math.max(0, getTotalDemandMW() - getTotalGenerationMW());
  const unservedMW = Math.max(0, getTotalDemandMW() - distribution.totalDeliveredMW);
  const balanceFeedback = gridStatus.label === "OVERLOADED"
    ? `OVERLOAD: EXCESS ${formatMW(gridStatus.balanceMW)} MW`
    : gridStatus.label === "UNDERPOWERED"
      ? unservedMW > generationShortfallMW
        ? `SHORTAGE: UNSERVED ${formatMW(unservedMW)} MW`
        : `SHORTAGE: ${formatMW(generationShortfallMW)} MW`
      : gridStatus.label === "SETPOINT MISMATCH"
        ? `SETPOINTS ${getGeneratorSetpointCount()}/${generators.length}`
        : "GENERATION ON TARGET";
  const powerWarning = imbalanceTimerStarted
    && (gridStatus.label === "UNDERPOWERED" || gridStatus.label === "OVERLOADED");
  const penaltyActive = gameState === GAME_STATES.PLAYING
    && imbalanceTimerStarted
    && imbalanceSeconds > 0;
  const statusMessage = gameState === GAME_STATES.PAUSED
    ? "PAUSED"
    : penaltyActive
      ? `${balanceFeedback} · PENALTY IN ${Math.ceil(IMBALANCE_FAILURE_SECONDS - imbalanceSeconds)}s`
      : balanceFeedback;
  const peakTimerMessage = gameState === GAME_STATES.PAUSED
    ? "PEAK PAUSED"
    : gameState === GAME_STATES.COMPLETED
      ? "PEAK COMPLETE"
      : gameState === GAME_STATES.FAILED
        ? "PEAK STOPPED"
        : gameState === GAME_STATES.START
          ? `PEAK STARTS IN ${Math.ceil(peakCountdownSeconds)}s`
          : !peakHourActive
            ? `PEAK IN ${Math.ceil(peakCountdownSeconds)}s`
            : isGridBalanced(distribution)
              ? `PEAK HOLD ${Math.ceil(peakBalanceSecondsRemaining)}s`
              : `HOLD PAUSED ${Math.ceil(peakBalanceSecondsRemaining)}s`;
  const peakTimerColor = gameState === GAME_STATES.COMPLETED
    ? COLORS.green
    : gameState === GAME_STATES.FAILED
      ? COLORS.red
      : peakHourActive
        ? COLORS.amber
        : COLORS.cyan;
  const balanceText = gridStatus.balanceMW > 0
    ? `+${gridStatus.balanceMW} MW`
    : `${gridStatus.balanceMW} MW`;
  drawPanel(24, 470, 912, 50, "#0c1a24");
  if (powerWarning) {
    const warningPulse = (Math.sin(animationTime * 8) + 1) / 2;
    drawPulsingOutline(24, 470, 150, 50, gridStatus.color, warningPulse, 1);
  }
  drawText(powerWarning ? "POWER WARNING" : "GRID STATUS",
    42, 487, 9, powerWarning ? gridStatus.color : COLORS.muted, "600");
  drawText(gridStatus.label, 42, 505, 12, gridStatus.color, "700");

  context.strokeStyle = COLORS.border;
  context.beginPath();
  context.moveTo(174, 481);
  context.lineTo(174, 509);
  context.moveTo(390, 481);
  context.lineTo(390, 509);
  context.moveTo(608, 481);
  context.lineTo(608, 509);
  context.stroke();

  drawText("TOTAL GENERATED", 194, 487, 9, COLORS.muted, "600");
  drawText(`${getTotalGenerationMW()} MW`, 194, 505, 12, COLORS.text, "700");
  drawText("POWER BALANCE", 410, 487, 9, COLORS.muted, "600");
  drawText(balanceText, 410, 505, 12, gridStatus.color, "700");
  drawText("TOTAL DEMAND", 628, 487, 9, COLORS.muted, "600");
  drawText(`${getTotalDemandMW()} MW`, 628, 505, 12, COLORS.text, "700");
  drawText(peakTimerMessage, 916, 487, 8, peakTimerColor, "600", "right");
  drawText(statusMessage, 916, 505, 8,
    powerWarning ? gridStatus.color : penaltyActive ? COLORS.red : gridStatus.color,
    "600", "right");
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

function distanceToSegment(pointX, pointY, start, end) {
  const segmentX = end[0] - start[0];
  const segmentY = end[1] - start[1];
  const segmentLengthSquared = segmentX * segmentX + segmentY * segmentY;
  const projection = segmentLengthSquared === 0
    ? 0
    : Math.max(0, Math.min(1,
      ((pointX - start[0]) * segmentX + (pointY - start[1]) * segmentY)
      / segmentLengthSquared
    ));
  const nearestX = start[0] + projection * segmentX;
  const nearestY = start[1] + projection * segmentY;
  return Math.hypot(pointX - nearestX, pointY - nearestY);
}

function getConnectionAtPoint(point) {
  const blockedArea = obstacles.some(obstacle =>
    pointInBounds(point.x, point.y, obstacle.collisionBounds)
  ) || hazards.some(hazard => hazard.active
    && pointInBounds(point.x, point.y, hazard.collisionBounds));
  if (blockedArea) {
    return null;
  }

  for (const connection of connections) {
    for (let index = 1; index < connection.points.length; index += 1) {
      const start = connection.points[index - 1];
      const end = connection.points[index];
      if (point.x < Math.min(start[0], end[0]) - 7
        || point.x > Math.max(start[0], end[0]) + 7
        || point.y < Math.min(start[1], end[1]) - 7
        || point.y > Math.max(start[1], end[1]) + 7) {
        continue;
      }
      if (distanceToSegment(
        point.x,
        point.y,
        start,
        end
      ) <= 7) {
        return connection;
      }
    }
  }

  return null;
}

function setGeneratorOutputFromPoint(generator, pointX) {
  const ratio = Math.max(0, Math.min(
    1,
    (pointX - OUTPUT_SLIDER_BOUNDS.x) / OUTPUT_SLIDER_BOUNDS.width
  ));
  generator.outputMW = Math.round(generator.maxOutputMW * ratio);
}

function adjustGeneratorOutput(generator, adjustmentMW) {
  const previousOutputMW = generator.outputMW;
  generator.outputMW = Math.max(
    0,
    Math.min(generator.maxOutputMW, generator.outputMW + adjustmentMW)
  );
  if (generator.outputMW !== previousOutputMW) {
    playFeedbackSound(adjustmentMW > 0 ? 720 : 420, 0.1);
  }
}

function resetLevel(preserveRunMetrics = false) {
  lastDistribution = undefined;
  setPeakHourActive(false);
  peakCountdownSeconds = PEAK_START_DELAY_SECONDS;
  peakBalanceSecondsRemaining = PEAK_BALANCE_DURATION_SECONDS;
  for (const generator of generators) {
    generator.active = false;
    generator.outputMW = generator.initialOutputMW;
    generator.activationAnimationSeconds = 0;
  }
  for (const connection of connections) {
    connection.blocked = connection.initiallyBlocked === true;
  }
  for (const hazard of hazards) {
    hazard.x = hazard.initialX;
    hazard.y = hazard.initialY;
    hazard.active = hazard.initiallyActive;
    hazard.pathDistance = 0;
    hazard.direction = 1;
    hazard.phase = hazard.initialPhase;
    hazard.collisionBounds.x = hazard.x + 4;
    hazard.collisionBounds.y = hazard.y + 4;
  }

  selectedGeneratorId = null;
  draggingOutputSlider = false;
  imbalanceTimerStarted = false;
  imbalanceSeconds = 0;
  dualTargetStreakSeconds = 0;
  rewardedTargetStreakSeconds = 0;
  if (!preserveRunMetrics) {
    currentScore = 0;
    longestDualTargetStreakSeconds = 0;
    precisionBonusAwarded = false;
    precisionBonusCount = 0;
    balanceCompletions = 0;
  }
  animationTime = 0;
  previousPowerFlowActive = false;
  previousGridWarning = null;
  successEffectSecondsRemaining = 0;
  outputAtDragStart = null;
  transitionGameState(GAME_STATES.START);
}

function startLevel() {
  transitionGameState(GAME_STATES.PLAYING);
  playFeedbackSound(620);
}

function restartLevel() {
  resetLevel();
  transitionGameState(GAME_STATES.PLAYING);
  playFeedbackSound(620);
}

function advanceLevel() {
  if (currentLevel >= LEVEL_CONFIGURATIONS.length) {
    throw new Error("Cannot advance beyond the final level.");
  }
  currentLevel += 1;
  resetLevel(true);
  transitionGameState(GAME_STATES.PLAYING);
  playFeedbackSound(760);
}

function handlePointerDown(event) {
  if (event.pointerType === "mouse" && event.button !== 0) {
    return;
  }

  const point = getCanvasPoint(event);
  if (!point) {
    return;
  }

  if (gameState !== GAME_STATES.PLAYING) {
    if (gameState === GAME_STATES.START
      && pointInBounds(point.x, point.y, PRIMARY_OVERLAY_BUTTON_BOUNDS)) {
      startLevel();
    } else if (gameState === GAME_STATES.PAUSED) {
      if (pointInBounds(point.x, point.y, PRIMARY_OVERLAY_BUTTON_BOUNDS)) {
        transitionGameState(GAME_STATES.PLAYING);
      } else if (pointInBounds(point.x, point.y, SECONDARY_OVERLAY_BUTTON_BOUNDS)) {
        restartLevel();
      }
    } else if ((gameState === GAME_STATES.COMPLETED
      || gameState === GAME_STATES.FAILED)
      && pointInBounds(point.x, point.y, PRIMARY_OVERLAY_BUTTON_BOUNDS)) {
      if (gameState === GAME_STATES.COMPLETED
        && currentLevel < LEVEL_CONFIGURATIONS.length) {
        advanceLevel();
      } else {
        restartLevel();
      }
    } else if (gameState === GAME_STATES.COMPLETED
      && currentLevel < LEVEL_CONFIGURATIONS.length
      && pointInBounds(point.x, point.y, SECONDARY_OVERLAY_BUTTON_BOUNDS)) {
      restartLevel();
    }
    event.preventDefault();
    return;
  }

  if (pointInBounds(point.x, point.y, PAUSE_BUTTON_BOUNDS)) {
    transitionGameState(GAME_STATES.PAUSED);
    event.preventDefault();
    return;
  }

  const selectedGenerator = getSelectedGenerator();
  if (selectedGenerator && pointInBounds(point.x, point.y, CONTROL_BUTTON_BOUNDS)) {
    selectedGenerator.active = !selectedGenerator.active;
    selectedGenerator.activationAnimationSeconds = GENERATOR_PULSE_SECONDS;
    selectedGenerator.activationAnimationColor = selectedGenerator.active
      ? COLORS.green
      : COLORS.amber;
    playGeneratorActivationSound(selectedGenerator.active);
    if (selectedGenerator.active) {
      imbalanceTimerStarted = true;
    }
  } else if (selectedGenerator
    && pointInBounds(point.x, point.y, OUTPUT_DECREMENT_BOUNDS)) {
    adjustGeneratorOutput(selectedGenerator, -OUTPUT_STEP_MW);
  } else if (selectedGenerator
    && pointInBounds(point.x, point.y, OUTPUT_INCREMENT_BOUNDS)) {
    adjustGeneratorOutput(selectedGenerator, OUTPUT_STEP_MW);
  } else if (selectedGenerator && pointInBounds(point.x, point.y, OUTPUT_SLIDER_BOUNDS)) {
    draggingOutputSlider = true;
    outputAtDragStart = selectedGenerator.outputMW;
    setGeneratorOutputFromPoint(selectedGenerator, point.x);
    canvas.setPointerCapture(event.pointerId);
  } else {
    const clickedGenerator = generators.find(generator =>
      pointInBounds(point.x, point.y, generator.collisionBounds)
    );
    if (clickedGenerator) {
      selectedGeneratorId = clickedGenerator.id;
    } else {
      const clickedConnection = getConnectionAtPoint(point);
      if (clickedConnection) {
        clickedConnection.blocked = !clickedConnection.blocked;
        playDistributionSound(!clickedConnection.blocked);
      }
      selectedGeneratorId = null;
    }
  }

  event.preventDefault();
}

function handlePointerMove(event) {
  if (gameState !== GAME_STATES.PLAYING || !draggingOutputSlider) {
    return;
  }

  const point = getCanvasPoint(event);
  const selectedGenerator = getSelectedGenerator();
  if (point && selectedGenerator) {
    setGeneratorOutputFromPoint(selectedGenerator, point.x);
  }
}

function stopDraggingOutput() {
  const selectedGenerator = getSelectedGenerator();
  if (gameState === GAME_STATES.PLAYING
    && draggingOutputSlider
    && selectedGenerator
    && outputAtDragStart !== selectedGenerator.outputMW) {
    playFeedbackSound(720, 0.1);
  }
  draggingOutputSlider = false;
  outputAtDragStart = null;
}

function handleKeyDown(event) {
  if (event.repeat) {
    return;
  }

  const key = event.key.toLowerCase();
  const activationKey = key === "enter" || key === " ";
  let handled = true;
  if ((key === "p" || key === "escape") && gameState === GAME_STATES.PLAYING) {
    transitionGameState(GAME_STATES.PAUSED);
  } else if ((key === "p" || key === "escape")
    && gameState === GAME_STATES.PAUSED) {
    transitionGameState(GAME_STATES.PLAYING);
  } else if (activationKey && gameState === GAME_STATES.START) {
    startLevel();
  } else if (activationKey && gameState === GAME_STATES.PAUSED) {
    transitionGameState(GAME_STATES.PLAYING);
  } else if (activationKey
    && (gameState === GAME_STATES.COMPLETED || gameState === GAME_STATES.FAILED)) {
    if (gameState === GAME_STATES.COMPLETED
      && currentLevel < LEVEL_CONFIGURATIONS.length) {
      advanceLevel();
    } else {
      restartLevel();
    }
  } else {
    handled = false;
  }

  if (handled) {
    event.preventDefault();
  }
}

function update(deltaSeconds) {
  if (gameState !== GAME_STATES.PLAYING) {
    if (gameState === GAME_STATES.COMPLETED && successEffectSecondsRemaining > 0) {
      animationTime += deltaSeconds;
      successEffectSecondsRemaining = Math.max(
        0,
        successEffectSecondsRemaining - deltaSeconds
      );
      return lastDistribution;
    }
    return;
  }

  animationTime += deltaSeconds;
  for (const generator of generators) {
    generator.activationAnimationSeconds = Math.max(
      0,
      generator.activationAnimationSeconds - deltaSeconds
    );
  }

  updateHazards(deltaSeconds);
  let distribution = calculateDistribution();
  updatePerformance(deltaSeconds, distribution);
  const peakStartedThisFrame = updatePeakSchedule(deltaSeconds);
  if (peakStartedThisFrame) {
    distribution = calculateDistribution();
  }
  const balanced = isGridBalanced(distribution);
  updateDistributionAudio(distribution);
  updateGridWarningAudio(distribution);

  if (peakHourActive && balanced && !peakStartedThisFrame) {
    const remainingBalanceSeconds = peakBalanceSecondsRemaining - deltaSeconds;
    peakBalanceSecondsRemaining = remainingBalanceSeconds <= 1e-6
      ? 0
      : remainingBalanceSeconds;
    if (peakBalanceSecondsRemaining === 0) {
      imbalanceSeconds = 0;
      balanceCompletions += 1;
      awardPoints(BALANCED_LEVEL_POINTS);
      successEffectSecondsRemaining = SUCCESS_EFFECT_SECONDS;
      transitionGameState(GAME_STATES.COMPLETED);
      playLevelCompletionSound();
      return distribution;
    }
  }

  if (!imbalanceTimerStarted) {
    return distribution;
  }
  if (balanced) {
    imbalanceSeconds = 0;
    return distribution;
  }

  imbalanceSeconds += deltaSeconds;
  if (imbalanceSeconds >= IMBALANCE_FAILURE_SECONDS) {
    transitionGameState(GAME_STATES.FAILED);
    playLevelFailureSound();
  }
  return distribution;
}

function drawStateOverlay() {
  let title;
  let firstMessage;
  let secondMessage;
  let thirdMessage;
  let primaryLabel;
  let accent = COLORS.cyan;
  const canAdvance = gameState === GAME_STATES.COMPLETED
    && currentLevel < LEVEL_CONFIGURATIONS.length;
  const showSecondaryButton = gameState === GAME_STATES.PAUSED || canAdvance;
  const levelConfiguration = getCurrentLevelConfiguration();

  if (gameState === GAME_STATES.START) {
    title = `LEVEL ${String(currentLevel).padStart(2, "0")}`;
    firstMessage = currentLevel === 1
      ? "LEARN THE GRID IN TWO STEPS"
      : "KEEP BOTH PRIORITY TARGETS IN RANGE";
    secondMessage = currentLevel === 1
      ? "ACTIVATE GENERATORS, RESTORE FEED, THEN BALANCE"
      : "WATCH BOTH MOVING HAZARDS AND PEAK DEMAND";
    thirdMessage = `${levelConfiguration.difficulty} · BEST SCORE ${bestScore}`;
    primaryLabel = "START LEVEL";
  } else if (gameState === GAME_STATES.PAUSED) {
    title = "PAUSED";
    firstMessage = "GENERATION AND HAZARDS ARE PAUSED";
    secondMessage = "YOUR LEVEL PROGRESS IS PRESERVED";
    thirdMessage = `SCORE ${currentScore} · TARGET STREAK ${Math.floor(dualTargetStreakSeconds)}s`;
    primaryLabel = "RESUME";
    accent = COLORS.amber;
  } else if (gameState === GAME_STATES.COMPLETED) {
    title = canAdvance ? "LEVEL COMPLETE" : "CAMPAIGN COMPLETE";
    firstMessage = "BOTH TARGETS WITHIN RANGE";
    secondMessage = `ALL LOADS SUPPLIED AT ${getTotalDemandMW()} MW · PEAK HELD ${PEAK_BALANCE_DURATION_SECONDS}s`;
    thirdMessage = `SCORE ${currentScore} · BEST ${bestScore} · STREAK ${Math.floor(longestDualTargetStreakSeconds)}s · PREC ${precisionBonusCount} · CLEARS ${balanceCompletions}`;
    primaryLabel = canAdvance ? "NEXT LEVEL" : "PLAY AGAIN";
    accent = COLORS.green;
  } else {
    title = "GRID IMBALANCE";
    firstMessage = `IMBALANCE PERSISTED FOR ${IMBALANCE_FAILURE_SECONDS} SECONDS`;
    secondMessage = "CORRECT GENERATION AND TRY AGAIN";
    thirdMessage = `SCORE ${currentScore} · BEST ${bestScore} · STREAK ${Math.floor(longestDualTargetStreakSeconds)}s · PREC ${precisionBonusCount}`;
    primaryLabel = "RETRY LEVEL";
    accent = COLORS.red;
  }

  context.fillStyle = "rgba(3, 10, 15, 0.78)";
  context.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);
  drawPanel(270, 135, 420, 300, COLORS.panel);
  if (gameState === GAME_STATES.COMPLETED && successEffectSecondsRemaining > 0) {
    const progress = 1 - successEffectSecondsRemaining / SUCCESS_EFFECT_SECONDS;
    const expansion = progress * 12;
    context.save();
    context.globalAlpha = 1 - progress;
    context.strokeStyle = COLORS.green;
    context.lineWidth = 2 - progress;
    context.beginPath();
    context.roundRect(
      270 - expansion,
      135 - expansion,
      420 + expansion * 2,
      300 + expansion * 2,
      10 + expansion
    );
    context.stroke();
    context.restore();
  }
  drawText(title,
    GAME_WIDTH / 2, 204, 20, accent, "700", "center");
  drawText(firstMessage, GAME_WIDTH / 2, 247, 10, COLORS.text, "600", "center");
  drawText(secondMessage, GAME_WIDTH / 2, 270, 10, COLORS.text, "600", "center");
  drawText(thirdMessage, GAME_WIDTH / 2, 293, 8, COLORS.muted, "600", "center");

  drawPanel(PRIMARY_OVERLAY_BUTTON_BOUNDS.x, PRIMARY_OVERLAY_BUTTON_BOUNDS.y,
    PRIMARY_OVERLAY_BUTTON_BOUNDS.width, PRIMARY_OVERLAY_BUTTON_BOUNDS.height,
    gameState === GAME_STATES.COMPLETED ? "#10332a" : "#172d38");
  drawText(primaryLabel, GAME_WIDTH / 2,
    PRIMARY_OVERLAY_BUTTON_BOUNDS.y + PRIMARY_OVERLAY_BUTTON_BOUNDS.height / 2,
    10, accent, "700", "center");

  if (showSecondaryButton) {
    drawPanel(SECONDARY_OVERLAY_BUTTON_BOUNDS.x, SECONDARY_OVERLAY_BUTTON_BOUNDS.y,
      SECONDARY_OVERLAY_BUTTON_BOUNDS.width, SECONDARY_OVERLAY_BUTTON_BOUNDS.height,
      "#282b30");
    drawText(gameState === GAME_STATES.PAUSED ? "RESTART LEVEL" : "REPLAY LEVEL", GAME_WIDTH / 2,
      SECONDARY_OVERLAY_BUTTON_BOUNDS.y + SECONDARY_OVERLAY_BUTTON_BOUNDS.height / 2,
      9, COLORS.text, "700", "center");
  }
}

function render(distribution = calculateDistribution()) {
  lastDistribution = distribution;
  const progress = getLevelProgress(distribution);
  const hazardWarnings = getHazardWarnings(distribution.connectionStates);
  const interferedConnections = connections.filter(connection =>
    distribution.connectionStates.get(connection.id).interfered
  );
  drawBackground();
  drawHeader(progress, hazardWarnings, interferedConnections);
  drawGridMap(distribution, hazardWarnings);
  drawDistributionPanel(distribution, progress);
  drawStatusBar(distribution);
  if (gameState !== GAME_STATES.PLAYING) {
    drawStateOverlay();
  }
  needsRender = false;
}

let previousFrameTime;
let nextRenderTime;

function gameLoop(timestamp) {
  if (nextRenderTime !== undefined && timestamp + 0.5 < nextRenderTime) {
    window.requestAnimationFrame(gameLoop);
    return;
  }

  const deltaSeconds = previousFrameTime === undefined
    ? 0
    : Math.min((timestamp - previousFrameTime) / 1000, MAX_DELTA_SECONDS);

  previousFrameTime = timestamp;
  if (nextRenderTime === undefined) {
    nextRenderTime = timestamp;
  }
  nextRenderTime += TARGET_FRAME_INTERVAL_MS;
  if (nextRenderTime <= timestamp) {
    nextRenderTime = timestamp + TARGET_FRAME_INTERVAL_MS;
  }
  const distribution = update(deltaSeconds);
  if (distribution) {
    render(distribution);
  } else if (needsRender) {
    render(lastDistribution);
  }
  window.requestAnimationFrame(gameLoop);
}

window.addEventListener("resize", resizeCanvas);
window.addEventListener("keydown", handleKeyDown);
canvas.addEventListener("pointerdown", handlePointerDown);
canvas.addEventListener("pointermove", handlePointerMove);
canvas.addEventListener("pointerup", stopDraggingOutput);
canvas.addEventListener("pointercancel", stopDraggingOutput);
resizeCanvas();
window.requestAnimationFrame(gameLoop);
