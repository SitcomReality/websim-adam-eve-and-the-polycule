const gameContainer = document.getElementById('game-container');
const playersContainer = document.getElementById('players-container');
const connectionsSvg = document.getElementById('connections-svg');
const instructionsToggle = document.getElementById('instructions-toggle');
const instructionsPanel = document.getElementById('instructions-panel');
const closeInstructionsButton = document.getElementById('close-instructions');

const room = new WebsimSocket(); // Assume WebsimSocket is globally available

const PLAYER_SPEED = 3; // Pixels per frame (approx)
const UPDATE_INTERVAL = 50; // ms between presence updates
const LIKE_EFFECT_DURATION = 600; // ms, should match CSS animation

let targetX = null;
let targetY = null;
let animationFrameId = null;
let lastUpdateTime = 0;

// --- Game Logic ---

function lerp(start, end, t) {
  return start * (1 - t) + end * t;
}

function updatePlayerElement(playerData, clientId) {
  let playerDiv = document.getElementById(clientId);
  if (!playerData) {
    if (playerDiv) {
      playerDiv.remove();
    }
    return;
  }

  const peerInfo = room.peers[clientId] || {};
  const isSelf = clientId === room.clientId;

  if (!playerDiv) {
    playerDiv = document.createElement('div');
    playerDiv.id = clientId;
    playerDiv.classList.add('player');
    playerDiv.dataset.clientId = clientId; // Store clientId for click handling

    const avatarDiv = document.createElement('div');
    avatarDiv.classList.add('player-avatar');
    if (isSelf) {
      avatarDiv.classList.add('self');
    }
    playerDiv.appendChild(avatarDiv);

    const nameDiv = document.createElement('div');
    nameDiv.classList.add('player-name');
    playerDiv.appendChild(nameDiv);

    playersContainer.appendChild(playerDiv);

    // Add click listener for interaction (liking)
    playerDiv.addEventListener('click', (event) => {
      event.stopPropagation(); // Prevent game-container click
      if (!isSelf) {
        handlePlayerClick(clientId);
      }
    });
  }

  // Update position (smooth transition handled by CSS)
  playerDiv.style.left = `${playerData.x || 50}%`;
  playerDiv.style.top = `${playerData.y || 50}%`;

  // Update appearance
  const avatarDiv = playerDiv.querySelector('.player-avatar');
  const nameDiv = playerDiv.querySelector('.player-name');

  avatarDiv.style.backgroundImage = `url(${peerInfo.avatarUrl || ''})`;
  nameDiv.textContent = peerInfo.username || 'Guest';
}

function updateAllPlayers() {
  // Update existing or create new player elements
  for (const clientId in room.presence) {
    updatePlayerElement(room.presence[clientId], clientId);
  }

  // Remove elements for players who left
  const currentElements = playersContainer.querySelectorAll('.player');
  currentElements.forEach(el => {
    if (!room.presence[el.id]) {
      el.remove();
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
        if (!playerA || !playerA.likes) return;

        const startX = parseFloat(playerA.x || 50);
        const startY = parseFloat(playerA.y || 50);

        Object.keys(playerA.likes).forEach(clientIdB => {
            // Check if A likes B
            if (!playerA.likes[clientIdB]) return;

            const playerB = players[clientIdB];
            // Check if B exists and B likes A (mutual like)
            if (!playerB || !playerB.likes || !playerB.likes[clientIdA]) return;

            // Ensure we haven't drawn this connection already (A->B is same as B->A)
            const connectionId = [clientIdA, clientIdB].sort().join('-');
            if (drawnConnections.has(connectionId)) return;

            const endX = parseFloat(playerB.x || 50);
            const endY = parseFloat(playerB.y || 50);

            const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            line.setAttribute('x1', `${startX}%`);
            line.setAttribute('y1', `${startY}%`);
            line.setAttribute('x2', `${endX}%`);
            line.setAttribute('y2', `${endY}%`);
            connectionsSvg.appendChild(line);
            drawnConnections.add(connectionId); // Mark as drawn
        });
    });
}

function handlePlayerClick(targetClientId) {
    if (targetClientId === room.clientId) return; // Cannot like self

    console.log(`Clicked on player: ${targetClientId}`);
    const selfPresence = room.presence[room.clientId] || { likes: {} }; // Ensure likes exists
    const currentLikes = selfPresence.likes || {};
    const targetPlayer = room.presence[targetClientId];

    if (!targetPlayer) {
        console.warn(`Target player ${targetClientId} not found in presence.`);
        return;
    }

    // Toggle like status
    const newLikes = { ...currentLikes };
    const isCurrentlyLiked = !!newLikes[targetClientId]; // Check if currently liked

    if (isCurrentlyLiked) {
        // Unlike: set to null or delete key. Websim handles null for deletion.
        newLikes[targetClientId] = null;
        console.log(`Unliking ${targetClientId}`);
    } else {
        // Like
        newLikes[targetClientId] = true;
        console.log(`Liking ${targetClientId}`);

        // Send like effect event only when liking
        room.send({
            type: 'like_effect',
            targetId: targetClientId,
            // Send target player's current position for the effect
            x: targetPlayer.x || '50%',
            y: targetPlayer.y || '50%',
            echo: true // Show effect for sender too
        });
    }

    room.updatePresence({ likes: newLikes });
}

function createLikeEffect(x, y) {
    const effect = document.createElement('div');
    effect.classList.add('like-effect');
    effect.textContent = '❤️'; // Heart emoji
    effect.style.left = x;
    effect.style.top = y;

    gameContainer.appendChild(effect);

    // Remove the effect after the animation completes
    setTimeout(() => {
        effect.remove();
    }, LIKE_EFFECT_DURATION);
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

  let newX = currentX;
  let newY = currentY;

  if (distance > PLAYER_SPEED) {
    newX = currentX + (dx / distance) * PLAYER_SPEED;
    newY = currentY + (dy / distance) * PLAYER_SPEED;
  } else {
    newX = targetX;
    newY = targetY;
    targetX = null; // Reached destination
    targetY = null;
  }

   // Update local element immediately for smoothness
   const selfElement = document.getElementById(room.clientId);
   if (selfElement) {
       selfElement.style.left = `${newX}%`;
       selfElement.style.top = `${newY}%`;
   }

  // Throttle presence updates
  if (timestamp - lastUpdateTime > UPDATE_INTERVAL) {
    room.updatePresence({ x: `${newX.toFixed(2)}%`, y: `${newY.toFixed(2)}%` });
    lastUpdateTime = timestamp;
  }

  // Only redraw connections if positions changed significantly (optional optimization)
  drawConnections();

  if (targetX !== null || targetY !== null) {
    animationFrameId = requestAnimationFrame(gameLoop);
  } else {
      // Ensure final position is sent
      if (timestamp - lastUpdateTime > 0) { // Avoid double sending if already sent
           room.updatePresence({ x: `${newX.toFixed(2)}%`, y: `${newY.toFixed(2)}%` });
      }
      animationFrameId = null;
  }
}

function handleContainerClick(event) {
  const rect = gameContainer.getBoundingClientRect();
  // Calculate click position relative to the container in percentage
  targetX = ((event.clientX - rect.left) / rect.width) * 100;
  targetY = ((event.clientY - rect.top) / rect.height) * 100;

  // Clamp position within bounds (e.g., 2% margin)
  const margin = 2.5; // To prevent going exactly to edge with 50px avatar
  targetX = Math.max(margin, Math.min(100 - margin, targetX));
  targetY = Math.max(margin, Math.min(100 - margin, targetY));

  // Start game loop if not already running
  if (animationFrameId === null) {
    lastUpdateTime = 0; // Reset update timer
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
    console.log('Room initialized:', room.clientId);
    console.log('Peers:', room.peers);
    console.log('Initial Presence:', room.presence);
    console.log('Initial Room State:', room.roomState);

    // Initial render
    updateAllPlayers();

    // Set initial state if not set (position and empty likes object)
    const selfPresence = room.presence[room.clientId];
    if (!selfPresence || !selfPresence.x || typeof selfPresence.likes === 'undefined') {
        const initialX = selfPresence?.x || `${50 + (Math.random() - 0.5) * 40}%`;
        const initialY = selfPresence?.y || `${50 + (Math.random() - 0.5) * 40}%`;
        const initialLikes = selfPresence?.likes || {}; // Preserve existing likes if only position was missing
        room.updatePresence({ x: initialX, y: initialY, likes: initialLikes });
    }

    // Subscribe to presence updates
    room.subscribePresence((presence) => {
      // console.log('Presence updated:', presence);
      updateAllPlayers(); // This now implicitly calls drawConnections
    });

    // Subscribe to room state updates (if needed later)
    room.subscribeRoomState((roomState) => {
      console.log('Room state updated:', roomState);
      // Handle room state changes if any
    });

    // Handle incoming presence update requests (if needed later)
    room.subscribePresenceUpdateRequests((updateRequest, fromClientId) => {
      console.log('Received presence update request:', updateRequest, 'from:', fromClientId);
      // Handle requests if any (e.g., poke, gift, mutual like request?)
    });

    // Handle broadcast messages
    room.onmessage = (event) => {
        const data = event.data;
        // console.log("Received event:", data); // Keep console clean unless debugging
        switch (data.type) {
            case "connected":
                console.log(`Client ${data.clientId}, ${data.username} connected`);
                // Presence subscription handles adding the player visually
                break;
            case "disconnected":
                console.log(`Client ${data.clientId}, ${data.username} disconnected`);
                 // Remove player element directly on disconnect message for faster cleanup
                 const playerElement = document.getElementById(data.clientId);
                 if (playerElement) {
                     playerElement.remove();
                 }
                 // Redraw connections as a liked player might have left or a mutual like is broken
                 updateAllPlayers();
                break;
            case "like_effect":
                // console.log(`Like effect for ${data.targetId} at ${data.x}, ${data.y}`);
                createLikeEffect(data.x, data.y);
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