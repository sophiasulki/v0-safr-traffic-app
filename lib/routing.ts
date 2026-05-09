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

// Calculate total hazard penalty for a given point (used to evaluate which side is safer)
function calculateHazardDensity(
  point: Coordinates,
  hazards: Hazard[],
  radiusMeters: number = 200
): number {
  let totalPenalty = 0
  for (const hazard of hazards) {
    const dist = haversineDistance(point, hazard.location)
    if (dist < radiusMeters) {
      // Weight by proximity - closer hazards contribute more
      const proximityWeight = 1 - (dist / radiusMeters)
      totalPenalty += hazard.penalty * proximityWeight
    }
  }
  return totalPenalty
}

// Calculate avoidance waypoints based on hazards
// Checks BOTH sides and picks the safer direction for each waypoint
export function calculateAvoidanceWaypoints(
  origin: Coordinates,
  destination: Coordinates,
  hazards: Hazard[],
  mode: TravelMode
): Coordinates[] {
  // Filter to only active, high-severity hazards
  const dangerousHazards = hazards.filter(h => 
    h.is_active && 
    (h.severity === 'critical' || h.severity === 'high') &&
    h.penalty >= 15
  )

  if (dangerousHazards.length === 0) {
    return []
  }

  // Calculate the direct line between origin and destination
  const directPath = {
    minLng: Math.min(origin.lng, destination.lng),
    maxLng: Math.max(origin.lng, destination.lng),
    minLat: Math.min(origin.lat, destination.lat),
    maxLat: Math.max(origin.lat, destination.lat),
  }

  // Find hazards that are near the direct path
  const hazardsNearPath = dangerousHazards.filter(h => {
    const buffer = 0.008 // ~500m buffer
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

  const waypoints: Coordinates[] = []
  
  // Direction vector from origin to destination
  const dx = destination.lng - origin.lng
  const dy = destination.lat - origin.lat
  const length = Math.sqrt(dx * dx + dy * dy)
  
  // Perpendicular vectors (normalized) - both directions
  const perpX = -dy / length
  const perpY = dx / length
  
  // Avoidance distance based on mode (walking needs more avoidance)
  const avoidanceDistance = mode === 'walking' ? 0.003 : mode === 'biking' ? 0.002 : 0.001

  for (const hazard of sortedHazards.slice(0, 3)) { // Max 3 waypoints
    const hazardProgress = dx !== 0 ? (hazard.location.lng - origin.lng) / dx : 0.5
    
    // Only add waypoint if hazard is along the middle portion of the path
    if (hazardProgress > 0.1 && hazardProgress < 0.9) {
      // Calculate BOTH possible waypoints (left and right of path)
      const waypointLeft: Coordinates = {
        lng: hazard.location.lng + perpX * avoidanceDistance,
        lat: hazard.location.lat + perpY * avoidanceDistance,
      }
      const waypointRight: Coordinates = {
        lng: hazard.location.lng - perpX * avoidanceDistance,
        lat: hazard.location.lat - perpY * avoidanceDistance,
      }

      // Calculate hazard density on both sides
      const leftDensity = calculateHazardDensity(waypointLeft, dangerousHazards, 300)
      const rightDensity = calculateHazardDensity(waypointRight, dangerousHazards, 300)

      // Pick the side with FEWER/LOWER hazards
      const bestWaypoint = leftDensity <= rightDensity ? waypointLeft : waypointRight
      
      waypoints.push(bestWaypoint)
    }
  }

  // Sort waypoints by their progress along the route
  waypoints.sort((a, b) => {
    const progressA = dx !== 0 ? (a.lng - origin.lng) / dx : 0
    const progressB = dx !== 0 ? (b.lng - origin.lng) / dx : 0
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

// Calculate the closest distance from a point to a line segment
function pointToSegmentDistance(
  point: Coordinates,
  segStart: Coordinates,
  segEnd: Coordinates
): number {
  const dx = segEnd.lng - segStart.lng
  const dy = segEnd.lat - segStart.lat
  
  // If segment is a point, return distance to that point
  const segLengthSq = dx * dx + dy * dy
  if (segLengthSq === 0) {
    return haversineDistance(point, segStart)
  }
  
  // Calculate projection parameter t (0 to 1 means on segment)
  const t = Math.max(0, Math.min(1,
    ((point.lng - segStart.lng) * dx + (point.lat - segStart.lat) * dy) / segLengthSq
  ))
  
  // Find the closest point on the segment
  const closestPoint: Coordinates = {
    lng: segStart.lng + t * dx,
    lat: segStart.lat + t * dy,
  }
  
  return haversineDistance(point, closestPoint)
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
      
      // Calculate actual closest distance to the line segment
      const dist = pointToSegmentDistance(hazard.location, segmentStart, segmentEnd)
      
      if (dist < bufferMeters) {
        return true
      }
    }
    return false
  })
}
