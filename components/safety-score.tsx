'use client'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import type { Route, TravelMode } from '@/lib/types'
import { getSafetyLevel } from '@/lib/types'
import { Shield, Clock, MapPin, AlertTriangle, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

interface SafetyScoreProps {
  route: Route
  mode: TravelMode
  onViewAnalysis: () => void
}

export function SafetyScore({ route, mode, onViewAnalysis }: SafetyScoreProps) {
  const safetyLevel = getSafetyLevel(route.total_safety_score)
  
  const formatDuration = (seconds: number): string => {
    if (seconds < 60) return `${seconds}s`
    const minutes = Math.round(seconds / 60)
    if (minutes < 60) return `${minutes} min`
    const hours = Math.floor(minutes / 60)
    const remainingMins = minutes % 60
    return `${hours}h ${remainingMins}m`
  }

  const formatDistance = (meters: number): string => {
    if (meters < 1000) return `${meters}m`
    return `${(meters / 1000).toFixed(1)} km`
  }

  return (
    <Card className="bg-card/95 backdrop-blur-sm border-border shadow-2xl overflow-hidden">
      {/* Safety Score Header */}
      <div className={cn(
        'p-4',
        safetyLevel === 'safe' && 'bg-safety-safe-bg',
        safetyLevel === 'caution' && 'bg-safety-caution-bg',
        safetyLevel === 'danger' && 'bg-safety-danger-bg',
      )}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className={cn(
              'flex items-center justify-center size-12 rounded-full',
              safetyLevel === 'safe' && 'bg-safety-safe text-primary-foreground',
              safetyLevel === 'caution' && 'bg-safety-caution text-primary-foreground',
              safetyLevel === 'danger' && 'bg-safety-danger text-primary-foreground',
            )}>
              <Shield className="size-6" />
            </div>
            <div>
              <div className="text-3xl font-bold">{route.total_safety_score}</div>
              <div className={cn(
                'text-sm font-medium capitalize',
                safetyLevel === 'safe' && 'text-safety-safe',
                safetyLevel === 'caution' && 'text-safety-caution',
                safetyLevel === 'danger' && 'text-safety-danger',
              )}>
                {safetyLevel === 'safe' ? 'Safe Route' : safetyLevel === 'caution' ? 'Use Caution' : 'High Risk'}
              </div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-lg font-semibold">{formatDuration(route.duration_seconds)}</div>
            <div className="text-sm text-muted-foreground">{formatDistance(route.distance_meters)}</div>
          </div>
        </div>
      </div>

      <CardContent className="p-4 space-y-4">
        {/* Route Stats */}
        <div className="grid grid-cols-3 gap-3">
          <div className="text-center p-2 rounded-lg bg-secondary/50">
            <div className="text-lg font-semibold">{route.segments.length}</div>
            <div className="text-xs text-muted-foreground">Segments</div>
          </div>
          <div className="text-center p-2 rounded-lg bg-secondary/50">
            <div className="text-lg font-semibold">{route.hazards.length}</div>
            <div className="text-xs text-muted-foreground">Hazards</div>
          </div>
          <div className="text-center p-2 rounded-lg bg-secondary/50">
            <div className="text-lg font-semibold capitalize">{mode}</div>
            <div className="text-xs text-muted-foreground">Mode</div>
          </div>
        </div>

        {/* Hazard Preview */}
        {route.hazards.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <AlertTriangle className="size-4" />
              Active Hazards
            </div>
            <div className="space-y-1.5">
              {route.hazards.slice(0, 3).map(hazard => (
                <div 
                  key={hazard.id}
                  className="flex items-center justify-between p-2 rounded-lg bg-secondary/30"
                >
                  <span className="text-sm capitalize">
                    {hazard.hazard_type.replace(/_/g, ' ')}
                  </span>
                  <span className={cn(
                    'text-xs px-2 py-0.5 rounded-full font-medium',
                    hazard.severity === 'critical' && 'bg-safety-danger/20 text-safety-danger',
                    hazard.severity === 'high' && 'bg-safety-danger/15 text-safety-danger',
                    hazard.severity === 'moderate' && 'bg-safety-caution/20 text-safety-caution',
                    hazard.severity === 'low' && 'bg-muted text-muted-foreground',
                  )}>
                    {hazard.severity}
                  </span>
                </div>
              ))}
              {route.hazards.length > 3 && (
                <div className="text-xs text-muted-foreground text-center">
                  +{route.hazards.length - 3} more hazards
                </div>
              )}
            </div>
          </div>
        )}

        {/* View Analysis Button */}
        <button
          onClick={onViewAnalysis}
          className="w-full flex items-center justify-between p-3 rounded-lg bg-primary/10 hover:bg-primary/20 transition-colors group"
        >
          <span className="text-sm font-medium text-primary">View AI Safety Analysis</span>
          <ChevronRight className="size-4 text-primary group-hover:translate-x-1 transition-transform" />
        </button>
      </CardContent>
    </Card>
  )
}
