import { NextResponse } from 'next/server'
import { getStreetSegments, getActiveHazards } from '@/lib/data'
import { generateDemoRoute } from '@/lib/safety-engine'
import type { RouteRequest } from '@/lib/types'

export async function POST(request: Request) {
  try {
    const body: RouteRequest = await request.json()
    const { origin, destination, travel_mode, route_type } = body

    const [segments, hazards] = await Promise.all([
      getStreetSegments(),
      getActiveHazards(),
    ])

    const route = generateDemoRoute(
      origin,
      destination,
      segments,
      hazards,
      travel_mode,
      route_type
    )

    return NextResponse.json({ route })
  } catch (error) {
    console.error('Error generating route:', error)
    return NextResponse.json(
      { error: 'Failed to generate route' },
      { status: 500 }
    )
  }
}
