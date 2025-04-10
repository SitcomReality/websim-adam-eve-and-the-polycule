import { NpcManager } from './npc-manager.js';
import { updateNpcs } from './npc-renderer.js'; // Import NPC rendering function

const gameContainer = document.getElementById('game-container');
const playersContainer = document.getElementById('players-container');
const npcsContainer = document.getElementById('npcs-container'); // Get the NPC container
const connectionsSvg = document.getElementById('connections-svg');
const instructionsToggle = document.getElementById('instructions-toggle');
const instructionsPanel = document.getElementById('instructions-panel');
const closeInstructionsButton = document.getElementById('close-instructions');
// const backgroundEffectsContainer = document.getElementById('background-effects'); // Not directly used here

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
  // Ensure player is not an NPC before creating/updating in playersContainer
  const isNpc = clientId.startsWith('npc-'); // Basic check, refine if needed

  if (!playerData) { // Player disconnected or presence removed
    if (playerDiv && !isNpc) { // Only remove non-NPCs from playersContainer
        playerDiv.remove();
    }
    return;
  }

  if (isNpc) return; // NPCs are handled by updateNpcs via roomState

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

    playersContainer.appendChild(playerDiv); // Add to the players container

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

// --- NPC Element Handling (moved to npc-renderer.js) ---
// function updateNpcElement(npcData, npcId) { ... } // Removed from here

// Update all player elements based on current presence
function updatePlayers() {
  const currentPresence = room.presence;
  const playerElements = playersContainer.querySelectorAll('.player'); // Only select direct children of playersContainer

  // Update existing players and add new ones
  for (const clientId in currentPresence) {
    const playerData = currentPresence[clientId];
    // Ensure we only process actual player presence, not accidental NPC data if any sneaks in
    if (playerData && !clientId.startsWith('npc-')) { // Double check it's not an NPC ID
         updatePlayerElement(playerData, clientId);
    }
  }

  // Remove players that are no longer in presence
  playerElements.forEach(el => {
    // Check if the element ID corresponds to a key in presence
    // AND ensure it's not an NPC element that somehow got into playersContainer
    if (!currentPresence[el.id] && !el.classList.contains('npc')) {
      el.remove();
    }
  });
}

// Update all NPC elements based on roomState (moved to npc-renderer.js)
// function updateNpcs(npcsData = {}) { ... } // Removed from here

function getStrengthClass(strength) {
    if (strength < MIN_CONNECTION_STRENGTH_FOR_LINE) return null;
    const level = Math.ceil((strength / MAX_CONNECTION_STRENGTH) * CONNECTION_STRENGTH_LEVELS);
    return `connection-strength-${Math.max(1, Math.min(level, CONNECTION_STRENGTH_LEVELS))}`;
}

function drawConnections() {
    connectionsSvg.innerHTML = '';
    const players = room.presence; // Connections only between players (from presence)
    const clientIds = Object.keys(players).filter(id => !id.startsWith('npc-')); // Exclude NPCs
    const drawnConnections = new Set();

    clientIds.forEach(clientIdA => {
        const playerA = players[clientIdA];
        // Ensure player A is valid and has 'likes' data
        if (!playerA || typeof playerA.likes !== 'object' || playerA.x === undefined || playerA.y === undefined) return;

        const playerAElement = document.getElementById(clientIdA);
        if (!playerAElement) return; // Make sure element exists

        // Adjust coordinates to be relative to the SVG container if needed, assuming they are already %
        const startX = parseFloat(playerA.x);
        const startY = parseFloat(playerA.y);
        // Get player element dimensions for center calculation
        const playerAWidth = playerAElement.offsetWidth;
        const playerAHeight = playerAElement.offsetHeight;
        const containerWidth = connectionsSvg.clientWidth;
        const containerHeight = connectionsSvg.clientHeight;

        // Convert percentage position to pixel coords for SVG
        const startPixelX = (startX / 100) * containerWidth;
        const startPixelY = (startY / 100) * containerHeight;


        Object.keys(playerA.likes).forEach(clientIdB => {
            if (clientIdB.startsWith('npc-')) return; // No connections with NPCs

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

            const endX = parseFloat(playerB.x);
            const endY = parseFloat(playerB.y);
            const playerBWidth = playerBElement.offsetWidth;
            const playerBHeight = playerBElement.offsetHeight;

            // Convert percentage position to pixel coords for SVG
            const endPixelX = (endX / 100) * containerWidth;
            const endPixelY = (endY / 100) * containerHeight;

            const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            // Use pixel coordinates for SVG lines
            line.setAttribute('x1', startPixelX);
            line.setAttribute('y1', startPixelY);
            line.setAttribute('x2', endPixelX);
            line.setAttribute('y2', endPixelY);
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
    // Ensure target is not an NPC and not self
    if (targetClientId.startsWith('npc-') || targetClientId === room.clientId) return;

    const targetPresence = room.presence[targetClientId];
    if (!targetPresence) {
        console.log("Target player not found.");
        return;
    }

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

    // Send like effect event - Ensure coordinates are percentages
    room.send({
        type: 'like_effect',
        targetId: targetClientId,
        x: targetPresence.x || '50%', // Use target's percentage position
        y: targetPresence.y || '50%',
        echo: true // Show effect to sender as well
    });
}

function createLikeEffect(xPercent, yPercent) {
    const effect = document.createElement('div');
    effect.classList.add('like-effect');
    effect.textContent = '💖';
    // Position using percentages relative to the game container
    effect.style.left = xPercent;
    effect.style.top = yPercent;
    // Add effect to the main players container (it's temporary and appears over players)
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

    // Iterate through all other *players* (non-NPCs) in presence
    for (const otherId in room.presence) {
        if (otherId === selfId || otherId.startsWith('npc-')) continue; // Skip self and NPCs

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
         if (likedId.startsWith('npc-')) return; // Skip potential old NPC likes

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
    // Continue drawing connections even if player isn't moving
    drawConnections();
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

   drawConnections(); // Update connections every frame

  if (targetX !== null || targetY !== null) {
    animationFrameId = requestAnimationFrame(gameLoop);
  } else {
      if (selfPresence.x !== newXStr || selfPresence.y !== newYStr) {
           room.updatePresence({ x: newXStr, y: newYStr });
      }
      // Keep game loop running for connection drawing even when stopped
      animationFrameId = requestAnimationFrame(gameLoop);
      // animationFrameId = null; // Stop requesting frames if not moving
  }
}

function handleContainerClick(event) {
  const rect = gameContainer.getBoundingClientRect();
  targetX = ((event.clientX - rect.left) / rect.width) * 100;
  targetY = ((event.clientY - rect.top) / rect.height) * 100;

  // Calculate margins based on a typical player size (e.g., 60x60 pixels)
  // Note: Using fixed pixels might be less reliable than pure percentages if player size varies significantly
  const approxPlayerWidthPx = 60;
  const approxPlayerHeightPx = 60;
  const marginXPx = approxPlayerWidthPx / 2 + 5; // 5px buffer
  const marginYPx = approxPlayerHeightPx / 2 + 5;

  const marginXPercent = (marginXPx / rect.width) * 100;
  const marginYPercent = (marginYPx / rect.height) * 100;


  targetX = Math.max(marginXPercent, Math.min(100 - marginXPercent, targetX));
  targetY = Math.max(marginYPercent, Math.min(100 - marginYPercent, targetY));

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

    // Initialize NPC Manager
    npcManager = new NpcManager(room);

    // Subscribe to Room State AFTER NpcManager is created
    room.subscribeRoomState((currentRoomState) => {
        // Check if NPC data exists and update NPC elements
        if (currentRoomState && currentRoomState[NPC_ROOM_STATE_KEY]) {
             // console.log("Received room state update for NPCs:", currentRoomState[NPC_ROOM_STATE_KEY]);
            updateNpcs(currentRoomState[NPC_ROOM_STATE_KEY], npcsContainer); // Pass container
        } else {
            // If NPC state is null/undefined, clear existing NPCs
            updateNpcs({}, npcsContainer);
        }
        // Could update other room-state-dependent elements here
        drawConnections(); // Redraw connections if room state affects them (though it currently doesn't)
    });

    // Initial check for master client role
    npcManager.checkMasterClient();

    // Initial draw of players and NPCs based on current state
    updatePlayers();
    updateNpcs(room.roomState[NPC_ROOM_STATE_KEY] || {}, npcsContainer);


    const selfPresence = room.presence[room.clientId];
    const initialX = selfPresence?.x || `${50 + (Math.random() - 0.5) * 40}%`;
    const initialY = selfPresence?.y || `${50 + (Math.random() - 0.5) * 40}%`;
    const initialLikes = (selfPresence && typeof selfPresence.likes === 'object' && selfPresence.likes !== null) ? selfPresence.likes : {};

    // Initialize presence if missing core properties
    if (!selfPresence || !selfPresence.x || !selfPresence.y || typeof selfPresence.likes === 'undefined' || selfPresence.likes === null) {
         console.log("Initializing self presence...");
         room.updatePresence({ x: initialX, y: initialY, likes: initialLikes });
    }

    room.subscribePresence((presence) => {
      updatePlayers();
      drawConnections(); // Redraw connections when player positions change
    });

    room.onmessage = (event) => {
        const data = event.data;
        switch (data.type) {
            case "connected":
                console.log(`Client ${data.clientId}, ${data.username} connected`);
                npcManager.checkMasterClient(); // Re-check master on connect
                // Request initial player/NPC state update? Already handled by subscriptions.
                break;
            case "disconnected":
                console.log(`Client ${data.clientId}, ${data.username} disconnected`);
                 const playerElement = document.getElementById(data.clientId);
                 if (playerElement && !playerElement.classList.contains('npc')) playerElement.remove(); // Only remove player elements
                 // Update connections and master client status after a short delay
                 setTimeout(() => {
                     npcManager.checkMasterClient(); // Re-check master on disconnect
                     updatePlayers(); // Ensure player list is accurate
                     drawConnections(); // Redraw connections
                 }, 50);
                break;
            case "like_effect":
                 const targetPlayer = room.presence[data.targetId];
                 // Ensure target is a player (not NPC) and exists
                 if (targetPlayer && !data.targetId.startsWith('npc-')) {
                    createLikeEffect(data.x, data.y); // Pass percentage coords
                 }
                break;
            default:
                // console.log("Received message:", data); // Optional: Log unhandled messages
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

    // Start the main game loop only after initialization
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
         if (animationFrameId) { // Stop game loop when tab is hidden
            cancelAnimationFrame(animationFrameId);
            animationFrameId = null;
         }
    } else if (document.visibilityState === 'visible') {
         if (!connectionStrengthIntervalId) {
             connectionStrengthIntervalId = setInterval(updateConnectionStrengths, CONNECTION_STRENGTH_UPDATE_INTERVAL);
         }
          if (!animationFrameId) { // Restart game loop when tab becomes visible
            lastUpdateTime = performance.now(); // Reset update timer
            animationFrameId = requestAnimationFrame(gameLoop);
         }
    }
});