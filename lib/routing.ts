// OSRM (Open Source Routing Machine) integration for real street routing
// Uses the public OSRM demo server - for production, host your own OSRM instance

import type { Coordinates, TravelMode, Hazard } from './types'

// OSRM profiles map to our travel modes
const OSRM_PROFILES: Record<TravelMode, string> = {
  driving: 'car',
  biking: 'bike',
  walking: 'foot',
}

// OSRM public demo server
const OSRM_BASE_URL = 'https://router.project-osrm.org'

export interface OSRMRoute {
  geometry: GeoJSON.LineString
  distance: number // meters
  duration: number // seconds
  waypoints: { location: [number, number]; name: string }[]
}

export interface OSRMResponse {
  code: string
  routes: {
    geometry: {
      type: 'LineString'
      coordinates: [number, number][]
    }
    distance: number
    duration: number
    legs: {
      distance: number
      duration: number
      steps: {
        geometry: { coordinates: [number, number][] }
        distance: number
        duration: number
        name: string
        maneuver: { location: [number, number] }
      }[]
    }[]
  }[]
  waypoints: {
    location: [number, number]
    name: string
  }[]
}

// Get route from OSRM
export async function getOSRMRoute(
  origin: Coordinates,
  destination: Coordinates,
  mode: TravelMode,
  waypoints: Coordinates[] = []
): Promise<OSRMRoute | null> {
  try {
    const profile = OSRM_PROFILES[mode]
    
    // Build coordinates string: origin;waypoint1;waypoint2;...;destination
    const allPoints = [origin, ...waypoints, destination]
    const coordsString = allPoints
      .map(p => `${p.lng},${p.lat}`)
      .join(';')

    const url = `${OSRM_BASE_URL}/route/v1/${profile}/${coordsString}?overview=full&geometries=geojson&steps=true`
    
    const response = await fetch(url)
    if (!response.ok) {
      console.error('OSRM request failed:', response.status)
      return null
    }

    const data: OSRMResponse = await response.json()
    
    if (data.code !== 'Ok' || !data.routes || data.routes.length === 0) {
      console.error('OSRM returned no routes:', data.code)
      return null
    }

    const route = data.routes[0]
    
    return {
      geometry: {
        type: 'LineString',
        coordinates: route.geometry.coordinates,
      },
      distance: route.distance,
      duration: route.duration,
      waypoints: data.waypoints,
    }
  } catch (error) {
    console.error('Error fetching OSRM route:', error)
    return null
  }
}

// Cost-benefit constraint: max 100m extra distance per 1 penalty point avoided
const MAX_DETOUR_METERS_PER_POINT = 100

// Calculate avoidance waypoints based on hazards with cost-benefit analysis
// Only add waypoints if the detour cost is justified by the hazard severity
export function calculateAvoidanceWaypoints(
  origin: Coordinates,
  destination: Coordinates,
  hazards: Hazard[],
  mode: TravelMode,
  routeType: 'safest' | 'balanced' = 'safest'
): Coordinates[] {
  // Filter to only active hazards, with different thresholds based on route type
  const minPenalty = routeType === 'safest' ? 8 : 15
  const minSeverities = routeType === 'safest' 
    ? ['critical', 'high', 'moderate'] 
    : ['critical', 'high']
  
  const dangerousHazards = hazards.filter(h => 
    h.is_active && 
    minSeverities.includes(h.severity) &&
    h.penalty >= minPenalty
  )

  if (dangerousHazards.length === 0) {
    return []
  }

  // Calculate the direct distance
  const directDistance = haversineDistance(origin, destination)
  
  // Calculate the direct line between origin and destination
  const directPath = {
    minLng: Math.min(origin.lng, destination.lng),
    maxLng: Math.max(origin.lng, destination.lng),
    minLat: Math.min(origin.lat, destination.lat),
    maxLat: Math.max(origin.lat, destination.lat),
  }

  // Find hazards that are near the direct path
  const hazardsNearPath = dangerousHazards.filter(h => {
    const buffer = 0.005 // ~500m buffer
    return (
      h.location.lng >= directPath.minLng - buffer &&
      h.location.lng <= directPath.maxLng + buffer &&
      h.location.lat >= directPath.minLat - buffer &&
      h.location.lat <= directPath.maxLat + buffer
    )
  })

  if (hazardsNearPath.length === 0) {
    return []
  }

  // Sort hazards by penalty (highest first) to prioritize avoiding worst hazards
  const sortedHazards = [...hazardsNearPath].sort((a, b) => b.penalty - a.penalty)

  // Direction vector from origin to destination
  const dx = destination.lng - origin.lng
  const dy = destination.lat - origin.lat
  const length = Math.sqrt(dx * dx + dy * dy)
  
  // Perpendicular vector (normalized)
  const perpX = -dy / length
  const perpY = dx / length
  
  // Base avoidance distance based on mode
  const baseAvoidanceDistance = mode === 'walking' ? 0.003 : mode === 'biking' ? 0.002 : 0.0015

  const waypoints: Coordinates[] = []
  let totalEstimatedDetour = 0
  
  // Calculate max allowed detour based on total penalty points we could avoid
  const totalPenaltyPoints = sortedHazards.reduce((sum, h) => sum + h.penalty, 0)
  const maxAllowedDetour = totalPenaltyPoints * MAX_DETOUR_METERS_PER_POINT

  for (const hazard of sortedHazards) {
    // Calculate the estimated detour for avoiding this hazard
    const avoidancePoint = {
      lng: hazard.location.lng + perpX * baseAvoidanceDistance,
      lat: hazard.location.lat + perpY * baseAvoidanceDistance,
    }
    
    // Estimate extra distance from this waypoint
    const hazardProgress = Math.max(0.1, Math.min(0.9, 
      (hazard.location.lng - origin.lng) / dx
    ))
    
    // Point on direct line at same progress
    const directPoint = {
      lng: origin.lng + dx * hazardProgress,
      lat: origin.lat + dy * hazardProgress,
    }
    
    // Extra distance is roughly 2x the perpendicular shift (go around and back)
    const estimatedExtraDistance = haversineDistance(directPoint, avoidancePoint) * 2
    
    // Cost-benefit check: only add waypoint if detour is justified
    // Max detour = penalty * 100m (0.1km per point)
    const maxDetourForThisHazard = hazard.penalty * MAX_DETOUR_METERS_PER_POINT
    
    if (estimatedExtraDistance <= maxDetourForThisHazard && 
        totalEstimatedDetour + estimatedExtraDistance <= maxAllowedDetour) {
      
      // Only add if hazard is along the path (not at very start/end)
      if (hazardProgress > 0.1 && hazardProgress < 0.9) {
        waypoints.push(avoidancePoint)
        totalEstimatedDetour += estimatedExtraDistance
      }
    }
    
    // Limit to 4 waypoints max to avoid overly complex routes
    if (waypoints.length >= 4) break
  }

  // Sort waypoints by their progress along the route
  waypoints.sort((a, b) => {
    const progressA = (a.lng - origin.lng) / dx
    const progressB = (b.lng - origin.lng) / dx
    return progressA - progressB
  })

  return waypoints
}

// Haversine distance between two points (meters)
export function haversineDistance(c1: Coordinates, c2: Coordinates): number {
  const R = 6371000
  const lat1 = c1.lat * Math.PI / 180
  const lat2 = c2.lat * Math.PI / 180
  const dLat = (c2.lat - c1.lat) * Math.PI / 180
  const dLng = (c2.lng - c1.lng) * Math.PI / 180
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

// Find hazards that are within a certain distance of the route
export function findHazardsAlongRoute(
  routeGeometry: GeoJSON.LineString,
  hazards: Hazard[],
  bufferMeters: number = 100
): Hazard[] {
  const routeCoords = routeGeometry.coordinates as [number, number][]
  
  return hazards.filter(hazard => {
    // Check if hazard is within buffer distance of any route segment
    for (let i = 0; i < routeCoords.length - 1; i++) {
      const segmentStart = { lng: routeCoords[i][0], lat: routeCoords[i][1] }
      const segmentEnd = { lng: routeCoords[i + 1][0], lat: routeCoords[i + 1][1] }
      
      // Simple point-to-segment distance check
      const distToStart = haversineDistance(hazard.location, segmentStart)
      const distToEnd = haversineDistance(hazard.location, segmentEnd)
      
      if (distToStart < bufferMeters || distToEnd < bufferMeters) {
        return true
      }
    }
    return false
  })
}
