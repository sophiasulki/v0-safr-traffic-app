import { NextResponse } from 'next/server'
import { getActiveHazards } from '@/lib/data'
import { getOSRMRoute, calculateAvoidanceWaypoints, findHazardsAlongRoute } from '@/lib/routing'
import { calculateSegmentSafetyScore, calculateRouteSafetyScore } from '@/lib/safety-engine'
import type { RouteRequest, Route, RouteSegment, Hazard } from '@/lib/types'

export async function POST(request: Request) {
  try {
    const body: RouteRequest = await request.json()
    const { origin, destination, travel_mode, route_type } = body

    // Get active hazards from database
    const hazards = await getActiveHazards()

    // Calculate waypoints for safer routing (only for safest/balanced routes)
    let waypoints: { lng: number; lat: number }[] = []
    if (route_type === 'safest') {
      waypoints = calculateAvoidanceWaypoints(origin, destination, hazards, travel_mode)
    } else if (route_type === 'balanced') {
      // For balanced, only avoid critical hazards
      const criticalHazards = hazards.filter(h => h.severity === 'critical')
      waypoints = calculateAvoidanceWaypoints(origin, destination, criticalHazards, travel_mode)
    }
    // For 'fastest', no avoidance waypoints - direct route

    // Get real route from OSRM
    const osrmRoute = await getOSRMRoute(origin, destination, travel_mode, waypoints)

    if (!osrmRoute) {
      return NextResponse.json(
        { error: 'Could not calculate route. Please try different locations.' },
        { status: 400 }
      )
    }

    // Find hazards along the actual route
    const routeHazards = findHazardsAlongRoute(osrmRoute.geometry, hazards, 150)

    // Calculate safety score based on hazards along route
    // Create virtual segments for scoring
    const routeSegments: RouteSegment[] = [{
      segment: {
        id: 'route-segment',
        name: 'Route',
        geometry: osrmRoute.geometry,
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
      distance_meters: Math.round(osrmRoute.distance),
      duration_seconds: Math.round(osrmRoute.duration),
      hazards: routeHazards,
      geometry: osrmRoute.geometry,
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
