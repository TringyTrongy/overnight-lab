// colours shared by both ways of drawing
export const WALL = '#a992f0', NIGHT = '#34315c', FELT_COLOR = '#4b2a8c';
const KEYS = ['#f2383a', '#d9446f', '#ff7a1a', '#e0912a', '#ffc917', '#3cb44a', '#1f9c7a', '#12a5a0', '#2f7de0', '#2456d6', '#4a43c9', '#c22fb5'];
export const color = (note) => (note === null ? FELT_COLOR : KEYS[((note % 12) + 12) % 12]);
export const STROBE = 1 / 36; // a dot this often along the ball's path
