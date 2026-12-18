import { randomUUID } from 'node:crypto';
import type { EventQuestionnaireAnswers, LegacyQuestionnaireAnswers, QuestionnaireCustomAnswer, QuestionnaireCustomQuestion, QuestionnaireCustomQuestionType } from '@sss/shared';
import { AppError } from '../../shared/http';
import type { DynamoQuestionnaireRepository } from './questionnaire.repository';

const migrateAnswers = (value: unknown): EventQuestionnaireAnswers | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  if (raw.schemaVersion === 2) {
    const { budgetPreference, ...currentAnswers } = raw;
    const priorLegacy = raw.legacyAnswers && typeof raw.legacyAnswers === 'object'
      ? raw.legacyAnswers as LegacyQuestionnaireAnswers
      : undefined;
    const legacyAnswers = {
      ...priorLegacy,
      ...(budgetPreference && typeof budgetPreference === 'object' ? { budgetPreference: budgetPreference as LegacyQuestionnaireAnswers['budgetPreference'] } : {}),
    };
    return {
      ...currentAnswers,
      ...(Object.keys(legacyAnswers).length ? { legacyAnswers } : {}),
    } as unknown as EventQuestionnaireAnswers;
  }
  const legacy = raw as LegacyQuestionnaireAnswers;
  return {
    schemaVersion: 2, interests: [], preferredGiftCategories: [], favouriteColours: [], consentToShareGiftPreferences: legacy.consentToShareGiftPreferences ?? false,
    giftCategoriesToAvoid: [], hobbies: [], additionalInformation: '', customAnswers: {},
    legacyAnswers: {
      ...(typeof legacy.giftPreferences === 'string' ? { giftPreferences: legacy.giftPreferences } : {}),
      ...(typeof legacy.favouriteColours === 'string' ? { favouriteColours: legacy.favouriteColours } : {}),
      ...(typeof legacy.hobbiesInterests === 'string' ? { hobbiesInterests: legacy.hobbiesInterests } : {}),
      ...(typeof legacy.giftDislikes === 'string' ? { giftDislikes: legacy.giftDislikes } : {}),
      ...(legacy.budgetPreference && typeof legacy.budgetPreference === 'object' ? { budgetPreference: legacy.budgetPreference } : {}),
      ...(typeof legacy.additionalInformation === 'string' ? { additionalInformation: legacy.additionalInformation } : {}),
      ...(legacy.customAnswers && typeof legacy.customAnswers === 'object' ? { customAnswers: legacy.customAnswers } : {}),
      ...(typeof legacy.consentToShareGiftPreferences === 'boolean' ? { consentToShareGiftPreferences: legacy.consentToShareGiftPreferences } : {}),
    },
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt } : {}),
  };
};

const isEmpty = (answer: QuestionnaireCustomAnswer | undefined): boolean =>
  answer === undefined || (typeof answer === 'string' && answer.trim() === '') || (Array.isArray(answer) && answer.length === 0);

export class QuestionnaireService {
  constructor(private readonly repository: DynamoQuestionnaireRepository) {}

  async getAnswers(eventId: string, userId: string): Promise<EventQuestionnaireAnswers | undefined> {
    return migrateAnswers(await this.repository.getAnswers(eventId, userId));
  }

  async replaceQuestions(eventId: string, questions: Array<Omit<QuestionnaireCustomQuestion, 'id'> & { id?: string }>): Promise<QuestionnaireCustomQuestion[]> {
    const normalized = questions.map((question) => ({ ...question, id: question.id ?? randomUUID() }));
    await this.repository.saveQuestions(eventId, normalized);
    return normalized;
  }

  async saveAnswers(
    eventId: string,
    userId: string,
    input: Omit<EventQuestionnaireAnswers, 'updatedAt' | 'legacyAnswers'>,
    questions: QuestionnaireCustomQuestion[],
  ): Promise<EventQuestionnaireAnswers> {
    const known = new Map(questions.map((question) => [question.id, question]));
    for (const id of Object.keys(input.customAnswers)) {
      if (!known.has(id)) throw new AppError(400, 'VALIDATION_ERROR', `Unknown custom question id: ${id}`);
    }
    for (const question of questions) {
      const answer = input.customAnswers[question.id];
      if (question.required && isEmpty(answer)) throw new AppError(400, 'VALIDATION_ERROR', `Answer the required question: ${question.prompt}`);
      if (answer === undefined) continue;
      const invalid = (message: string): never => { throw new AppError(400, 'VALIDATION_ERROR', `${question.prompt}: ${message}`); };
      if (question.type === 'short-text' || question.type === 'long-text') {
        if (typeof answer !== 'string') invalid('enter text.');
        const text = answer as string;
        if (question.type === 'short-text' && text.length > 200) invalid('use 200 characters or fewer.');
        if (question.type === 'long-text' && text.length > 2000) invalid('use 2,000 characters or fewer.');
      } else if (question.type === 'number') {
        if (typeof answer !== 'number' || !Number.isFinite(answer)) invalid('enter a valid number.');
        const numericAnswer = answer as number;
        if (question.minValue !== undefined && numericAnswer < question.minValue) invalid(`enter at least ${question.minValue}.`);
        if (question.maxValue !== undefined && numericAnswer > question.maxValue) invalid(`enter no more than ${question.maxValue}.`);
      } else {
        const values = Array.isArray(answer) ? answer : [answer];
        if (Array.isArray(answer) && new Set(answer).size !== answer.length) invalid('remove duplicate options.');
        if (values.some((value) => typeof value !== 'string' || !question.options?.includes(value))) invalid('choose from the listed options.');
        if (question.type === 'multiple-choice' && !Array.isArray(answer)) invalid('select one or more options.');
        if (question.type !== 'multiple-choice' && (Array.isArray(answer) || values.length !== 1)) invalid('choose one option.');
      }
    }
    const previous = await this.getAnswers(eventId, userId);
    const answers: EventQuestionnaireAnswers = {
      ...input,
      ...(previous?.legacyAnswers ? { legacyAnswers: previous.legacyAnswers } : {}),
      updatedAt: new Date().toISOString(),
    };
    await this.repository.saveAnswers(eventId, userId, answers);
    return answers;
  }
}
