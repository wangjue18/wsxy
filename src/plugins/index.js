import { Registry } from '../core/registry.js';
import live from './live.js';
import stronghold from './stronghold.js';
import dps from './dps.js';
export const registry=new Registry().register(live).register(stronghold).register(dps);
