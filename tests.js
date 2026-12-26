(function runPowerManagerTests() {
  const results = document.querySelector("#test-results");
  const originalPlayFeedbackSound = playFeedbackSound;
  const state = {
    currentLevel,
    gameState,
    peakHourActive,
    peakCountdownSeconds,
    peakBalanceSecondsRemaining,
    needsRender,
    lastDistribution,
    selectedGeneratorId,
    imbalanceTimerStarted,
    imbalanceSeconds,
    currentScore,
    totalDemandMW,
    dualTargetStreakSeconds,
    longestDualTargetStreakSeconds,
    rewardedTargetStreakSeconds,
    precisionBonusAwarded,
    precisionBonusCount,
    balanceCompletions,
    animationTime,
    previousPowerFlowActive,
    previousGridWarning,
    successEffectSecondsRemaining,
    generators: generators.map(generator => ({
      active: generator.active,
      outputMW: generator.outputMW,
      targetOutputMW: generator.targetOutputMW,
      normalTargetOutputMW: generator.normalTargetOutputMW,
      peakTargetOutputMW: generator.peakTargetOutputMW,
      maxOutputMW: generator.maxOutputMW
    })),
    consumers: consumers.map(consumer => ({
      demandMW: consumer.demandMW,
      acceptablePowerRange: consumer.acceptablePowerRange
        ? { ...consumer.acceptablePowerRange }
        : undefined
    })),
    connections: connections.map(connection => connection.blocked),
    hazards: hazards.map(hazard => ({
      active: hazard.active,
      x: hazard.x,
      y: hazard.y,
      pathDistance: hazard.pathDistance,
      direction: hazard.direction,
      phase: hazard.phase,
      collisionX: hazard.collisionBounds.x,
      collisionY: hazard.collisionBounds.y
    }))
  };
  const failures = [];
  const originalAwardPoints = awardPoints;
  const originalPlayFeedbackSequence = playFeedbackSequence;
  const originalCalculateDistribution = calculateDistribution;
  const originalConnectionIntersectsBounds = connectionIntersectsBounds;
  let passed = 0;

  function assert(condition, message) {
    if (!condition) {
      throw new Error(message);
    }
  }

  function test(name, run) {
    try {
      run();
      passed += 1;
    } catch (error) {
      failures.push(`${name}: ${error.message}`);
    }
  }

  function configureLevel(level, peak) {
    currentLevel = level;
    setPeakHourActive(peak);
    for (const generator of generators) {
      generator.active = true;
      generator.outputMW = generator.targetOutputMW;
    }
    for (const connection of connections) {
      connection.blocked = false;
    }
    for (const hazard of hazards) {
      hazard.active = false;
    }
  }

  function assertAllLoadsServed(distribution, level, phase) {
    for (const consumer of consumers) {
      const delivery = distribution.deliveryByConsumer[consumer.id];
      assert(
        delivery.deliveredMW === consumer.demandMW,
        `Level ${level} ${phase}: ${consumer.id} received ${delivery.deliveredMW}/${consumer.demandMW} MW.`
      );
    }
  }

  try {
    gameState = GAME_STATES.PAUSED;
    playFeedbackSound = () => {};
    awardPoints = () => {};
    playFeedbackSequence = () => {};

    test("Easy classification and timing rules", () => {
      assert(LEVEL_CONFIGURATIONS.length === 2, "Expected two configured levels.");
      assert(
        LEVEL_CONFIGURATIONS.every(level => level.difficulty === "EASY"),
        "Both levels must be labeled EASY."
      );
      assert(HAZARD_WARNING_SECONDS >= 2, "Hazard warnings must provide at least two seconds.");
      assert(IMBALANCE_FAILURE_SECONDS === 60, "Easy recovery window must remain 60 seconds.");
      assert(PEAK_BALANCE_DURATION_SECONDS === 20, "Peak hold must remain 20 seconds.");
    });

    test("Canvas resolution stays bounded on desktop and mobile scales", () => {
      assert(getCanvasPixelRatio(1, 1) === 1, "Desktop scale should use native resolution.");
      assert(
        Math.abs(getCanvasPixelRatio(0.4, 3) - 1.2) < 1e-9,
        "Mobile backing resolution should follow its displayed size."
      );
      assert(getCanvasPixelRatio(1, 3) === MAX_CANVAS_PIXEL_RATIO, "High-DPI output should be capped.");
    });

    test("All generator outputs, activation states, demand phases, and routes", () => {
      let combinations = 0;
      for (let level = 1; level <= LEVEL_CONFIGURATIONS.length; level += 1) {
        for (const peak of [false, true]) {
          configureLevel(level, peak);
          const demandMW = getTotalDemandMW();
          for (const eastFeedBlocked of [false, true]) {
            connections.find(connection => connection.id === "east-feed").blocked =
              eastFeedBlocked;
            for (let activeMask = 0; activeMask < 4; activeMask += 1) {
              for (let hydroMW = 0; hydroMW <= generators[0].maxOutputMW; hydroMW += 1) {
                for (let windMW = 0; windMW <= generators[1].maxOutputMW; windMW += 1) {
                  generators[0].active = (activeMask & 1) !== 0;
                  generators[0].outputMW = hydroMW;
                  generators[1].active = (activeMask & 2) !== 0;
                  generators[1].outputMW = windMW;
                  const distribution = calculateDistribution();

                  assert(
                    distribution.totalDeliveredMW >= 0
                      && distribution.totalDeliveredMW <= demandMW,
                    `Level ${level}, peak ${peak}, mask ${activeMask}, outputs ${hydroMW}/${windMW}: invalid total delivery.`
                  );
                  for (const consumer of consumers) {
                    const delivery = distribution.deliveryByConsumer[consumer.id];
                    assert(
                      delivery.deliveredMW >= 0
                        && delivery.deliveredMW <= consumer.demandMW,
                      `${consumer.id} delivery is outside its demand range.`
                    );
                  }
                  combinations += 1;
                }
              }
            }
          }
        }
      }
      assert(combinations > 30000, `Expected an exhaustive matrix; ran ${combinations} cases.`);
      results.dataset.combinations = String(combinations);
    });

    test("Level 01 uses two learning stages", () => {
      configureLevel(1, false);
      generators.forEach(generator => {
        generator.active = false;
      });
      connections.find(connection => connection.id === "east-feed").blocked = true;
      let progress = getLevelProgress(calculateDistribution());
      assert(progress.step === "STEP 1 OF 2", "Activation should be stage one.");

      generators.forEach(generator => {
        generator.active = true;
        generator.outputMW = generator.targetOutputMW;
      });
      progress = getLevelProgress(calculateDistribution());
      assert(progress.step === "STEP 1 OF 2", "Restoring the clinic route should remain stage one.");
      assert(progress.instruction === "RESTORE BLOCKED ROUTES", "Stage one should direct route restoration.");

      connections.find(connection => connection.id === "east-feed").blocked = false;
      progress = getLevelProgress(calculateDistribution());
      assert(progress.step.startsWith("STEP 2 OF 2"), "Balancing should be stage two.");
    });

    test("Both levels balance at normal and peak setpoints", () => {
      for (let level = 1; level <= LEVEL_CONFIGURATIONS.length; level += 1) {
        for (const peak of [false, true]) {
          configureLevel(level, peak);
          const distribution = calculateDistribution();
          assert(
            getTotalGenerationMW() === getTotalDemandMW(),
            `Level ${level} ${peak ? "peak" : "normal"} setpoints do not match demand.`
          );
          assertAllLoadsServed(distribution, level, peak ? "peak" : "normal");
          assert(
            arePriorityTargetsInRange(distribution),
            `Level ${level} ${peak ? "peak" : "normal"} must satisfy both targets.`
          );
          assert(isGridBalanced(distribution), `Level ${level} failed its baseline balance.`);
        }
      }
    });

    test("One distribution calculation is reused for the game frame", () => {
      configureLevel(1, false);
      gameState = GAME_STATES.PLAYING;
      let calculationCount = 0;
      calculateDistribution = () => {
        calculationCount += 1;
        return originalCalculateDistribution();
      };
      const distribution = update(0.016);
      render(distribution);
      assert(calculationCount === 1, `Expected one distribution calculation, got ${calculationCount}.`);
    });

    test("Runtime collision checks only inspect hazard-affected routes", () => {
      configureLevel(2, true);
      hazards.forEach(hazard => {
        hazard.active = true;
      });
      let collisionCheckCount = 0;
      connectionIntersectsBounds = (...argumentsList) => {
        collisionCheckCount += 1;
        return originalConnectionIntersectsBounds(...argumentsList);
      };
      calculateDistribution();
      assert(
        collisionCheckCount <= hazards.length,
        `Expected at most ${hazards.length} runtime geometry checks, got ${collisionCheckCount}.`
      );
    });

    test("Concurrent hazards remain recoverable and predictable", () => {
      for (let level = 1; level <= LEVEL_CONFIGURATIONS.length; level += 1) {
        configureLevel(level, true);
        for (const generator of generators) {
          generator.outputMW = generator.maxOutputMW;
        }
        for (const hazard of hazards) {
          hazard.active = true;
        }

        const seenInterference = new Set();
        const seenWarnings = new Set();
        let fullTwoSecondWarningSeen = false;
        for (let step = 0; step < 500; step += 1) {
          updateHazards(0.05);
          const distribution = calculateDistribution();
          assertAllLoadsServed(distribution, level, "concurrent hazards");
          assert(
            arePriorityTargetsInRange(distribution),
            `Level ${level} lost a priority target during simultaneous hazards.`
          );
          for (const [connectionId, status] of distribution.connectionStates) {
            if (status.interfered) {
              seenInterference.add(connectionId);
            }
          }
          const warnings = getHazardWarnings(distribution.connectionStates);
          for (const [connectionId, warning] of warnings) {
            seenWarnings.add(connectionId);
            if (warning.secondsUntilImpact >= 1.9) {
              fullTwoSecondWarningSeen = true;
            }
          }
        }
        for (const hazard of hazards) {
          const connectionId = hazard.warningConnectionIds[0];
          assert(
            seenInterference.has(connectionId),
            `Level ${level} hazard "${hazard.id}" never interfered with ${connectionId}.`
          );
          assert(
            seenWarnings.has(connectionId),
            `Level ${level} hazard "${hazard.id}" never warned before impact.`
          );
        }
        assert(fullTwoSecondWarningSeen, "No hazard warning reached the two-second horizon.");
      }
    });

    test("A balanced 20-second peak hold completes the level", () => {
      configureLevel(1, true);
      for (const hazard of hazards) {
        hazard.active = false;
      }
      gameState = GAME_STATES.PLAYING;
      imbalanceTimerStarted = true;
      peakBalanceSecondsRemaining = PEAK_BALANCE_DURATION_SECONDS;
      const previousCompletionCount = balanceCompletions;
      update(PEAK_BALANCE_DURATION_SECONDS);
      assert(gameState === GAME_STATES.COMPLETED, "Peak hold did not complete the level.");
      assert(peakBalanceSecondsRemaining === 0, "Peak hold timer did not reach zero.");
      assert(
        balanceCompletions === previousCompletionCount + 1,
        "Level completion was not counted."
      );
    });

    test("Level transition carries run score; retry resets it", () => {
      currentLevel = 1;
      gameState = GAME_STATES.COMPLETED;
      currentScore = 125;
      longestDualTargetStreakSeconds = 12;
      precisionBonusAwarded = true;
      precisionBonusCount = 1;
      balanceCompletions = 1;
      advanceLevel();
      assert(currentLevel === 2, "Completion did not advance to Level 02.");
      assert(gameState === GAME_STATES.PLAYING, "Next level did not start.");
      assert(currentScore === 125, "Run score was not carried into Level 02.");
      assert(balanceCompletions === 1, "Run completion count was not carried forward.");

      gameState = GAME_STATES.COMPLETED;
      resetLevel();
      assert(gameState === GAME_STATES.START, "Retry did not return to the start state.");
      assert(currentLevel === 2, "Retry changed the current level.");
      assert(currentScore === 0, "Retry did not reset the run score.");
      assert(balanceCompletions === 0, "Retry did not reset run completion metrics.");
    });
  } finally {
    playFeedbackSound = originalPlayFeedbackSound;
    awardPoints = originalAwardPoints;
    playFeedbackSequence = originalPlayFeedbackSequence;
    calculateDistribution = originalCalculateDistribution;
    connectionIntersectsBounds = originalConnectionIntersectsBounds;
    currentLevel = state.currentLevel;
    gameState = state.gameState;
    peakHourActive = state.peakHourActive;
    peakCountdownSeconds = state.peakCountdownSeconds;
    peakBalanceSecondsRemaining = state.peakBalanceSecondsRemaining;
    needsRender = state.needsRender;
    lastDistribution = state.lastDistribution;
    selectedGeneratorId = state.selectedGeneratorId;
    imbalanceTimerStarted = state.imbalanceTimerStarted;
    imbalanceSeconds = state.imbalanceSeconds;
    currentScore = state.currentScore;
    totalDemandMW = state.totalDemandMW;
    dualTargetStreakSeconds = state.dualTargetStreakSeconds;
    longestDualTargetStreakSeconds = state.longestDualTargetStreakSeconds;
    rewardedTargetStreakSeconds = state.rewardedTargetStreakSeconds;
    precisionBonusAwarded = state.precisionBonusAwarded;
    precisionBonusCount = state.precisionBonusCount;
    balanceCompletions = state.balanceCompletions;
    animationTime = state.animationTime;
    previousPowerFlowActive = state.previousPowerFlowActive;
    previousGridWarning = state.previousGridWarning;
    successEffectSecondsRemaining = state.successEffectSecondsRemaining;
    generators.forEach((generator, index) => Object.assign(generator, state.generators[index]));
    consumers.forEach((consumer, index) => {
      consumer.demandMW = state.consumers[index].demandMW;
      consumer.acceptablePowerRange = state.consumers[index].acceptablePowerRange;
    });
    connections.forEach((connection, index) => {
      connection.blocked = state.connections[index];
    });
    hazards.forEach((hazard, index) => {
      const saved = state.hazards[index];
      hazard.active = saved.active;
      hazard.x = saved.x;
      hazard.y = saved.y;
      hazard.pathDistance = saved.pathDistance;
      hazard.direction = saved.direction;
      hazard.phase = saved.phase;
      hazard.collisionBounds.x = saved.collisionX;
      hazard.collisionBounds.y = saved.collisionY;
    });
  }

  const total = passed + failures.length;
  results.textContent = failures.length === 0
    ? `PASS: ${passed} tests; ${results.dataset.combinations} generator/demand combinations checked.`
    : `FAIL: ${passed}/${total} tests passed.\n${failures.join("\n")}`;
  document.body.dataset.tests = failures.length === 0 ? "passed" : "failed";
})();
