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
      avatarDiv.classList.add('self'); // CSS targets this for self-highlight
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

  // Update appearance (Avatar URL and Name)
  const avatarDiv = playerDiv.querySelector('.player-avatar');
  const nameDiv = playerDiv.querySelector('.player-name');

  avatarDiv.style.backgroundImage = `url(${peerInfo.avatarUrl || ''})`;
  // Use username or a placeholder if missing
  nameDiv.textContent = peerInfo.username || 'Soul'; // Thematic placeholder

  // Ensure 'self' class is correctly applied/removed if identity changes (unlikely but safe)
  if (isSelf) {
      avatarDiv.classList.add('self');
  } else {
      avatarDiv.classList.remove('self');
  }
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
    // console.log('Peers:', room.peers);
    // console.log('Initial Presence:', room.presence);
    // console.log('Initial Room State:', room.roomState);

    // Initial render
    updateAllPlayers(); // Calls drawConnections implicitly

    // Set initial state if not set (position and empty likes object)
    const selfPresence = room.presence[room.clientId];
    // Ensure initial position is percentage string and likes object exists
    const initialX = selfPresence?.x || `${50 + (Math.random() - 0.5) * 40}%`;
    const initialY = selfPresence?.y || `${50 + (Math.random() - 0.5) * 40}%`;
    const initialLikes = selfPresence?.likes || {}; // Preserve existing likes if only position was missing
    room.updatePresence({ x: initialX, y: initialY, likes: initialLikes });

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