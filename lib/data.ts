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

// Approximate geometries for demo segments
function getApproximateGeometry(segmentName: string): GeoJSON.LineString {
  const geometries: Record<string, [number, number][]> = {
    'Market Street - Financial': [[-122.4194, 37.7749], [-122.4150, 37.7735]],
    'Market Street - Civic Center': [[-122.4150, 37.7735], [-122.4100, 37.7720]],
    'Mission Street - SOMA': [[-122.4100, 37.7720], [-122.4050, 37.7695]],
    'Mission Street - Mission': [[-122.4050, 37.7695], [-122.4000, 37.7670]],
    'Valencia Street': [[-122.4210, 37.7590], [-122.4185, 37.7650]],
    'Folsom Street': [[-122.4050, 37.7750], [-122.4000, 37.7720]],
    'Howard Street': [[-122.4100, 37.7770], [-122.4020, 37.7740]],
    '16th Street': [[-122.4250, 37.7650], [-122.4100, 37.7645]],
    'Guerrero Street': [[-122.4240, 37.7620], [-122.4230, 37.7700]],
    'Van Ness Avenue': [[-122.4200, 37.7850], [-122.4195, 37.7750]],
    'Dolores Street': [[-122.4260, 37.7580], [-122.4255, 37.7680]],
    'Bryant Street': [[-122.4080, 37.7780], [-122.3980, 37.7750]],
  }

  return {
    type: 'LineString',
    coordinates: geometries[segmentName] || [[-122.4194, 37.7749], [-122.4100, 37.7720]],
  }
}
