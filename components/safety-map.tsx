'use client'

import { useRef, useCallback, useEffect } from 'react'
import Map, { Source, Layer, Marker, NavigationControl, type MapRef } from 'react-map-gl/mapbox'
import type { StreetSegment, Hazard, Route, Coordinates } from '@/lib/types'
import { getSafetyColor, getSafetyLevel } from '@/lib/types'
import { AlertTriangle, Construction, Lightbulb, Car, Users } from 'lucide-react'
import 'mapbox-gl/dist/mapbox-gl.css'

interface SafetyMapProps {
  segments: StreetSegment[]
  hazards: Hazard[]
  route: Route | null
  origin: Coordinates | null
  destination: Coordinates | null
  onMapClick?: (coords: Coordinates) => void
}

const MAPBOX_TOKEN = process.env.NEXT_PUBLIC_MAPBOX_TOKEN || 'pk.eyJ1IjoibWFwYm94IiwiYSI6ImNpejY4M29iazA2Z2gycXA4N2pmbDZmangifQ.-g_vE53SD2WrJ6tFX7QHmA'

// SF center coordinates
const SF_CENTER = { lng: -122.4194, lat: 37.7749 }

export function SafetyMap({
  segments,
  hazards,
  route,
  origin,
  destination,
  onMapClick,
}: SafetyMapProps) {
  const mapRef = useRef<MapRef>(null)

  // Convert segments to GeoJSON for visualization
  const segmentsGeoJSON = {
    type: 'FeatureCollection' as const,
    features: segments.map(segment => ({
      type: 'Feature' as const,
      properties: {
        id: segment.id,
        name: segment.name,
        safety_score: segment.base_safety_score,
        color: getSafetyColor(segment.base_safety_score),
      },
      geometry: segment.geometry,
    })),
  }

  // Convert route to GeoJSON
  const routeGeoJSON = route ? {
    type: 'FeatureCollection' as const,
    features: [{
      type: 'Feature' as const,
      properties: {
        safety_score: route.total_safety_score,
      },
      geometry: route.geometry,
    }],
  } : null

  const handleMapClick = useCallback((event: { lngLat: { lng: number; lat: number } }) => {
    if (onMapClick) {
      onMapClick({ lng: event.lngLat.lng, lat: event.lngLat.lat })
    }
  }, [onMapClick])

  // Fit bounds when route changes
  useEffect(() => {
    if (route && mapRef.current && route.geometry.coordinates.length > 0) {
      const coords = route.geometry.coordinates as [number, number][]
      const lngs = coords.map(c => c[0])
      const lats = coords.map(c => c[1])
      
      mapRef.current.fitBounds(
        [
          [Math.min(...lngs), Math.min(...lats)],
          [Math.max(...lngs), Math.max(...lats)],
        ],
        { padding: 100, duration: 1000 }
      )
    }
  }, [route])

  const getHazardIcon = (type: string) => {
    switch (type) {
      case 'accident_history':
        return <Car className="size-4 text-safety-danger" />
      case 'construction':
        return <Construction className="size-4 text-safety-caution" />
      case 'broken_streetlight':
      case 'poor_lighting':
        return <Lightbulb className="size-4 text-safety-caution" />
      case 'crime_hotspot':
        return <AlertTriangle className="size-4 text-safety-danger" />
      default:
        return <Users className="size-4 text-muted-foreground" />
    }
  }

  return (
    <div className="relative h-full w-full">
      <Map
        ref={mapRef}
        mapboxAccessToken={MAPBOX_TOKEN}
        initialViewState={{
          longitude: SF_CENTER.lng,
          latitude: SF_CENTER.lat,
          zoom: 13,
        }}
        style={{ width: '100%', height: '100%' }}
        mapStyle="mapbox://styles/mapbox/dark-v11"
        onClick={handleMapClick}
        cursor="crosshair"
      >
        <NavigationControl position="bottom-right" />

        {/* Street segments layer */}
        <Source id="segments" type="geojson" data={segmentsGeoJSON}>
          <Layer
            id="segments-line"
            type="line"
            paint={{
              'line-color': ['get', 'color'],
              'line-width': 4,
              'line-opacity': 0.7,
            }}
          />
        </Source>

        {/* Route layer */}
        {routeGeoJSON && (
          <Source id="route" type="geojson" data={routeGeoJSON}>
            <Layer
              id="route-line-glow"
              type="line"
              paint={{
                'line-color': getSafetyColor(route!.total_safety_score),
                'line-width': 12,
                'line-opacity': 0.3,
                'line-blur': 4,
              }}
            />
            <Layer
              id="route-line"
              type="line"
              paint={{
                'line-color': getSafetyColor(route!.total_safety_score),
                'line-width': 5,
                'line-opacity': 1,
              }}
            />
          </Source>
        )}

        {/* Hazard markers */}
        {hazards.map(hazard => (
          <Marker
            key={hazard.id}
            longitude={hazard.location.lng}
            latitude={hazard.location.lat}
            anchor="center"
          >
            <div 
              className="flex items-center justify-center size-7 rounded-full bg-card border-2 border-border shadow-lg cursor-pointer hover:scale-110 transition-transform"
              title={hazard.description}
            >
              {getHazardIcon(hazard.hazard_type)}
            </div>
          </Marker>
        ))}

        {/* Origin marker */}
        {origin && (
          <Marker longitude={origin.lng} latitude={origin.lat} anchor="bottom">
            <div className="flex flex-col items-center">
              <div className="size-4 rounded-full bg-primary border-2 border-primary-foreground shadow-lg" />
              <div className="mt-1 px-2 py-0.5 rounded bg-card text-xs font-medium shadow">
                Start
              </div>
            </div>
          </Marker>
        )}

        {/* Destination marker */}
        {destination && (
          <Marker longitude={destination.lng} latitude={destination.lat} anchor="bottom">
            <div className="flex flex-col items-center">
              <div className="size-4 rounded-full bg-safety-safe border-2 border-primary-foreground shadow-lg" />
              <div className="mt-1 px-2 py-0.5 rounded bg-card text-xs font-medium shadow">
                End
              </div>
            </div>
          </Marker>
        )}
      </Map>

      {/* Map legend */}
      <div className="absolute bottom-4 left-4 bg-card/90 backdrop-blur-sm rounded-lg p-3 border shadow-lg">
        <div className="text-xs font-medium mb-2 text-muted-foreground">Safety Legend</div>
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <div className="w-4 h-1 rounded bg-safety-safe" />
            <span className="text-xs">Safe (75-100)</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-4 h-1 rounded bg-safety-caution" />
            <span className="text-xs">Caution (50-74)</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-4 h-1 rounded bg-safety-danger" />
            <span className="text-xs">Danger (0-49)</span>
          </div>
        </div>
      </div>
    </div>
  )
}
