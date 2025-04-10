import { NpcManager } from './npc-manager.js';

const gameContainer = document.getElementById('game-container');
const playersContainer = document.getElementById('players-container');
const connectionsSvg = document.getElementById('connections-svg');
const instructionsToggle = document.getElementById('instructions-toggle');
const instructionsPanel = document.getElementById('instructions-panel');
const closeInstructionsButton = document.getElementById('close-instructions');
const backgroundEffectsContainer = document.getElementById('background-effects');

const room = new WebsimSocket();
let npcManager = null;

const PLAYER_SPEED = 2;
const UPDATE_INTERVAL = 50;
const LIKE_EFFECT_DURATION = 600;
const CONNECTION_STRENGTH_UPDATE_INTERVAL = 1000;
const PROXIMITY_RADIUS_PERCENT = 20;
const MAX_CONNECTION_STRENGTH = 100;
const CLICK_STRENGTH_BOOST = 15;
const PROXIMITY_STRENGTH_INCREASE = 0.5;
const CONNECTION_DECAY_RATE = 0.2;
const MIN_CONNECTION_STRENGTH_FOR_LINE = 10;
const CONNECTION_STRENGTH_LEVELS = 5;

let targetX = null;
let targetY = null;
let animationFrameId = null;
let lastUpdateTime = 0;
let connectionStrengthIntervalId = null;

function lerp(start, end, t) {
  return start * (1 - t) + end * t;
}

function updatePlayerElement(playerData, clientId) {
  let playerDiv = document.getElementById(clientId);
  const isNpc = playerData?.isNpc || false;

  if (!playerData) {
    if (playerDiv) {
      playerDiv.remove();
      if (npcManager) {
          npcManager.handleNpcRemoval(clientId);
      }
    }
    return;
  }

  const peerInfo = room.peers[clientId] || {};
  const isSelf = clientId === room.clientId;

  if (!playerDiv) {
    playerDiv = document.createElement('div');
    playerDiv.id = clientId;
    playerDiv.classList.add('player');
    playerDiv.dataset.clientId = clientId;

    if (isNpc) {
        playerDiv.classList.add('npc');
    }

    const avatarDiv = document.createElement('div');
    avatarDiv.classList.add('player-avatar');
    playerDiv.appendChild(avatarDiv);

    const nameDiv = document.createElement('div');
    nameDiv.classList.add('player-name');
    playerDiv.appendChild(nameDiv);

    playersContainer.appendChild(playerDiv);

    if (!isNpc && !isSelf) {
        playerDiv.addEventListener('click', (event) => {
            event.stopPropagation();
            handlePlayerClick(clientId);
        });
    } else if (isNpc) {
        playerDiv.style.pointerEvents = 'none';
        playerDiv.style.cursor = 'default';
    } else { 
        playerDiv.style.cursor = 'default'; 
    }
  }

  playerDiv.style.left = `${playerData.x || 50}%`;
  playerDiv.style.top = `${playerData.y || 50}%`;

  const avatarDiv = playerDiv.querySelector('.player-avatar');
  const nameDiv = playerDiv.querySelector('.player-name');

  avatarDiv.style.backgroundImage = `url(${peerInfo.avatarUrl || playerData.avatarUrl || ''})`;
  if (!peerInfo.avatarUrl && !playerData.avatarUrl && !isNpc) {
      avatarDiv.style.backgroundColor = 'rgba(255, 255, 255, 0.1)';
  }
  nameDiv.textContent = peerInfo.username || playerData.name || 'Soul';

  avatarDiv.classList.toggle('self', isSelf);
  playerDiv.classList.toggle('npc', isNpc);
  avatarDiv.classList.toggle('npc-avatar', isNpc);

  if (isNpc) {
      playerDiv.style.pointerEvents = 'none';
      playerDiv.style.cursor = 'default';
  } else if (isSelf) {
      playerDiv.style.pointerEvents = 'all'; 
      playerDiv.style.cursor = 'default';
  } else { 
      playerDiv.style.pointerEvents = 'all';
      playerDiv.style.cursor = 'pointer';
  }
}

function updateAllPlayers() {
  if (npcManager) {
    npcManager.checkMasterClient();
  }

  for (const clientId in room.presence) {
    updatePlayerElement(room.presence[clientId], clientId);
  }

  const currentElements = playersContainer.querySelectorAll('.player');
  currentElements.forEach(el => {
    if (!room.presence[el.id]) {
      el.remove();
       if (npcManager) {
          npcManager.handleNpcRemoval(el.id);
      }
    }
  });

  drawConnections();
}

function getStrengthClass(strength) {
    if (strength < MIN_CONNECTION_STRENGTH_FOR_LINE) return null;
    const level = Math.ceil((strength / MAX_CONNECTION_STRENGTH) * CONNECTION_STRENGTH_LEVELS);
    return `connection-strength-${Math.max(1, Math.min(level, CONNECTION_STRENGTH_LEVELS))}`;
}

function drawConnections() {
    connectionsSvg.innerHTML = '';
    const players = room.presence;
    const clientIds = Object.keys(players);
    const drawnConnections = new Set();

    clientIds.forEach(clientIdA => {
        const playerA = players[clientIdA];
        if (!playerA || typeof playerA.likes !== 'object' || playerA.x === undefined || playerA.y === undefined || playerA.isNpc) return;

        const playerAElement = document.getElementById(clientIdA);
        if (!playerAElement) return;

        const startX = playerA.x;
        const startY = playerA.y;

        Object.keys(playerA.likes).forEach(clientIdB => {
            const connectionDataA = playerA.likes[clientIdB];
            if (!connectionDataA || typeof connectionDataA.strength !== 'number') return;

            const playerB = players[clientIdB];
            if (!playerB || typeof playerB.likes !== 'object' || playerB.x === undefined || playerB.y === undefined || playerB.isNpc) return;

            const connectionDataB = playerB.likes[clientIdA];
            if (!connectionDataB || typeof connectionDataB.strength !== 'number') return;

            const playerBElement = document.getElementById(clientIdB);
            if (!playerBElement) return;

            const combinedStrength = (connectionDataA.strength + connectionDataB.strength) / 2;

            const strengthClass = getStrengthClass(combinedStrength);
            if (!strengthClass) return;

            const connectionId = [clientIdA, clientIdB].sort().join('-');
            if (drawnConnections.has(connectionId)) return;

            const endX = playerB.x;
            const endY = playerB.y;

            const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            line.setAttribute('x1', startX);
            line.setAttribute('y1', startY);
            line.setAttribute('x2', endX);
            line.setAttribute('y2', endY);
            line.classList.add('connection-line', strengthClass);

            const baseGlowSize = (combinedStrength / MAX_CONNECTION_STRENGTH * 3) + 1;
            line.style.setProperty('--base-glow-size', `${baseGlowSize.toFixed(1)}px`);

            connectionsSvg.appendChild(line);
            drawnConnections.add(connectionId);
        });
    });
}

function handlePlayerClick(targetClientId) {
    const targetPresence = room.presence[targetClientId];
    if (!targetPresence || targetPresence.isNpc) {
        console.log("Cannot interact with NPCs or invalid target.");
        return;
    }
    if (targetClientId === room.clientId) return;

    const selfPresence = room.presence[room.clientId] || {};
    const currentLikes = (selfPresence.likes && typeof selfPresence.likes === 'object') ? { ...selfPresence.likes } : {};

    const targetPlayer = room.presence[targetClientId];
    if (!targetPlayer) return;

    const currentStrength = currentLikes[targetClientId]?.strength || 0;
    const newStrength = Math.min(MAX_CONNECTION_STRENGTH, currentStrength + CLICK_STRENGTH_BOOST);

    currentLikes[targetClientId] = { strength: newStrength };

    console.log(`Increased connection strength with ${targetClientId} to ${newStrength}`);
    room.updatePresence({ likes: currentLikes });

    room.send({
        type: 'like_effect',
        targetId: targetClientId,
        x: targetPlayer.x || '50%',
        y: targetPlayer.y || '50%',
        echo: true
    });
}

function createLikeEffect(x, y) {
    const effect = document.createElement('div');
    effect.classList.add('like-effect');
    effect.textContent = '💖';
    effect.style.left = x;
    effect.style.top = y;
    playersContainer.appendChild(effect);
    setTimeout(() => {
        if (effect.parentNode) {
            effect.remove();
        }
    }, LIKE_EFFECT_DURATION);
}

function updateConnectionStrengths() {
    const selfId = room.clientId;
    const selfPresence = room.presence[selfId];
    if (!selfPresence || !selfPresence.x || !selfPresence.y) return;

    const currentLikes = (selfPresence.likes && typeof selfPresence.likes === 'object') ? { ...selfPresence.likes } : {};
    const updatedLikes = {};
    let needsUpdate = false;

    const selfX = parseFloat(selfPresence.x);
    const selfY = parseFloat(selfPresence.y);

    const originalLikeKeys = new Set(Object.keys(currentLikes));

    for (const otherId in room.presence) {
        if (otherId === selfId || room.presence[otherId].isNpc) continue;

        const otherPresence = room.presence[otherId];
        if (!otherPresence || !otherPresence.x || !otherPresence.y) continue;

        originalLikeKeys.delete(otherId);

        const otherX = parseFloat(otherPresence.x);
        const otherY = parseFloat(otherPresence.y);

        const dx = selfX - otherX;
        const dy = selfY - otherY;
        const distance = Math.sqrt(dx * dx + dy * dy);

        let currentStrength = currentLikes[otherId]?.strength || 0;
        let changed = false;

        if (distance < PROXIMITY_RADIUS_PERCENT) {
            const potentialStrength = Math.min(MAX_CONNECTION_STRENGTH, currentStrength + PROXIMITY_STRENGTH_INCREASE);
            if (potentialStrength > currentStrength) {
                currentStrength = potentialStrength;
                changed = true;
            }
        }

        if (distance >= PROXIMITY_RADIUS_PERCENT && currentStrength > 0) {
            const potentialStrength = Math.max(0, currentStrength - CONNECTION_DECAY_RATE);
            if (potentialStrength < currentStrength) {
                currentStrength = potentialStrength;
                changed = true;
            }
        }

        if (changed || currentStrength > 0) {
            updatedLikes[otherId] = { strength: Math.round(currentStrength * 10) / 10 };
            if (!needsUpdate && JSON.stringify(updatedLikes[otherId]) !== JSON.stringify(currentLikes[otherId])) {
                 needsUpdate = true;
            }
        } else if (currentLikes[otherId]) {
            updatedLikes[otherId] = null;
            needsUpdate = true;
        }
    }

    originalLikeKeys.forEach(otherId => {
        let currentStrength = currentLikes[otherId]?.strength || 0;
        if (currentStrength > 0) {
             currentStrength = Math.max(0, currentStrength - CONNECTION_DECAY_RATE);
             if (currentStrength > 0) {
                updatedLikes[otherId] = { strength: Math.round(currentStrength * 10) / 10 };
             } else {
                updatedLikes[otherId] = null; 
             }
             needsUpdate = true;
        }
    });

    if (needsUpdate) {
        room.updatePresence({ likes: updatedLikes });
    }
}

function gameLoop(timestamp) {
  const selfPresence = room.presence[room.clientId];
  if (!selfPresence || targetX === null || targetY === null) {
    animationFrameId = requestAnimationFrame(gameLoop);
    return;
  }

  const currentX = parseFloat(selfPresence.x || 50);
  const currentY = parseFloat(selfPresence.y || 50);

  const dx = targetX - currentX;
  const dy = targetY - currentY;
  const distance = Math.sqrt(dx * dx + dy * dy);

  const speedPercentage = Math.min(PLAYER_SPEED, distance);

  let newX = currentX;
  let newY = currentY;

  if (distance > 0.1) {
      if (distance > speedPercentage) {
         newX = currentX + (dx / distance) * speedPercentage;
         newY = currentY + (dy / distance) * speedPercentage;
      } else {
         newX = targetX;
         newY = targetY;
      }
  } else {
      newX = targetX;
      newY = targetY;
      targetX = null;
      targetY = null;
  }

   const selfElement = document.getElementById(room.clientId);
   const newXStr = `${newX.toFixed(2)}%`;
   const newYStr = `${newY.toFixed(2)}%`;
   if (selfElement) {
       selfElement.style.left = newXStr;
       selfElement.style.top = newYStr;
   }

  if (timestamp - lastUpdateTime > UPDATE_INTERVAL) {
    room.updatePresence({ x: newXStr, y: newYStr });
    lastUpdateTime = timestamp;
  }

  if (targetX !== null || targetY !== null) {
    animationFrameId = requestAnimationFrame(gameLoop);
  } else {
      if (selfPresence.x !== newXStr || selfPresence.y !== newYStr) {
           room.updatePresence({ x: newXStr, y: newYStr });
      }
      animationFrameId = null;
  }
}

function handleContainerClick(event) {
  const rect = gameContainer.getBoundingClientRect();
  targetX = ((event.clientX - rect.left) / rect.width) * 100;
  targetY = ((event.clientY - rect.top) / rect.height) * 100;

  const playerWidthPercent = (60 / rect.width) * 100;
  const playerHeightPercent = (60 / rect.height) * 100;
  const marginX = playerWidthPercent / 2 + 1;
  const marginY = playerHeightPercent / 2 + 1;

  targetX = Math.max(marginX, Math.min(100 - marginX, targetX));
  targetY = Math.max(marginY, Math.min(100 - marginY, targetY));

  if (animationFrameId === null) {
    lastUpdateTime = performance.now();
    animationFrameId = requestAnimationFrame(gameLoop);
  }
}

function toggleInstructions() {
    instructionsPanel.classList.toggle('hidden');
}

instructionsToggle.addEventListener('click', toggleInstructions);
closeInstructionsButton.addEventListener('click', toggleInstructions);

async function initializeGame() {
  try {
    await room.initialize();
    console.log('Connected to Digital Eden:', room.clientId);

    npcManager = new NpcManager(room);

    npcManager.checkMasterClient();

    updateAllPlayers();

    const selfPresence = room.presence[room.clientId];
    const initialX = selfPresence?.x || `${50 + (Math.random() - 0.5) * 40}%`;
    const initialY = selfPresence?.y || `${50 + (Math.random() - 0.5) * 40}%`;
    const initialLikes = (selfPresence && typeof selfPresence.likes === 'object' && selfPresence.likes !== null) ? selfPresence.likes : {};

    if (!selfPresence || !selfPresence.x || !selfPresence.y || typeof selfPresence.likes === 'undefined' || selfPresence.likes === null) {
         room.updatePresence({ x: initialX, y: initialY, likes: initialLikes });
    }

    room.subscribePresence((presence) => {
      updateAllPlayers();
    });

    room.onmessage = (event) => {
        const data = event.data;
        switch (data.type) {
            case "connected":
                console.log(`Client ${data.clientId}, ${data.username} connected`);
                npcManager.checkMasterClient();
                break;
            case "disconnected":
                console.log(`Client ${data.clientId}, ${data.username} disconnected`);
                 const playerElement = document.getElementById(data.clientId);
                 if (playerElement) playerElement.remove();
                 setTimeout(() => {
                     npcManager.checkMasterClient();
                     updateAllPlayers();
                 }, 50);
                break;
            case "like_effect":
                 const targetPlayer = room.presence[data.targetId];
                 if (targetPlayer && !targetPlayer.isNpc) {
                    createLikeEffect(data.x, data.y);
                 }
                break;
            default:
                break;
        }
    };

    gameContainer.addEventListener('click', handleContainerClick);
    gameContainer.addEventListener('touchstart', (event) => {
        if (event.touches.length === 1) handleContainerClick(event.touches[0]);
    }, { passive: true });
     gameContainer.addEventListener('touchmove', (event) => {
        if (event.touches.length === 1) {
             event.preventDefault();
            handleContainerClick(event.touches[0]);
        }
    }, { passive: false });

    connectionStrengthIntervalId = setInterval(updateConnectionStrengths, CONNECTION_STRENGTH_UPDATE_INTERVAL);
  } catch (error) {
    console.error("Failed to initialize room:", error);
    gameContainer.innerHTML = `<p style="color: red; padding: 20px;">Error connecting to the game. Please try refreshing.</p>`;
  }
}

initializeGame();

document.addEventListener('visibilitychange', () => {
    if (npcManager) {
        npcManager.handleVisibilityChange();
    }
    if (document.visibilityState === 'hidden') {
        if (connectionStrengthIntervalId) {
            clearInterval(connectionStrengthIntervalId);
            connectionStrengthIntervalId = null;
        }
    } else if (document.visibilityState === 'visible') {
         if (!connectionStrengthIntervalId) {
             connectionStrengthIntervalId = setInterval(updateConnectionStrengths, CONNECTION_STRENGTH_UPDATE_INTERVAL);
         }
    }
});