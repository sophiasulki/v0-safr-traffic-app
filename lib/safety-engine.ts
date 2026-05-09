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
const ROUTE_WEIGHTS: Record<RouteType, { safety: number; distance: number }> = {
  safest: { safety: 1.0, distance: 0.1 },
  balanced: { safety: 0.5, distance: 0.5 },
  shortest: { safety: 0.0, distance: 1.0 },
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

// Import street network for pathfinding
import { STREET_NETWORK, getSegmentLength } from './data'

// Haversine distance between two coordinates (in meters)
function haversineDistance(c1: Coordinates, c2: Coordinates): number {
  const R = 6371000 // Earth radius in meters
  const lat1 = c1.lat * Math.PI / 180
  const lat2 = c2.lat * Math.PI / 180
  const dLat = (c2.lat - c1.lat) * Math.PI / 180
  const dLng = (c2.lng - c1.lng) * Math.PI / 180
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

// Get center point of a segment
function getSegmentCenter(segment: StreetSegment): Coordinates {
  const coords = segment.geometry?.coordinates
  if (!coords || coords.length === 0) return { lng: -122.4194, lat: 37.7749 }
  const mid = Math.floor(coords.length / 2)
  return { lng: coords[mid][0], lat: coords[mid][1] }
}

// Find closest segment to a coordinate
function findClosestSegment(coord: Coordinates, segments: StreetSegment[]): StreetSegment | null {
  let closest: StreetSegment | null = null
  let minDist = Infinity
  for (const seg of segments) {
    const center = getSegmentCenter(seg)
    const dist = haversineDistance(coord, center)
    if (dist < minDist) {
      minDist = dist
      closest = seg
    }
  }
  return closest
}

// Check if segment is traversable for a given mode
function isTraversable(segment: StreetSegment, mode: TravelMode): boolean {
  if (mode === 'walking') {
    // Walking requires sidewalk or slow streets
    return segment.has_sidewalk || segment.speed_limit <= 25
  }
  if (mode === 'biking') {
    // Biking prefers bike lanes but can use roads with speed <= 35
    return segment.has_bike_lane || segment.speed_limit <= 35
  }
  // Driving can use any road
  return true
}

// A* pathfinding through the street network
function findPath(
  startSeg: StreetSegment,
  endSeg: StreetSegment,
  segments: StreetSegment[],
  hazards: Hazard[],
  mode: TravelMode,
  routeType: RouteType
): StreetSegment[] {
  const segmentMap = new Map(segments.map(s => [s.name, s]))
  const endCenter = getSegmentCenter(endSeg)
  const weights = ROUTE_WEIGHTS[routeType]

  interface Node {
    segment: StreetSegment
    g: number // Cost from start
    h: number // Heuristic to end
    f: number // Total
    parent: Node | null
  }

  // Calculate edge cost based on route type
  const getEdgeCost = (seg: StreetSegment): number => {
    const length = getSegmentLength(seg.name)
    const segHazards = hazards.filter(h => h.segment_id === seg.id && h.is_active)
    const safetyScore = calculateSegmentSafetyScore(seg, segHazards, mode)
    
    // Distance cost (normalized)
    const distanceCost = length
    
    // Safety cost: higher for unsafe segments (inverted score)
    const safetyCost = (100 - safetyScore) * 10
    
    // Penalty for segments not ideal for this mode
    const modePenalty = isTraversable(seg, mode) ? 0 : 2000
    
    return (distanceCost * weights.distance) + (safetyCost * weights.safety) + modePenalty
  }

  const heuristic = (seg: StreetSegment): number => {
    return haversineDistance(getSegmentCenter(seg), endCenter)
  }

  const openSet: Node[] = [{
    segment: startSeg,
    g: 0,
    h: heuristic(startSeg),
    f: heuristic(startSeg),
    parent: null
  }]
  const closedSet = new Set<string>()

  while (openSet.length > 0) {
    // Get node with lowest f
    openSet.sort((a, b) => a.f - b.f)
    const current = openSet.shift()!

    if (current.segment.name === endSeg.name) {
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

    // Get connected segments from network
    const connections = STREET_NETWORK[current.segment.name]?.connects_to || []
    
    for (const neighborName of connections) {
      if (closedSet.has(neighborName)) continue
      
      const neighborSeg = segmentMap.get(neighborName)
      if (!neighborSeg) continue

      const g = current.g + getEdgeCost(neighborSeg)
      const h = heuristic(neighborSeg)
      const f = g + h

      const existingIdx = openSet.findIndex(n => n.segment.name === neighborName)
      if (existingIdx >= 0) {
        if (g < openSet[existingIdx].g) {
          openSet[existingIdx] = { segment: neighborSeg, g, h, f, parent: current }
        }
      } else {
        openSet.push({ segment: neighborSeg, g, h, f, parent: current })
      }
    }
  }

  // No path found - return direct connection
  return [startSeg, endSeg]
}

// Generate realistic route using A* pathfinding on street network
export function generateDemoRoute(
  origin: Coordinates,
  destination: Coordinates,
  segments: StreetSegment[],
  hazards: Hazard[],
  mode: TravelMode,
  routeType: RouteType
): Route {
  // Find segments closest to origin and destination
  const startSeg = findClosestSegment(origin, segments)
  const endSeg = findClosestSegment(destination, segments)
  
  if (!startSeg || !endSeg) {
    // Fallback if no segments found
    return {
      id: crypto.randomUUID(),
      segments: [],
      total_safety_score: 0,
      distance_meters: 0,
      duration_seconds: 0,
      hazards: [],
      geometry: { type: 'LineString', coordinates: [[origin.lng, origin.lat], [destination.lng, destination.lat]] }
    }
  }

  // Find path through street network using A*
  const pathSegments = findPath(startSeg, endSeg, segments, hazards, mode, routeType)
  
  // Build route segments with safety scores
  const routeSegments: RouteSegment[] = []
  const routeHazards: Hazard[] = []
  
  for (const segment of pathSegments) {
    const segHazards = hazards.filter(h => h.segment_id === segment.id && h.is_active)
    const adjustedScore = calculateSegmentSafetyScore(segment, segHazards, mode)
    routeSegments.push({ segment, hazards: segHazards, adjusted_score: adjustedScore })
    routeHazards.push(...segHazards)
  }

  // Build continuous geometry connecting all segments
  const allCoords: [number, number][] = [[origin.lng, origin.lat]]
  
  for (const segment of pathSegments) {
    if (segment.geometry?.coordinates) {
      const segCoords = segment.geometry.coordinates as [number, number][]
      // Check if we need to reverse to connect properly
      const lastPt = allCoords[allCoords.length - 1]
      const startDist = haversineDistance(
        { lng: lastPt[0], lat: lastPt[1] },
        { lng: segCoords[0][0], lat: segCoords[0][1] }
      )
      const endDist = haversineDistance(
        { lng: lastPt[0], lat: lastPt[1] },
        { lng: segCoords[segCoords.length - 1][0], lat: segCoords[segCoords.length - 1][1] }
      )
      const ordered = endDist < startDist ? [...segCoords].reverse() : segCoords
      allCoords.push(...ordered)
    }
  }
  
  allCoords.push([destination.lng, destination.lat])

  // Calculate total distance along path
  let totalDistance = 0
  for (let i = 1; i < allCoords.length; i++) {
    totalDistance += haversineDistance(
      { lng: allCoords[i - 1][0], lat: allCoords[i - 1][1] },
      { lng: allCoords[i][0], lat: allCoords[i][1] }
    )
  }

  // Duration based on mode speeds
  const speeds: Record<TravelMode, number> = {
    walking: 1.4,  // ~5 km/h
    biking: 5.0,   // ~18 km/h
    driving: 8.0,  // ~30 km/h (urban with stops)
  }
  const duration = Math.round(totalDistance / speeds[mode])

  return {
    id: crypto.randomUUID(),
    segments: routeSegments,
    total_safety_score: calculateRouteSafetyScore(routeSegments),
    distance_meters: Math.round(totalDistance),
    duration_seconds: duration,
    hazards: routeHazards,
    geometry: { type: 'LineString', coordinates: allCoords },
  }
}
