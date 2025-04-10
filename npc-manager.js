// npc-manager.js

// --- NPC Constants ---
const TARGET_NUM_NPCS = 3;
const NPC_ID_PREFIX = 'npc-';
const NPC_UPDATE_INTERVAL = 100; // ms between NPC position updates by master
const NPC_SPEED = 0.5; // Percentage per update interval step
const NPC_NAMES = ["Wisp", "Glimmer", "Echo", "Shade", "Aura", "Sprite"];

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
        }
    }

    // Master client initializes/validates NPC presence
    initializeNpcManagement() {
        if (!this.isMasterClient) return;

        const currentNpcs = {};
        let npcCount = 0;
        for (const clientId in this.room.presence) {
            if (clientId.startsWith(NPC_ID_PREFIX)) {
                currentNpcs[clientId] = this.room.presence[clientId];
                npcCount++;
            }
        }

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
                    x: `${pos.x.toFixed(2)}%`,
                    y: `${pos.y.toFixed(2)}%`,
                    likes: {} // NPCs don't interact for now
                };
                this.localNpcTargets[npcId] = getRandomPosition();
            }
        }

        // Remove excess NPCs
        const npcIds = Object.keys(currentNpcs).sort();
        if (npcCount > TARGET_NUM_NPCS) {
            const excess = npcCount - TARGET_NUM_NPCS;
            console.log(`Removing ${excess} excess NPCs...`);
            for (let i = 0; i < excess; i++) {
                const npcIdToRemove = npcIds[i];
                updates[npcIdToRemove] = null; // Mark for deletion
                delete this.localNpcTargets[npcIdToRemove];
            }
        }

        // Apply batched updates
        if (Object.keys(updates).length > 0) {
            console.log("Applying NPC initialization/cleanup updates:", updates);
            this.room.updatePresence(updates);
        } else {
            // Ensure existing NPCs have targets if this client just became master
            for (const npcId in currentNpcs) {
                if (!this.localNpcTargets[npcId]) {
                    this.localNpcTargets[npcId] = getRandomPosition();
                }
            }
        }
    }

    // Master client update loop for NPC movement
    npcUpdateLoop() {
        if (!this.isMasterClient) return;

        const updates = {};
        let needsUpdate = false;

        for (const clientId in this.room.presence) {
            if (!clientId.startsWith(NPC_ID_PREFIX)) continue;

            const npcData = this.room.presence[clientId];
            if (!npcData || !npcData.isNpc) continue;

            let currentTarget = this.localNpcTargets[clientId];

            if (!currentTarget) {
                currentTarget = getRandomPosition();
                this.localNpcTargets[clientId] = currentTarget;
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

            if (distance > NPC_SPEED) {
                newX = currentX + (dx / distance) * NPC_SPEED;
                newY = currentY + (dy / distance) * NPC_SPEED;
                needsUpdate = true;
            } else {
                newX = targetX;
                newY = targetY;
                this.localNpcTargets[clientId] = getRandomPosition();
                if (Math.abs(currentX - newX) > 0.01 || Math.abs(currentY - newY) > 0.01) {
                    needsUpdate = true;
                }
            }

            if (needsUpdate) {
                const newXStr = `${newX.toFixed(2)}%`;
                const newYStr = `${newY.toFixed(2)}%`;
                if (npcData.x !== newXStr || npcData.y !== newYStr) {
                    updates[clientId] = { x: newXStr, y: newYStr };
                }
            }
        }

        if (Object.keys(updates).length > 0) {
            this.room.updatePresence(updates);
        }
    }

    startNpcUpdates() {
        if (!this.isMasterClient || this.npcUpdateIntervalId) return;
        console.log("Starting NPC update loop.");
        this.npcUpdateIntervalId = setInterval(() => this.npcUpdateLoop(), NPC_UPDATE_INTERVAL);
    }

    stopNpcUpdates() {
        if (this.npcUpdateIntervalId) {
            console.log("Stopping NPC update loop.");
            clearInterval(this.npcUpdateIntervalId);
            this.npcUpdateIntervalId = null;
        }
    }

    // Called when an NPC element is removed from the DOM, potentially indicating
    // the NPC was removed from presence by another client or unexpectedly.
    handleNpcRemoval(npcId) {
        if (this.isMasterClient && npcId.startsWith(NPC_ID_PREFIX)) {
            // Clean up local target if NPC is removed unexpectedly
            delete this.localNpcTargets[npcId];
            // Ensure NPC count is maintained
            this.initializeNpcManagement();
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
            // Re-initialize and start updates in case state changed while hidden
            this.initializeNpcManagement();
            this.startNpcUpdates();
        }
    }
}