import { NpcManager } from './npc-manager.js';
import { updateNpcs } from './npc-renderer.js';
import { drawConnections, MAX_CONNECTION_STRENGTH } from './connections.js';

const gameContainer = document.getElementById('game-container');
const playersContainer = document.getElementById('players-container');
const npcsContainer = document.getElementById('npcs-container');
const connectionsSvg = document.getElementById('connections-svg');
const instructionsToggle = document.getElementById('instructions-toggle');
const instructionsPanel = document.getElementById('instructions-panel');
const closeInstructionsButton = document.getElementById('close-instructions');

const PLAYER_SPEED = 2;
const UPDATE_INTERVAL = 50;
const LIKE_EFFECT_DURATION = 600;
const CONNECTION_STRENGTH_UPDATE_INTERVAL = 1000;
const PROXIMITY_RADIUS_PERCENT = 20;
const CLICK_STRENGTH_BOOST = 15;
const NPC_CLICK_STRENGTH_BOOST = 10;
const PROXIMITY_STRENGTH_INCREASE = 0.5;
const CONNECTION_DECAY_RATE = 0.2;
const NPC_ROOM_STATE_KEY = 'npcs';

const room = new WebsimSocket();
let npcManager = null;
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
  const peerInfo = room.peers[clientId] || {};
  const isSelf = clientId === room.clientId;
  const isNpc = clientId.startsWith('npc-');

  if (isNpc) {
    if (playerDiv && playerDiv.parentElement === playersContainer) {
        playerDiv.remove();
    }
    return;
  }

  if (!playerData) {
    if (playerDiv) {
        playerDiv.remove();
    }
    return;
  }

  if (!playerDiv || playerDiv.parentElement !== playersContainer) {
    if (playerDiv) playerDiv.remove();

    playerDiv = document.createElement('div');
    playerDiv.id = clientId;
    playerDiv.classList.add('player');
    playerDiv.dataset.clientId = clientId;

    const avatarDiv = document.createElement('div');
    avatarDiv.classList.add('player-avatar');
    playerDiv.appendChild(avatarDiv);

    const nameDiv = document.createElement('div');
    nameDiv.classList.add('player-name');
    playerDiv.appendChild(nameDiv);

    playersContainer.appendChild(playerDiv);

    if (!isSelf) {
        playerDiv.addEventListener('click', (event) => {
            event.stopPropagation();
            handleInteractionClick(clientId);
        });
    }
  }

  playerDiv.style.left = `${playerData.x || 50}%`;
  playerDiv.style.top = `${playerData.y || 50}%`;

  const avatarDiv = playerDiv.querySelector('.player-avatar');
  const nameDiv = playerDiv.querySelector('.player-name');

  avatarDiv.style.backgroundImage = `url(${peerInfo.avatarUrl || ''})`;
    if (!peerInfo.avatarUrl) {
        avatarDiv.style.backgroundColor = 'rgba(255, 255, 255, 0.1)';
    } else {
        avatarDiv.style.backgroundColor = 'transparent';
    }
  nameDiv.textContent = peerInfo.username || 'Soul';

  avatarDiv.classList.toggle('self', isSelf);
  playerDiv.style.pointerEvents = 'all';
  playerDiv.style.cursor = isSelf ? 'default' : 'pointer';
}

function updatePlayers() {
  const currentPresence = room.presence || {};
  const playerElements = playersContainer.querySelectorAll('.player');

  for (const clientId in currentPresence) {
    updatePlayerElement(currentPresence[clientId], clientId);
  }

  playerElements.forEach(el => {
    if (!currentPresence[el.id]) {
      el.remove();
    }
  });
}

function handleInteractionClick(targetId) {
    if (targetId === room.clientId) return;

    const isTargetNpc = targetId.startsWith('npc-');
    const targetData = isTargetNpc ? (room.roomState[NPC_ROOM_STATE_KEY] || {})[targetId] : room.presence[targetId];

    if (!targetData) {
        console.log("Target not found:", targetId);
        return;
    }

    const selfPresence = room.presence[room.clientId] || {};
    const currentLikes = (selfPresence.likes && typeof selfPresence.likes === 'object') ? { ...selfPresence.likes } : {};

    const currentStrength = currentLikes[targetId]?.strength || 0;
    const boost = isTargetNpc ? NPC_CLICK_STRENGTH_BOOST : CLICK_STRENGTH_BOOST;
    const newStrength = Math.min(MAX_CONNECTION_STRENGTH, currentStrength + boost);

    currentLikes[targetId] = { strength: newStrength };

    console.log(`Increased connection strength with ${targetId} to ${newStrength}`);
    room.updatePresence({ likes: currentLikes });

    if (isTargetNpc) {
        room.send({
            type: 'npc_interaction',
            npcId: targetId,
            interactionType: 'click',
        });
         createLikeEffect(targetData.x || '50%', targetData.y || '50%');
    } else {
        room.send({
            type: 'like_effect',
            targetId: targetId,
            x: targetData.x || '50%',
            y: targetData.y || '50%',
            echo: true
        });
    }
}

function createLikeEffect(xPercent, yPercent) {
    const effect = document.createElement('div');
    effect.classList.add('like-effect');
    effect.textContent = '💖';
    effect.style.left = xPercent;
    effect.style.top = yPercent;
    gameContainer.appendChild(effect);
    effect.style.zIndex = 5;
    setTimeout(() => {
        if (effect.parentNode) {
            effect.remove();
        }
    }, LIKE_EFFECT_DURATION);
}

function updateConnectionStrengths() {
    const selfId = room.clientId;
    const selfPresence = room.presence[selfId];
    if (!selfPresence || selfPresence.x === undefined || selfPresence.y === undefined) return;

    const currentLikes = (selfPresence.likes && typeof selfPresence.likes === 'object') ? { ...selfPresence.likes } : {};
    const updatedLikes = {};
    let needsUpdate = false;

    const selfX = parseFloat(selfPresence.x);
    const selfY = parseFloat(selfPresence.y);

    const allTargets = { ...room.presence, ...(room.roomState[NPC_ROOM_STATE_KEY] || {}) };
    const processedTargetIds = new Set(Object.keys(currentLikes));

    for (const targetId in allTargets) {
        if (targetId === selfId) continue;

        const targetData = allTargets[targetId];
        if (!targetData || targetData.x === undefined || targetData.y === undefined) continue;

        processedTargetIds.add(targetId);

        const targetX = parseFloat(targetData.x);
        const targetY = parseFloat(targetData.y);

        const dx = selfX - targetX;
        const dy = selfY - targetY;
        const distance = Math.sqrt(dx * dx + dy * dy);

        let currentStrength = currentLikes[targetId]?.strength || 0;
        let changed = false;
        const isTargetNpc = targetId.startsWith('npc-');

        if (!isTargetNpc && distance < PROXIMITY_RADIUS_PERCENT) {
            const potentialStrength = Math.min(MAX_CONNECTION_STRENGTH, currentStrength + PROXIMITY_STRENGTH_INCREASE);
            if (potentialStrength > currentStrength) {
                currentStrength = potentialStrength;
                changed = true;
            }
        } else if (currentStrength > 0 && (isTargetNpc || distance >= PROXIMITY_RADIUS_PERCENT)) {
            const potentialStrength = Math.max(0, currentStrength - CONNECTION_DECAY_RATE);
             if (potentialStrength < currentStrength) {
                currentStrength = potentialStrength;
                changed = true;
            }
        }

        if (changed || currentStrength > 0) {
            const newStrengthRounded = Math.round(currentStrength * 10) / 10;
             if (!currentLikes[targetId] || newStrengthRounded !== (currentLikes[targetId]?.strength || 0)) {
                 updatedLikes[targetId] = { strength: newStrengthRounded };
                 needsUpdate = true;
             } else {
                 updatedLikes[targetId] = currentLikes[targetId];
             }
        } else if (currentLikes[targetId] && currentStrength <= 0) {
            updatedLikes[targetId] = null;
            needsUpdate = true;
        }
    }

     Object.keys(currentLikes).forEach(likedId => {
        if (!allTargets[likedId]) {
             let currentStrength = currentLikes[likedId]?.strength || 0;
             if (currentStrength > 0) {
                 currentStrength = Math.max(0, currentStrength - CONNECTION_DECAY_RATE);
                 if (currentStrength > 0) {
                     updatedLikes[likedId] = { strength: Math.round(currentStrength * 10) / 10 };
                 } else {
                     updatedLikes[likedId] = null;
                 }
                 needsUpdate = true;
             }
        } else if (!updatedLikes.hasOwnProperty(likedId) && currentLikes[likedId] !== null) {
             updatedLikes[likedId] = currentLikes[likedId];
        }
     });

    if (needsUpdate) {
        room.updatePresence({ likes: updatedLikes });
    }
}

function gameLoop(timestamp) {
  const selfPresence = room.presence[room.clientId];

  if (selfPresence && targetX !== null && targetY !== null) {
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
             targetX = null;
             targetY = null;
          }

          const newXStr = `${newX.toFixed(2)}%`;
          const newYStr = `${newY.toFixed(2)}%`;

           const selfElement = document.getElementById(room.clientId);
           if (selfElement) {
               selfElement.style.left = newXStr;
               selfElement.style.top = newYStr;
           }

          if (timestamp - lastUpdateTime > UPDATE_INTERVAL) {
            room.updatePresence({ x: newXStr, y: newYStr });
            lastUpdateTime = timestamp;
          }
      } else {
           if (selfPresence.x !== `${targetX.toFixed(2)}%` || selfPresence.y !== `${targetY.toFixed(2)}%`) {
               room.updatePresence({ x: `${targetX.toFixed(2)}%`, y: `${targetY.toFixed(2)}%` });
          }
          targetX = null;
          targetY = null;
      }
  } else {
       if (targetX === null && targetY === null && selfPresence && (selfPresence.x !== `${parseFloat(selfPresence.x || 50).toFixed(2)}%` || selfPresence.y !== `${parseFloat(selfPresence.y || 50).toFixed(2)}%`)) {
       }
  }

  drawConnections(room, connectionsSvg, NPC_ROOM_STATE_KEY);

  animationFrameId = requestAnimationFrame(gameLoop);
}

function handleContainerClick(event) {
  const rect = gameContainer.getBoundingClientRect();
  let clickX = ((event.clientX - rect.left) / rect.width) * 100;
  let clickY = ((event.clientY - rect.top) / rect.height) * 100;

  targetX = clickX;
  targetY = clickY;

  if (animationFrameId === null) {
    lastUpdateTime = performance.now();
    animationFrameId = requestAnimationFrame(gameLoop);
  }
}

async function initializeGame() {
  try {
    await room.initialize();

    npcManager = new NpcManager(room);

    room.subscribeRoomState((currentRoomState) => {
        if (currentRoomState && currentRoomState[NPC_ROOM_STATE_KEY]) {
             updateNpcs(currentRoomState[NPC_ROOM_STATE_KEY], npcsContainer);
        } else {
            updateNpcs({}, npcsContainer);
        }
        drawConnections(room, connectionsSvg, NPC_ROOM_STATE_KEY);
    });

    npcManager.checkMasterClient();

    updatePlayers();
    updateNpcs(room.roomState[NPC_ROOM_STATE_KEY] || {}, npcsContainer);

    const selfPresence = room.presence[room.clientId];
    const initialX = selfPresence?.x || `${50 + (Math.random() - 0.5) * 40}%`;
    const initialY = selfPresence?.y || `${50 + (Math.random() - 0.5) * 40}%`;
    const initialLikes = (selfPresence && typeof selfPresence.likes === 'object' && selfPresence.likes !== null) ? selfPresence.likes : {};

    if (!selfPresence || !selfPresence.x || !selfPresence.y || typeof selfPresence.likes === 'undefined' || selfPresence.likes === null) {
         room.updatePresence({ x: initialX, y: initialY, likes: initialLikes });
    }

    room.subscribePresence((presence) => {
      updatePlayers();
      drawConnections(room, connectionsSvg, NPC_ROOM_STATE_KEY);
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
                 if (playerElement && !playerElement.classList.contains('npc')) playerElement.remove();
                 setTimeout(() => {
                     npcManager.checkMasterClient();
                     updatePlayers();
                     drawConnections(room, connectionsSvg, NPC_ROOM_STATE_KEY);
                 }, 50);
                break;
            case "like_effect":
                 const targetPlayer = room.presence[data.targetId];
                 if (targetPlayer && !data.targetId.startsWith('npc-')) {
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

    animationFrameId = requestAnimationFrame(gameLoop);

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
         if (animationFrameId) {
            cancelAnimationFrame(animationFrameId);
            animationFrameId = null;
         }
    } else if (document.visibilityState === 'visible') {
         if (!connectionStrengthIntervalId) {
             connectionStrengthIntervalId = setInterval(updateConnectionStrengths, CONNECTION_STRENGTH_UPDATE_INTERVAL);
         }
          if (!animationFrameId) {
            lastUpdateTime = performance.now();
            animationFrameId = requestAnimationFrame(gameLoop);
         }
    }
});