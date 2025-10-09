import { NextRequest } from "next/server";
import { VertexAI } from "@google-cloud/vertexai";
import { GoogleAuth } from "google-auth-library";
import { GoogleGenAI } from "@google/genai";
import { formatPrivateKey } from "../../../lib/utils/formatter";
export const runtime = 'nodejs'

const CHALLENGE_PROMPT =
  "An internal stakeholder reports intermittent payment failures impacting priority clients; write a 150-word email to the business owner explaining impact, actions, and next steps.";
const SCORING_RUBRIC =
  "Score on Clarity (1-5), Technical Accuracy (1-5), and Empathy (1-5).";

function extractJsonFromString(input: string): string {
  const codeFenceMatch = input.match(/```[a-zA-Z]*\n([\s\S]*?)```/);
  if (codeFenceMatch && codeFenceMatch[1]) return codeFenceMatch[1].trim();
  const firstBrace = input.indexOf("{");
  const lastBrace = input.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    return input.substring(firstBrace, lastBrace + 1).trim();
  }
  return input.trim();
}

// Best-effort JSON repair for occasional model formatting issues
function tryParseJsonLoose(raw: string): any | null {
  // Normalize smart quotes
  let s = String(raw)
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'");
  // Remove trailing commas before } or ]
  s = s.replace(/,(\s*[}\]])/g, '$1');
  try {
    return JSON.parse(s);
  } catch {}
  // Convert single-quoted keys and values to double-quoted (conservatively)
  s = s
    // 'key': -> "key":
    .replace(/'([^'"\n]+)'\s*:/g, '"$1":')
    // : 'value' -> : "value"
    .replace(/:\s*'([^'"\n]*)'/g, ': "$1"');
  try {
    return JSON.parse(s);
  } catch {}
  return null;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const responseText: string | undefined = body?.response_text;
    const challengePromptOverride: string | undefined = body?.challenge_prompt;
    const rubricInput: any = body?.rubric;
    const industry: string | undefined = typeof body?.industry === 'string' ? body.industry : undefined;
    if (!responseText || typeof responseText !== "string") {
      return new Response(
        JSON.stringify({ error: "Missing or invalid response_text" }),
        {
          status: 400,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    const auth = new GoogleAuth({
      credentials: {
        type: process.env.GOOGLE_TYPE_VERTEX_AI || "",
        client_email: process.env.GOOGLE_CLIENT_EMAIL_VERTEX_AI || "",
        private_key: formatPrivateKey(
          process.env.GOOGLE_PRIVATE_KEY_VERTEX_AI || "",
        ),
        private_key_id: process.env.GOOGLE_PRIVATE_KEY_ID_VERTEX_AI || "",
        project_id: process.env.GOOGLE_PROJECT_ID_VERTEX_AI || "",
        client_id: process.env.GOOGLE_CLIENT_ID_VERTEX_AI || "",
        universe_domain: process.env.GOOGLE_UNIVERSE_DOMAIN_VERTEX_AI || "",
      },
      scopes: ["https://www.googleapis.com/auth/cloud-platform"],
    });

    const vertexUS = new VertexAI({
      project: process.env.GOOGLE_CLOUD_PROJECT || "",
      location: process.env.GOOGLE_CLOUD_LOCATION_US || "",
      googleAuthOptions: {
        credentials: auth.jsonContent!,
        scopes: ["https://www.googleapis.com/auth/cloud-platform"],
      },
    });
    
    const genaiVertexGlobal = new GoogleGenAI({
      vertexai: true,
      project: process.env.GOOGLE_CLOUD_PROJECT || "",
      location: process.env.GOOGLE_CLOUD_LOCATION_GLOBAL || "",
      googleAuthOptions: {
        credentials: auth.jsonContent!,
        scopes: ["https://www.googleapis.com/auth/cloud-platform"],
      },
    })

    // Build dynamic rubric
    type RubricDimension = { key: string; label?: string; description?: string };
    const defaultDimensions: RubricDimension[] = [
      { key: 'clarity', label: 'Clarity', description: 'Clear, concise, structured communication.' },
      { key: 'technical_accuracy', label: 'Technical Accuracy', description: 'Correct use of banking/tech ops concepts and actions.' },
      { key: 'empathy', label: 'Empathy', description: 'Acknowledges business impact and stakeholder concerns.' },
    ];
    const parsedDimensions: RubricDimension[] = Array.isArray(rubricInput?.dimensions)
      ? rubricInput.dimensions
          .map((d: any) => ({
            key: typeof d?.key === 'string' ? d.key.trim() : '',
            label: typeof d?.label === 'string' ? d.label.trim() : undefined,
            description: typeof d?.description === 'string' ? d.description.trim() : undefined,
          }))
          .filter((d: RubricDimension) => d.key.length > 0)
      : [];
    const dimensions: RubricDimension[] = parsedDimensions.length > 0 ? parsedDimensions : defaultDimensions;
    const weights: Record<string, number> | null = rubricInput && rubricInput.weights && typeof rubricInput.weights === 'object' ? rubricInput.weights as Record<string, number> : null;
    const successSignals: string[] = Array.isArray(rubricInput?.success_signals)
      ? rubricInput.success_signals.filter((s: any) => typeof s === 'string' && s.trim().length > 0)
      : [];

    // If success signals are provided, include a dedicated "signals" dimension unless already present
    const hasSignalsDimension = dimensions.some(d => d.key === 'signals')
    const includeSignalsDimension = successSignals.length > 0 && !hasSignalsDimension
    if (includeSignalsDimension) {
      dimensions.push({ key: 'signals', label: 'Success Signals', description: 'Coverage and incorporation of the provided success signals via concrete details and actions.' })
    }
    const dimensionKeys = dimensions.map(d => d.key);

    const rubricText = `Industry: ${industry || 'general'}\n\nScore each dimension on a 1-5 scale:\n${dimensions.map(d => `- ${d.label || d.key}: ${d.description || ''}`.trim()).join('\n')}${successSignals.length ? `\n\nSuccess signals (non-exhaustive):\n${successSignals.map(s => `- ${s}`).join('\n')}` : ''}${weights ? `\n\nWeighting for final score (sum to 1): ${JSON.stringify(weights)}` : ''}`;

    const systemPrompt =
      'You are an expert hiring assistant for technology operations and support roles in regulated banking environments. Evaluate the candidate\'s response to the challenge based on the rubric. Return subscores for each specified dimension (each 1-5), then compute a final score out of 100 using equal weighting unless weights are provided. If success signals are provided, include a dimension key named "signals" that reflects how well the response addresses those signals. Provide a brief, 2-sentence rationale. Additionally, return: (1) evidence: 2-4 short quotes/snippets from the candidate\'s response that justify your scoring, each tagged with its dimension key (including "signals" when applicable); (2) reasons: for each dimension, provide 1-2 concise bullets explaining the score. You MUST respond with ONLY a valid JSON object in the exact format: {"score": number, "rationale": "string", "subscores": {"<dimensionKey>": number}, "evidence": [{"quote": string, "dimension": "<dimensionKey>"}], "reasons": {"<dimensionKey>": string[]}}. Do not include any other text or markdown.';

    const userPrompt =
      `Challenge:\n${challengePromptOverride || CHALLENGE_PROMPT}\n\nRubric:\n${rubricText}\n\nInstructions:\n- Return subscores as integers 1-5 per dimension key (${dimensionKeys.join(', ')})\n- Return score as 0-100 (weighted if weights provided, otherwise equal weighting)\n- Provide evidence array: 2-4 succinct quotes from the response with a dimension tag (one of: ${dimensionKeys.join(', ')})\n- Provide reasons: 1-2 bullets per dimension explaining the score\n\nCandidate Response:\n${responseText}\n\nReturn only JSON with keys: score, rationale, subscores, evidence, reasons.`;

    const response = await genaiVertexGlobal.models.generateContent({
      model: process.env.GEMINI_2_5_MODEL || "gemini-2.0-flash-001",
      contents: [
        {
          role: "user",
          parts: [{ text: `SYSTEM:\n${systemPrompt}` }, { text: userPrompt }],
        },
      ],
    });

    const text = (response?.candidates?.[0]?.content?.parts || [])
      .map((p: { text?: string }) => p?.text || "")
      .join("\n");
    if (!text) {
      return new Response(
        JSON.stringify({ error: "No content returned from Gemini" }),
        {
          status: 502,
          headers: { "Content-Type": "application/json" },
        },
      );
    }

    const cleaned = extractJsonFromString(String(text));
    let parsed: any;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      const loose = tryParseJsonLoose(cleaned);
      if (loose) {
        parsed = loose;
      } else {
        return new Response(
          JSON.stringify({ error: "Failed to parse Gemini JSON", raw: text }),
          { status: 502, headers: { "Content-Type": "application/json" } },
        );
      }
    }

    const score = Number(parsed?.score);
    const rationale = typeof parsed?.rationale === "string" ? parsed.rationale : "";
    const subscores = parsed?.subscores && typeof parsed.subscores === 'object' ? parsed.subscores as Record<string, number> : null;
    const evidence = Array.isArray(parsed?.evidence) ? parsed.evidence : []
    const reasons = parsed?.reasons && typeof parsed.reasons === 'object' ? parsed.reasons : null
    if (!Number.isFinite(score) || rationale.length === 0) {
      return new Response(
        JSON.stringify({
          error: "Invalid response format from Gemini",
          parsed,
        }),
        { status: 502, headers: { "Content-Type": "application/json" } },
      );
    }

    // Backward-compatible direct fields, when present in subscores (map spaced keys too)
    function pickNum(obj: any, key: string): number | null {
      return obj && typeof obj[key] === 'number' ? Number(obj[key]) : null
    }
    const clarity = subscores ? (pickNum(subscores, 'clarity')) : null
    const technical_accuracy = subscores ? (pickNum(subscores, 'technical_accuracy') ?? pickNum(subscores, 'technical accuracy')) : null
    const empathy = subscores ? (pickNum(subscores, 'empathy')) : null
    // additional deterministic metrics from the raw candidate response
    const cleanedResponse = String(responseText || "").trim();
    const words = cleanedResponse.length ? cleanedResponse.split(/\s+/).filter(Boolean) : [];
    const word_count = words.length;
    const length_delta = word_count - 150;
    const within_target = word_count >= 130 && word_count <= 170;
    const has_greeting = /^(\s*)(hi|hello|hey|dear)\b/i.test(cleanedResponse);
    const has_cta = /(schedule|book|call|meet|demo|reply|respond|let\s+me\s+know|connect|talk|chat)/i.test(cleanedResponse);

    // Deterministic success signal coverage (robust matching)
    function normalizeText(s: string): string {
      return s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
    }
    const STOPWORDS = new Set(['the','a','an','and','or','but','if','then','else','for','of','on','in','to','with','by','at','from','as','is','are','be','been','was','were','it','this','that','these','those','we','you','they','i','our','your','their','about'])
    function tokenize(s: string): Set<string> {
      return new Set(normalizeText(s).split(' ').filter(w => w.length >= 4 && !STOPWORDS.has(w)))
    }
    const responseTokens = tokenize(cleanedResponse)
    const matchedSignals = successSignals.length
      ? successSignals.filter((sig) => {
          // 1) exact substring (case-insensitive) as strong signal
          const esc = sig.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          const re = new RegExp(esc, 'i')
          if (re.test(cleanedResponse)) return true
          // 2) token overlap heuristic
          const sigTokens = tokenize(sig)
          if (sigTokens.size === 0) return false
          let overlap = 0
          for (const t of sigTokens) { if (responseTokens.has(t)) overlap++ }
          const minNeeded = Math.max(2, Math.ceil(0.5 * sigTokens.size))
          return overlap >= minNeeded
        })
      : []
    const signals_coverage = successSignals.length ? matchedSignals.length / successSignals.length : null

    return new Response(JSON.stringify({ score, rationale, clarity, technical_accuracy, empathy, subscores, rubric: { dimensions, weights: weights || undefined, success_signals: successSignals.length ? successSignals : undefined, industry: industry || undefined }, word_count, length_delta, within_target, has_greeting, has_cta, evidence, reasons, signals_coverage, signals_matched: matchedSignals }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(
      JSON.stringify({ error: e?.message || "Unhandled error" }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      },
    );
  }
}
