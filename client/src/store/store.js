import { configureStore } from '@reduxjs/toolkit';
import authReducer from './slices/authSlice';
import busReducer from './slices/busSlice';
import mapReducer from './slices/mapSlice';

export const store = configureStore({
  reducer: {
    auth: authReducer,
    bus: busReducer,
    map: mapReducer,
  },
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware({
      serializableCheck: {
        // Ignore these action types
        ignoredActions: ['bus/updateBusLocation', 'bus/addNotification'],
        // Ignore these field paths in all actions
        ignoredActionPaths: ['payload.timestamp', 'payload.bus'],
        // Ignore these paths in the state
        ignoredPaths: ['bus.buses', 'bus.notifications'],
      },
    }),
});

export default store;