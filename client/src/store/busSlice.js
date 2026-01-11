import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api from '../../services/api';

// Async thunks
export const fetchBuses = createAsyncThunk(
  'bus/fetchBuses',
  async (_, { rejectWithValue }) => {
    try {
      const response = await api.get('/buses');
      return response.data.data;
    } catch (error) {
      return rejectWithValue(error.response?.data?.error || 'Failed to fetch buses');
    }
  }
);

export const fetchBusDetails = createAsyncThunk(
  'bus/fetchBusDetails',
  async (busId, { rejectWithValue }) => {
    try {
      const response = await api.get(`/buses/${busId}`);
      return response.data.data;
    } catch (error) {
      return rejectWithValue(error.response?.data?.error || 'Failed to fetch bus details');
    }
  }
);

export const fetchCampusBuses = createAsyncThunk(
  'bus/fetchCampusBuses',
  async (_, { rejectWithValue }) => {
    try {
      const response = await api.get('/buses/campus');
      return response.data.data;
    } catch (error) {
      return rejectWithValue(error.response?.data?.error || 'Failed to fetch campus buses');
    }
  }
);

export const fetchNearbyBuses = createAsyncThunk(
  'bus/fetchNearbyBuses',
  async ({ lat, lng, maxDistance }, { rejectWithValue }) => {
    try {
      const response = await api.get('/buses/nearby', {
        params: { lat, lng, maxDistance }
      });
      return response.data.data;
    } catch (error) {
      return rejectWithValue(error.response?.data?.error || 'Failed to fetch nearby buses');
    }
  }
);

export const calculateETA = createAsyncThunk(
  'bus/calculateETA',
  async ({ busId, stopId }, { rejectWithValue }) => {
    try {
      const response = await api.get(`/eta/${busId}/${stopId}`);
      return response.data.data;
    } catch (error) {
      return rejectWithValue(error.response?.data?.error || 'Failed to calculate ETA');
    }
  }
);

const initialState = {
  buses: [],
  campusBuses: [],
  nearbyBuses: [],
  selectedBus: null,
  busLocations: {}, // busId -> location data
  busStatuses: {}, // busId -> status data
  busETAs: {}, // busId -> {stopId: eta}
  notifications: [],
  loading: false,
  error: null,
  socketConnected: false,
};

const busSlice = createSlice({
  name: 'bus',
  initialState,
  reducers: {
    updateBusLocation: (state, action) => {
      const { busId, location, ...otherData } = action.payload;
      state.busLocations[busId] = {
        location,
        ...otherData,
        updatedAt: new Date().toISOString(),
      };
      
      // Update bus in buses array if exists
      const busIndex = state.buses.findIndex(bus => bus._id === busId);
      if (busIndex !== -1) {
        state.buses[busIndex] = {
          ...state.buses[busIndex],
          currentLocation: {
            type: 'Point',
            coordinates: [location.lng, location.lat]
          },
          speed: location.speed,
          heading: location.heading,
          lastUpdated: new Date().toISOString(),
        };
      }
    },
    
    updateBusStatus: (state, action) => {
      const { busId, status, ...otherData } = action.payload;
      state.busStatuses[busId] = {
        status,
        ...otherData,
        updatedAt: new Date().toISOString(),
      };
    },
    
    updateETA: (state, action) => {
      const { busId, stopId, eta, ...otherData } = action.payload;
      if (!state.busETAs[busId]) {
        state.busETAs[busId] = {};
      }
      state.busETAs[busId][stopId] = {
        eta,
        ...otherData,
        calculatedAt: new Date().toISOString(),
      };
    },
    
    addNotification: (state, action) => {
      state.notifications.unshift({
        ...action.payload,
        id: Date.now(),
        read: false,
        timestamp: new Date().toISOString(),
      });
      
      // Keep only last 50 notifications
      if (state.notifications.length > 50) {
        state.notifications.pop();
      }
    },
    
    markNotificationAsRead: (state, action) => {
      const notification = state.notifications.find(
        n => n.id === action.payload
      );
      if (notification) {
        notification.read = true;
      }
    },
    
    clearNotifications: (state) => {
      state.notifications = [];
    },
    
    setSocketConnected: (state, action) => {
      state.socketConnected = action.payload;
    },
    
    resetBusState: () => initialState,
  },
  
  extraReducers: (builder) => {
    builder
      // Fetch buses
      .addCase(fetchBuses.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchBuses.fulfilled, (state, action) => {
        state.loading = false;
        state.buses = action.payload;
      })
      .addCase(fetchBuses.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })
      
      // Fetch bus details
      .addCase(fetchBusDetails.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchBusDetails.fulfilled, (state, action) => {
        state.loading = false;
        state.selectedBus = action.payload.bus;
      })
      .addCase(fetchBusDetails.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })
      
      // Fetch campus buses
      .addCase(fetchCampusBuses.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchCampusBuses.fulfilled, (state, action) => {
        state.loading = false;
        state.campusBuses = action.payload;
      })
      .addCase(fetchCampusBuses.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })
      
      // Fetch nearby buses
      .addCase(fetchNearbyBuses.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchNearbyBuses.fulfilled, (state, action) => {
        state.loading = false;
        state.nearbyBuses = action.payload;
      })
      .addCase(fetchNearbyBuses.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      });
  },
});

export const {
  updateBusLocation,
  updateBusStatus,
  updateETA,
  addNotification,
  markNotificationAsRead,
  clearNotifications,
  setSocketConnected,
  resetBusState,
} = busSlice.actions;

export default busSlice.reducer;