'use client'

import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { 
  Car, 
  Bike, 
  Footprints, 
  Shield, 
  Gauge, 
  Navigation,
  MapPin,
  ArrowRight,
  Loader2
} from 'lucide-react'
import type { TravelMode, RouteType, Coordinates } from '@/lib/types'
import { SF_LOCATIONS } from '@/lib/types'
import { cn } from '@/lib/utils'

interface RoutePanelProps {
  origin: Coordinates | null
  destination: Coordinates | null
  travelMode: TravelMode
  routeType: RouteType
  isLoading: boolean
  onOriginChange: (coords: Coordinates | null, name?: string) => void
  onDestinationChange: (coords: Coordinates | null, name?: string) => void
  onTravelModeChange: (mode: TravelMode) => void
  onRouteTypeChange: (type: RouteType) => void
  onCalculateRoute: () => void
  originName?: string
  destinationName?: string
}

export function RoutePanel({
  origin,
  destination,
  travelMode,
  routeType,
  isLoading,
  onOriginChange,
  onDestinationChange,
  onTravelModeChange,
  onRouteTypeChange,
  onCalculateRoute,
  originName,
  destinationName,
}: RoutePanelProps) {
  const [showOriginDropdown, setShowOriginDropdown] = useState(false)
  const [showDestDropdown, setShowDestDropdown] = useState(false)

  const travelModes: { mode: TravelMode; icon: typeof Car; label: string }[] = [
    { mode: 'driving', icon: Car, label: 'Drive' },
    { mode: 'biking', icon: Bike, label: 'Bike' },
    { mode: 'walking', icon: Footprints, label: 'Walk' },
  ]

  const routeTypes: { type: RouteType; icon: typeof Shield; label: string; description: string }[] = [
    { type: 'safest', icon: Shield, label: 'Safest', description: 'Prioritize safety over distance' },
    { type: 'balanced', icon: Gauge, label: 'Balanced', description: 'Balance safety & distance' },
    { type: 'shortest', icon: Navigation, label: 'Shortest', description: 'Shortest path on real streets' },
  ]

  const locationEntries = Object.entries(SF_LOCATIONS)

  return (
    <Card className="w-80 bg-card/95 backdrop-blur-sm border-border shadow-2xl">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-lg">
          <Navigation className="size-5 text-primary" />
          <span>Plan Your Route</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Origin Input */}
        <div className="space-y-2">
          <label className="text-sm font-medium text-muted-foreground flex items-center gap-1.5">
            <MapPin className="size-3.5" />
            Starting Point
          </label>
          <div className="relative">
            <Input
              placeholder="Select or click on map"
              value={originName || ''}
              onFocus={() => setShowOriginDropdown(true)}
              onBlur={() => setTimeout(() => setShowOriginDropdown(false), 200)}
              readOnly
              className="cursor-pointer bg-secondary/50"
            />
            {showOriginDropdown && (
              <div className="absolute z-50 w-full mt-1 bg-popover border rounded-lg shadow-lg max-h-48 overflow-auto">
                {locationEntries.map(([name, coords]) => (
                  <button
                    key={name}
                    className="w-full px-3 py-2 text-left text-sm hover:bg-accent transition-colors"
                    onMouseDown={() => {
                      onOriginChange(coords, name)
                      setShowOriginDropdown(false)
                    }}
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Destination Input */}
        <div className="space-y-2">
          <label className="text-sm font-medium text-muted-foreground flex items-center gap-1.5">
            <MapPin className="size-3.5 text-safety-safe" />
            Destination
          </label>
          <div className="relative">
            <Input
              placeholder="Select or click on map"
              value={destinationName || ''}
              onFocus={() => setShowDestDropdown(true)}
              onBlur={() => setTimeout(() => setShowDestDropdown(false), 200)}
              readOnly
              className="cursor-pointer bg-secondary/50"
            />
            {showDestDropdown && (
              <div className="absolute z-50 w-full mt-1 bg-popover border rounded-lg shadow-lg max-h-48 overflow-auto">
                {locationEntries.map(([name, coords]) => (
                  <button
                    key={name}
                    className="w-full px-3 py-2 text-left text-sm hover:bg-accent transition-colors"
                    onMouseDown={() => {
                      onDestinationChange(coords, name)
                      setShowDestDropdown(false)
                    }}
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Travel Mode */}
        <div className="space-y-2">
          <label className="text-sm font-medium text-muted-foreground">Travel Mode</label>
          <div className="flex gap-1">
            {travelModes.map(({ mode, icon: Icon, label }) => (
              <Button
                key={mode}
                variant={travelMode === mode ? 'default' : 'secondary'}
                size="sm"
                className={cn(
                  'flex-1',
                  travelMode === mode && 'bg-primary text-primary-foreground'
                )}
                onClick={() => onTravelModeChange(mode)}
              >
                <Icon className="size-4" />
                <span className="sr-only md:not-sr-only md:ml-1">{label}</span>
              </Button>
            ))}
          </div>
        </div>

        {/* Route Type */}
        <div className="space-y-2">
          <label className="text-sm font-medium text-muted-foreground">Route Priority</label>
          <div className="space-y-1.5">
            {routeTypes.map(({ type, icon: Icon, label, description }) => (
              <button
                key={type}
                className={cn(
                  'w-full flex items-center gap-3 p-2.5 rounded-lg border transition-all text-left',
                  routeType === type
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-secondary/30 text-muted-foreground hover:bg-secondary/50'
                )}
                onClick={() => onRouteTypeChange(type)}
              >
                <Icon className={cn(
                  'size-4',
                  routeType === type ? 'text-primary' : 'text-muted-foreground'
                )} />
                <div>
                  <div className="text-sm font-medium">{label}</div>
                  <div className="text-xs opacity-70">{description}</div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Calculate Button */}
        <Button
          className="w-full"
          size="lg"
          onClick={onCalculateRoute}
          disabled={!origin || !destination || isLoading}
        >
          {isLoading ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              Analyzing...
            </>
          ) : (
            <>
              Calculate Safe Route
              <ArrowRight className="size-4" />
            </>
          )}
        </Button>

        {/* Instructions */}
        {(!origin || !destination) && (
          <p className="text-xs text-muted-foreground text-center">
            Select locations from the dropdowns or click on the map
          </p>
        )}
      </CardContent>
    </Card>
  )
}
