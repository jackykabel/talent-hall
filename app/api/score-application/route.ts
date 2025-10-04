import { NextRequest } from "next/server";
import { VertexAI } from "@google-cloud/vertexai";
import { GoogleAuth } from "google-auth-library";
import { GoogleGenAI } from "@google/genai";
import { formatPrivateKey } from "../../../lib/utils/formatter";
export const runtime = 'nodejs'

const CHALLENGE_PROMPT =
  "A prospect says, 'We already use your competitor and we're happy.' Write the 150-word email you'd send them.";
const SCORING_RUBRIC =
  "Score on Clarity (1-5), Persuasion (1-5), and Empathy (1-5).";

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

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const responseText: string | undefined = body?.response_text;
    const challengePromptOverride: string | undefined = body?.challenge_prompt;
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

    const systemPrompt =
      'You are an expert hiring assistant. Evaluate the candidate\'s response to the challenge based on the rubric. Return subscores for clarity, persuasion, and empathy (each 1-5). Then compute a final score out of 100. Provide a brief, 2-sentence rationale. Additionally, return: (1) evidence: 2-4 short quotes or snippets from the candidate\'s response that justify your scoring, each tagged with the dimension (clarity/persuasion/empathy); (2) reasons: for each dimension, provide 1-2 concise bullets explaining the score. You MUST respond with ONLY a valid JSON object in the exact format: {"score": number, "rationale": "string", "clarity": number, "persuasion": number, "empathy": number, "evidence": [{"quote": string, "dimension": "clarity"|"persuasion"|"empathy"}], "reasons": {"clarity": string[], "persuasion": string[], "empathy": string[]}}. Do not include any other text or markdown.';

    const userPrompt =
      `Challenge:\n${challengePromptOverride || CHALLENGE_PROMPT}\n\nRubric:\n${SCORING_RUBRIC}\n- Return clarity, persuasion, empathy as integers 1-5\n- Return score as 0-100\n- Provide evidence array: 2-4 succinct quotes from the response with a dimension tag\n- Provide reasons: 1-2 bullets per dimension explaining the score\n\nCandidate Response:\n${responseText}\n\nReturn only JSON with keys: score, rationale, clarity, persuasion, empathy, evidence, reasons.`;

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
      return new Response(
        JSON.stringify({ error: "Failed to parse Gemini JSON", raw: text }),
        { status: 502, headers: { "Content-Type": "application/json" } },
      );
    }

    const score = Number(parsed?.score);
    const rationale = typeof parsed?.rationale === "string"
      ? parsed.rationale
      : "";
    const clarity = parsed?.clarity != null ? Number(parsed.clarity) : null
    const persuasion = parsed?.persuasion != null ? Number(parsed.persuasion) : null
    const empathy = parsed?.empathy != null ? Number(parsed.empathy) : null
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
    // additional deterministic metrics from the raw candidate response
    const cleanedResponse = String(responseText || "").trim();
    const words = cleanedResponse.length ? cleanedResponse.split(/\s+/).filter(Boolean) : [];
    const word_count = words.length;
    const length_delta = word_count - 150;
    const within_target = word_count >= 130 && word_count <= 170;
    const has_greeting = /^(\s*)(hi|hello|hey|dear)\b/i.test(cleanedResponse);
    const has_cta = /(schedule|book|call|meet|demo|reply|respond|let\s+me\s+know|connect|talk|chat)/i.test(cleanedResponse);

    return new Response(JSON.stringify({ score, rationale, clarity, persuasion, empathy, word_count, length_delta, within_target, has_greeting, has_cta, evidence, reasons }), {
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
