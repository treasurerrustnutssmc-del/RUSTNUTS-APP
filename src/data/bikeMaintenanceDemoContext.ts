import { createContext } from 'react';
import type { MaintenanceDemoStore } from './bikeMaintenanceDemo';
export const BikeMaintenanceDemoContext=createContext<MaintenanceDemoStore|null>(null);
