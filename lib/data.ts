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

// Street network with realistic connections following actual SF street grid
// Each segment has coordinates and connects to adjacent segments at intersections
export interface StreetNetworkSegment {
  coordinates: [number, number][]
  connects_to: string[]
  length_meters: number // Approximate segment length
}

export const STREET_NETWORK: Record<string, StreetNetworkSegment> = {
  // Market Street runs NE-SW through downtown
  'Market Street - Financial': {
    coordinates: [[-122.3960, 37.7920], [-122.4020, 37.7880], [-122.4100, 37.7830]],
    connects_to: ['Market Street - Civic Center', 'Mission Street - SOMA', 'Howard Street'],
    length_meters: 850
  },
  'Market Street - Civic Center': {
    coordinates: [[-122.4100, 37.7830], [-122.4150, 37.7800], [-122.4200, 37.7770]],
    connects_to: ['Market Street - Financial', 'Van Ness Avenue', 'Mission Street - SOMA'],
    length_meters: 650
  },
  // Mission Street runs parallel to Market, connecting SOMA to Mission District
  'Mission Street - SOMA': {
    coordinates: [[-122.4020, 37.7850], [-122.4080, 37.7810], [-122.4140, 37.7770]],
    connects_to: ['Market Street - Financial', 'Howard Street', 'Mission Street - Mission', 'Folsom Street'],
    length_meters: 720
  },
  'Mission Street - Mission': {
    coordinates: [[-122.4140, 37.7770], [-122.4180, 37.7720], [-122.4200, 37.7680]],
    connects_to: ['Mission Street - SOMA', '16th Street', 'Valencia Street'],
    length_meters: 680
  },
  // Valencia Street runs N-S in Mission District
  'Valencia Street': {
    coordinates: [[-122.4215, 37.7600], [-122.4210, 37.7650], [-122.4205, 37.7700]],
    connects_to: ['16th Street', 'Mission Street - Mission', 'Guerrero Street', 'Dolores Street'],
    length_meters: 550
  },
  // Cross streets connecting the main corridors
  'Folsom Street': {
    coordinates: [[-122.3980, 37.7880], [-122.4040, 37.7850], [-122.4100, 37.7820]],
    connects_to: ['Mission Street - SOMA', 'Howard Street', 'Bryant Street'],
    length_meters: 600
  },
  'Howard Street': {
    coordinates: [[-122.3990, 37.7900], [-122.4060, 37.7860], [-122.4130, 37.7820]],
    connects_to: ['Market Street - Financial', 'Mission Street - SOMA', 'Folsom Street', 'Van Ness Avenue'],
    length_meters: 680
  },
  '16th Street': {
    coordinates: [[-122.4300, 37.7650], [-122.4200, 37.7655], [-122.4100, 37.7660]],
    connects_to: ['Valencia Street', 'Guerrero Street', 'Mission Street - Mission', 'Dolores Street'],
    length_meters: 950
  },
  'Guerrero Street': {
    coordinates: [[-122.4240, 37.7580], [-122.4235, 37.7640], [-122.4230, 37.7700]],
    connects_to: ['16th Street', 'Valencia Street', 'Dolores Street'],
    length_meters: 520
  },
  'Van Ness Avenue': {
    coordinates: [[-122.4195, 37.7900], [-122.4198, 37.7830], [-122.4200, 37.7760]],
    connects_to: ['Market Street - Civic Center', 'Howard Street'],
    length_meters: 780
  },
  'Dolores Street': {
    coordinates: [[-122.4265, 37.7560], [-122.4260, 37.7620], [-122.4255, 37.7680]],
    connects_to: ['Guerrero Street', '16th Street', 'Valencia Street'],
    length_meters: 540
  },
  'Bryant Street': {
    coordinates: [[-122.3930, 37.7890], [-122.4000, 37.7860], [-122.4070, 37.7830]],
    connects_to: ['Folsom Street', 'Howard Street'],
    length_meters: 620
  },
}

// Get connections for a segment
export function getSegmentConnections(segmentName: string): string[] {
  return STREET_NETWORK[segmentName]?.connects_to || []
}

// Get segment length in meters
export function getSegmentLength(segmentName: string): number {
  return STREET_NETWORK[segmentName]?.length_meters || 500
}

// Approximate geometries for demo segments
function getApproximateGeometry(segmentName: string): GeoJSON.LineString {
  const network = STREET_NETWORK[segmentName]
  if (network) {
    return {
      type: 'LineString',
      coordinates: network.coordinates,
    }
  }
  return {
    type: 'LineString',
    coordinates: [[-122.4194, 37.7749], [-122.4100, 37.7720]],
  }
}
