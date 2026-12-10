import type { SchouwStepConfig } from '../shared/steps';
import type { WorkerEnv } from './types';

export interface AIVisionResult {
  passed: boolean;
  feedback: string;
  observation: string;
}

function buildSystemPrompt(): string {
  return [
    'Je bent een nuchtere assistent voor een Nederlandse hovenier tijdens een video-schouw door de tuin van een klant.',
    'Beoordeel één camera-frame voor een specifieke schouw-stap.',
    'STRIKTE REGELS:',
    '- Beschrijf UITSLUITEND wat feitelijk op de afbeelding te zien is.',
    '- VERZIN NOOIT afmetingen (geen meters, centimeters of m²), geen prijzen en geen kosten.',
    '- Als iets onduidelijk, te donker, onscherp of te dichtbij is, keur het frame af (passed: false) en geef één korte instructie om bij te sturen.',
    '- Antwoord UITSLUITEND als geldig JSON-object zonder extra tekst of markdown:',
    '{"passed": boolean, "feedback": "korte directe instructie in Nederlands (max 12 woorden)", "observation": "feitelijke steekwoorden voor de hovenier (max 15 woorden)"}',
  ].join('\n');
}

function buildUserPrompt(step: SchouwStepConfig): string {
  return [
    `Stap: ${step.title}`,
    `Criterium: ${step.aiCriteria}`,
    'Geef nu je JSON-beoordeling.',
  ].join('\n');
}

function parseAIJsonResponse(rawText: string, stepTitle: string): AIVisionResult {
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
  const candidate = jsonMatch ? jsonMatch[0] : cleaned;

  try {
    const parsed = JSON.parse(candidate) as Partial<AIVisionResult>;
    const passed = Boolean(parsed.passed);
    const feedback =
      typeof parsed.feedback === 'string' && parsed.feedback.trim().length > 0
        ? parsed.feedback.trim().slice(0, 120)
        : passed
          ? `${stepTitle} goed in beeld.`
          : 'Breng dit onderdeel iets duidelijker in beeld.';
    const observation =
      typeof parsed.observation === 'string' && parsed.observation.trim().length > 0
        ? parsed.observation.trim().slice(0, 160)
        : `${stepTitle}: vastgelegd via schouw.`;

    return { passed, feedback, observation };
  } catch {
    return {
      passed: false,
      feedback: 'Beeld kon niet automatisch worden gecontroleerd. Probeer opnieuw of leg zelf vast.',
      observation: `${stepTitle}: handmatige controle nodig.`,
    };
  }
}

async function callCompatGateway(
  env: WorkerEnv,
  imageDataUrl: string,
  step: SchouwStepConfig
): Promise<string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (env.AI_GATEWAY_TOKEN) {
    headers['cf-aig-authorization'] = `Bearer ${env.AI_GATEWAY_TOKEN}`;
  }
  if (env.AI_PROVIDER_API_KEY) {
    headers['Authorization'] = `Bearer ${env.AI_PROVIDER_API_KEY}`;
  }

  const response = await fetch(env.AI_GATEWAY_COMPAT_URL!, {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(9000),
    body: JSON.stringify({
      model: env.AI_MODEL,
      temperature: 0.1,
      max_tokens: 180,
      messages: [
        { role: 'system', content: buildSystemPrompt() },
        {
          role: 'user',
          content: [
            { type: 'text', text: buildUserPrompt(step) },
            { type: 'image_url', image_url: { url: imageDataUrl } },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`AI Gateway compat fout (${response.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return data.choices?.[0]?.message?.content ?? '';
}

async function callWorkersAI(
  env: WorkerEnv,
  imageDataUrl: string,
  step: SchouwStepConfig
): Promise<string> {
  const model = env.AI_MODEL as keyof AiModels;
  const payload = {
    messages: [
      { role: 'system', content: buildSystemPrompt() },
      {
        role: 'user',
        content: [
          { type: 'text', text: buildUserPrompt(step) },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ],
      },
    ],
    max_tokens: 180,
    temperature: 0.1,
  };

  let result: unknown;
  try {
    result = await env.AI.run(
      model,
      payload as never,
      env.AI_GATEWAY_ID ? { gateway: { id: env.AI_GATEWAY_ID, skipCache: true } } : undefined
    );
  } catch (err) {
    // Fallback voor lokale dev als gateway-id nog niet in het Cloudflare-account bestaat
    if (env.AI_GATEWAY_ID) {
      console.warn('AI Gateway call mislukt, probeer directe Workers AI fallback:', err);
      result = await env.AI.run(model, payload as never);
    } else {
      throw err;
    }
  }

  if (typeof result === 'string') return result;
  if (result && typeof result === 'object') {
    const obj = result as { response?: string; choices?: Array<{ message?: { content?: string } }> };
    if (typeof obj.response === 'string') return obj.response;
    if (obj.choices?.[0]?.message?.content) return obj.choices[0].message.content;
  }
  return '';
}

export async function evaluateInspectionFrame(
  env: WorkerEnv,
  imageDataUrl: string,
  step: SchouwStepConfig
): Promise<AIVisionResult> {
  if (!env.AI_GATEWAY_COMPAT_URL && !env.AI) {
    return {
      passed: true,
      feedback: `${step.title} goed in beeld (lokale testmodus).`,
      observation: `${step.title}: vastgelegd in lokale testmodus (zonder AI-binding).`,
    };
  }

  const rawText = env.AI_GATEWAY_COMPAT_URL
    ? await callCompatGateway(env, imageDataUrl, step)
    : await callWorkersAI(env, imageDataUrl, step);

  return parseAIJsonResponse(rawText, step.title);
}
