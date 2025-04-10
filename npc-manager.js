// --- NPC Constants ---
const TARGET_NUM_NPCS = 3;
const NPC_ID_PREFIX = 'npc-';
const NPC_UPDATE_INTERVAL = 100; // ms between NPC position updates by master
const NPC_SPEED = 0.5; // Percentage per update interval step
const NPC_NAMES = ["Wisp", "Glimmer", "Echo", "Shade", "Aura", "Sprite"];
const NPC_ROOM_STATE_KEY = 'npcs'; // Key in roomState for NPC data

// --- Helper Functions ---
function getRandomName() {
    return NPC_NAMES[Math.floor(Math.random() * NPC_NAMES.length)];
}

function getRandomPosition() {
    const marginX = 5;
    const marginY = 5;
    return {
        x: Math.random() * (100 - 2 * marginX) + marginX,
        y: Math.random() * (100 - 2 * marginY) + marginY
    };
}

export class NpcManager {
    constructor(room) {
        this.room = room;
        this.isMasterClient = false;
        this.npcUpdateIntervalId = null;
        this.localNpcTargets = {}; // { npcId: { targetX: %, targetY: % } }
        console.log("NpcManager created");
    }

    // Determines if the current client should manage NPCs
    checkMasterClient() {
        const peers = Object.keys(this.room.peers).sort();
        const newMasterStatus = peers.length > 0 && peers[0] === this.room.clientId;

        if (newMasterStatus && !this.isMasterClient) {
            this.isMasterClient = true;
            console.log("Taking over as NPC master client.");
            this.initializeNpcManagement();
            this.startNpcUpdates();
        } else if (!newMasterStatus && this.isMasterClient) {
            this.isMasterClient = false;
            console.log("Relinquishing NPC master client role.");
            this.stopNpcUpdates();
            this.localNpcTargets = {}; // Clear local state
        } else if (newMasterStatus && this.isMasterClient) {
            // If already master, ensure management is initialized (e.g., after reconnect)
            this.initializeNpcManagement();
        }
    }

    // Master client initializes/validates NPC state in roomState
    initializeNpcManagement() {
        if (!this.isMasterClient) return;
        console.log("Master client initializing NPC management...");

        const currentNpcs = this.room.roomState[NPC_ROOM_STATE_KEY] || {};
        let npcCount = Object.keys(currentNpcs).length;
        const updates = { ...currentNpcs }; // Start with existing NPCs

        // Create missing NPCs
        if (npcCount < TARGET_NUM_NPCS) {
            const needed = TARGET_NUM_NPCS - npcCount;
            console.log(`Creating ${needed} new NPCs...`);
            for (let i = 0; i < needed; i++) {
                const npcId = `${NPC_ID_PREFIX}${Date.now()}-${Math.random().toString(16).substring(2, 8)}`;
                const pos = getRandomPosition();
                updates[npcId] = {
                    id: npcId,
                    // isNpc: true, // Implicit - they are in the npc state object
                    name: getRandomName(),
                    x: `${pos.x.toFixed(2)}%`,
                    y: `${pos.y.toFixed(2)}%`,
                    // NPCs don't have likes or other presence-like states here
                };
                this.localNpcTargets[npcId] = getRandomPosition(); // Set initial target
                npcCount++;
            }
        }

        // Remove excess NPCs (mark for deletion by setting to null)
        const npcIds = Object.keys(updates).sort(); // Get all potential IDs
        if (npcCount > TARGET_NUM_NPCS) {
            const excess = npcCount - TARGET_NUM_NPCS;
            console.log(`Removing ${excess} excess NPCs...`);
            for (let i = 0; i < excess; i++) {
                const npcIdToRemove = npcIds[i];
                updates[npcIdToRemove] = null; // Mark for deletion in roomState update
                delete this.localNpcTargets[npcIdToRemove];
            }
        }

        // Apply batched updates to roomState
        console.log("Applying NPC initialization/cleanup updates to roomState:", updates);
        this.room.updateRoomState({ [NPC_ROOM_STATE_KEY]: updates });

        // Ensure existing NPCs have targets if this client just became master
        Object.keys(this.room.roomState[NPC_ROOM_STATE_KEY] || {}).forEach(npcId => {
             if (!this.localNpcTargets[npcId]) {
                this.localNpcTargets[npcId] = getRandomPosition();
            }
        });
    }

    // Master client update loop for NPC movement
    npcUpdateLoop() {
        if (!this.isMasterClient) return;

        const currentNpcs = this.room.roomState[NPC_ROOM_STATE_KEY] || {};
        const updates = {};
        let needsUpdate = false;

        for (const npcId in currentNpcs) {
            const npcData = currentNpcs[npcId];
            if (!npcData) continue; // Skip null entries (marked for deletion)

            let currentTarget = this.localNpcTargets[npcId];

            // Assign a target if missing (e.g., new master takeover)
            if (!currentTarget) {
                currentTarget = getRandomPosition();
                this.localNpcTargets[npcId] = currentTarget;
                 console.log(`Assigned initial target for NPC ${npcId}`);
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
            let positionChanged = false;

            if (distance > NPC_SPEED) {
                newX = currentX + (dx / distance) * NPC_SPEED;
                newY = currentY + (dy / distance) * NPC_SPEED;
                positionChanged = true;
            } else {
                // Reached target, set new target
                newX = targetX;
                newY = targetY;
                this.localNpcTargets[npcId] = getRandomPosition();
                 console.log(`NPC ${npcId} reached target, assigning new one.`);
                 // Check if position actually changed significantly before marking update
                if (Math.abs(currentX - newX) > 0.01 || Math.abs(currentY - newY) > 0.01) {
                    positionChanged = true;
                }
            }

            if (positionChanged) {
                const newXStr = `${newX.toFixed(2)}%`;
                const newYStr = `${newY.toFixed(2)}%`;
                // Only add to updates if the string representation changed
                if (npcData.x !== newXStr || npcData.y !== newYStr) {
                    updates[npcId] = { // Update only position
                        ...npcData, // Keep existing data like name, id
                        x: newXStr,
                        y: newYStr
                    };
                    needsUpdate = true;
                }
            }
        }

        if (needsUpdate) {
             // console.log("Sending NPC position updates:", updates);
            this.room.updateRoomState({ [NPC_ROOM_STATE_KEY]: updates });
        }
    }

    startNpcUpdates() {
        if (!this.isMasterClient || this.npcUpdateIntervalId) return;
        console.log("Starting NPC update loop.");
        // Run immediately once, then start interval
        this.npcUpdateLoop();
        this.npcUpdateIntervalId = setInterval(() => this.npcUpdateLoop(), NPC_UPDATE_INTERVAL);
    }

    stopNpcUpdates() {
        if (this.npcUpdateIntervalId) {
            console.log("Stopping NPC update loop.");
            clearInterval(this.npcUpdateIntervalId);
            this.npcUpdateIntervalId = null;
        }
    }

    // Called on visibility change to pause/resume updates
    handleVisibilityChange() {
        if (!this.isMasterClient) return;

        if (document.visibilityState === 'hidden') {
            console.log("Tab hidden, pausing NPC updates.");
            this.stopNpcUpdates();
        } else if (document.visibilityState === 'visible') {
            console.log("Tab visible, resuming NPC updates.");
            // Re-check master status and potentially re-initialize/start updates
            this.checkMasterClient();
            // Don't explicitly call initialize/start here, checkMasterClient handles it
        }
    }
}