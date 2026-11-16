import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import axios from 'axios';
import { authApi, type Credentials, type HelpdeskUser, type ProfileUpdate, type Registration } from './auth-api';

interface AuthState {
  user: HelpdeskUser | null;
  status: 'checking' | 'idle' | 'loading';
  error: string | null;
}

const initialState: AuthState = { user: null, status: 'checking', error: null };
const errorMessage = (error: unknown) => {
  if (axios.isAxiosError<{ message?: string | string[] }>(error)) {
    const message = error.response?.data?.message;
    return Array.isArray(message) ? message[0] : message ?? 'Unable to reach the helpdesk service.';
  }
  return 'Something went wrong. Please try again.';
};

export const restoreSession = createAsyncThunk('auth/restore', async () => authApi.currentUser());
export const signIn = createAsyncThunk('auth/signIn', async (input: Credentials, { rejectWithValue }) => {
  try {
    return await authApi.login(input);
  } catch (error) {
    return rejectWithValue(errorMessage(error));
  }
});
export const signUp = createAsyncThunk('auth/signUp', async (input: Registration, { rejectWithValue }) => {
  try {
    return await authApi.register(input);
  } catch (error) {
    return rejectWithValue(errorMessage(error));
  }
});
export const updateProfile = createAsyncThunk('auth/updateProfile', async (input: ProfileUpdate, { rejectWithValue }) => {
  try {
    return await authApi.updateProfile(input);
  } catch (error) {
    return rejectWithValue(errorMessage(error));
  }
});
export const signOut = createAsyncThunk('auth/signOut', async () => authApi.logout());

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {},
  extraReducers(builder) {
    builder
      .addCase(restoreSession.pending, (state) => { state.status = 'checking'; })
      .addCase(restoreSession.fulfilled, (state, action) => { state.user = action.payload; state.status = 'idle'; })
      .addCase(restoreSession.rejected, (state) => { state.user = null; state.status = 'idle'; })
      .addCase(signIn.pending, (state) => { state.status = 'loading'; state.error = null; })
      .addCase(signIn.fulfilled, (state, action) => { state.user = action.payload.user; state.status = 'idle'; })
      .addCase(signIn.rejected, (state, action) => { state.status = 'idle'; state.error = String(action.payload ?? action.error.message); })
      .addCase(signUp.pending, (state) => { state.status = 'loading'; state.error = null; })
      .addCase(signUp.fulfilled, (state, action) => { state.user = action.payload.user; state.status = 'idle'; })
      .addCase(signUp.rejected, (state, action) => { state.status = 'idle'; state.error = String(action.payload ?? action.error.message); })
      .addCase(updateProfile.pending, (state) => { state.status = 'loading'; state.error = null; })
      .addCase(updateProfile.fulfilled, (state, action) => { state.user = action.payload; state.status = 'idle'; })
      .addCase(updateProfile.rejected, (state, action) => { state.status = 'idle'; state.error = String(action.payload ?? action.error.message); })
      .addCase(signOut.fulfilled, (state) => { state.user = null; state.status = 'idle'; });
  },
});

export default authSlice.reducer;
