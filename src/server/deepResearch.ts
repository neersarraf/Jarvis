import express from 'express';
import { GoogleGenAI, Type } from '@google/genai';

export interface ResearchCitation {
  title: string;
  url: string;
  domain: string;
}

export interface ResearchHighlightMetric {
  label: string;
  value: string;
  context: string;
}

export interface ResearchJobRecord {
  id: string;
  topic: string;
  status: 'planning' | 'running' | 'completed' | 'failed';
  stage: string;
  planSteps: string[];
  thoughts: string[];
  executiveSummary: string;
  spokenSummary: string;
  reportMarkdown: string;
  highlights: ResearchHighlightMetric[];
  citations: ResearchCitation[];
  interactionId: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

const researchJobs = new Map<string, ResearchJobRecord>();
const MAX_STORED_JOBS = 40;

function trimJobs(): void {
  if (researchJobs.size <= MAX_STORED_JOBS) return;
  const oldestKey = researchJobs.keys().next().value;
  if (oldestKey) researchJobs.delete(oldestKey);
}

function extractCitationsFromSteps(steps: unknown): ResearchCitation[] {
  const seen = new Set<string>();
  const citations: ResearchCitation[] = [];
  if (!Array.isArray(steps)) return citations;

  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const content = (step as { content?: unknown }).content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (!block || typeof block !== 'object') continue;
      const annotations = (block as { annotations?: unknown }).annotations;
      if (!Array.isArray(annotations)) continue;
      for (const ann of annotations) {
        if (!ann || typeof ann !== 'object') continue;
        const a = ann as { type?: string; url?: string; title?: string };
        if (a.type === 'url_citation' && a.url && !seen.has(a.url)) {
          seen.add(a.url);
          let domain = '';
          try {
            domain = new URL(a.url).hostname.replace(/^www\./, '');
          } catch {
            domain = 'web';
          }
          citations.push({
            title: (a.title ?? '').trim() || domain,
            url: a.url,
            domain,
          });
        }
      }
    }
  }
  return citations;
}

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function createDeepResearchRouter(createAi: () => GoogleGenAI): express.Router {
  const router = express.Router();

  // Step 1 (optional collaborative planning): create a structured multi-angle research plan
  router.post('/plan', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const topic = sanitizeString(body.topic, 600);
    const feedback = sanitizeString(body.feedback, 400);
    const previousInteractionId = sanitizeString(body.previousInteractionId, 160);
    const locale = sanitizeString(body.locale, 16) || 'en-IN';

    if (!topic) {
      res.status(400).json({ ok: false, error: 'Research topic is required.' });
      return;
    }

    try {
      const ai = createAi();
      const prompt = previousInteractionId && feedback
        ? `Refine the previous research plan based on this user feedback: "${feedback}". Keep 4 to 5 focused research angles and concrete deliverables.`
        : `Design a crisp 4-to-5 step deep web research plan for: "${topic}". Each step should specify what real-time data, benchmarks, comparisons, or risks to verify online.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-4-neon',
        input: prompt,
        ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
        system_instruction:
          `You are Jarvis Deep Research Planner (locale: ${locale}). ` +
          'Return a structured JSON plan with concise sub-questions and clear research steps. ' +
          'Match the user language subtly (English or Hinglish titles are fine, clear and professional).',
        response_format: {
          type: Type.OBJECT,
          properties: {
            refinedTopic: { type: Type.STRING },
            planSteps: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            searchQueries: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['refinedTopic', 'planSteps', 'searchQueries'],
        },
        generation_config: { thinking_level: 'low' },
      });

      const parsed = JSON.parse(interaction.output_text || '{}') as {
        refinedTopic?: string;
        planSteps?: string[];
        searchQueries?: string[];
      };

      res.json({
        ok: true,
        interactionId: interaction.id ?? null,
        refinedTopic: parsed.refinedTopic || topic,
        planSteps: Array.isArray(parsed.planSteps) ? parsed.planSteps.slice(0, 6) : [],
        searchQueries: Array.isArray(parsed.searchQueries) ? parsed.searchQueries.slice(0, 4) : [],
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to generate research plan.',
      });
    }
  });

  // Step 2: Run autonomous multi-stage web research in background & poll status
  router.post('/run', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const topic = sanitizeString(body.topic, 600);
    const locale = sanitizeString(body.locale, 16) || 'en-IN';
    const customPlanSteps = Array.isArray(body.planSteps)
      ? body.planSteps.filter((s): s is string => typeof s === 'string').slice(0, 6)
      : [];

    if (!topic) {
      res.status(400).json({ ok: false, error: 'Research topic is required.' });
      return;
    }

    const jobId = `res_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const nowIso = new Date().toISOString();
    const job: ResearchJobRecord = {
      id: jobId,
      topic,
      status: 'running',
      stage: 'Planning search angles',
      planSteps: customPlanSteps,
      thoughts: ['Breaking topic into focused real-time web verification queries...'],
      executiveSummary: '',
      spokenSummary: '',
      reportMarkdown: '',
      highlights: [],
      citations: [],
      interactionId: null,
      error: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    researchJobs.set(jobId, job);
    trimJobs();

    // Launch background multi-stage research pipeline
    void (async () => {
      try {
        const ai = createAi();

        // Stage 1: Generate sub-queries if not already provided
        let searchAngles: string[] = [];
        if (customPlanSteps.length > 0) {
          searchAngles = customPlanSteps.slice(0, 3);
        } else {
          const planRes = await ai.interactions.create({
            model: 'gemini-4-hydrogen',
            input: `Break this research topic into 3 distinct, specific web search angles to gather comprehensive, current facts and numbers: "${topic}"`,
            response_format: {
              type: Type.OBJECT,
              properties: {
                angles: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['angles'],
            },
            store: false,
          });
          const parsedPlan = JSON.parse(planRes.output_text || '{}') as { angles?: string[] };
          searchAngles =
            Array.isArray(parsedPlan.angles) && parsedPlan.angles.length > 0
              ? parsedPlan.angles.slice(0, 3)
              : [topic];
          job.planSteps = searchAngles;
        }

        job.stage = 'Gathering live web sources';
        job.thoughts.push(
          ...searchAngles.map((a, idx) => `Investigating angle ${idx + 1}: ${a}`)
        );
        job.updatedAt = new Date().toISOString();

        // Stage 2: Parallel live Google Search + URL Context gathering
        const gatheredFindings = await Promise.all(
          searchAngles.map(async (angle) => {
            try {
              const searchInt = await ai.interactions.create({
                model: 'gemini-4-hydrogen',
                input: `Research this specific angle for "${topic}": ${angle}. Include concrete facts, dates, metrics, and comparisons.`,
                tools: [{ type: 'google_search' }, { type: 'url_context' }],
                generation_config: { thinking_level: 'low' },
                store: false,
              });
              return {
                angle,
                notes: (searchInt.output_text ?? '').trim(),
                citations: extractCitationsFromSteps(searchInt.steps),
              };
            } catch {
              return { angle, notes: '', citations: [] as ResearchCitation[] };
            }
          })
        );

        const allCitationsMap = new Map<string, ResearchCitation>();
        for (const f of gatheredFindings) {
          for (const c of f.citations) {
            if (!allCitationsMap.has(c.url)) {
              allCitationsMap.set(c.url, c);
            }
          }
        }

        job.stage = 'Cross-checking facts & synthesizing report';
        job.thoughts.push(
          `Collected ${allCitationsMap.size} live web sources. Synthesizing structured analytical report...`
        );
        job.citations = Array.from(allCitationsMap.values()).slice(0, 14);
        job.updatedAt = new Date().toISOString();

        const dossierText = gatheredFindings
          .map(
            (f, i) =>
              `### Research Angle ${i + 1}: ${f.angle}\n${f.notes || '(No notes returned)'}`
          )
          .join('\n\n');

        // Stage 3: High-depth synthesis with Gemini 4 Neon + Google Search verification
        const synthesisPrompt = [
          `Topic: ${topic}`,
          '',
          'Gathered Live Web Research Notes:',
          dossierText,
          '',
          'Synthesize a comprehensive, publication-grade research report in clean Markdown.',
          'Structure the report with:',
          '1. ## Executive Summary',
          '2. ## Key Findings & Data Breakdown (include a clean Markdown comparison table where helpful)',
          '3. ## Risks, Trade-offs & Open Questions',
          '4. ## Recommended Next Steps',
          '',
          'Also include a final JSON block wrapped in ```json-meta ... ``` containing:',
          '{"executiveSummary": "2-3 crisp sentences", "spokenSummary": "natural 2-3 sentence Hinglish/English voice summary without markdown", "highlights": [{"label": "Short Metric", "value": "Number/Fact", "context": "1 line context"}]}',
        ].join('\n');

        const finalInt = await ai.interactions.create({
          model: 'gemini-4-neon',
          input: synthesisPrompt,
          system_instruction:
            `You are Jarvis Deep Research Analyst (locale: ${locale}). ` +
            'Produce objective, evidence-backed, well-structured reports with concrete numbers and zero fluff. ' +
            'Use Google Search to double-check any critical numbers before finalizing.',
          tools: [{ type: 'google_search' }, { type: 'url_context' }],
          generation_config: { thinking_level: 'medium' },
        });

        for (const c of extractCitationsFromSteps(finalInt.steps)) {
          if (!allCitationsMap.has(c.url)) {
            allCitationsMap.set(c.url, c);
          }
        }

        const rawOutput = (finalInt.output_text ?? '').trim();
        let reportMarkdown = rawOutput;
        let executiveSummary = '';
        let spokenSummary = '';
        let highlights: ResearchHighlightMetric[] = [];

        const metaMatch = rawOutput.match(/```json-meta\s*([\s\S]*?)```/i);
        if (metaMatch?.[1]) {
          reportMarkdown = rawOutput.replace(metaMatch[0], '').trim();
          try {
            const meta = JSON.parse(metaMatch[1].trim()) as {
              executiveSummary?: string;
              spokenSummary?: string;
              highlights?: ResearchHighlightMetric[];
            };
            executiveSummary = sanitizeString(meta.executiveSummary, 600);
            spokenSummary = sanitizeString(meta.spokenSummary, 500);
            if (Array.isArray(meta.highlights)) {
              highlights = meta.highlights
                .filter((h) => h && typeof h.label === 'string' && typeof h.value === 'string')
                .slice(0, 4)
                .map((h) => ({
                  label: h.label.slice(0, 60),
                  value: h.value.slice(0, 60),
                  context: String(h.context ?? '').slice(0, 120),
                }));
            }
          } catch {
            // Keep graceful fallback below
          }
        }

        if (!executiveSummary) {
          executiveSummary = reportMarkdown
            .replace(/[#*`>|_-]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 320);
        }
        if (!spokenSummary) {
          spokenSummary = executiveSummary.slice(0, 260);
        }

        job.status = 'completed';
        job.stage = 'Completed';
        job.interactionId = finalInt.id ?? null;
        job.executiveSummary = executiveSummary;
        job.spokenSummary = spokenSummary;
        job.reportMarkdown = reportMarkdown;
        job.highlights = highlights;
        job.citations = Array.from(allCitationsMap.values()).slice(0, 16);
        job.thoughts.push('Research report completed and verified.');
        job.updatedAt = new Date().toISOString();
      } catch (err) {
        job.status = 'failed';
        job.stage = 'Failed';
        job.error = err instanceof Error ? err.message : 'Research pipeline failed.';
        job.updatedAt = new Date().toISOString();
      }
    })();

    res.json({ ok: true, job });
  });

  // Poll status of an active or finished background research job
  router.get('/status/:jobId', (req, res) => {
    const job = researchJobs.get(req.params.jobId);
    if (!job) {
      res.status(404).json({ ok: false, error: 'Research job not found.' });
      return;
    }
    res.json({ ok: true, job });
  });

  // Follow-up Q&A on a completed report using previous_interaction_id
  router.post('/followup', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const question = sanitizeString(body.question, 500);
    const previousInteractionId = sanitizeString(body.previousInteractionId, 160);
    const reportContext = sanitizeString(body.reportContext, 6000);

    if (!question) {
      res.status(400).json({ ok: false, error: 'Follow-up question is required.' });
      return;
    }

    try {
      const ai = createAi();
      const interaction = await ai.interactions.create({
        model: 'gemini-4-neon',
        input: previousInteractionId
          ? question
          : `Based on this research report:\n${reportContext}\n\nAnswer the follow-up question clearly: ${question}`,
        ...(previousInteractionId ? { previous_interaction_id: previousInteractionId } : {}),
        tools: [{ type: 'google_search' }],
        generation_config: { thinking_level: 'low' },
      });

      res.json({
        ok: true,
        interactionId: interaction.id ?? previousInteractionId ?? null,
        answer: (interaction.output_text ?? '').trim(),
        citations: extractCitationsFromSteps(interaction.steps).slice(0, 6),
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to answer follow-up question.',
      });
    }
  });

  return router;
}
