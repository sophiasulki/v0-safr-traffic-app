import { streamText } from 'ai'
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
    hazardText = `\n\nKey Hazards to Watch:\n${topHazards.map(h => 
      `- ${h.type.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}: ${h.count} location(s) affecting your safety score by -${h.total_penalty} points`
    ).join('\n')}`
  } else {
    hazardText = '\n\nNo significant hazards detected on this route.'
  }

  const modeAdvice = mode === 'walking' 
    ? 'As a pedestrian, stay on sidewalks and use crosswalks.'
    : mode === 'biking'
    ? 'Look for bike lanes where available and stay visible.'
    : 'Follow speed limits and watch for pedestrians.'

  const recommendations = analysis.recommendations.length > 0
    ? `\n\nSafety Tips:\n${analysis.recommendations.slice(0, 3).map(r => `- ${r}`).join('\n')}`
    : ''

  const conclusion = riskLevel === 'low'
    ? '\n\nOverall: Proceed with confidence. This is a relatively safe route.'
    : riskLevel === 'moderate'
    ? '\n\nOverall: Use standard caution. Be aware of the hazards noted above.'
    : '\n\nOverall: Consider alternative routes if available, or travel during daylight hours.'

  return `${opening} Your safety score is ${analysis.overall_score}/100.${hazardText}${recommendations}\n\n${modeAdvice}${conclusion}`
}

export async function POST(request: Request) {
  try {
    const { route, mode }: { route: Route; mode: TravelMode } = await request.json()
    
    // Generate structured safety analysis
    const analysis: SafetyAnalysis = generateSafetyAnalysis(route, mode)

    // Check if AI Gateway is configured (requires credit card on Vercel)
    const useAI = process.env.AI_GATEWAY_ENABLED === 'true'

    if (useAI) {
      try {
        const prompt = `You are SAFR, an AI-powered navigation safety assistant. Analyze this route and provide a helpful, conversational safety briefing.

Route Safety Data:
- Overall Safety Score: ${analysis.overall_score}/100 (${analysis.risk_level} risk)
- Travel Mode: ${mode}
- Distance: ${(route.distance_meters / 1000).toFixed(1)} km
- Estimated Duration: ${Math.round(route.duration_seconds / 60)} minutes
- Number of Hazards: ${route.hazards.length}

Hazard Breakdown:
${analysis.hazard_breakdown.map(h => `- ${h.type}: ${h.count} occurrence(s), -${h.total_penalty} points`).join('\n')}

Pre-generated Summary: ${analysis.summary}

Recommendations:
${analysis.recommendations.map(r => `- ${r}`).join('\n')}

Please provide:
1. A brief, friendly safety assessment (2-3 sentences)
2. Key hazards to watch for with specific locations if available
3. Top 2-3 actionable safety tips for this specific route and travel mode
4. An overall recommendation (proceed with confidence / use caution / consider alternatives)

Keep the tone helpful and reassuring, not alarmist. Use clear, direct language.`

        const result = streamText({
          model: 'openai/gpt-4o-mini',
          prompt,
          maxTokens: 500,
        })

        return result.toTextStreamResponse()
      } catch {
        // AI failed - fall through to structured analysis
      }
    }

    // Return structured fallback analysis (works without AI)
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
