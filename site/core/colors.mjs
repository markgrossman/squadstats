import { state } from './state.mjs';

export const PLAYER_COLORS = ['#f6806a', '#f7c948', '#7470f4', '#5fc9e8', '#f58fc2'];

// Each player keeps one colour across the whole page, by their place in players.json.
export const ci = (name) => Math.max(0, state.data.players.findIndex((p) => p.name === name)) % PLAYER_COLORS.length;
