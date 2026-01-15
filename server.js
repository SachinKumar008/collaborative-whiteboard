// ==================== SOCKET.IO SERVER ====================
// This is a Node.js server for real-time collaboration
// Run with: node server.js

const express = require('express');
const http = require('http');
const socketIO = require('socket.io');
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const io = socketIO(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

// Enable CORS
app.use(cors());

// Serve static files (optional, if you want to serve the frontend from here)
app.use(express.static('public'));

// Store room data
const rooms = new Map();
const DEFAULT_ROOM = 'default';

// Get or create room
function getRoom(roomId) {
    if (!rooms.has(roomId)) {
        rooms.set(roomId, {
            objects: new Map(),
            users: new Map()
        });
    }
    return rooms.get(roomId);
}

io.on('connection', (socket) => {
    console.log('User connected:', socket.id);
    
    let currentRoom = DEFAULT_ROOM;
    let currentUserId = null;
    
    // Join default room
    socket.join(currentRoom);
    
    // Handle user joining
    socket.on('user:join', (data) => {
        currentUserId = data.userId;
        const room = getRoom(currentRoom);
        
        room.users.set(socket.id, {
            userId: data.userId,
            socketId: socket.id,
            joinedAt: Date.now()
        });
        
        // Notify others
        socket.to(currentRoom).emit('user:joined', {
            userId: data.userId,
            socketId: socket.id
        });
        
        // Send current state to new user
        socket.emit('state:sync', {
            objects: Array.from(room.objects.entries()),
            users: Array.from(room.users.values())
        });
        
        console.log(`User ${data.userId} joined room ${currentRoom}`);
    });
    
    // Handle state sync
    socket.on('state:sync', (data) => {
        const room = getRoom(currentRoom);
        
        // Update room state with user's objects
        if (data.objects) {
            for (const [id, obj] of data.objects) {
                room.objects.set(id, obj);
            }
        }
        
        console.log(`State synced for room ${currentRoom}`);
    });
    
    // Handle object creation
    socket.on('object:create', (data) => {
        const room = getRoom(currentRoom);
        
        // Add object to room
        if (data.object && data.object.id) {
            room.objects.set(data.object.id, data.object);
            
            // Broadcast to others in room
            socket.to(currentRoom).emit('object:created', data);
            
            console.log(`Object created: ${data.object.id} by ${data.userId}`);
        }
    });
    
    // Handle object update with conflict resolution
    socket.on('object:update', (data) => {
        const room = getRoom(currentRoom);
        const existingObj = room.objects.get(data.objectId);
        
        // Conflict resolution: last write wins with timestamp
        if (!existingObj || !existingObj.timestamp || 
            !data.updates.timestamp || 
            data.updates.timestamp >= existingObj.timestamp) {
            
            // Update object
            if (existingObj) {
                Object.assign(existingObj, data.updates);
                room.objects.set(data.objectId, existingObj);
            }
            
            // Broadcast to others
            socket.to(currentRoom).emit('object:updated', data);
            
            console.log(`Object updated: ${data.objectId} by ${data.userId}`);
        } else {
            // Send rejection back to client
            socket.emit('object:update:rejected', {
                objectId: data.objectId,
                reason: 'stale_timestamp'
            });
            
            console.log(`Object update rejected: ${data.objectId} (stale timestamp)`);
        }
    });
    
    // Handle object deletion
    socket.on('object:delete', (data) => {
        const room = getRoom(currentRoom);
        
        // Delete object
        room.objects.delete(data.objectId);
        
        // Broadcast to others
        socket.to(currentRoom).emit('object:deleted', data);
        
        console.log(`Object deleted: ${data.objectId} by ${data.userId}`);
    });
    
    // Handle cursor movement
    socket.on('cursor:move', (data) => {
        // Broadcast cursor position to others (no need to store)
        socket.to(currentRoom).emit('cursor:moved', {
            userId: data.userId,
            socketId: socket.id,
            x: data.x,
            y: data.y,
            timestamp: Date.now()
        });
    });
    
    // Handle room change
    socket.on('room:change', (data) => {
        // Leave current room
        socket.leave(currentRoom);
        
        // Join new room
        currentRoom = data.roomId || DEFAULT_ROOM;
        socket.join(currentRoom);
        
        const room = getRoom(currentRoom);
        
        // Send room state
        socket.emit('state:sync', {
            objects: Array.from(room.objects.entries()),
            users: Array.from(room.users.values())
        });
        
        console.log(`User ${currentUserId} changed to room ${currentRoom}`);
    });
    
    // Handle disconnection
    socket.on('disconnect', () => {
        const room = getRoom(currentRoom);
        
        // Remove user from room
        const user = room.users.get(socket.id);
        if (user) {
            room.users.delete(socket.id);
            
            // Notify others
            socket.to(currentRoom).emit('user:left', {
                userId: user.userId,
                socketId: socket.id
            });
            
            console.log(`User ${user.userId} left room ${currentRoom}`);
        }
        
        console.log('User disconnected:', socket.id);
    });
});

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({
        status: 'ok',
        rooms: rooms.size,
        timestamp: Date.now()
    });
});

// Room stats endpoint
app.get('/stats', (req, res) => {
    const stats = {
        totalRooms: rooms.size,
        rooms: []
    };
    
    for (const [roomId, room] of rooms.entries()) {
        stats.rooms.push({
            roomId,
            objects: room.objects.size,
            users: room.users.size
        });
    }
    
    res.json(stats);
});

// Cleanup old rooms periodically
setInterval(() => {
    const now = Date.now();
    const maxAge = 24 * 60 * 60 * 1000; // 24 hours
    
    for (const [roomId, room] of rooms.entries()) {
        // If room is empty and old, delete it
        if (room.users.size === 0) {
            let oldestTimestamp = Infinity;
            for (const obj of room.objects.values()) {
                if (obj.timestamp < oldestTimestamp) {
                    oldestTimestamp = obj.timestamp;
                }
            }
            
            if (now - oldestTimestamp > maxAge) {
                rooms.delete(roomId);
                console.log(`Cleaned up old room: ${roomId}`);
            }
        }
    }
}, 60 * 60 * 1000); // Run every hour

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
    console.log(`Socket.io server running on port ${PORT}`);
    console.log(`Health check: http://localhost:${PORT}/health`);
    console.log(`Stats: http://localhost:${PORT}/stats`);
});

module.exports = { app, server, io };