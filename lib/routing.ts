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

// Get ALL alternative routes from OSRM (up to 3 alternatives)
export async function getOSRMAlternatives(
  origin: Coordinates,
  destination: Coordinates,
  mode: TravelMode
): Promise<OSRMRoute[]> {
  try {
    const profile = OSRM_PROFILES[mode]
    const coordsString = `${origin.lng},${origin.lat};${destination.lng},${destination.lat}`

    // Request alternatives=true to get multiple route options
    const url = `${OSRM_BASE_URL}/route/v1/${profile}/${coordsString}?overview=full&geometries=geojson&steps=true&alternatives=true`
    
    const response = await fetch(url)
    if (!response.ok) {
      console.error('OSRM alternatives request failed:', response.status)
      return []
    }

    const data: OSRMResponse = await response.json()
    
    if (data.code !== 'Ok' || !data.routes || data.routes.length === 0) {
      return []
    }

    return data.routes.map(route => ({
      geometry: {
        type: 'LineString' as const,
        coordinates: route.geometry.coordinates,
      },
      distance: route.distance,
      duration: route.duration,
      waypoints: data.waypoints,
    }))
  } catch (error) {
    console.error('Error fetching OSRM alternatives:', error)
    return []
  }
}

// Generate waypoint variations to explore more route options
export function generateWaypointVariations(
  origin: Coordinates,
  destination: Coordinates,
  hazards: Hazard[],
  mode: TravelMode
): Coordinates[][] {
  const variations: Coordinates[][] = []
  
  // Direction vector
  const dx = destination.lng - origin.lng
  const dy = destination.lat - origin.lat
  const length = Math.sqrt(dx * dx + dy * dy)
  
  if (length === 0) return variations
  
  // Perpendicular vector
  const perpX = -dy / length
  const perpY = dx / length
  
  // Generate waypoints at different offsets along the path
  const offsets = [0.25, 0.5, 0.75] // 25%, 50%, 75% along the path
  const distances = mode === 'walking' ? [0.003, 0.005, 0.008] : 
                    mode === 'biking' ? [0.004, 0.007, 0.01] : 
                    [0.005, 0.01, 0.015]
  
  for (const offset of offsets) {
    const midPoint = {
      lng: origin.lng + dx * offset,
      lat: origin.lat + dy * offset,
    }
    
    for (const dist of distances) {
      // Left variation
      variations.push([{
        lng: midPoint.lng + perpX * dist,
        lat: midPoint.lat + perpY * dist,
      }])
      
      // Right variation
      variations.push([{
        lng: midPoint.lng - perpX * dist,
        lat: midPoint.lat - perpY * dist,
      }])
    }
  }
  
  return variations
}

// Evaluate and rank all possible routes, returning the best one within distance limit
export async function findBestRouteWithinLimit(
  origin: Coordinates,
  destination: Coordinates,
  mode: TravelMode,
  hazards: Hazard[],
  shortestDistance: number,
  maxExtraDistance: number, // in meters (e.g., 2000 for 2km)
  bufferDistance: number,
  calculateScore: (hazards: Hazard[], mode: TravelMode) => number
): Promise<{ route: OSRMRoute; hazards: Hazard[]; score: number } | null> {
  const maxDistance = shortestDistance + maxExtraDistance
  const candidates: { route: OSRMRoute; hazards: Hazard[]; score: number }[] = []
  
  // 1. Get OSRM native alternatives
  const alternatives = await getOSRMAlternatives(origin, destination, mode)
  
  for (const route of alternatives) {
    if (route.distance <= maxDistance) {
      const routeHazards = findHazardsAlongRoute(route.geometry, hazards, bufferDistance)
      const score = calculateScore(routeHazards, mode)
      candidates.push({ route, hazards: routeHazards, score })
    }
  }
  
  // 2. Generate waypoint variations and get those routes
  const waypointVariations = generateWaypointVariations(origin, destination, hazards, mode)
  
  // Fetch routes for variations in parallel (limit to 6 to avoid rate limiting)
  const variationPromises = waypointVariations.slice(0, 6).map(waypoints =>
    getOSRMRoute(origin, destination, mode, waypoints)
  )
  
  const variationRoutes = await Promise.all(variationPromises)
  
  for (const route of variationRoutes) {
    if (route && route.distance <= maxDistance) {
      // Check if this route is meaningfully different from existing candidates
      const isDifferent = candidates.every(c => 
        Math.abs(c.route.distance - route.distance) > 50 || // 50m difference
        Math.abs(c.score - calculateScore(findHazardsAlongRoute(route.geometry, hazards, bufferDistance), mode)) > 2
      )
      
      if (isDifferent || candidates.length === 0) {
        const routeHazards = findHazardsAlongRoute(route.geometry, hazards, bufferDistance)
        const score = calculateScore(routeHazards, mode)
        candidates.push({ route, hazards: routeHazards, score })
      }
    }
  }
  
  if (candidates.length === 0) {
    return null
  }
  
  // Sort by safety score (highest first), then by distance (shortest first) for ties
  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return a.route.distance - b.route.distance
  })
  
  return candidates[0]
}

// Route type determines how aggressively we avoid hazards
export type RoutePreference = 'safest' | 'balanced' | 'shortest'

// Mode-specific hazard relevance - some hazards matter more for certain modes
const MODE_HAZARD_RELEVANCE: Record<TravelMode, Record<string, number>> = {
  walking: {
    poor_lighting: 2.0,
    crime_hotspot: 2.0,
    broken_streetlight: 1.8,
    accident_history: 0.5,
    heavy_traffic: 0.3,
    construction: 1.0,
  },
  biking: {
    poor_lighting: 1.2,
    crime_hotspot: 1.0,
    accident_history: 2.0,
    heavy_traffic: 1.8,
    construction: 1.5,
    broken_streetlight: 0.8,
  },
  driving: {
    poor_lighting: 0.5,
    crime_hotspot: 0.3,
    accident_history: 2.0,
    heavy_traffic: 1.5,
    construction: 1.8,
    broken_streetlight: 0.3,
  },
}

// Calculate avoidance waypoints based on hazards, route preference, and travel mode
// Checks BOTH sides and picks the safer direction for each waypoint
export function calculateAvoidanceWaypoints(
  origin: Coordinates,
  destination: Coordinates,
  hazards: Hazard[],
  mode: TravelMode,
  routePreference: RoutePreference = 'safest'
): Coordinates[] {
  // Shortest route = no avoidance
  if (routePreference === 'shortest') {
    return []
  }

  // Get mode-specific relevance multipliers
  const relevance = MODE_HAZARD_RELEVANCE[mode]

  // Filter hazards based on route preference and mode relevance
  const dangerousHazards = hazards.filter(h => {
    if (!h.is_active) return false
    
    const modeRelevance = relevance[h.hazard_type] || 1.0
    const effectivePenalty = h.penalty * modeRelevance
    
    if (routePreference === 'safest') {
      // Safest: avoid anything with effective penalty >= 8
      return effectivePenalty >= 8
    } else {
      // Balanced: only avoid critical/high severity with effective penalty >= 15
      return (h.severity === 'critical' || h.severity === 'high') && effectivePenalty >= 15
    }
  })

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

  // Find hazards that are near the direct path - larger buffer for safest route
  const buffer = routePreference === 'safest' ? 0.01 : 0.006 // ~1km or ~600m
  const hazardsNearPath = dangerousHazards.filter(h => {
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

  // Sort hazards by mode-adjusted penalty (highest first)
  const sortedHazards = [...hazardsNearPath].sort((a, b) => {
    const penaltyA = a.penalty * (relevance[a.hazard_type] || 1.0)
    const penaltyB = b.penalty * (relevance[b.hazard_type] || 1.0)
    return penaltyB - penaltyA
  })

  const waypoints: Coordinates[] = []
  
  // Direction vector from origin to destination
  const dx = destination.lng - origin.lng
  const dy = destination.lat - origin.lat
  const length = Math.sqrt(dx * dx + dy * dy)
  
  if (length === 0) return []
  
  // Perpendicular vectors (normalized) - both directions
  const perpX = -dy / length
  const perpY = dx / length
  
  // Avoidance distance based on mode AND route preference
  // Safest routes use larger avoidance distances
  const baseDistance = mode === 'walking' ? 0.004 : mode === 'biking' ? 0.003 : 0.002
  const avoidanceDistance = routePreference === 'safest' ? baseDistance * 1.5 : baseDistance

  // Max waypoints based on route preference
  const maxWaypoints = routePreference === 'safest' ? 4 : 2

  for (const hazard of sortedHazards.slice(0, maxWaypoints)) {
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

      // Calculate hazard density on both sides using mode-adjusted penalties
      const leftDensity = calculateHazardDensityForMode(waypointLeft, dangerousHazards, mode, 400)
      const rightDensity = calculateHazardDensityForMode(waypointRight, dangerousHazards, mode, 400)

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

// Calculate hazard density with mode-specific relevance
function calculateHazardDensityForMode(
  point: Coordinates,
  hazards: Hazard[],
  mode: TravelMode,
  radiusMeters: number = 200
): number {
  const relevance = MODE_HAZARD_RELEVANCE[mode]
  let totalPenalty = 0
  
  for (const hazard of hazards) {
    const dist = haversineDistance(point, hazard.location)
    if (dist < radiusMeters) {
      const modeRelevance = relevance[hazard.hazard_type] || 1.0
      const proximityWeight = 1 - (dist / radiusMeters)
      totalPenalty += hazard.penalty * modeRelevance * proximityWeight
    }
  }
  return totalPenalty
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
