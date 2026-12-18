import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import type { QuestionnaireCustomQuestion, QuestionnaireCustomQuestionType } from '@sss/shared';
import { z } from 'zod';
import { AppError, handle, parseJsonBody } from '../../shared/http';
import { principalFromEvent } from '../auth/identity';
import { canManageEvent, getEventRecord, mainTable, requireEventManager, requireEventParticipant, vaultTable } from './event-access';
import { DynamoQuestionnaireRepository } from './questionnaire.repository';
import { QuestionnaireService } from './questionnaire.service';

const QUESTION_TYPES = ['short-text', 'long-text', 'single-choice', 'multiple-choice', 'dropdown', 'number'] as const;
const choiceQuestion = z.object({
  id: z.string().uuid().optional(), prompt: z.string().trim().min(1).max(200), type: z.enum(QUESTION_TYPES),
  required: z.boolean().default(false), options: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
  minValue: z.number().finite().optional(), maxValue: z.number().finite().optional(),
}).strict().superRefine((question, context) => {
  const choice = ['single-choice', 'multiple-choice', 'dropdown'].includes(question.type);
  if (choice && (!question.options || question.options.length < 1)) context.addIssue({ code: 'custom', message: 'Choice questions need at least one answer option.', path: ['options'] });
  if (!choice && question.options?.length) context.addIssue({ code: 'custom', message: 'Answer options are only supported for choice questions.', path: ['options'] });
  if (question.options && new Set(question.options).size !== question.options.length) context.addIssue({ code: 'custom', message: 'Answer options must be unique.', path: ['options'] });
  if (question.minValue !== undefined && question.maxValue !== undefined && question.minValue > question.maxValue) context.addIssue({ code: 'custom', message: 'Minimum value cannot exceed maximum value.', path: ['minValue'] });
  if (question.type !== 'number' && (question.minValue !== undefined || question.maxValue !== undefined)) context.addIssue({ code: 'custom', message: 'Number limits only apply to number questions.' });
});
const questionsSchema = z.object({ questions: z.array(choiceQuestion).max(10) }).strict().superRefine((value, context) => {
  const ids = value.questions.flatMap((question) => question.id ? [question.id] : []);
  if (new Set(ids).size !== ids.length) context.addIssue({ code: 'custom', message: 'Custom question ids must be unique.' });
});

const interests = ['Technology', 'Sports', 'Reading', 'Music', 'Travel', 'Fitness', 'Cooking', 'Art', 'Gaming', 'Photography', 'Other'];
const categories = ['Technology and gadgets', 'Books and stationery', 'Fashion and accessories', 'Food and gourmet', 'Sports and fitness', 'Home and lifestyle', 'Experiences', 'Personalised gifts', 'Other'];
const avoid = ['Perfumes', 'Clothing', 'Food', 'Decorative items', 'Technology', 'Other'];
const colours = ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple', 'Pink', 'Black', 'White', 'Brown', 'Other'];
const hobbies = ['Board games', 'Crafts', 'Gardening', 'Reading', 'Running', 'Baking', 'Collecting', 'Other'];
const boundedText = (max: number) => z.string().trim().max(max);
const answersSchema = z.object({
  schemaVersion: z.literal(2),
  interests: z.array(z.enum(interests as [string, ...string[]])).max(interests.length).default([]), interestsOther: boundedText(300).optional(),
  preferredGiftCategories: z.array(z.enum(categories as [string, ...string[]])).max(categories.length).default([]), preferredGiftCategoriesOther: boundedText(300).optional(),
  favouriteColours: z.array(z.enum(colours as [string, ...string[]])).max(colours.length).default([]), favouriteColoursOther: boundedText(200).optional(),
  giftCategoriesToAvoid: z.array(z.enum(avoid as [string, ...string[]])).max(avoid.length).default([]), giftAvoidanceDetails: boundedText(1000).optional(),
  hobbies: z.array(z.enum(hobbies as [string, ...string[]])).max(hobbies.length).default([]), hobbiesOther: boundedText(300).optional(),
  additionalInformation: boundedText(2000).default(''),
  consentToShareGiftPreferences: z.boolean().default(false),
  customAnswers: z.record(z.string().uuid(), z.union([boundedText(2000), z.array(boundedText(200)).max(30), z.number().finite()])).default({}),
}).strict().superRefine((value, context) => {
  for (const [field, values] of Object.entries({ interests: value.interests, preferredGiftCategories: value.preferredGiftCategories, favouriteColours: value.favouriteColours, giftCategoriesToAvoid: value.giftCategoriesToAvoid, hobbies: value.hobbies })) {
    if (new Set(values).size !== values.length) context.addIssue({ code: 'custom', message: 'Selections cannot contain duplicates.', path: [field] });
  }
  if (value.interests.includes('Other') && !value.interestsOther?.trim()) context.addIssue({ code: 'custom', message: 'Please describe your other interests.', path: ['interestsOther'] });
  if (value.preferredGiftCategories.includes('Other') && !value.preferredGiftCategoriesOther?.trim()) context.addIssue({ code: 'custom', message: 'Please describe your other preferred gift category.', path: ['preferredGiftCategoriesOther'] });
  if (value.favouriteColours.includes('Other') && !value.favouriteColoursOther?.trim()) context.addIssue({ code: 'custom', message: 'Please describe your other favourite colour.', path: ['favouriteColoursOther'] });
  if (value.hobbies.includes('Other') && !value.hobbiesOther?.trim()) context.addIssue({ code: 'custom', message: 'Please describe your other hobbies.', path: ['hobbiesOther'] });
});

const asQuestions = (value: unknown): QuestionnaireCustomQuestion[] => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return [];
    const item = entry as Record<string, unknown>;
    if (typeof item.id !== 'string' || typeof item.prompt !== 'string' || typeof item.required !== 'boolean') return [];
    const type = QUESTION_TYPES.includes(item.type as QuestionnaireCustomQuestionType) ? item.type as QuestionnaireCustomQuestionType : 'long-text';
    return [{ id: item.id, prompt: item.prompt, type, required: item.required, ...(Array.isArray(item.options) ? { options: item.options as string[] } : {}), ...(typeof item.minValue === 'number' ? { minValue: item.minValue } : {}), ...(typeof item.maxValue === 'number' ? { maxValue: item.maxValue } : {}) }];
  });
};

export const handleQuestionnaire = async (event: APIGatewayProxyEventV2): Promise<unknown> => {
  const principal = principalFromEvent(event);
  const { orgId, eventId, scope } = event.pathParameters ?? {};
  if (!orgId || !eventId) throw new AppError(400, 'INVALID_REQUEST', 'Organisation and event ids are required.');
  const record = await getEventRecord(eventId);
  if (record.orgId !== orgId) throw new AppError(404, 'NOT_FOUND', 'Event not found.');
  const method = event.requestContext.http.method;
  const service = new QuestionnaireService(new DynamoQuestionnaireRepository(mainTable(), vaultTable()));

  if (scope === 'definition') {
    const existing = asQuestions(record.customQuestions);
    if (method === 'GET') {
      if (!(await canManageEvent(orgId, record, principal))) await requireEventParticipant(eventId, principal);
      return { questions: existing };
    }
    if (method === 'PUT') {
      await requireEventManager(orgId, record, principal);
      const input = parseJsonBody(event, questionsSchema);
      return { questions: await service.replaceQuestions(eventId, input.questions as Array<{ id?: string; prompt: string; type: QuestionnaireCustomQuestionType; required: boolean; options?: string[]; minValue?: number; maxValue?: number }>) };
    }
    throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
  }

  if (scope !== 'me') throw new AppError(404, 'NOT_FOUND', 'Questionnaire route not found.');
  await requireEventParticipant(eventId, principal);
  if (method === 'GET') return { answers: await service.getAnswers(eventId, principal.userId) ?? null };
  if (method === 'PUT') {
    const input = parseJsonBody(event, answersSchema);
    try {
      return { answers: await service.saveAnswers(eventId, principal.userId, input, asQuestions(record.customQuestions)) };
    } catch (error) {
      if (error instanceof Error && error.name === 'TransactionCanceledException') throw new AppError(409, 'PARTICIPATION_CHANGED', 'Your event participation changed. Refresh the event before saving again.');
      throw error;
    }
  }
  throw new AppError(405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
};

export const handler = handle(handleQuestionnaire);
