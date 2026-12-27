import type { CreateGame } from "../types";
import { bootEngine } from "./Engine";

/** 3D keşif modunun tek giriş noktası; React kabuğu bunu dinamik `import()` ile yükler. */
export const createGame: CreateGame = (options) => bootEngine(options);
