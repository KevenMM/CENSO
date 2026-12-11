import { SchoolInfo } from '../types';
import { getInitialCensoSchools } from './censoSchools';

// Returns initial schools list (empty by default for multi-municipality use)
export function getSampleSchools(): SchoolInfo[] {
  return getInitialCensoSchools();
}
