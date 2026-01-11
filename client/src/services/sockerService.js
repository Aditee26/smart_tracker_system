import io from 'socket.io-client';
import { store } from '../store/store';
import { 
  updateBusLocation, 
  updateBusStatus, 
  addNotification,
  updateETA,
  setSocketConnected 
} from '../store/slices/busSlice';
import { toast } from 'react-toastify';

class SocketService {
  constructor(store) {
    this.store = store;
    this.socket = null;
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 5;
    this.reconnectDelay = 1000;
  }

  connect() {
    const token = localStorage.getItem('token');
    const user = JSON.parse(localStorage.getItem('user') || '{}');
    
    if (!token || !user.id) {
      console.log('No token or user found, skipping socket connection');
      return;
    }

    // Disconnect existing socket
    if (this.socket) {
      this.socket.disconnect();
    }

    // Connect to server
    this.socket = io(process.env.REACT_APP_API_URL || 'http://localhost:5000', {
      auth: {
        token,
        userId: user.id
      },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: this.maxReconnectAttempts,
      reconnectionDelay: this.reconnectDelay,
      reconnectionDelayMax: 5000,
      timeout: 20000,
    });

    this.setupEventListeners();
  }

  setupEventListeners() {
    if (!this.socket) return;

    this.socket.on('connect', () => {
      console.log('Socket connected:', this.socket.id);
      this.store.dispatch(setSocketConnected(true));
      this.reconnectAttempts = 0;
      
      // Join necessary rooms
      this.socket.emit('join_campus_room');
      
      // If user is admin, join admin room
      const user = JSON.parse(localStorage.getItem('user') || '{}');
      if (user.role === 'admin') {
        this.socket.emit('join_admin_room');
      }
    });

    this.socket.on('authenticated', (data) => {
      console.log('Socket authenticated:', data);
      
      // Join bus rooms for user's enrolled route
      const user = JSON.parse(localStorage.getItem('user') || '{}');
      if (user.enrolledRoute) {
        // In a real app, you'd fetch buses for this route and join their rooms
      }
    });

    this.socket.on('authentication_error', (error) => {
      console.error('Socket authentication error:', error);
      toast.error('Authentication failed. Please login again.');
      this.disconnect();
    });

    this.socket.on('location_update', (data) => {
      console.log('Location update received:', data);
      this.store.dispatch(updateBusLocation(data));
      
      // Show notification for user's bus
      const user = JSON.parse(localStorage.getItem('user') || '{}');
      if (user.enrolledRoute && data.busId === user.enrolledRoute.busId) {
        toast.info(`Bus ${data.busNumber} location updated`);
      }
    });

    this.socket.on('bus_status_update', (data) => {
      console.log('Bus status update:', data);
      this.store.dispatch(updateBusStatus(data));
    });

    this.socket.on('eta_update', (data) => {
      console.log('ETA update:', data);
      this.store.dispatch(updateETA(data));
    });

    this.socket.on('notification', (data) => {
      console.log('Notification received:', data);
      this.store.dispatch(addNotification(data));
      
      // Show toast notification
      toast.info(data.message, {
        position: 'top-right',
        autoClose: 5000,
        hideProgressBar: false,
        closeOnClick: true,
        pauseOnHover: true,
        draggable: true,
      });
    });

    this.socket.on('stop_arrival', (data) => {
      console.log('Stop arrival:', data);
      
      const user = JSON.parse(localStorage.getItem('user') || '{}');
      if (user.morningStop === data.stopId || user.eveningStop === data.stopId) {
        toast.info(`Bus arrived at ${data.stopName}`);
      }
    });

    this.socket.on('stop_departure', (data) => {
      console.log('Stop departure:', data);
      
      const user = JSON.parse(localStorage.getItem('user') || '{}');
      if (user.morningStop === data.stopId || user.eveningStop === data.stopId) {
        toast.warning(`Bus departed from ${data.stopName}`);
      }
    });

    this.socket.on('campus_status_changed', (data) => {
      console.log('Campus status changed:', data);
      
      const user = JSON.parse(localStorage.getItem('user') || '{}');
      if (user.enrolledRoute && data.busId === user.enrolledRoute.busId) {
        const message = data.isInsideCampus 
          ? `Bus ${data.busNumber} has entered campus` 
          : `Bus ${data.busNumber} has left campus`;
        
        toast.info(message);
      }
    });

    this.socket.on('trip_started', (data) => {
      console.log('Trip started:', data);
      toast.info(`Bus ${data.busNumber} started ${data.tripType} trip`);
    });

    this.socket.on('trip_ended', (data) => {
      console.log('Trip ended:', data);
      toast.info(`Bus ${data.busNumber} ended trip`);
    });

    this.socket.on('error', (error) => {
      console.error('Socket error:', error);
      toast.error(error.message || 'Socket connection error');
    });

    this.socket.on('disconnect', (reason) => {
      console.log('Socket disconnected:', reason);
      this.store.dispatch(setSocketConnected(false));
      
      if (reason === 'io server disconnect') {
        // Server intentionally disconnected, try to reconnect
        this.socket.connect();
      }
    });

    this.socket.on('reconnect_attempt', (attemptNumber) => {
      this.reconnectAttempts = attemptNumber;
      console.log(`Reconnection attempt ${attemptNumber}`);
    });

    this.socket.on('reconnect_failed', () => {
      console.error('Failed to reconnect socket');
      toast.error('Lost connection to server. Please refresh the page.');
    });
  }

  disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    this.store.dispatch(setSocketConnected(false));
  }

  joinBusRoom(busId) {
    if (this.socket && this.socket.connected) {
      this.socket.emit('join_bus_room', busId);
    }
  }

  leaveBusRoom(busId) {
    if (this.socket && this.socket.connected) {
      this.socket.emit('leave_bus_room', busId);
    }
  }

  emit(event, data) {
    if (this.socket && this.socket.connected) {
      this.socket.emit(event, data);
    } else {
      console.warn('Socket not connected, cannot emit:', event);
    }
  }

  isConnected() {
    return this.socket && this.socket.connected;
  }
}

export default SocketService;