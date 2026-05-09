'use client'

import { useState, useEffect } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import type { Route, TravelMode } from '@/lib/types'
import { getSafetyLevel } from '@/lib/types'
import { 
  Sparkles, 
  X, 
  Shield, 
  AlertTriangle, 
  Lightbulb,
  Loader2,
  RefreshCw
} from 'lucide-react'
import { cn } from '@/lib/utils'
import ReactMarkdown from 'react-markdown'

interface AIAnalysisPanelProps {
  route: Route
  mode: TravelMode
  isOpen: boolean
  onClose: () => void
}

export function AIAnalysisPanel({ route, mode, isOpen, onClose }: AIAnalysisPanelProps) {
  const [analysis, setAnalysis] = useState<string>('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchAnalysis = async () => {
    setIsLoading(true)
    setError(null)
    setAnalysis('')

    try {
      const response = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ route, mode }),
      })

      if (!response.ok) {
        throw new Error('Failed to analyze route')
      }

      const reader = response.body?.getReader()
      if (!reader) throw new Error('No response body')

      const decoder = new TextDecoder()
      let result = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        result += decoder.decode(value, { stream: true })
        setAnalysis(result)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error')
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    if (isOpen && !analysis) {
      fetchAnalysis()
    }
  }, [isOpen])

  // Reset analysis when route changes
  useEffect(() => {
    setAnalysis('')
  }, [route.id])

  const safetyLevel = getSafetyLevel(route.total_safety_score)

  if (!isOpen) return null

  return (
    <div className="fixed inset-y-0 right-0 w-96 z-50 animate-in slide-in-from-right duration-300">
      <Card className="h-full rounded-none border-l bg-card/98 backdrop-blur-md shadow-2xl flex flex-col">
        <CardHeader className="flex-shrink-0 border-b">
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="size-5 text-primary" />
              AI Safety Analysis
            </CardTitle>
            <Button variant="ghost" size="icon-sm" onClick={onClose}>
              <X className="size-4" />
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex-1 overflow-auto p-4 space-y-4">
          {/* Safety Score Summary */}
          <div className={cn(
            'p-4 rounded-xl',
            safetyLevel === 'safe' && 'bg-safety-safe-bg border border-safety-safe/30',
            safetyLevel === 'caution' && 'bg-safety-caution-bg border border-safety-caution/30',
            safetyLevel === 'danger' && 'bg-safety-danger-bg border border-safety-danger/30',
          )}>
            <div className="flex items-center gap-3">
              <div className={cn(
                'size-10 rounded-full flex items-center justify-center',
                safetyLevel === 'safe' && 'bg-safety-safe',
                safetyLevel === 'caution' && 'bg-safety-caution',
                safetyLevel === 'danger' && 'bg-safety-danger',
              )}>
                <Shield className="size-5 text-primary-foreground" />
              </div>
              <div>
                <div className="text-2xl font-bold">{route.total_safety_score}/100</div>
                <div className={cn(
                  'text-sm font-medium capitalize',
                  safetyLevel === 'safe' && 'text-safety-safe',
                  safetyLevel === 'caution' && 'text-safety-caution',
                  safetyLevel === 'danger' && 'text-safety-danger',
                )}>
                  {safetyLevel === 'safe' ? 'Low Risk' : safetyLevel === 'caution' ? 'Moderate Risk' : 'High Risk'}
                </div>
              </div>
            </div>
          </div>

          {/* Hazard Summary */}
          {route.hazards.length > 0 && (
            <div className="p-4 rounded-xl bg-secondary/30 border">
              <div className="flex items-center gap-2 mb-3">
                <AlertTriangle className="size-4 text-safety-caution" />
                <span className="font-medium text-sm">Hazards Detected</span>
              </div>
              <div className="space-y-2">
                {Object.entries(
                  route.hazards.reduce<Record<string, number>>((acc, h) => {
                    const type = h.hazard_type.replace(/_/g, ' ')
                    acc[type] = (acc[type] || 0) + 1
                    return acc
                  }, {})
                ).map(([type, count]) => (
                  <div key={type} className="flex items-center justify-between text-sm">
                    <span className="capitalize text-muted-foreground">{type}</span>
                    <span className="font-medium">{count}x</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* AI Analysis */}
          <div className="p-4 rounded-xl bg-primary/5 border border-primary/20">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Lightbulb className="size-4 text-primary" />
                <span className="font-medium text-sm">AI Insights</span>
              </div>
              {analysis && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={fetchAnalysis}
                  disabled={isLoading}
                >
                  <RefreshCw className={cn('size-3.5', isLoading && 'animate-spin')} />
                </Button>
              )}
            </div>

            {isLoading && !analysis && (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="size-6 animate-spin text-primary" />
              </div>
            )}

            {error && (
              <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-lg">
                {error}
                <Button
                  variant="link"
                  size="sm"
                  onClick={fetchAnalysis}
                  className="ml-2 text-destructive"
                >
                  Retry
                </Button>
              </div>
            )}

            {analysis && (
              <div className="prose prose-sm max-w-none prose-headings:text-foreground prose-headings:font-semibold prose-headings:mt-4 prose-headings:mb-2 prose-p:text-foreground/90 prose-p:leading-relaxed prose-p:my-2 prose-strong:text-foreground prose-strong:font-semibold prose-ul:my-2 prose-ul:pl-5 prose-ul:list-disc prose-ul:text-foreground/90 prose-ol:my-2 prose-ol:pl-5 prose-ol:list-decimal prose-ol:text-foreground/90 prose-li:my-1 prose-li:pl-1 prose-li:marker:text-primary">
                <ReactMarkdown>
                  {analysis}
                </ReactMarkdown>
                {isLoading && (
                  <span className="inline-block w-2 h-4 bg-primary/50 animate-pulse ml-0.5" />
                )}
              </div>
            )}
          </div>

          {/* Route Details */}
          <div className="p-4 rounded-xl bg-secondary/30 border">
            <div className="text-sm font-medium mb-3">Route Details</div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <div className="text-muted-foreground">Distance</div>
                <div className="font-medium">
                  {route.distance_meters < 1000 
                    ? `${route.distance_meters}m` 
                    : `${(route.distance_meters / 1000).toFixed(1)} km`}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Duration</div>
                <div className="font-medium">
                  {Math.round(route.duration_seconds / 60)} min
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Segments</div>
                <div className="font-medium">{route.segments.length}</div>
              </div>
              <div>
                <div className="text-muted-foreground">Travel Mode</div>
                <div className="font-medium capitalize">{mode}</div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
