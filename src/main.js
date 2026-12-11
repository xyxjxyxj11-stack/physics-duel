import { setupPlatform } from './ui/platform.js';
import { createApp } from './ui/app.js';

const P = setupPlatform();
const app = createApp(P);
if (!P.isWx && typeof window !== 'undefined') window.__app = app; // dev inspection
