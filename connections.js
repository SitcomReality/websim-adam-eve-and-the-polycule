// connections.js - Handles drawing connection lines between players and NPCs

// --- Constants ---
const MAX_CONNECTION_STRENGTH = 100;
const MIN_PLAYER_CONNECTION_STRENGTH_FOR_LINE = 10; // Threshold for Player-Player
const MIN_NPC_CONNECTION_STRENGTH_FOR_LINE = 15;    // Threshold for Player-NPC (maybe higher?)
const CONNECTION_STRENGTH_LEVELS = 5;

// --- Helper Functions ---

/**
 * Determines the CSS class based on connection strength.
 * @param {number} strength - The combined connection strength.
 * @param {boolean} isNpcConnection - Whether this is a connection involving an NPC.
 * @returns {string | null} CSS class name or null if below threshold.
 */
function getStrengthClass(strength, isNpcConnection = false) {
    const minStrength = isNpcConnection ? MIN_NPC_CONNECTION_STRENGTH_FOR_LINE : MIN_PLAYER_CONNECTION_STRENGTH_FOR_LINE;
    if (strength < minStrength) return null;

    const level = Math.ceil((strength / MAX_CONNECTION_STRENGTH) * CONNECTION_STRENGTH_LEVELS);
    const baseClass = `connection-strength-${Math.max(1, Math.min(level, CONNECTION_STRENGTH_LEVELS))}`;
    return isNpcConnection ? `${baseClass} connection-npc` : baseClass;
}

/**
 * Draws connection lines on the SVG canvas based on player presence and NPC room state.
 * @param {WebsimSocket} room - The room object containing presence and roomState.
 * @param {SVGElement} connectionsSvg - The SVG element to draw on.
 * @param {string} npcRoomStateKey - The key used for NPC data in roomState.
 */
function drawConnections(room, connectionsSvg, npcRoomStateKey) {
    connectionsSvg.innerHTML = ''; // Clear previous lines
    const players = room.presence || {};
    const npcs = room.roomState[npcRoomStateKey] || {};
    const clientIds = Object.keys(players);
    const npcIds = Object.keys(npcs);
    const drawnConnections = new Set(); // Prevents drawing duplicates (Player-Player)
    const containerWidth = connectionsSvg.clientWidth;
    const containerHeight = connectionsSvg.clientHeight;

    if (containerWidth === 0 || containerHeight === 0) return; // Avoid drawing if container isn't sized

    // --- Player-Player Connections ---
    clientIds.forEach(clientIdA => {
        const playerA = players[clientIdA];
        if (!playerA || typeof playerA.likes !== 'object' || playerA.x === undefined || playerA.y === undefined) return;

        const playerAElement = document.getElementById(clientIdA);
        if (!playerAElement) return;

        const startX = parseFloat(playerA.x);
        const startY = parseFloat(playerA.y);
        const startPixelX = (startX / 100) * containerWidth;
        const startPixelY = (startY / 100) * containerHeight;

        Object.keys(playerA.likes).forEach(clientIdB => {
             // Skip if target is an NPC (handled separately) or self
            if (clientIdB.startsWith('npc-') || clientIdA === clientIdB) return;

            const connectionDataA = playerA.likes[clientIdB];
            if (!connectionDataA || typeof connectionDataA.strength !== 'number') return;

            const playerB = players[clientIdB];
             // Mutual connection check
            if (!playerB || typeof playerB.likes !== 'object' || !playerB.likes[clientIdA] || typeof playerB.likes[clientIdA].strength !== 'number' || playerB.x === undefined || playerB.y === undefined) return;

            const connectionDataB = playerB.likes[clientIdA];
            const playerBElement = document.getElementById(clientIdB);
            if (!playerBElement) return;

            const combinedStrength = (connectionDataA.strength + connectionDataB.strength) / 2;
            const strengthClass = getStrengthClass(combinedStrength, false); // isNpcConnection = false
            if (!strengthClass) return;

            const connectionId = [clientIdA, clientIdB].sort().join('-');
            if (drawnConnections.has(connectionId)) return;

            const endX = parseFloat(playerB.x);
            const endY = parseFloat(playerB.y);
            const endPixelX = (endX / 100) * containerWidth;
            const endPixelY = (endY / 100) * containerHeight;

            createLineElement(connectionsSvg, startPixelX, startPixelY, endPixelX, endPixelY, strengthClass, combinedStrength);
            drawnConnections.add(connectionId);
        });
    });

    // --- Player-NPC Connections ---
    clientIds.forEach(playerId => {
        const player = players[playerId];
        if (!player || typeof player.likes !== 'object' || player.x === undefined || player.y === undefined) return;

        const playerElement = document.getElementById(playerId);
        if (!playerElement) return;

        const playerX = parseFloat(player.x);
        const playerY = parseFloat(player.y);
        const playerPixelX = (playerX / 100) * containerWidth;
        const playerPixelY = (playerY / 100) * containerHeight;

        Object.keys(player.likes).forEach(likedId => {
            if (!likedId.startsWith('npc-')) return; // Only consider NPCs liked by the player

            const playerToNpcStrength = player.likes[likedId]?.strength || 0;
            if (playerToNpcStrength <= 0) return;

            const npc = npcs[likedId];
            // Check if NPC exists and has affinity data for this player
            if (!npc || !npc.affinities || !npc.affinities[playerId] || typeof npc.affinities[playerId].strength !== 'number' || npc.x === undefined || npc.y === undefined) return;

            const npcToPlayerStrength = npc.affinities[playerId].strength;
            if (npcToPlayerStrength <= 0) return;

            const npcElement = document.getElementById(likedId);
            if (!npcElement) return; // Make sure NPC element exists

            const combinedStrength = (playerToNpcStrength + npcToPlayerStrength) / 2;
            const strengthClass = getStrengthClass(combinedStrength, true); // isNpcConnection = true
            if (!strengthClass) return; // Don't draw if below NPC threshold

            const npcX = parseFloat(npc.x);
            const npcY = parseFloat(npc.y);
            const npcPixelX = (npcX / 100) * containerWidth;
            const npcPixelY = (npcY / 100) * containerHeight;

             // No need for drawnConnections set here as we iterate Player -> NPC
            createLineElement(connectionsSvg, playerPixelX, playerPixelY, npcPixelX, npcPixelY, strengthClass, combinedStrength);
        });
    });
}

/**
 * Creates and appends an SVG line element.
 * @param {SVGElement} svg - The parent SVG element.
 * @param {number} x1 - Start X coordinate.
 * @param {number} y1 - Start Y coordinate.
 * @param {number} x2 - End X coordinate.
 * @param {number} y2 - End Y coordinate.
 * @param {string} cssClass - CSS classes to apply.
 * @param {number} strength - Combined strength for styling effects.
 */
function createLineElement(svg, x1, y1, x2, y2, cssClass, strength) {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('x1', x1);
    line.setAttribute('y1', y1);
    line.setAttribute('x2', x2);
    line.setAttribute('y2', y2);
    line.classList.add('connection-line');
    // Add specific strength/type classes
    cssClass.split(' ').forEach(cls => cls && line.classList.add(cls));

    // Dynamic glow based on strength
    const baseGlowSize = (strength / MAX_CONNECTION_STRENGTH * 3) + 1;
    line.style.setProperty('--base-glow-size', `${baseGlowSize.toFixed(1)}px`);

    svg.appendChild(line);
}


export { drawConnections, MAX_CONNECTION_STRENGTH }; // Export relevant items