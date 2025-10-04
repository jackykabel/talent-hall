// deno-lint-ignore-file no-explicit-any
// Supabase Edge Function: score-application
// Runtime: Deno (Supabase Edge Runtime)
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";

const CHALLENGE_PROMPT = "A prospect says, 'We already use your competitor and we're happy.' Write the 150-word email you'd send them.";
const SCORING_RUBRIC = "Score on Clarity (1-5), Persuasion (1-5), and Empathy (1-5).";

interface ScoreResponse {
  score: number;
  rationale: string;
}

interface GeminiGenerateContentResponsePart {
  text?: string;
}

interface GeminiGenerateContentResponseCandidate {
  content?: { parts?: GeminiGenerateContentResponsePart[] };
}

interface GeminiGenerateContentResponse {
  candidates?: GeminiGenerateContentResponseCandidate[];
}

function extractJsonFromString(input: string): string {
  const codeFenceMatch = input.match(/```[a-zA-Z]*\n([\s\S]*?)```/);
  if (codeFenceMatch && codeFenceMatch[1]) {
    return codeFenceMatch[1].trim();
  }
  const firstBrace = input.indexOf("{");
  const lastBrace = input.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    return input.substring(firstBrace, lastBrace + 1).trim();
  }
  return input.trim();
}

serve(async (req: Request): Promise<Response> => {
  try {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
    } as const;

    if (req.method === "OPTIONS") {
      return new Response("ok", { headers: corsHeaders });
    }

    if (req.method !== "POST") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    const contentType = req.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      return new Response(JSON.stringify({ error: "Expected application/json" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    const body = await req.json();
    const responseText: string | undefined = body?.response_text;

    if (!responseText || typeof responseText !== "string") {
      return new Response(JSON.stringify({ error: "Missing or invalid response_text" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    const geminiApiKey = Deno.env.get("GEMINI_API_KEY");
    if (!geminiApiKey) {
      return new Response(JSON.stringify({ error: "GEMINI_API_KEY not configured" }), {
        status: 500,
        headers: { "Content-Type": "application/json", ...corsHeaders },
      });
    }

    const systemPrompt =
      'You are an expert hiring assistant. Evaluate the candidate\'s response to the challenge based on the rubric. Calculate a final score out of 100 based on the rubric scores. Provide a brief, 2-sentence rationale. You MUST respond with ONLY a valid JSON object in the format: {"score": number, "rationale": "string"}.';

    const userPrompt = `Challenge:\n${CHALLENGE_PROMPT}\n\nRubric:\n${SCORING_RUBRIC}\n\nCandidate Response:\n${responseText}\n\nReturn only JSON.`;

    const geminiUrl = "https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent";

    const payload = {
      contents: [
        {
          role: "user",
          parts: [
            { text: `SYSTEM:\n${systemPrompt}` },
            { text: userPrompt },
          ],
        },
      ],
    };

    const geminiResp = await fetch(geminiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": geminiApiKey,
      },
      body: JSON.stringify(payload),
    });

    if (!geminiResp.ok) {
      const errText = await geminiResp.text().catch(() => "");
      return new Response(
        JSON.stringify({ error: "Gemini API error", status: geminiResp.status, details: errText }),
        { status: 502, headers: { "Content-Type": "application/json", ...corsHeaders } },
      );
    }

    const geminiJson = (await geminiResp.json()) as GeminiGenerateContentResponse;
    const candidateText = geminiJson?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("\n") || "";

    if (!candidateText) {
      return new Response(
        JSON.stringify({ error: "No content returned from Gemini" }),
        { status: 502, headers: { "Content-Type": "application/json", ...corsHeaders } },
      );
    }

    const cleaned = extractJsonFromString(candidateText);
    let parsed: any;
    try {
      parsed = JSON.parse(cleaned);
    } catch (_) {
      return new Response(
        JSON.stringify({ error: "Failed to parse Gemini JSON", raw: candidateText }),
        { status: 502, headers: { "Content-Type": "application/json", ...corsHeaders } },
      );
    }

    const score = Number(parsed?.score);
    const rationale = typeof parsed?.rationale === "string" ? parsed.rationale : "";

    if (!Number.isFinite(score) || rationale.length === 0) {
      return new Response(
        JSON.stringify({ error: "Invalid response format from Gemini", parsed }),
        { status: 502, headers: { "Content-Type": "application/json", ...corsHeaders } },
      );
    }

    const result: ScoreResponse = { score, rationale };

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return new Response(JSON.stringify({ error: "Unhandled error", message }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  }
});

