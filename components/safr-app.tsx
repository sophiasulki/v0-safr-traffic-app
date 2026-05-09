'use client'

import { useState, useCallback } from 'react'
import useSWR from 'swr'
import { SafetyMap } from './safety-map'
import { RoutePanel } from './route-panel'
import { SafetyScore } from './safety-score'
import { AIAnalysisPanel } from './ai-analysis-panel'
import type { 
  StreetSegment, 
  Hazard, 
  Route, 
  TravelMode, 
  RouteType, 
  Coordinates 
} from '@/lib/types'
import { Shield, Loader2 } from 'lucide-react'

const fetcher = (url: string) => fetch(url).then(res => res.json())

export function SAFRApp() {
  // Route planning state
  const [origin, setOrigin] = useState<Coordinates | null>(null)
  const [destination, setDestination] = useState<Coordinates | null>(null)
  const [originName, setOriginName] = useState<string>('')
  const [destinationName, setDestinationName] = useState<string>('')
  const [travelMode, setTravelMode] = useState<TravelMode>('driving')
  const [routeType, setRouteType] = useState<RouteType>('safest')
  
  // Route result state
  const [route, setRoute] = useState<Route | null>(null)
  const [isCalculating, setIsCalculating] = useState(false)
  const [showAnalysis, setShowAnalysis] = useState(false)
  
  // Click mode for map
  const [clickMode, setClickMode] = useState<'origin' | 'destination'>('origin')

  // Fetch segments and hazards
  const { data, isLoading } = useSWR<{ 
    segments: StreetSegment[]
    hazards: Hazard[] 
  }>('/api/segments', fetcher)

  const segments = data?.segments || []
  const hazards = data?.hazards || []

  const handleOriginChange = useCallback((coords: Coordinates | null, name?: string) => {
    setOrigin(coords)
    setOriginName(name || `${coords?.lat.toFixed(4)}, ${coords?.lng.toFixed(4)}`)
    setClickMode('destination')
    setRoute(null)
  }, [])

  const handleDestinationChange = useCallback((coords: Coordinates | null, name?: string) => {
    setDestination(coords)
    setDestinationName(name || `${coords?.lat.toFixed(4)}, ${coords?.lng.toFixed(4)}`)
    setRoute(null)
  }, [])

  const handleMapClick = useCallback((coords: Coordinates) => {
    if (clickMode === 'origin') {
      handleOriginChange(coords)
    } else {
      handleDestinationChange(coords)
      setClickMode('origin')
    }
  }, [clickMode, handleOriginChange, handleDestinationChange])

  const calculateRoute = useCallback(async () => {
    if (!origin || !destination) return

    setIsCalculating(true)
    try {
      const response = await fetch('/api/route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          origin,
          destination,
          travel_mode: travelMode,
          route_type: routeType,
        }),
      })

      const data = await response.json()
      if (data.route) {
        setRoute(data.route)
      }
    } catch (error) {
      console.error('Error calculating route:', error)
    } finally {
      setIsCalculating(false)
    }
  }, [origin, destination, travelMode, routeType])

  return (
    <div className="relative h-screen w-screen overflow-hidden">
      {/* Header */}
      <header className="absolute top-0 left-0 right-0 z-30 pointer-events-none">
        <div className="flex items-center justify-between p-4">
          <div className="flex items-center gap-2 pointer-events-auto">
            <div className="flex items-center justify-center size-10 rounded-xl bg-primary">
              <Shield className="size-5 text-primary-foreground" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">SAFR</h1>
              <p className="text-xs text-muted-foreground">AI-Powered Navigation Safety</p>
            </div>
          </div>
        </div>
      </header>

      {/* Map */}
      <div className="absolute inset-0">
        {isLoading ? (
          <div className="h-full w-full flex items-center justify-center bg-background">
            <div className="flex flex-col items-center gap-3">
              <Loader2 className="size-8 animate-spin text-primary" />
              <p className="text-sm text-muted-foreground">Loading safety data...</p>
            </div>
          </div>
        ) : (
          <SafetyMap
            segments={segments}
            hazards={hazards}
            route={route}
            origin={origin}
            destination={destination}
            onMapClick={handleMapClick}
          />
        )}
      </div>

      {/* Route Planning Panel */}
      <div className="absolute top-20 left-4 z-20">
        <RoutePanel
          origin={origin}
          destination={destination}
          travelMode={travelMode}
          routeType={routeType}
          isLoading={isCalculating}
          onOriginChange={handleOriginChange}
          onDestinationChange={handleDestinationChange}
          onTravelModeChange={setTravelMode}
          onRouteTypeChange={setRouteType}
          onCalculateRoute={calculateRoute}
          originName={originName}
          destinationName={destinationName}
        />
      </div>

      {/* Safety Score Card */}
      {route && (
        <div className="absolute top-20 right-4 z-20 w-80 animate-in slide-in-from-right duration-300">
          <SafetyScore
            route={route}
            mode={travelMode}
            onViewAnalysis={() => setShowAnalysis(true)}
          />
        </div>
      )}

      {/* AI Analysis Panel */}
      {route && (
        <AIAnalysisPanel
          route={route}
          mode={travelMode}
          isOpen={showAnalysis}
          onClose={() => setShowAnalysis(false)}
        />
      )}

      {/* Click mode indicator */}
      {!route && (
        <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-20 bg-card/90 backdrop-blur-sm px-4 py-2 rounded-full border shadow-lg">
          <p className="text-sm">
            Click map to set <span className="font-semibold text-primary">
              {clickMode === 'origin' ? 'starting point' : 'destination'}
            </span>
          </p>
        </div>
      )}
    </div>
  )
}
