import type { Route, TravelMode, SafetyAnalysis } from '@/lib/types'
import { generateSafetyAnalysis } from '@/lib/safety-engine'

// Generate a detailed fallback analysis when AI is not available
function generateFallbackAnalysis(analysis: SafetyAnalysis, mode: TravelMode): string {
  const riskLevel = analysis.risk_level
  const opening = riskLevel === 'low' 
    ? "Good news! This route has a strong safety profile."
    : riskLevel === 'moderate'
    ? "This route requires some caution."
    : "Please be extra careful on this route."

  let hazardText = ''
  if (analysis.hazard_breakdown.length > 0) {
    const topHazards = analysis.hazard_breakdown.slice(0, 3)
    hazardText = `\n\n**Key Hazards to Watch:**\n${topHazards.map(h => 
      `• ${h.type.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}: ${h.count} location(s), -${h.total_penalty} points`
    ).join('\n')}`
  } else {
    hazardText = '\n\nNo significant hazards detected on this route.'
  }

  const modeAdvice = mode === 'walking' 
    ? '\n\n**Pedestrian Tips:** Stay on sidewalks, use crosswalks, and remain visible to drivers.'
    : mode === 'biking'
    ? '\n\n**Cycling Tips:** Use bike lanes where available, stay visible, and watch for opening car doors.'
    : '\n\n**Driving Tips:** Follow speed limits, watch for pedestrians, and stay alert in congested areas.'

  const recommendations = analysis.recommendations.length > 0
    ? `\n\n**Safety Recommendations:**\n${analysis.recommendations.slice(0, 3).map(r => `• ${r}`).join('\n')}`
    : ''

  const conclusion = riskLevel === 'low'
    ? '\n\n**Overall:** Proceed with confidence. This is a relatively safe route with minimal hazards.'
    : riskLevel === 'moderate'
    ? '\n\n**Overall:** Use standard caution. Be aware of the hazards noted above and stay alert.'
    : '\n\n**Overall:** Consider alternative routes if available, or travel during daylight hours for better visibility.'

  return `${opening} Your safety score is **${analysis.overall_score}/100**.${hazardText}${recommendations}${modeAdvice}${conclusion}`
}

export async function POST(request: Request) {
  try {
    const { route, mode }: { route: Route; mode: TravelMode } = await request.json()
    
    // Generate structured safety analysis
    const analysis: SafetyAnalysis = generateSafetyAnalysis(route, mode)

    // Return structured fallback analysis (works without AI Gateway)
    const fallbackText = generateFallbackAnalysis(analysis, mode)
    return new Response(fallbackText, {
      headers: { 'Content-Type': 'text/plain' }
    })
  } catch (error) {
    console.error('Error analyzing route:', error)
    return new Response(
      'Unable to analyze route. Please try again.',
      { status: 500, headers: { 'Content-Type': 'text/plain' } }
    )
  }
}
