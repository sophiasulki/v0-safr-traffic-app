import { NextResponse } from 'next/server'
import { getStreetSegments, getActiveHazards } from '@/lib/data'

export async function GET() {
  try {
    const [segments, hazards] = await Promise.all([
      getStreetSegments(),
      getActiveHazards(),
    ])

    return NextResponse.json({ segments, hazards })
  } catch (error) {
    console.error('Error fetching segments:', error)
    return NextResponse.json(
      { error: 'Failed to fetch segments' },
      { status: 500 }
    )
  }
}
