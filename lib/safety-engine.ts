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

// Generate demo route between two points
export function generateDemoRoute(
  origin: Coordinates,
  destination: Coordinates,
  segments: StreetSegment[],
  hazards: Hazard[],
  mode: TravelMode,
  routeType: RouteType
): Route {
  // For demo, select segments based on proximity and route type
  const routeSegments: RouteSegment[] = []
  const routeHazards: Hazard[] = []
  
  // Simple route selection - in production this would use a proper routing algorithm
  const sortedSegments = [...segments].sort((a, b) => {
    if (routeType === 'safest') {
      return b.base_safety_score - a.base_safety_score
    } else if (routeType === 'fastest') {
      return b.speed_limit - a.speed_limit
    }
    return 0
  })

  // Select 3-5 segments for the demo route
  const selectedSegments = sortedSegments.slice(0, Math.min(5, segments.length))
  
  for (const segment of selectedSegments) {
    const segmentHazards = hazards.filter(h => h.segment_id === segment.id && h.is_active)
    const adjustedScore = calculateSegmentSafetyScore(segment, segmentHazards, mode)
    
    routeSegments.push({
      segment,
      hazards: segmentHazards,
      adjusted_score: adjustedScore,
    })
    
    routeHazards.push(...segmentHazards)
  }

  // Generate route geometry from segments
  const coordinates: [number, number][] = [
    [origin.lng, origin.lat],
    ...selectedSegments.flatMap(s => {
      // Extract coordinates from segment geometry
      if (s.geometry && s.geometry.coordinates) {
        return s.geometry.coordinates as [number, number][]
      }
      return []
    }),
    [destination.lng, destination.lat],
  ]

  // Calculate distance (rough estimate)
  const distance = Math.round(
    Math.sqrt(
      Math.pow((destination.lng - origin.lng) * 111000, 2) +
      Math.pow((destination.lat - origin.lat) * 111000, 2)
    )
  )

  // Calculate duration based on mode
  const speeds: Record<TravelMode, number> = {
    walking: 1.4, // m/s
    biking: 5.5,
    driving: 10,
  }
  const duration = Math.round(distance / speeds[mode])

  return {
    id: crypto.randomUUID(),
    segments: routeSegments,
    total_safety_score: calculateRouteSafetyScore(routeSegments),
    distance_meters: distance,
    duration_seconds: duration,
    hazards: routeHazards,
    geometry: {
      type: 'LineString',
      coordinates,
    },
  }
}
