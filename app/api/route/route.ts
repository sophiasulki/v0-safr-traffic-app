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

    // Always get the direct route first as baseline
    const directRoute = await getOSRMRoute(origin, destination, travel_mode, [])
    
    if (!directRoute) {
      return NextResponse.json(
        { error: 'Could not calculate route. Please try different locations.' },
        { status: 400 }
      )
    }

    // Find hazards along the direct route
    const directRouteHazards = findHazardsAlongRoute(directRoute.geometry, hazards, 150)
    const directRouteScore = calculateRouteScoreFromHazards(directRouteHazards, travel_mode)

    // For safest/balanced, try to find a better route with avoidance waypoints
    let finalRoute = directRoute
    let routeHazards = directRouteHazards

    console.log(`[v0] Route type: ${route_type}`)
    console.log(`[v0] Direct route score: ${directRouteScore}, hazards: ${directRouteHazards.length}`)

    if (route_type === 'safest' || route_type === 'balanced') {
      const avoidanceHazards = route_type === 'balanced' 
        ? hazards.filter(h => h.severity === 'critical')
        : hazards

      console.log(`[v0] Total hazards: ${hazards.length}, avoidance hazards: ${avoidanceHazards.length}`)
      
      const waypoints = calculateAvoidanceWaypoints(origin, destination, avoidanceHazards, travel_mode)
      
      console.log(`[v0] Generated ${waypoints.length} avoidance waypoints`)
      
      if (waypoints.length > 0) {
        const safeRoute = await getOSRMRoute(origin, destination, travel_mode, waypoints)
        
        if (safeRoute) {
          // Find hazards along the safe route
          const safeRouteHazards = findHazardsAlongRoute(safeRoute.geometry, hazards, 150)
          const safeRouteScore = calculateRouteScoreFromHazards(safeRouteHazards, travel_mode)
          
          console.log(`[v0] Safe route score: ${safeRouteScore}, hazards: ${safeRouteHazards.length}`)
          console.log(`[v0] Direct distance: ${directRoute.distance}m, Safe distance: ${safeRoute.distance}m`)
          
          // Only use the safe route if it's ACTUALLY safer
          // Also check that the detour isn't excessive (max 50% longer)
          const maxAllowedDistance = directRoute.distance * 1.5
          
          if (safeRouteScore > directRouteScore && safeRoute.distance <= maxAllowedDistance) {
            console.log(`[v0] Using SAFE route (better score)`)
            finalRoute = safeRoute
            routeHazards = safeRouteHazards
          } else {
            console.log(`[v0] Keeping DIRECT route (safe route not better: score ${safeRouteScore} vs ${directRouteScore}, distance ${safeRoute.distance} vs max ${maxAllowedDistance})`)
          }
        }
      } else {
        console.log(`[v0] No waypoints generated - no dangerous hazards near path`)
      }
    }
    // For 'fastest', we already have the direct route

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
