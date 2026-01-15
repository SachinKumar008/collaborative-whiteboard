// ==================== CONFIGURATION ====================
const CONFIG = {
    SOCKET_URL: 'http://localhost:3000', // Replace with your Socket.io server
    CANVAS_PADDING: 10000,
    MIN_ZOOM: 0.1,
    MAX_ZOOM: 5,
    ZOOM_SPEED: 0.1,
    GRID_SIZE: 50,
    AUTO_SAVE_INTERVAL: 5000
};

// ==================== STATE MANAGEMENT ====================
class WhiteboardState {
    constructor() {
        this.objects = new Map();
        this.selectedObjectId = null;
        this.currentTool = 'select';
        this.strokeColor = '#000000';
        this.strokeWidth = 2;
        this.history = [];
        this.historyIndex = -1;
        this.userId = this.generateUserId();
        this.users = new Map();
    }

    generateUserId() {
        return 'user_' + Math.random().toString(36).substr(2, 9);
    }

    addObject(obj) {
        obj.id = obj.id || this.generateObjectId();
        obj.userId = this.userId;
        obj.timestamp = Date.now();
        this.objects.set(obj.id, obj);
        this.saveToHistory();
        return obj.id;
    }

    updateObject(id, updates) {
        const obj = this.objects.get(id);
        if (obj) {
            Object.assign(obj, updates);
            obj.timestamp = Date.now();
            this.saveToHistory();
        }
    }

    deleteObject(id) {
        this.objects.delete(id);
        if (this.selectedObjectId === id) {
            this.selectedObjectId = null;
        }
        this.saveToHistory();
    }

    getObject(id) {
        return this.objects.get(id);
    }

    generateObjectId() {
        return 'obj_' + Math.random().toString(36).substr(2, 9) + '_' + Date.now();
    }

    saveToHistory() {
        // Remove any history after current index
        this.history = this.history.slice(0, this.historyIndex + 1);
        
        // Save current state
        const state = {
            objects: Array.from(this.objects.entries()),
            timestamp: Date.now()
        };
        this.history.push(state);
        this.historyIndex++;
        
        // Limit history size
        if (this.history.length > 50) {
            this.history.shift();
            this.historyIndex--;
        }
    }

    undo() {
        if (this.historyIndex > 0) {
            this.historyIndex--;
            const state = this.history[this.historyIndex];
            this.objects = new Map(state.objects);
            return true;
        }
        return false;
    }

    redo() {
        if (this.historyIndex < this.history.length - 1) {
            this.historyIndex++;
            const state = this.history[this.historyIndex];
            this.objects = new Map(state.objects);
            return true;
        }
        return false;
    }

    clear() {
        this.objects.clear();
        this.selectedObjectId = null;
        this.saveToHistory();
    }
}

// ==================== CANVAS MANAGER ====================
class CanvasManager {
    constructor(canvas, state) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d', { alpha: false });
        this.state = state;
        
        // Camera properties
        this.camera = {
            x: 0,
            y: 0,
            zoom: 1
        };
        
        this.initCanvas();
        this.setupEventListeners();
    }

    initCanvas() {
        this.resizeCanvas();
        window.addEventListener('resize', () => this.resizeCanvas());
    }

    resizeCanvas() {
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
        this.render();
    }

    // Convert screen coordinates to canvas coordinates
    screenToCanvas(screenX, screenY) {
        return {
            x: (screenX - this.canvas.width / 2) / this.camera.zoom - this.camera.x,
            y: (screenY - this.canvas.height / 2) / this.camera.zoom - this.camera.y
        };
    }

    // Convert canvas coordinates to screen coordinates
    canvasToScreen(canvasX, canvasY) {
        return {
            x: (canvasX + this.camera.x) * this.camera.zoom + this.canvas.width / 2,
            y: (canvasY + this.camera.y) * this.camera.zoom + this.canvas.height / 2
        };
    }

    setupEventListeners() {
        // Zoom with mouse wheel
        this.canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            const zoomFactor = e.deltaY > 0 ? 0.9 : 1.1;
            this.zoom(zoomFactor, e.clientX, e.clientY);
        }, { passive: false });
    }

    zoom(factor, centerX, centerY) {
        const oldZoom = this.camera.zoom;
        this.camera.zoom = Math.max(CONFIG.MIN_ZOOM, Math.min(CONFIG.MAX_ZOOM, this.camera.zoom * factor));
        
        // Zoom towards cursor position
        if (centerX !== undefined && centerY !== undefined) {
            const zoomRatio = this.camera.zoom / oldZoom;
            const offsetX = centerX - this.canvas.width / 2;
            const offsetY = centerY - this.canvas.height / 2;
            
            this.camera.x = this.camera.x * zoomRatio - offsetX * (zoomRatio - 1) / this.camera.zoom;
            this.camera.y = this.camera.y * zoomRatio - offsetY * (zoomRatio - 1) / this.camera.zoom;
        }
        
        this.render();
        this.updateCoordinatesDisplay();
    }

    pan(dx, dy) {
        this.camera.x += dx / this.camera.zoom;
        this.camera.y += dy / this.camera.zoom;
        this.render();
        this.updateCoordinatesDisplay();
    }

    resetView() {
        this.camera.x = 0;
        this.camera.y = 0;
        this.camera.zoom = 1;
        this.render();
        this.updateCoordinatesDisplay();
    }

    updateCoordinatesDisplay() {
        const coordsEl = document.getElementById('coordinates');
        if (coordsEl) {
            coordsEl.textContent = `X: ${Math.round(this.camera.x)}, Y: ${Math.round(this.camera.y)} | Zoom: ${Math.round(this.camera.zoom * 100)}%`;
        }
    }

    render() {
        const { width, height } = this.canvas;
        
        // Clear canvas
        this.ctx.fillStyle = '#ffffff';
        this.ctx.fillRect(0, 0, width, height);
        
        // Save context
        this.ctx.save();
        
        // Apply camera transform
        this.ctx.translate(width / 2, height / 2);
        this.ctx.scale(this.camera.zoom, this.camera.zoom);
        this.ctx.translate(this.camera.x, this.camera.y);
        
        // Draw grid
        this.drawGrid();
        
        // Draw all objects
        const objects = Array.from(this.state.objects.values());
        objects.sort((a, b) => a.timestamp - b.timestamp);
        
        for (const obj of objects) {
            this.drawObject(obj);
        }
        
        // Draw selection
        if (this.state.selectedObjectId) {
            this.drawSelection(this.state.getObject(this.state.selectedObjectId));
        }
        
        // Restore context
        this.ctx.restore();
    }

    drawGrid() {
        const gridSize = CONFIG.GRID_SIZE;
        const { width, height } = this.canvas;
        
        // Calculate visible area in canvas coordinates
        const topLeft = this.screenToCanvas(0, 0);
        const bottomRight = this.screenToCanvas(width, height);
        
        this.ctx.strokeStyle = '#e0e0e0';
        this.ctx.lineWidth = 1 / this.camera.zoom;
        
        // Draw vertical lines
        const startX = Math.floor(topLeft.x / gridSize) * gridSize;
        const endX = Math.ceil(bottomRight.x / gridSize) * gridSize;
        for (let x = startX; x <= endX; x += gridSize) {
            this.ctx.beginPath();
            this.ctx.moveTo(x, topLeft.y);
            this.ctx.lineTo(x, bottomRight.y);
            this.ctx.stroke();
        }
        
        // Draw horizontal lines
        const startY = Math.floor(topLeft.y / gridSize) * gridSize;
        const endY = Math.ceil(bottomRight.y / gridSize) * gridSize;
        for (let y = startY; y <= endY; y += gridSize) {
            this.ctx.beginPath();
            this.ctx.moveTo(topLeft.x, y);
            this.ctx.lineTo(bottomRight.x, y);
            this.ctx.stroke();
        }
    }

    drawObject(obj) {
        this.ctx.strokeStyle = obj.color || '#000000';
        this.ctx.fillStyle = obj.fillColor || obj.color || '#000000';
        this.ctx.lineWidth = (obj.strokeWidth || 2) / this.camera.zoom;
        this.ctx.lineCap = 'round';
        this.ctx.lineJoin = 'round';

        switch (obj.type) {
            case 'path':
                this.drawPath(obj);
                break;
            case 'rectangle':
                this.drawRectangle(obj);
                break;
            case 'circle':
                this.drawCircle(obj);
                break;
            case 'line':
                this.drawLine(obj);
                break;
            case 'sticky':
                this.drawSticky(obj);
                break;
            case 'text':
                this.drawText(obj);
                break;
        }
    }

    drawPath(obj) {
        if (!obj.points || obj.points.length < 2) return;
        
        this.ctx.beginPath();
        this.ctx.moveTo(obj.points[0].x, obj.points[0].y);
        
        for (let i = 1; i < obj.points.length; i++) {
            this.ctx.lineTo(obj.points[i].x, obj.points[i].y);
        }
        
        this.ctx.stroke();
    }

    drawRectangle(obj) {
        this.ctx.strokeRect(obj.x, obj.y, obj.width, obj.height);
        if (obj.filled) {
            this.ctx.globalAlpha = 0.3;
            this.ctx.fillRect(obj.x, obj.y, obj.width, obj.height);
            this.ctx.globalAlpha = 1;
        }
    }

    drawCircle(obj) {
        this.ctx.beginPath();
        this.ctx.arc(obj.x, obj.y, obj.radius, 0, Math.PI * 2);
        this.ctx.stroke();
        if (obj.filled) {
            this.ctx.globalAlpha = 0.3;
            this.ctx.fill();
            this.ctx.globalAlpha = 1;
        }
    }

    drawLine(obj) {
        this.ctx.beginPath();
        this.ctx.moveTo(obj.x1, obj.y1);
        this.ctx.lineTo(obj.x2, obj.y2);
        this.ctx.stroke();
    }

    drawSticky(obj) {
        const padding = 10;
        
        // Shadow
        this.ctx.shadowColor = 'rgba(0, 0, 0, 0.2)';
        this.ctx.shadowBlur = 10 / this.camera.zoom;
        this.ctx.shadowOffsetX = 2 / this.camera.zoom;
        this.ctx.shadowOffsetY = 2 / this.camera.zoom;
        
        // Background
        this.ctx.fillStyle = obj.color || '#ffd54f';
        this.ctx.fillRect(obj.x, obj.y, obj.width, obj.height);
        
        // Reset shadow
        this.ctx.shadowColor = 'transparent';
        
        // Border
        this.ctx.strokeStyle = '#e0c040';
        this.ctx.lineWidth = 1 / this.camera.zoom;
        this.ctx.strokeRect(obj.x, obj.y, obj.width, obj.height);
        
        // Text
        if (obj.text) {
            this.ctx.fillStyle = '#333';
            this.ctx.font = `${14 / this.camera.zoom}px Arial`;
            this.ctx.textAlign = 'left';
            this.ctx.textBaseline = 'top';
            
            const maxWidth = obj.width - padding * 2;
            const words = obj.text.split(' ');
            let line = '';
            let y = obj.y + padding;
            
            for (const word of words) {
                const testLine = line + word + ' ';
                const metrics = this.ctx.measureText(testLine);
                
                if (metrics.width > maxWidth && line !== '') {
                    this.ctx.fillText(line, obj.x + padding, y);
                    line = word + ' ';
                    y += 18 / this.camera.zoom;
                } else {
                    line = testLine;
                }
            }
            this.ctx.fillText(line, obj.x + padding, y);
        }
    }

    drawText(obj) {
        this.ctx.fillStyle = obj.color || '#000000';
        this.ctx.font = `${(obj.fontSize || 16) / this.camera.zoom}px Arial`;
        this.ctx.textAlign = 'left';
        this.ctx.textBaseline = 'top';
        this.ctx.fillText(obj.text, obj.x, obj.y);
    }

    drawSelection(obj) {
        if (!obj) return;
        
        let bounds = this.getObjectBounds(obj);
        if (!bounds) return;
        
        const padding = 5 / this.camera.zoom;
        
        this.ctx.strokeStyle = '#007bff';
        this.ctx.lineWidth = 2 / this.camera.zoom;
        this.ctx.setLineDash([5 / this.camera.zoom, 5 / this.camera.zoom]);
        this.ctx.strokeRect(
            bounds.x - padding,
            bounds.y - padding,
            bounds.width + padding * 2,
            bounds.height + padding * 2
        );
        this.ctx.setLineDash([]);
    }

    getObjectBounds(obj) {
        switch (obj.type) {
            case 'path':
                if (!obj.points || obj.points.length === 0) return null;
                let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
                for (const p of obj.points) {
                    minX = Math.min(minX, p.x);
                    minY = Math.min(minY, p.y);
                    maxX = Math.max(maxX, p.x);
                    maxY = Math.max(maxY, p.y);
                }
                return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
            case 'rectangle':
            case 'sticky':
                return { x: obj.x, y: obj.y, width: obj.width, height: obj.height };
            case 'circle':
                return { 
                    x: obj.x - obj.radius, 
                    y: obj.y - obj.radius, 
                    width: obj.radius * 2, 
                    height: obj.radius * 2 
                };
            case 'line':
                return {
                    x: Math.min(obj.x1, obj.x2),
                    y: Math.min(obj.y1, obj.y2),
                    width: Math.abs(obj.x2 - obj.x1),
                    height: Math.abs(obj.y2 - obj.y1)
                };
            case 'text':
                this.ctx.font = `${obj.fontSize || 16}px Arial`;
                const metrics = this.ctx.measureText(obj.text);
                return { x: obj.x, y: obj.y, width: metrics.width, height: obj.fontSize || 16 };
            default:
                return null;
        }
    }

    hitTest(x, y) {
        const canvasPos = this.screenToCanvas(x, y);
        const objects = Array.from(this.state.objects.values()).reverse();
        
        for (const obj of objects) {
            if (this.isPointInObject(canvasPos, obj)) {
                return obj.id;
            }
        }
        return null;
    }

    isPointInObject(point, obj) {
        const threshold = 10 / this.camera.zoom;
        
        switch (obj.type) {
            case 'rectangle':
            case 'sticky':
                return point.x >= obj.x && point.x <= obj.x + obj.width &&
                       point.y >= obj.y && point.y <= obj.y + obj.height;
            case 'circle':
                const dx = point.x - obj.x;
                const dy = point.y - obj.y;
                return Math.sqrt(dx * dx + dy * dy) <= obj.radius + threshold;
            case 'line':
                return this.distanceToLine(point, obj) < threshold;
            case 'path':
                return obj.points.some(p => {
                    const dx = point.x - p.x;
                    const dy = point.y - p.y;
                    return Math.sqrt(dx * dx + dy * dy) < threshold;
                });
            case 'text':
                const bounds = this.getObjectBounds(obj);
                return bounds && point.x >= bounds.x && point.x <= bounds.x + bounds.width &&
                       point.y >= bounds.y && point.y <= bounds.y + bounds.height;
            default:
                return false;
        }
    }

    distanceToLine(point, line) {
        const A = point.x - line.x1;
        const B = point.y - line.y1;
        const C = line.x2 - line.x1;
        const D = line.y2 - line.y1;
        
        const dot = A * C + B * D;
        const lenSq = C * C + D * D;
        let param = -1;
        
        if (lenSq !== 0) param = dot / lenSq;
        
        let xx, yy;
        
        if (param < 0) {
            xx = line.x1;
            yy = line.y1;
        } else if (param > 1) {
            xx = line.x2;
            yy = line.y2;
        } else {
            xx = line.x1 + param * C;
            yy = line.y1 + param * D;
        }
        
        const dx = point.x - xx;
        const dy = point.y - yy;
        return Math.sqrt(dx * dx + dy * dy);
    }
}

// Continue to Part 2...
// ==================== INTERACTION MANAGER ====================
class InteractionManager {
    constructor(canvas, canvasManager, state, socketManager) {
        this.canvas = canvas;
        this.canvasManager = canvasManager;
        this.state = state;
        this.socketManager = socketManager;
        
        this.isDragging = false;
        this.isPanning = false;
        this.isDrawing = false;
        this.startPos = null;
        this.currentObject = null;
        this.dragOffset = null;
        
        this.setupEventListeners();
    }

    setupEventListeners() {
        this.canvas.addEventListener('mousedown', (e) => this.handleMouseDown(e));
        this.canvas.addEventListener('mousemove', (e) => this.handleMouseMove(e));
        this.canvas.addEventListener('mouseup', (e) => this.handleMouseUp(e));
        this.canvas.addEventListener('mouseleave', (e) => this.handleMouseUp(e));
        
        // Touch events
        this.canvas.addEventListener('touchstart', (e) => this.handleTouchStart(e), { passive: false });
        this.canvas.addEventListener('touchmove', (e) => this.handleTouchMove(e), { passive: false });
        this.canvas.addEventListener('touchend', (e) => this.handleTouchEnd(e));
        
        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => this.handleKeyDown(e));
    }

    handleMouseDown(e) {
        const pos = { x: e.clientX, y: e.clientY };
        const canvasPos = this.canvasManager.screenToCanvas(pos.x, pos.y);
        
        // Pan with middle mouse or space + left click
        if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
            this.isPanning = true;
            this.startPos = pos;
            this.canvas.style.cursor = 'grabbing';
            return;
        }
        
        const tool = this.state.currentTool;
        
        if (tool === 'select') {
            const hitId = this.canvasManager.hitTest(pos.x, pos.y);
            if (hitId) {
                this.state.selectedObjectId = hitId;
                const obj = this.state.getObject(hitId);
                
                // Calculate drag offset
                if (obj.x !== undefined && obj.y !== undefined) {
                    this.dragOffset = {
                        x: canvasPos.x - obj.x,
                        y: canvasPos.y - obj.y
                    };
                }
                
                this.isDragging = true;
                this.startPos = canvasPos;
            } else {
                this.state.selectedObjectId = null;
            }
            this.canvasManager.render();
        } else {
            this.isDrawing = true;
            this.startPos = canvasPos;
            this.createNewObject(tool, canvasPos);
        }
    }

    handleMouseMove(e) {
        const pos = { x: e.clientX, y: e.clientY };
        const canvasPos = this.canvasManager.screenToCanvas(pos.x, pos.y);
        
        // Send cursor position to other users
        this.socketManager.sendCursorPosition(pos.x, pos.y);
        
        if (this.isPanning && this.startPos) {
            const dx = pos.x - this.startPos.x;
            const dy = pos.y - this.startPos.y;
            this.canvasManager.pan(dx, dy);
            this.startPos = pos;
        } else if (this.isDragging && this.state.selectedObjectId) {
            this.moveObject(this.state.selectedObjectId, canvasPos);
        } else if (this.isDrawing && this.currentObject) {
            this.updateDrawingObject(canvasPos);
        }
    }

    handleMouseUp(e) {
        if (this.isPanning) {
            this.isPanning = false;
            this.canvas.style.cursor = 'grab';
        }
        
        if (this.isDragging) {
            this.isDragging = false;
            this.dragOffset = null;
            
            // Send update to server
            if (this.state.selectedObjectId) {
                const obj = this.state.getObject(this.state.selectedObjectId);
                this.socketManager.sendObjectUpdate(obj);
            }
        }
        
        if (this.isDrawing) {
            this.isDrawing = false;
            
            // Finalize object
            if (this.currentObject) {
                const objId = this.state.addObject(this.currentObject);
                this.socketManager.sendObjectCreate(this.currentObject);
                this.currentObject = null;
            }
        }
        
        this.startPos = null;
    }

    handleTouchStart(e) {
        e.preventDefault();
        if (e.touches.length === 1) {
            const touch = e.touches[0];
            this.handleMouseDown({ 
                clientX: touch.clientX, 
                clientY: touch.clientY, 
                button: 0 
            });
        }
    }

    handleTouchMove(e) {
        e.preventDefault();
        if (e.touches.length === 1) {
            const touch = e.touches[0];
            this.handleMouseMove({ 
                clientX: touch.clientX, 
                clientY: touch.clientY 
            });
        }
    }

    handleTouchEnd(e) {
        e.preventDefault();
        this.handleMouseUp(e);
    }

    handleKeyDown(e) {
        // Delete selected object
        if ((e.key === 'Delete' || e.key === 'Backspace') && this.state.selectedObjectId) {
            e.preventDefault();
            const objId = this.state.selectedObjectId;
            this.state.deleteObject(objId);
            this.socketManager.sendObjectDelete(objId);
            this.canvasManager.render();
        }
        
        // Undo/Redo
        if (e.ctrlKey || e.metaKey) {
            if (e.key === 'z' && !e.shiftKey) {
                e.preventDefault();
                if (this.state.undo()) {
                    this.canvasManager.render();
                }
            } else if ((e.key === 'y') || (e.key === 'z' && e.shiftKey)) {
                e.preventDefault();
                if (this.state.redo()) {
                    this.canvasManager.render();
                }
            }
        }
        
        // Tool shortcuts
        const toolMap = {
            'v': 'select',
            'p': 'pen',
            'r': 'rectangle',
            'c': 'circle',
            's': 'sticky',
            't': 'text',
            'l': 'line'
        };
        
        if (toolMap[e.key.toLowerCase()]) {
            this.selectTool(toolMap[e.key.toLowerCase()]);
        }
    }

    createNewObject(tool, pos) {
        const baseObj = {
            color: this.state.strokeColor,
            strokeWidth: this.state.strokeWidth,
            userId: this.state.userId
        };
        
        switch (tool) {
            case 'pen':
                this.currentObject = {
                    ...baseObj,
                    type: 'path',
                    points: [{ x: pos.x, y: pos.y }]
                };
                break;
            case 'rectangle':
                this.currentObject = {
                    ...baseObj,
                    type: 'rectangle',
                    x: pos.x,
                    y: pos.y,
                    width: 0,
                    height: 0,
                    filled: false
                };
                break;
            case 'circle':
                this.currentObject = {
                    ...baseObj,
                    type: 'circle',
                    x: pos.x,
                    y: pos.y,
                    radius: 0,
                    filled: false
                };
                break;
            case 'line':
                this.currentObject = {
                    ...baseObj,
                    type: 'line',
                    x1: pos.x,
                    y1: pos.y,
                    x2: pos.x,
                    y2: pos.y
                };
                break;
            case 'sticky':
                this.promptForText((text) => {
                    const obj = {
                        ...baseObj,
                        type: 'sticky',
                        x: pos.x,
                        y: pos.y,
                        width: 200,
                        height: 200,
                        text: text,
                        color: '#ffd54f'
                    };
                    const objId = this.state.addObject(obj);
                    this.socketManager.sendObjectCreate(obj);
                    this.canvasManager.render();
                });
                this.isDrawing = false;
                break;
            case 'text':
                this.promptForText((text) => {
                    const obj = {
                        ...baseObj,
                        type: 'text',
                        x: pos.x,
                        y: pos.y,
                        text: text,
                        fontSize: 16
                    };
                    const objId = this.state.addObject(obj);
                    this.socketManager.sendObjectCreate(obj);
                    this.canvasManager.render();
                });
                this.isDrawing = false;
                break;
        }
    }

    updateDrawingObject(pos) {
        if (!this.currentObject) return;
        
        switch (this.currentObject.type) {
            case 'path':
                this.currentObject.points.push({ x: pos.x, y: pos.y });
                break;
            case 'rectangle':
                this.currentObject.width = pos.x - this.currentObject.x;
                this.currentObject.height = pos.y - this.currentObject.y;
                break;
            case 'circle':
                const dx = pos.x - this.currentObject.x;
                const dy = pos.y - this.currentObject.y;
                this.currentObject.radius = Math.sqrt(dx * dx + dy * dy);
                break;
            case 'line':
                this.currentObject.x2 = pos.x;
                this.currentObject.y2 = pos.y;
                break;
        }
        
        this.canvasManager.render();
        
        // Draw current object
        if (this.currentObject) {
            this.canvasManager.drawObject(this.currentObject);
        }
    }

    moveObject(objId, pos) {
        const obj = this.state.getObject(objId);
        if (!obj) return;
        
        const newX = pos.x - (this.dragOffset ? this.dragOffset.x : 0);
        const newY = pos.y - (this.dragOffset ? this.dragOffset.y : 0);
        
        switch (obj.type) {
            case 'rectangle':
            case 'sticky':
            case 'text':
                this.state.updateObject(objId, { x: newX, y: newY });
                break;
            case 'circle':
                this.state.updateObject(objId, { x: newX, y: newY });
                break;
            case 'path':
                if (this.startPos) {
                    const dx = pos.x - this.startPos.x;
                    const dy = pos.y - this.startPos.y;
                    const newPoints = obj.points.map(p => ({
                        x: p.x + dx,
                        y: p.y + dy
                    }));
                    this.state.updateObject(objId, { points: newPoints });
                    this.startPos = pos;
                }
                break;
            case 'line':
                if (this.startPos) {
                    const dx = pos.x - this.startPos.x;
                    const dy = pos.y - this.startPos.y;
                    this.state.updateObject(objId, {
                        x1: obj.x1 + dx,
                        y1: obj.y1 + dy,
                        x2: obj.x2 + dx,
                        y2: obj.y2 + dy
                    });
                    this.startPos = pos;
                }
                break;
        }
        
        this.canvasManager.render();
    }

    promptForText(callback) {
        const modal = document.getElementById('textInputModal');
        const input = document.getElementById('textInput');
        const submitBtn = document.getElementById('textSubmit');
        const cancelBtn = document.getElementById('textCancel');
        
        modal.classList.remove('hidden');
        input.value = '';
        input.focus();
        
        const submit = () => {
            const text = input.value.trim();
            if (text) {
                callback(text);
            }
            modal.classList.add('hidden');
            cleanup();
        };
        
        const cancel = () => {
            modal.classList.add('hidden');
            cleanup();
        };
        
        const cleanup = () => {
            submitBtn.removeEventListener('click', submit);
            cancelBtn.removeEventListener('click', cancel);
        };
        
        submitBtn.addEventListener('click', submit);
        cancelBtn.addEventListener('click', cancel);
    }

    selectTool(tool) {
        this.state.currentTool = tool;
        
        // Update UI
        document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.tool === tool);
        });
        
        // Update cursor
        if (tool === 'select') {
            this.canvas.style.cursor = 'default';
        } else {
            this.canvas.style.cursor = 'crosshair';
        }
    }
}

// ==================== SOCKET MANAGER ====================
class SocketManager {
    constructor(state, canvasManager) {
        this.state = state;
        this.canvasManager = canvasManager;
        this.socket = null;
        this.isConnected = false;
        this.cursors = new Map();
        
        this.initSocket();
    }

    initSocket() {
        // For local development without a server, use mock mode
        if (CONFIG.SOCKET_URL === 'https://your-socket-server.com') {
            console.log('Running in offline mode. Set CONFIG.SOCKET_URL to enable collaboration.');
            this.updateConnectionStatus(false);
            return;
        }
        
        this.socket = io(CONFIG.SOCKET_URL);
        
        this.socket.on('connect', () => {
            console.log('Connected to server');
            this.isConnected = true;
            this.updateConnectionStatus(true);
            
            // Send current state to server
            this.syncState();
        });
        
        this.socket.on('disconnect', () => {
            console.log('Disconnected from server');
            this.isConnected = false;
            this.updateConnectionStatus(false);
        });
        
        this.socket.on('object:created', (data) => {
            if (data.userId !== this.state.userId) {
                this.state.objects.set(data.object.id, data.object);
                this.canvasManager.render();
            }
        });
        
        this.socket.on('object:updated', (data) => {
            if (data.userId !== this.state.userId) {
                const obj = this.state.getObject(data.objectId);
                if (obj) {
                    // Conflict resolution: last write wins with timestamp check
                    if (!obj.timestamp || data.updates.timestamp > obj.timestamp) {
                        this.state.updateObject(data.objectId, data.updates);
                        this.canvasManager.render();
                    }
                }
            }
        });
        
        this.socket.on('object:deleted', (data) => {
            if (data.userId !== this.state.userId) {
                this.state.deleteObject(data.objectId);
                this.canvasManager.render();
            }
        });
        
        this.socket.on('cursor:moved', (data) => {
            if (data.userId !== this.state.userId) {
                this.updateRemoteCursor(data);
            }
        });
        
        this.socket.on('user:joined', (data) => {
            console.log('User joined:', data.userId);
            this.state.users.set(data.userId, data);
            this.updateUserCount();
        });
        
        this.socket.on('user:left', (data) => {
            console.log('User left:', data.userId);
            this.state.users.delete(data.userId);
            this.removeRemoteCursor(data.userId);
            this.updateUserCount();
        });
        
        this.socket.on('state:sync', (data) => {
            // Receive full state from server
            this.state.objects = new Map(data.objects);
            this.canvasManager.render();
        });
    }

    syncState() {
        if (!this.socket || !this.isConnected) return;
        
        this.socket.emit('state:sync', {
            userId: this.state.userId,
            objects: Array.from(this.state.objects.entries())
        });
    }

    sendObjectCreate(obj) {
        if (!this.socket || !this.isConnected) return;
        
        this.socket.emit('object:create', {
            userId: this.state.userId,
            object: obj
        });
    }

    sendObjectUpdate(obj) {
        if (!this.socket || !this.isConnected) return;
        
        this.socket.emit('object:update', {
            userId: this.state.userId,
            objectId: obj.id,
            updates: obj
        });
    }

    sendObjectDelete(objId) {
        if (!this.socket || !this.isConnected) return;
        
        this.socket.emit('object:delete', {
            userId: this.state.userId,
            objectId: objId
        });
    }

    sendCursorPosition(x, y) {
        if (!this.socket || !this.isConnected) return;
        
        // Throttle cursor updates
        if (!this.lastCursorUpdate || Date.now() - this.lastCursorUpdate > 50) {
            this.socket.emit('cursor:move', {
                userId: this.state.userId,
                x: x,
                y: y
            });
            this.lastCursorUpdate = Date.now();
        }
    }

    updateRemoteCursor(data) {
        const cursorsContainer = document.getElementById('cursors');
        let cursor = this.cursors.get(data.userId);
        
        if (!cursor) {
            cursor = document.createElement('div');
            cursor.className = 'remote-cursor';
            cursor.innerHTML = `
                <div class="cursor-pointer" style="border-left-color: ${this.getRandomColor(data.userId)}"></div>
                <div class="cursor-label">${data.userId.substring(0, 8)}</div>
            `;
            cursorsContainer.appendChild(cursor);
            this.cursors.set(data.userId, cursor);
        }
        
        cursor.style.transform = `translate(${data.x}px, ${data.y}px)`;
    }

    removeRemoteCursor(userId) {
        const cursor = this.cursors.get(userId);
        if (cursor) {
            cursor.remove();
            this.cursors.delete(userId);
        }
    }

    getRandomColor(seed) {
        const colors = ['#FF6B6B', '#4ECDC4', '#45B7D1', '#FFA07A', '#98D8C8', '#F7DC6F'];
        let hash = 0;
        for (let i = 0; i < seed.length; i++) {
            hash = seed.charCodeAt(i) + ((hash << 5) - hash);
        }
        return colors[Math.abs(hash) % colors.length];
    }

    updateConnectionStatus(connected) {
        const statusEl = document.getElementById('connectionStatus');
        const indicator = statusEl.querySelector('.status-indicator');
        const text = statusEl.querySelector('span');
        
        if (connected) {
            indicator.classList.remove('offline');
            indicator.classList.add('online');
            text.textContent = 'Connected';
        } else {
            indicator.classList.remove('online');
            indicator.classList.add('offline');
            text.textContent = 'Offline';
        }
    }

    updateUserCount() {
        const userCountEl = document.getElementById('userCountText');
        const count = this.state.users.size + 1; // +1 for current user
        userCountEl.textContent = `${count} user${count !== 1 ? 's' : ''}`;
    }
}

// Continue to Part 3 for initialization...
// ==================== APPLICATION INITIALIZATION ====================
class WhiteboardApp {
    constructor() {
        this.state = new WhiteboardState();
        this.canvas = document.getElementById('mainCanvas');
        this.canvasManager = new CanvasManager(this.canvas, this.state);
        this.socketManager = new SocketManager(this.state, this.canvasManager);
        this.interactionManager = new InteractionManager(
            this.canvas,
            this.canvasManager,
            this.state,
            this.socketManager
        );
        
        this.initUI();
        this.startRenderLoop();
    }

    initUI() {
        // Tool buttons
        document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
            btn.addEventListener('click', () => {
                this.interactionManager.selectTool(btn.dataset.tool);
            });
        });
        
        // Color picker
        const colorPicker = document.getElementById('colorPicker');
        colorPicker.addEventListener('input', (e) => {
            this.state.strokeColor = e.target.value;
        });
        
        // Stroke width
        const strokeWidth = document.getElementById('strokeWidth');
        const strokeValue = document.getElementById('strokeValue');
        strokeWidth.addEventListener('input', (e) => {
            this.state.strokeWidth = parseInt(e.target.value);
            strokeValue.textContent = e.target.value + 'px';
        });
        
        // Zoom controls
        document.getElementById('zoomIn').addEventListener('click', () => {
            this.canvasManager.zoom(1.2);
        });
        
        document.getElementById('zoomOut').addEventListener('click', () => {
            this.canvasManager.zoom(0.8);
        });
        
        document.getElementById('resetView').addEventListener('click', () => {
            this.canvasManager.resetView();
        });
        
        // Undo/Redo
        document.getElementById('undo').addEventListener('click', () => {
            if (this.state.undo()) {
                this.canvasManager.render();
            }
        });
        
        document.getElementById('redo').addEventListener('click', () => {
            if (this.state.redo()) {
                this.canvasManager.render();
            }
        });
        
        // Clear canvas
        document.getElementById('clear').addEventListener('click', () => {
            if (confirm('Are you sure you want to clear the canvas?')) {
                this.state.clear();
                this.canvasManager.render();
                this.socketManager.syncState();
            }
        });
        
        // Keyboard shortcuts info
        console.log('Keyboard Shortcuts:');
        console.log('V - Select tool');
        console.log('P - Pen tool');
        console.log('R - Rectangle tool');
        console.log('C - Circle tool');
        console.log('S - Sticky note tool');
        console.log('T - Text tool');
        console.log('L - Line tool');
        console.log('Delete/Backspace - Delete selected object');
        console.log('Ctrl+Z - Undo');
        console.log('Ctrl+Y - Redo');
        console.log('+ - Zoom in');
        console.log('- - Zoom out');
        console.log('0 - Reset view');
        console.log('Shift+Drag - Pan canvas');
    }

    startRenderLoop() {
        // Continuous render loop for smooth interactions
        const render = () => {
            if (this.interactionManager.isDrawing || this.interactionManager.isDragging) {
                this.canvasManager.render();
            }
            requestAnimationFrame(render);
        };
        requestAnimationFrame(render);
    }
}

// ==================== START APPLICATION ====================
let app;

document.addEventListener('DOMContentLoaded', () => {
    app = new WhiteboardApp();
    console.log('Whiteboard application started');
    console.log('User ID:', app.state.userId);
});

// ==================== ADDITIONAL UTILITIES ====================

// Performance monitoring
let lastFrameTime = performance.now();
let frameCount = 0;
let fps = 0;

function updateFPS() {
    const now = performance.now();
    frameCount++;
    
    if (now >= lastFrameTime + 1000) {
        fps = Math.round((frameCount * 1000) / (now - lastFrameTime));
        frameCount = 0;
        lastFrameTime = now;
        
        // Optional: Display FPS in console
        if (window.DEBUG_MODE) {
            console.log('FPS:', fps);
        }
    }
    
    requestAnimationFrame(updateFPS);
}

requestAnimationFrame(updateFPS);

// Memory management
function cleanupOldObjects() {
    const now = Date.now();
    const maxAge = 24 * 60 * 60 * 1000; // 24 hours
    
    if (app && app.state) {
        for (const [id, obj] of app.state.objects) {
            if (now - obj.timestamp > maxAge) {
                app.state.deleteObject(id);
            }
        }
    }
}

// Run cleanup every hour
setInterval(cleanupOldObjects, 60 * 60 * 1000);

// Export/Import functionality
function exportCanvas() {
    const data = {
        version: '1.0',
        objects: Array.from(app.state.objects.entries()),
        timestamp: Date.now()
    };
    
    const json = JSON.stringify(data, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = `whiteboard_${Date.now()}.json`;
    a.click();
    
    URL.revokeObjectURL(url);
}

function importCanvas(file) {
    const reader = new FileReader();
    
    reader.onload = (e) => {
        try {
            const data = JSON.parse(e.target.result);
            
            if (data.objects) {
                app.state.objects = new Map(data.objects);
                app.canvasManager.render();
                app.socketManager.syncState();
                console.log('Canvas imported successfully');
            }
        } catch (error) {
            console.error('Failed to import canvas:', error);
            alert('Failed to import canvas. Please check the file format.');
        }
    };
    
    reader.readAsText(file);
}

// Add export/import to window for easy access
window.exportWhiteboard = exportCanvas;
window.importWhiteboard = importCanvas;

console.log('Use exportWhiteboard() to save your canvas');
console.log('Use importWhiteboard(file) to load a canvas');