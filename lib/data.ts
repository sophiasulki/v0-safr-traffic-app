import { createClient } from '@/lib/supabase/server'
import type { StreetSegment, Hazard, HazardType, Coordinates } from './types'

export async function getStreetSegments(): Promise<StreetSegment[]> {
  const supabase = await createClient()
  
  const { data, error } = await supabase
    .from('street_segments')
    .select('id, name, base_safety_score, speed_limit, has_bike_lane, has_sidewalk, lighting_quality')
  
  if (error) {
    console.error('Error fetching street segments:', error)
    return []
  }

  // For the demo, we'll create approximate geometries based on segment names
  // In production, you'd fetch the actual PostGIS geometry and convert it
  return (data || []).map(segment => ({
    ...segment,
    geometry: getApproximateGeometry(segment.name),
  }))
}

export async function getActiveHazards(): Promise<Hazard[]> {
  const supabase = await createClient()
  
  const { data, error } = await supabase
    .from('hazards')
    .select('*')
    .eq('is_active', true)
  
  if (error) {
    console.error('Error fetching hazards:', error)
    return []
  }

  return (data || []).map(hazard => ({
    ...hazard,
    location: parsePostGISPoint(hazard.location),
  }))
}

export async function getHazardTypes(): Promise<HazardType[]> {
  const supabase = await createClient()
  
  const { data, error } = await supabase
    .from('hazard_types')
    .select('*')
  
  if (error) {
    console.error('Error fetching hazard types:', error)
    return []
  }

  return data || []
}

// Parse PostGIS point format
function parsePostGISPoint(point: string | { coordinates: number[] }): Coordinates {
  if (typeof point === 'object' && point.coordinates) {
    return { lng: point.coordinates[0], lat: point.coordinates[1] }
  }
  
  // Parse "POINT(lng lat)" format
  const match = String(point).match(/POINT\(([-\d.]+)\s+([-\d.]+)\)/)
  if (match) {
    return { lng: parseFloat(match[1]), lat: parseFloat(match[2]) }
  }
  
  return { lng: -122.4194, lat: 37.7749 } // Default to SF center
}

// Street network with realistic road connections
// Each segment has start/end points that connect to other segments
interface SegmentNetwork {
  coordinates: [number, number][]
  connects_to: string[] // Names of connected segments
}

const STREET_NETWORK: Record<string, SegmentNetwork> = {
  // Market Street runs diagonally NE-SW
  'Market Street - Financial': {
    coordinates: [[-122.3950, 37.7905], [-122.4050, 37.7865], [-122.4150, 37.7815]],
    connects_to: ['Market Street - Civic Center', 'Mission Street - SOMA']
  },
  'Market Street - Civic Center': {
    coordinates: [[-122.4150, 37.7815], [-122.4200, 37.7785], [-122.4250, 37.7755]],
    connects_to: ['Market Street - Financial', 'Van Ness Avenue', '16th Street']
  },
  // Mission Street runs parallel to Market
  'Mission Street - SOMA': {
    coordinates: [[-122.4000, 37.7820], [-122.4080, 37.7790], [-122.4150, 37.7760]],
    connects_to: ['Market Street - Financial', 'Howard Street', 'Mission Street - Mission']
  },
  'Mission Street - Mission': {
    coordinates: [[-122.4150, 37.7760], [-122.4200, 37.7640], [-122.4185, 37.7610]],
    connects_to: ['Mission Street - SOMA', '16th Street', 'Valencia Street']
  },
  // Valencia runs N-S in Mission
  'Valencia Street': {
    coordinates: [[-122.4215, 37.7560], [-122.4210, 37.7610], [-122.4200, 37.7660]],
    connects_to: ['16th Street', 'Mission Street - Mission', 'Guerrero Street']
  },
  // Cross streets
  'Folsom Street': {
    coordinates: [[-122.3980, 37.7850], [-122.4050, 37.7820], [-122.4120, 37.7790]],
    connects_to: ['Howard Street', 'Bryant Street']
  },
  'Howard Street': {
    coordinates: [[-122.4000, 37.7880], [-122.4080, 37.7845], [-122.4150, 37.7810]],
    connects_to: ['Mission Street - SOMA', 'Folsom Street', 'Van Ness Avenue']
  },
  '16th Street': {
    coordinates: [[-122.4310, 37.7650], [-122.4200, 37.7655], [-122.4100, 37.7660]],
    connects_to: ['Valencia Street', 'Guerrero Street', 'Market Street - Civic Center', 'Mission Street - Mission']
  },
  'Guerrero Street': {
    coordinates: [[-122.4240, 37.7580], [-122.4235, 37.7650], [-122.4230, 37.7720]],
    connects_to: ['16th Street', 'Valencia Street', 'Dolores Street']
  },
  'Van Ness Avenue': {
    coordinates: [[-122.4195, 37.7900], [-122.4198, 37.7820], [-122.4200, 37.7740]],
    connects_to: ['Market Street - Civic Center', 'Howard Street']
  },
  'Dolores Street': {
    coordinates: [[-122.4265, 37.7540], [-122.4260, 37.7620], [-122.4255, 37.7700]],
    connects_to: ['Guerrero Street', '16th Street']
  },
  'Bryant Street': {
    coordinates: [[-122.3920, 37.7870], [-122.4000, 37.7840], [-122.4080, 37.7810]],
    connects_to: ['Folsom Street', 'Howard Street']
  },
}

// Get the network info for a segment
export function getSegmentNetwork(segmentName: string): SegmentNetwork | null {
  return STREET_NETWORK[segmentName] || null
}

// Get all connected segment names
export function getConnectedSegments(segmentName: string): string[] {
  return STREET_NETWORK[segmentName]?.connects_to || []
}

// Approximate geometries for demo segments
function getApproximateGeometry(segmentName: string): GeoJSON.LineString {
  const network = STREET_NETWORK[segmentName]
  return {
    type: 'LineString',
    coordinates: network?.coordinates || [[-122.4194, 37.7749], [-122.4100, 37.7720]],
  }
}
