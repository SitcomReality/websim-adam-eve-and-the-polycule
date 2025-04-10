const gameContainer = document.getElementById('game-container');
const playersContainer = document.getElementById('players-container');
const connectionsSvg = document.getElementById('connections-svg');
const instructionsToggle = document.getElementById('instructions-toggle');
const instructionsPanel = document.getElementById('instructions-panel');
const closeInstructionsButton = document.getElementById('close-instructions');

const room = new WebsimSocket(); // Assume WebsimSocket is globally available

const PLAYER_SPEED = 3; // Pixels per frame (approx)
const UPDATE_INTERVAL = 50; // ms between presence updates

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

    clientIds.forEach(clientId => {
        const player = players[clientId];
        if (!player || !player.likes) return;

        const startX = parseFloat(player.x || 50);
        const startY = parseFloat(player.y || 50);

        Object.keys(player.likes).forEach(likedClientId => {
            if (player.likes[likedClientId] && players[likedClientId]) {
                const likedPlayer = players[likedClientId];
                const endX = parseFloat(likedPlayer.x || 50);
                const endY = parseFloat(likedPlayer.y || 50);

                const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
                line.setAttribute('x1', `${startX}%`);
                line.setAttribute('y1', `${startY}%`);
                line.setAttribute('x2', `${endX}%`);
                line.setAttribute('y2', `${endY}%`);
                connectionsSvg.appendChild(line);
            }
        });
    });
}


function handlePlayerClick(targetClientId) {
  console.log(`Clicked on player: ${targetClientId}`);
  const selfPresence = room.presence[room.clientId] || {};
  const currentLikes = selfPresence.likes || {};

  // Toggle like status
  const newLikes = { ...currentLikes };
  if (newLikes[targetClientId]) {
    // Unlike: set to null or delete key. Websim handles null for deletion.
     newLikes[targetClientId] = null;
  } else {
    // Like
    newLikes[targetClientId] = true;
  }

  room.updatePresence({ likes: newLikes });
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

// --- Event Listeners ---

function toggleInstructions() {
    instructionsPanel.classList.toggle('hidden');
}

instructionsToggle.addEventListener('click', toggleInstructions);
closeInstructionsButton.addEventListener('click', toggleInstructions);

// Optional: Close instructions if clicking outside the panel
// window.addEventListener('click', (event) => {
//   if (!instructionsPanel.classList.contains('hidden') &&
//       !instructionsPanel.contains(event.target) &&
//       event.target !== instructionsToggle) {
//     toggleInstructions();
//   }
// });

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

    // Set initial position if not set
    if (!room.presence[room.clientId]?.x) {
        const initialX = `${50 + (Math.random() - 0.5) * 40}%`;
        const initialY = `${50 + (Math.random() - 0.5) * 40}%`;
        room.updatePresence({ x: initialX, y: initialY, likes: {} });
    }


    // Subscribe to presence updates
    room.subscribePresence((presence) => {
      // console.log('Presence updated:', presence);
      updateAllPlayers();
    });

    // Subscribe to room state updates (if needed later)
    room.subscribeRoomState((roomState) => {
      console.log('Room state updated:', roomState);
      // Handle room state changes if any
    });

    // Handle incoming presence update requests (e.g., interactions)
    room.subscribePresenceUpdateRequests((updateRequest, fromClientId) => {
      console.log('Received presence update request:', updateRequest, 'from:', fromClientId);
      // Handle requests if any (e.g., poke, gift)
    });

    // Handle broadcast messages
    room.onmessage = (event) => {
        const data = event.data;
        console.log("Received event:", data);
        switch (data.type) {
            case "connected":
                console.log(`Client ${data.clientId}, ${data.username} connected`);
                // No immediate action needed, presence subscription handles updates
                break;
            case "disconnected":
                console.log(`Client ${data.clientId}, ${data.username} disconnected`);
                 // Remove player element directly on disconnect message for faster cleanup
                 const playerElement = document.getElementById(data.clientId);
                 if (playerElement) {
                     playerElement.remove();
                 }
                 drawConnections(); // Redraw connections as a liked player might have left
                break;
            // Handle custom events here
            default:
                break;
        }
    };

    // Add click listener for movement
    gameContainer.addEventListener('click', handleContainerClick);
     // Add touch listener for movement on mobile
    gameContainer.addEventListener('touchstart', (event) => {
        if (event.touches.length === 1) {
            // event.preventDefault(); // May prevent scrolling on the page if needed elsewhere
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