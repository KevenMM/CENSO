import { SchoolInfo } from '../types';
import { getInitialCensoSchools } from './censoSchools';

// Returns the 32 Censo Porto de Pedras schools as default data
export function getSampleSchools(): SchoolInfo[] {
  return getInitialCensoSchools();
}


