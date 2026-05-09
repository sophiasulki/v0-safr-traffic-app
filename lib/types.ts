// SAFR Core Types

export type TravelMode = 'driving' | 'walking' | 'biking'
export type RouteType = 'safest' | 'balanced' | 'fastest'
export type Severity = 'critical' | 'high' | 'moderate' | 'low'
export type LightingQuality = 'good' | 'moderate' | 'poor'

export interface Coordinates {
  lng: number
  lat: number
}

export interface StreetSegment {
  id: string
  name: string
  geometry: GeoJSON.LineString
  base_safety_score: number
  speed_limit: number
  has_bike_lane: boolean
  has_sidewalk: boolean
  lighting_quality: LightingQuality
}

export interface Hazard {
  id: string
  segment_id: string
  hazard_type: string
  severity: Severity
  penalty: number
  location: Coordinates
  description: string
  is_active: boolean
  reported_at: string
}

export interface HazardType {
  id: string
  name: string
  category: 'high_risk' | 'low_risk'
  default_penalty: number
  icon: string
  description: string
}

export interface Route {
  id: string
  segments: RouteSegment[]
  total_safety_score: number
  distance_meters: number
  duration_seconds: number
  hazards: Hazard[]
  geometry: GeoJSON.LineString
}

export interface RouteSegment {
  segment: StreetSegment
  hazards: Hazard[]
  adjusted_score: number
}

export interface RouteRequest {
  origin: Coordinates
  destination: Coordinates
  travel_mode: TravelMode
  route_type: RouteType
}

export interface SafetyAnalysis {
  overall_score: number
  risk_level: 'low' | 'moderate' | 'high'
  summary: string
  hazard_breakdown: {
    type: string
    count: number
    total_penalty: number
  }[]
  recommendations: string[]
}

// Demo locations in San Francisco
export const SF_LOCATIONS: Record<string, Coordinates> = {
  'Ferry Building': { lng: -122.3936, lat: 37.7955 },
  'Union Square': { lng: -122.4089, lat: 37.7880 },
  'Civic Center': { lng: -122.4194, lat: 37.7793 },
  'Mission Dolores': { lng: -122.4269, lat: 37.7599 },
  'Castro': { lng: -122.4350, lat: 37.7609 },
  'SOMA': { lng: -122.4000, lat: 37.7785 },
  'Financial District': { lng: -122.4000, lat: 37.7900 },
  'Embarcadero': { lng: -122.3890, lat: 37.7913 },
}

// Safety score thresholds
export const SAFETY_THRESHOLDS = {
  safe: 75, // 75-100
  caution: 50, // 50-74
  danger: 0, // 0-49
}

export function getSafetyLevel(score: number): 'safe' | 'caution' | 'danger' {
  if (score >= SAFETY_THRESHOLDS.safe) return 'safe'
  if (score >= SAFETY_THRESHOLDS.caution) return 'caution'
  return 'danger'
}

export function getSafetyColor(score: number): string {
  const level = getSafetyLevel(score)
  switch (level) {
    case 'safe':
      return 'var(--safety-safe)'
    case 'caution':
      return 'var(--safety-caution)'
    case 'danger':
      return 'var(--safety-danger)'
  }
}
