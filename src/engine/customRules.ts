import { parseVoiceCommand } from './commandParser';
import type { MediaActionType, VoiceCommand } from './types';

export type CustomRuleMatchMode = 'contains' | 'exact';

export type CustomRuleAction =
  | { kind: 'speak_reply'; spokenReply: string }
  | { kind: 'run_command'; targetUtterance: string }
  | { kind: 'call_contact'; contactName: string }
  | { kind: 'send_whatsapp'; contactName: string; message: string }
  | { kind: 'send_sms'; contactName: string; message: string }
  | { kind: 'set_alarm'; time24: string; label: string }
  | { kind: 'add_reminder'; timeLabel: string; title: string }
  | { kind: 'open_app'; appName: string }
  | { kind: 'media_control'; mediaAction: MediaActionType };

export interface CustomVoiceRule {
  id: string;
  name: string;
  triggers: string[];
  matchMode: CustomRuleMatchMode;
  action: CustomRuleAction;
  enabled: boolean;
  createdAt: string;
}

export interface CustomRuleMatch {
  rule: CustomVoiceRule;
  matchedTrigger: string;
}

export const SEED_CUSTOM_RULES: CustomVoiceRule[] = [
  {
    id: 'rule-seed-morning',
    name: 'Subah Start Routine',
    triggers: ['Subah ho gayi', 'Start my day'],
    matchMode: 'contains',
    action: {
      kind: 'run_command',
      targetUtterance: 'Jarvis, morning briefing sunao',
    },
    enabled: true,
    createdAt: '2026-12-14',
  },
  {
    id: 'rule-seed-home',
    name: 'Reached Home Ping',
    triggers: ['Ghar pahunch gaya', 'I reached home'],
    matchMode: 'contains',
    action: {
      kind: 'send_whatsapp',
      contactName: 'Mom',
      message: 'Ghar pahunch gaya safely!',
    },
    enabled: true,
    createdAt: '2026-12-14',
  },
];

const WAKE_STRIP_REGEX =
  /^(?:hey\s+|ok\s+|okay\s+|hello\s+)?(?:jarvis|friday|bhai|suno|please)[,\s]+/i;

export function normalizeTriggerText(input: string): string {
  return input
    .trim()
    .replace(WAKE_STRIP_REGEX, '')
    .replace(/[.,!?;:'"“”‘’]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function parseTriggerListInput(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(/[\n,]+/)) {
    const trimmed = part.trim();
    const norm = normalizeTriggerText(trimmed);
    if (trimmed && norm && !seen.has(norm)) {
      seen.add(norm);
      result.push(trimmed);
    }
  }
  return result;
}

/**
 * Matches an incoming Hinglish or English voice utterance against enabled custom rules.
 * Exact matches take precedence over contains matches, and longer trigger phrases win ties.
 */
export function matchCustomVoiceRule(
  rawUtterance: string,
  rules: ReadonlyArray<CustomVoiceRule>
): CustomRuleMatch | null {
  const normalizedUtterance = normalizeTriggerText(rawUtterance);
  if (!normalizedUtterance) return null;

  let bestExact: { match: CustomRuleMatch; length: number } | null = null;
  let bestContains: { match: CustomRuleMatch; length: number } | null = null;

  for (const rule of rules) {
    if (!rule.enabled) continue;
    for (const rawTrigger of rule.triggers) {
      const normalizedTrigger = normalizeTriggerText(rawTrigger);
      if (!normalizedTrigger) continue;

      if (normalizedUtterance === normalizedTrigger) {
        if (!bestExact || normalizedTrigger.length > bestExact.length) {
          bestExact = {
            match: { rule, matchedTrigger: rawTrigger },
            length: normalizedTrigger.length,
          };
        }
      } else if (
        rule.matchMode === 'contains' &&
        normalizedUtterance.includes(normalizedTrigger)
      ) {
        if (!bestContains || normalizedTrigger.length > bestContains.length) {
          bestContains = {
            match: { rule, matchedTrigger: rawTrigger },
            length: normalizedTrigger.length,
          };
        }
      }
    }
  }

  return bestExact?.match ?? bestContains?.match ?? null;
}

/**
 * Converts a matched CustomVoiceRule into a structured VoiceCommand ready for
 * dispatchVoiceCommand(), ensuring Lock-Screen Policy and permissions still apply.
 */
export function customRuleToVoiceCommand(rule: CustomVoiceRule): {
  command: VoiceCommand;
  overrideSpokenReply?: string;
} {
  const { action } = rule;
  switch (action.kind) {
    case 'speak_reply':
      return {
        command: { type: 'ConversationalReply', replyText: action.spokenReply },
        overrideSpokenReply: action.spokenReply,
      };
    case 'run_command':
      return {
        command: parseVoiceCommand(action.targetUtterance),
      };
    case 'call_contact':
      return {
        command: { type: 'MakeCall', recipientQuery: action.contactName },
      };
    case 'send_whatsapp':
      return {
        command: {
          type: 'SendWhatsApp',
          recipientQuery: action.contactName,
          message: action.message,
        },
      };
    case 'send_sms':
      return {
        command: {
          type: 'SendSms',
          recipientQuery: action.contactName,
          message: action.message,
        },
      };
    case 'set_alarm':
      return {
        command: {
          type: 'SetAlarm',
          time24: action.time24,
          label: action.label || rule.name,
        },
      };
    case 'add_reminder':
      return {
        command: {
          type: 'AddReminder',
          timeLabel: action.timeLabel || 'Today',
          title: action.title,
        },
      };
    case 'open_app':
      return {
        command: { type: 'OpenApp', appNameQuery: action.appName },
      };
    case 'media_control':
      return {
        command: { type: 'MediaControl', action: action.mediaAction },
      };
  }
}

export function describeCustomRuleAction(action: CustomRuleAction): string {
  switch (action.kind) {
    case 'speak_reply':
      return `Speak reply: “${action.spokenReply}”`;
    case 'run_command':
      return `Run command: “${action.targetUtterance}”`;
    case 'call_contact':
      return `Call ${action.contactName}`;
    case 'send_whatsapp':
      return `WhatsApp ${action.contactName}: “${action.message}”`;
    case 'send_sms':
      return `SMS ${action.contactName}: “${action.message}”`;
    case 'set_alarm':
      return `Set alarm ${action.time24} (${action.label || 'Custom Alarm'})`;
    case 'add_reminder':
      return `Add reminder (${action.timeLabel || 'Today'}): ${action.title}`;
    case 'open_app':
      return `Open ${action.appName}`;
    case 'media_control':
      return `Media: ${action.mediaAction}`;
  }
}

export function validateCustomRuleDraft(draft: {
  name: string;
  triggersRaw: string;
  action: CustomRuleAction;
}): string | null {
  if (!draft.name.trim()) {
    return 'Enter a short name for this rule.';
  }
  const triggers = parseTriggerListInput(draft.triggersRaw);
  if (triggers.length === 0) {
    return 'Add at least one Hinglish or English trigger phrase.';
  }
  const { action } = draft;
  switch (action.kind) {
    case 'speak_reply':
      if (!action.spokenReply.trim()) return 'Enter the spoken reply Jarvis should say.';
      break;
    case 'run_command':
      if (!action.targetUtterance.trim()) return 'Enter the target Jarvis command to run.';
      break;
    case 'call_contact':
      if (!action.contactName.trim()) return 'Select or enter a contact name to call.';
      break;
    case 'send_whatsapp':
    case 'send_sms':
      if (!action.contactName.trim()) return 'Select or enter a recipient name.';
      if (!action.message.trim()) return 'Enter the message text to send.';
      break;
    case 'set_alarm':
      if (!/^\d{2}:\d{2}$/.test(action.time24.trim())) {
        return 'Enter a valid 24-hour alarm time (e.g. 06:30).';
      }
      break;
    case 'add_reminder':
      if (!action.title.trim()) return 'Enter the reminder title.';
      break;
    case 'open_app':
      if (!action.appName.trim()) return 'Select an app to launch.';
      break;
    case 'media_control':
      break;
  }
  return null;
}

const VALID_ACTION_KINDS = new Set<CustomRuleAction['kind']>([
  'speak_reply',
  'run_command',
  'call_contact',
  'send_whatsapp',
  'send_sms',
  'set_alarm',
  'add_reminder',
  'open_app',
  'media_control',
]);

export function serializeCustomRules(rules: ReadonlyArray<CustomVoiceRule>): string {
  return JSON.stringify(
    {
      schema: 'voiceassist-custom-rules-v1',
      exportedAt: new Date().toISOString().slice(0, 10),
      rules,
    },
    null,
    2
  );
}

export function parseImportedCustomRules(rawJson: string): {
  rules: CustomVoiceRule[];
  error: string | null;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { rules: [], error: 'Invalid JSON file. Choose a valid custom rules export.' };
  }

  const candidateList: unknown = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { rules?: unknown }).rules)
      ? (parsed as { rules: unknown[] }).rules
      : null;

  if (!Array.isArray(candidateList) || candidateList.length === 0) {
    return { rules: [], error: 'No custom trigger rules found in that JSON file.' };
  }

  const imported: CustomVoiceRule[] = [];
  for (let i = 0; i < candidateList.length; i++) {
    const item = candidateList[i];
    if (typeof item !== 'object' || item === null) continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    const rawTriggers = Array.isArray(obj.triggers)
      ? obj.triggers.filter((t): t is string => typeof t === 'string').join(', ')
      : '';
    const triggers = parseTriggerListInput(rawTriggers);
    const matchMode: CustomRuleMatchMode = obj.matchMode === 'exact' ? 'exact' : 'contains';
    const actionObj =
      typeof obj.action === 'object' && obj.action !== null
        ? (obj.action as Record<string, unknown>)
        : null;
    const kind = actionObj?.kind as CustomRuleAction['kind'] | undefined;
    if (!name || triggers.length === 0 || !actionObj || !kind || !VALID_ACTION_KINDS.has(kind)) {
      continue;
    }

    const action = actionObj as CustomRuleAction;
    if (validateCustomRuleDraft({ name, triggersRaw: triggers.join(', '), action }) !== null) {
      continue;
    }

    imported.push({
      id:
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : `rule-import-${Date.now()}-${i}`,
      name,
      triggers,
      matchMode,
      action,
      enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
      createdAt:
        typeof obj.createdAt === 'string' && obj.createdAt.trim()
          ? obj.createdAt.trim()
          : new Date().toISOString().slice(0, 10),
    });
  }

  if (imported.length === 0) {
    return { rules: [], error: 'None of the entries matched a valid custom rule format.' };
  }

  return { rules: imported, error: null };
}

