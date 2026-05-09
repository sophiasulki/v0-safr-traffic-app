// SAFR Safety Scoring Engine

import type { StreetSegment, Hazard, Route, TravelMode, RouteType, Coordinates, SafetyAnalysis, RouteSegment } from './types'
import { getSafetyLevel } from './types'

// Penalty multipliers for travel modes
const MODE_MULTIPLIERS: Record<TravelMode, Record<string, number>> = {
  walking: {
    poor_lighting: 1.5,
    crime_hotspot: 1.8,
    no_sidewalk: 2.0,
    accident_history: 0.8,
    heavy_traffic: 0.5,
    construction: 1.2,
    broken_streetlight: 1.5,
    school_zone: 0.3,
  },
  biking: {
    poor_lighting: 1.3,
    crime_hotspot: 1.2,
    no_sidewalk: 0.8,
    accident_history: 1.5,
    heavy_traffic: 1.8,
    construction: 1.5,
    broken_streetlight: 1.2,
    school_zone: 0.5,
  },
  driving: {
    poor_lighting: 0.8,
    crime_hotspot: 0.6,
    no_sidewalk: 0.1,
    accident_history: 1.8,
    heavy_traffic: 1.5,
    construction: 1.3,
    broken_streetlight: 0.8,
    school_zone: 0.8,
  },
}

// Route type preference weights
const ROUTE_WEIGHTS: Record<RouteType, { safety: number; speed: number }> = {
  safest: { safety: 1.0, speed: 0.2 },
  balanced: { safety: 0.6, speed: 0.6 },
  fastest: { safety: 0.2, speed: 1.0 },
}

export function calculateSegmentSafetyScore(
  segment: StreetSegment,
  hazards: Hazard[],
  mode: TravelMode
): number {
  let score = segment.base_safety_score

  // Apply hazard penalties with mode multipliers
  for (const hazard of hazards) {
    if (!hazard.is_active) continue
    const multiplier = MODE_MULTIPLIERS[mode][hazard.hazard_type] ?? 1.0
    score -= hazard.penalty * multiplier
  }

  // Apply lighting penalty for walking/biking at night
  if (segment.lighting_quality === 'poor' && (mode === 'walking' || mode === 'biking')) {
    score -= 8
  } else if (segment.lighting_quality === 'moderate' && mode === 'walking') {
    score -= 4
  }

  // Bonus for bike lanes when biking
  if (mode === 'biking' && segment.has_bike_lane) {
    score += 5
  }

  // Bonus for sidewalks when walking
  if (mode === 'walking' && segment.has_sidewalk) {
    score += 3
  }

  return Math.max(0, Math.min(100, Math.round(score)))
}

export function calculateRouteSafetyScore(segments: RouteSegment[]): number {
  if (segments.length === 0) return 100
  
  // Weighted average: lower scores have more impact
  let totalWeight = 0
  let weightedSum = 0
  
  for (const seg of segments) {
    // Lower scores get higher weight to reflect worst-case thinking
    const weight = 1 + (100 - seg.adjusted_score) / 50
    weightedSum += seg.adjusted_score * weight
    totalWeight += weight
  }
  
  return Math.round(weightedSum / totalWeight)
}

export function generateSafetyAnalysis(route: Route, mode: TravelMode): SafetyAnalysis {
  const hazardCounts: Record<string, { count: number; penalty: number }> = {}
  
  for (const hazard of route.hazards) {
    if (!hazardCounts[hazard.hazard_type]) {
      hazardCounts[hazard.hazard_type] = { count: 0, penalty: 0 }
    }
    hazardCounts[hazard.hazard_type].count++
    hazardCounts[hazard.hazard_type].penalty += hazard.penalty
  }

  const hazard_breakdown = Object.entries(hazardCounts)
    .map(([type, data]) => ({
      type: type.replace(/_/g, ' '),
      count: data.count,
      total_penalty: data.penalty,
    }))
    .sort((a, b) => b.total_penalty - a.total_penalty)

  const risk_level = getSafetyLevel(route.total_safety_score)
  
  const recommendations: string[] = []
  
  if (hazardCounts['poor_lighting'] || hazardCounts['broken_streetlight']) {
    recommendations.push('Consider traveling during daylight hours for better visibility')
  }
  if (hazardCounts['crime_hotspot']) {
    recommendations.push('Stay aware of your surroundings in highlighted areas')
  }
  if (hazardCounts['accident_history'] && mode === 'driving') {
    recommendations.push('Reduce speed in accident-prone areas')
  }
  if (hazardCounts['construction']) {
    recommendations.push('Expect delays and reduced lanes in construction zones')
  }
  if (mode === 'walking' && hazardCounts['no_sidewalk']) {
    recommendations.push('Walk facing traffic where sidewalks are absent')
  }
  if (mode === 'biking' && !route.segments.every(s => s.segment.has_bike_lane)) {
    recommendations.push('Consider routes with dedicated bike lanes for added safety')
  }

  let summary = ''
  if (risk_level === 'safe') {
    summary = `This route has a strong safety score of ${route.total_safety_score}. The path is generally well-lit and maintained with minimal hazards.`
  } else if (risk_level === 'caution') {
    summary = `This route scores ${route.total_safety_score} for safety. There are ${route.hazards.length} hazard(s) to be aware of along the way.`
  } else {
    summary = `Caution advised: This route scores ${route.total_safety_score}. Consider alternative routes or travel times to improve safety.`
  }

  return {
    overall_score: route.total_safety_score,
    risk_level,
    summary,
    hazard_breakdown,
    recommendations,
  }
}

// Calculate distance between two coordinates in meters
function haversineDistance(coord1: Coordinates, coord2: Coordinates): number {
  const R = 6371000 // Earth radius in meters
  const lat1 = coord1.lat * Math.PI / 180
  const lat2 = coord2.lat * Math.PI / 180
  const dLat = (coord2.lat - coord1.lat) * Math.PI / 180
  const dLng = (coord2.lng - coord1.lng) * Math.PI / 180

  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2)
  
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

// Get the center point of a segment's geometry
function getSegmentCenter(segment: StreetSegment): Coordinates {
  if (!segment.geometry?.coordinates?.length) {
    return { lng: -122.4194, lat: 37.7749 }
  }
  const coords = segment.geometry.coordinates
  const midIdx = Math.floor(coords.length / 2)
  return { lng: coords[midIdx][0], lat: coords[midIdx][1] }
}

// Get segment endpoints for routing
function getSegmentEndpoints(segment: StreetSegment): { start: Coordinates; end: Coordinates } {
  const coords = segment.geometry?.coordinates || [[-122.4194, 37.7749], [-122.4100, 37.7720]]
  return {
    start: { lng: coords[0][0], lat: coords[0][1] },
    end: { lng: coords[coords.length - 1][0], lat: coords[coords.length - 1][1] }
  }
}

// Check if segment is suitable for travel mode
function isSegmentSuitableForMode(segment: StreetSegment, mode: TravelMode): boolean {
  if (mode === 'walking') {
    // Walking requires sidewalk or low-speed roads
    return segment.has_sidewalk || segment.speed_limit <= 25
  }
  if (mode === 'biking') {
    // Prefer bike lanes, but allow roads with speed <= 35
    return segment.has_bike_lane || segment.speed_limit <= 35
  }
  // Driving works on all roads
  return true
}

// Build adjacency map from segment connections
function buildSegmentGraph(segments: StreetSegment[]): Map<string, Set<string>> {
  const graph = new Map<string, Set<string>>()
  
  // Street network connections (predefined for San Francisco demo area)
  const connections: Record<string, string[]> = {
    'Market Street - Financial': ['Market Street - Civic Center', 'Mission Street - SOMA'],
    'Market Street - Civic Center': ['Market Street - Financial', 'Van Ness Avenue', '16th Street'],
    'Mission Street - SOMA': ['Market Street - Financial', 'Howard Street', 'Mission Street - Mission'],
    'Mission Street - Mission': ['Mission Street - SOMA', '16th Street', 'Valencia Street'],
    'Valencia Street': ['16th Street', 'Mission Street - Mission', 'Guerrero Street'],
    'Folsom Street': ['Howard Street', 'Bryant Street'],
    'Howard Street': ['Mission Street - SOMA', 'Folsom Street', 'Van Ness Avenue'],
    '16th Street': ['Valencia Street', 'Guerrero Street', 'Market Street - Civic Center', 'Mission Street - Mission'],
    'Guerrero Street': ['16th Street', 'Valencia Street', 'Dolores Street'],
    'Van Ness Avenue': ['Market Street - Civic Center', 'Howard Street'],
    'Dolores Street': ['Guerrero Street', '16th Street'],
    'Bryant Street': ['Folsom Street', 'Howard Street'],
  }

  for (const segment of segments) {
    const neighbors = connections[segment.name] || []
    graph.set(segment.name, new Set(neighbors))
  }

  return graph
}

// Find path using A* pathfinding
function findPath(
  startSegment: StreetSegment,
  endSegment: StreetSegment,
  segments: StreetSegment[],
  hazards: Hazard[],
  mode: TravelMode,
  routeType: RouteType
): StreetSegment[] {
  const graph = buildSegmentGraph(segments)
  const segmentMap = new Map(segments.map(s => [s.name, s]))
  
  interface Node {
    segment: StreetSegment
    g: number // Cost from start
    h: number // Heuristic to end
    f: number // Total cost
    parent: Node | null
  }

  const endCenter = getSegmentCenter(endSegment)
  
  const getHeuristic = (segment: StreetSegment): number => {
    const center = getSegmentCenter(segment)
    return haversineDistance(center, endCenter)
  }

  const getEdgeCost = (segment: StreetSegment): number => {
    const segmentHazards = hazards.filter(h => h.segment_id === segment.id && h.is_active)
    const safetyScore = calculateSegmentSafetyScore(segment, segmentHazards, mode)
    
    // Base cost from segment length
    let cost = segment.geometry?.coordinates?.length ? segment.geometry.coordinates.length * 100 : 500
    
    // Adjust cost based on route type
    if (routeType === 'safest') {
      // Higher penalty for unsafe segments
      cost += (100 - safetyScore) * 20
      // Extra penalty if segment isn't ideal for this mode
      if (!isSegmentSuitableForMode(segment, mode)) {
        cost += 500
      }
    } else {
      // Balanced: moderate safety consideration
      cost += (100 - safetyScore) * 5
    }
    
    return cost
  }

  const openSet: Node[] = [{
    segment: startSegment,
    g: 0,
    h: getHeuristic(startSegment),
    f: getHeuristic(startSegment),
    parent: null
  }]
  
  const closedSet = new Set<string>()
  
  while (openSet.length > 0) {
    // Get node with lowest f score
    openSet.sort((a, b) => a.f - b.f)
    const current = openSet.shift()!
    
    if (current.segment.name === endSegment.name) {
      // Reconstruct path
      const path: StreetSegment[] = []
      let node: Node | null = current
      while (node) {
        path.unshift(node.segment)
        node = node.parent
      }
      return path
    }
    
    closedSet.add(current.segment.name)
    
    // Explore neighbors
    const neighbors = graph.get(current.segment.name) || new Set()
    for (const neighborName of neighbors) {
      if (closedSet.has(neighborName)) continue
      
      const neighborSegment = segmentMap.get(neighborName)
      if (!neighborSegment) continue
      
      const g = current.g + getEdgeCost(neighborSegment)
      const h = getHeuristic(neighborSegment)
      const f = g + h
      
      const existingIdx = openSet.findIndex(n => n.segment.name === neighborName)
      if (existingIdx >= 0) {
        if (g < openSet[existingIdx].g) {
          openSet[existingIdx] = { segment: neighborSegment, g, h, f, parent: current }
        }
      } else {
        openSet.push({ segment: neighborSegment, g, h, f, parent: current })
      }
    }
  }
  
  // No path found, return direct segments
  return [startSegment, endSegment]
}

// Find the closest segment to a coordinate
function findClosestSegment(coord: Coordinates, segments: StreetSegment[]): StreetSegment {
  let closest = segments[0]
  let minDist = Infinity
  
  for (const segment of segments) {
    const center = getSegmentCenter(segment)
    const dist = haversineDistance(coord, center)
    if (dist < minDist) {
      minDist = dist
      closest = segment
    }
  }
  
  return closest
}

// Generate realistic route between two points using pathfinding
export function generateDemoRoute(
  origin: Coordinates,
  destination: Coordinates,
  segments: StreetSegment[],
  hazards: Hazard[],
  mode: TravelMode,
  routeType: RouteType
): Route {
  // Find segments closest to origin and destination
  const startSegment = findClosestSegment(origin, segments)
  const endSegment = findClosestSegment(destination, segments)
  
  // Find path through the street network
  const pathSegments = findPath(startSegment, endSegment, segments, hazards, mode, routeType)
  
  // Build route with safety scores
  const routeSegments: RouteSegment[] = []
  const routeHazards: Hazard[] = []
  
  for (const segment of pathSegments) {
    const segmentHazards = hazards.filter(h => h.segment_id === segment.id && h.is_active)
    const adjustedScore = calculateSegmentSafetyScore(segment, segmentHazards, mode)
    
    routeSegments.push({
      segment,
      hazards: segmentHazards,
      adjusted_score: adjustedScore,
    })
    
    routeHazards.push(...segmentHazards)
  }

  // Build continuous geometry from path segments
  const allCoordinates: [number, number][] = [[origin.lng, origin.lat]]
  
  for (const segment of pathSegments) {
    if (segment.geometry?.coordinates) {
      // Check if we need to reverse the segment to connect properly
      const lastCoord = allCoordinates[allCoordinates.length - 1]
      const segCoords = segment.geometry.coordinates as [number, number][]
      const startDist = haversineDistance(
        { lng: lastCoord[0], lat: lastCoord[1] },
        { lng: segCoords[0][0], lat: segCoords[0][1] }
      )
      const endDist = haversineDistance(
        { lng: lastCoord[0], lat: lastCoord[1] },
        { lng: segCoords[segCoords.length - 1][0], lat: segCoords[segCoords.length - 1][1] }
      )
      
      // Add coordinates in correct order
      const orderedCoords = endDist < startDist ? [...segCoords].reverse() : segCoords
      allCoordinates.push(...orderedCoords)
    }
  }
  
  allCoordinates.push([destination.lng, destination.lat])

  // Calculate actual distance along the path
  let totalDistance = 0
  for (let i = 1; i < allCoordinates.length; i++) {
    totalDistance += haversineDistance(
      { lng: allCoordinates[i - 1][0], lat: allCoordinates[i - 1][1] },
      { lng: allCoordinates[i][0], lat: allCoordinates[i][1] }
    )
  }

  // Calculate duration based on mode
  const speeds: Record<TravelMode, number> = {
    walking: 1.4, // m/s (~5 km/h)
    biking: 5.0,  // m/s (~18 km/h)
    driving: 8.0, // m/s (~30 km/h, urban speed with stops)
  }
  const duration = Math.round(totalDistance / speeds[mode])

  return {
    id: crypto.randomUUID(),
    segments: routeSegments,
    total_safety_score: calculateRouteSafetyScore(routeSegments),
    distance_meters: Math.round(totalDistance),
    duration_seconds: duration,
    hazards: routeHazards,
    geometry: {
      type: 'LineString',
      coordinates: allCoordinates,
    },
  }
}
