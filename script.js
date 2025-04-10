const gameContainer = document.getElementById('game-container');
const playersContainer = document.getElementById('players-container');
const connectionsSvg = document.getElementById('connections-svg');
const instructionsToggle = document.getElementById('instructions-toggle');
const instructionsPanel = document.getElementById('instructions-panel');
const closeInstructionsButton = document.getElementById('close-instructions');
const backgroundEffectsContainer = document.getElementById('background-effects'); // For potential future JS control

const room = new WebsimSocket(); // Assume WebsimSocket is globally available

const PLAYER_SPEED = 2; // Pixels per frame - slightly slower for a more ethereal feel
const UPDATE_INTERVAL = 50; // ms between presence updates
const LIKE_EFFECT_DURATION = 600; // ms, should match CSS animation ('heartBeatFade')

let targetX = null;
let targetY = null;
let animationFrameId = null;
let lastUpdateTime = 0;

// --- NPC Constants ---
const TARGET_NUM_NPCS = 3; // How many NPCs we want in the room
const NPC_ID_PREFIX = 'npc-';
const NPC_UPDATE_INTERVAL = 100; // ms between NPC position updates by master
const NPC_SPEED = 0.5; // Percentage per update interval step (adjust for desired speed)
const NPC_NAMES = ["Wisp", "Glimmer", "Echo", "Shade", "Aura", "Sprite"]; // Pool of names

let isMasterClient = false;
let npcUpdateIntervalId = null;
let localNpcTargets = {}; // Only used by the master client: { npcId: { targetX: %, targetY: % } }

// --- Helper Functions ---
function getRandomName() {
    return NPC_NAMES[Math.floor(Math.random() * NPC_NAMES.length)];
}

function getRandomPosition() {
    // Keep NPCs away from edges slightly
    const marginX = 5;
    const marginY = 5;
    return {
        x: Math.random() * (100 - 2 * marginX) + marginX,
        y: Math.random() * (100 - 2 * marginY) + marginY
    };
}

// Determines if the current client should manage NPCs
function checkMasterClient() {
    const peers = Object.keys(room.peers).sort();
    const newMasterStatus = peers.length > 0 && peers[0] === room.clientId;

    if (newMasterStatus && !isMasterClient) {
        // This client just became the master
        isMasterClient = true;
        console.log("Taking over as NPC master client.");
        initializeNpcManagement();
        startNpcUpdates();
    } else if (!newMasterStatus && isMasterClient) {
        // This client is no longer the master
        isMasterClient = false;
        console.log("Relinquishing NPC master client role.");
        stopNpcUpdates();
        localNpcTargets = {}; // Clear local state
    }
    // If status hasn't changed, do nothing
}

// Master client initializes/validates NPC presence
function initializeNpcManagement() {
    if (!isMasterClient) return;

    const currentNpcs = {};
    let npcCount = 0;
    for (const clientId in room.presence) {
        if (clientId.startsWith(NPC_ID_PREFIX)) {
            currentNpcs[clientId] = room.presence[clientId];
            npcCount++;
        }
    }

    console.log(`Found ${npcCount} existing NPCs.`);

    const updates = {};

    // Create missing NPCs
    if (npcCount < TARGET_NUM_NPCS) {
        const needed = TARGET_NUM_NPCS - npcCount;
        console.log(`Creating ${needed} new NPCs...`);
        for (let i = 0; i < needed; i++) {
            const npcId = `${NPC_ID_PREFIX}${Date.now()}-${Math.random().toString(16).substring(2, 8)}`;
            const pos = getRandomPosition();
            updates[npcId] = {
                id: npcId,
                isNpc: true,
                name: getRandomName(),
                // avatarUrl: '...', // Can add a placeholder SVG/style later if needed
                x: `${pos.x.toFixed(2)}%`,
                y: `${pos.y.toFixed(2)}%`,
                likes: {} // NPCs don't like anyone for now
            };
            // Also set an initial target for the new NPC locally
             localNpcTargets[npcId] = getRandomPosition();
        }
    }

    // Remove excess NPCs (if any)
    const npcIds = Object.keys(currentNpcs).sort(); // Consistent order for removal
    if (npcCount > TARGET_NUM_NPCS) {
        const excess = npcCount - TARGET_NUM_NPCS;
        console.log(`Removing ${excess} excess NPCs...`);
        for (let i = 0; i < excess; i++) {
            const npcIdToRemove = npcIds[i];
            updates[npcIdToRemove] = null; // Mark for deletion
            delete localNpcTargets[npcIdToRemove]; // Clean up local target state
        }
    }

     // Apply batched updates if any changes were made
    if (Object.keys(updates).length > 0) {
       console.log("Applying NPC initialization/cleanup updates:", updates);
       room.updatePresence(updates);
    } else {
        // Ensure existing NPCs have targets if this client just became master
        for (const npcId in currentNpcs) {
             if (!localNpcTargets[npcId]) {
                 localNpcTargets[npcId] = getRandomPosition();
             }
         }
    }
}

// Master client update loop for NPC movement
function npcUpdateLoop() {
    if (!isMasterClient) return;

    const updates = {};
    let needsUpdate = false;

    for (const clientId in room.presence) {
        if (!clientId.startsWith(NPC_ID_PREFIX)) continue;

        const npcData = room.presence[clientId];
        if (!npcData || !npcData.isNpc) continue; // Should always be true if prefix matches

        let currentTarget = localNpcTargets[clientId];

        // Ensure NPC has a target
        if (!currentTarget) {
            currentTarget = getRandomPosition();
            localNpcTargets[clientId] = currentTarget;
            // console.log(`NPC ${clientId} assigned new target: ${currentTarget.x.toFixed(1)}%, ${currentTarget.y.toFixed(1)}%`);
        }

        const currentX = parseFloat(npcData.x || 50);
        const currentY = parseFloat(npcData.y || 50);
        const targetX = currentTarget.x;
        const targetY = currentTarget.y;

        const dx = targetX - currentX;
        const dy = targetY - currentY;
        const distance = Math.sqrt(dx * dx + dy * dy);

        let newX = currentX;
        let newY = currentY;

        if (distance > NPC_SPEED) { // Move if further than one step
            newX = currentX + (dx / distance) * NPC_SPEED;
            newY = currentY + (dy / distance) * NPC_SPEED;
             needsUpdate = true;
        } else {
            // Reached target (or very close), pick a new one for next loop
            newX = targetX;
            newY = targetY;
            localNpcTargets[clientId] = getRandomPosition();
            // console.log(`NPC ${clientId} reached target, assigned new target: ${localNpcTargets[clientId].x.toFixed(1)}%, ${localNpcTargets[clientId].y.toFixed(1)}%`);
            // Only update if position actually changed slightly
            if (Math.abs(currentX - newX) > 0.01 || Math.abs(currentY - newY) > 0.01) {
                 needsUpdate = true;
            }
        }

        // Only include in update if position changed significantly
        if (needsUpdate) {
             const newXStr = `${newX.toFixed(2)}%`;
             const newYStr = `${newY.toFixed(2)}%`;
             // Update only if string representation changed to avoid unnecessary updates
             if (npcData.x !== newXStr || npcData.y !== newYStr) {
                 updates[clientId] = { x: newXStr, y: newYStr };
             }
        }
    }

    // Batch update NPC positions
    if (Object.keys(updates).length > 0) {
        room.updatePresence(updates);
    }
}

function startNpcUpdates() {
    if (!isMasterClient || npcUpdateIntervalId) return;
    console.log("Starting NPC update loop.");
    npcUpdateIntervalId = setInterval(npcUpdateLoop, NPC_UPDATE_INTERVAL);
}

function stopNpcUpdates() {
    if (npcUpdateIntervalId) {
        console.log("Stopping NPC update loop.");
        clearInterval(npcUpdateIntervalId);
        npcUpdateIntervalId = null;
    }
}

// --- Game Logic ---

function lerp(start, end, t) {
  return start * (1 - t) + end * t;
}

function updatePlayerElement(playerData, clientId) {
  let playerDiv = document.getElementById(clientId);
  const isNpc = playerData?.isNpc || false; // Check if it's an NPC

  if (!playerData) {
    if (playerDiv) {
      playerDiv.remove();
      if (isMasterClient && clientId.startsWith(NPC_ID_PREFIX)) {
          // Clean up local target if NPC is removed unexpectedly
          delete localNpcTargets[clientId];
          // Ensure NPC count is maintained
          initializeNpcManagement();
      }
    }
    return;
  }

  // Try to get peer info, might be null for NPCs if not explicitly set
  const peerInfo = room.peers[clientId] || {};
  const isSelf = clientId === room.clientId;

  if (!playerDiv) {
    playerDiv = document.createElement('div');
    playerDiv.id = clientId;
    playerDiv.classList.add('player');
    playerDiv.dataset.clientId = clientId; // Store clientId for click handling

    if (isNpc) {
        playerDiv.classList.add('npc'); // Add NPC class for styling
    }

    const avatarDiv = document.createElement('div');
    avatarDiv.classList.add('player-avatar');
    if (isSelf) {
      avatarDiv.classList.add('self'); // CSS targets this for self-highlight
    }
    // Add NPC class to avatar too, for potential avatar-specific styling
    if (isNpc) {
        avatarDiv.classList.add('npc-avatar');
    }
    playerDiv.appendChild(avatarDiv);

    const nameDiv = document.createElement('div');
    nameDiv.classList.add('player-name');
    playerDiv.appendChild(nameDiv);

    playersContainer.appendChild(playerDiv);

    // Add click listener for interaction (liking) - ONLY for non-NPCs
    if (!isNpc) {
        playerDiv.addEventListener('click', (event) => {
            event.stopPropagation(); // Prevent game-container click
            if (!isSelf) { // Should be redundant due to !isNpc check, but safe
                handlePlayerClick(clientId);
            }
        });
    } else {
        // Make NPCs non-interactive for clicks that bubble up
        playerDiv.style.pointerEvents = 'none';
    }
  }

  // Update position (smooth transition handled by CSS)
  playerDiv.style.left = `${playerData.x || 50}%`;
  playerDiv.style.top = `${playerData.y || 50}%`;

  // Update appearance (Avatar URL and Name)
  const avatarDiv = playerDiv.querySelector('.player-avatar');
  const nameDiv = playerDiv.querySelector('.player-name');

  // Use provided avatar or default for NPCs if needed
  avatarDiv.style.backgroundImage = `url(${peerInfo.avatarUrl || playerData.avatarUrl || ''})`;
  // Use username, NPC name, or a placeholder
  nameDiv.textContent = peerInfo.username || playerData.name || 'Soul';

  // Ensure 'self' class is correctly applied/removed
  if (isSelf) {
      avatarDiv.classList.add('self');
  } else {
      avatarDiv.classList.remove('self');
  }
  // Ensure NPC classes are correct
  if (isNpc) {
      playerDiv.classList.add('npc');
      avatarDiv.classList.add('npc-avatar');
      playerDiv.style.pointerEvents = 'none'; // Ensure it stays non-interactive
  } else {
      playerDiv.classList.remove('npc');
      avatarDiv.classList.remove('npc-avatar');
       // Only real players should have pointer events enabled on the div
       playerDiv.style.pointerEvents = 'all';
  }
}

function updateAllPlayers() {
  // Determine master client status before rendering
  checkMasterClient();

  // Update existing or create new player/NPC elements
  for (const clientId in room.presence) {
    updatePlayerElement(room.presence[clientId], clientId);
  }

  // Remove elements for players/NPCs who left
  const currentElements = playersContainer.querySelectorAll('.player');
  currentElements.forEach(el => {
    if (!room.presence[el.id]) {
      el.remove();
       // If master client, clean up target if a managed NPC is removed
       if (isMasterClient && el.id.startsWith(NPC_ID_PREFIX)) {
           delete localNpcTargets[el.id];
           // Check if we need to spawn new NPCs
           initializeNpcManagement();
       }
    }
  });

  drawConnections();
}

function drawConnections() {
    // Clear previous lines
    connectionsSvg.innerHTML = '';

    const players = room.presence;
    const clientIds = Object.keys(players);
    const drawnConnections = new Set(); // Keep track of drawn pairs to avoid duplicates

    clientIds.forEach(clientIdA => {
        const playerA = players[clientIdA];
        // Ensure player data and necessary coords/likes exist
        if (!playerA || !playerA.likes || playerA.x === undefined || playerA.y === undefined) return;

        const playerAElement = document.getElementById(clientIdA);
        if (!playerAElement) return; // Ensure element exists for position calculation

        // Use percentage directly from presence data
        const startX = playerA.x;
        const startY = playerA.y;


        Object.keys(playerA.likes).forEach(clientIdB => {
            // Check if A likes B
            if (!playerA.likes[clientIdB]) return;

            const playerB = players[clientIdB];
            // Check if B exists, B likes A (mutual like), and B has position
            if (!playerB || !playerB.likes || !playerB.likes[clientIdA] || playerB.x === undefined || playerB.y === undefined) return;

            const playerBElement = document.getElementById(clientIdB);
            if (!playerBElement) return;

            // Ensure we haven't drawn this connection already (A->B is same as B->A)
            const connectionId = [clientIdA, clientIdB].sort().join('-');
            if (drawnConnections.has(connectionId)) return;

            const endX = playerB.x;
            const endY = playerB.y;

            const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            // Set attributes using percentages directly
            line.setAttribute('x1', startX);
            line.setAttribute('y1', startY);
            line.setAttribute('x2', endX);
            line.setAttribute('y2', endY);
            // Class for styling is handled in theme.css
            connectionsSvg.appendChild(line);
            drawnConnections.add(connectionId); // Mark as drawn
        });
    });
}

function handlePlayerClick(targetClientId) {
    // Added check: ensure target isn't an NPC
    const targetPresence = room.presence[targetClientId];
    if (!targetPresence || targetPresence.isNpc) {
        console.log("Clicked on an NPC or invalid target, ignoring interaction.");
        return;
    }

    if (targetClientId === room.clientId) return; // Cannot like self

    // console.log(`Clicked on player: ${targetClientId}`); // Keep console clean
    const selfPresence = room.presence[room.clientId] || { likes: {}, x: '50%', y: '50%' }; // Ensure defaults
    const currentLikes = selfPresence.likes || {};
    const targetPlayer = room.presence[targetClientId];

    if (!targetPlayer) {
        console.warn(`Target player ${targetClientId} not found in presence.`);
        return;
    }

    // Toggle like status
    const newLikes = { ...currentLikes };
    const isCurrentlyLiked = !!newLikes[targetClientId];

    if (isCurrentlyLiked) {
        // Unlike: set to null for deletion by Websim
        newLikes[targetClientId] = null;
        // console.log(`Unliking ${targetClientId}`);
    } else {
        // Like
        newLikes[targetClientId] = true;
        // console.log(`Liking ${targetClientId}`);

        // Send like effect event only when liking
        room.send({
            type: 'like_effect',
            targetId: targetClientId,
            // Send target player's current position for the effect
            x: targetPlayer.x || '50%', // Use percentage strings
            y: targetPlayer.y || '50%',
            echo: true // Show effect for sender too
        });
    }

    room.updatePresence({ likes: newLikes });
}

function createLikeEffect(x, y) {
    const effect = document.createElement('div');
    effect.classList.add('like-effect');
    effect.textContent = '💖'; // Using a slightly different heart
    effect.style.left = x; // Assumes x, y are percentage strings like "50%"
    effect.style.top = y;

    // Append to playersContainer to ensure it's above connections
    playersContainer.appendChild(effect);

    // Remove the effect after the animation completes (duration from constant)
    setTimeout(() => {
        if (effect.parentNode) {
            effect.remove();
        }
    }, LIKE_EFFECT_DURATION);
}

function gameLoop(timestamp) {
  const selfPresence = room.presence[room.clientId];
  if (!selfPresence || targetX === null || targetY === null) {
    animationFrameId = requestAnimationFrame(gameLoop);
    return;
  }

  // Use parseFloat to calculate distance and movement, but store as percentage string
  const currentX = parseFloat(selfPresence.x || 50);
  const currentY = parseFloat(selfPresence.y || 50);

  const dx = targetX - currentX;
  const dy = targetY - currentY;
  const distance = Math.sqrt(dx * dx + dy * dy);

  // Calculate the speed relative to the container size (percentage per frame)
  // This makes speed feel more consistent regardless of screen size
  // Adjust the divisor (e.g., 1000) to control speed. Larger divisor = slower.
  const speedPercentage = Math.min(PLAYER_SPEED, distance); // Use constant as max % move per frame

  let newX = currentX;
  let newY = currentY;

  if (distance > 0.1) { // Threshold to stop movement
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
      targetX = null; // Reached destination
      targetY = null;
  }


   // Update local element immediately for smoothness
   const selfElement = document.getElementById(room.clientId);
   const newXStr = `${newX.toFixed(2)}%`;
   const newYStr = `${newY.toFixed(2)}%`;
   if (selfElement) {
       selfElement.style.left = newXStr;
       selfElement.style.top = newYStr;
   }

  // Throttle presence updates
  if (timestamp - lastUpdateTime > UPDATE_INTERVAL) {
    room.updatePresence({ x: newXStr, y: newYStr });
    lastUpdateTime = timestamp;
     // Redraw connections only when sending updates (or significant changes)
     drawConnections();
  }


  if (targetX !== null || targetY !== null) {
    animationFrameId = requestAnimationFrame(gameLoop);
  } else {
      // Ensure final position is sent if needed
      if (selfPresence.x !== newXStr || selfPresence.y !== newYStr) {
           room.updatePresence({ x: newXStr, y: newYStr });
           drawConnections(); // Draw final connection state
      }
      animationFrameId = null;
  }
}

function handleContainerClick(event) {
  const rect = gameContainer.getBoundingClientRect();
  // Calculate click position relative to the container in percentage
  targetX = ((event.clientX - rect.left) / rect.width) * 100;
  targetY = ((event.clientY - rect.top) / rect.height) * 100;

  // Clamp position within bounds (adjust margin based on player size)
  const playerWidthPercent = (60 / rect.width) * 100; // Approx player width %
  const playerHeightPercent = (60 / rect.height) * 100; // Approx player height % (using avatar size)
  const marginX = playerWidthPercent / 2 + 1; // Add 1% buffer
  const marginY = playerHeightPercent / 2 + 1;

  targetX = Math.max(marginX, Math.min(100 - marginX, targetX));
  targetY = Math.max(marginY, Math.min(100 - marginY, targetY));

  // Start game loop if not already running
  if (animationFrameId === null) {
    lastUpdateTime = performance.now(); // Use performance.now() for timing
    animationFrameId = requestAnimationFrame(gameLoop);
  }
}

function toggleInstructions() {
    instructionsPanel.classList.toggle('hidden');
}

// --- Event Listeners ---

instructionsToggle.addEventListener('click', toggleInstructions);
closeInstructionsButton.addEventListener('click', toggleInstructions);

// --- Initialization ---

async function initializeGame() {
  try {
    await room.initialize();
    console.log('Connected to Digital Eden:', room.clientId);

    // Initial master client check & NPC setup
    checkMasterClient();
    // If master, initialize NPC management immediately
    if (isMasterClient) {
        initializeNpcManagement();
        startNpcUpdates();
    }

    // Initial render
    updateAllPlayers(); // Calls drawConnections implicitly

    // Set initial state if not set (position and empty likes object)
    const selfPresence = room.presence[room.clientId];
    const initialX = selfPresence?.x || `${50 + (Math.random() - 0.5) * 40}%`;
    const initialY = selfPresence?.y || `${50 + (Math.random() - 0.5) * 40}%`;
    const initialLikes = selfPresence?.likes || {}; // Preserve existing likes
    // Only update if position or likes object is missing/needs initialization
    // Avoid overwriting isNpc flag accidentally if something weird happens
    if (!selfPresence || !selfPresence.x || !selfPresence.y || typeof selfPresence.likes === 'undefined') {
         room.updatePresence({ x: initialX, y: initialY, likes: initialLikes });
    }


    // Subscribe to presence updates
    room.subscribePresence((presence) => {
      // console.log('Presence updated:', presence);
      updateAllPlayers(); // This now implicitly calls drawConnections and checkMasterClient
    });

    // Subscribe to room state updates (if needed later)
    room.subscribeRoomState((roomState) => {
      console.log('Room state updated:', roomState);
      // Handle room state changes if any
    });

    // Handle broadcast messages
    room.onmessage = (event) => {
        const data = event.data;
        // console.log("Received event:", data);
        switch (data.type) {
            case "connected":
                console.log(`Client ${data.clientId}, ${data.username} connected`);
                // Presence subscription handles adding the player visually
                // Check master status in case peer list changes master
                checkMasterClient();
                // If we just became master, ensure NPCs are managed
                if (isMasterClient) {
                    initializeNpcManagement();
                    startNpcUpdates();
                }
                break;
            case "disconnected":
                console.log(`Client ${data.clientId}, ${data.username} disconnected`);
                 // Remove player element directly on disconnect message for faster cleanup
                 const playerElement = document.getElementById(data.clientId);
                 if (playerElement) {
                     playerElement.remove();
                 }
                 // Check master status in case the disconnecting peer was the master
                 // Need a slight delay because room.peers might not be updated instantly
                 setTimeout(() => {
                     checkMasterClient();
                     // If we just became master, ensure NPCs are managed
                     if (isMasterClient) {
                         initializeNpcManagement();
                         startNpcUpdates();
                     }
                     // Redraw connections as a liked player might have left or master changed
                     updateAllPlayers();
                 }, 50); // Small delay
                break;
            case "like_effect":
                 // Only show effect if the target exists and is not an NPC
                 const targetPlayer = room.presence[data.targetId];
                 if (targetPlayer && !targetPlayer.isNpc) {
                    createLikeEffect(data.x, data.y);
                 }
                break;
            // Handle other custom events here
            default:
                // console.log("Unhandled event:", data);
                break;
        }
    };

    // Add click/touch listeners for movement
    gameContainer.addEventListener('click', handleContainerClick);
    gameContainer.addEventListener('touchstart', (event) => {
        if (event.touches.length === 1) {
            handleContainerClick(event.touches[0]);
        }
    });
     gameContainer.addEventListener('touchmove', (event) => {
        if (event.touches.length === 1) {
             event.preventDefault(); // Prevent scrolling while dragging
            handleContainerClick(event.touches[0]);
        }
    });
  } catch (error) {
    console.error("Failed to initialize room:", error);
    // Display error to the user
    gameContainer.innerHTML = `<p style="color: red; padding: 20px;">Error connecting to the game. Please try refreshing.</p>`;
  }
}

initializeGame();

// Add a listener for page visibility changes to potentially pause/resume NPC updates
// This prevents the master client from consuming resources when tab is not visible
document.addEventListener('visibilitychange', () => {
    if (!isMasterClient) return; // Only applies to master

    if (document.visibilityState === 'hidden') {
        console.log("Tab hidden, pausing NPC updates.");
        stopNpcUpdates();
    } else if (document.visibilityState === 'visible') {
        console.log("Tab visible, resuming NPC updates.");
        // Re-initialize and start updates in case state changed while hidden
        initializeNpcManagement();
        startNpcUpdates();
    }
});