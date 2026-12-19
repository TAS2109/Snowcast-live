import { CONFIG } from '../config/app.js';
import { demoProvider } from './demo.js';
import { apiProvider } from './api.js';
export function createProvider(name) {
  const n = name || new URLSearchParams(location.search).get('source') || CONFIG.dataSource;
  return n === 'api' ? apiProvider : demoProvider;
}
