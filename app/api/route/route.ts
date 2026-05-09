import { NextResponse } from 'next/server'
import { getActiveHazards } from '@/lib/data'
import { getOSRMRoute, findHazardsAlongRoute, findBestRouteWithinLimit, type RoutePreference } from '@/lib/routing'
import { calculateSegmentSafetyScore, calculateRouteSafetyScore } from '@/lib/safety-engine'
import type { RouteRequest, Route, RouteSegment, Hazard, TravelMode } from '@/lib/types'

export async function POST(request: Request) {
  try {
    const body: RouteRequest = await request.json()
    const { origin, destination, travel_mode, route_type } = body

    // Get active hazards from database
    const hazards = await getActiveHazards()

    // Map route_type to RoutePreference
    const routePreference: RoutePreference = route_type === 'fastest' ? 'shortest' : route_type

    // Always get the direct/shortest route first as baseline
    const directRoute = await getOSRMRoute(origin, destination, travel_mode, [])
    
    if (!directRoute) {
      return NextResponse.json(
        { error: 'Could not calculate route. Please try different locations.' },
        { status: 400 }
      )
    }

    // Find hazards along the direct route with mode-appropriate buffer
    const bufferDistance = travel_mode === 'walking' ? 100 : travel_mode === 'biking' ? 120 : 150
    const directRouteHazards = findHazardsAlongRoute(directRoute.geometry, hazards, bufferDistance)
    const directRouteScore = calculateRouteScoreFromHazards(directRouteHazards, travel_mode)

    // Initialize with the direct route
    let finalRoute = directRoute
    let routeHazards = directRouteHazards
    let finalScore = directRouteScore

    if (routePreference === 'safest' || routePreference === 'balanced') {
      // Search ALL possible routes within 2km of shortest distance
      // Safest: search full 2km range
      // Balanced: search 1km range
      const maxExtraDistance = routePreference === 'safest' ? 2000 : 1000
      
      const bestRoute = await findBestRouteWithinLimit(
        origin,
        destination,
        travel_mode,
        hazards,
        directRoute.distance,
        maxExtraDistance,
        bufferDistance,
        calculateRouteScoreFromHazards
      )
      
      if (bestRoute && bestRoute.score > directRouteScore) {
        finalRoute = bestRoute.route
        routeHazards = bestRoute.hazards
        finalScore = bestRoute.score
      }
    }
    // For 'shortest' (fastest), we use the direct route as-is

    // Create virtual segments for scoring
    const routeSegments: RouteSegment[] = [{
      segment: {
        id: 'route-segment',
        name: 'Route',
        geometry: finalRoute.geometry,
        base_safety_score: 85,
        speed_limit: travel_mode === 'driving' ? 35 : travel_mode === 'biking' ? 20 : 5,
        has_bike_lane: travel_mode === 'biking',
        has_sidewalk: travel_mode === 'walking',
        lighting_quality: 'moderate',
      },
      hazards: routeHazards,
      adjusted_score: finalScore,
    }]

    const totalSafetyScore = calculateRouteSafetyScore(routeSegments)

    const route: Route = {
      id: crypto.randomUUID(),
      segments: routeSegments,
      total_safety_score: totalSafetyScore,
      distance_meters: Math.round(finalRoute.distance),
      duration_seconds: Math.round(finalRoute.duration),
      hazards: routeHazards,
      geometry: finalRoute.geometry,
    }

    return NextResponse.json({ route })
  } catch (error) {
    console.error('Error generating route:', error)
    return NextResponse.json(
      { error: 'Failed to generate route' },
      { status: 500 }
    )
  }
}

// Calculate safety score based on hazards encountered
function calculateRouteScoreFromHazards(hazards: Hazard[], mode: string): number {
  let score = 100

  // Mode-specific penalty multipliers
  const modeMultipliers: Record<string, Record<string, number>> = {
    walking: {
      poor_lighting: 1.5,
      crime_hotspot: 1.8,
      broken_streetlight: 1.5,
      accident_history: 0.8,
    },
    biking: {
      accident_history: 1.5,
      heavy_traffic: 1.8,
      construction: 1.5,
    },
    driving: {
      accident_history: 1.8,
      heavy_traffic: 1.5,
      construction: 1.3,
    },
  }

  const multipliers = modeMultipliers[mode] || {}

  for (const hazard of hazards) {
    if (!hazard.is_active) continue
    const multiplier = multipliers[hazard.hazard_type] || 1.0
    score -= hazard.penalty * multiplier
  }

  return Math.max(0, Math.min(100, Math.round(score)))
}
