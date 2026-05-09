import { NextResponse } from 'next/server'
import { getActiveHazards } from '@/lib/data'
import { getOSRMRoute, calculateAvoidanceWaypoints, findHazardsAlongRoute, type RoutePreference } from '@/lib/routing'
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

    // Always get the direct route first as baseline (this is the "shortest" route)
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

    // For safest/balanced, try to find a better route with avoidance waypoints
    let finalRoute = directRoute
    let routeHazards = directRouteHazards

    if (routePreference === 'safest' || routePreference === 'balanced') {
      // Calculate avoidance waypoints with mode and preference awareness
      const waypoints = calculateAvoidanceWaypoints(
        origin, 
        destination, 
        hazards, 
        travel_mode,
        routePreference
      )
      
      if (waypoints.length > 0) {
        const safeRoute = await getOSRMRoute(origin, destination, travel_mode, waypoints)
        
        if (safeRoute) {
          // Find hazards along the safe route
          const safeRouteHazards = findHazardsAlongRoute(safeRoute.geometry, hazards, bufferDistance)
          const safeRouteScore = calculateRouteScoreFromHazards(safeRouteHazards, travel_mode)
          
          // Max allowed detour depends on route preference and mode
          // Safest allows more detour, walking/biking allows more than driving
          const baseMaxDetour = routePreference === 'safest' ? 1.6 : 1.3
          const modeMultiplier = travel_mode === 'walking' ? 1.2 : travel_mode === 'biking' ? 1.1 : 1.0
          const maxAllowedDistance = directRoute.distance * baseMaxDetour * modeMultiplier
          
          // Use the safe route if it's safer OR same score but significantly different path
          const isSafer = safeRouteScore > directRouteScore
          const withinLimit = safeRoute.distance <= maxAllowedDistance
          
          if (isSafer && withinLimit) {
            finalRoute = safeRoute
            routeHazards = safeRouteHazards
          }
        }
      }
    }
    // For 'shortest' (fastest), we use the direct route as-is

    // Calculate safety score based on hazards along route
    // Create virtual segments for scoring
    const routeSegments: RouteSegment[] = [{
      segment: {
        id: 'route-segment',
        name: 'Route',
        geometry: finalRoute.geometry,
        base_safety_score: 85, // Default base score
        speed_limit: travel_mode === 'driving' ? 35 : travel_mode === 'biking' ? 20 : 5,
        has_bike_lane: travel_mode === 'biking',
        has_sidewalk: travel_mode === 'walking',
        lighting_quality: 'moderate',
      },
      hazards: routeHazards,
      adjusted_score: calculateRouteScoreFromHazards(routeHazards, travel_mode),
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
