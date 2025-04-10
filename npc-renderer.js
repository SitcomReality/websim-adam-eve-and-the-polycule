// npc-renderer.js - Handles creating, updating, and removing NPC elements in the DOM

/**
 * Updates or creates a single NPC element based on its data.
 * @param {object | null} npcData - The data for the NPC from roomState, or null if it should be removed.
 * @param {string} npcId - The unique ID of the NPC.
 * @param {HTMLElement} container - The container element to add/update NPCs in.
 */
function updateNpcElement(npcData, npcId, container) {
    let npcDiv = document.getElementById(npcId);

    if (!npcData) { // NPC removed from roomState (set to null)
        if (npcDiv) {
            npcDiv.remove();
            // console.log(`Removed NPC element: ${npcId}`);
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

        container.appendChild(npcDiv); // Add to the provided container

        // NPCs are not interactive
        npcDiv.style.pointerEvents = 'none';
        npcDiv.style.cursor = 'default';
        // console.log(`Created NPC element: ${npcId}`);
    }

    // Update position (ensure values are valid percentages)
    const xPos = typeof npcData.x === 'string' && npcData.x.endsWith('%') ? npcData.x : '50%';
    const yPos = typeof npcData.y === 'string' && npcData.y.endsWith('%') ? npcData.y : '50%';
    npcDiv.style.left = xPos;
    npcDiv.style.top = yPos;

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

/**
 * Updates all NPC elements based on the current roomState.
 * @param {object} npcsData - The current NPC data from roomState.
 * @param {HTMLElement} container - The container element where NPCs are rendered.
 */
function updateNpcs(npcsData, container) {
    const currentNpcIds = new Set(Object.keys(npcsData).filter(id => npcsData[id] !== null));
    const npcElements = container.querySelectorAll('.player.npc');

    // Update existing NPCs and add new ones
    for (const npcId in npcsData) {
        const npcData = npcsData[npcId];
        updateNpcElement(npcData, npcId, container); // This function handles creation or update
    }

    // Remove NPC elements that are no longer in the state (or are null)
    npcElements.forEach(el => {
        if (!currentNpcIds.has(el.id)) {
            el.remove();
        }
    });
}

export { updateNpcElement, updateNpcs };