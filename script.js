import { NpcManager } from './npc-manager.js';

const gameContainer = document.getElementById('game-container');
const playersContainer = document.getElementById('players-container');
const npcsContainer = document.createElement('div'); // Create a dedicated container for NPCs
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
const NPC_ROOM_STATE_KEY = 'npcs'; // Consistent key

let targetX = null;
let targetY = null;
let animationFrameId = null;
let lastUpdateTime = 0;
let connectionStrengthIntervalId = null;

function lerp(start, end, t) {
  return start * (1 - t) + end * t;
}

// --- Player Element Handling (from Presence) ---
function updatePlayerElement(playerData, clientId) {
  let playerDiv = document.getElementById(clientId);
  const peerInfo = room.peers[clientId] || {}; // Get peer info for name/avatar
  const isSelf = clientId === room.clientId;

  if (!playerData) { // Player disconnected or presence removed
    if (playerDiv) {
      playerDiv.remove();
    }
    return;
  }

  // Create player element if it doesn't exist
  if (!playerDiv) {
    playerDiv = document.createElement('div');
    playerDiv.id = clientId;
    playerDiv.classList.add('player');
    playerDiv.dataset.clientId = clientId; // Keep for potential debugging

    const avatarDiv = document.createElement('div');
    avatarDiv.classList.add('player-avatar');
    playerDiv.appendChild(avatarDiv);

    const nameDiv = document.createElement('div');
    nameDiv.classList.add('player-name');
    playerDiv.appendChild(nameDiv);

    playersContainer.appendChild(playerDiv);

    // Add click listener for liking other players
    if (!isSelf) {
        playerDiv.addEventListener('click', (event) => {
            event.stopPropagation();
            handlePlayerClick(clientId);
        });
    } else {
         playerDiv.style.cursor = 'default'; // Self is not clickable
    }
  }

  // Update position
  playerDiv.style.left = `${playerData.x || 50}%`;
  playerDiv.style.top = `${playerData.y || 50}%`;

  // Update appearance
  const avatarDiv = playerDiv.querySelector('.player-avatar');
  const nameDiv = playerDiv.querySelector('.player-name');

  avatarDiv.style.backgroundImage = `url(${peerInfo.avatarUrl || ''})`;
  if (!peerInfo.avatarUrl) {
      avatarDiv.style.backgroundColor = 'rgba(255, 255, 255, 0.1)'; // Default appearance
  }
  nameDiv.textContent = peerInfo.username || 'Soul'; // Use peer username

  avatarDiv.classList.toggle('self', isSelf);

   // Ensure correct cursor/pointer events based on self status
   playerDiv.style.pointerEvents = 'all';
   playerDiv.style.cursor = isSelf ? 'default' : 'pointer';
}

// --- NPC Element Handling (from RoomState) ---
function updateNpcElement(npcData, npcId) {
    let npcDiv = document.getElementById(npcId);

    if (!npcData) { // NPC removed from roomState (set to null)
        if (npcDiv) {
            npcDiv.remove();
        }
        return;
    }

    // Create NPC element if it doesn't exist
    if (!npcDiv) {
        npcDiv = document.createElement('div');
        npcDiv.id = npcId;
        // Apply both 'player' for base layout and 'npc' for specific styling
        npcDiv.classList.add('player', 'npc');
        npcDiv.dataset.npcId = npcId; // Keep for potential debugging

        const avatarDiv = document.createElement('div');
        avatarDiv.classList.add('player-avatar'); // Use same class structure
        npcDiv.appendChild(avatarDiv);

        const nameDiv = document.createElement('div');
        nameDiv.classList.add('player-name');
        npcDiv.appendChild(nameDiv);

        npcsContainer.appendChild(npcDiv); // Add to the dedicated NPC container

        // NPCs are not interactive
        npcDiv.style.pointerEvents = 'none';
        npcDiv.style.cursor = 'default';
    }

    // Update position
    npcDiv.style.left = `${npcData.x || 50}%`;
    npcDiv.style.top = `${npcData.y || 50}%`;

    // Update appearance (NPC specific)
    const avatarDiv = npcDiv.querySelector('.player-avatar');
    const nameDiv = npcDiv.querySelector('.player-name');

    // NPCs typically won't have avatars from peerInfo, use styles
    avatarDiv.style.backgroundImage = ''; // Clear any potential inherited background
    nameDiv.textContent = npcData.name || 'Wisp';

    // Ensure NPC specific classes are present (might be redundant but safe)
    npcDiv.classList.add('npc');
    avatarDiv.classList.add('npc-avatar'); // Add specific class if needed by theme.css
}

// Update all player elements based on current presence
function updatePlayers() {
  const currentPresence = room.presence;
  const playerElements = playersContainer.querySelectorAll('.player'); // Only select direct children

  // Update existing players and add new ones
  for (const clientId in currentPresence) {
    const playerData = currentPresence[clientId];
    // Ensure we only process actual player presence, not accidental NPC data if any sneaks in
    if (playerData && !clientId.startsWith('npc-')) { // Check prefix just in case
         updatePlayerElement(playerData, clientId);
    }
  }

  // Remove players that are no longer in presence
  playerElements.forEach(el => {
    if (!currentPresence[el.id]) {
      el.remove();
    }
  });
}

// Update all NPC elements based on roomState
function updateNpcs(npcsData = {}) {
    const currentNpcIds = new Set(Object.keys(npcsData).filter(id => npcsData[id] !== null));
    const npcElements = npcsContainer.querySelectorAll('.player.npc');

    // Update existing NPCs and add new ones
    for (const npcId in npcsData) {
        const npcData = npcsData[npcId];
        updateNpcElement(npcData, npcId); // This function handles creation or update
    }

    // Remove NPC elements that are no longer in the state (or are null)
    npcElements.forEach(el => {
        if (!currentNpcIds.has(el.id)) {
            el.remove();
        }
    });
}

function getStrengthClass(strength) {
    if (strength < MIN_CONNECTION_STRENGTH_FOR_LINE) return null;
    const level = Math.ceil((strength / MAX_CONNECTION_STRENGTH) * CONNECTION_STRENGTH_LEVELS);
    return `connection-strength-${Math.max(1, Math.min(level, CONNECTION_STRENGTH_LEVELS))}`;
}

function drawConnections() {
    connectionsSvg.innerHTML = '';
    const players = room.presence; // Connections only between players (from presence)
    const clientIds = Object.keys(players);
    const drawnConnections = new Set();

    clientIds.forEach(clientIdA => {
        const playerA = players[clientIdA];
        // Ensure player A is valid and has 'likes' data
        if (!playerA || typeof playerA.likes !== 'object' || playerA.x === undefined || playerA.y === undefined) return;

        // NPCs (from roomState) don't form connections this way
        // No need for isNpc check here as we iterate over presence

        const playerAElement = document.getElementById(clientIdA);
        if (!playerAElement) return; // Make sure element exists

        const startX = playerA.x;
        const startY = playerA.y;

        Object.keys(playerA.likes).forEach(clientIdB => {
            const connectionDataA = playerA.likes[clientIdB];
            if (!connectionDataA || typeof connectionDataA.strength !== 'number') return;

            const playerB = players[clientIdB];
            // Ensure player B is valid and has 'likes' data
            if (!playerB || typeof playerB.likes !== 'object' || playerB.x === undefined || playerB.y === undefined) return;

            const connectionDataB = playerB.likes[clientIdA];
            // Mutual connection requires player B to also have a like entry for A
            if (!connectionDataB || typeof connectionDataB.strength !== 'number') return;

            const playerBElement = document.getElementById(clientIdB);
            if (!playerBElement) return; // Make sure element exists

            // Calculate combined strength for visual representation
            const combinedStrength = (connectionDataA.strength + connectionDataB.strength) / 2;

            const strengthClass = getStrengthClass(combinedStrength);
            if (!strengthClass) return; // Don't draw if below threshold

            // Avoid drawing the same connection twice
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

            // Dynamic glow based on strength
            const baseGlowSize = (combinedStrength / MAX_CONNECTION_STRENGTH * 3) + 1;
            line.style.setProperty('--base-glow-size', `${baseGlowSize.toFixed(1)}px`);

            connectionsSvg.appendChild(line);
            drawnConnections.add(connectionId);
        });
    });
}


function handlePlayerClick(targetClientId) {
    // No need to check for NPCs here, click handlers are only added to player elements
    const targetPresence = room.presence[targetClientId];
    if (!targetPresence) {
        console.log("Target player not found.");
        return;
    }
    if (targetClientId === room.clientId) return; // Cannot like self

    const selfPresence = room.presence[room.clientId] || {};
    // Ensure 'likes' exists and is an object, create if not
    const currentLikes = (selfPresence.likes && typeof selfPresence.likes === 'object') ? { ...selfPresence.likes } : {};

    const currentStrength = currentLikes[targetClientId]?.strength || 0;
    const newStrength = Math.min(MAX_CONNECTION_STRENGTH, currentStrength + CLICK_STRENGTH_BOOST);

    // Update the specific like entry
    currentLikes[targetClientId] = { strength: newStrength };

    console.log(`Increased connection strength with ${targetClientId} to ${newStrength}`);
    // Send the whole 'likes' object back
    room.updatePresence({ likes: currentLikes });

    // Send like effect event
    room.send({
        type: 'like_effect',
        targetId: targetClientId,
        x: targetPresence.x || '50%', // Use target's position for effect location
        y: targetPresence.y || '50%',
        echo: true // Show effect to sender as well
    });
}

function createLikeEffect(x, y) {
    const effect = document.createElement('div');
    effect.classList.add('like-effect');
    effect.textContent = '💖';
    effect.style.left = x;
    effect.style.top = y;
    // Add effect to the main players container, it's temporary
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
    if (!selfPresence || !selfPresence.x || !selfPresence.y) return; // Need self position

    const currentLikes = (selfPresence.likes && typeof selfPresence.likes === 'object') ? { ...selfPresence.likes } : {};
    const updatedLikes = {}; // Store changes here
    let needsUpdate = false;

    const selfX = parseFloat(selfPresence.x);
    const selfY = parseFloat(selfPresence.y);

    // Keep track of players we interacted with or had existing likes for
    const processedPlayerIds = new Set(Object.keys(currentLikes));

    // Iterate through all other players in presence
    for (const otherId in room.presence) {
        if (otherId === selfId) continue; // Skip self

        const otherPresence = room.presence[otherId];
        if (!otherPresence || !otherPresence.x || !otherPresence.y) continue; // Skip players without position

        processedPlayerIds.add(otherId); // Mark this player as processed

        const otherX = parseFloat(otherPresence.x);
        const otherY = parseFloat(otherPresence.y);

        const dx = selfX - otherX;
        const dy = selfY - otherY;
        const distance = Math.sqrt(dx * dx + dy * dy);

        let currentStrength = currentLikes[otherId]?.strength || 0;
        let changed = false;

        // Increase strength due to proximity
        if (distance < PROXIMITY_RADIUS_PERCENT) {
            const potentialStrength = Math.min(MAX_CONNECTION_STRENGTH, currentStrength + PROXIMITY_STRENGTH_INCREASE);
            if (potentialStrength > currentStrength) {
                currentStrength = potentialStrength;
                changed = true;
            }
        }
        // Decrease strength due to distance (decay)
        else if (currentStrength > 0) { // Only decay if there's strength
            const potentialStrength = Math.max(0, currentStrength - CONNECTION_DECAY_RATE);
             if (potentialStrength < currentStrength) {
                currentStrength = potentialStrength;
                changed = true;
            }
        }

        // If strength changed or was already positive, store the updated value
        if (changed || currentStrength > 0) {
            const newStrengthRounded = Math.round(currentStrength * 10) / 10;
            // Only mark for update if the rounded value is different or it was newly added
             if (!currentLikes[otherId] || newStrengthRounded !== (currentLikes[otherId]?.strength || 0)) {
                 updatedLikes[otherId] = { strength: newStrengthRounded };
                 needsUpdate = true;
             } else {
                 // If no change, carry over the existing value implicitly by not setting it to null
                 updatedLikes[otherId] = currentLikes[otherId];
             }
        }
        // If strength became zero and existed before, mark for removal
        else if (currentLikes[otherId] && currentStrength <= 0) {
            updatedLikes[otherId] = null; // Mark for deletion
            needsUpdate = true;
        }
    }

    // Apply decay to players who are no longer present but still have likes
    Object.keys(currentLikes).forEach(likedId => {
        if (!room.presence[likedId]) { // If the liked player is gone
             processedPlayerIds.add(likedId); // Ensure it's processed for decay
             let currentStrength = currentLikes[likedId]?.strength || 0;
             if (currentStrength > 0) {
                 currentStrength = Math.max(0, currentStrength - CONNECTION_DECAY_RATE);
                 if (currentStrength > 0) {
                     updatedLikes[likedId] = { strength: Math.round(currentStrength * 10) / 10 };
                 } else {
                     updatedLikes[likedId] = null; // Remove if decayed to zero
                 }
                 needsUpdate = true;
             }
        } else if (!updatedLikes.hasOwnProperty(likedId) && currentLikes[likedId] !== null) {
            // If player exists but wasn't explicitly updated (e.g. far away, no change), keep existing value
            updatedLikes[likedId] = currentLikes[likedId];
        }
    });


    if (needsUpdate) {
        // console.log("Updating likes state:", updatedLikes);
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

    updatePlayers();

    const selfPresence = room.presence[room.clientId];
    const initialX = selfPresence?.x || `${50 + (Math.random() - 0.5) * 40}%`;
    const initialY = selfPresence?.y || `${50 + (Math.random() - 0.5) * 40}%`;
    const initialLikes = (selfPresence && typeof selfPresence.likes === 'object' && selfPresence.likes !== null) ? selfPresence.likes : {};

    if (!selfPresence || !selfPresence.x || !selfPresence.y || typeof selfPresence.likes === 'undefined' || selfPresence.likes === null) {
         room.updatePresence({ x: initialX, y: initialY, likes: initialLikes });
    }

    room.subscribePresence((presence) => {
      updatePlayers();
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
                     updatePlayers();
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