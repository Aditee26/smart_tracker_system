const logger = require('../utils/logger');
const constants = require('../utils/constants');
const User = require('../models/User');
const Bus = require('../models/Bus');

class SocketService {
  constructor(io) {
    this.io = io;
    this.connectedUsers = new Map(); // socketId -> userId
    this.userSockets = new Map(); // userId -> [socketId]
    this.busRooms = new Map(); // busId -> [socketId]
    
    this.setupSocketEvents();
  }

  setupSocketEvents() {
    this.io.on('connection', (socket) => {
      logger.info(`Socket connected: ${socket.id}`);
      
      // Authenticate user
      socket.on('authenticate', async (data) => {
        await this.handleAuthentication(socket, data);
      });
      
      // Join bus room
      socket.on('join_bus_room', (busId) => {
        this.joinBusRoom(socket, busId);
      });
      
      // Leave bus room
      socket.on('leave_bus_room', (busId) => {
        this.leaveBusRoom(socket, busId);
      });
      
      // Join campus room
      socket.on('join_campus_room', () => {
        socket.join('campus');
        logger.debug(`Socket ${socket.id} joined campus room`);
      });
      
      // Join admin room
      socket.on('join_admin_room', () => {
        socket.join('admin');
        logger.debug(`Socket ${socket.id} joined admin room`);
      });
      
      // Handle driver location updates
      socket.on('driver_location_update', (data) => {
        this.handleDriverLocationUpdate(socket, data);
      });
      
      // Handle trip events
      socket.on('trip_started', (data) => {
        this.handleTripStarted(socket, data);
      });
      
      socket.on('trip_ended', (data) => {
        this.handleTripEnded(socket, data);
      });
      
      // Handle disconnection
      socket.on('disconnect', () => {
        this.handleDisconnect(socket);
      });
      
      // Error handling
      socket.on('error', (error) => {
        logger.error(`Socket error for ${socket.id}:`, error);
      });
    });
  }

  async handleAuthentication(socket, data) {
    try {
      const { token, userId } = data;
      
      if (!token || !userId) {
        socket.emit('authentication_error', { message: 'Token and userId are required' });
        return;
      }
      
      // Verify token (in production, use JWT verification)
      // For now, we'll trust the userId from the client
      // In production: const decoded = jwt.verify(token, process.env.JWT_SECRET);
      
      const user = await User.findById(userId);
      if (!user) {
        socket.emit('authentication_error', { message: 'User not found' });
        return;
      }
      
      // Store user-socket mapping
      this.connectedUsers.set(socket.id, userId);
      
      if (!this.userSockets.has(userId)) {
        this.userSockets.set(userId, []);
      }
      this.userSockets.get(userId).push(socket.id);
      
      // Join user-specific room
      socket.join(`user_${userId}`);
      
      // Join role-specific room
      if (user.role === 'admin') {
        socket.join('admin');
      }
      
      socket.emit('authenticated', {
        success: true,
        userId,
        role: user.role,
        message: 'Authentication successful'
      });
      
      logger.info(`User authenticated via socket: ${user.email} (${user.role})`, {
        userId,
        socketId: socket.id
      });
      
    } catch (error) {
      logger.error('Socket authentication error:', error);
      socket.emit('authentication_error', { message: 'Authentication failed' });
    }
  }

  joinBusRoom(socket, busId) {
    socket.join(`bus_${busId}`);
    
    if (!this.busRooms.has(busId)) {
      this.busRooms.set(busId, []);
    }
    this.busRooms.get(busId).push(socket.id);
    
    logger.debug(`Socket ${socket.id} joined bus room: ${busId}`);
    
    socket.emit('joined_bus_room', {
      busId,
      message: 'Successfully joined bus room'
    });
  }

  leaveBusRoom(socket, busId) {
    socket.leave(`bus_${busId}`);
    
    if (this.busRooms.has(busId)) {
      const sockets = this.busRooms.get(busId).filter(id => id !== socket.id);
      this.busRooms.set(busId, sockets);
      
      if (sockets.length === 0) {
        this.busRooms.delete(busId);
      }
    }
    
    logger.debug(`Socket ${socket.id} left bus room: ${busId}`);
  }

  async handleDriverLocationUpdate(socket, data) {
    try {
      const userId = this.connectedUsers.get(socket.id);
      if (!userId) {
        socket.emit('error', { message: 'Not authenticated' });
        return;
      }
      
      const user = await User.findById(userId);
      if (!user || user.role !== 'driver') {
        socket.emit('error', { message: 'Only drivers can update location' });
        return;
      }
      
      // Find bus assigned to this driver
      const bus = await Bus.findOne({ driver: userId });
      if (!bus) {
        socket.emit('error', { message: 'No bus assigned to driver' });
        return;
      }
      
      const { latitude, longitude, speed, heading, accuracy } = data;
      
      // Update bus location (this would trigger the controller)
      // In a real app, you'd call the controller function here
      // For now, we'll just broadcast the location
      
      const locationData = {
        busId: bus._id,
        busNumber: bus.busNumber,
        location: { lat: latitude, lng: longitude },
        speed: speed || 0,
        heading: heading || 0,
        timestamp: new Date()
      };
      
      // Broadcast to all clients in the bus room
      this.io.to(`bus_${bus._id}`).emit('location_update', locationData);
      
      // Broadcast to admin room
      this.io.to('admin').emit('driver_location_update', locationData);
      
      logger.debug(`Driver location update: ${bus.busNumber}`, {
        busId: bus._id,
        location: [latitude, longitude]
      });
      
    } catch (error) {
      logger.error('Error handling driver location update:', error);
      socket.emit('error', { message: 'Failed to update location' });
    }
  }

  async handleTripStarted(socket, data) {
    try {
      const userId = this.connectedUsers.get(socket.id);
      if (!userId) {
        socket.emit('error', { message: 'Not authenticated' });
        return;
      }
      
      const user = await User.findById(userId);
      if (!user || user.role !== 'driver') {
        socket.emit('error', { message: 'Only drivers can start trips' });
        return;
      }
      
      const bus = await Bus.findOne({ driver: userId });
      if (!bus) {
        socket.emit('error', { message: 'No bus assigned to driver' });
        return;
      }
      
      const { tripType, routeId } = data;
      
      // Update bus trip status
      bus.tripStatus = tripType === 'morning' ? 'morning_trip' : 'evening_trip';
      bus.route = routeId;
      await bus.save();
      
      // Broadcast trip started event
      const tripData = {
        busId: bus._id,
        busNumber: bus.busNumber,
        tripType,
        routeId,
        startTime: new Date(),
        driver: {
          id: user._id,
          name: user.name
        }
      };
      
      this.emitToAll('trip_started', tripData);
      this.io.to(`bus_${bus._id}`).emit('bus_trip_started', tripData);
      
      logger.info(`Trip started: ${bus.busNumber} (${tripType})`, {
        busId: bus._id,
        driverId: user._id,
        tripType
      });
      
    } catch (error) {
      logger.error('Error handling trip started:', error);
      socket.emit('error', { message: 'Failed to start trip' });
    }
  }

  async handleTripEnded(socket, data) {
    try {
      const userId = this.connectedUsers.get(socket.id);
      if (!userId) {
        socket.emit('error', { message: 'Not authenticated' });
        return;
      }
      
      const user = await User.findById(userId);
      if (!user || user.role !== 'driver') {
        socket.emit('error', { message: 'Only drivers can end trips' });
        return;
      }
      
      const bus = await Bus.findOne({ driver: userId });
      if (!bus) {
        socket.emit('error', { message: 'No bus assigned to driver' });
        return;
      }
      
      // Update bus trip status
      bus.tripStatus = 'idle';
      await bus.save();
      
      // Broadcast trip ended event
      const tripData = {
        busId: bus._id,
        busNumber: bus.busNumber,
        endTime: new Date(),
        driver: {
          id: user._id,
          name: user.name
        }
      };
      
      this.emitToAll('trip_ended', tripData);
      this.io.to(`bus_${bus._id}`).emit('bus_trip_ended', tripData);
      
      logger.info(`Trip ended: ${bus.busNumber}`, {
        busId: bus._id,
        driverId: user._id
      });
      
    } catch (error) {
      logger.error('Error handling trip ended:', error);
      socket.emit('error', { message: 'Failed to end trip' });
    }
  }

  handleDisconnect(socket) {
    const userId = this.connectedUsers.get(socket.id);
    
    if (userId) {
      // Remove from userSockets
      if (this.userSockets.has(userId)) {
        const sockets = this.userSockets.get(userId).filter(id => id !== socket.id);
        if (sockets.length > 0) {
          this.userSockets.set(userId, sockets);
        } else {
          this.userSockets.delete(userId);
        }
      }
      
      // Remove from bus rooms
      for (const [busId, socketIds] of this.busRooms.entries()) {
        const updatedSockets = socketIds.filter(id => id !== socket.id);
        if (updatedSockets.length > 0) {
          this.busRooms.set(busId, updatedSockets);
        } else {
          this.busRooms.delete(busId);
        }
      }
      
      this.connectedUsers.delete(socket.id);
      
      logger.info(`Socket disconnected: ${socket.id} (User: ${userId})`);
    } else {
      logger.info(`Socket disconnected: ${socket.id}`);
    }
  }

  // Utility methods for emitting events
  
  emitToAll(event, data) {
    this.io.emit(event, data);
  }

  emitToUser(userId, event, data) {
    this.io.to(`user_${userId}`).emit(event, data);
  }

  emitToBusRoom(busId, event, data) {
    this.io.to(`bus_${busId}`).emit(event, data);
  }

  emitToAdmins(event, data) {
    this.io.to('admin').emit(event, data);
  }

  emitToCampus(event, data) {
    this.io.to('campus').emit(event, data);
  }

  getConnectedUsersCount() {
    return this.connectedUsers.size;
  }

  getUserSockets(userId) {
    return this.userSockets.get(userId) || [];
  }

  getBusRoomSockets(busId) {
    return this.busRooms.get(busId) || [];
  }
}

module.exports = SocketService;