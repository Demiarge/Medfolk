import { create } from 'zustand';

export type SnackbarMessage = {
  id: number;
  message: string;
  action?: { label: string; onPress: () => void };
};

type UiState = {
  snackbar: SnackbarMessage | null;
  showSnackbar: (message: string, action?: SnackbarMessage['action']) => void;
  hideSnackbar: () => void;
};

let nextId = 1;

export const useUiStore = create<UiState>((set) => ({
  snackbar: null,
  showSnackbar: (message, action) => set({ snackbar: { id: nextId++, message, action } }),
  hideSnackbar: () => set({ snackbar: null }),
}));

export const showSnackbar = (message: string, action?: SnackbarMessage['action']) =>
  useUiStore.getState().showSnackbar(message, action);
